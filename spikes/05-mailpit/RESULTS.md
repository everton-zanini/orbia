# Spike 5 — Resultados

**Data:** 2026-12-09 (America/Sao_Paulo). **Resultado: APROVADO [LOCAL]** para o escopo de desenvolvimento.

## Ambiente

| Item | Valor |
|---|---|
| SO | Windows 11 Pro (host); Debian bookworm (container `node:24-bookworm-slim`) |
| Node | 24.21.0 (host); 24.23.0 (container) |
| Vite / Cloudflare Vite Plugin / workerd | 8.4.2 / 1.72.1 / 1.20261201.1 (`compatibility_date` 2026-12-01) |
| Mailpit | v1.34.1 (Docker Compose) |
| URL do Mailpit vista pelo Worker | nativo: `http://localhost:8025` (`wrangler.jsonc`); container: `http://mailpit:8025` (`MAILPIT_API_URL` do processo, aplicado via `cloudflare({ config })` em `vite.config.ts`) |

## Execuções

| # | Modo | Comando | Resultado | Evidência |
|---|---|---|---|---|
| 1 | Windows nativo, `vite dev` | `smoke.mjs 5173 http://localhost:8025` | **OK** | `201 {"id":"349PoUyYSz42eE3WVpVraK"}`; Mailpit: From `no-reply@localhost`, To `dev@localhost`, Subject `Spike 5 — c6faefcf-…`, Date `2026-12-09T16:21:13Z` |
| 2 | Windows nativo, Mailpit parado | `smoke.mjs 5173 --expect-failure` | **OK** | `502 {"error":{"code":"EMAIL_SEND_FAILED",…}}`; log do Worker `{"msg":"mailpit inacessível","cause":"Error: Network connection lost."}`; Worker seguiu atendendo |
| 3 | Windows nativo, após religar o Mailpit | idem #1 | **OK** | mensagem recebida |
| 4 | Windows nativo, `vite preview` (build) | `smoke.mjs 4173 http://localhost:8025` | **OK** | mensagem recebida |
| 5 | Container (`app`), chamado do host | `smoke.mjs 5173 http://localhost:8025` | **OK** | `ID=21S4rf0ENxqnU3I1L5fSBx`, Date `2026-12-09T16:32:25Z`; o Worker no container enviou para `mailpit:8025` |
| 6 | Container, chamado de dentro do container | `docker compose exec app node … http://mailpit:8025` | **OK** | mensagem recebida |

As mensagens de teste foram apagadas do Mailpit ao final (`DELETE /api/v1/messages`).

## Conclusão

- O `fetch` do workerd local alcança o Mailpit pela API HTTP nos dois modos; o recebimento foi conferido na API do Mailpit, não só pelo status da rota.
- Critério **A13** do F1_PLAN ("Mailpit recebe e-mail enviado pelo Worker no LOCAL") atendido [LOCAL].

## Limitações e o que não foi testado

- **SMTP a partir do workerd** (`cloudflare:sockets`): não testado — não é o mecanismo previsto (DECISIONS linha 5). O ROADMAP cita "HTTP/SMTP"; divergência documental registrada para decisão.
- **[DEV-REMOTO]:** não executado (sem conta Cloudflare). O Mailpit não é acessível a partir da rede da Cloudflare; o adapter é só de desenvolvimento (`config.ts` recusa `MAILPIT_API_URL` fora de `local`/`test`).
- **Provedor de e-mail de produção:** pendente de escolha; a interface de envio definitiva (adapter de produção, outbox) é da F2/F5.
- Sem retry nem idempotência no envio (fora do escopo da etapa 3).
