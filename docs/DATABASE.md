# Banco de dados

Modelo inicial. Será refinado na Fase 1 ao escrever o schema Drizzle; mudanças são registradas aqui e em migrations.

## 1. Bases

| Base | Binding | Conteúdo |
|---|---|---|
| `control` | `DB_CONTROL` | Tenants, domínios, catálogo de módulos, planos, assinaturas, usuários da plataforma, estado de provisionamento |
| `tenant` | `DB_TENANT` | Todos os dados dos estabelecimentos (com `tenant_id`) |

Não há join nem transação entre bases. Operações que tocam as duas (provisionar tenant, ativar módulo) usam **máquina de estados idempotente** (ADR-025, [MODULES.md](MODULES.md#7-ativação-idempotente-entre-bases)).

## 2. Convenções

- **IDs:** `text`, UUIDv7 (ordenável por tempo).
- **Chave primária das tabelas tenant:** `PRIMARY KEY (tenant_id, id)`. Serve também como alvo das FKs compostas, sem precisar de um `UNIQUE(tenant_id, id)` extra (cada índice custa escrita). Avaliar `WITHOUT ROWID` para eliminar o índice da PK separado do corpo da tabela: **spike 8** (suporte no D1 + geração pelo Drizzle).
- **FKs compostas:** `(tenant_id, x_id) REFERENCES x(tenant_id, id)`. O D1 aplica FKs por padrão, então o banco recusa referência entre tenants diferentes.
- **Instantes:** `integer` epoch ms UTC (`*_at`).
- **Hora local:** `text` `HH:mm` + timezone IANA da unidade.
- **Datas civis:** `text` `YYYY-MM-DD`.
- **Dinheiro:** `integer` em centavos + moeda do tenant.
- **JSON:** `text` validado por Zod na aplicação.
- **Exclusão:** soft delete (`deleted_at`) em cadastros; hard delete em ocupação, sessões, outbox processado e logs vencidos.
- **Índices:** só com consulta que os justifique; preferir **índices parciais** (`WHERE …`) quando só um subconjunto é consultado (ex.: holds ativos, outbox pendente). Cada índice afetado custa escrita (ver [CLOUDFLARE_LIMITS.md](CLOUDFLARE_LIMITS.md)).
- **Migrations com FK:** quando necessário, `PRAGMA defer_foreign_keys = on` no início da migration (doc D1). Nunca desligar FKs.

## 3. Base `control`

| Tabela | Campos principais | Observações |
|---|---|---|
| `tenants` | id, slug (UNIQUE), trade_name, legal_name, status, provisioning_state, timezone, locale, currency, branding_json, slot_granularity_min, booking_settings_json, db_shard, created_at | status: `trial`, `active`, `past_due`, `suspended`, `cancelled`; provisioning_state: `pending`, `provisioning`, `ready`, `failed` |
| `tenant_domains` | id, tenant_id, hostname (UNIQUE), kind, cf_hostname_id, verification_status, ssl_status, is_primary, last_checked_at, last_error | kind: `subdomain`, `custom` |
| `modules` | id, name, description, version, depends_on_json, is_core, platform_status | platform_status: `available`, `disabled` (kill switch global). Sincronizada do registry |
| `plans` | id, name, price_cents, interval, trial_days, active | |
| `plan_modules` | plan_id, module_id | |
| `plan_limits` | plan_id, key, value | `units`, `professionals`, `appointments_month`, `notifications_day` |
| `addons` | id, module_id (opcional), name, price_cents | |
| `tenant_addons` | tenant_id, addon_id, status, starts_at, ends_at | |
| `tenant_module_overrides` | tenant_id, module_id, mode, reason, expires_at, created_by, created_at | mode: `force_on`, `force_off` (ADR-026) |
| `tenant_modules` | tenant_id, module_id, desired_state, state, provisioned_version, operation_id, attempts, last_error, next_retry_at, updated_at, config_json | Estado de provisionamento (ADR-025) |
| `subscriptions` | id, tenant_id, plan_id, status, current_period_start/end, trial_ends_at, provider, provider_ref | |
| `subscription_invoices` | id, subscription_id, amount_cents, due_at, paid_at, status, provider_ref | |
| `platform_users`, `platform_sessions` | | Login do control plane |
| `platform_audit_logs` | actor, action, target, payload_json, at | |
| `job_state` | job_name, cursor_json, lease_until, last_run_at, last_error | Progresso dos jobs do cron (ADR-027) |

## 4. Base `tenant`

### Organização e acesso

| Tabela | Campos principais |
|---|---|
| `units` | name, address_json, phone, timezone, settings_json |
| `users` | email (UNIQUE por tenant), name, status, email_code_locked_until, recovery_quarantine_until |
| `webauthn_credentials` | credential_id (UNIQUE global), user_id, public_key (COSE), sign_count, transports, backed_up, created_at, last_used_at, created_via (`invite`, `session`, `recovery`) — **hipótese** (ADR-012/029) |
| `auth_challenges` | id, kind (`webauthn_register`, `email_code`, `webauthn_login_consumed`), user_id, challenge/code_hmac, expires_at, attempts, consumed_at — desafios de login por passkey são **sem estado** (HMAC) e só o identificador consumido é gravado, após asserção válida (AUTHENTICATION §5.1) |
| `auth_rate_limits` | key_hash, window_start, count — PK `(tenant_id, key_hash, window_start)`; chaves por e-mail, IP (hash com salt diário) e tenant |
| `invitations` | email, role_id, unit_scope_json, token_hash (UNIQUE), expires_at, consumed_at, invited_by |
| `sessions` | token_hash (PK), user_id, kind (`normal`, `recovery`), expires_at, created_at, ip_hash, user_agent |

`platform_users`, `platform_webauthn_credentials`, `platform_sessions` e `platform_auth_challenges` ficam na base control, com RP ID próprio ([AUTHENTICATION.md](AUTHENTICATION.md)). Nenhuma tabela guarda senha enquanto o ADR-012 não mudar.
| `roles` | name, is_system |
| `role_permissions` | role_id, permission (`modulo.recurso.acao`) |
| `user_roles` | user_id, role_id, unit_id (NULL = todas as unidades) |
| `module_provisioning` | module_id, version, operation_id, completed_at — marcador idempotente (ADR-025) |

### Catálogo e recursos

| Tabela | Campos principais | Observações |
|---|---|---|
| `services` | name, duration_min, buffer_before_min, buffer_after_min, price_cents, booking_policy_json, active | |
| `service_units` | service_id, unit_id, price_override_cents | Serviço disponível por unidade |
| `resources` | type, unit_id, user_id, name, active | `type = professional` ⇒ `unit_id IS NULL` (profissional é do tenant); demais tipos ⇒ `unit_id NOT NULL` (CHECK) |
| `resource_units` | resource_id, unit_id, active | Em quais unidades o profissional atende (ADR-021); PK `(tenant_id, resource_id, unit_id)`, FKs compostas para `resources` e `units` |
| `service_requirements` | service_id, resource_type, quantity, selection (`specific`, `any`) | |
| `service_resources` | service_id, resource_id | Quais recursos podem executar o serviço |

### Disponibilidade

| Tabela | Campos principais |
|---|---|
| `unit_hours` | unit_id, weekday, start_local, end_local |
| `resource_schedules` | resource_id, unit_id, weekday, start_local, end_local, revision — jornada por unidade; sem sobreposição entre unidades (validada na aplicação contra a revisão travada) |
| `resource_schedule_revisions` | tenant_id, resource_id, revision, changed_by, at — **PK `(tenant_id, resource_id, revision)`**; trava otimista que serializa edições de jornada e exceções do recurso (ADR-030); FK `(tenant_id, resource_id) → resources(tenant_id, id)` |

**`resource_schedules` — isolamento no banco:**

| Item | Definição | Efeito |
|---|---|---|
| PK | `(tenant_id, id)` | Padrão das tabelas tenant |
| FK recurso | `(tenant_id, resource_id) → resources(tenant_id, id)` | Jornada não pode apontar para profissional de outro tenant |
| FK unidade | `(tenant_id, unit_id) → units(tenant_id, id)` | Jornada não pode apontar para unidade de outro tenant |
| FK vínculo | `(tenant_id, resource_id, unit_id) → resource_units(tenant_id, resource_id, unit_id)` | Jornada só existe em unidade à qual o profissional está vinculado, no mesmo tenant |
| CHECK | `start_local < end_local`, `weekday BETWEEN 0 AND 6` | Bloco válido |

`resource_units` tem PK `(tenant_id, resource_id, unit_id)` e FKs `(tenant_id, resource_id) → resources` e `(tenant_id, unit_id) → units`. Como todas as FKs carregam o mesmo `tenant_id`, o banco recusa qualquer associação entre tenants diferentes, mesmo que a aplicação erre.
| `availability_exceptions` | scope (`unit`, `resource`), scope_id, unit_id (opcional), starts_at, ends_at, kind (`block`, `extra`, `holiday`), reason |

### Agenda

| Tabela | Campos principais |
|---|---|
| `customers` | name, phone, email, notes, deleted_at |
| `appointment_series` | rule_type (`weekly`, `daily_interval`, `monthly`), rule_json, starts_on, until, count, status, parent_series_id, pending_operation_json, created_by |
| `appointment_series_skips` | series_id, occurrence_date, reason |
| `appointments` | unit_id, service_id, customer_id, series_id, occurrence_date, is_exception, **status, approval_status, payment_status, occupancy_state**, starts_at, ends_at, approval_expires_at, payment_expires_at, occupancy_expires_at, needs_review, public_token_hash, version, source |
| `appointment_resources` | appointment_id, resource_id, schedule_revision (revisão da jornada do profissional usada na validação; nula para recursos físicos) — ADR-030 |
| `resource_occupancy` | tenant_id, resource_id, slot_start, appointment_id — **PK `(tenant_id, resource_id, slot_start)`**, sem índice secundário (ADR-003) |

**`resource_occupancy` — relacionamentos e índices (ADR-003, revisado):**

| Item | Definição | Observação |
|---|---|---|
| PK | `(tenant_id, resource_id, slot_start)` | Garante anti-conflito por recurso; `tenant_id` como prefixo reforça o isolamento e prepara o sharding |
| FK 1 | `(tenant_id, resource_id) → resources(tenant_id, id)` | Impede ocupar recurso de outro tenant |
| FK 2 | `(tenant_id, appointment_id) → appointments(tenant_id, id)` | Impede vincular ocupação a agendamento de outro tenant |
| Índice secundário | nenhum | Liberação por faixa de PK; consulta de disponibilidade por `(tenant_id, resource_id, faixa de slot_start)` usa a própria PK |
| Exclusão do pai | `appointments` e `resources` **nunca** sofrem hard delete enquanto houver ocupação; a limpeza remove a ocupação primeiro | Sem índice em `appointment_id`, um DELETE no pai varreria a ocupação para checar a FK; a regra evita isso |
| Custo | PK mais larga (~3 colunas de texto) → mais bytes por linha; mesma contagem de escritas | Storage estimado: ~120 bytes/linha [HIPÓTESE] |

Valores dos campos de estado em [SCHEDULING.md §4](SCHEDULING.md#4-ciclo-de-vida-adr-022). `UNIQUE(series_id, occurrence_date)` (parcial, `series_id IS NOT NULL`).

### Financeiro (módulos `finance`, `payments`)

| Tabela | Campos principais |
|---|---|
| `payments` | appointment_id, kind (`deposit`, `full`, `onsite`), amount_cents, **paid_cents**, **refund_reserved_cents**, **refunded_cents**, status, method, expires_at, provider_charge_ref, version — `CHECK (refund_reserved_cents <= paid_cents)`, `CHECK (refunded_cents <= refund_reserved_cents)` |
| `refunds` | payment_id, amount_cents, reason, status (`requested`, `processing`, `succeeded`, `failed`, `cancelled`), **idempotency_key** (UNIQUE por tenant), provider_refund_ref, attempts, next_attempt_at, last_error, requested_by (usuário ou `system`), requested_at, completed_at (ADR-031) |
| `payment_transactions` | payment_id, refund_id (opcional), provider, provider_ref, type (`charge`, `refund`, `chargeback`), amount_cents, status, raw_json |
| `webhook_events` | provider, event_id (UNIQUE com provider), received_at, processed_at |

`payments.status` reflete só a cobrança (`pending`, `paid`, `failed`, `expired`). O estado do reembolso vive em `refunds`; `appointments.payment_status` é o resumo derivado ([SCHEDULING.md §4.6](SCHEDULING.md#46-reembolsos-adr-031)).

### Notificações

| Tabela | Campos principais |
|---|---|
| `notification_templates` | event, channel, subject, body, active |
| `notification_settings` | channel, enabled, reminder_offsets_json, max_attempts |
| `push_subscriptions` | subscriber (user/customer), endpoint, keys_json |
| `outbox` | type, payload_json, status (`pending`, `processing`, `sent`, `failed`, `cancelled`), attempts, next_attempt_at, lease_until, provider_ref, last_error, sent_at |
| `notification_failures` | outbox_id, channel, error, at — só falhas (o sucesso fica na própria linha da outbox, para economizar escrita) |

### Conformidade

| Tabela | Campos principais |
|---|---|
| `audit_logs` | actor_user_id, action, entity, entity_id, payload_json, at — só ações sensíveis |
| `consents` | customer_id, purpose, granted, at, source |

## 5. Índices previstos (base tenant)

| Tabela | Índice | Uso |
|---|---|---|
| `appointments` | PK `(tenant_id, id)` | |
| `appointments` | `(tenant_id, unit_id, starts_at)` | Agenda da unidade |
| `appointments` | `(tenant_id, customer_id, starts_at)` | Histórico do cliente |
| `appointments` | `UNIQUE(public_token_hash)` | Link seguro do cliente |
| `appointments` | parcial `(occupancy_expires_at) WHERE occupancy_state = 'held'` | Job de expiração |
| `appointments` | parcial `UNIQUE(series_id, occurrence_date) WHERE series_id IS NOT NULL` | Recorrência |
| `appointment_resources` | PK `(tenant_id, appointment_id, resource_id)` | |
| `appointment_resources` | `(tenant_id, resource_id, appointment_id)` | Agenda do profissional |
| `resource_occupancy` | PK `(tenant_id, resource_id, slot_start)` | Invariante anti-conflito e disponibilidade |
| `resource_schedule_revisions` | PK `(tenant_id, resource_id, revision)` | Trava de edição de jornada |
| `refunds` | `UNIQUE(tenant_id, idempotency_key)` | Idempotência da solicitação |
| `refunds` | parcial `(next_attempt_at) WHERE status IN ('requested','processing')` | Job de reembolsos |
| `refunds` | `(tenant_id, payment_id)` | Reembolsos do pagamento |
| `appointments` | parcial `(tenant_id, unit_id, starts_at) WHERE needs_review = 1` | Lista de revisão após mudança de jornada |
| `auth_challenges` | PK `(tenant_id, id)`; parcial `(expires_at) WHERE consumed_at IS NULL` | Limpeza |
| `customers` | `(tenant_id, phone)` | Busca e upsert |
| `outbox` | parcial `(next_attempt_at) WHERE status = 'pending'` | Dispatcher |
| `sessions` | `(user_id)` | Logout geral |

Estimativa de escrita por operação em [CLOUDFLARE_LIMITS.md §2](CLOUDFLARE_LIMITS.md#2-orçamento-de-escrita-d1).

## 6. Retenção

| Dado | Retenção |
|---|---|
| `outbox` enviada/cancelada | 7 dias |
| `notification_failures` | 30 dias |
| `resource_occupancy` de agendamentos passados | 90 dias |
| `sessions`, `auth_challenges`, `invitations` expirados | removidos pelo job de limpeza |
| `auth_rate_limits` | janelas com mais de 48 h |
| `resource_schedule_revisions` | últimas 50 por recurso |
| `refunds`, `payments`, `payment_transactions` | retenção fiscal/contábil (definir com contador; mínimo 5 anos) — sem limpeza automática |
| `audit_logs` | 12 meses (revisar com o jurídico) |
| `customers` excluídos | anonimizados (LGPD); agendamentos mantidos sem dados pessoais |

Limpeza em lotes limitados (`DELETE … WHERE rowid/id IN (SELECT … LIMIT n)`). A exclusão também consome cota de escrita.

## 7. Migrations

- Fonte da verdade: schema Drizzle em `packages/db/schema/{control,tenant}.ts`.
- `drizzle-kit generate` produz SQL versionado em `packages/db/migrations/{control,tenant}/`.
- Recursos que o Drizzle não gera (índices parciais, CHECKs, `WITHOUT ROWID`, se adotado) entram como migration SQL explícita e revisada — nunca alteração manual no banco.
- Aplicação via `wrangler d1 migrations apply` (local e remoto).
- Seed idempotente em `packages/db/seed/` (admin + 2 tenants demo).
