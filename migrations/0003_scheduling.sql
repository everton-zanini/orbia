-- Profissionais e serviços não são excluídos (histórico da agenda); usar active = 0.
CREATE TABLE professionals (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE services (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  duration_min INTEGER NOT NULL CHECK (duration_min BETWEEN 5 AND 600),
  price_cents INTEGER CHECK (price_cents IS NULL OR price_cents >= 0),
  active INTEGER NOT NULL DEFAULT 1
);

-- Horário local da empresa, em minutos desde 00:00. Vários intervalos por dia permitidos (ex.: pausa de almoço).
CREATE TABLE working_hours (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  professional_id TEXT NOT NULL REFERENCES professionals(id) ON DELETE CASCADE,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  start_min INTEGER NOT NULL CHECK (start_min BETWEEN 0 AND 1440),
  end_min INTEGER NOT NULL CHECK (end_min BETWEEN 0 AND 1440 AND end_min > start_min)
);
CREATE INDEX working_hours_lookup ON working_hours (tenant_id, weekday);

-- start_at/end_at em UTC, ISO 8601 de formato fixo (toISOString), comparável como texto.
-- FKs sem ON DELETE (NO ACTION): bloqueiam excluir cliente com agendamento, mas deixam a cascata do tenant passar.
CREATE TABLE appointments (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  professional_id TEXT NOT NULL REFERENCES professionals(id),
  service_id TEXT NOT NULL REFERENCES services(id),
  customer_id TEXT NOT NULL REFERENCES customers(id),
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL CHECK (end_at > start_at),
  status TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'cancelled')),
  source TEXT NOT NULL CHECK (source IN ('panel', 'online')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX appointments_prof_time ON appointments (tenant_id, professional_id, start_at);
CREATE INDEX appointments_customer ON appointments (customer_id);
