import { createMiddleware } from "hono/factory";
import type { User } from "./auth";
import type { ModuleKey } from "./modules";

export type Env = { DB: D1Database; SETUP_TOKEN?: string; LOGIN_LIMIT?: RateLimit; BOOKING_LIMIT?: RateLimit };
export type Tenant = { id: string; slug: string; name: string; timezone: string; active: number };
export type TenantEnv = { Bindings: Env; Variables: { tenant: Tenant; modules: string[]; user: User } };

const RESERVED = new Set(["admin", "api", "assets", "app", "www", "static", "painel", "login"]);
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/;

export function slugError(slug: unknown): string | null {
  if (typeof slug !== "string" || !SLUG_RE.test(slug)) return "slug: 3–40 caracteres, a-z, 0-9 e hífen";
  if (slug.includes("--")) return "slug: hífen duplo não permitido";
  if (RESERVED.has(slug)) return "slug reservado";
  return null;
}

export function isTimezone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz) return false;
  try {
    new Intl.DateTimeFormat("pt-BR", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Body JSON como objeto; inválido/ausente vira {}. */
export async function readJson(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  const b = await c.req.json().catch(() => null);
  return b && typeof b === "object" && !Array.isArray(b) ? (b as Record<string, unknown>) : {};
}

export async function loadModules(db: D1Database, tenantId: string): Promise<string[]> {
  const { results } = await db
    .prepare("SELECT module FROM tenant_modules WHERE tenant_id = ? ORDER BY module")
    .bind(tenantId)
    .all<{ module: string }>();
  return results.map((r) => r.module);
}

/** Resolve a empresa pelo :slug da URL (nunca pelo body). Inativa → 403. */
export const tenantMiddleware = createMiddleware<TenantEnv>(async (c, next) => {
  const slug = c.req.param("slug");
  const tenant = slug
    ? await c.env.DB.prepare("SELECT id, slug, name, timezone, active FROM tenants WHERE slug = ?")
        .bind(slug)
        .first<Tenant>()
    : null;
  if (!tenant) return c.json({ error: "empresa não encontrada" }, 404);
  if (!tenant.active) return c.json({ error: "empresa inativa" }, 403);
  c.set("tenant", tenant);
  c.set("modules", await loadModules(c.env.DB, tenant.id));
  await next();
});

/** Bloqueia rota se a empresa não contratou o módulo. Usar depois de tenantMiddleware. */
export const requireModule = (key: ModuleKey) =>
  createMiddleware<TenantEnv>(async (c, next) => {
    if (!c.get("modules").includes(key)) return c.json({ error: `módulo ${key} não contratado` }, 403);
    await next();
  });
