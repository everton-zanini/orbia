# Diário técnico (SESSION_LOG)

Diário de continuidade do desenvolvimento do Orbia. Permite interromper o trabalho a qualquer momento e retomá-lo sem perder contexto.

## Protocolo

**Ao iniciar uma sessão:**

1. Ler obrigatoriamente: `README.md`, `docs/SESSION_LOG.md` (este arquivo), `docs/ROADMAP.md` e os ADRs relevantes da tarefa em `docs/DECISIONS.md`.
2. Comparar o registro com o estado real do repositório (`git status`, `git log`, arquivos existentes). **Divergências são sinalizadas** na sessão e registradas aqui.
3. Apresentar ao usuário um resumo do estado atual e **confirmar o ponto de retomada** antes de executar qualquer tarefa.

**Ao encerrar uma sessão:**

1. Adicionar uma nova entrada no **topo do histórico** (seção "Histórico"), com data e horário, seguindo a estrutura obrigatória (9 itens).
2. Atualizar a seção "Estado atual" abaixo.
3. Nunca apagar nem reescrever entradas anteriores; correções a registros antigos entram como nota na sessão corrente.

**Regras:**

- Não registrar como concluída tarefa não validada. Use "feito, não validado" quando aplicável.
- Não inventar resultados de testes. Se nenhum teste rodou, registrar "nenhum".
- Os **ADRs são a fonte oficial** das decisões arquiteturais; aqui só se referencia o número.
- Não avançar decisões que dependam da aprovação do usuário; registrá-las como pendentes.
- Horários no fuso America/Sao_Paulo (UTC−03:00). Horário não registrado no momento é indicado como "não registrado", nunca estimado.

---

## Estado atual (atualizado em 2026-12-09 18:05 −03:00)

| Item | Situação |
|---|---|
| Fase | **F1 em andamento** |
| Etapa | Etapas 1 (`8bd4808`) e 2 (`d22298f`) concluídas e commitadas; **etapa 3 implementada** (React + Vite + Workers, spikes 5 e 7) e ajustada após as revisões 1 (hostname, job runner — aprovadas) e 2 (intervalo de porta) do proprietário — aguarda confirmação final |
| Código | Worker Hono (config Zod, resolução de host, override de dev, erros tipados, cron em lotes, envio ao Mailpit), três entradas React, testes unitários Vitest. Tenants e `job_state` em memória até as etapas 4/5. Sem funcionalidade de produto |
| Git | Branch `main`; último commit `d22298f` (etapa 2). Etapa 3 **não commitada** (commit não autorizado) |
| Revisão | Pacotes em `review/F1/etapa-01`, `etapa-02` e `etapa-03` (ignorados pelo Git) |
| Próximo marco | Avaliação da etapa 3 → autorização de commit e da etapa 4 (D1 + Drizzle) |

### Pré-requisitos externos pendentes (fornecidos pelo proprietário)

| Pré-requisito | Para quê | Bloqueia |
|---|---|---|
| Conta Cloudflare Free de dev/staging + `npx wrangler login` | Spikes 1, 2, 8, 9, 11, 12, 13 (medições [DEV-REMOTO]) | F1 etapa 7 (spikes remotos); etapas 1–6 seguem localmente |
| Domínio de teste na conta dev | Spike 13 completo (RP ID de domínio-pai) | Aprovação de ADR-012/029 e autenticação da F2 (não bloqueia o encerramento da F1) |
| Repositório remoto no GitHub (privado) | CI | F1 etapa 6 (CI); o resto roda local |
| Dispositivos: Android com Chrome, iPhone iOS 16.4+, desktop Chrome/Edge (+ Safari macOS, se houver) | Spikes 10 (PWAs) e 13 (WebAuthn) | F1 etapa 7 |

### Ponto de retomada atual

> 1. Ler `CLAUDE.md`, `README.md`, este arquivo, `docs/ROADMAP.md`, `docs/F1_PLAN.md` e os ADRs da tarefa.
> 2. Conferir `git status`/`git log` com este registro e sinalizar divergências.
> 3. Aguardar a revisão dos ajustes da etapa 3 (pacote `review/F1/etapa-03/`, regerado na Sessão 10); commit só com autorização.
> 4. **Próxima atividade da F1 (não iniciar sem aprovação):** etapa 4 — D1 + Drizzle (`packages/db`, schema por base, drizzle-kit, `getTenantDb`, migrations locais). Inclui trocar o diretório de tenants e o `JobStateStore` em memória pelos adaptadores D1 (etapas 4/5).
> 5. Decisões pendentes da etapa 3: ver Sessão 8, item 5 (inalteradas na Sessão 9).
> 6. ADRs 028 e 030: aguardam revisão técnica do proprietário; **não alterar o status em DECISIONS** até a aprovação.
> 7. **Regra permanente:** toda etapa termina com o pacote de revisão em `review/<fase>/etapa-<NN>/` (CLAUDE.md).

---

## Histórico

### Sessão 2026-12-09 — Sessão 10: ajuste da revisão 2 da etapa 3 (início: não registrado · fim: 18:05 −03:00)

#### 1. Estado atual
Revisão 2 do proprietário: correções de hostname e job runner **aprovadas**; pedido um último ajuste (intervalo de porta), feito. Etapa 3 não commitada; aguarda confirmação final.

#### 2. O que foi concluído
| Entrega | Validação |
|---|---|
| `normalizeHost` recusa porta > 65535 | Testes: `localhost:65535` aceito; `localhost:65536` e `tenant-a.localhost:99999` recusados |

#### 3. Arquivos alterados
`apps/platform/worker/tenancy/{host.ts, host.test.ts}` (não rastreados), `docs/SESSION_LOG.md`. Fora do Git: `review/F1/etapa-03/{orbia-f1-etapa-03.zip, resumo.md}` regerados.

#### 4. Decisões técnicas
Nenhuma nova.

#### 5. Decisões pendentes
Inalteradas (Sessão 8, item 5). ADRs 028 e 030 pendentes; status não alterado.

#### 6. Problemas conhecidos / limitações
Inalterados (Sessões 8 e 9).

#### 7. Testes
- [LOCAL Windows] `npm run check` → código 0 (63 testes).
- Não refeitos: container, smoke do spike 7 (mudança restrita a `host.ts` e seu teste).

#### 8. Próximas tarefas
Aguardar a confirmação final. Commit da etapa 3 e etapa 4 só com autorização explícita.

#### 9. Ponto de retomada
Ver "Ponto de retomada atual".

---

### Sessão 2026-12-09 — Sessão 9: ajustes da revisão da etapa 3 (início: não registrado · fim: 17:55 −03:00)

#### 1. Estado atual
Etapa 3 ajustada conforme a 1ª revisão técnica do proprietário; não commitada; aguarda nova revisão.

#### 2. O que foi concluído
| Entrega | Validação |
|---|---|
| `normalizeHost` (`worker/tenancy/host.ts`) com validação DNS via `isValidHostname`: rótulos de 1 a 63 caracteres `[a-z0-9-]`, sem rótulo vazio, sem hífen nas pontas, nome com até 253; porta só `:` + 1–5 dígitos; preserva `localhost`, porta, maiúsculas e ponto final | 28 testes em `host.test.ts` (positivos e negativos) |
| `AppConfig`: hostnames (`PLATFORM_ROOT_DOMAIN`, `ADMIN_HOST`, `WEBAUTHN_RP_ID_*`) validados com a mesma regra (maiúsculas convertidas; porta, ponto final, esquema e `_` recusados) | Testes novos em `config.test.ts` |
| Job runner: removida a afirmação de idempotência do job de exemplo; comentário explica que efeito aplicado + falha no `store.put` reprocessa o lote; testes renomeados e documentados como progressão sequencial e convergência em memória | Revisão de texto; testes passam |

#### 3. Arquivos alterados
`apps/platform/worker/{tenancy/host.ts, tenancy/host.test.ts, config.ts, config.test.ts, jobs/runner.ts, jobs/runner.test.ts}` (todos ainda não rastreados), `docs/SESSION_LOG.md`. Fora do Git: `review/F1/etapa-03/{orbia-f1-etapa-03.zip, resumo.md}` regerados.

#### 4. Decisões técnicas
- Uma única função `isValidHostname` serve ao `normalizeHost` e ao `AppConfig` (mesma regra na borda e na configuração).
- Rótulo só numérico e IPv4 continuam aceitos pela sintaxe; não resolvem tenant (caem em `unknown`).
- Idempotência real, lease e recuperação do job runner **não** foram antecipados: ficam para a implementação persistente da etapa 5 (D1, `control.job_state`).

#### 5. Decisões pendentes
Inalteradas (Sessão 8, item 5). ADRs 028 e 030 seguem pendentes; status não alterado.

#### 6. Problemas conhecidos / limitações
- Os testes do job runner demonstram progressão sequencial e convergência com estado em memória; **não** demonstram idempotência diante de falhas.
- Demais limitações da Sessão 8 inalteradas.

#### 7. Testes
- [LOCAL Windows] `npm run check` → código 0 (typecheck, lint, format, **60 testes**, build).
- [CONTAINER] `typecheck` + `npm test` → 60/60.
- [LOCAL Windows] spike 7 `smoke.mjs` contra `vite dev` → 49/49 (sem regressão); `Host: -bad.localhost` → 404.
- Não refeitos: spike 5, preview, container dev server, Chrome (código dessas partes não mudou).

#### 8. Próximas tarefas
Aguardar a revisão do proprietário. Commit da etapa 3 e etapa 4 só com autorização explícita.

#### 9. Ponto de retomada
Ver "Ponto de retomada atual".

---

### Sessão 2026-12-09 — Sessão 8: commit da etapa 2 e F1 etapa 3 (início: não registrado · fim: 13:55 −03:00)

#### 1. Estado atual
Etapa 2 commitada (`d22298f`). Etapa 3 implementada e validada [LOCAL] (Windows nativo e container); não commitada.

#### 2. O que foi concluído
| Entrega | Validação |
|---|---|
| Commit `d22298f` (etapa 2), após `git diff`, varredura de segredos, `npm run check` e `docker compose config` | Árvore limpa (exceto `packages.zip`, arquivo do usuário, não tocado) |
| Decisões do proprietário nesta sessão: (a) diretório de tenants e `job_state` por **interface + adaptador em memória** até as etapas 4/5; (b) **Vitest unitário agora** (pool-workers, cobertura, Playwright e CI seguem na etapa 6) | Registradas |
| `apps/platform`: Vite 8 + `@cloudflare/vite-plugin` 1.72.1 + React 19 + Tailwind 4 + shadcn/ui (só `Card`); `wrangler.jsonc` (LOCAL + `env.development/staging/production`, sem D1, sem deploy) | build OK [LOCAL] |
| Worker Hono: `requestId`, `AppConfig` Zod (memoizado, regras por ambiente), normalização de host, resolução admin → tenant → override, rotas `/__dev/*` (override ADR-018 e e-mail), bootstraps `/api/public`, `/api/t`, `/api/admin`, entradas servidas pelo Worker (deep links), redirecionamento de `/painel/` em domínio próprio, erros tipados, `scheduled()` com job de exemplo em lotes | testes unitários + smoke HTTP + navegador [LOCAL] |
| `packages/contracts`: schemas Zod dos bootstraps | typecheck |
| Docker: `VITE_HOST=0.0.0.0`, `VITE_USE_POLLING=true`, `MAILPIT_API_URL=http://mailpit:8025` no serviço `app` | matriz 49/49 e spike 5 no container [LOCAL] |
| Spike 5 (Worker → Mailpit, API HTTP) | **Aprovado [LOCAL]** — `spikes/05-mailpit/RESULTS.md` |
| Spike 7 (multi-entry, `*.localhost`, cookies, deep links) | **Aprovado [LOCAL] no Chrome/Windows; parcial** — `spikes/07-vite-routing/RESULTS.md` |
| Regra permanente do pacote de revisão (CLAUDE.md) e pacotes `review/F1/etapa-01..03` | ZIPs validados (ver resumo de cada etapa) |

#### 3. Arquivos alterados
- Novos: `apps/platform/{wrangler.jsonc, vite.config.ts, vitest.config.ts, components.json, tsconfig.{app,worker,node}.json}`, `apps/platform/{agendar,painel,admin}/index.html`, `apps/platform/src/**` (entradas, `BootstrapScreen`, `Card`, `utils`, CSS), `apps/platform/worker/{app,config,env,errors,index}.ts`, `worker/tenancy/*`, `worker/jobs/*`, `worker/infra/email/mailpit.ts`, testes `*.test.ts`, `packages/contracts/src/bootstrap.ts`, `spikes/05-mailpit/*`, `spikes/07-vite-routing/*`.
- Modificados: `package.json`, `package-lock.json`, `apps/platform/{package.json, tsconfig.json, .dev.vars.example}`, `packages/contracts/{package.json, src/index.ts}`, `docker-compose.yml`, `.gitignore` (`review/`), `CLAUDE.md`, `README.md`, `docs/{ARCHITECTURE, ENVIRONMENTS, DECISIONS (só linhas 5 e 7 de "Resultado dos spikes"), ROADMAP, SESSION_LOG}.md`.
- Removidos: nenhum.

#### 4. Decisões técnicas
- `@cloudflare/vite-plugin` **1.72.1** (não 2.0.0): a 2.0 (08/12/2026) exige `cloudflare.config.ts` e recusa `wrangler.jsonc`, previsto no plano. `wrangler` fixado em **4.171.0** (versão exata exigida pelo plugin; evita cópia duplicada de wrangler/miniflare/workerd). Hono **4.13.24** (5.0.0 lançada em 08/12/2026, não adotada). TypeScript segue em 6.0.x.
- `compatibility_date` = 2026-12-01 (data do workerd empacotado).
- Assets: `not_found_handling: "none"` + `run_worker_first` em `/`, `/agendar/*`, `/painel/*`, `/admin/*`; o Worker devolve o `index.html` da entrada (deep links). Substitui o esqueleto com fallback SPA do ENVIRONMENTS §3 (atualizado).
- Ambientes remotos no `wrangler.jsonc` com domínios vazios: a config falha no boot (fail-closed) até a definição dos domínios.
- Nova variável `MAILPIT_API_URL` (só `local`/`test`), documentada no ENVIRONMENTS §2.
- HMR no container exige polling (`VITE_USE_POLLING`).

#### 5. Decisões pendentes
- Avaliação da etapa 3, autorização de commit e da etapa 4.
- Conflito documental: DNS_ROUTING §7 ("workers.dev responde como admin; tenants via override") × MULTITENANCY §2 (admin é resolvido antes do override) — com `ADMIN_HOST` = host do workers.dev, o override nunca é alcançado. Não alterado; precisa de decisão antes do DEVELOPMENT remoto.
- `COOKIE_SECURE` no LOCAL: Chrome aceita `Secure`/`__Host-` em `http://*.localhost` gravados por JS e `Secure` do servidor em `http://localhost`; manter `false` ou passar a `true` depende de decisão e dos demais navegadores.
- Migração futura para `@cloudflare/vite-plugin` 2.x (`cloudflare.config.ts`) — exigiria revisar o ENVIRONMENTS §3.
- Divergência ROADMAP (spike 5 "HTTP/SMTP") × DECISIONS ("HTTP API"); SMTP não testado.
- Regra do `ADMIN_HOST` implementada como "fora da raiz ou subdomínio listado em `RESERVED_SUBDOMAINS`" (interpretação de "não pode coincidir com host de tenant").
- ADRs 028/030 (revisão técnica); demais pendências anteriores.

#### 6. Problemas conhecidos / limitações
- O CLI do shadcn (4.24.1) instalou um pacote npm indevido (`cn`) e gravou o componente em `apps/platform/@/…`; corrigido manualmente (pacote removido, componente movido, import ajustado).
- `npm` 11 não executou os `postinstall` de `esbuild` e `workerd` (política de install-scripts); os binários vêm das dependências opcionais por plataforma e funcionaram no Windows e no Linux.
- `miniflare` empacotado pelo plugin é `5.20261201.0-beta`.
- No Windows o Vite escuta só em `::1` (`localhost`); `127.0.0.1:5173` recusa conexão no dev nativo.
- `/favicon.ico` 404 (ícones entram com o spike 10).
- **Correção de registros anteriores:** os horários de fim das Sessões 5, 6 e 7 (14:59, 15:14 e 15:29 "−03:00") estão em **UTC**, não em −03:00: o `TZ=America/Sao_Paulo date` do Git Bash foi ignorado e devolveu UTC. Horários corretos: **11:59, 12:14 e 12:29 −03:00**. Evidências: mensagem do Mailpit com `Date=2026-12-09T16:21:13Z` enquanto o `date` marcava ~16:21; `Get-Date` do PowerShell = 13:51 −03:00 com `date -u` = 16:51 UTC. As entradas commitadas não foram reescritas (regra deste arquivo). A partir desta sessão, a hora vem do `Get-Date` do PowerShell.
- Estado do cron e diretório de tenants em memória (perdidos ao reciclar o isolate) até as etapas 4/5.

#### 7. Testes
- [LOCAL Windows] `npm run check` (typecheck, lint, format:check, 30 testes unitários Vitest, build) → código 0.
- [LOCAL Windows] spike 7: matriz 49/49 em `vite dev` e `vite preview`; Chrome 158: cookies gravados por JS (`Secure`/`__Host-` em `http://tenant-a.localhost`), cookie `Secure` enviado pelo servidor (`Set-Cookie` com `COOKIE_SECURE=true` temporário em `.dev.vars`, em `http://localhost`, removido em seguida), deep links, override, redirecionamento.
- [LOCAL Windows] spike 5: envio/recebimento (dev e preview), falha tipada com Mailpit parado.
- [LOCAL container] `npm ci` + `npm run check` → código 0; matriz 49/49 (do host e de dentro do container); spike 5 via `mailpit:8025`; HMR reprovado sem polling e aprovado com polling.
- [LOCAL] cron: `/cdn-cgi/local/scheduled` → `{"outcome":"ok"}`, cursor 20 → 40 (lote 20).
- **Não executados:** testes de integração com `@cloudflare/vitest-pool-workers`, E2E Playwright, cobertura, CI (etapa 6); qualquer teste [DEV-REMOTO] (sem conta Cloudflare); Firefox/Safari/Edge.

#### 8. Próximas tarefas
- Ver "Ponto de retomada atual".

#### 9. Ponto de retomada
- Ver "Ponto de retomada atual" no topo deste arquivo.

### Sessão 2026-12-09 — Sessão 7: commits autorizados e F1 etapa 2 (início: não registrado · fim: 15:29 −03:00)

#### 1. Estado atual
Etapa 1 aprovada e commitada; etapa 2 (Docker/Mailpit) implementada e validada [LOCAL]; não commitada.

#### 2. O que foi concluído
| Entrega | Validação |
|---|---|
| Commit `bb91a74` — docs F0.1/F0.2, AUTHENTICATION, F1_PLAN, SESSION_LOG (até a Sessão 5), CLAUDE.md, correção ROADMAP×F1_PLAN | `git status`/`git diff` revisados; sem temporários nem segredos; `DECISIONS.md` commitado sem edição (ADRs 028/030 inalterados) |
| Commit `8bd4808` — etapa 1 + ROADMAP/SESSION_LOG (Sessão 6) | Árvore limpa após o commit; índice todo em LF |
| `docker-compose.yml`: Mailpit `v1.34.1` (versão fixada), SMTP 1025 e UI/API 8025 só em `127.0.0.1`, healthcheck `/mailpit readyz`, volume nomeado `mailpit-data` (`MP_DATABASE`) | `docker compose config` ok; container `healthy`; `/readyz` 200; UI 200 [LOCAL] |
| SMTP | E-mail enviado com `curl smtp://localhost:1025` → `GET /api/v1/messages` retornou 1 mensagem com assunto e destinatário corretos [LOCAL] |
| Persistência | Após `docker compose restart mailpit`, total = 1; mensagem de teste apagada via `DELETE /api/v1/messages` [LOCAL] |
| `docker/dev.Dockerfile` (node:24-bookworm-slim) + serviço `app` (perfil `container-dev`, `node_modules` em volume) + `.dockerignore` | Imagem construída; no container: Node 24.23, `npm ci` e `npm run check` → código 0; `mailpit` resolvido na rede do Compose [LOCAL] |
| `apps/platform/.dev.vars.example` com as variáveis do ENVIRONMENTS §2 (valores LOCAL; segredos vazios) | Revisão; `.gitignore` já ignora `.dev.vars` e libera o exemplo |
| README: "Como rodar" (≤ 5 comandos), Mailpit, teste SMTP, dev em container; status | Revisão |

#### 3. Arquivos alterados
- Criados: `docker-compose.yml`, `docker/dev.Dockerfile`, `.dockerignore`, `apps/platform/.dev.vars.example`.
- Modificados: `README.md`, `docs/ROADMAP.md`, `docs/SESSION_LOG.md`.

#### 4. Decisões técnicas
- Portas do Mailpit publicadas só em `127.0.0.1` (UI/API sem autenticação).
- Imagem do Mailpit fixada em `v1.34.1` (reprodutibilidade); `node:24-bookworm-slim` para a imagem de dev.
- Variáveis de e-mail do Worker **não** criadas: dependem do spike 5 (HTTP API × SMTP a partir do workerd), na etapa 3+.
- Commit 1 montado com as versões de ROADMAP e SESSION_LOG anteriores à etapa 1 (staging seletivo), para separar docs e código.

#### 5. Decisões pendentes
- Revisão da etapa 2, autorização de commit e da etapa 3.
- ADRs 028/030 (revisão técnica); demais pendências inalteradas.

#### 6. Problemas conhecidos / limitações
- Envio de e-mail **pelo Worker** (critério A13, spike 5) não testado: não há Worker até a etapa 3.
- Serviço `app` (container-dev): `npm run dev` ainda é placeholder; o Vite precisará escutar em `0.0.0.0` dentro do container (ajuste na etapa 3).
- Docker Desktop estava parado no início da sessão; foi iniciado pelo agente.
- Testado só em Windows 11 + Docker Desktop 29.5.2 / Compose 5.1.4; Linux não testado.

#### 7. Testes
- Executados [LOCAL]: `docker compose config`, healthcheck, `/readyz`, envio SMTP + consulta à API, persistência após restart, build da imagem de dev, `npm ci` + `npm run check` no container e no host → código 0.
- Testes automatizados (Vitest/Playwright): **nenhum** — etapa 6.

#### 8. Próximas tarefas
- Ver "Ponto de retomada atual".

#### 9. Ponto de retomada
- Ver "Ponto de retomada atual" no topo deste arquivo.

### Sessão 2026-12-09 — Sessão 6: F1 etapa 1 (início: não registrado · fim: 15:14 −03:00)

#### 1. Estado atual
F1 em andamento; etapa 1 implementada e validada localmente; etapas 2–7 não iniciadas.

#### 2. O que foi concluído
| Entrega (F1_PLAN etapa 1) | Validação |
|---|---|
| `.gitattributes` (LF), `.nvmrc` (24), `package.json` raiz com npm workspaces (`apps/platform`, `packages/domain`, `packages/db`, `packages/contracts`) e `engines` Node ≥ 22.12 | `npm ci` limpo [LOCAL] |
| TypeScript 6.0.3 estrito: `tsconfig.base.json` + project references (`tsc -b`) | `npm run typecheck` sem erros [LOCAL] |
| ESLint 10 flat + typescript-eslint 8 (`strictTypeChecked`), `--max-warnings 0`; `no-restricted-imports` proíbe `drizzle-orm*` e `@orbia/db/schema/tenant*` fora de `**/repo.ts` e `packages/db/**` | `npm run lint` sem erros; arquivo temporário fora de `repo.ts` → 2 violações; `repo.ts` e `packages/db` → 0 (temporários removidos) [LOCAL] |
| Prettier 3 (docs e `*.md` ignorados; scripts restritos a código) | `npm run format:check` verde; diff dos docs inalterado [LOCAL] |
| Scripts raiz: `typecheck`, `lint`, `format`, `format:check`, `check` funcionais; `dev`, `build`, `test`, `test:integration`, `e2e`, `db:*` como **placeholders** que saem com código 1 indicando a etapa | `npm run check` → código 0; `npm run dev` → código 1 [LOCAL] |
| Registry mínimo: `worker/modules/define-module.ts`, `registry.ts`, `health/manifest.ts` (`core.health`, só dados) | typecheck/lint [LOCAL] |

#### 3. Arquivos alterados
- Criados: `.gitattributes`, `.nvmrc`, `.prettierrc.json`, `.prettierignore`, `eslint.config.js`, `package.json`, `package-lock.json`, `tsconfig.base.json`, `tsconfig.json`, `apps/platform/{package.json,tsconfig.json}`, `apps/platform/worker/modules/{define-module.ts,registry.ts,health/manifest.ts}`, `packages/{domain,db,contracts}/{package.json,tsconfig.json,src/index.ts}`.
- Modificados: `.gitignore` (`.tsbuild/`, `*.tsbuildinfo`), `docs/ROADMAP.md` (status F1), `docs/SESSION_LOG.md`.
- `docs/DECISIONS.md` **não** alterado (ADRs 028/030 pendentes de revisão do proprietário).

#### 4. Decisões técnicas
- TypeScript fixado em `~6.0.3`: typescript-eslint 8.75 exige `typescript <6.1` (TS 7.0.2 disponível, incompatível).
- Scripts de etapas futuras como placeholders com falha explícita; `check` encadeia por ora só `typecheck → lint → format:check` e cresce a cada etapa.
- Vitest não instalado: entra na etapa 6 (registry atual é só dados, sem lógica a testar).
- `core.health` marcado `core: true` (módulo técnico não desligável); manifesto mínimo sem `settingsSchema`/`api`/`nav`/`provision`.
- Regra de lint mais ampla que o texto do plano: bloqueia todo `drizzle-orm` fora de `repo.ts`/`packages/db` (também base control). Reavaliar na etapa 3/4 se o control plane precisar de outra exceção.

#### 5. Decisões pendentes
- Revisão da etapa 1 e autorização de commit.
- Autorização da etapa 2.
- ADRs 028 e 030 (revisão técnica do proprietário); demais pendências da Sessão 5.

#### 6. Problemas conhecidos
- Sem `.gitattributes` antes, o Git local (`core.autocrlf=true`) emitia avisos LF→CRLF; com o arquivo novo, os docs seguem em LF. Nenhuma renormalização foi feita no índice.

#### 7. Testes
- Executados [LOCAL]: `npm ci`, `npm run check` (typecheck + lint + format:check) → código 0; verificação manual da regra `no-restricted-imports`.
- Testes automatizados (Vitest/Playwright): **nenhum** — previstos na etapa 6.

#### 8. Próximas tarefas
- Ver "Ponto de retomada atual".

#### 9. Ponto de retomada
- Ver "Ponto de retomada atual" no topo deste arquivo.

### Sessão 2026-12-09 — Sessão 5: retomada e correção documental (início: não registrado · fim: 14:59 −03:00)

#### 1. Estado atual
F0.2 aprovada; plano da F1 aprovado; aguardando autorização explícita para codificar.

#### 2. O que foi concluído
- Leitura de CLAUDE.md, README, SESSION_LOG, ROADMAP, F1_PLAN e status dos ADRs; conferência com `git status`/`git log` (último commit `d732cc2`; F0.1/F0.2 não commitadas, conforme registro).
- Inconsistência confirmada pelo proprietário e corrigida: ROADMAP ("Pendências do usuário") e F1_PLAN §2 ainda tratavam a aprovação da F0.2/plano F1 como pendente. Substituída pela pendência real (autorização explícita para codificar). README (status) corrigido pelo mesmo motivo.
- ROADMAP passa a listar a aprovação formal dos ADRs propostos na F0.2 como pendência (já registrada nas Sessões 2–3).

#### 3. Arquivos alterados
- `docs/ROADMAP.md`, `docs/F1_PLAN.md`, `README.md`, `docs/SESSION_LOG.md`.

#### 4. Decisões técnicas
- Nenhuma nova.

#### 5. Decisões pendentes
- Autorização explícita para iniciar a codificação da F1.
- Aprovação formal dos ADRs 003 (rev. 2), 023 (ajuste), 028, 030, 031, 032 — a etapa 5 da F1 implementa 028 e 030.
- ADR-012/029 (spikes 1 e 13 com domínio real); provedor de e-mail de produção.

#### 6. Problemas conhecidos
- Divergência: `CLAUDE.zip` citado na Sessão 2 não existe mais na raiz (removido fora do agente).

#### 7. Testes
- Executados: **nenhum**.

#### 8. Próximas tarefas
- Ver "Ponto de retomada atual".

#### 9. Ponto de retomada
- Ver "Ponto de retomada atual" no topo deste arquivo.

### Sessão 2026-11-27 — Sessão 4: verificação de continuidade (início: não registrado · fim: 20:36 −03:00)

#### 1. Estado atual
F0.2 aprovada; plano da F1 aprovado; aguardando autorização explícita para codificar.

#### 2. O que foi concluído
- Verificado: este arquivo registra a Sessão 3 e o estado atual.
- Verificado: `CLAUDE.md` contém o protocolo de carregamento de contexto (ler README, SESSION_LOG, ROADMAP e ADRs; comparar com o git; confirmar o ponto de retomada).
- Ponto de retomada e pré-requisitos externos atualizados na seção "Estado atual".

#### 3. Arquivos alterados
- `docs/SESSION_LOG.md` (estado atual, pré-requisitos, ponto de retomada, esta entrada). Nenhum outro arquivo alterado.

#### 4. Decisões técnicas
- Nenhuma nova.

#### 5. Decisões pendentes
- Autorização explícita para iniciar a codificação da F1.
- Identificação e correção da inconsistência documental ROADMAP × F1_PLAN apontada pelo proprietário (detalhe a confirmar).
- ADR-012/029 (spikes 1 e 13 com domínio real); provedor de e-mail de produção.

#### 6. Problemas conhecidos
- Inconsistência ROADMAP × F1_PLAN pendente de correção (ver ponto de retomada).

#### 7. Testes
- Executados: **nenhum**.

#### 8. Próximas tarefas
- Ver "Ponto de retomada atual".

#### 9. Ponto de retomada
- Ver "Ponto de retomada atual" no topo deste arquivo.

### Sessão 2026-11-27 — Sessão 3 (início: não registrado · fim: 20:32 −03:00)

#### 1. Estado atual

- Planejamento (F0.2 + plano da F1) **aprovado** pelo usuário.
- Três esclarecimentos registrados. F1 **não iniciada**: aguarda autorização explícita.

#### 2. O que foi concluído

| Esclarecimento | Registro | Validação |
|---|---|---|
| A11: 10 edições a partir da mesma revisão inicial | F1_PLAN A11(b)(c) e SCHEDULING §2.1: todas partem de `R0`; 1 vencedora + 9 conflitos; revisão vai a `R0 + 1`; `resource_schedules` idêntico ao da vencedora; retry após recarregar → sucesso (`R0 + 2`) | Documental |
| Isolamento de `resource_schedules` | DATABASE: FKs compostas `(tenant_id, resource_id) → resources`, `(tenant_id, unit_id) → units`, `(tenant_id, resource_id, unit_id) → resource_units`; `resource_units` e `resource_schedule_revisions` com FKs por tenant; F1_PLAN etapa 5 e A6 (teste direto no banco, sem a aplicação); MULTITENANCY teste 9 | Documental |
| A14: encerrar F1 ≠ aprovar autenticação | F1_PLAN A14 com tabela de duas decisões; ROADMAP (dependência da F2) | Documental |

#### 3. Arquivos alterados

| Arquivo | Ação |
|---|---|
| `docs/F1_PLAN.md` | modificado (status, etapa 5, A6, A11, A14) |
| `docs/DATABASE.md` | modificado (isolamento de `resource_schedules`, `resource_units`, `resource_schedule_revisions`) |
| `docs/SCHEDULING.md` | modificado (linha do teste de 10 edições) |
| `docs/MULTITENANCY.md` | modificado (teste de isolamento 9) |
| `docs/ROADMAP.md` | modificado (status F0.2/F1, dependência da F2) |
| `docs/SESSION_LOG.md` | modificado (esta entrada e estado atual) |

#### 4. Decisões técnicas

- Usuário aprovou o planejamento (F0.2 + F1). Os ADRs propostos na F0.2 continuam com o status registrado em DECISIONS até menção formal; nenhum foi alterado nesta sessão.
- FK de `resource_schedules` para `resource_units` adicionada ao modelo (garante que a jornada só exista em unidade vinculada ao profissional).

#### 5. Decisões pendentes

| Decisão | Depende de |
|---|---|
| Autorização explícita para iniciar a F1 | Usuário |
| ADR-012 e ADR-029 | Spikes 1 e 13 com domínio real + usuário |
| Provedor de e-mail de produção | Usuário (antes da F2) |

#### 6. Problemas conhecidos

- Sem alteração em relação à Sessão 2.

#### 7. Testes

- Executados: **nenhum** (somente documentação).

#### 8. Próximas tarefas

1. Usuário autoriza explicitamente o início da F1.
2. Usuário provê os pré-requisitos do F1_PLAN §2.
3. F1 etapa 1 (estrutura do repositório).

#### 9. Ponto de retomada

> Ler este arquivo, `README.md`, `docs/ROADMAP.md` e `docs/F1_PLAN.md`. Confirmar se o usuário **autorizou explicitamente** o início da F1. Se sim: iniciar a etapa 1 do F1_PLAN, sem módulos funcionais nem login definitivo, com evidências etiquetadas por nível. Se não: aguardar.

### Sessão 2026-11-27 — Sessão 2 (início: não registrado · fim: 20:26 −03:00)

#### 1. Estado atual

- F0.2 aprovada conceitualmente pelo usuário; plano da F1 aprovado com 5 ajustes obrigatórios, todos aplicados na documentação.
- Implementação da F1 **não iniciada** (aguarda aprovação explícita).

#### 2. O que foi concluído

| Ajuste pedido | O que foi feito | Validação |
|---|---|---|
| 1. `resource_schedules` no schema mínimo da F1 | Tabela incluída na etapa 5 do F1_PLAN, com serviço mínimo de edição de jornada; A11 reescrito para testar alterações reais em `resource_schedules` (sobreposição, 10 concorrentes sem mistura, retry) | Documental — aguarda revisão |
| 2. Abuso e esgotamento de cotas | AUTHENTICATION §5.1: custo de ataque por tipo, defesa em 6 camadas (borda, Turnstile, validação sem estado, memória/binding, D1, disjuntor global), desafio de passkey sem estado, nenhuma escrita antes do Turnstile, risco residual de requests sem borda | Documental — aguarda revisão |
| 3. Ordenamentos jornada × reserva | SCHEDULING §2.1: invariantes (sem reserva dupla, sem perda silenciosa, tudo fora da jornada sinalizado), mecanismo em 3 camadas (`appointment_resources.schedule_revision`, releitura pós-gravação, job de varredura), ordenamentos A/B/C/D e propriedade final testável; ADR-030 atualizado | Documental — aguarda revisão |
| 4. Spike 13 sem domínio real | Explicitado em AUTHENTICATION (status), F1_PLAN (método, aprovação, A14, riscos) e ADR-012: parcial e inconclusivo; ADR-012/029 pendentes; autenticação da F2 bloqueada | Documental — aguarda revisão |
| 5. Separação de evidências | F1_PLAN §0 com níveis [LOCAL], [DEV-REMOTO], [PROD], [HIPÓTESE] e regras de promoção; CLOUDFLARE_LIMITS com [MEDIDO-LOCAL]/[MEDIDO-DEV]/[MEDIDO-PROD]; benchmark de PBKDF2 reetiquetado como [MEDIDO-LOCAL]; nenhum teste em produção na F1 | Documental — aguarda revisão |

#### 3. Arquivos alterados

| Arquivo | Ação |
|---|---|
| `docs/F1_PLAN.md` | modificado (status, §0 níveis de evidência, etapa 5, A10/A11/A14, spike 9 e 13, §6) |
| `docs/AUTHENTICATION.md` | modificado (aviso do spike 13, §5 camadas, §5.1 esgotamento de cotas, desafio sem estado, testes) |
| `docs/SCHEDULING.md` | modificado (§2.1 invariantes, mecanismo, ordenamentos, testes; correção de um item de lista que estava colado à tabela) |
| `docs/DATABASE.md` | modificado (`appointment_resources.schedule_revision`, `auth_challenges` sem desafio de login gravado) |
| `docs/DECISIONS.md` | modificado (ADR-012 status, ADR-030 detecção em 3 camadas) |
| `docs/CLOUDFLARE_LIMITS.md` | modificado (legenda de evidências, etiquetas, plano de medição) |
| `docs/SESSION_LOG.md` | modificado (esta entrada e estado atual) |

Nenhum arquivo removido. `CLAUDE.md` mantido por decisão do usuário. Arquivo `CLAUDE.zip` na raiz (não criado pelo agente; antes aparecia `.zip`/`docs.zip`) não foi tocado.

#### 4. Decisões técnicas

- Usuário: manter `CLAUDE.md` na raiz; manter `docs/SESSION_LOG.md` como diário permanente.
- ADR-030 (proposta) ampliado com a detecção em três camadas. Demais status inalterados (ver Sessão 1 §4 e DECISIONS).

#### 5. Decisões pendentes

| Decisão | Depende de |
|---|---|
| Aprovação explícita para iniciar a F1 | Usuário |
| ADRs propostos na F0.2 (003 revisão 2, 023 ajuste, 028–032) — aprovação formal | Usuário (F0.2 aprovada "conceitualmente") |
| ADR-012 e ADR-029 | Spikes 1 e 13 (com domínio real) + usuário |
| Provedor de e-mail de produção | Usuário (antes da F2) |

#### 6. Problemas conhecidos

- Quantidade de regras de rate limiting do WAF no plano Free não confirmada na documentação ([HIPÓTESE]).
- Sem camada de borda (sem domínio), a cota de requests do Worker pode ser esgotada por ataque distribuído.
- Demais riscos da Sessão 1 seguem válidos.

#### 7. Testes

- Executados: **nenhum** (somente documentação).

#### 8. Próximas tarefas

1. Usuário revisa os ajustes e dá (ou não) a aprovação explícita da F1.
2. Usuário provê os pré-requisitos do F1_PLAN §2 (conta Cloudflare dev + `wrangler login`, domínio de teste, remoto GitHub, dispositivos).
3. Após aprovação: F1 etapa 1.

#### 9. Ponto de retomada

> Ler este arquivo, `README.md`, `docs/ROADMAP.md` e `docs/F1_PLAN.md`. Confirmar se o usuário aprovou explicitamente o início da F1. **Se aprovado:** iniciar a etapa 1 do F1_PLAN (estrutura do repositório) sem módulos funcionais nem login definitivo; registrar evidências com etiqueta de nível. **Se não:** aplicar ajustes pedidos e registrar nova sessão.


### Sessão 2026-11-27 — Sessão 1 (início: não registrado · fim: 20:10 −03:00)

#### 1. Estado atual

- Fase F0.2 concluída do lado do agente; aguardando aprovação do usuário.
- Nenhuma implementação de código.

#### 2. O que foi concluído

| Entrega | Validação |
|---|---|
| Inspeção do repositório (vazio) e da toolchain local (Node 24.21, npm 11.19, Docker 29.5, Compose 5.1, Git 2.56) | Comandos executados |
| Verificação dos limites do Cloudflare Free na documentação oficial | Fontes listadas em CLOUDFLARE_LIMITS §1 |
| **F0** — documentação inicial (README + docs de arquitetura, banco, multi-tenancy, módulos, agenda, limites, decisões, roadmap) | Commit `d732cc2` feito pelo usuário |
| Ambientes e domínios: ENVIRONMENTS.md e DNS_ROUTING.md (ADR-016 a 020) | Documental; sem código |
| **F0.1** — revisão independente 1 (9 pontos: multiunidade, ciclo de vida, recorrência, PWAs, cron, autenticação, provisionamento, precedência, custo D1) | Revisada pelo usuário ("nove pontos tratados de maneira consistente") |
| **F0.2** — revisão complementar: AUTHENTICATION.md, PK da ocupação com `tenant_id`, trava de revisão de jornadas, reembolsos, memória de cálculo do D1, portabilidade Free → Paid, F1_PLAN.md, este SESSION_LOG | **Não validada** — aguarda revisão do usuário |
| Benchmark local de PBKDF2 (WebCrypto, Node 24, i7-13700H), fora do projeto (pasta temporária) | Dados em CLOUDFLARE_LIMITS §6 |

#### 3. Arquivos alterados

| Arquivo | Ação | Commit |
|---|---|---|
| `.gitignore`, `.editorconfig` | criados | `d732cc2` |
| `README.md` | criado; modificado na F0.1 e F0.2 | parcial (`d732cc2`) |
| `docs/ARCHITECTURE.md`, `DATABASE.md`, `MULTITENANCY.md`, `MODULES.md`, `SCHEDULING.md`, `CLOUDFLARE_LIMITS.md`, `DECISIONS.md`, `ROADMAP.md` | criados; modificados na F0.1 e F0.2 | parcial (`d732cc2`) |
| `docs/ENVIRONMENTS.md`, `docs/DNS_ROUTING.md` | criados; modificados na F0.2 | parcial (`d732cc2`) |
| `docs/AUTHENTICATION.md` | criado (F0.2) | não commitado |
| `docs/F1_PLAN.md` | criado (F0.2) | não commitado |
| `docs/SESSION_LOG.md` | criado (F0.2) | não commitado |
| `CLAUDE.md` (raiz) | criado (F0.2) por iniciativa do agente, **sem pedido explícito** — carrega este protocolo automaticamente em cada sessão; manter ou remover é decisão do usuário | não commitado |

Nenhum arquivo removido. Arquivo `.zip` na raiz (não criado pelo agente) não foi tocado; anteriormente aparecia como `docs.zip`.

#### 4. Decisões técnicas (ver DECISIONS.md)

Status conforme `docs/DECISIONS.md` (fonte oficial):

| Situação | ADRs |
|---|---|
| Aceitas | 002, 004, 005, 006, 007, 011, 013, 014, 015, 016, 018, 019; da revisão 1: 009, 021, 022, 024, 025, 026, 027 |
| Aceitas por decisão do usuário nesta sessão | 001 (Free no MVP, não definitivo), 017 (staging separado, para a implantação), 020 (conta de produção separada), 022 (prazos 24 h/15 min e aprovação antes da cobrança), 010 (caminhos `/agendar/` e `/painel/`) |
| **Propostas F0.2 — aguardando aprovação** | 003 (PK com `tenant_id`), 023 (ajuste de reembolso), 028, 029, 030, 031, 032 |
| Provisórias (dependem de spike) | 008 (spike 3), 010 (validação técnica, spike 10), 012 (spikes 1 e 13), 028 `WITHOUT ROWID` (spikes 8/9), 029 (spike 13 com domínio real) |

#### 5. Decisões pendentes

| Decisão | Depende de |
|---|---|
| Aprovação da F0.2 e do plano da F1 | Usuário |
| ADR-012 (passkeys + código por e-mail) | Spikes 1 e 13 + usuário |
| ADR-029 (host canônico da equipe, RP ID por superfície) | Spike 13 + usuário |
| ADR-010 (duas PWAs) — validação técnica | Spike 10 |
| ADR-028 (`WITHOUT ROWID`) | Spikes 8 e 9 |
| Provedor de e-mail de produção | Usuário (antes da F2) |
| Gateway de pagamento | Usuário (F6) |

#### 6. Problemas conhecidos

- Capacidade do D1 no Free é **hipótese** (~870–1.020 agendamentos/dia em G15; ~325–520 em G5), com a leitura como provável gargalo.
- Hash de senha com parâmetros OWASP inviável no Free (600k PBKDF2 = 147,5 ms locais; teto de 100k iterações no workerd).
- Duas PWAs no mesmo hostname não validadas; suporte do `vite-plugin-pwa` a dois SWs é hipótese.
- WebAuthn: comportamento de RP ID `localhost` em `*.localhost` e de domínio-pai não verificado.
- CPU do consumidor de Queue no Free: documentação conflitante.
- Idempotência de estorno e expiração de Pix nos gateways não confirmadas.

#### 7. Testes

- Executados: **nenhum teste de software** (não há código). Único dado medido: benchmark local de PBKDF2.
- Necessários: todos os critérios A1–A16 e spikes do F1_PLAN.

#### 8. Próximas tarefas

1. Usuário revisa e aprova a F0.2 e o `docs/F1_PLAN.md`.
2. Usuário decide se faz commit da documentação F0.1/F0.2.
3. Usuário provê: conta Cloudflare Free de dev/staging (`wrangler login`), **domínio de teste na conta dev (obrigatório para concluir o spike 13)**, repositório remoto no GitHub, dispositivos para as matrizes de PWA/WebAuthn.
4. Usuário decide se mantém o `CLAUDE.md` da raiz (criado pelo agente sem pedido explícito, para carregar o protocolo automaticamente).
5. Após aprovação: F1 etapa 1 (estrutura do repositório), seguindo a ordem do F1_PLAN §3.

#### 9. Ponto de retomada

> Ler este arquivo, `README.md`, `docs/ROADMAP.md` e `docs/F1_PLAN.md`. Confirmar com o usuário se a F0.2 e o plano da F1 foram aprovados. **Se aprovados:** iniciar a F1 pela etapa 1 (estrutura do repositório: `.gitattributes`, workspaces npm, TypeScript, ESLint) sem implementar módulos funcionais nem login definitivo. **Se não aprovados:** aplicar os ajustes pedidos na documentação e registrar nova sessão aqui.
