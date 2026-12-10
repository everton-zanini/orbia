import type { Context } from "hono";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { type Env, type Tenant, readJson } from "./tenancy";

export type User = { id: string; tenant_id: string | null; email: string; role: "platform" | "staff" };

const COOKIE = "orbia_session";
const SESSION_DAYS = 30;
// Workers limita PBKDF2 a 100 mil iterações. O número fica gravado no hash para poder subir depois.
const ITERATIONS = 100_000;
const enc = new TextEncoder();
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const unb64 = (s: string) => Uint8Array.from(atob(s), (ch) => ch.charCodeAt(0));

async function pbkdf2(password: string, salt: Uint8Array, iterations: number) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, key, 256));
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(await pbkdf2(password, salt, ITERATIONS))}`;
}

export async function verifyPassword(password: string, stored: string) {
  const [alg, iter, salt, hash] = stored.split("$");
  if (alg !== "pbkdf2") return false;
  const got = await pbkdf2(password, unb64(salt), Number(iter));
  const want = unb64(hash);
  // timingSafeEqual é extensão do Workers; o lib DOM do TS não conhece.
  const subtle = crypto.subtle as unknown as { timingSafeEqual(a: ArrayBufferView, b: ArrayBufferView): boolean };
  return got.length === want.length && subtle.timingSafeEqual(got, want);
}

const sha256 = async (s: string) => b64(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(s))));

export const normalizeEmail = (v: unknown) => (typeof v === "string" ? v.trim().toLowerCase() : "");
export const emailError = (e: string) => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 200 ? null : "e-mail inválido");
export const passwordError = (p: unknown) => (typeof p === "string" && p.length >= 8 && p.length <= 200 ? null : "senha: mínimo 8 caracteres");

// Hash fixo para gastar o mesmo tempo quando o e-mail não existe (não revela quais e-mails têm conta).
// Criado sob demanda: Workers proíbe gerar aleatórios no escopo global (carga do módulo).
let dummy: Promise<string> | undefined;
const getDummy = () => (dummy ??= hashPassword("dummy-password"));

async function startSession(c: Context, userId: string) {
  const token = b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[+/=]/g, (m) => ({ "+": "-", "/": "_", "=": "" })[m]!);
  const expires = new Date(Date.now() + SESSION_DAYS * 86_400_000);
  await (c.env as Env).DB.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256(token), userId, expires.toISOString())
    .run();
  // Strict: a SPA só chama a API do próprio site, então o cookie nunca precisa ir em request de outro site (anti-CSRF).
  setCookie(c, COOKIE, token, { httpOnly: true, secure: true, sameSite: "Strict", path: "/", expires });
}

export async function sessionUser(c: Context): Promise<User | null> {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  return (c.env as Env).DB.prepare(
    `SELECT u.id, u.tenant_id, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ? AND s.expires_at > ?`,
  )
    .bind(await sha256(token), new Date().toISOString())
    .first<User>();
}

/** Exige sessão. 'platform': só admin da plataforma. 'tenant': equipe da empresa do :slug (ou admin da plataforma). */
export const requireAuth = (scope: "platform" | "tenant") =>
  createMiddleware<{ Bindings: Env; Variables: { user: User; tenant: Tenant } }>(async (c, next) => {
    const user = await sessionUser(c);
    if (!user) return c.json({ error: "faça login" }, 401);
    const ok = user.role === "platform" || (scope === "tenant" && user.tenant_id === c.get("tenant")?.id);
    if (!ok) return c.json({ error: "sem acesso" }, 403);
    c.set("user", user);
    await next();
  });

/** Limita por chave; sem binding (não deveria acontecer) deixa passar e loga. */
export async function overLimit(limiter: RateLimit | undefined, key: string) {
  if (!limiter) {
    console.warn("rate limit binding ausente");
    return false;
  }
  return !(await limiter.limit({ key })).success;
}

const clientIp = (c: Context) => c.req.header("cf-connecting-ip") ?? "local";

export const auth = new Hono<{ Bindings: Env }>();

// Cria o 1º admin da plataforma. Exige o segredo SETUP_TOKEN e só funciona enquanto não houver nenhum.
auth.post("/setup", async (c) => {
  const token = c.env.SETUP_TOKEN;
  if (!token || c.req.header("x-setup-token") !== token) return c.json({ error: "token inválido" }, 403);
  const { email: rawEmail, password } = await readJson(c);
  const email = normalizeEmail(rawEmail);
  const err = emailError(email) ?? passwordError(password);
  if (err) return c.json({ error: err }, 400);
  // INSERT condicional num statement só: dois setups simultâneos não criam dois admins.
  const res = await c.env.DB.prepare(
    `INSERT INTO users (id, tenant_id, email, password_hash, role)
     SELECT ?, NULL, ?, ?, 'platform' WHERE NOT EXISTS (SELECT 1 FROM users WHERE role = 'platform')`,
  )
    .bind(crypto.randomUUID(), email, await hashPassword(password as string))
    .run();
  return res.meta.changes ? c.json({ ok: true }, 201) : c.json({ error: "admin já existe" }, 409);
});

auth.post("/login", async (c) => {
  const { email: rawEmail, password, slug } = await readJson(c);
  const email = normalizeEmail(rawEmail);
  if (await overLimit(c.env.LOGIN_LIMIT, `${clientIp(c)}:${email}`)) return c.json({ error: "muitas tentativas; aguarde 1 minuto" }, 429);
  let tenantId: string | null = null;
  if (slug !== undefined) {
    const t = await c.env.DB.prepare("SELECT id, active FROM tenants WHERE slug = ?").bind(String(slug)).first<{ id: string; active: number }>();
    if (!t?.active) return c.json({ error: "empresa não encontrada ou inativa" }, 404);
    tenantId = t.id;
  }
  const user = await c.env.DB.prepare(
    "SELECT id, password_hash FROM users WHERE email = ? AND COALESCE(tenant_id, '') = ? AND role = ?",
  )
    .bind(email, tenantId ?? "", tenantId ? "staff" : "platform")
    .first<{ id: string; password_hash: string }>();
  const ok = await verifyPassword(typeof password === "string" ? password : "", user?.password_hash ?? (await getDummy()));
  if (!user || !ok) return c.json({ error: "e-mail ou senha incorretos" }, 401);
  await startSession(c, user.id);
  return c.json({ ok: true });
});

auth.post("/logout", async (c) => {
  const token = getCookie(c, COOKIE);
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(await sha256(token)).run();
  deleteCookie(c, COOKIE, { path: "/", secure: true });
  return c.json({ ok: true });
});

auth.get("/me", async (c) => {
  const user = await sessionUser(c);
  if (!user) return c.json({ error: "faça login" }, 401);
  const t = user.tenant_id
    ? await c.env.DB.prepare("SELECT slug FROM tenants WHERE id = ?").bind(user.tenant_id).first<{ slug: string }>()
    : null;
  return c.json({ ...user, slug: t?.slug ?? null });
});
