# Multi-tenancy

## 1. Modelo

- Banco compartilhado (`DB_TENANT`) com isolamento lógico por `tenant_id`.
- Sem banco por cliente (limite de 10 D1 por conta no Free; migrations N vezes).
- Preparado para sharding: `tenants.db_shard` + função única `getTenantDb(env, tenant)`. Hoje retorna sempre `DB_TENANT`.

## 2. Resolução do tenant

Middleware Hono, primeiro da cadeia após `requestId`:

1. Normaliza `Host` (minúsculas, sem porta).
2. Host igual a `ADMIN_HOST` (config do ambiente) → `PlatformContext`.
3. Busca `tenant_domains.hostname` → `tenant_id` → `tenants`.
4. Não encontrado → override de dev se `TENANT_OVERRIDE_ENABLED` (só LOCAL/DEVELOPMENT/test, ver [ENVIRONMENTS.md](ENVIRONMENTS.md)); senão 404 genérico (sem revelar existência).
5. Tenant `suspended`/`cancelled` → página de indisponibilidade (rotas públicas e painel); todos os módulos, inclusive o core, ficam desligados (precedência nº 1 do ADR-026).
6. Tenant com `provisioning_state ≠ ready` → página "ambiente em preparação"; o reconciliador conclui o provisionamento (ADR-025).

**Cache:**

| Nível | TTL | Observação |
|---|---|---|
| Memória do isolate | 30 s | `Map` limitado |
| Cache API | 60 s | Sujeito ao spike 3 (custom hostnames) |
| D1 | — | Fonte da verdade |

KV não é usado aqui: no Free, 100k leituras/dia é o mesmo teto de requests.

**Suspensão:** leituras podem continuar por até 60 s após suspender. **Escritas** verificam `tenants.status` e overrides `force_off` no próprio caminho de escrita, então o bloqueio de escrita é imediato.

**Jobs assíncronos:** todo job do cron que processa dados de tenant (outbox, expirações, séries) carrega o `TenantContext` a partir do `tenant_id` da linha, aplica as mesmas regras de repositório e verifica status do tenant e módulos efetivos antes de agir. A seleção dos lotes é justa entre tenants (ADR-027), para que um tenant não monopolize o processamento.

## 3. Regras invioláveis

1. `tenant_id` **nunca** vem do cliente (body, query, header). Só do `TenantContext` criado pelo middleware.
2. Repositórios recebem `ctx: TenantContext` como primeiro argumento; o helper `scoped()` aplica `tenant_id = ctx.tenantId` em toda query.
3. Acesso ao Drizzle da base tenant fora de `repo.ts` é proibido por lint (`no-restricted-imports`).
4. IDs de outro tenant retornam **404**, nunca 403 (não revelar existência).
5. FKs compostas `(tenant_id, x_id)` garantem no banco que nenhuma linha referencia entidade de outro tenant.
6. **Chaves com `tenant_id` como prefixo:** PKs das tabelas tenant são `(tenant_id, id)`; tabelas de chave natural também levam o tenant no início — `resource_occupancy (tenant_id, resource_id, slot_start)`, `resource_schedule_revisions (tenant_id, resource_id, revision)`, `auth_rate_limits (tenant_id, key_hash, window_start)`, `refunds UNIQUE(tenant_id, idempotency_key)`. Exceções globais justificadas: `tenant_domains.hostname`, `webauthn_credentials.credential_id` e `sessions.token_hash` (únicos por natureza; a linha guarda o `tenant_id` e o middleware confere).

## 4. Sessões e cookies

- Cookie `__Host-orbia_tsession` (tenant) / `__Host-orbia_psession` (plataforma): `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, **sem `Domain`** (exceção LOCAL sem `Secure`: ver [ENVIRONMENTS.md](ENVIRONMENTS.md)). O navegador nunca envia o cookie de um host para outro — subdomínios e domínios próprios ficam isolados por construção.
- Sessão armazena `tenant_id`; o middleware rejeita sessão cujo `tenant_id` difere do tenant resolvido pelo host.
- **Host canônico da equipe (ADR-029, hipótese):** o painel `/painel/` e o login da equipe só funcionam em `<slug>.<root>`; em domínio próprio, `/painel/` redireciona para o host canônico. Passkeys usam RP ID = `<root>`, e o servidor sempre exige que a credencial pertença a um usuário do tenant resolvido pelo host. Detalhes em [AUTHENTICATION.md](AUTHENTICATION.md).
- Admin da plataforma usa tabela e cookie próprios no host admin; não tem acesso a `/api/t/*`. Suporte a tenant (impersonação) fica para fase futura, com auditoria obrigatória.
- Token: 32 bytes aleatórios; armazenado como SHA-256. Renovação apenas quando restar < 25% do TTL (economia de escrita).

## 5. Unidades

- `user_roles.unit_id` NULL = todas as unidades; senão, restrito.
- `requirePermission(perm, { unitFrom })` extrai a unidade alvo da rota/body e valida escopo.
- Listagens filtram automaticamente pelas unidades permitidas.
- Profissional vê apenas a própria agenda (`resources.user_id = ctx.userId`) e o que as permissões liberarem.
- **Profissional multiunidade (ADR-021):** o profissional é um recurso do tenant, não da unidade. Quem tem acesso a uma unidade vê os blocos dele nessa unidade com detalhes; blocos em outras unidades aparecem só como "ocupado", sem cliente nem serviço. Editar a jornada do profissional numa unidade exige permissão nessa unidade; vincular a novas unidades exige permissão em todas as envolvidas ou escopo total.

## 6. Testes de isolamento (obrigatórios no CI)

Seed com dois tenants (`barbearia-demo`, `studio-demo`) com dados equivalentes.

1. **Por rota:** para cada rota `/api/t/*` do registry, usuário do tenant A acessando IDs do tenant B → 404; listagens de A nunca contêm IDs de B.
2. **Cookie:** sessão de A enviada ao host de B → 401.
3. **Payload:** body com `tenant_id` de B é ignorado/rejeitado.
4. **Banco:** inserir linha com FK apontando para entidade de B → falha de constraint.
5. **Unidade:** gerente da unidade X não lê nem altera dados da unidade Y; vê blocos do profissional compartilhado em Y apenas como "ocupado".
6. **Jobs:** lote do dispatcher com mensagens de A e B processa cada uma no contexto do próprio tenant; tenant suspenso não tem mensagens enviadas.
7. **Autenticação:** credencial WebAuthn de um usuário do tenant A apresentada no host do tenant B → falha genérica; código por e-mail de A não vale em B.
8. **Ocupação:** inserir ocupação com `tenant_id` de A apontando para recurso ou agendamento de B → falha de FK.
9. **Jornadas:** inserir em `resource_schedules` (direto no banco) recurso de A com unidade de B, ou unidade não vinculada ao profissional em `resource_units` → falha de FK composta.

Um teste genérico itera as rotas registradas para que rota nova sem cobertura de isolamento falhe o CI.

## 7. Evolução futura

| Gatilho | Ação |
|---|---|
| `DB_TENANT` próximo de 500 MB (Free) / 10 GB (Paid) | Novo shard D1; novos tenants vão para ele; `db_shard` define roteamento |
| Tenant grande exige isolamento físico | Mover para shard dedicado (export/import por `tenant_id`) |
