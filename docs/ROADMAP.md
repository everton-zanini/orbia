# Roadmap

```
F0 Docs ─► F0.1 Revisão ─► F0.2 Revisão complementar ─► F1 Fundação ─► F2 Auth + Painel central ─► F3 Tenant ─► F4 Agenda ─► F5 PWA/Notificações ─► F6 Comercialização ─► F7 Módulos extras
                                                             └── spikes da F1 decidem autenticação, PWAs, custo D1, lotes do cron ──┘
```

| Fase | Entregas | Depende de | Critério de pronto | Status |
|---|---|---|---|---|
| **F0** Descoberta | README e docs de arquitetura, banco, multi-tenancy, módulos, agenda, limites, ambientes, DNS, decisões e roadmap | — | Docs revisados | concluída (commit `d732cc2`) |
| **F0.1** Revisão documental 1 | Profissional multiunidade, ciclo de vida, recorrência, PWAs disjuntas, cron limitado, autenticação, provisionamento idempotente, precedência de módulos, custo D1 | F0 | Revisão independente | concluída (revisada pelo usuário; não commitada) |
| **F0.2** Revisão complementar | WebAuthn e múltiplos domínios (AUTHENTICATION.md, ADR-029), PK da ocupação com `tenant_id`, trava de revisão de jornadas (ADR-030), reembolsos (ADR-031), memória de cálculo do D1, portabilidade Free → Paid (ADR-032), plano da F1 (F1_PLAN.md), SESSION_LOG | F0.1 | Aprovação explícita do usuário | **aprovada** (planejamento aprovado em 27/11/2026; esclarecimentos de A11, isolamento de `resource_schedules` e A14 registrados) |
| **F1** Fundação técnica | Estrutura do repositório e módulos; Docker (Mailpit); React + TS + Vite + Workers; D1 + Drizzle; primeiras migrations multi-tenant; testes automatizados e CI; **spikes 1, 7, 8, 9, 10, 11, 13** (+ 2, 5, 12). Sem módulos funcionais. Detalhes: [F1_PLAN.md](F1_PLAN.md) | F0.2 | Critérios A1–A16 do F1_PLAN §5 | **em andamento** — etapas 1 e 2 concluídas e commitadas (09/12/2026); etapa 3 implementada (09/12/2026, não commitada, aguarda revisão) |
| **F2** Autenticação + Painel central | Login da equipe e do admin conforme ADR-012/029 aprovados (passkeys, código por e-mail, convites, recuperação, anti-abuso); sessões; RBAC base; registry com precedência (ADR-026) e provisionamento idempotente + reconciliador (ADR-025); agendador de jobs com dispatcher da outbox (ADR-027); dashboard central, CRUD de tenant, branding (R2), subdomínio, catálogo de módulos, overrides, associação de plano | F1 + decisões de autenticação (exigem spike 13 com domínio real; F1 encerrada com spike 13 parcial **não** libera a autenticação) + provedor de e-mail | Tenant criado no admin abre em `slug.localhost` com módulos corretos; login e recuperação testados; falha de provisionamento converge | pendente |
| **F3** Tenant | Unidades, usuários, perfis custom, permissões por unidade, serviços por unidade, profissionais multiunidade com jornada por unidade e **trava de revisão (ADR-030)**, recursos físicos, clientes, configurações (prazos), bootstrap/menu dinâmico | F2 | Testes de permissão por unidade, isolamento e **concorrência de jornadas** (SCHEDULING §2.1) | pendente |
| **F4** Agenda | Disponibilidade, ocupação por slots, calendário, página pública, ciclo de vida com dimensões separadas e prazos, expiração sem cron, cancelar/reagendar, recursos avançados, recorrência, cache de disponibilidade pública | F3 | Testes de SCHEDULING §10; **medição real de escritas e leituras por operação** substituindo as hipóteses do CLOUDFLARE_LIMITS §2 | pendente |
| **F5** PWA e notificações | Manifests e SWs independentes completos, e-mail de produção, push, adapter WhatsApp, reenvio, Queue opcional; matriz de testes reais de PWA repetida | F4 | Outbox sem perda e sem monopólio de tenant; duas PWAs validadas nos dispositivos da matriz | pendente |
| **F6** Comercialização | Planos, assinaturas, limites, cobrança SaaS, financeiro, pagamentos online, webhooks, pagamento tardio, **reembolsos com ciclo próprio (ADR-031)**, suspensão, inadimplência, domínios próprios, relatórios | F4, F5, domínio real | Webhook e reembolso idempotentes; pagamento tardio testado nos dois ramos; domínio próprio ativado de verdade | pendente |
| **F7** Módulos extras | Estoque, fidelidade, marketing, avaliações | F6 | Por módulo | pendente |

## Plano da F1

Etapas, protocolos dos spikes, critérios de aceite e evidências: **[F1_PLAN.md](F1_PLAN.md)**.

## Spikes (pass/fail)

| # | Pergunta | Fase | Bloqueia |
|---|---|---|---|
| 1 | Autenticação: CPU de WebAuthn/HMAC/PBKDF2/Argon2id no Worker Free; compatibilidade da biblioteca WebAuthn | F1 | ADR-012 |
| 2 | Rate limiting binding no Free | F1 (média) | Camada extra de anti-abuso |
| 3 | Cache API em rotas de zona/custom hostnames | Quando houver domínio | ADR-008 |
| 4 | Triggers SQLite no D1 | Só se plano B | — |
| 5 | Mailpit via HTTP/SMTP a partir do workerd (HTTP aprovado [LOCAL] em 09/12/2026; SMTP não testado) | F1 | Dev de e-mail |
| 6 | Web Push em Workers | F5 | Push |
| 7 | Vite Plugin + 3 entradas + `*.localhost` + cookies + deep links (aprovado [LOCAL] no Chrome em 09/12/2026; outros navegadores pendentes) | F1 | Estrutura do frontend |
| 8 | `WITHOUT ROWID` + FKs compostas no D1 e no Drizzle | F1 | ADR-028 |
| 9 | `rows_written`/`rows_read` reais (H1–H4) | F1 | CLOUDFLARE_LIMITS §2 |
| 10 | Duas PWAs: manifests, dois SWs, escopos, instalação, atualização/cache, Android/iOS/desktop | F1 (repetido na F5) | ADR-010 |
| 11 | CPU do cron por tamanho de lote | F1 | ADR-027 |
| 12 | CPU do consumidor de Queue no Free | F1 (baixa) | ADR-009 |
| 13 | WebAuthn com múltiplos hosts e RP ID | F1 | ADR-029, ADR-012 |

## Pendências do usuário

| Pendência | Necessária em |
|---|---|
| **Autorizar cada etapa da F1** (etapas 1–3 autorizadas em 09/12/2026; etapa 4 aguarda aprovação) | Antes de cada etapa |
| Aprovação formal dos ADRs propostos na F0.2 (003 rev. 2, 023 ajuste, 028, 030, 031, 032) | Ver DECISIONS |
| Conta Cloudflare Free de dev/staging + `wrangler login` | Spikes remotos da F1 |
| Repositório remoto no GitHub | CI da F1 |
| Dispositivos para as matrizes (Android, iPhone iOS 16.4+, desktop) | Spikes 10 e 13 |
| **Domínio de teste na conta dev** (obrigatório para concluir o spike 13; sem ele a autenticação da F2 não começa) | Spike 13 e spike 3 |
| **Decidir a autenticação (ADR-012 + ADR-029)** com base nos spikes 1 e 13 | Antes da F2 |
| **Escolher o provedor de e-mail de produção** | Antes da F2 (login por código) |
| Domínio de staging separado (ADR-017, aprovado) | Montagem do staging |
| Domínio de produção na Cloudflare | F6 (Cloudflare for SaaS) |
| Provedor de WhatsApp | F5 |
| Gateway de pagamento (Asaas ou Mercado Pago) — confirmar idempotência de estorno e expiração de Pix | F6 |
| Termos de uso, política de privacidade, DPA | Antes do primeiro cliente real |
