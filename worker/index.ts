import { type Context, Hono } from "hono";
import { auth, emailError, hashPassword, normalizeEmail, passwordError, requireAuth } from "./auth";
import { customers } from "./customers";
import { MODULES, dependencyError, isModuleKey } from "./modules";
import { agenda, agendar } from "./scheduling";
import { type Env, type Tenant, type TenantEnv, isTimezone, loadModules, readJson, slugError, tenantMiddleware } from "./tenancy";

// Tudo em /api/admin exige login de admin da plataforma.
const admin = new Hono<{ Bindings: Env }>();
admin.use(requireAuth("platform"));

admin.get("/modules", (c) =>
  c.json(Object.entries(MODULES).map(([key, m]) => ({ key, name: m.name, requires: m.requires }))),
);

admin.get("/tenants", async (c) => {
  const { results } = await c.env.DB.prepare(
    `SELECT t.*, COALESCE(group_concat(m.module), '') AS modules
       FROM tenants t LEFT JOIN tenant_modules m ON m.tenant_id = t.id
      GROUP BY t.id ORDER BY t.name`,
  ).all<Tenant & { modules: string }>();
  return c.json(results.map((t) => ({ ...t, active: !!t.active, modules: t.modules ? t.modules.split(",") : [] })));
});

admin.post("/tenants", async (c) => {
  const { slug, name, timezone = "America/Sao_Paulo" } = await readJson(c);
  const err = slugError(slug);
  if (err) return c.json({ error: err }, 400);
  if (typeof name !== "string" || !name.trim()) return c.json({ error: "nome obrigatório" }, 400);
  if (!isTimezone(timezone)) return c.json({ error: "fuso horário inválido" }, 400);
  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare("INSERT INTO tenants (id, slug, name, timezone) VALUES (?, ?, ?, ?)")
      .bind(id, slug, name.trim(), timezone)
      .run();
  } catch (e) {
    if (String(e).includes("UNIQUE")) return c.json({ error: "slug já existe" }, 409);
    throw e;
  }
  return c.json({ id, slug, name: name.trim(), timezone, active: true, modules: [] }, 201);
});

admin.patch("/tenants/:id", async (c) => {
  const { name, active, timezone } = await readJson(c);
  if (name !== undefined && (typeof name !== "string" || !name.trim())) return c.json({ error: "nome inválido" }, 400);
  if (active !== undefined && typeof active !== "boolean") return c.json({ error: "active deve ser boolean" }, 400);
  if (timezone !== undefined && !isTimezone(timezone)) return c.json({ error: "fuso horário inválido" }, 400);
  const res = await c.env.DB.prepare(
    `UPDATE tenants SET name = COALESCE(?, name), active = COALESCE(?, active), timezone = COALESCE(?, timezone)
      WHERE id = ?`,
  )
    .bind(name === undefined ? null : name.trim(), active === undefined ? null : Number(active), timezone ?? null, c.req.param("id"))
    .run();
  return res.meta.changes ? c.json({ ok: true }) : c.json({ error: "empresa não encontrada" }, 404);
});

// Remoção definitiva (apaga dados em cascata): exige { confirm: "<slug>" }. Para reversível, usar active=false.
admin.delete("/tenants/:id", async (c) => {
  const { confirm } = await readJson(c);
  const t = await c.env.DB.prepare("SELECT slug FROM tenants WHERE id = ?").bind(c.req.param("id")).first<{ slug: string }>();
  if (!t) return c.json({ error: "empresa não encontrada" }, 404);
  if (confirm !== t.slug) return c.json({ error: "confirmação não confere com o slug" }, 400);
  await c.env.DB.prepare("DELETE FROM tenants WHERE id = ?").bind(c.req.param("id")).run();
  return c.json({ ok: true });
});

admin.put("/tenants/:id/modules/:module", async (c) => {
  const { id, module } = c.req.param();
  const { enabled } = await readJson(c);
  if (!isModuleKey(module)) return c.json({ error: "módulo desconhecido" }, 404);
  if (typeof enabled !== "boolean") return c.json({ error: "enabled deve ser boolean" }, 400);
  const exists = await c.env.DB.prepare("SELECT 1 FROM tenants WHERE id = ?").bind(id).first();
  if (!exists) return c.json({ error: "empresa não encontrada" }, 404);
  const current = await loadModules(c.env.DB, id);
  const depErr = dependencyError(module, enabled, current);
  if (depErr) return c.json({ error: depErr }, 409);
  await c.env.DB.prepare(
    enabled
      ? "INSERT OR IGNORE INTO tenant_modules (tenant_id, module) VALUES (?, ?)"
      : "DELETE FROM tenant_modules WHERE tenant_id = ? AND module = ?",
  )
    .bind(id, module)
    .run();
  return c.json({ modules: await loadModules(c.env.DB, id) });
});

// Usuários da equipe de cada empresa (login no /:slug/painel).
admin.get("/tenants/:id/users", async (c) => {
  const { results } = await c.env.DB.prepare("SELECT id, email, created_at FROM users WHERE tenant_id = ? ORDER BY email")
    .bind(c.req.param("id"))
    .all();
  return c.json(results);
});

admin.post("/tenants/:id/users", async (c) => {
  const { email: rawEmail, password } = await readJson(c);
  const email = normalizeEmail(rawEmail);
  const err = emailError(email) ?? passwordError(password);
  if (err) return c.json({ error: err }, 400);
  const exists = await c.env.DB.prepare("SELECT 1 FROM tenants WHERE id = ?").bind(c.req.param("id")).first();
  if (!exists) return c.json({ error: "empresa não encontrada" }, 404);
  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare("INSERT INTO users (id, tenant_id, email, password_hash, role) VALUES (?, ?, ?, ?, 'staff')")
      .bind(id, c.req.param("id"), email, await hashPassword(password as string))
      .run();
  } catch (e) {
    if (String(e).includes("UNIQUE")) return c.json({ error: "e-mail já cadastrado nesta empresa" }, 409);
    throw e;
  }
  return c.json({ id, email }, 201);
});

// Troca a senha e derruba as sessões abertas do usuário.
admin.put("/tenants/:id/users/:userId/password", async (c) => {
  const { password } = await readJson(c);
  const err = passwordError(password);
  if (err) return c.json({ error: err }, 400);
  const { id, userId } = c.req.param();
  const [res] = await c.env.DB.batch([
    c.env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ? AND tenant_id = ?").bind(await hashPassword(password as string), userId, id),
    c.env.DB.prepare("DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE id = ? AND tenant_id = ?)").bind(userId, id),
  ]);
  return res.meta.changes ? c.json({ ok: true }) : c.json({ error: "usuário não encontrado" }, 404);
});

admin.delete("/tenants/:id/users/:userId", async (c) => {
  const res = await c.env.DB.prepare("DELETE FROM users WHERE id = ? AND tenant_id = ?").bind(c.req.param("userId"), c.req.param("id")).run();
  return res.meta.changes ? c.json({ ok: true }) : c.json({ error: "usuário não encontrado" }, 404);
});

// Rotas da empresa: tudo sob /api/t/:slug passa pelo tenantMiddleware; módulos usam requireModule().
const tenant = new Hono<TenantEnv>();
tenant.use(tenantMiddleware);
tenant.get("/", (c) => {
  const t = c.get("tenant");
  return c.json({ slug: t.slug, name: t.name, timezone: t.timezone, modules: c.get("modules") });
});
// PWA: um app instalável para o cliente (/:slug/) e outro para a equipe (/:slug/painel/).
const ICONS = [
  { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
  { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
  { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
];
const manifest = (panel: boolean) => (c: Context<TenantEnv>) => {
  const t = c.get("tenant");
  const root = `/${t.slug}/${panel ? "painel/" : ""}`;
  return c.body(
    JSON.stringify({
      id: root,
      name: panel ? `${t.name} · Painel` : t.name,
      short_name: (panel ? "Painel" : t.name).slice(0, 12),
      lang: "pt-BR",
      start_url: root,
      scope: root,
      display: "standalone",
      background_color: "#faf8fc",
      theme_color: "#7c3aed",
      icons: ICONS,
    }),
    200,
    { "content-type": "application/manifest+json", "cache-control": "no-cache" },
  );
};
tenant.get("/manifest.webmanifest", manifest(false));
tenant.get("/painel.webmanifest", manifest(true));
tenant.route("/clientes", customers);
tenant.route("/agenda", agenda);
tenant.route("/agendar", agendar);

const app = new Hono<{ Bindings: Env }>();
app.route("/api/auth", auth);
app.route("/api/admin", admin);
app.route("/api/t/:slug", tenant);
app.all("/api/*", (c) => c.json({ error: "não encontrado" }, 404));
app.onError((e, c) => {
  console.error(e);
  return c.json({ error: "erro interno" }, 500);
});

export default app;
