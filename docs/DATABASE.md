# Banco de dados

Modelo inicial. Será refinado na Fase 1 ao escrever o schema Drizzle; mudanças são registradas aqui e em migrations.

## 1. Bases

| Base | Binding | Conteúdo |
|---|---|---|
| `control` | `DB_CONTROL` | Tenants, domínios, catálogo de módulos, planos, assinaturas, usuários da plataforma |
| `tenant` | `DB_TENANT` | Todos os dados dos estabelecimentos (com `tenant_id`) |

Não há join nem transação entre bases. Operações que tocam as duas (ex.: provisionar tenant) são **idempotentes** e guiadas por status (`provisioning → active`). Ver ADR-002.

## 2. Convenções

- **IDs:** `text`, UUIDv7 (ordenável por tempo).
- **Instantes:** `integer` epoch ms UTC (`*_at`).
- **Hora local:** `text` `HH:mm` + timezone IANA do tenant/unidade.
- **Datas civis:** `text` `YYYY-MM-DD` (ex.: `occurrence_date`).
- **Dinheiro:** `integer` em centavos + moeda do tenant.
- **JSON:** `text` validado por Zod na aplicação.
- **Exclusão:** soft delete (`deleted_at`) em cadastros; hard delete em `resource_occupancy`, `sessions`, outbox processado e logs vencidos.
- **Auditoria temporal:** `created_at`, `updated_at` em toda tabela mutável.
- **Isolamento:** toda tabela da base `tenant` possui `tenant_id NOT NULL`, `UNIQUE(tenant_id, id)` e **FKs compostas** `(tenant_id, x_id) REFERENCES x(tenant_id, id)`. O D1 aplica FKs por padrão, então o banco recusa referência entre tenants diferentes.
- **Migrations com FK:** quando necessário, `PRAGMA defer_foreign_keys = on` no início da migration (doc D1). Nunca desligar FKs.

## 3. Base `control`

| Tabela | Campos principais | Observações |
|---|---|---|
| `tenants` | id, slug (UNIQUE), trade_name, legal_name, status, timezone, locale, currency, branding_json, slot_granularity_min, booking_mode, db_shard, created_at | status: `provisioning`, `trial`, `active`, `past_due`, `suspended`, `cancelled` |
| `tenant_domains` | id, tenant_id, hostname (UNIQUE), kind, cf_hostname_id, verification_status, ssl_status, is_primary | kind: `subdomain`, `custom` |
| `modules` | id, name, description, version, depends_on_json, is_core, status | Sincronizada a partir do registry no código |
| `plans` | id, name, price_cents, interval, trial_days, active | |
| `plan_modules` | plan_id, module_id | |
| `plan_limits` | plan_id, key, value | ex.: `units`, `professionals`, `appointments_month`, `notifications_day` |
| `tenant_modules` | tenant_id, module_id, enabled, source, config_json | source: `plan`, `addon`, `override` |
| `addons`, `tenant_addons` | | Recursos premium avulsos |
| `subscriptions` | id, tenant_id, plan_id, status, current_period_start/end, trial_ends_at, provider, provider_ref | |
| `subscription_invoices` | id, subscription_id, amount_cents, due_at, paid_at, status, provider_ref | |
| `platform_users`, `platform_sessions` | | Login do control plane |
| `platform_audit_logs` | actor, action, target, payload_json, at | |

## 4. Base `tenant`

### Organização e acesso

| Tabela | Campos principais |
|---|---|
| `units` | name, address_json, phone, timezone (override), settings_json |
| `users` | email (UNIQUE por tenant), name, password_hash, status |
| `sessions` | token_hash (PK), user_id, expires_at, created_at, ip_hash, user_agent |
| `roles` | name, is_system |
| `role_permissions` | role_id, permission (`modulo.recurso.acao`) |
| `user_roles` | user_id, role_id, unit_id (NULL = todas as unidades) |

### Catálogo

| Tabela | Campos principais |
|---|---|
| `services` | unit scope, name, duration_min, buffer_before_min, buffer_after_min, price_cents, booking_policy_json, active |
| `resources` | type (`professional`, `room`, `chair`, `equipment`, `custom`), unit_id, user_id (opcional, p/ profissional), name, active |
| `service_requirements` | service_id, resource_type, quantity, selection (`specific`, `any`) |
| `service_resources` | service_id, resource_id (quais recursos podem executar o serviço) |

### Disponibilidade

| Tabela | Campos principais |
|---|---|
| `business_hours` | scope (`unit`, `resource`), scope_id, weekday, start_local, end_local |
| `availability_exceptions` | scope, scope_id, starts_at, ends_at, kind (`block`, `extra`, `holiday`), reason |

### Agenda

| Tabela | Campos principais |
|---|---|
| `customers` | name, phone, email, notes, consent flags, deleted_at |
| `appointment_series` | rule_json, starts_on, until, status, created_by |
| `appointments` | unit_id, service_id, customer_id, status, starts_at, ends_at, series_id, occurrence_date, hold_expires_at, public_token_hash, version, source |
| `appointment_resources` | appointment_id, resource_id |
| `resource_occupancy` | tenant_id, resource_id, slot_start, appointment_id — **PK (resource_id, slot_start)** |

Status de `appointments`: `pending`, `confirmed`, `cancelled`, `completed`, `no_show`.
`UNIQUE(series_id, occurrence_date)` impede ocorrência duplicada.

### Financeiro (módulos `finance`, `payments`)

| Tabela | Campos principais |
|---|---|
| `payments` | appointment_id, kind (`deposit`, `full`, `onsite`), amount_cents, status, method, due_at |
| `payment_transactions` | payment_id, provider, provider_ref, type (`charge`, `refund`, `chargeback`), amount_cents, status, raw_json |
| `webhook_events` | provider, event_id (UNIQUE com provider), received_at, processed_at |

### Notificações

| Tabela | Campos principais |
|---|---|
| `notification_templates` | event, channel, subject, body, active |
| `notification_settings` | channel, enabled, reminder_offsets_json, max_attempts |
| `push_subscriptions` | subscriber (user/customer), endpoint, keys_json |
| `outbox` | type, payload_json, status, attempts, next_attempt_at, last_error |
| `notification_logs` | outbox_id, channel, recipient_hash, status, provider_ref, at |

### Conformidade

| Tabela | Campos principais |
|---|---|
| `audit_logs` | actor_user_id, action, entity, entity_id, payload_json, at — só ações sensíveis |
| `consents` | customer_id, purpose, granted, at, source |

## 5. Índices principais

- `appointments(tenant_id, unit_id, starts_at)`
- `appointments(tenant_id, customer_id, starts_at)`
- `appointments(tenant_id, status, hold_expires_at)` (expiração de holds)
- `resource_occupancy(appointment_id)` (liberação)
- `customers(tenant_id, phone)`
- `outbox(status, next_attempt_at)`
- `sessions(user_id)`

Cada índice adiciona escrita por linha (cobrada no D1). Criar só índice com consulta que o justifique.

## 6. Retenção

| Dado | Retenção |
|---|---|
| `notification_logs` | 30 dias |
| `outbox` processado | 7 dias |
| `sessions` expiradas | removidas pelo cron |
| `audit_logs` | 12 meses (revisar com jurídico) |
| `customers` excluídos | anonimizados (LGPD), agendamentos mantidos sem dados pessoais |

## 7. Migrations

- Fonte da verdade: schema Drizzle em `packages/db/schema/{control,tenant}.ts`.
- `drizzle-kit generate` produz SQL versionado em `packages/db/migrations/{control,tenant}/`.
- Aplicação via `wrangler d1 migrations apply` (local e remoto).
- Proibido alterar banco manualmente fora de migration.
- Seed idempotente em `packages/db/seed/` (admin + 2 tenants demo).
