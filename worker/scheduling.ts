import type { Context } from "hono";
import { Hono } from "hono";
import { overLimit, requireAuth } from "./auth";
import { normalizePhone } from "./customers";
import { type Tenant, type TenantEnv, readJson, requireModule } from "./tenancy";
import { isDate, localToUtc, utcToLocal, weekdayOf } from "./time";

// shortcut: grade fixa de 15 min para oferecer horários; tornar configurável por empresa se pedirem.
const STEP_MIN = 15;
const MIN = 60_000;

type C = Context<TenantEnv>;
type Hours = { professional_id: string; weekday: number; start_min: number; end_min: number };
type Service = { id: string; name: string; duration_min: number; price_cents: number | null; active: number };
type Professional = { id: string; name: string; active: number };

const tid = (c: C) => c.get("tenant").id;
const str = (v: unknown, max = 120) => (typeof v === "string" && v.trim() && v.length <= max ? v.trim() : null);

const getService = (c: C, id: unknown) =>
  c.env.DB.prepare("SELECT * FROM services WHERE id = ? AND tenant_id = ?").bind(String(id), tid(c)).first<Service>();
const getProfessional = (c: C, id: unknown) =>
  c.env.DB.prepare("SELECT * FROM professionals WHERE id = ? AND tenant_id = ?").bind(String(id), tid(c)).first<Professional>();

/** Horários livres do dia `date` (local) para o serviço; opcionalmente só um profissional. */
async function availability(c: C, date: string, service: Service, professionalId?: string) {
  const t = c.get("tenant");
  const dayStart = new Date(localToUtc(date, 0, t.timezone)).toISOString();
  const dayEnd = new Date(localToUtc(date, 1440, t.timezone)).toISOString();
  const [profs, hours, booked] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT id, name FROM professionals WHERE tenant_id = ?1 AND active = 1 AND (?2 IS NULL OR id = ?2) ORDER BY name")
      .bind(t.id, professionalId ?? null),
    c.env.DB.prepare("SELECT professional_id, start_min, end_min FROM working_hours WHERE tenant_id = ? AND weekday = ? ORDER BY start_min")
      .bind(t.id, weekdayOf(date)),
    c.env.DB.prepare("SELECT professional_id, start_at, end_at FROM appointments WHERE tenant_id = ? AND status = 'booked' AND start_at < ? AND end_at > ?")
      .bind(t.id, dayEnd, dayStart),
  ]);
  const now = Date.now();
  const busy = booked.results as { professional_id: string; start_at: string; end_at: string }[];
  const slots: { professional_id: string; professional_name: string; start: string; time: string }[] = [];
  for (const p of profs.results as { id: string; name: string }[]) {
    for (const h of (hours.results as Hours[]).filter((h) => h.professional_id === p.id)) {
      for (let m = h.start_min; m + service.duration_min <= h.end_min; m += STEP_MIN) {
        const s = localToUtc(date, m, t.timezone);
        const startIso = new Date(s).toISOString();
        const endIso = new Date(s + service.duration_min * MIN).toISOString();
        if (s <= now) continue;
        if (busy.some((b) => b.professional_id === p.id && b.start_at < endIso && b.end_at > startIso)) continue;
        const time = `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
        slots.push({ professional_id: p.id, professional_name: p.name, start: startIso, time });
      }
    }
  }
  return slots.sort((a, b) => a.start.localeCompare(b.start) || a.professional_name.localeCompare(b.professional_name));
}

/** O intervalo cabe no expediente do profissional (hora local)? */
async function withinHours(c: C, t: Tenant, professionalId: string, start: number, durationMin: number) {
  const local = utcToLocal(start, t.timezone);
  const row = await c.env.DB.prepare(
    "SELECT 1 FROM working_hours WHERE tenant_id = ? AND professional_id = ? AND weekday = ? AND start_min <= ? AND end_min >= ?",
  )
    .bind(t.id, professionalId, local.weekday, local.minutes, local.minutes + durationMin)
    .first();
  return !!row;
}

/**
 * Valida e grava a reserva. A checagem de sobreposição e o INSERT são um único statement
 * (D1 executa cada statement de forma atômica), então duas reservas simultâneas não passam juntas.
 */
async function book(c: C, b: Record<string, unknown>, customerId: string, source: "panel" | "online") {
  const t = c.get("tenant");
  const [service, prof] = await Promise.all([getService(c, b.service_id), getProfessional(c, b.professional_id)]);
  if (!service?.active) return c.json({ error: "serviço inválido" }, 400);
  if (!prof?.active) return c.json({ error: "profissional inválido" }, 400);
  const start = typeof b.start === "string" ? Date.parse(b.start) : NaN;
  if (Number.isNaN(start)) return c.json({ error: "início inválido" }, 400);
  if (source === "online") {
    // Painel pode encaixar fora do expediente/retroativo; cliente final não.
    if (start <= Date.now()) return c.json({ error: "horário já passou" }, 400);
    if (!(await withinHours(c, t, prof.id, start, service.duration_min))) return c.json({ error: "fora do horário de atendimento" }, 400);
  }
  const id = crypto.randomUUID();
  const startIso = new Date(start).toISOString();
  const endIso = new Date(start + service.duration_min * MIN).toISOString();
  const res = await c.env.DB.prepare(
    `INSERT INTO appointments (id, tenant_id, professional_id, service_id, customer_id, start_at, end_at, source)
     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8
      WHERE NOT EXISTS (SELECT 1 FROM appointments
                         WHERE tenant_id = ?2 AND professional_id = ?3 AND status = 'booked'
                           AND start_at < ?7 AND end_at > ?6)`,
  )
    .bind(id, t.id, prof.id, service.id, customerId, startIso, endIso, source)
    .run();
  if (!res.meta.changes) return c.json({ error: "horário indisponível" }, 409);
  return c.json({ id, professional: prof.name, service: service.name, start: startIso, end: endIso }, 201);
}

const availabilityHandler = async (c: C) => {
  const { date, service_id, professional_id } = c.req.query();
  if (!isDate(date)) return c.json({ error: "data inválida" }, 400);
  const service = await getService(c, service_id);
  if (!service?.active) return c.json({ error: "serviço inválido" }, 400);
  return c.json(await availability(c, date, service, professional_id || undefined));
};

// ---------- Painel da empresa ----------
export const agenda = new Hono<TenantEnv>();
agenda.use(requireAuth("tenant"), requireModule("agendamento"));

agenda.get("/profissionais", async (c) => {
  const [profs, hours] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT id, name, active FROM professionals WHERE tenant_id = ? ORDER BY active DESC, name").bind(tid(c)),
    c.env.DB.prepare("SELECT professional_id, weekday, start_min, end_min FROM working_hours WHERE tenant_id = ? ORDER BY weekday, start_min").bind(tid(c)),
  ]);
  const h = hours.results as Hours[];
  return c.json(
    (profs.results as Professional[]).map((p) => ({
      ...p,
      active: !!p.active,
      hours: h.filter((x) => x.professional_id === p.id).map(({ professional_id: _, ...rest }) => rest),
    })),
  );
});

agenda.post("/profissionais", async (c) => {
  const name = str((await readJson(c)).name);
  if (!name) return c.json({ error: "nome obrigatório" }, 400);
  const id = crypto.randomUUID();
  await c.env.DB.prepare("INSERT INTO professionals (id, tenant_id, name) VALUES (?, ?, ?)").bind(id, tid(c), name).run();
  return c.json({ id, name, active: true, hours: [] }, 201);
});

agenda.patch("/profissionais/:id", async (c) => {
  const b = await readJson(c);
  const name = b.name === undefined ? null : str(b.name);
  if (b.name !== undefined && !name) return c.json({ error: "nome inválido" }, 400);
  if (b.active !== undefined && typeof b.active !== "boolean") return c.json({ error: "active deve ser boolean" }, 400);
  const res = await c.env.DB.prepare("UPDATE professionals SET name = COALESCE(?, name), active = COALESCE(?, active) WHERE id = ? AND tenant_id = ?")
    .bind(name, b.active === undefined ? null : Number(b.active), c.req.param("id"), tid(c))
    .run();
  return res.meta.changes ? c.json({ ok: true }) : c.json({ error: "profissional não encontrado" }, 404);
});

/** Substitui todo o expediente semanal do profissional. */
agenda.put("/profissionais/:id/horarios", async (c) => {
  const prof = await getProfessional(c, c.req.param("id"));
  if (!prof) return c.json({ error: "profissional não encontrado" }, 404);
  const { hours } = await readJson(c);
  if (!Array.isArray(hours) || hours.length > 50) return c.json({ error: "hours deve ser lista" }, 400);
  const int = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
  for (const h of hours) {
    if (!int(h?.weekday, 0, 6) || !int(h?.start_min, 0, 1440) || !int(h?.end_min, 0, 1440) || h.end_min <= h.start_min) {
      return c.json({ error: "horário inválido" }, 400);
    }
  }
  const db = c.env.DB;
  await db.batch([
    db.prepare("DELETE FROM working_hours WHERE professional_id = ? AND tenant_id = ?").bind(prof.id, tid(c)),
    ...hours.map((h) =>
      db.prepare("INSERT INTO working_hours (id, tenant_id, professional_id, weekday, start_min, end_min) VALUES (?, ?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), tid(c), prof.id, h.weekday, h.start_min, h.end_min),
    ),
  ]);
  return c.json({ ok: true });
});

const serviceFields = (b: Record<string, unknown>, partial: boolean) => {
  const out: { name?: string; duration_min?: number; price_cents?: number | null; active?: number } = {};
  if (!partial || b.name !== undefined) {
    const name = str(b.name);
    if (!name) return "nome obrigatório";
    out.name = name;
  }
  if (!partial || b.duration_min !== undefined) {
    if (!Number.isInteger(b.duration_min) || (b.duration_min as number) < 5 || (b.duration_min as number) > 600) return "duração entre 5 e 600 min";
    out.duration_min = b.duration_min as number;
  }
  if (b.price_cents !== undefined) {
    if (b.price_cents !== null && (!Number.isInteger(b.price_cents) || (b.price_cents as number) < 0)) return "preço inválido";
    out.price_cents = b.price_cents as number | null;
  }
  if (b.active !== undefined) {
    if (typeof b.active !== "boolean") return "active deve ser boolean";
    out.active = Number(b.active);
  }
  return out;
};

agenda.get("/servicos", async (c) => {
  const { results } = await c.env.DB.prepare(
    "SELECT id, name, duration_min, price_cents, active FROM services WHERE tenant_id = ? ORDER BY active DESC, name",
  )
    .bind(tid(c))
    .all<Service>();
  return c.json(results.map((s) => ({ ...s, active: !!s.active })));
});

agenda.post("/servicos", async (c) => {
  const f = serviceFields(await readJson(c), false);
  if (typeof f === "string") return c.json({ error: f }, 400);
  const id = crypto.randomUUID();
  await c.env.DB.prepare("INSERT INTO services (id, tenant_id, name, duration_min, price_cents) VALUES (?, ?, ?, ?, ?)")
    .bind(id, tid(c), f.name, f.duration_min, f.price_cents ?? null)
    .run();
  return c.json({ id, ...f, price_cents: f.price_cents ?? null, active: true }, 201);
});

agenda.patch("/servicos/:id", async (c) => {
  const f = serviceFields(await readJson(c), true);
  if (typeof f === "string") return c.json({ error: f }, 400);
  const keys = Object.keys(f) as (keyof typeof f)[]; // só chaves validadas: seguro interpolar
  if (!keys.length) return c.json({ error: "nada para alterar" }, 400);
  const res = await c.env.DB.prepare(`UPDATE services SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ? AND tenant_id = ?`)
    .bind(...keys.map((k) => f[k] ?? null), c.req.param("id"), tid(c))
    .run();
  return res.meta.changes ? c.json({ ok: true }) : c.json({ error: "serviço não encontrado" }, 404);
});

agenda.get("/disponibilidade", availabilityHandler);

agenda.get("/agendamentos", async (c) => {
  const date = c.req.query("date");
  if (!isDate(date)) return c.json({ error: "data inválida" }, 400);
  const tz = c.get("tenant").timezone;
  const { results } = await c.env.DB.prepare(
    `SELECT a.id, a.start_at, a.end_at, a.status, a.source,
            p.id AS professional_id, p.name AS professional, s.name AS service,
            cu.id AS customer_id, cu.name AS customer, cu.phone
       FROM appointments a
       JOIN professionals p ON p.id = a.professional_id
       JOIN services s ON s.id = a.service_id
       JOIN customers cu ON cu.id = a.customer_id
      WHERE a.tenant_id = ? AND a.start_at < ? AND a.end_at > ?
      ORDER BY a.start_at, p.name`,
  )
    .bind(tid(c), new Date(localToUtc(date, 1440, tz)).toISOString(), new Date(localToUtc(date, 0, tz)).toISOString())
    .all();
  return c.json(results);
});

agenda.post("/agendamentos", async (c) => {
  const b = await readJson(c);
  const customer = await c.env.DB.prepare("SELECT id FROM customers WHERE id = ? AND tenant_id = ?")
    .bind(String(b.customer_id), tid(c))
    .first<{ id: string }>();
  if (!customer) return c.json({ error: "cliente inválido" }, 400);
  return book(c, b, customer.id, "panel");
});

agenda.patch("/agendamentos/:id", async (c) => {
  const { status } = await readJson(c);
  if (status !== "cancelled") return c.json({ error: "só é possível cancelar" }, 400);
  const res = await c.env.DB.prepare("UPDATE appointments SET status = 'cancelled' WHERE id = ? AND tenant_id = ? AND status = 'booked'")
    .bind(c.req.param("id"), tid(c))
    .run();
  return res.meta.changes ? c.json({ ok: true }) : c.json({ error: "agendamento não encontrado ou já cancelado" }, 404);
});

// ---------- Público (cliente final) ----------
// shortcut: limite por IP, sem verificar o telefone; adicionar Turnstile/código SMS se aparecer abuso.
export const agendar = new Hono<TenantEnv>();
agendar.use(requireModule("agendamento"));

agendar.get("/catalogo", async (c) => {
  const [services, profs] = await c.env.DB.batch([
    c.env.DB.prepare("SELECT id, name, duration_min, price_cents FROM services WHERE tenant_id = ? AND active = 1 ORDER BY name").bind(tid(c)),
    c.env.DB.prepare("SELECT id, name FROM professionals WHERE tenant_id = ? AND active = 1 ORDER BY name").bind(tid(c)),
  ]);
  return c.json({ services: services.results, professionals: profs.results });
});

agendar.get("/disponibilidade", availabilityHandler);

agendar.post("/", async (c) => {
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  if (await overLimit(c.env.BOOKING_LIMIT, `${ip}:${c.get("tenant").id}`)) return c.json({ error: "muitas tentativas; aguarde 1 minuto" }, 429);
  const b = await readJson(c);
  const name = str(b.name);
  const phone = normalizePhone(b.phone);
  if (!name) return c.json({ error: "nome obrigatório" }, 400);
  if (phone.length < 10 || phone.length > 13) return c.json({ error: "telefone inválido (DDD + número)" }, 400);
  // Cliente identificado pelo telefone; não sobrescreve o nome já cadastrado pela empresa.
  await c.env.DB.prepare("INSERT INTO customers (id, tenant_id, name, phone) VALUES (?, ?, ?, ?) ON CONFLICT (tenant_id, phone) DO NOTHING")
    .bind(crypto.randomUUID(), tid(c), name, phone)
    .run();
  const customer = await c.env.DB.prepare("SELECT id FROM customers WHERE tenant_id = ? AND phone = ?").bind(tid(c), phone).first<{ id: string }>();
  return book(c, b, customer!.id, "online");
});
