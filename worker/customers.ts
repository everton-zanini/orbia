import { Hono } from "hono";
import { requireAuth } from "./auth";
import { type TenantEnv, readJson, requireModule } from "./tenancy";

export type Customer = { id: string; name: string; phone: string; email: string | null; notes: string | null; created_at: string };

const COLS = "id, name, phone, email, notes, created_at";
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Só dígitos; aceita 10–13 (DDD + número, opcional 55). */
export const normalizePhone = (v: unknown) => (typeof v === "string" ? v.replace(/\D/g, "") : "");

/** Valida campos; `partial` permite omitir (PATCH). Retorna erro ou os valores limpos. */
function validate(b: Record<string, unknown>, partial: boolean): { error: string } | { data: Record<string, string | null> } {
  const data: Record<string, string | null> = {};
  if (!partial || b.name !== undefined) {
    if (typeof b.name !== "string" || !b.name.trim() || b.name.length > 120) return { error: "nome obrigatório (até 120)" };
    data.name = b.name.trim();
  }
  if (!partial || b.phone !== undefined) {
    const phone = normalizePhone(b.phone);
    if (phone.length < 10 || phone.length > 13) return { error: "telefone inválido (DDD + número)" };
    data.phone = phone;
  }
  for (const [k, max] of [["email", 200], ["notes", 1000]] as const) {
    if (b[k] === undefined) continue;
    const v = b[k] === null ? "" : b[k];
    if (typeof v !== "string" || v.length > max) return { error: `${k} inválido` };
    if (k === "email" && v.trim() && !EMAIL_RE.test(v.trim())) return { error: "e-mail inválido" };
    data[k] = v.trim() || null;
  }
  return { data };
}

const isUnique = (e: unknown) => String(e).includes("UNIQUE");

export const customers = new Hono<TenantEnv>();
customers.use(requireAuth("tenant"), requireModule("clientes"));

customers.get("/", async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  const digits = q.replace(/\D/g, "");
  // shortcut: LIMIT 200 sem paginação; paginar quando alguma empresa passar disso.
  const { results } = await c.env.DB.prepare(
    `SELECT ${COLS} FROM customers
      WHERE tenant_id = ?1 AND (?2 = '' OR name LIKE '%' || ?2 || '%' OR (?3 <> '' AND phone LIKE '%' || ?3 || '%'))
      ORDER BY name COLLATE NOCASE LIMIT 200`,
  )
    .bind(c.get("tenant").id, q, digits)
    .all<Customer>();
  return c.json(results);
});

customers.get("/:id", async (c) => {
  const row = await c.env.DB.prepare(`SELECT ${COLS} FROM customers WHERE id = ? AND tenant_id = ?`)
    .bind(c.req.param("id"), c.get("tenant").id)
    .first<Customer>();
  return row ? c.json(row) : c.json({ error: "cliente não encontrado" }, 404);
});

customers.post("/", async (c) => {
  const v = validate(await readJson(c), false);
  if ("error" in v) return c.json(v, 400);
  const id = crypto.randomUUID();
  const { name, phone, email = null, notes = null } = v.data;
  try {
    await c.env.DB.prepare("INSERT INTO customers (id, tenant_id, name, phone, email, notes) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, c.get("tenant").id, name, phone, email, notes)
      .run();
  } catch (e) {
    if (isUnique(e)) return c.json({ error: "já existe cliente com esse telefone" }, 409);
    throw e;
  }
  const row = await c.env.DB.prepare(`SELECT ${COLS} FROM customers WHERE id = ?`).bind(id).first<Customer>();
  return c.json(row, 201);
});

customers.patch("/:id", async (c) => {
  const v = validate(await readJson(c), true);
  if ("error" in v) return c.json(v, 400);
  const keys = Object.keys(v.data); // só chaves validadas acima: seguro interpolar
  if (!keys.length) return c.json({ error: "nada para alterar" }, 400);
  try {
    const res = await c.env.DB.prepare(
      `UPDATE customers SET ${keys.map((k) => `${k} = ?`).join(", ")} WHERE id = ? AND tenant_id = ?`,
    )
      .bind(...keys.map((k) => v.data[k]), c.req.param("id"), c.get("tenant").id)
      .run();
    if (!res.meta.changes) return c.json({ error: "cliente não encontrado" }, 404);
  } catch (e) {
    if (isUnique(e)) return c.json({ error: "já existe cliente com esse telefone" }, 409);
    throw e;
  }
  const row = await c.env.DB.prepare(`SELECT ${COLS} FROM customers WHERE id = ?`).bind(c.req.param("id")).first<Customer>();
  return c.json(row);
});

customers.delete("/:id", async (c) => {
  let res;
  try {
    res = await c.env.DB.prepare("DELETE FROM customers WHERE id = ? AND tenant_id = ?")
      .bind(c.req.param("id"), c.get("tenant").id)
      .run();
  } catch (e) {
    if (String(e).includes("FOREIGN KEY")) return c.json({ error: "cliente tem agendamentos; não pode ser excluído" }, 409);
    throw e;
  }
  return res.meta.changes ? c.json({ ok: true }) : c.json({ error: "cliente não encontrado" }, 404);
});
