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
5. Tenant `suspended`/`cancelled` → página de indisponibilidade (rotas públicas e painel).

**Cache:**

| Nível | TTL | Observação |
|---|---|---|
| Memória do isolate | 30 s | `Map` limitado |
| Cache API | 60 s | Sujeito ao spike 3 (custom hostnames) |
| D1 | — | Fonte da verdade |

KV não é usado aqui: no Free, 100k leituras/dia é o mesmo teto de requests.

**Suspensão:** leituras podem continuar por até 60 s após suspender. **Escritas** verificam `tenants.status` no próprio caminho de escrita, então o bloqueio de escrita é imediato.

## 3. Regras invioláveis

1. `tenant_id` **nunca** vem do cliente (body, query, header). Só do `TenantContext` criado pelo middleware.
2. Repositórios recebem `ctx: TenantContext` como primeiro argumento; o helper `scoped()` aplica `tenant_id = ctx.tenantId` em toda query.
3. Acesso ao Drizzle da base tenant fora de `repo.ts` é proibido por lint (`no-restricted-imports`).
4. IDs de outro tenant retornam **404**, nunca 403 (não revelar existência).
5. FKs compostas `(tenant_id, x_id)` garantem no banco que nenhuma linha referencia entidade de outro tenant.

## 4. Sessões e cookies

- Cookie `__Host-orbia_tsession` (tenant) / `__Host-orbia_psession` (plataforma): `Secure`, `HttpOnly`, `SameSite=Lax`, `Path=/`, **sem `Domain`** (exceção LOCAL sem `Secure`: ver [ENVIRONMENTS.md](ENVIRONMENTS.md)). O navegador nunca envia o cookie de um host para outro — subdomínios e domínios próprios ficam isolados por construção.
- Sessão armazena `tenant_id`; o middleware rejeita sessão cujo `tenant_id` difere do tenant resolvido pelo host.
- Admin da plataforma usa tabela e cookie próprios no host admin; não tem acesso a `/api/t/*`. Suporte a tenant (impersonação) fica para fase futura, com auditoria obrigatória.
- Token: 32 bytes aleatórios; armazenado como SHA-256. Renovação apenas quando restar < 25% do TTL (economia de escrita).

## 5. Unidades

- `user_roles.unit_id` NULL = todas as unidades; senão, restrito.
- `requirePermission(perm, { unitFrom })` extrai a unidade alvo da rota/body e valida escopo.
- Listagens filtram automaticamente pelas unidades permitidas.
- Profissional vê apenas a própria agenda (`resources.user_id = ctx.userId`) e o que as permissões liberarem.

## 6. Testes de isolamento (obrigatórios no CI)

Seed com dois tenants (`barbearia-demo`, `studio-demo`) com dados equivalentes.

1. **Por rota:** para cada rota `/api/t/*` do registry, usuário do tenant A acessando IDs do tenant B → 404; listagens de A nunca contêm IDs de B.
2. **Cookie:** sessão de A enviada ao host de B → 401.
3. **Payload:** body com `tenant_id` de B é ignorado/rejeitado.
4. **Banco:** inserir linha com FK apontando para entidade de B → falha de constraint.
5. **Unidade:** gerente da unidade X não lê nem altera dados da unidade Y.

Um teste genérico itera as rotas registradas para que rota nova sem cobertura de isolamento falhe o CI.

## 7. Evolução futura

| Gatilho | Ação |
|---|---|
| `DB_TENANT` próximo de 500 MB (Free) / 10 GB (Paid) | Novo shard D1; novos tenants vão para ele; `db_shard` define roteamento |
| Tenant grande exige isolamento físico | Mover para shard dedicado (export/import por `tenant_id`) |
