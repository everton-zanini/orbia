# Roadmap

```
F0 Docs ─► F1 Fundação ─► F2 Painel central ─► F3 Tenant ─► F4 Motor de agenda ─► F5 PWA/Notificações ─► F6 Comercialização ─► F7 Módulos extras
```

| Fase | Entregas | Depende de | Critério de pronto | Status |
|---|---|---|---|---|
| **F0** Descoberta | README, docs de arquitetura, banco, multi-tenancy, módulos, agenda, limites, decisões, roadmap | — | Docs revisados pelo usuário | **concluída (aguarda revisão)** |
| **F1** Fundação | npm workspaces; Vite + React + TS + Tailwind + shadcn; Cloudflare Vite Plugin; Hono; Drizzle + 2 D1 locais; migrations; seed (admin + 2 tenants); middleware de tenant; sessões + login (admin e tenant); RBAC base; registry de módulos (esqueleto); Docker Compose (Mailpit); ESLint; Vitest (pool workers); Playwright; CI GitHub Actions; spikes 1–7 | F0 | `docker compose up -d && npm run dev` sobe tudo; isolamento e login testados; spikes registrados | pendente |
| **F2** Painel central | Login admin, dashboard, CRUD de tenant, branding (R2), subdomínio, catálogo de módulos, enable/disable com DAG, associação de plano | F1 | Tenant criado no admin abre em `slug.localhost` com módulos corretos | pendente |
| **F3** Tenant | Unidades, usuários, perfis custom, permissões por unidade, serviços, profissionais/recursos, clientes, configurações, bootstrap/menu dinâmico | F2 | Testes de permissão por unidade e isolamento | pendente |
| **F4** Agenda | Disponibilidade, ocupação por slots, calendário, página pública, auto/manual, cancelar/reagendar, recursos avançados, recorrência | F3 | Testes de concorrência, combos, buffers, tz, recorrência; medição real de escrita | pendente |
| **F5** PWA e notificações | Manifest dinâmico, service workers, outbox + cron, e-mail, push, adapter WhatsApp, logs, reenvio | F4 | Outbox sem perda; push funcionando em Android/desktop | pendente |
| **F6** Comercialização | Planos, assinaturas, limites, cobrança SaaS, financeiro, pagamentos online, webhooks, holds, suspensão, domínios próprios, relatórios | F4, F5, domínio real | Webhook idempotente; domínio próprio ativado de verdade | pendente |
| **F7** Módulos extras | Estoque, fidelidade, marketing, avaliações | F6 | Por módulo | pendente |

## Ordem interna da F1

1. Workspaces, TypeScript, ESLint, Prettier.
2. `packages/db`: schema control + tenant (núcleo: tenants, domains, modules, tenant_modules, platform_users/sessions, units, users, sessions, roles, permissions); migrations; seed.
3. Worker Hono: `AppConfig` (Zod, por ambiente), requestId, tenantResolver por `tenant_domains`, override de dev, erros tipados; `wrangler.jsonc` com LOCAL/DEVELOPMENT/STAGING/PRODUCTION; scripts `build:<env>`, `deploy:<env>`, `db:migrate:<env>`.
4. Sessões e login (admin e tenant); hash de senha (spike 1).
5. RBAC base e `requireModule`; registry com módulos core.
6. React multi-entry (public/painel/admin) com telas de login e "olá, tenant".
7. Docker Compose (Mailpit), `.dev.vars.example`, scripts.
8. Testes: unitários (domain), integração (pool workers: isolamento, login, módulos), e2e (login nos dois tenants).
9. CI (typecheck, lint, test, build, e2e).
10. Spikes 2–7 e registro em DECISIONS.

## Spikes (pass/fail)

| # | Pergunta | Como verificar |
|---|---|---|
| 1 | PBKDF2 cabe em 10 ms CPU? | Deploy em `workers.dev` (conta Free), medir CPU no dashboard para 50k/100k/210k iterações |
| 2 | Rate limiting binding funciona no Free? | Deploy com binding; exceder limite e observar resposta |
| 3 | Cache API funciona em rotas de zona? | Requer domínio na Cloudflare; em `workers.dev` não há cache — até lá, só cache em memória |
| 4 | Triggers SQLite no D1? | Migration com `CREATE TRIGGER … RAISE(ABORT)` local e remoto (só se plano B) |
| 5 | Mailpit via HTTP a partir do workerd? | `fetch` ao `POST /api/v1/send` do Mailpit no dev |
| 6 | Web Push em Workers? | Enviar push para Chrome com lib baseada em WebCrypto |
| 7 | Vite Plugin + 3 entradas + `*.localhost`? | `npm run dev` servindo os três hosts com HMR |

## Pendências do usuário

| Pendência | Necessária em |
|---|---|
| Revisar docs da F0 | Antes da F1 |
| Executar `git init` (bloqueado para o agente nesta sessão) | Antes da F1 |
| Conta Cloudflare Free de dev/staging (spikes 1, 2, 6) | F1 |
| Conta Cloudflare Free separada para produção (ADR-020) | Antes do 1º deploy de produção |
| Domínio de produção na Cloudflare | Obrigatório na F6 (Cloudflare for SaaS) |
| Domínio de staging separado (ADR-017) | Staging (F2) |
| Provedor de e-mail em produção (Resend/SES/Postmark) | F5 |
| Provedor de WhatsApp (Meta Cloud API ou BSP) | F5 |
| Gateway de pagamento (Asaas ou Mercado Pago) | F6 |
| Termos de uso, política de privacidade, DPA | Antes do primeiro cliente real |
