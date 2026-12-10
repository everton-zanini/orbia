import { env } from "cloudflare:workers";
import { expect } from "vitest";
import app from "../worker/index";

export const PASSWORD = "senha-forte-123";
export const ADMIN = "admin@orbia.test";

/** Request sem sessão. */
export const raw = (path: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) =>
  app.request(
    path,
    { method, body: body === undefined ? undefined : JSON.stringify(body), headers: { "content-type": "application/json", ...headers } },
    env,
  );

/** Faz login e devolve o cookie "nome=valor". */
export async function login(body: Record<string, unknown>) {
  const res = await raw("/api/auth/login", "POST", body);
  expect(res.status, JSON.stringify(body)).toBe(200);
  return res.headers.get("set-cookie")!.split(";")[0];
}

let adminCookie: Promise<string> | undefined;
export const getAdminCookie = () =>
  (adminCookie ??= (async () => {
    await raw("/api/auth/setup", "POST", { email: ADMIN, password: PASSWORD }, { "x-setup-token": "test-setup-token" });
    return login({ email: ADMIN, password: PASSWORD });
  })());

/** Request como admin da plataforma. */
export const call = async (path: string, method = "GET", body?: unknown) =>
  raw(path, method, body, { cookie: await getAdminCookie() });

export const createTenant = async (slug: string, modules: string[] = []) => {
  const res = await call("/api/admin/tenants", "POST", { slug, name: `Salão ${slug}` });
  expect(res.status).toBe(201);
  const { id } = (await res.json()) as { id: string };
  for (const m of modules) expect((await setModule(id, m, true)).status).toBe(200);
  return { id };
};

export const setModule = (id: string, m: string, enabled: boolean) =>
  call(`/api/admin/tenants/${id}/modules/${m}`, "PUT", { enabled });
