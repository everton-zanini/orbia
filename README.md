# Orbia

Plataforma SaaS multi-tenant e white-label de agendamentos para barbearias, salões, clínicas, studios e profissionais autônomos.

> **Status:** documentação de arquitetura aprovada (F0.2 aprovada em 27/11/2026). F1 (fundação técnica) **em andamento** conforme [docs/F1_PLAN.md](docs/F1_PLAN.md): etapas 1 e 2 concluídas; etapa 3 (React + Vite + Workers, spikes 5 e 7) implementada e em revisão; ainda sem funcionalidade de produto. Estado detalhado e ponto de retomada: [docs/SESSION_LOG.md](docs/SESSION_LOG.md).

## Visão rápida

- **Control Plane** (`admin.<domínio>`): proprietário da plataforma gerencia estabelecimentos, módulos, planos, assinaturas e domínios.
- **Tenant Plane**: cada estabelecimento tem a PWA pública de agendamento (`/agendar/`, no subdomínio `<slug>.<domínio>` ou em domínio próprio) e a PWA da equipe (`/painel/`, sempre no subdomínio da plataforma), com manifests e Service Workers independentes.
- Aplicação única, tenant identificado pelo hostname via `tenant_domains`. Isolamento lógico por `tenant_id`, reforçado por chaves com `tenant_id` como prefixo e FKs compostas no banco.

## Stack

| Camada | Tecnologia |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS, shadcn/ui, PWA (injectManifest; geração de dois SWs em validação) |
| Backend | Cloudflare Workers, Hono, Zod |
| Dados | Cloudflare D1 (2 bases: `control` e `tenant`), Drizzle ORM, R2 (arquivos) |
| Assíncrono | Outbox transacional; Cron Trigger (1/min) para tarefas periódicas e processamento **em lotes limitados**, idempotente e com controle de progresso; Cloudflare Queues quando adequado. Nunca depende de uma única execução do cron para drenar a outbox |
| Testes | Vitest (`@cloudflare/vitest-pool-workers`), Playwright |
| Dev | Wrangler + Cloudflare Vite Plugin; Docker Compose para serviços de apoio (Mailpit, aprovado para desenvolvimento) |

**Cloudflare:** o MVP começa no **Workers Free** (10 ms de CPU por request e por execução de cron; 100 mil escritas e 5 milhões de leituras D1/dia por conta), com as limitações documentadas. O Free **não é restrição definitiva**: segurança e confiabilidade não são sacrificadas por ele, e a migração para o Workers Paid é configuração + deploy, sem reescrita ([ADR-001](docs/DECISIONS.md), [ADR-032](docs/DECISIONS.md), [CLOUDFLARE_LIMITS.md](docs/CLOUDFLARE_LIMITS.md)).

**Autenticação da equipe:** hipótese de passkeys + código por e-mail, pendente de validação técnica ([AUTHENTICATION.md](docs/AUTHENTICATION.md), ADR-012, ADR-029).

## Documentação

| Documento | Conteúdo |
|---|---|
| [SESSION_LOG.md](docs/SESSION_LOG.md) | Diário técnico: estado atual, histórico por sessão, ponto de retomada |
| [ROADMAP.md](docs/ROADMAP.md) | Fases, dependências, spikes, pendências |
| [F1_PLAN.md](docs/F1_PLAN.md) | Plano da F1: etapas, spikes, critérios de aceite, evidências |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Visão geral, camadas, pastas, fluxo de request, processamento assíncrono, PWAs |
| [AUTHENTICATION.md](docs/AUTHENTICATION.md) | Passkeys, RP ID com múltiplos domínios, convite, recuperação, anti-abuso |
| [DATABASE.md](docs/DATABASE.md) | Modelo de dados, chaves, índices, retenção, migrations |
| [MULTITENANCY.md](docs/MULTITENANCY.md) | Resolução de tenant, isolamento, sessões, unidades, testes |
| [MODULES.md](docs/MODULES.md) | Module Registry, core kernel, precedência, ativação idempotente |
| [SCHEDULING.md](docs/SCHEDULING.md) | Motor de agenda, jornadas multiunidade, ciclo de vida, reembolsos, recorrência |
| [ENVIRONMENTS.md](docs/ENVIRONMENTS.md) | LOCAL/DEVELOPMENT/STAGING/PRODUCTION, variáveis, override de dev, testes sem domínio |
| [DNS_ROUTING.md](docs/DNS_ROUTING.md) | DNS, Workers Routes, Cloudflare for SaaS, certificados |
| [CLOUDFLARE_LIMITS.md](docs/CLOUDFLARE_LIMITS.md) | Limites do Free, memória de cálculo do D1 (hipóteses × medições), cron em lotes, portabilidade para o Paid |
| [DECISIONS.md](docs/DECISIONS.md) | Registro de decisões arquiteturais (ADRs) — fonte oficial das decisões |

## Protocolo de continuidade

Ao iniciar uma sessão de trabalho: ler `README.md`, `docs/SESSION_LOG.md`, `docs/ROADMAP.md` e os ADRs da tarefa; apresentar o resumo do estado e confirmar o ponto de retomada antes de executar. Ao encerrar: registrar a sessão no `docs/SESSION_LOG.md` (sem apagar registros anteriores). Regras completas no topo do SESSION_LOG.

## Como rodar

Pré-requisitos: Node 22.12+ (testado com 24), npm 10+, Docker com Compose v2+.

```bash
git clone <repositório> orbia && cd orbia
npm ci
docker compose up -d          # Mailpit: UI em http://localhost:8025, SMTP em localhost:1025
npm run check                 # typecheck + lint + formatação + testes unitários + build
npm run dev                   # http://admin.localhost:5173 · http://tenant-a.localhost:5173/agendar/ e /painel/
```

Hosts locais (tenants fixos em memória até a etapa 4/5): `admin.localhost`, `tenant-a.localhost`, `tenant-b.localhost` e `custom-tenant-a.localhost` (simula domínio próprio do tenant A). Em `localhost:5173`, `/__dev/tenant/<slug>` ativa o override de dev e `/__dev/tenant` o desfaz. Build de produção local: `npm run build && npm run preview -w @orbia/platform` (porta 4173). Cron local: `curl "http://localhost:5173/cdn-cgi/local/scheduled"`.

Ferramentas fora do navegador não resolvem `*.localhost`: use o header `Host` (`curl -H "Host: tenant-a.localhost" http://localhost:5173/api/public/bootstrap`). No Windows, o Vite escuta em `localhost` (IPv6 `::1`); use `localhost`, não `127.0.0.1`.

Ainda não implementados (placeholders que falham com a etapa indicada): `db:generate`/`db:migrate:local` (etapa 4), `db:seed:local` (etapa 5), `test:integration`/`e2e` (etapa 6).

### Variáveis locais

As variáveis do LOCAL já estão em `apps/platform/wrangler.jsonc`. Segredos locais (quando existirem) vão em `apps/platform/.dev.vars` (ignorado pelo git), a partir de `apps/platform/.dev.vars.example`; valores do `.dev.vars` sobrescrevem os do `wrangler.jsonc`. Referência: [ENVIRONMENTS.md](docs/ENVIRONMENTS.md) §2.

### Mailpit (e-mail local)

- Só escuta em `127.0.0.1` (a UI não tem autenticação). Mensagens persistem no volume `orbia_mailpit-data`.
- Teste rápido de SMTP (curl com suporte a SMTP; no Windows, Git Bash):

  ```bash
  printf 'Subject: teste\r\n\r\nolá\r\n' > /tmp/teste.eml
  curl --url smtp://localhost:1025 --mail-from dev@orbia.test --mail-rcpt equipe@orbia.test -T /tmp/teste.eml
  curl http://localhost:8025/api/v1/messages      # ou abrir http://localhost:8025
  ```

- O Worker envia e-mail de desenvolvimento pela API HTTP do Mailpit (spike 5): `curl -X POST -H "Host: localhost" http://localhost:5173/__dev/email`.
- Parar: `docker compose down` (mantém as mensagens) · apagar tudo: `docker compose down -v`.

### Dev 100% em container (alternativa, ADR-011)

```bash
docker compose --profile container-dev build app
docker compose --profile container-dev run --rm app npm ci
docker compose --profile container-dev up app      # npm run dev em http://*.localhost:5173
```

`node_modules` do container fica no volume `orbia_node_modules`, separado do host. No container, o Vite escuta em `0.0.0.0` (`VITE_HOST`), usa polling para detectar edições feitas no Windows (`VITE_USE_POLLING`; sem ele o HMR não funciona no bind mount) e o Worker envia e-mail para `http://mailpit:8025` (`MAILPIT_API_URL`). Não rode o dev nativo e o do container ao mesmo tempo (ambos usam a porta 5173).
