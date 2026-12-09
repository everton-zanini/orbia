# Ambientes e configuração

Nenhum domínio é fixado no código. Todo host vem de **configuração por ambiente** e da tabela **`tenant_domains`**.

## 1. Ambientes

| Ambiente | Onde roda | Domínio raiz (`PLATFORM_ROOT_DOMAIN`) | Host admin (`ADMIN_HOST`) | Exemplo de tenant | Bases D1 |
|---|---|---|---|---|---|
| **LOCAL** | Máquina do dev (`vite dev` + workerd) | `localhost` | `admin.localhost` | `barbearia-demo.localhost:5173` | locais (`.wrangler/state`) |
| **DEVELOPMENT** | Cloudflare, `workers.dev` | — (sem curinga) | `orbia-development.<conta>.workers.dev` | via override de dev (§4) | `orbia-control-dev`, `orbia-tenant-dev` |
| **STAGING** | Cloudflare, domínio de staging | ex.: `orbia-staging.com.br` | `admin.orbia-staging.com.br` | `barbearia.orbia-staging.com.br` | `orbia-control-stg`, `orbia-tenant-stg` |
| **PRODUCTION** | Cloudflare, domínio de produção | ex.: `orbia.com.br` | `admin.orbia.com.br` | `barbearia.orbia.com.br`, `agendamento.cliente.com.br` | `orbia-control-prod`, `orbia-tenant-prod` |
| *(test)* | Vitest/Playwright | `orbia.test` / `localhost` | `admin.orbia.test` | `tenant-a.orbia.test` | efêmeras (miniflare) |

Domínios de staging/produção acima são exemplos; os reais ainda não existem (ADR-013).

> **Contas Cloudflare separadas (ADR-020):** as cotas do Free (100k requests/dia, 100k escritas D1/dia, 5 crons) são **por conta**. Dev e staging na mesma conta da produção consumiriam a cota diária dela — um teste de carga em staging poderia derrubar a produção até 21:00 BRT. Por isso: **conta A = PRODUCTION**; **conta B = DEVELOPMENT + STAGING**. Custo zero. Cada ambiente com cron 1/min usa 1 dos 5 slots de cron da conta e ~1.440 invocações/dia.

> **Staging em domínio separado (recomendado):** o Universal SSL cobre só o domínio raiz e o primeiro nível (`*.orbia.com.br`). `barbearia.staging.orbia.com.br` **não** teria certificado válido sem Advanced Certificate Manager (add-on pago). Usar um segundo domínio barato para staging mantém o curinga de 1 nível e isola as zonas. Ver ADR-017.

## 2. Variáveis de configuração

Validadas com Zod **uma vez por isolate** e memoizadas (objeto imutável `AppConfig`) — não a cada request, por causa do limite de 10 ms de CPU. Configuração inválida → 500 com log, nunca comportamento silencioso.

| Variável | Tipo | Exemplo (prod) | Observação |
|---|---|---|---|
| `ENVIRONMENT` | `local` \| `development` \| `staging` \| `production` \| `test` | `production` | Controla flags de segurança |
| `PLATFORM_ROOT_DOMAIN` | string | `orbia.com.br` | Usado para gerar o subdomínio do tenant ao criá-lo e validar slugs |
| `ADMIN_HOST` | string | `admin.orbia.com.br` | Único host que serve o control plane |
| `RESERVED_SUBDOMAINS` | lista CSV | `admin,www,api,app,customers,mail,status` | Slugs proibidos |
| `SAAS_CNAME_TARGET` | string \| vazio | `customers.orbia.com.br` | Destino CNAME exibido ao cliente para domínio próprio; vazio = recurso indisponível |
| `CF_ZONE_ID` | string \| vazio | — | Zona da Cloudflare for SaaS |
| `TENANT_OVERRIDE_ENABLED` | boolean | `false` | Só aceito em `local`/`development`/`test` (§4) |
| `PUBLIC_URL_SCHEME` | `http` \| `https` | `https` | `http` só em `local` |
| `WEBAUTHN_RP_ID_TENANT` | string | `orbia.com.br` | RP ID da equipe dos tenants (ADR-029, hipótese); LOCAL `localhost` (spike 13); DEVELOPMENT = host do workers.dev |
| `WEBAUTHN_RP_ID_ADMIN` | string | `admin.orbia.com.br` | RP ID dos administradores |
| `OUTBOX_BATCH_SIZE`, `OUTBOX_WINDOW`, `OUTBOX_PER_TENANT`, `JOB_BATCH_SIZE` | inteiros | `10`, `200`, `2`, `20` | Tamanhos de lote; maiores no Paid (ADR-032). Testes usam 1–2 |
| `NOTIFICATIONS_VIA_QUEUE` | boolean | `false` | Liga o caminho por Queue (spike 12) |
| `MAILPIT_API_URL` | URL \| ausente | — | Só `local`/`test` (o parser recusa nos demais). Envio de e-mail de desenvolvimento pela API HTTP do Mailpit (spike 5). Nativo: `http://localhost:8025`; container de dev: `http://mailpit:8025` via variável do processo |
| `COOKIE_SECURE` | boolean | `true` | `false` permitido só em `local`/`test`. Com `false`, o prefixo `__Host-` é removido do nome (navegadores rejeitam `__Host-` sem `Secure`). Spike 7 verifica se `*.localhost` aceita `Secure` em HTTP, o que permitiria manter `__Host-` também no LOCAL |
| **Segredos** (`wrangler secret put … --env <env>`) | | | |
| `CF_API_TOKEN` | segredo | — | Escopo mínimo: Custom Hostnames da zona |
| `SESSION_PEPPER`, `TURNSTILE_SECRET`, `VAPID_PRIVATE_KEY`, chaves de provedores | segredo | — | Um valor por ambiente |

Regras de segurança aplicadas pelo parser de config (falham o boot):

- `ENVIRONMENT ∈ {staging, production}` ⇒ `TENANT_OVERRIDE_ENABLED=false`, `COOKIE_SECURE=true`, `PUBLIC_URL_SCHEME=https`.
- `ADMIN_HOST` não pode coincidir com host de tenant.

## 3. Arquivos de configuração

```
apps/platform/
  wrangler.jsonc            # top-level = LOCAL; env.development | env.staging | env.production
  .dev.vars.example         # modelo de segredos locais (versionado)
  .dev.vars                 # segredos LOCAL (ignorado pelo git)
  .env.development / .env.staging / .env.production   # só CLOUDFLARE_ENV=<env> para o build Vite
```

Esqueleto do `wrangler.jsonc` (será criado na F1):

```jsonc
{
  "name": "orbia",
  "main": "./worker/index.ts",
  "compatibility_date": "<data da F1>",
  // Implementado na F1 etapa 3 (spike 7): sem fallback SPA; o Worker serve o index.html de cada entrada (deep links).
  // Manifests e ícones (spike 10) entram na lista quando existirem.
  "assets": { "binding": "ASSETS", "not_found_handling": "none", "run_worker_first": ["/", "/agendar/*", "/painel/*", "/admin/*"] },
  "triggers": { "crons": ["* * * * *"] },
  // LOCAL (top-level)
  "vars": { "ENVIRONMENT": "local", "PLATFORM_ROOT_DOMAIN": "localhost", "ADMIN_HOST": "admin.localhost", "TENANT_OVERRIDE_ENABLED": "true", "PUBLIC_URL_SCHEME": "http", "COOKIE_SECURE": "false" },
  "d1_databases": [
    { "binding": "DB_CONTROL", "database_name": "orbia-control-local", "database_id": "local", "migrations_dir": "../../packages/db/migrations/control" },
    { "binding": "DB_TENANT",  "database_name": "orbia-tenant-local",  "database_id": "local", "migrations_dir": "../../packages/db/migrations/tenant" }
  ],
  "env": {
    "development": { "workers_dev": true,  "vars": { "ENVIRONMENT": "development", /* … */ }, "d1_databases": [ /* *-dev */ ] },
    "staging":     { "workers_dev": false, "routes": [{ "pattern": "*/*", "zone_name": "orbia-staging.com.br" }], "vars": { /* … */ }, "d1_databases": [ /* *-stg */ ] },
    "production":  { "workers_dev": false, "routes": [{ "pattern": "*/*", "zone_name": "orbia.com.br" }],         "vars": { /* … */ }, "d1_databases": [ /* *-prod */ ] }
  }
}
```

Fatos da doc oficial que guiam esse arquivo:

- `vars` e bindings **não são herdados** pelos ambientes nomeados; precisam ser redeclarados em cada `env`. Segredos também são por ambiente.
- O Worker publicado por ambiente se chama `<nome>-<ambiente>` (ex.: `orbia-staging`). Um único Worker por ambiente atende **todos** os tenants.
- Com o Cloudflare Vite Plugin, o ambiente é escolhido por `CLOUDFLARE_ENV` **no build** (`CLOUDFLARE_ENV=staging vite build`); o build gera um `wrangler.json` achatado que o `wrangler deploy` usa. `CLOUDFLARE_ENV` não tem efeito no `wrangler deploy`.

## 4. Resolução de host por ambiente

```
host = normalize(request Host)
if host == config.ADMIN_HOST                 → PlatformContext
row = tenant_domains WHERE hostname = host   → TenantContext (status checado)
if !row and config.TENANT_OVERRIDE_ENABLED   → override de dev (abaixo)
else                                         → 404 genérico
```

- Subdomínio criado no cadastro do tenant: `hostname = <slug>.<PLATFORM_ROOT_DOMAIN>` gravado em `tenant_domains` (kind `subdomain`). Cada ambiente tem suas próprias bases, então não há colisão entre ambientes.
- Domínio próprio: linha `kind = custom`, ativa só após Cloudflare confirmar validação + certificado.

**Override de dev (só LOCAL/DEVELOPMENT/test):** `workers.dev` fornece um único host por Worker, sem subdomínios por tenant. Para navegar como tenant nesses ambientes:

- `GET /__dev/tenant/<slug>` grava cookie `__dev_tenant` e redireciona; `GET /__dev/tenant` limpa.
- O resolver só lê esse cookie quando `TENANT_OVERRIDE_ENABLED=true`, e o parser de config **recusa** essa flag em staging/produção. As rotas `/__dev/*` nem são registradas fora desses ambientes.
- Em DEVELOPMENT, o host `workers.dev` responde como admin; tenants via override.
- Cookies de sessão têm **nomes distintos** para plataforma (`orbia_psession`) e tenant (`orbia_tsession`), com ou sem prefixo `__Host-`, para não colidirem quando admin e tenant compartilham o mesmo host (workers.dev).

**Assets estáticos e hosts inexistentes:** com `run_worker_first` nos prefixos das entradas (F1 etapa 3, spike 7), o HTML das entradas passa pelo Worker: host desconhecido recebe 404 também nas páginas. Só os arquivos com hash (`/assets/*`) são servidos sem invocar o Worker a qualquer host do curinga. Aceito: nenhum dado é exposto por eles.
- Isso não fere a regra "nunca confiar em `tenant_id` do frontend": é recurso de desenvolvimento, desligado por construção em ambientes reais e coberto por teste.

## 5. Testes sem domínio

- **Integração (Vitest + `@cloudflare/vitest-pool-workers`):** requests montados com URL completa (`SELF.fetch('http://tenant-a.orbia.test/api/...')`). Não há DNS envolvido; o Worker só lê o header `Host`. Config de teste: `ENVIRONMENT=test`, `PLATFORM_ROOT_DOMAIN=orbia.test`, `ADMIN_HOST=admin.orbia.test`. Seed cria `tenant-a.orbia.test` e `tenant-b.orbia.test`.
- **E2E (Playwright):** `*.localhost` resolve para 127.0.0.1 no Chromium sem configuração; `baseURL` derivado de variável (`E2E_ROOT_DOMAIN`, padrão `localhost`).
- **Testes de config:** staging/produção com `TENANT_OVERRIDE_ENABLED=true` ou `COOKIE_SECURE=false` falham o parse.
- Nenhum teste referencia domínio real; `.orbia.test` usa TLD reservado (RFC 2606).

## 6. Comandos previstos

| Ação | Comando |
|---|---|
| Dev local | `npm run dev` |
| Build por ambiente | `npm run build:development` / `build:staging` / `build:production` (define `CLOUDFLARE_ENV`) |
| Deploy | `npm run deploy:<env>` (build + `wrangler deploy` do artefato achatado) |
| Migrations | `npm run db:migrate:<env>` (`wrangler d1 migrations apply <db> --env <env> [--remote]`) |
| Segredos | `npx wrangler secret put CF_API_TOKEN --env production` |

Deploy de staging/produção só via CI (GitHub Actions) com aprovação manual para produção.
