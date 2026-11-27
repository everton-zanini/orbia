# Arquitetura

## 1. Estilo

**Modular monolith** em um único Cloudflare Worker. Fronteiras de módulo explícitas no código; sem microserviços. Um deploy serve:

- API HTTP (Hono) em `/api/*`;
- manifest PWA e ícones gerados por tenant;
- SPA React (static assets via Cloudflare Vite Plugin);
- handler `scheduled()` (Cron Trigger) para tarefas assíncronas.

## 2. Planos lógicos

| Plano | Host | Público | Responsabilidade |
|---|---|---|---|
| Control Plane | `admin.<root>` | Dono da plataforma | Tenants, domínios, módulos, planos, assinaturas, indicadores |
| Tenant — equipe | `<tenant-host>/painel/` | Proprietário, gerente, recepção, profissional | Agenda, cadastros, configurações, relatórios |
| Tenant — público | `<tenant-host>/` | Cliente final (sem login) | Página de agendamento, consulta/cancelamento por link seguro |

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
       session (cookie __Host-)  → valida sessão ↔ tenant
       rbac                      → permissões efetivas + escopo de unidade
       requireModule(id)         → 404 MODULE_DISABLED
       rota → service → repo (sempre recebe ctx)
```

Rotas:

- `/api/admin/*` — só no host admin; sessão de `platform_users`.
- `/api/t/*` — painel do tenant; sessão de `users` do tenant.
- `/api/public/*` — página pública; sem sessão; Turnstile + rate limit nas escritas.
- `/manifest.webmanifest`, `/icons/*` — white-label por tenant.

## 4. Camadas

Aplicadas na proporção da complexidade (ver ADR-005):

| Camada | Onde | Regra |
|---|---|---|
| Domain | `packages/domain` | TS puro, sem I/O, sem dependência de runtime. Disponibilidade, slots, recorrência, RBAC, dinheiro, timezone. |
| Application | `worker/modules/<m>/service.ts` | Orquestra casos de uso, transações (`db.batch`), outbox. |
| Infrastructure | `worker/modules/<m>/repo.ts`, `worker/infra/*` | Drizzle/D1, R2, adapters externos. |
| Presentation | `worker/modules/<m>/routes.ts`, `src/modules/<m>` | Hono + Zod; React. |

CRUDs simples podem ter apenas `routes → service → repo`. Agenda, recorrência, pagamentos e RBAC usam o domínio puro.

## 5. Estrutura de pastas

```
orbia/
  apps/platform/                 # único deploy
    src/                         # React
      entries/public/            # PWA cliente final (escopo /)
      entries/painel/            # PWA equipe (escopo /painel/)
      entries/admin/             # control plane
      modules/<modulo>/          # páginas, rotas lazy, componentes
      shared/  components/ui/  styles/
    worker/
      index.ts                   # Hono app + scheduled()
      middleware/                # tenant, session, rbac, module-guard, rate-limit, origin-check
      modules/<modulo>/          # manifest.ts, routes.ts, service.ts, repo.ts
      modules/registry.ts        # Module Registry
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

Pacotes existem apenas para código puro ou compartilhado entre front e back. Adapters de integração ficam no worker até haver um segundo consumidor (ADR-006).

## 6. Bindings Cloudflare previstos

| Binding | Tipo | Uso |
|---|---|---|
| `DB_CONTROL` | D1 | Control plane |
| `DB_TENANT` | D1 | Dados dos estabelecimentos |
| `FILES` | R2 | Logos, favicons, imagens |
| `ASSETS` | Static assets | SPA |
| `RATE_LIMITER` | Rate limiting | Sujeito ao spike 2 |
| KV | — | Não usado no caminho quente (ADR-008) |

Cron: um único trigger `* * * * *` multiplexado (outbox, holds expirados, lembretes, extensão de séries, polling de domínios, limpeza de logs).

## 7. Frontend

- Vite multi-page com 3 entradas HTML.
- `GET /api/t/bootstrap` entrega tenant (branding), módulos ativos e permissões efetivas; menu e rotas lazy são montados a partir disso.
- O frontend nunca é a barreira de segurança: toda autorização é revalidada no backend.
- Design system: Tailwind + shadcn/ui, tokens de cor alimentados pelo branding do tenant (CSS variables).
- Locale `pt-BR`, moeda BRL, timezone do tenant/unidade.

## 8. Tempo

- Instantes em UTC (epoch ms, `integer`).
- Horários de funcionamento em hora local (`HH:mm`) + IANA timezone do tenant, com override por unidade.
- Conversão com `Intl` e `@date-fns/tz` (compatíveis com Workers).

## 9. Segurança (resumo)

Detalhes em [MULTITENANCY.md](MULTITENANCY.md) e ADRs.

- Sessões opacas, token hash SHA-256 no D1, cookie `__Host-` (Secure, HttpOnly, SameSite=Lax).
- CSRF: SameSite=Lax + checagem de `Origin` em métodos mutáveis.
- Senhas: PBKDF2-SHA256 (WebCrypto), iterações calibradas no spike 1.
- Página pública: Turnstile + rate limit.
- Webhooks: assinatura do provedor + idempotência por `event_id`.
- Segredos via `wrangler secret`; `.dev.vars` fora do git.
- LGPD: minimização, consentimento, exportação/anonimização, retenção; **sem dados clínicos no MVP**.
