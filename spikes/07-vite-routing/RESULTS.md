# Spike 7 — Resultados

**Data:** 2026-12-09 (America/Sao_Paulo). **Resultado: APROVADO [LOCAL] para Chrome (Windows) — parcial quanto à matriz de navegadores.**

## Ambiente

| Item | Valor |
|---|---|
| Host | Windows 11 Pro, Node 24.21.0, Chrome 158 (DevTools MCP, contexto isolado) |
| Container | `node:24-bookworm-slim`, Node 24.23.0, Docker Desktop 29.5.2 / Compose 5.1.4 |
| Vite / plugin / workerd | 8.4.2 / `@cloudflare/vite-plugin` 1.72.1 / 1.20261201.1 |
| Configuração de assets | `not_found_handling: "none"`, `run_worker_first: ["/", "/agendar/*", "/painel/*", "/admin/*"]` |

## Matriz HTTP (`smoke.mjs`)

| Modo | Resultado |
|---|---|
| Windows nativo, `vite dev` (5173) | **49/49 OK** |
| Windows nativo, `vite preview` do build (4173) | **49/49 OK** |
| Container `app` (`VITE_HOST=0.0.0.0`), chamado do host | **49/49 OK** |
| Container, chamado de dentro do container | **49/49 OK** |

Casos cobertos (resultado esperado = obtido em todos os modos):

| Host | `/` | `/agendar/…` | `/painel/…` | `/admin/…` | `/api/public` | `/api/t` | `/api/admin` |
|---|---|---|---|---|---|---|---|
| `admin.localhost` | 302 `/admin/` | 404 | 404 | 200 Admin (inclui deep link) | 404 | 404 | 200 |
| `tenant-a.localhost`, `tenant-b.localhost` | 302 `/agendar/` | 200 Agendamento (inclui deep link) | 200 Painel (inclui deep link com query) | 404 | 200 (slug correto, `subdomain`) | 200 | 404 |
| `custom-tenant-a.localhost` (domínio próprio simulado) | 302 `/agendar/` | 200 | **302 → `http://tenant-a.localhost:<porta>/painel/agenda?x=1`** | 404 | 200 (`custom`) | 404 | — |
| `nada.localhost`, `localhost` sem override | 404 | 404 | 404 | 404 | 404 | — | — |
| rota inexistente | 404 JSON `NOT_FOUND` | | | | | | |

Override e cookies (HTTP): `/__dev/tenant/tenant-b` → 302 com `Set-Cookie: __dev_tenant=tenant-b; Path=/; HttpOnly; SameSite=Lax` (sem `Domain`, sem `Secure` porque `COOKIE_SECURE=false` no LOCAL); cookie resolve tenant-b em `localhost`; ignorado em host de tenant; `/__dev/tenant` limpa (`Max-Age=0`); slug inexistente → 404; `X-Request-Id` presente.

Outros achados:

- `/agendar` sem barra → **307 `/agendar/`** (dev e preview; tratamento de HTML dos assets/Vite, não do Worker).
- Assets com hash (`/assets/*.js`) são servidos para **qualquer host**, inclusive desconhecido (200), sem invocar o Worker — comportamento esperado (ENVIRONMENTS §4: o shell não expõe dados).
- No dev, o HTML servido pelo Worker via `ASSETS.fetch` já vem transformado pelo Vite (`@vite/client`, `@react-refresh`).
- `/favicon.ico` → 404 (não há ícones nesta etapa; entram com o spike 10).

## Navegador (Chrome 158, Windows)

| Verificação | Resultado |
|---|---|
| `*.localhost` resolve sem configuração (`tenant-a`, `tenant-b`, `admin`, `custom-tenant-a`) | **OK** |
| `window.isSecureContext` em `http://tenant-a.localhost:5173` | **true** |
| Cookie `__Host-spike7=1; Secure; Path=/` gravado por JS em `http://tenant-a.localhost` | **aceito** |
| Cookie `Secure` enviado pelo **servidor**: `.dev.vars` temporário com `COOKIE_SECURE=true` → `Set-Cookie: __dev_tenant=tenant-b; Path=/; HttpOnly; Secure; SameSite=Lax` em `http://localhost:5173`; o Chrome guardou e reenviou (`/api/t/bootstrap` → tenant-b) | **aceito** (só `localhost`; com prefixo `__Host-` vindo do servidor e em `*.localhost`: não testado). `.dev.vars` removido após o teste |
| Cookie `Secure` comum em `http://tenant-a.localhost` | **aceito** |
| Isolamento: cookies de `tenant-a.localhost` não aparecem em `tenant-b.localhost` | **OK** (`document.cookie` vazio no B) |
| Deep link `/painel/agenda/2026-12-09?unidade=1` renderiza o painel do tenant A (dev) | **OK** |
| Deep link `/painel/agenda/2026-12-09` no tenant B (preview/build) | **OK** (assets e `/api/t/bootstrap` 200) |
| Override: `/__dev/tenant/tenant-b` em `localhost` → `/agendar/` com "Olá, Estabelecimento B"; cookie `HttpOnly` invisível ao JS | **OK** |
| `/__dev/tenant` limpa e `/` volta a 404 | **OK** |
| Domínio próprio simulado: `/painel/…` redireciona ao host canônico com caminho e query | **OK** |
| `admin.localhost/` → `/admin/` com estilos do Card (tokens shadcn) aplicados | **OK** |

## Docker (modo `container-dev`)

| Verificação | Resultado |
|---|---|
| Vite escuta em `0.0.0.0` só com `VITE_HOST` (dev nativo continua em `localhost`) | **OK** |
| Acesso do Windows via `127.0.0.1:5173` publicado | **OK** (matriz 49/49) |
| `npm ci` + `npm run check` (inclui build) no Linux com o lockfile gerado no Windows | **OK** (binários nativos Linux resolvidos) |
| HMR sem polling (bind mount do Windows) | **REPROVADO**: edição no host não gera evento no container |
| HMR com `VITE_USE_POLLING=true` (definido no compose) | **OK**: `[vite] (client) page reload src/entries/painel/main.tsx`; texto atualizado no navegador |

## Conclusão

- Três entradas, roteamento por host, deep links, override e redirecionamento de domínio próprio funcionam igualmente em `vite dev`, `vite preview` e no container.
- O fallback SPA dos assets (`single-page-application`) **não** serve para três entradas (só há `index.html` por diretório): adotado `not_found_handling: "none"` + `run_worker_first` nos prefixos das entradas, com o Worker devolvendo o `index.html` da entrada (alternativa já prevista no F1_PLAN §7).
- Chrome aceita `Secure` e `__Host-` em `http://*.localhost` quando gravados por JS, e aceita `Secure` vindo do servidor em `http://localhost`: indício de que o LOCAL **poderia** usar `COOKIE_SECURE=true` e manter o prefixo `__Host-` (ENVIRONMENTS §2). Falta testar `__Host-` vindo do servidor em `*.localhost` e os demais navegadores; a mudança depende de decisão.

## Não testado / inconclusivo

- Firefox, Safari (macOS/iOS), Edge, Android: **não testados** — a aceitação de `Secure`/`__Host-` em `http://*.localhost` nesses navegadores permanece **hipótese**.
- [DEV-REMOTO] (workers.dev): não executado (sem conta). O conflito "workers.dev responde como admin" × "override só após admin" (DNS_ROUTING §7 × MULTITENANCY §2) não pôde ser testado — pendente de decisão.
- Domínio próprio real (Cloudflare for SaaS): só simulado por `custom-tenant-a.<raiz>`.
- Cookies de sessão (`orbia_tsession`/`orbia_psession`): não existem nesta etapa (autenticação na F2).
