# Spike 7 — Vite multi-entry + `*.localhost` + cookies + deep links

- **Hipótese:** o Cloudflare Vite Plugin serve as três entradas (`/agendar/`, `/painel/`, `/admin/`) com o Worker (Hono) decidindo acesso por host; deep links abrem a entrada correta; `*.localhost` funciona no navegador e o roteamento é o mesmo em `vite dev`, `vite preview` e no container.
- **Método:**
  - `smoke.mjs`: matriz host × caminho via HTTP (Host no header), 43 casos + 6 verificações de cookie/override, contra `vite dev` (5173) e `vite preview` (4173), no Windows e no container.
  - Chrome real (DevTools MCP): renderização das telas, deep links, cookies `Secure`/`__Host-` em `http://*.localhost`, isolamento host-only entre tenants, override de dev, redirecionamento de domínio próprio.
- **Critério de aprovação:** todos os casos da matriz com o resultado esperado nos três modos; comportamento de cookies verificado no navegador. Navegadores fora do Chrome ficam registrados como não testados.

## Reproduzir

```bash
npm run dev                                     # ou: npm run build && npm run preview -w @orbia/platform
node spikes/07-vite-routing/smoke.mjs 5173      # 4173 para o preview
```

Container: `docker compose --profile container-dev up -d app`; depois o mesmo comando no host ou `docker compose exec app node spikes/07-vite-routing/smoke.mjs 5173`.
