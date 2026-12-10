import { describe, expect, it } from "vitest";
import type { Customer } from "../worker/customers";
import { call, createTenant, setModule } from "./helpers";

const base = (slug: string) => `/api/t/${slug}/clientes`;
const add = async (slug: string, body: Record<string, unknown>) => {
  const res = await call(base(slug), "POST", body);
  return { status: res.status, body: (await res.json()) as Customer & { error?: string } };
};

describe("clientes", () => {
  it("cria, busca, edita e exclui; telefone normalizado", async () => {
    await createTenant("cli-crud", ["clientes"]);
    const { status, body } = await add("cli-crud", { name: " Ana Souza ", phone: "(11) 98888-7777", email: "ana@x.com" });
    expect(status).toBe(201);
    expect(body).toMatchObject({ name: "Ana Souza", phone: "11988887777", email: "ana@x.com" });

    const byName = (await (await call(`${base("cli-crud")}?q=ana`)).json()) as Customer[];
    const byPhone = (await (await call(`${base("cli-crud")}?q=98888`)).json()) as Customer[];
    expect(byName.map((c) => c.id)).toEqual([body.id]);
    expect(byPhone.map((c) => c.id)).toEqual([body.id]);

    const patched = await call(`${base("cli-crud")}/${body.id}`, "PATCH", { notes: "alergia a acetona", email: null });
    expect(await patched.json()).toMatchObject({ notes: "alergia a acetona", email: null, name: "Ana Souza" });

    expect((await call(`${base("cli-crud")}/${body.id}`, "DELETE")).status).toBe(200);
    expect((await call(`${base("cli-crud")}/${body.id}`)).status).toBe(404);
  });

  it("valida campos", async () => {
    await createTenant("cli-val", ["clientes"]);
    for (const b of [{ phone: "11988887777" }, { name: "X", phone: "123" }, { name: "X", phone: "11988887777", email: "nao-email" }]) {
      expect((await add("cli-val", b)).status, JSON.stringify(b)).toBe(400);
    }
  });

  it("telefone único por empresa, mas pode repetir em outra", async () => {
    await createTenant("cli-u1", ["clientes"]);
    await createTenant("cli-u2", ["clientes"]);
    expect((await add("cli-u1", { name: "A", phone: "11911112222" })).status).toBe(201);
    expect((await add("cli-u1", { name: "B", phone: "(11) 91111-2222" })).status).toBe(409);
    expect((await add("cli-u2", { name: "A", phone: "11911112222" })).status).toBe(201);
  });

  it("empresa A não lê, altera nem exclui cliente da B", async () => {
    await createTenant("iso-a", ["clientes"]);
    await createTenant("iso-b", ["clientes"]);
    const { body: cb } = await add("iso-b", { name: "Da B", phone: "21977776666" });

    expect((await call(`${base("iso-a")}/${cb.id}`)).status).toBe(404);
    expect((await call(`${base("iso-a")}/${cb.id}`, "PATCH", { name: "hack" })).status).toBe(404);
    expect((await call(`${base("iso-a")}/${cb.id}`, "DELETE")).status).toBe(404);
    expect(await (await call(base("iso-a"))).json()).toEqual([]);
    // tenant_id no body é ignorado
    const { body: ca } = await add("iso-a", { name: "Da A", phone: "21966665555", tenant_id: "qualquer" });
    expect((await call(`${base("iso-b")}/${ca.id}`)).status).toBe(404);

    expect(await (await call(`${base("iso-b")}/${cb.id}`)).json()).toMatchObject({ name: "Da B" });
  });

  it("bloqueado sem módulo e com empresa inativa", async () => {
    const { id } = await createTenant("cli-gate");
    expect((await call(base("cli-gate"))).status).toBe(403);
    await setModule(id, "clientes", true);
    expect((await call(base("cli-gate"))).status).toBe(200);
    await call(`/api/admin/tenants/${id}`, "PATCH", { active: false });
    expect((await call(base("cli-gate"))).status).toBe(403);
  });
});
