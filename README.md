# Orbia

SaaS de agendamento para salões e manicures. Multiempresa por slug (`/:slug`), módulos contratáveis por empresa.

**Stack:** 1 Cloudflare Worker (Hono) + Static Assets (React/Vite SPA) + 1 D1.

## Rodar

```powershell
npm install
copy .dev.vars.example .dev.vars   # segredo local SETUP_TOKEN
npm run db:migrate   # aplica migrations no D1 local (.wrangler/)
npm run dev          # http://localhost:5173
```

1º admin local (uma vez): `POST /api/auth/setup` com header `x-setup-token` e `{ "email", "password" }`. Credenciais de teste usadas em dev estão em `.dev.vars.example`.

Ou com Docker: `docker compose up` (mesma porta). Migration nova: `docker compose exec app npm run db:migrate`.

- `/admin`: painel da plataforma (empresas, status, módulos, acessos da equipe)
- `/:slug`: página da empresa para clientes
- `/:slug/painel`: painel da empresa

Testes: `npm test` · Tipos: `npm run typecheck`

PWA: o service worker só registra no build de produção. Para testar: `npm run build; npm run preview` (http://localhost:4173).

## Estrutura

```
worker/index.ts     rotas da API (/api/admin, /api/t/:slug)
worker/auth.ts      login, sessão (cookie), PBKDF2, requireAuth(), rate limit
worker/tenancy.ts   resolução do slug, empresa inativa, requireModule()
worker/modules.ts   catálogo de módulos e dependências
worker/customers.ts módulo clientes (/api/t/:slug/clientes)
worker/scheduling.ts módulo agendamento (/agenda painel, /agendar público)
worker/time.ts      hora local da empresa ↔ UTC
migrations/         SQL do D1 (uma migration nova por mudança)
src/                React (admin.tsx, tenant.tsx)
test/               vitest rodando no workerd com D1 real
```

## Regras que não podem quebrar

- `tenant_id` sempre vem do slug resolvido no servidor, nunca do body; toda query filtra por ele.
- Empresa inativa: 403 em toda rota `/api/t/:slug`.
- Módulo não contratado: 403 via `requireModule()` (não basta esconder no menu).
- Remover empresa apaga tudo em cascata e exige digitar o slug.
- Reserva: checagem de sobreposição e INSERT num único statement (`book()` em scheduling.ts). Nunca separar em SELECT + INSERT.
- Horários gravados em UTC; expediente em minutos locais no fuso da empresa.
- Acesso: `/api/admin/*` só admin da plataforma; `/api/t/:slug/clientes|agenda/*` só equipe da empresa (ou admin). Públicos: `GET /api/t/:slug`, manifests e `/api/t/:slug/agendar/*`.

## Notas

- `@cloudflare/vite-plugin` fixado em v1: o v2 exige `cloudflare.config.ts` (CLI `cf`) e deixa de ler `wrangler.jsonc`. Migrar quando valer a pena.

## Deploy (Cloudflare)

Uma vez:

```powershell
npx wrangler login
npx wrangler d1 create orbia          # copiar o database_id para wrangler.jsonc
npx wrangler d1 migrations apply orbia --remote
npx wrangler secret put SETUP_TOKEN   # valor longo e aleatório
npm run deploy
```

Depois, criar o 1º admin (troque URL, e-mail e senha):

```powershell
Invoke-RestMethod -Method Post -Uri https://orbia.<sua-conta>.workers.dev/api/auth/setup -Headers @{ 'x-setup-token' = '<SETUP_TOKEN>' } -ContentType 'application/json' -Body '{"email":"voce@exemplo.com","password":"<senha forte>"}'
```

Atualizações: `npx wrangler d1 migrations apply orbia --remote` (se houver migration nova) e `npm run deploy`.

Estado e histórico: [docs/SESSION_LOG.md](docs/SESSION_LOG.md).
