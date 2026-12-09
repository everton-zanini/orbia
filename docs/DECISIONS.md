# Registro de decisões (ADRs)

Formato: contexto → decisão → alternativas rejeitadas → consequências. Status: `aceita`, `provisória` (depende de spike ou aprovação), `revisada` (alterada em revisão; data indicada), `substituída`.

Histórico de revisões:

- 27/11/2026 — revisão independente 1: ADRs 003, 009, 010 e 012 revisados; ADRs 021 a 028 criados.
- 27/11/2026 — revisão independente 2: ADRs 001, 003, 010, 012, 017, 020, 022, 023 e 028 revisados; ADRs 029 a 032 criados; decisões de produto do usuário registradas.

---

## ADR-001 — Free no MVP, sem ser restrição definitiva
**Status:** revisada (usuário, 27/11/2026) — aceita
**Contexto:** Free tem 100k req/dia, 10 ms de CPU por request e por execução de cron, 100k escritas e 5M leituras D1/dia por conta.
**Decisão:** o MVP começa no Workers Free para minimizar custo, com as limitações documentadas em [CLOUDFLARE_LIMITS.md](CLOUDFLARE_LIMITS.md). O Free **não** é restrição definitiva: segurança, confiabilidade e escalabilidade não são sacrificadas para permanecer nele, e a migração para o Workers Paid deve ocorrer sem reescrita (ADR-032).
**Substitui:** "operar somente no Free" (versão anterior).
**Consequências:** capacidade estimada [HIPÓTESE] ~870–1.020 agendamentos/dia em G15 e ~325–520 em G5 na conta de produção, com a leitura como provável gargalo (CLOUDFLARE_LIMITS §2.8); gatilhos de migração em CLOUDFLARE_LIMITS §8.

## ADR-002 — Duas bases D1 (`control` e `tenant`)
**Status:** aceita
**Contexto:** 500 MB por base no Free; sharding futuro; blast radius.
**Decisão:** `DB_CONTROL` e `DB_TENANT`; função única `getTenantDb()`; coluna `tenants.db_shard`.
**Rejeitadas:** uma base (sharding futuro mais caro); uma base por tenant (máx. 10 bases; migrations N vezes).
**Consequências:** sem join/transação entre bases; operações entre bases seguem o ADR-025.

## ADR-003 — Anti-conflito por slots discretos com PK
**Status:** revisada 2× (27/11/2026) — revisão 1 aprovada na revisão independente; **PK com `tenant_id` (revisão 2): proposta F0.2 — aguardando aprovação**
**Decisão:** `resource_occupancy` com **PK `(tenant_id, resource_id, slot_start)`** (revisão 2; antes `(resource_id, slot_start)`), gravada no mesmo `db.batch()` do agendamento. FKs compostas `(tenant_id, resource_id) → resources` e `(tenant_id, appointment_id) → appointments`. **Revisão 1:** sem índice secundário por `appointment_id`; a liberação recalcula os slots e apaga por faixa de PK; pais nunca sofrem hard delete com ocupação existente.
**Motivo da revisão 2:** o `resource_id` já é único, então a garantia anti-conflito não muda; o prefixo `tenant_id` reforça o isolamento no nível das chaves, sustenta as FKs compostas e prepara o sharding. Custo: PK mais larga (bytes), mesma contagem de escritas [HIPÓTESE]. Ocupação existe ⇔ `occupancy_state ∈ {held, occupied}` (ADR-022). Chave por `resource_id` também garante o profissional multiunidade (ADR-021).
**Rejeitadas:** `INSERT … WHERE NOT EXISTS` (depende da serialização do runtime — plano B); Durable Object como lock.
**Consequências:** invariante declarativa e testável; custo de escrita proporcional à granularidade.

## ADR-004 — Core kernel fixo e dependência Pagamentos → Financeiro
**Status:** aceita
**Decisão:** unidades, serviços, profissionais, clientes, agenda, acesso e configurações não são desligáveis (só ficam indisponíveis com o tenant suspenso). `payments` depende de `finance`.
**Rejeitadas:** tudo desligável; "Financeiro depende de Pagamentos" (spec original).

## ADR-005 — Camadas proporcionais à complexidade
**Status:** aceita
**Decisão:** domínio puro para agenda, recorrência, pagamentos, RBAC e precedência de módulos; CRUDs com `routes → service → repo`.

## ADR-006 — Pacotes mínimos
**Status:** aceita
**Decisão:** `packages/domain`, `packages/db`, `packages/contracts`. Adapters no worker.

## ADR-007 — Sessões próprias com cookie `__Host-`
**Status:** aceita
**Decisão:** tokens opacos, hash SHA-256 no D1, cookie sem `Domain`, sessão amarrada ao tenant; nomes distintos para sessão de plataforma e de tenant.
**Rejeitadas:** better-auth, Lucia (descontinuado), JWT (revogação difícil).

## ADR-008 — Cache de tenant em memória + Cache API, sem KV
**Status:** provisória (spike 3)
**Decisão:** memória 30 s + Cache API 60 s + D1. Suspensão e `force_off` bloqueiam escrita imediatamente; leitura em até 60 s.

## ADR-009 — Outbox transacional com despacho em lotes limitados
**Status:** revisada (27/11/2026)
**Contexto:** a versão anterior supunha que o cron drenaria a outbox. Cron no Free tem **10 ms de CPU por execução**.
**Decisão:** outbox gravada no mesmo batch do evento; lembretes como linhas agendadas (`next_attempt_at`); despacho por lotes pequenos com claim + lease, retry com backoff, distribuição justa por tenant (ADR-027). Cloudflare Queues como caminho opcional (`NOTIFICATIONS_VIA_QUEUE`) quando adequado e quando o spike 12 confirmar a CPU do consumidor.
**Rejeitadas:** drenar tudo numa execução; Queue obrigatória para tudo (≈3.300 mensagens/dia no Free).
**Consequências:** entrega "pelo menos uma vez"; duplicidade mitigada pela chave de idempotência do provedor.

## ADR-010 — Duas PWAs com caminhos e escopos disjuntos
**Status:** revisada (27/11/2026) — **provisória até os testes reais em dispositivos (spike 10)**
**Contexto:** a versão anterior usava a pública em `/` e a da equipe em `/painel/`. O escopo `/` contém `/painel/`, então as duas PWAs teriam escopos aninhados; a convivência de instalações aninhadas no mesmo hostname não foi validada.
**Decisão:**
- PWA pública: caminho **`/agendar/`**, manifest `/agendar/manifest.webmanifest` (`id: "/agendar/"`, `scope: "/agendar/"`, `start_url: "/agendar/"`), Service Worker `/agendar/sw.js` registrado com `scope: "/agendar/"`.
- PWA da equipe: caminho **`/painel/`**, manifest `/painel/manifest.webmanifest` (`id: "/painel/"`, `scope: "/painel/"`), Service Worker `/painel/sw.js` com `scope: "/painel/"`.
- Cada SW fica **dentro** do próprio diretório; assim o escopo máximo é o próprio caminho e não há `Service-Worker-Allowed`.
- `/` → redirecionamento 302 para `/agendar/`; `/admin/` sem PWA. Nenhum SW com escopo `/`.
- Manifests gerados pelo Worker por tenant (white-label); precache por `vite-plugin-pwa` em `injectManifest`, um SW por entrada.
- API sempre NetworkOnly; reserva bloqueada offline.
**Revisão 2 (27/11/2026):** caminhos `/agendar/` e `/painel/` **aprovados pelo usuário**; a arquitetura continua **provisória** até o spike 10 ([F1_PLAN.md](F1_PLAN.md#spike-10--duas-pwas)) comprovar manifests, dois SWs independentes, escopos, instalação, atualização/remoção de cache e comportamento em Android, iOS e desktop.
**Critério para aceitar:** matriz de testes do ARCHITECTURE §10 executada em dispositivos reais (Chrome Android, Chrome/Edge desktop, Safari iOS 16.4+, Samsung Internet) — instalar as duas no mesmo hostname, abrir cada uma, verificar que cada SW controla apenas o próprio caminho, atualização independente e push em cada uma. Testes automatizados (Playwright) cobrem registro, escopo e manifest; **a instalação em si é validada manualmente** e registrada.
**Rejeitadas:** escopos aninhados (`/` + `/painel/`); subdomínio de 2º nível (fora do Universal SSL); manifest estático.

## ADR-011 — Docker para serviços de apoio, dev nativo
**Status:** aceita
**Decisão:** `docker compose up -d` sobe Mailpit; `npm run dev` nativo. Dev 100% em container documentado como alternativa (imagem Debian).
**Rejeitada:** dev só em container (file watching lento em bind mount no Windows).

## ADR-012 — Autenticação da equipe
**Status:** revisada 2× (27/11/2026) — **hipótese pendente de validação técnica** (spikes 1 e 13) e da estratégia de múltiplos domínios (ADR-029). Spike 13 sem domínio real é parcial e inconclusivo: este ADR e o 029 permanecem pendentes e a autenticação definitiva da F2 não começa.
**Contexto:** OWASP recomenda PBKDF2-HMAC-SHA256 com 600 mil iterações (ou Argon2id 19 MiB, t=2). Dados (CLOUDFLARE_LIMITS §6): 600 mil = **147 ms** de CPU medidos localmente (≈15× o limite do Free); ~44 mil caberiam em 10 ms; o workerd tem teto padrão de **100 mil** iterações (PR #7550 propõe 1 milhão, ainda aberto). Argon2id/scrypt em WASM com parâmetros OWASP também custam dezenas de ms e memória (hipótese; spike 1 mede). **Reduzir parâmetros para caber no Free está descartado.**
**Opções:**

| Opção | Segurança | Cabe no Free? | Custo/UX |
|---|---|---|---|
| A. **Passkeys (WebAuthn) + código de uso único por e-mail** — sem senha | Alta: nada a quebrar offline; código curto com 5 tentativas e 10 min | Sim: verificação de assinatura ECDSA/Ed25519 é barata (spike 1 mede) | Exige provedor de e-mail já na F1; UX nova para parte do público; recuperação por e-mail |
| B. Só código por e-mail (magic code) | Média-alta (depende da conta de e-mail) | Sim | Login mais lento; dependente de entrega |
| C. Senha PBKDF2 600k / Argon2id no Workers Paid | Alta, padrão conhecido | Não (exige Paid; 600k ainda depende do teto do workerd → Argon2id WASM) | US$ 5/mês; contraria ADR-001 |
| D. Senha com hashing fora do Workers (serviço externo) | Alta | Parcial | Nova dependência e superfície de ataque — rejeitada |
| E. Reduzir iterações | Baixa | Sim | **Rejeitada** pelo usuário |

**Segurança do código por e-mail (A e B):** limites aplicados no próprio D1 — máx. 5 tentativas por desafio, máx. 3 códigos por conta a cada 15 min e 10/dia, bloqueio de 30 min após 3 desafios falhos, expiração de 10 min, código de 6 dígitos armazenado como HMAC com pepper, Turnstile no pedido — **sem** depender do rate limiting binding (spike 2). Detalhes em [AUTHENTICATION.md §5](AUTHENTICATION.md#5-proteção-contra-abuso).
**Recomendação (hipótese):** **A**, com host canônico da equipe e RP ID por superfície (ADR-029). Senha com Argon2id fica como fator adicional opcional no Paid. Parâmetros criptográficos não serão reduzidos. Decisão final após os spikes 1 e 13.

## ADR-013 — Produto "Orbia", domínio configurável
**Status:** aceita
**Decisão:** `PLATFORM_ROOT_DOMAIN` por ambiente (ADR-016); dev em `*.localhost`, testes em `orbia.test`.

## ADR-014 — Instantes em UTC, regras em hora local
**Status:** aceita
**Decisão:** epoch ms UTC no banco; horários em `HH:mm` + timezone IANA da unidade; conversão com `Intl`/`@date-fns/tz`.

## ADR-015 — Sem dados clínicos no MVP
**Status:** aceita
**Decisão:** nenhum prontuário ou dado de saúde. Módulo clínico futuro exige análise LGPD específica.

## ADR-016 — Configuração por ambiente, sem domínio no código
**Status:** aceita
**Decisão:** LOCAL, DEVELOPMENT, STAGING, PRODUCTION (+ test) como `env` do `wrangler.jsonc`; domínio raiz, host admin e alvo CNAME em variáveis validadas; bases D1 e segredos por ambiente; tenant resolvido por `tenant_domains`. Detalhes em [ENVIRONMENTS.md](ENVIRONMENTS.md).

## ADR-017 — Staging em domínio separado
**Status:** aceita para a etapa de implantação (usuário, 27/11/2026); o domínio será registrado quando o staging for montado
**Contexto:** Universal SSL cobre só raiz + 1º nível.
**Decisão:** staging em um segundo domínio (ex.: `orbia-staging.com.br`).

## ADR-018 — Override de tenant apenas em ambientes de desenvolvimento
**Status:** aceita
**Contexto:** `workers.dev` oferece um único host por Worker.
**Decisão:** cookie `__dev_tenant` via `/__dev/tenant/<slug>`, aceito só com `TENANT_OVERRIDE_ENABLED=true`; o parser de config recusa a flag em staging/produção e as rotas `/__dev/*` não existem fora de dev.

## ADR-019 — Rota única `*/*` por zona
**Status:** aceita
**Decisão:** rota `*/*` → Worker do ambiente; DNS curinga e `customers` como AAAA `100::` proxied; fallback origin da Cloudflare for SaaS = `customers.<raiz>`. Guia em [DNS_ROUTING.md](DNS_ROUTING.md).

## ADR-020 — Produção em conta Cloudflare separada
**Status:** aceita (usuário, 27/11/2026)
**Decisão:** conta A = PRODUCTION; conta B = DEVELOPMENT + STAGING.

## ADR-021 — Profissional único com jornada por unidade
**Status:** aceita (27/11/2026)
**Contexto:** um profissional pode atender em várias unidades; um recurso por unidade criaria identidades independentes e permitiria reservas simultâneas em locais diferentes.
**Decisão:** um registro `resources` (`type = professional`, `unit_id = NULL`) por pessoa; `resource_units` define onde atende; `resource_schedules` define a jornada por unidade, sem sobreposição entre unidades. A ocupação é por `resource_id`, então a PK impede conflito entre unidades. Recursos físicos continuam presos a uma unidade (CHECK).
**Rejeitadas:** recurso por unidade com vínculo "mesma pessoa" (invariante só na aplicação); bloqueio cruzado por trigger.
**Consequências:** gerente de uma unidade vê os blocos de outras unidades apenas como "ocupado"; deslocamento entre unidades fica com quem monta a escala (fora do MVP).

## ADR-022 — Aprovação, pagamento e ocupação como dimensões separadas
**Status:** aceita (27/11/2026); prazos padrão e ordem "aprovação antes da cobrança" **aprovados pelo usuário** como padrões configuráveis
**Decisão:** `status`, `approval_status`, `payment_status` e `occupancy_state` independentes, com prazos explícitos (`approval_expires_at`, `payment_expires_at`, `occupancy_expires_at`). Confirmação exige aprovação e pagamento satisfeitos. Ordem: aprovação antes da cobrança. Prazos padrão: aprovação 24 h (1–72 h), pagamento 15 min (10–60 min), limitados pela antecedência mínima. Expiração aplicada na leitura e na gravação, sem depender do cron.
**Rejeitada:** status único (`pending/confirmed/…`) misturando as três dimensões.
**Consequências:** tabela de transições em [SCHEDULING.md §4](SCHEDULING.md#4-ciclo-de-vida-adr-022); índice parcial para holds.

## ADR-023 — Pagamento após expiração: recuperar ou reembolsar
**Status:** aceita na revisão 1; **ajuste F0.2 (reembolso via ADR-031): proposta — aguardando aprovação**
**Decisão:** webhook idempotente; se o slot original ainda estiver livre e no futuro, reocupa e confirma (`appointment.recovered`); senão, **solicitação de reembolso integral automática** com chave determinística (ADR-031) e notificação; `payment_status = refund_pending` até o gateway confirmar. Retenção opcional de até 24 h para a equipe oferecer outro horário (padrão desligado). Pagamento de agendamento cancelado → solicitação de reembolso integral. Ciclo e falhas do reembolso: ADR-031. Cobrança criada com vencimento igual ao prazo do hold, quando o gateway suportar (hipótese a validar na F6).

## ADR-024 — Regras de recorrência
**Status:** aceita (27/11/2026)
**Contexto:** a versão anterior tratava "a cada 15 dias" como semanal com intervalo 2 (14 dias). São regras diferentes.
**Decisão:** três tipos — `weekly` (`interval_weeks`, `weekdays[]`), `daily_interval` (`interval_days`) e `monthly` (`interval_months`, `day_of_month`, com dia inexistente → último dia do mês). Ocorrências materializadas; edição/cancelamento por "somente esta" (exceção), "esta e as futuras" (divisão da série) e "toda a série" (a partir da próxima não concluída); passado imutável; exceções preservadas por padrão; operações em massa retomáveis.
**Fora do escopo:** "n-ésimo dia da semana do mês".

## ADR-025 — Provisionamento idempotente entre DB_CONTROL e DB_TENANT
**Status:** aceita (27/11/2026)
**Decisão:** sem transação distribuída. Control guarda `desired_state`, `state` (`disabled`, `enabling`, `enabled`, `enable_failed`, `disabling`), `operation_id` e retries; tenant guarda o marcador `module_provisioning(module_id, version)` gravado no mesmo batch do provisionamento idempotente. Um reconciliador em lotes converge os estados; reprocessamento manual após tentativas esgotadas. O mesmo padrão vale para o provisionamento de tenant.
**Rejeitadas:** two-phase commit (inexistente no D1); escrever nas duas bases sem estado (falha parcial invisível).

## ADR-026 — Precedência de módulos
**Status:** aceita (27/11/2026)
**Decisão:** ordem: tenant suspenso → core → kill switch global → `force_off` → `force_on` → addon → plano → desligado; em seguida dependências (desliga, nunca liga) e provisionamento (indisponível até concluir). Kill switch e `force_off` são recusados em módulos core. Overrides com motivo, validade e auditoria. Função pura `resolveEffectiveModules`. Toda mudança de plano/addon/override recalcula o efetivo e grava `desired_state` no mesmo batch; um job em lotes trata expirações (`expires_at`).

## ADR-027 — Agendador de jobs limitado por execução
**Status:** aceita (27/11/2026) — tamanhos de lote pelo spike 11
**Contexto:** cron no Free tem 10 ms de CPU por execução; `performance.now()` não mede CPU dentro do Worker.
**Decisão:** um cron por ambiente, a cada minuto. Cada execução roda o dispatcher da outbox (lote fixo pequeno) e um job de manutenção em rodízio. Lotes limitados por contagem; claim com lease; idempotência por estado ou chave única; progresso em `control.job_state`; distribuição justa por tenant com `ROW_NUMBER() OVER (PARTITION BY tenant_id)`. Nenhum job assume concluir numa execução.
**Consequências:** jobs: outbox, expiração de holds/aprovações, extensão de séries, operações de série retomáveis, reconciliador de módulos/tenants, polling de domínios, limpeza de retenção, reembolsos pendentes.

## ADR-028 — Chave primária com `tenant_id` como prefixo nas tabelas tenant
**Status:** **proposta F0.2 — aguardando aprovação** (`tenant_id` como prefixo); `WITHOUT ROWID`: provisório (spikes 8 e 9)
**Decisão:** `PRIMARY KEY (tenant_id, id)` como alvo das FKs compostas, eliminando o `UNIQUE(tenant_id, id)` adicional. Tabelas de chave natural também levam `tenant_id` como primeira coluna da PK ou do UNIQUE (`resource_occupancy`, `resource_schedule_revisions`, `auth_rate_limits`, `refunds.idempotency_key`). Exceções globais justificadas e documentadas em MULTITENANCY §3: `tenant_domains.hostname`, `webauthn_credentials.credential_id`, `sessions.token_hash`. Avaliar `WITHOUT ROWID` em `resource_occupancy` e `outbox` se o D1 e o Drizzle suportarem e a medição confirmar a economia.

## ADR-029 — Host canônico da equipe e RP ID por superfície
**Status:** **proposta F0.2 — provisória** (spike 13 com domínio real; condição para aprovar o ADR-012)
**Contexto:** uma passkey é vinculada a um RP ID e não funciona em domínio independente. Tenants podem ter domínio próprio; *Related Origin Requests* não escala para centenas de domínios e tem suporte desigual [HIPÓTESE].
**Decisão:** a equipe só se autentica e usa `/painel/` em `<slug>.<root>`; domínio próprio serve apenas a PWA pública e redireciona `/painel/` ao host canônico. RP ID dos tenants = `<root>`; RP ID do admin = `ADMIN_HOST`; DEVELOPMENT = host do workers.dev; LOCAL = `localhost` (a confirmar). O servidor exige que a credencial pertença a usuário do tenant resolvido. Login por passkey sem `allowCredentials`. Fluxos de convite, recuperação, quarentena e anti-abuso em [AUTHENTICATION.md](AUTHENTICATION.md).
**Rejeitadas:** RP ID por domínio próprio (passkeys diferentes por domínio, cadastro duplo); Related Origin Requests como solução geral (limite de domínios); RP ID por host do tenant (troca de slug invalida passkeys — mantido como alternativa se o spike 13 falhar).
**Consequências:** o domínio próprio é camada de marca da página pública; a equipe usa sempre o endereço da plataforma.

## ADR-030 — Trava de revisão para jornadas de profissionais
**Status:** **proposta F0.2 — aguardando aprovação**
**Contexto:** a regra "profissional não trabalha simultaneamente em duas unidades" é validada na aplicação; edições concorrentes poderiam gravar jornadas sobrepostas.
**Decisão:** `resource_schedule_revisions` com PK `(tenant_id, resource_id, revision)`; toda edição de jornada ou exceção do recurso insere `R + 1` no mesmo batch das alterações, após validar contra a revisão `R`. Edição concorrente viola a PK → rollback → `409 SCHEDULE_REVISION_CONFLICT`. Reservas concorrentes com mudança de jornada não geram reserva dupla (PK da ocupação); agendamentos que ficarem fora da nova jornada são marcados `needs_review`, nunca cancelados automaticamente. Detecção em três camadas (revisão registrada em `appointment_resources.schedule_revision`, releitura pós-gravação da reserva, job de varredura idempotente), cobrindo os ordenamentos reserva→alteração, alteração→reserva e intercalado (SCHEDULING §2.1).
**Rejeitadas:** discretizar a jornada semanal em slots com PK (até 576 escritas por edição em G5); trigger de validação (lógica de intervalo em SQL, suporte a confirmar); lock em Durable Object (complexidade sem ganho).
**Consequências:** edições da jornada de um profissional são serializadas; testes concorrentes em SCHEDULING §2.1.

## ADR-031 — Reembolso como entidade com ciclo e idempotência próprios
**Status:** **proposta F0.2 — aguardando aprovação**
**Decisão:** tabela `refunds` com estados `requested → processing → succeeded | failed` (+ `cancelled`), `idempotency_key` UNIQUE por tenant (determinística para automáticos, UUID por intenção para manuais), reenviada ao gateway em todas as tentativas. Reserva de valor em `payments.refund_reserved_cents` com `CHECK (refund_reserved_cents <= paid_cents)` no mesmo batch, impedindo reembolso acima do pago. Resposta incerta permanece `processing` até reconciliar. `succeeded` só com confirmação do gateway. `payment_status` do agendamento é derivado (`refund_pending`, `partially_refunded`, `refunded`).
**Rejeitada:** reembolso como simples transação/status no pagamento (sem rastreio, sem idempotência, mistura "pago" com "estornado").
**Pendência:** confirmar suporte a header de idempotência e consulta por referência em Asaas/Mercado Pago (F6).

## ADR-032 — Portabilidade Free → Paid sem reescrita
**Status:** **proposta F0.2 — aguardando aprovação** (orientação do usuário: migração ao Paid sem reescrita)
**Decisão:** nenhum limite numérico do Free fixo no código; tamanhos de lote, janela do dispatcher, uso de Queue e login por senha controlados por configuração ou `plan_limits`; algoritmos corretos independentemente do lote (testes com lotes de 1–2 itens). A migração ao Paid é ajuste de configuração e deploy. Tabela de pontos de ajuste em [CLOUDFLARE_LIMITS.md §9](CLOUDFLARE_LIMITS.md#9-portabilidade-free--paid-adr-032).

## Decisões de produto registradas (usuário, 27/11/2026)

| Decisão | Situação |
|---|---|
| Cloudflare Free | Usado no MVP; não é restrição definitiva (ADR-001, ADR-032) |
| Autenticação | Pendente de validação técnica (ADR-012, ADR-029) |
| Mailpit | Aprovado para desenvolvimento |
| Provedor de e-mail de produção | Pendente de escolha |
| Aprovação em 24 h | Aprovado como padrão configurável (ADR-022) |
| Pagamento em 15 min | Aprovado como padrão configurável (ADR-022) |
| Aprovação antes da cobrança | Aprovado (ADR-022) |
| Página pública `/agendar/` | Aprovado (ADR-010; validação técnica pendente) |
| Conta Cloudflare separada para produção | Aprovado (ADR-020) |
| Domínio separado para staging | Aprovado para a etapa de implantação (ADR-017) |

---

## Resultado dos spikes (preencher na F1)

| # | Spike | Resultado | Decisão afetada |
|---|---|---|---|
| 1 | Autenticação: CPU no Worker Free de PBKDF2 (100k/210k/310k/600k; teto do workerd), Argon2id WASM (19 MiB t=2), verificação WebAuthn, código por e-mail | Local: PBKDF2 600k = 147,5 ms (CLOUDFLARE_LIMITS §6); Worker: — | ADR-012 |
| 2 | Rate limiting binding no Free | — | Segurança da página pública |
| 3 | Cache API em rotas de zona/custom hostnames | — | ADR-008 |
| 4 | Triggers SQLite no D1 (só se plano B) | — | ADR-003 |
| 5 | Mailpit via HTTP API a partir do workerd | **Aprovado [LOCAL]** (09/12/2026): envio e recebimento conferidos no Windows nativo, no build (preview) e no container; falha tipada com Mailpit parado. SMTP via sockets não testado. Ver `spikes/05-mailpit/RESULTS.md` | Dev de e-mail |
| 6 | Lib de Web Push compatível com Workers | — | F5 |
| 7 | Vite Plugin + entradas `/agendar/`, `/painel/`, `/admin/` + `*.localhost` + cookies | **Aprovado [LOCAL] no Chrome/Windows; parcial** (09/12/2026): matriz 49/49 em dev, preview e container; deep links via `run_worker_first` + `not_found_handling: "none"`; Chrome aceita `Secure`/`__Host-` em `http://*.localhost` gravados por JS e `Secure` enviado pelo servidor em `http://localhost` (`__Host-` do servidor em `*.localhost` não testado); Firefox/Safari/Edge não testados; HMR no container exige polling. Ver `spikes/07-vite-routing/RESULTS.md` | ENVIRONMENTS |
| 8 | `WITHOUT ROWID` + FK composta no D1 e no Drizzle | — | ADR-028 |
| 9 | `rows_written` real por índice/UPDATE/índice parcial | — | CLOUDFLARE_LIMITS §2 |
| 10 | Duas PWAs instaladas no mesmo hostname (dispositivos reais) | — | ADR-010 |
| 11 | CPU do dispatcher e dos jobs por tamanho de lote no cron Free | — | ADR-027 |
| 12 | CPU do consumidor de Queue no Free | — | ADR-009 |
| 13 | WebAuthn: RP ID de domínio-pai em subdomínios, `localhost`/`*.localhost`, redirecionamento do domínio próprio, navegadores (Chrome, Safari macOS/iOS, Firefox, Edge) | — | ADR-029, ADR-012 |

Protocolo e evidências de cada spike: [F1_PLAN.md](F1_PLAN.md).
