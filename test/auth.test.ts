import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "../worker/auth";
import { ADMIN, PASSWORD, call, createTenant, getAdminCookie, login, raw } from "./helpers";

const addStaff = async (tenantId: string, email: string) => {
  const res = await call(`/api/admin/tenants/${tenantId}/users`, "POST", { email, password: PASSWORD });
  expect(res.status).toBe(201);
  return ((await res.json()) as { id: string }).id;
};

describe("senha", () => {
  it("hash PBKDF2 confere e rejeita senha errada", async () => {
    const h = await hashPassword("minha-senha");
    expect(h).toMatch(/^pbkdf2\$100000\$/);
    expect(await verifyPassword("minha-senha", h)).toBe(true);
    expect(await verifyPassword("outra-senha", h)).toBe(false);
  });
});

describe("auth", () => {
  it("setup: exige token e só cria o primeiro admin", async () => {
    await getAdminCookie(); // cria o admin
    expect((await raw("/api/auth/setup", "POST", { email: "x@y.com", password: PASSWORD }, { "x-setup-token": "errado" })).status).toBe(403);
    expect((await raw("/api/auth/setup", "POST", { email: "x@y.com", password: PASSWORD }, { "x-setup-token": "test-setup-token" })).status).toBe(409);
  });

  it("sem login: painel e admin 401; página pública, catálogo e manifest abertos", async () => {
    await createTenant("auth-pub", ["clientes", "agendamento"]);
    for (const p of ["/api/admin/tenants", "/api/t/auth-pub/clientes", "/api/t/auth-pub/agenda/servicos", "/api/t/auth-pub/agenda/agendamentos?date=2030-01-01"]) {
      expect((await raw(p)).status, p).toBe(401);
    }
    for (const p of ["/api/t/auth-pub", "/api/t/auth-pub/agendar/catalogo", "/api/t/auth-pub/manifest.webmanifest"]) {
      expect((await raw(p)).status, p).toBe(200);
    }
  });

  it("cookie de sessão HttpOnly, Secure e SameSite=Strict", async () => {
    const res = await raw("/api/auth/login", "POST", { email: ADMIN, password: PASSWORD });
    const c = res.headers.get("set-cookie")!;
    expect(c).toContain("HttpOnly");
    expect(c).toContain("Secure");
    expect(c).toContain("SameSite=Strict");
  });

  it("equipe da empresa A acessa só A", async () => {
    const a = await createTenant("auth-a", ["clientes", "agendamento"]);
    await createTenant("auth-b", ["clientes", "agendamento"]);
    await addStaff(a.id, "Carla@Salao.com");
    const cookie = await login({ email: "carla@salao.com", password: PASSWORD, slug: "auth-a" });
    const as = (p: string) => raw(p, "GET", undefined, { cookie });

    expect((await as("/api/t/auth-a/clientes")).status).toBe(200);
    expect((await as("/api/t/auth-a/agenda/servicos")).status).toBe(200);
    expect((await as("/api/t/auth-b/clientes")).status).toBe(403);
    expect((await as("/api/t/auth-b/agenda/servicos")).status).toBe(403);
    expect((await as("/api/admin/tenants")).status).toBe(403);
    expect(await (await as("/api/auth/me")).json()).toMatchObject({ email: "carla@salao.com", role: "staff", tenant_id: a.id });

    // mesma credencial não entra em outra empresa nem como admin
    expect((await raw("/api/auth/login", "POST", { email: "carla@salao.com", password: PASSWORD, slug: "auth-b" })).status).toBe(401);
    expect((await raw("/api/auth/login", "POST", { email: "carla@salao.com", password: PASSWORD })).status).toBe(401);
    expect((await raw("/api/auth/login", "POST", { email: "carla@salao.com", password: "errada-123", slug: "auth-a" })).status).toBe(401);
  });

  it("logout e troca de senha encerram a sessão; empresa inativa não loga", async () => {
    const t = await createTenant("auth-s", ["clientes"]);
    const uid = await addStaff(t.id, "bia@salao.com");
    const creds = { email: "bia@salao.com", password: PASSWORD, slug: "auth-s" };

    const c1 = await login(creds);
    await raw("/api/auth/logout", "POST", undefined, { cookie: c1 });
    expect((await raw("/api/t/auth-s/clientes", "GET", undefined, { cookie: c1 })).status).toBe(401);

    const c2 = await login(creds);
    expect((await call(`/api/admin/tenants/${t.id}/users/${uid}/password`, "PUT", { password: "nova-senha-456" })).status).toBe(200);
    expect((await raw("/api/t/auth-s/clientes", "GET", undefined, { cookie: c2 })).status).toBe(401);
    await login({ ...creds, password: "nova-senha-456" });

    await call(`/api/admin/tenants/${t.id}`, "PATCH", { active: false });
    expect((await raw("/api/auth/login", "POST", { ...creds, password: "nova-senha-456" })).status).toBe(404);
  });

  it("valida e-mail/senha e e-mail duplicado na mesma empresa", async () => {
    const t = await createTenant("auth-v");
    expect((await call(`/api/admin/tenants/${t.id}/users`, "POST", { email: "x", password: PASSWORD })).status).toBe(400);
    expect((await call(`/api/admin/tenants/${t.id}/users`, "POST", { email: "a@b.com", password: "curta" })).status).toBe(400);
    await addStaff(t.id, "a@b.com");
    expect((await call(`/api/admin/tenants/${t.id}/users`, "POST", { email: "A@B.com", password: PASSWORD })).status).toBe(409);
  });

  it("rate limit no login após muitas tentativas", async () => {
    const statuses = [];
    for (let i = 0; i < 12; i++) statuses.push((await raw("/api/auth/login", "POST", { email: "bruto@x.com", password: "chute-" + i })).status);
    expect(statuses).toContain(429);
  });
});
