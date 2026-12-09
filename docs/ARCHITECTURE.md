# Arquitetura

## 1. Estilo

**Modular monolith** em um único Cloudflare Worker por ambiente. Começa no Workers Free; nenhum limite do Free fica fixo no código, e a migração para o Paid é configuração + deploy (ADR-032). Fronteiras de módulo explícitas no código; sem microserviços. Um deploy serve:

- API HTTP (Hono) em `/api/*`;
- manifests PWA e ícones gerados por tenant;
- SPA React (static assets via Cloudflare Vite Plugin);
- handler `scheduled()` (Cron Trigger) que executa o **agendador de jobs limitado** (§7);
- consumidor de Queue opcional para notificações (§7).

## 2. Planos lógicos

| Plano | Host / caminho | Público | Responsabilidade |
|---|---|---|---|
| Control Plane | `admin.<root>` (`/admin/`) | Dono da plataforma | Tenants, domínios, módulos, planos, assinaturas, indicadores |
| Tenant — equipe | `<slug>.<root>/painel/` (somente host canônico; em domínio próprio redireciona — ADR-029) | Proprietário, gerente, recepção, profissional | Agenda, cadastros, configurações, relatórios |
| Tenant — público | `<tenant-host>/agendar/` (`/` redireciona) | Cliente final (sem login) | Página de agendamento, consulta/cancelamento por link seguro |

`<tenant-host>` = `<slug>.<root>` ou domínio próprio (Cloudflare for SaaS). `<root>` e o host admin vêm da configuração do ambiente — nunca do código ([ENVIRONMENTS.md](ENVIRONMENTS.md), [DNS_ROUTING.md](DNS_ROUTING.md)). Um Worker por ambiente atende todos os tenants.

## 3. Fluxo de request

```
Request
  │
  ├─ asset estático encontrado? ── sim ──► servido sem invocar o Worker (grátis)
  │
  └─ Worker
       requestId
       tenantResolver(Host)      → TenantContext | PlatformContext | 404
       session (cookie)          → valida sessão ↔ tenant
       rbac                      → permissões efetivas + escopo de unidade
       requireModule(id)         → 404 MODULE_DISABLED (+ motivo, ADR-026)
       rota → service → repo (sempre recebe ctx)
```

Rotas:

- `/api/admin/*` — só no host admin; sessão de `platform_users`.
- `/api/t/*` — painel do tenant; sessão de `users` do tenant.
- `/api/public/*` — página pública; sem sessão; Turnstile + rate limit nas escritas.
- `/agendar/manifest.webmanifest`, `/painel/manifest.webmanifest`, `/icons/*` — white-label por tenant.
- `/api/webhooks/<provider>` — webhooks de pagamento (assinatura + idempotência).

## 4. Camadas

Aplicadas na proporção da complexidade (ADR-005):

| Camada | Onde | Regra |
|---|---|---|
| Domain | `packages/domain` | TS puro, sem I/O. Disponibilidade, slots, ciclo de vida do agendamento, recorrência, RBAC, precedência de módulos, dinheiro, timezone. |
| Application | `worker/modules/<m>/service.ts` | Casos de uso, transações (`db.batch`), outbox. |
| Infrastructure | `worker/modules/<m>/repo.ts`, `worker/infra/*` | Drizzle/D1, R2, Queue, adapters externos. |
| Presentation | `worker/modules/<m>/routes.ts`, `src/modules/<m>` | Hono + Zod; React. |

CRUDs simples podem ter apenas `routes → service → repo`.

## 5. Estrutura de pastas

```
orbia/
  apps/platform/                 # único deploy
    agendar/ painel/ admin/      # index.html de cada entrada (URL = diretório; F1 etapa 3)
    src/                         # React
      entries/agendar/           # PWA cliente final (escopo /agendar/)
      entries/painel/            # PWA equipe (escopo /painel/)
      entries/admin/             # control plane (sem PWA)
      sw/agendar.ts  sw/painel.ts  # Service Workers independentes
      modules/<modulo>/          # páginas, rotas lazy, componentes
      shared/  components/ui/  styles/
    worker/
      index.ts                   # Hono app + scheduled() + queue()
      middleware/                # tenant, session, rbac, module-guard, rate-limit, origin-check
      modules/<modulo>/          # manifest.ts, routes.ts, service.ts, repo.ts
      modules/registry.ts        # Module Registry
      jobs/                      # agendador limitado e jobs (ADR-027)
      platform/                  # control plane
      infra/                     # email, whatsapp, push, payments, cloudflare-saas
    wrangler.jsonc
    vite.config.ts
  packages/
    domain/                      # regras de negócio puras
    db/                          # schema Drizzle (control.ts, tenant.ts), migrations, seed
    contracts/                   # schemas Zod compartilhados front/back
  e2e/                           # Playwright
  docker-compose.yml
  docs/
```

Pacotes existem apenas para código puro ou compartilhado entre front e back (ADR-006).

## 6. Bindings Cloudflare previstos

| Binding | Tipo | Uso |
|---|---|---|
| `DB_CONTROL` | D1 | Control plane, estado de provisionamento, progresso de jobs |
| `DB_TENANT` | D1 | Dados dos estabelecimentos |
| `FILES` | R2 | Logos, favicons, imagens |
| `ASSETS` | Static assets | SPA |
| `RATE_LIMITER` | Rate limiting | Sujeito ao spike 2 |
| `NOTIFY_QUEUE` | Queue (opcional) | Só com `NOTIFICATIONS_VIA_QUEUE=true` (spike 12) |
| KV | — | Não usado no caminho quente (ADR-008) |

## 7. Processamento assíncrono (ADR-009, ADR-027)

**Restrição:** cada execução de Cron Trigger no Free tem **10 ms de CPU**. Nenhuma execução precisa concluir um trabalho inteiro.

```
Cron (* * * * *, um por ambiente)
  ├─ dispatcher da outbox      lote fixo (ex.: 10), máx. 2 por tenant, claim + lease
  └─ 1 job de manutenção        rodízio por minuto:
        expirar holds/aprovações · estender séries · retomar operações de série
        reconciliar módulos/tenants · polling de domínios · reembolsos pendentes
        limpeza de retenção
```

- **Outbox transacional:** eventos gravados no mesmo `db.batch()` da mudança de estado; lembretes como linhas com `next_attempt_at` futuro.
- **Idempotência:** claim por `UPDATE … RETURNING` com lease; chave de idempotência = `outbox.id` no provedor; jobs idempotentes por estado ou chave única.
- **Progresso:** `control.job_state` (cursor + lease) para jobs que percorrem coleções.
- **Justiça entre tenants:** seleção com `ROW_NUMBER() OVER (PARTITION BY tenant_id)`.
- **Cloudflare Queues quando adequado:** o cron publica IDs já reivindicados e o consumidor envia. Desligado por padrão; depende do spike 12 e da cota de 10 mil operações/dia.
- **Correção não depende do cron:** prazos vencidos valem na leitura e na gravação ([SCHEDULING.md §4.4](SCHEDULING.md#44-expiração-sem-depender-do-cron)).

Detalhes e SQL em [CLOUDFLARE_LIMITS.md §5](CLOUDFLARE_LIMITS.md#5-cron-e-processamento-assíncrono-adr-027).

## 8. Frontend

- Vite multi-page com 3 entradas HTML (`/agendar/`, `/painel/`, `/admin/`).
- `GET /api/t/bootstrap` entrega tenant (branding), módulos efetivos com motivo e permissões efetivas; menu e rotas lazy montados a partir disso.
- O frontend nunca é a barreira de segurança.
- Design system: Tailwind + shadcn/ui, tokens de cor do branding do tenant (CSS variables).
- Locale `pt-BR`, moeda BRL, timezone da unidade.

## 9. Tempo

- Instantes em UTC (epoch ms, `integer`).
- Jornadas e horários em hora local (`HH:mm`) + timezone IANA da unidade.
- Conversão com `Intl` e `@date-fns/tz`.

## 10. PWAs (ADR-010 — provisório até testes reais)

| | PWA pública | PWA da equipe |
|---|---|---|
| Caminho | `/agendar/` | `/painel/` |
| Manifest | `/agendar/manifest.webmanifest` | `/painel/manifest.webmanifest` |
| `id` / `scope` / `start_url` | `/agendar/` | `/painel/` |
| Service Worker | `/agendar/sw.js`, `scope: /agendar/` | `/painel/sw.js`, `scope: /painel/` |
| Cache | precache de assets da entrada; catálogo público SWR | precache de assets da entrada; API NetworkOnly |
| Offline | consulta de dados já carregados; **reserva bloqueada** | agenda já carregada (leitura); escrita bloqueada |
| Push | cliente final (opt-in) | equipe |

- Escopos **disjuntos**: nenhum SW em `/`; `/` faz 302 para `/agendar/`. Cada SW fica no próprio diretório (escopo máximo = diretório, sem `Service-Worker-Allowed`).
- Manifests gerados pelo Worker por tenant; `vite-plugin-pwa` (`injectManifest`) gera um SW por entrada.
- Atualização: aviso "nova versão disponível", sem `skipWaiting` silencioso; cada PWA atualiza de forma independente.
- iOS: push só com o app adicionado à Tela de Início (iOS 16.4+).

Caminhos `/agendar/` e `/painel/` **aprovados**; a arquitetura de duas PWAs continua **não validada** até o spike 10 ([F1_PLAN.md](F1_PLAN.md#spike-10--duas-pwas)) ser concluído com evidências.

**Validação obrigatória (spike 10 na F1 com manifests mínimos; repetida na F5):**

| Teste | Chrome Android | Chrome/Edge desktop | Safari iOS 16.4+ | Samsung Internet | Automatizado |
|---|---|---|---|---|---|
| Instalar a pública e a da equipe no mesmo hostname | manual | manual | manual | manual | — |
| Cada app abre no próprio `start_url` e permanece no próprio escopo | manual | manual | manual | manual | parcial |
| SW de `/agendar/` não controla `/painel/` e vice-versa | — | — | — | — | Playwright (`navigator.serviceWorker.controller`) |
| Manifest válido e `id` distinto | — | — | — | — | Playwright + Lighthouse |
| Atualizar uma PWA não afeta a outra | manual | manual | manual | manual | parcial |
| Push recebido em cada app | manual | manual | manual (instalado) | manual | — |

Resultados registrados em DECISIONS (spike 10). **Sem esses testes o ADR-010 não é aceito.**

## 11. Segurança (resumo)

Detalhes em [MULTITENANCY.md](MULTITENANCY.md) e ADRs.

- Sessões opacas, token hash SHA-256 no D1, cookie `__Host-` (Secure, HttpOnly, SameSite=Lax); nomes distintos para plataforma e tenant.
- CSRF: SameSite=Lax + checagem de `Origin` em métodos mutáveis.
- **Autenticação da equipe: hipótese pendente de validação (ADR-012, ADR-029).** Passkeys + código de uso único por e-mail, sem senha no Free; equipe sempre no host canônico `<slug>.<root>` com RP ID da plataforma. Fluxos, recuperação e anti-abuso em [AUTHENTICATION.md](AUTHENTICATION.md). PBKDF2 com 600 mil iterações não cabe em 10 ms de CPU (147 ms medidos localmente) e não será reduzido.
- Página pública: Turnstile + rate limit.
- Webhooks: assinatura do provedor + idempotência por `event_id`.
- Segredos via `wrangler secret`; `.dev.vars` fora do git.
- LGPD: minimização, consentimento, exportação/anonimização, retenção; **sem dados clínicos no MVP**.
