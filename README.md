# Orbia

Plataforma SaaS multi-tenant e white-label de agendamentos para barbearias, salões, clínicas, studios e profissionais autônomos.

> **Status:** documentação de arquitetura aprovada (F0.2 aprovada em 27/11/2026). F1 (fundação técnica) planejada e aprovada em [docs/F1_PLAN.md](docs/F1_PLAN.md), não iniciada — aguarda autorização explícita — não há código executável. Estado detalhado e ponto de retomada: [docs/SESSION_LOG.md](docs/SESSION_LOG.md).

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

## Como rodar (previsto ao fim da F1)

```bash
npm ci
docker compose up -d          # Mailpit em http://localhost:8025
npm run db:migrate:local      # aplica migrations nas D1 locais
npm run db:seed:local         # 2 estabelecimentos de teste
npm run dev                   # http://admin.localhost:5173, http://tenant-a.localhost:5173/agendar/ e /painel/
```

Pré-requisitos: Node 22+ (testado com 24), npm 10+, Docker com Compose v2+.
