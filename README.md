# Orbia

Plataforma SaaS multi-tenant e white-label de agendamentos para barbearias, salões, clínicas, studios e profissionais autônomos.

> **Status:** Fase 0 (descoberta e arquitetura) concluída. Fase 1 (fundação) ainda não iniciada — não há código executável.

## Visão rápida

- **Control Plane** (`admin.<domínio>`): proprietário da plataforma gerencia estabelecimentos, módulos, planos, assinaturas e domínios.
- **Tenant Plane** (`<slug>.<domínio>` ou domínio próprio): cada estabelecimento tem painel da equipe (`/painel/`) e página pública de agendamento (`/`).
- Aplicação única, tenant identificado pelo hostname. Isolamento lógico por `tenant_id`, reforçado por FKs compostas no banco.

## Stack

| Camada | Tecnologia |
|---|---|
| Frontend | React, TypeScript, Vite, Tailwind CSS, shadcn/ui, vite-plugin-pwa (injectManifest) |
| Backend | Cloudflare Workers, Hono, Zod |
| Dados | Cloudflare D1 (2 bases: `control` e `tenant`), Drizzle ORM, R2 (arquivos) |
| Assíncrono | Cron Trigger (1/min) drenando outbox; Queues só quando o volume justificar |
| Testes | Vitest (`@cloudflare/vitest-pool-workers`), Playwright |
| Dev | Wrangler + Cloudflare Vite Plugin; Docker Compose para serviços de apoio (Mailpit) |

**Restrição de projeto:** operar dentro do **Cloudflare Workers Free**. Ver [docs/CLOUDFLARE_LIMITS.md](docs/CLOUDFLARE_LIMITS.md).

## Documentação

| Documento | Conteúdo |
|---|---|
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Visão geral, camadas, pastas, fluxo de request |
| [DATABASE.md](docs/DATABASE.md) | Modelo de dados, convenções, índices, migrations |
| [MULTITENANCY.md](docs/MULTITENANCY.md) | Resolução de tenant, isolamento, sessões, testes |
| [MODULES.md](docs/MODULES.md) | Module Registry, core kernel, dependências |
| [SCHEDULING.md](docs/SCHEDULING.md) | Motor de agenda, anti-conflito, recorrência |
| [ENVIRONMENTS.md](docs/ENVIRONMENTS.md) | LOCAL/DEVELOPMENT/STAGING/PRODUCTION, variáveis, override de dev, testes sem domínio |
| [DNS_ROUTING.md](docs/DNS_ROUTING.md) | DNS, Workers Routes, Cloudflare for SaaS, certificados |
| [CLOUDFLARE_LIMITS.md](docs/CLOUDFLARE_LIMITS.md) | Limites do Free, orçamento de escrita, gatilho para Paid |
| [DECISIONS.md](docs/DECISIONS.md) | Registro de decisões arquiteturais (ADRs) |
| [ROADMAP.md](docs/ROADMAP.md) | Fases, dependências, spikes, pendências |

## Como rodar (previsto ao fim da Fase 1)

```bash
npm install
docker compose up -d      # Mailpit em http://localhost:8025
npm run db:migrate        # aplica migrations nas D1 locais
npm run db:seed           # admin + 2 estabelecimentos demo
npm run dev               # http://admin.localhost:5173, http://barbearia-demo.localhost:5173
```

Pré-requisitos: Node 22+ (testado com 24), npm 10+, Docker com Compose v2+.
