# Plano da F1 — Fundação técnica

**Status:** **planejamento aprovado** pelo usuário (27/11/2026); ajustes obrigatórios aplicados às 20:26 e esclarecimentos (A11, isolamento de `resource_schedules`, A14) registrados às 20:32 −03:00 — **aguardando autorização explícita para iniciar a implementação**.
**Objetivo:** provar que a fundação arquitetural funciona — estrutura, ambiente local, integração React/Vite/Workers, D1/Drizzle, primeiras migrations multi-tenant, testes automatizados — e responder aos spikes que podem mudar decisões (autenticação, duas PWAs, comportamento do D1).
**Fora do escopo:** módulos funcionais do produto (cadastros, agenda, notificações reais, pagamentos), login definitivo da equipe (depende do ADR-012/029), painel administrativo.

## 0. Níveis de evidência

Todo resultado registrado (testes, medições, spikes, SESSION_LOG, CLOUDFLARE_LIMITS) leva **exatamente uma** etiqueta de origem. Níveis não se misturam nem se substituem.

| Etiqueta | Onde foi obtido | Vale para | Não vale para |
|---|---|---|---|
| **[LOCAL]** | Máquina do desenvolvedor ou CI: Node, Vitest, miniflare/workerd local, D1 local (`.wrangler/state`), Playwright em `*.localhost` | Correção funcional, isolamento, concorrência lógica (PK/CHECK/rollback), contratos | Custo D1 (cobrança), CPU no Worker, comportamento de rede/edge, instalação real de PWA |
| **[DEV-REMOTO]** | Conta Cloudflare de dev/staging: Worker em workers.dev ou domínio de teste, D1 remoto de desenvolvimento | `rows_written`/`rows_read` cobrados, CPU por request e por cron, compatibilidade com o runtime real, RP ID/navegadores | Volume e mix reais de produção |
| **[PROD]** | Conta de produção, com tráfego real | Capacidade real, mix de operações, conversão | — |
| **[HIPÓTESE]** | Estimativa sem medição | Dimensionamento e decisão provisória | Qualquer afirmação de capacidade ou garantia |

Regras:

- Uma hipótese só é promovida quando existe evidência arquivada (`spikes/<nn>/RESULTS.md`, relatório de teste ou log), com data/hora, ambiente, versões e dados brutos. A promoção cita o arquivo.
- Medição [LOCAL] **nunca** promove hipótese de custo ou CPU: o D1 local e o miniflare não cobram nem limitam como o serviço real.
- Nenhum teste da F1 é executado na conta de produção. [PROD] só existe depois do lançamento.
- Resultado parcial (ex.: spike 13 sem domínio real) é registrado como parcial e não aprova a decisão dependente.

## 1. Princípios da F1

- Código de produto e código de spike ficam separados: `spikes/<nn>-<nome>/` é descartável e não é importado pelo produto.
- Nada de limite do Free fixo no código (ADR-032).
- Toda tarefa só é marcada concluída com evidência (teste verde, log, captura, medição).
- Decisões que dependem de aprovação (ADR-012, ADR-029) não são implementadas como definitivas.

## 2. Pré-requisitos do usuário

| Item | Necessário para | Bloqueia |
|---|---|---|
| Autorização explícita para iniciar a implementação (plano já aprovado em 27/11/2026) | Início da F1 | tudo |
| Conta Cloudflare Free de dev/staging + `npx wrangler login` | Spikes 1, 2, 8, 9, 11, 12, 13 (medições em ambiente real) | Etapa 7 |
| Repositório remoto no GitHub (privado) | CI | Etapa 6 (CI); o resto roda local |
| Dispositivos: Android com Chrome, iPhone com iOS 16.4+, desktop com Chrome/Edge (+ Safari macOS, se houver) | Spike 10 e 13 | Etapa 7 |
| **Domínio de teste na conta dev** (qualquer domínio barato, zona no Free) | Spike 13: `workers.dev` está na Public Suffix List e não permite testar RP ID de domínio-pai; `*.localhost` é caso especial do navegador | **Conclusão do spike 13 → ADR-029 → ADR-012 → início da autenticação na F2** |

## 3. Etapas e entregas

Ordem pensada para validar cedo o que pode mudar o schema ou a stack.

### Etapa 1 — Estrutura do repositório

- `.gitattributes` (LF), `.nvmrc` (Node 22 LTS ou superior), `package.json` raiz com **npm workspaces**.
- Workspaces: `apps/platform`, `packages/domain`, `packages/db`, `packages/contracts`.
- TypeScript estrito (`tsconfig.base.json` + project references), ESLint (incluindo `no-restricted-imports` que proíbe acesso direto ao Drizzle da base tenant fora de `repo.ts`), Prettier.
- Scripts raiz: `dev`, `build`, `typecheck`, `lint`, `test`, `test:integration`, `e2e`, `db:generate`, `db:migrate:local`, `db:seed:local`, `check` (tudo em sequência).
- Organização de módulos conforme ARCHITECTURE §5, com **um** módulo de exemplo mínimo (`core.health`) para provar o registry — sem módulos funcionais.

### Etapa 2 — Ambiente local com Docker

- `docker-compose.yml` com **Mailpit** (SMTP 1025, UI/API 8025), healthcheck e volume nomeado.
- `docker/dev.Dockerfile` (Debian + Node) e serviço opcional `app` (perfil `container-dev`) para quem preferir dev 100% em container (ADR-011).
- `.dev.vars.example` com todas as variáveis do ENVIRONMENTS §2 (sem segredos reais).
- Documentação no README: do clone ao `npm run dev` em ≤ 5 comandos.

### Etapa 3 — React + TypeScript + Vite + Workers

- `apps/platform` com Cloudflare Vite Plugin, Hono no Worker, React 18+, Tailwind, shadcn/ui (só os componentes usados nas telas mínimas).
- Três entradas: `/agendar/`, `/painel/`, `/admin/` com telas mínimas ("olá, <tenant>" / "admin") lendo `/api/*/bootstrap` simplificado; `/` → 302 `/agendar/`; `/painel/` em host de domínio próprio → 302 ao host canônico.
- `AppConfig` com Zod, memoizado por isolate, com as regras de segurança por ambiente (ENVIRONMENTS §2).
- `wrangler.jsonc` com LOCAL (top-level) e `env.development|staging|production` (staging/production sem deploy nesta fase).
- Middleware: `requestId`, `tenantResolver` (host → `tenant_domains`, cache em memória), override de dev (ADR-018), erros tipados.
- Cron handler mínimo com `job_state` e um job de exemplo idempotente em lote (base para o spike 11).

### Etapa 4 — D1 + Drizzle

- `packages/db`: schema Drizzle separado por base (`schema/control.ts`, `schema/tenant.ts`), config do drizzle-kit por base, migrations SQL em `migrations/{control,tenant}`.
- Helper de repositório tenant-scoped (`scoped(ctx)`), `getTenantDb(env, tenant)` (retorna `DB_TENANT`; ponto único para sharding futuro).
- Aplicação de migrations via `wrangler d1 migrations apply` (local), documentada.

### Etapa 5 — Primeiras migrations e estrutura multi-tenant

Somente o necessário para provar isolamento e resolução de tenant (o resto entra nas fases dos módulos):

| Base | Tabelas da F1 |
|---|---|
| control | `tenants`, `tenant_domains`, `modules`, `tenant_modules`, `job_state` |
| tenant | `units`, `resources`, `resource_units`, **`resource_schedules`**, `resource_schedule_revisions`, `resource_occupancy` (PK `(tenant_id, resource_id, slot_start)`), `appointments` (colunas mínimas para FK), `appointment_resources` (com `schedule_revision`), `outbox` |

- PKs `(tenant_id, id)` e FKs compostas conforme DATABASE §2. Em particular, `resource_schedules` tem FKs compostas `(tenant_id, resource_id) → resources`, `(tenant_id, unit_id) → units` e `(tenant_id, resource_id, unit_id) → resource_units`; `resource_units` e `resource_schedule_revisions` também usam FKs com `tenant_id`.
- Índices parciais e CHECKs em migration SQL explícita quando o Drizzle não gerar.
- **Serviço mínimo de edição de jornada** (`packages/domain` + repositório): validação "sem sobreposição entre unidades" e gravação com trava de revisão (ADR-030), só o necessário para o critério A11. Sem telas nem API pública de jornada nesta fase.
- Seed idempotente: 2 tenants (`tenant-a`, `tenant-b`), hosts por ambiente (`*.localhost` no LOCAL, `*.orbia.test` nos testes), 2 unidades e 2 recursos por tenant (1 profissional vinculado às 2 unidades, com jornada inicial).

### Etapa 6 — Testes automatizados e CI

- **Vitest** em `packages/domain` e `packages/contracts` (unitários puros).
- **Vitest + `@cloudflare/vitest-pool-workers`** em `apps/platform` (integração com D1 local efêmera, `SELF.fetch` com hosts `*.orbia.test`).
- **Playwright** (`e2e/`) contra `vite dev`/`preview` em `*.localhost`.
- Cobertura com v8; relatório HTML e JUnit.
- **GitHub Actions** (quando houver remoto): `typecheck → lint → test → test:integration → build → e2e`, artefatos de relatório anexados.

### Etapa 7 — Spikes técnicos

Cada spike tem pasta própria, `README.md` (hipótese, método, critério de aprovação) e `RESULTS.md` (dados brutos, ambiente, versão, data/hora, conclusão). O resultado é resumido em DECISIONS ("Resultado dos spikes") e no SESSION_LOG.

| # | Spike | Prioridade |
|---|---|---|
| 1 | Autenticação — CPU e compatibilidade | alta |
| 13 | WebAuthn com múltiplos hosts | alta |
| 10 | Duas PWAs | alta |
| 8 | `WITHOUT ROWID` + FKs compostas no D1/Drizzle | alta |
| 9 | `rows_written`/`rows_read` reais | alta |
| 11 | CPU do cron por tamanho de lote | alta |
| 7 | Vite multi-entry + `*.localhost` + cookies + deep links | alta (coberto na etapa 3) |
| 5 | Mailpit a partir do workerd | média |
| 2 | Rate limiting binding no Free | média |
| 12 | CPU do consumidor de Queue no Free | baixa |
| 3, 4, 6 | Cache API (requer domínio), triggers (só plano B), Web Push | adiados para a fase que os usa |

## 4. Protocolos dos spikes principais

### Spike 1 — Autenticação (CPU e compatibilidade)

- **Hipótese:** verificação WebAuthn (ES256/Ed25519) e HMAC do código cabem com folga em 10 ms; PBKDF2 600k e Argon2id OWASP não cabem.
- **Método:** Worker de teste na conta dev (workers.dev), endpoints que executam cada operação N vezes por request isolado; medir CPU por request no dashboard/`wrangler tail` (campo de CPU) com ≥ 30 amostras por operação: PBKDF2 100k/210k/310k/600k (registrar erro se o teto de 100k bloquear), Argon2id WASM (19 MiB, t=2, p=1), verificação de asserção WebAuthn com `@simplewebauthn/server` (e alternativa mínima), HMAC-SHA256.
- **Aprovação:** p95 de CPU da verificação WebAuthn ≤ 5 ms; biblioteca roda no workerd sem polyfills de Node incompatíveis.
- **Evidência:** tabela p50/p95/máx, prints do dashboard, versões (workerd/compat date, biblioteca).

### Spike 13 — WebAuthn com múltiplos hosts

- **Hipótese:** RP ID = `<root>` funciona em todos os subdomínios; domínio próprio não funciona (esperado) e o redirecionamento ao host canônico resolve; `localhost` serve como RP ID em `*.localhost`.
- **Método:** página mínima de registro/login com dois subdomínios do mesmo domínio raiz **no domínio de teste da conta dev (pré-requisito)**, mais um host "estrangeiro" simulando domínio próprio. Sem o domínio, só é possível testar parcialmente (`*.localhost` e workers.dev, que não representam produção): o spike fica **inconclusivo** e o ADR-029 não pode ser aprovado.
- **Casos:** registrar em `a.<root>`, autenticar em `b.<root>` (credencial deve ser rejeitada pelo servidor por pertencer a outro tenant, mas aceita pelo navegador); tentar em domínio estrangeiro (falha esperada); redirecionamento `/painel/`; RP ID `localhost` em `a.localhost`.
- **Navegadores:** Chrome (desktop/Android), Safari (macOS/iOS), Firefox, Edge; passkey sincronizada (iCloud/Google) e chave de segurança, se disponível.
- **Aprovação:** todos os casos com o comportamento esperado nos navegadores da matriz, **executados no domínio real de teste**; divergências documentadas com alternativa (RP ID por host do tenant).
- **Sem domínio real:** o resultado é **parcial e inconclusivo**. Nesse caso, ADR-012 e ADR-029 **permanecem pendentes** e a **autenticação definitiva da F2 não pode começar**. Testes feitos só em `*.localhost`/workers.dev são registrados como [LOCAL]/[DEV-REMOTO] parciais e não aprovam o spike.
- **Evidência:** matriz preenchida (navegador, versão, SO, resultado), capturas, logs do servidor.

### Spike 10 — Duas PWAs

- **Hipótese:** dois manifests e dois Service Workers com escopos disjuntos (`/agendar/`, `/painel/`) convivem no mesmo hostname, instaláveis de forma independente.
- **Método:** build real com as duas entradas; manifests servidos pelo Worker; SWs gerados por `vite-plugin-pwa` (`injectManifest`) — se o plugin não suportar dois SWs num build, alternativa: build separado do SW com Workbox CLI/`workbox-build`, documentado.
- **Itens a comprovar:**

| Item | Como | Evidência |
|---|---|---|
| Geração dos dois manifests | Requests a `/agendar/manifest.webmanifest` e `/painel/manifest.webmanifest`; validação de `id`, `scope`, `start_url`, ícones | Teste Playwright + Lighthouse (installability) |
| Dois SWs independentes | Arquivos distintos no build; registro de cada um no próprio caminho | Lista de artefatos do build; `navigator.serviceWorker.getRegistrations()` |
| Escopos sem sobreposição | Em `/painel/`, `controller.scriptURL` é o SW do painel; em `/agendar/`, o do agendar; `/` sem SW | Teste Playwright |
| Instalação das duas aplicações | Instalar ambas no mesmo host | Capturas por dispositivo |
| Atualização | Novo build → aviso "nova versão" só na PWA alterada; a outra permanece | Teste Playwright (dois builds) + manual |
| Remoção de cache | Caches nomeados por app e versão; versão antiga removida no `activate`; desinstalar uma não apaga a outra | Teste Playwright (`caches.keys()`) + manual |
| Android | Chrome e Samsung Internet | Matriz manual |
| iOS | Safari 16.4+: adicionar as duas à Tela de Início; abrir; armazenamento isolado | Matriz manual |
| Desktop | Chrome e Edge (Windows); Safari (macOS, se houver) | Matriz manual |

- **Aprovação:** todos os itens com resultado esperado; qualquer falha reabre o ADR-010 com alternativas documentadas.

### Spikes 8 e 9 — Comportamento do D1

- **Método:** migrations de teste na conta dev (D1 remoto) e no local; cada operação isolada registra `meta.rows_written`, `meta.rows_read` e duração.
- **Casos:** INSERT/DELETE em tabela rowid com PK composta e 0/1/2 índices; mesmo em `WITHOUT ROWID`; UPDATE com e sem coluna indexada; entrada/saída de índice parcial; violação de PK dentro de `batch()` (rollback total e cobrança da tentativa); CHECK violado em batch; FK composta violada; leitura por faixa de PK; `UPDATE … RETURNING`; janela `ROW_NUMBER()`.
- **Aprovação:** hipóteses H1–H4 confirmadas ou refutadas com números; Drizzle gera (ou aceita migration manual revisada para) `WITHOUT ROWID` e FKs compostas.
- **Evidência:** tabela de resultados e atualização do CLOUDFLARE_LIMITS §2 com `[MEDIDO-DEV]` (só o que foi medido no D1 remoto de dev); casos rodados no D1 local ficam em seção separada `[MEDIDO-LOCAL]` e não promovem as hipóteses de custo.

### Spike 11 — CPU do cron

- **Método:** cron de teste a cada minuto na conta dev, processando lotes de 1/5/10/20 itens de uma outbox sintética com envio para endpoint de eco; medir CPU por execução (≥ 30 execuções por tamanho).
- **Aprovação:** maior lote com p95 ≤ 7 ms (margem de 30%) definido como padrão de `OUTBOX_BATCH_SIZE` no Free.
- **Evidência:** tabela por lote, prints do dashboard.

## 5. Critérios objetivos de aceite da F1

A F1 só é concluída quando **todos** forem verdadeiros, com evidência anexada no SESSION_LOG:

| # | Critério | Verificação |
|---|---|---|
| A1 | Em máquina limpa (Windows e Linux/CI): `npm ci`, `docker compose up -d`, `npm run db:migrate:local`, `npm run db:seed:local`, `npm run dev` funcionam sem passos manuais extras | Execução registrada |
| A2 | `npm run typecheck` e `npm run lint` com zero erros e zero warnings não justificados | Saída do comando / CI |
| A3 | `npm test` e `npm run test:integration` verdes; cobertura ≥ 90% de linhas em `packages/domain` e no módulo de config/resolução de host | Relatório de cobertura |
| A4 | `npm run build` gera o Worker e as três entradas; `npm run e2e` verde | Relatório Playwright |
| A5 | Resolução de host: `tenant-a.orbia.test`, `tenant-b.orbia.test`, `admin.orbia.test`, host desconhecido e override de dev produzem os contextos esperados | Testes de integração |
| A6 | Isolamento: insert com FK composta cruzando tenants falha — incluindo, **diretamente no banco (SQL, sem passar pela aplicação)**, `resource_schedules` com recurso do tenant A e unidade do tenant B, com recurso e unidade de B sob `tenant_id` de A, e com unidade não vinculada ao profissional; mesmo para `resource_units`, `resource_occupancy` e `resource_schedule_revisions`. Repositório escopado nunca retorna linha de outro tenant; lint bloqueia acesso direto ao Drizzle | Testes [LOCAL] + lint |
| A7 | Config: staging/production recusam `TENANT_OVERRIDE_ENABLED=true`, `COOKIE_SECURE=false` e `http` | Testes unitários |
| A8 | Migrations reproduzíveis: base vazia → migrations → schema esperado; `drizzle-kit check` limpo | Teste + comando |
| A9 | Seed idempotente: executado 2× → mesmas contagens | Teste |
| A10 | Ocupação: inserção concorrente (`Promise.all`, N=20) do mesmo `(tenant, recurso, slot)` → exatamente 1 sucesso; batch com conflito faz rollback total | Teste de integração [LOCAL] |
| A11 | Trava de revisão com **alterações reais de jornada** em `resource_schedules`, pelo serviço de edição: (a) duas edições simultâneas da jornada do mesmo profissional em unidades diferentes, com sobreposição → exatamente 1 sucesso, a outra recebe `SCHEDULE_REVISION_CONFLICT`, e a jornada final em `resource_schedules` não tem sobreposição; (b) 10 edições simultâneas, **todas partindo explicitamente da mesma revisão inicial `R0`** (lida antes do disparo e passada a cada edição) → **1 vencedora e 9 conflitos** (`SCHEDULE_REVISION_CONFLICT`); a revisão atual passa a `R0 + 1`; o conteúdo de `resource_schedules` é **idêntico** ao da edição vencedora, sem nenhuma linha das perdedoras (sem mistura); (c) uma edição perdedora, repetida **após recarregar a revisão** (`R0 + 1`), grava com sucesso e a revisão passa a `R0 + 2` | Teste de integração [LOCAL] |
| A12 | Job de exemplo do cron converge em várias execuções com lote = 1 (idempotência + progresso em `job_state`) | Teste de integração |
| A13 | Mailpit recebe e-mail enviado pelo Worker no LOCAL | Teste/manual com captura |
| A14 | Spikes 1, 7, 8, 9, 10, 11 e 13 com `RESULTS.md` completo, com etiqueta de nível de evidência (§0) e resumo em DECISIONS; spikes 2, 5 e 12 executados ou justificadamente adiados. Ver a distinção abaixo para o spike 13 | Arquivos |

**A14 — duas decisões distintas sobre o spike 13:**

| Decisão | Pode ocorrer com spike 13 parcial (sem domínio real)? | Condição |
|---|---|---|
| **Encerrar a F1** | **Sim** | `RESULTS.md` do spike 13 registra explicitamente "parcial e inconclusivo", com o que foi e o que não foi testado; a pendência fica em DECISIONS, ROADMAP e SESSION_LOG |
| **Aprovar a autenticação para a F2** (ADR-012 e ADR-029) | **Não** | Exige spike 13 repetido **com domínio real** na conta dev, com evidência [DEV-REMOTO] completa da matriz de navegadores; só então o usuário decide os ADRs |

Encerrar a F1 não implica aprovar a autenticação. Até a segunda condição, a F2 pode avançar apenas em itens que não dependem da autenticação definitiva.
| A15 | README, ROADMAP, SESSION_LOG e ADRs atualizados com os resultados; divergências entre doc e código = zero ou listadas | Revisão |
| A16 | CI no GitHub executando o pipeline completo (se o remoto existir; senão, `npm run check` local registrado) | Execução |

## 6. Testes e evidências que serão produzidos

| Tipo | Conteúdo | Artefato e nível |
|---|---|---|
| Unitários | Config por ambiente, normalização de host, classificação admin/tenant/desconhecido, cálculo de slots de ocupação (base), validação de jornada sem sobreposição | Relatório Vitest + cobertura — **[LOCAL]** |
| Integração | Resolução de tenant via `SELF.fetch`, isolamento (FK composta, repositório escopado), concorrência da ocupação, trava de revisão com edição real de jornada, job em lotes, migrations e seed | Relatório Vitest (pool workers) — **[LOCAL]** |
| E2E | Três entradas em `*.localhost`, redirecionamentos (`/`, `/painel/` em domínio próprio simulado), escopos dos SWs, manifests | Relatório Playwright + traces + capturas — **[LOCAL]** |
| Lint/typecheck | Pipeline completo | Saída do CI — **[LOCAL]** (CI conta como LOCAL: não usa serviços Cloudflare reais) |
| Spikes de CPU, D1 e WebAuthn | `rows_written`/`rows_read`, CPU por request e por cron, matrizes de navegador | `spikes/*/RESULTS.md` — **[DEV-REMOTO]**; partes executadas localmente marcadas [LOCAL] em seção separada |
| Spike de PWA | Matriz de dispositivos com capturas | `spikes/10-*/RESULTS.md` — **[DEV-REMOTO]** (build servido pela conta dev) + verificações automatizadas [LOCAL] |
| Diário | Registro por sessão com data/hora e etiqueta de cada evidência citada | `docs/SESSION_LOG.md` |

Testes em produção: **nenhum na F1**.

## 7. Riscos da F1

| Risco | Mitigação |
|---|---|
| Cloudflare Vite Plugin com múltiplas entradas e fallback SPA por diretório não se comporta como esperado | Spike 7 cedo (etapa 3); alternativa: `run_worker_first` por prefixo |
| `vite-plugin-pwa` não gera dois SWs independentes | Alternativa com `workbox-build` (spike 10) |
| Drizzle não gera FKs compostas/`WITHOUT ROWID` | Migration SQL explícita revisada (spike 8) |
| Spikes de CPU exigem conta Cloudflare do usuário | Etapas 1–6 seguem localmente; spikes remotos ficam pendentes até a conta existir |
| Spike 13 sem domínio de teste | Resultado parcial e inconclusivo; ADR-029/012 permanecem pendentes e a autenticação da F2 não começa até o spike ser repetido com domínio |
| Windows: file watching e caminhos | Documentar; dev em container como alternativa |

## 8. Depois da F1

Com os spikes concluídos, o usuário decide ADR-012/029 (autenticação) e ADR-010 (PWAs). A implementação do login real e do painel central segue na F2.
