import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { type TenantEnv, requireModule, tenantMiddleware } from "../worker/tenancy";
import { call, createTenant, setModule } from "./helpers";

const create = (slug: string) => createTenant(slug);

describe("empresas", () => {
  it("valida slug", async () => {
    for (const slug of ["ab", "Admin", "admin", "api", "a_b", "-abc", "ab--c", "a".repeat(41)]) {
      expect((await call("/api/admin/tenants", "POST", { slug, name: "x" })).status, slug).toBe(400);
    }
  });

  it("slug duplicado → 409", async () => {
    await create("dup-1");
    expect((await call("/api/admin/tenants", "POST", { slug: "dup-1", name: "x" })).status).toBe(409);
  });

  it("fuso inválido → 400", async () => {
    expect((await call("/api/admin/tenants", "POST", { slug: "tz-x", name: "x", timezone: "Lua/Base" })).status).toBe(400);
  });

  it("empresa inativa é bloqueada e reativada", async () => {
    const { id } = await create("inativa");
    expect((await call("/api/t/inativa")).status).toBe(200);
    await call(`/api/admin/tenants/${id}`, "PATCH", { active: false });
    expect((await call("/api/t/inativa")).status).toBe(403);
    await call(`/api/admin/tenants/${id}`, "PATCH", { active: true });
    expect((await call("/api/t/inativa")).status).toBe(200);
  });

  it("slug inexistente → 404", async () => {
    expect((await call("/api/t/nao-existe")).status).toBe(404);
  });

  it("remoção exige confirmar slug e apaga módulos em cascata", async () => {
    const { id } = await create("remover");
    await setModule(id, "clientes", true);
    expect((await call(`/api/admin/tenants/${id}`, "DELETE", { confirm: "errado" })).status).toBe(400);
    expect((await call(`/api/admin/tenants/${id}`, "DELETE", { confirm: "remover" })).status).toBe(200);
    expect((await call("/api/t/remover")).status).toBe(404);
    const orphan = await env.DB.prepare("SELECT COUNT(*) AS n FROM tenant_modules WHERE tenant_id = ?").bind(id).first<{ n: number }>();
    expect(orphan?.n).toBe(0);
  });
});

describe("PWA", () => {
  it("manifest por slug: cliente e painel com escopos separados; inativa bloqueada", async () => {
    const { id } = await create("pwa-x");
    const cli = await call("/api/t/pwa-x/manifest.webmanifest");
    expect(cli.headers.get("content-type")).toContain("application/manifest+json");
    expect(await cli.json()).toMatchObject({ id: "/pwa-x/", start_url: "/pwa-x/", scope: "/pwa-x/", name: "Salão pwa-x", display: "standalone" });
    expect(await (await call("/api/t/pwa-x/painel.webmanifest")).json()).toMatchObject({
      id: "/pwa-x/painel/", start_url: "/pwa-x/painel/", scope: "/pwa-x/painel/", name: "Salão pwa-x · Painel",
    });
    await call(`/api/admin/tenants/${id}`, "PATCH", { active: false });
    expect((await call("/api/t/pwa-x/manifest.webmanifest")).status).toBe(403);
  });
});

describe("módulos", () => {
  it("agendamento depende de clientes", async () => {
    const { id } = await create("deps");
    expect((await setModule(id, "agendamento", true)).status).toBe(409);
    expect((await setModule(id, "clientes", true)).status).toBe(200);
    expect((await setModule(id, "agendamento", true)).status).toBe(200);
    expect((await setModule(id, "clientes", false)).status).toBe(409);
    expect((await setModule(id, "inexistente", true)).status).toBe(404);
  });

  it("requireModule bloqueia módulo não contratado", async () => {
    const probe = new Hono<TenantEnv>();
    probe.get("/t/:slug/clientes", tenantMiddleware, requireModule("clientes"), (c) => c.text("ok"));
    const { id } = await create("gate");
    expect((await probe.request("/t/gate/clientes", {}, env)).status).toBe(403);
    await setModule(id, "clientes", true);
    expect((await probe.request("/t/gate/clientes", {}, env)).status).toBe(200);
    // empresa A com módulo não libera empresa B sem módulo
    await create("gate-b");
    expect((await probe.request("/t/gate-b/clientes", {}, env)).status).toBe(403);
  });
});
