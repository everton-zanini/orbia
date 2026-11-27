# Registro de decisões (ADRs)

Formato: contexto → decisão → alternativas rejeitadas → consequências. Status: `aceita`, `provisória` (depende de spike), `substituída`.

---

## ADR-001 — Operar somente no Cloudflare Free
**Status:** aceita (usuário, 27/11/2026)
**Contexto:** Free tem 100k req/dia, 10 ms CPU, 100k escritas D1/dia compartilhadas entre todos os tenants.
**Decisão:** projetar para o Free com economia de escrita, limites por plano e degradação controlada.
**Rejeitada:** lançar no Workers Paid (US$ 5/mês) — recomendada pelo arquiteto, não adotada agora.
**Consequências:** capacidade estimada ~1.500–2.500 agendamentos/dia na plataforma; gatilhos objetivos de migração em CLOUDFLARE_LIMITS §6.

## ADR-002 — Duas bases D1 (`control` e `tenant`)
**Status:** aceita
**Contexto:** 500 MB por base no Free; sharding futuro; blast radius.
**Decisão:** `DB_CONTROL` e `DB_TENANT`; função única `getTenantDb()`; coluna `tenants.db_shard`.
**Rejeitadas:** uma base (sharding futuro mais caro); uma base por tenant (máx. 10 bases; migrations N vezes).
**Consequências:** sem join/transação entre bases; provisionamento idempotente por status.

## ADR-003 — Anti-conflito por slots discretos com PK
**Status:** aceita
**Decisão:** `resource_occupancy` PK `(resource_id, slot_start)`, gravada no mesmo `db.batch()` do agendamento.
**Rejeitadas:** `INSERT … WHERE NOT EXISTS` (depende da serialização do runtime — plano B); Durable Object como lock (lock distribuído para combos, sem ganho).
**Consequências:** invariante declarativa e testável; custo de escrita proporcional à granularidade.

## ADR-004 — Core kernel fixo e dependência Pagamentos → Financeiro
**Status:** aceita
**Decisão:** unidades, serviços, profissionais, clientes, agenda, acesso e configurações não são desligáveis. `payments` depende de `finance`.
**Rejeitada:** tudo desligável; "Financeiro depende de Pagamentos" (spec original).
**Consequências:** sem estados inválidos; financeiro presencial possível sem gateway.

## ADR-005 — Camadas proporcionais à complexidade
**Status:** aceita
**Decisão:** domínio puro só para agenda, recorrência, pagamentos e RBAC; CRUDs com `routes → service → repo`.
**Rejeitada:** 4 camadas em todo módulo.

## ADR-006 — Pacotes mínimos
**Status:** aceita
**Decisão:** `packages/domain`, `packages/db`, `packages/contracts`. Adapters no worker.
**Rejeitada:** `packages/application` e `packages/integrations` (um só consumidor; application depende do runtime).

## ADR-007 — Sessões próprias com cookie `__Host-`
**Status:** aceita
**Decisão:** tokens opacos, hash SHA-256 no D1, cookie sem `Domain`, sessão amarrada ao tenant.
**Rejeitadas:** better-auth (multi-host/multi-tenant exige adaptação), Lucia (descontinuado), JWT (revogação difícil).

## ADR-008 — Cache de tenant em memória + Cache API, sem KV
**Status:** provisória (spike 3)
**Decisão:** memória 30 s + Cache API 60 s + D1. Suspensão bloqueia escrita imediatamente; leitura em até 60 s.
**Rejeitada:** KV por request (100k leituras/dia = teto de requests).

## ADR-009 — Outbox drenado por cron
**Status:** aceita
**Decisão:** `outbox` gravado no mesmo batch do evento; cron 1/min envia com retry exponencial.
**Rejeitada:** Queues para tudo (≈3 mil mensagens/dia no Free). Queue entra quando o volume justificar.

## ADR-010 — Duas PWAs no mesmo host com escopos distintos
**Status:** aceita
**Decisão:** pública com escopo `/`, equipe com escopo `/painel/`; manifest gerado pelo Worker por tenant; vite-plugin-pwa em `injectManifest`.
**Rejeitada:** subdomínio de 2º nível (fora do Universal SSL, dobra custom hostnames); manifest estático (impede white-label).

## ADR-011 — Docker para serviços de apoio, dev nativo
**Status:** aceita
**Decisão:** `docker compose up -d` sobe Mailpit; `npm run dev` nativo. Dev 100% em container documentado como alternativa (imagem Debian).
**Rejeitada:** dev só em container (file watching lento em bind mount no Windows).

## ADR-012 — Autenticação por e-mail + senha (PBKDF2)
**Status:** provisória (spike 1)
**Decisão:** PBKDF2-SHA256 via WebCrypto, iterações calibradas no deploy Free.
**Fallback:** se não couber em 10 ms com custo aceitável, login por código por e-mail; decisão volta ao usuário com números.

## ADR-013 — Produto "Orbia", domínio configurável
**Status:** aceita
**Decisão:** `PLATFORM_ROOT_DOMAIN` por ambiente (ADR-016); dev em `*.localhost`, testes em `orbia.test`.
**Consequências:** domínio real necessário para staging (F2) e Cloudflare for SaaS (F6).

## ADR-014 — Instantes em UTC, regras em hora local
**Status:** aceita
**Decisão:** epoch ms UTC no banco; horários em `HH:mm` + IANA tz; conversão com `Intl`/`@date-fns/tz`.

## ADR-015 — Sem dados clínicos no MVP
**Status:** aceita
**Decisão:** nenhum prontuário/dado de saúde. Módulo clínico futuro exige análise LGPD específica.

## ADR-016 — Configuração por ambiente, sem domínio no código
**Status:** aceita (pedido do usuário, 27/11/2026)
**Decisão:** ambientes LOCAL, DEVELOPMENT, STAGING, PRODUCTION (+ test) como `env` do `wrangler.jsonc`; domínio raiz, host admin e alvo CNAME em variáveis validadas por Zod; bases D1 e segredos separados por ambiente; tenant sempre resolvido por `tenant_domains`. Detalhes em [ENVIRONMENTS.md](ENVIRONMENTS.md).
**Consequências:** um Worker por ambiente para todos os tenants; testes usam `orbia.test`/`localhost` e não dependem de domínio real.

## ADR-017 — Staging em domínio separado
**Status:** provisória (depende de você registrar o domínio)
**Contexto:** Universal SSL cobre só raiz + 1º nível; `*.staging.orbia.com.br` exigiria Advanced Certificate Manager (pago).
**Decisão:** staging em segundo domínio (ex.: `orbia-staging.com.br`) com o mesmo desenho da produção.
**Rejeitadas:** subdomínio de 2º nível (custo do ACM); nomes achatados na zona de produção (`slug-stg.orbia.com.br`) — mistura ambientes na mesma zona e a rota `*/*` de produção.

## ADR-018 — Override de tenant apenas em ambientes de desenvolvimento
**Status:** aceita
**Contexto:** `workers.dev` oferece um único host por Worker, sem subdomínios por tenant.
**Decisão:** cookie `__dev_tenant` via `/__dev/tenant/<slug>`, aceito só com `TENANT_OVERRIDE_ENABLED=true`; o parser de config recusa a flag em staging/produção e as rotas `/__dev/*` não são registradas fora de dev.
**Rejeitadas:** um Worker por tenant em dev (contraria o modelo); identificação por caminho (`/t/<slug>`) — criaria um segundo modo de roteamento só para dev.

## ADR-019 — Rota única `*/*` por zona
**Status:** aceita
**Decisão:** rota `*/*` → Worker do ambiente, curinga DNS `*` e `customers` como AAAA `100::` proxied; fallback origin da Cloudflare for SaaS = `customers.<raiz>`. Recomendação da doc oficial de Worker como origem SaaS.
**Consequências:** nenhuma rota por cliente; rotas mais específicas sem Worker são proibidas (quebrariam custom hostnames). Guia em [DNS_ROUTING.md](DNS_ROUTING.md).

## ADR-020 — Produção em conta Cloudflare separada
**Status:** provisória (aguarda sua confirmação)
**Contexto:** cotas do Free (requests, escritas/leituras D1, crons) são por conta.
**Decisão:** conta A = PRODUCTION; conta B = DEVELOPMENT + STAGING. CI usa um token por conta.
**Rejeitada:** todos os ambientes numa conta (dev/staging consomem a cota diária da produção).
**Consequências:** custo zero; testes de carga isolados da produção; cada conta tem seus 5 slots de cron.

---

## Resultado dos spikes (preencher na F1)

| # | Spike | Resultado | Decisão |
|---|---|---|---|
| 1 | PBKDF2 em 10 ms CPU (deploy Free) | — | — |
| 2 | Rate limiting binding no Free | — | — |
| 3 | Cache API em rotas de zona/custom hostnames | — | — |
| 4 | Triggers SQLite no D1 (só se plano B) | — | — |
| 5 | Mailpit via HTTP API a partir do workerd | — | — |
| 6 | Lib de Web Push compatível com Workers | — | — |
| 7 | Vite Plugin + 3 entradas + `*.localhost` | — | — |
