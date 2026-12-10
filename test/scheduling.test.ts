import { describe, expect, it } from "vitest";
import { isDate, localDate, localToUtc, utcToLocal } from "../worker/time";
import { call, createTenant, setModule } from "./helpers";

const TZ = "America/Sao_Paulo";
const DAY = localDate(TZ, 7); // sempre no futuro
const at = (min: number, date = DAY) => new Date(localToUtc(date, min, TZ)).toISOString();

const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as any });

/** Empresa com módulos, 1 profissional (9h–18h todos os dias), 1 serviço de 60 min e 1 cliente. */
async function setup(slug: string) {
  const { id } = await createTenant(slug, ["clientes", "agendamento"]);
  const a = `/api/t/${slug}/agenda`;
  const prof = (await json(await call(`${a}/profissionais`, "POST", { name: "Carla" }))).body;
  const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start_min: 540, end_min: 1080 }));
  expect((await call(`${a}/profissionais/${prof.id}/horarios`, "PUT", { hours })).status).toBe(200);
  const svc = (await json(await call(`${a}/servicos`, "POST", { name: "Manicure", duration_min: 60, price_cents: 4000 }))).body;
  const cust = (await json(await call(`/api/t/${slug}/clientes`, "POST", { name: "Ana", phone: "11988887777" }))).body;
  const book = async (start: string, extra: Record<string, unknown> = {}) =>
    json(await call(`${a}/agendamentos`, "POST", { professional_id: prof.id, service_id: svc.id, customer_id: cust.id, start, ...extra }));
  return { tenantId: id, a, prof, svc, cust, book };
}

describe("fuso horário", () => {
  it("converte hora local ↔ UTC", () => {
    expect(new Date(localToUtc("2026-12-15", 9 * 60, TZ)).toISOString()).toBe("2026-12-15T12:00:00.000Z");
    // com horário de verão (Nova York): inverno −5, verão −4
    expect(new Date(localToUtc("2026-01-15", 9 * 60, "America/New_York")).toISOString()).toBe("2026-01-15T14:00:00.000Z");
    expect(new Date(localToUtc("2026-07-01", 9 * 60, "America/New_York")).toISOString()).toBe("2026-07-01T13:00:00.000Z");
    // virada de dia: 23h em SP = 02h UTC do dia seguinte
    expect(utcToLocal(Date.parse("2026-12-16T02:00:00Z"), TZ)).toEqual({ date: "2026-12-15", minutes: 23 * 60, weekday: 2 });
  });

  it("valida data", () => {
    expect(isDate("2026-02-28")).toBe(true);
    expect(isDate("2026-02-30")).toBe(false);
    expect(isDate("15/12/2026")).toBe(false);
  });
});

describe("agendamento", () => {
  it("bloqueia sobreposição, permite encostado, outro profissional e após cancelar", async () => {
    const s = await setup("ag-conf");
    const first = await s.book(at(600)); // 10:00–11:00
    expect(first.status).toBe(201);
    expect((await s.book(at(630))).status).toBe(409); // 10:30 sobrepõe
    expect((await s.book(at(570))).status).toBe(409); // 09:30–10:30 sobrepõe
    expect((await s.book(at(660))).status).toBe(201); // 11:00 encostado
    expect((await s.book(at(540))).status).toBe(201); // 09:00–10:00 encostado antes

    const p2 = (await json(await call(`${s.a}/profissionais`, "POST", { name: "Bia" }))).body;
    expect((await s.book(at(600), { professional_id: p2.id })).status).toBe(201); // mesmo horário, outra profissional

    expect((await call(`${s.a}/agendamentos/${first.body.id}`, "PATCH", { status: "cancelled" })).status).toBe(200);
    expect((await s.book(at(600))).status).toBe(201); // horário liberado
  });

  it("reservas simultâneas no mesmo horário: só uma passa", async () => {
    const s = await setup("ag-race");
    const results = await Promise.all(Array.from({ length: 5 }, () => s.book(at(720))));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409]);
  });

  it("disponibilidade respeita expediente, duração e reservas", async () => {
    const s = await setup("ag-disp");
    const q = `${s.a}/disponibilidade?date=${DAY}&service_id=${s.svc.id}`;
    const before = (await json(await call(q))).body as { time: string }[];
    expect(before[0].time).toBe("09:00");
    expect(before.at(-1)!.time).toBe("17:00"); // 60 min precisam caber até 18:00
    expect(before).toHaveLength(33); // 09:00..17:00 de 15 em 15

    await s.book(at(600)); // 10:00–11:00
    const after = ((await json(await call(q))).body as { time: string }[]).map((x) => x.time);
    for (const busy of ["09:15", "09:30", "09:45", "10:00", "10:30", "10:45"]) expect(after).not.toContain(busy);
    expect(after).toContain("09:00");
    expect(after).toContain("11:00");
  });

  it("cliente final: agenda por nome+telefone, reaproveita cadastro, respeita expediente", async () => {
    const s = await setup("ag-pub");
    const pub = `/api/t/ag-pub/agendar`;
    const catalog = (await json(await call(`${pub}/catalogo`))).body;
    expect(catalog.services).toHaveLength(1);
    expect(catalog.professionals).toHaveLength(1);

    const body = { professional_id: s.prof.id, service_id: s.svc.id, name: "Joana", phone: "(11) 97777-6666" };
    expect((await call(pub, "POST", { ...body, start: at(600) })).status).toBe(201);
    expect((await call(pub, "POST", { ...body, start: at(840) })).status).toBe(201);
    const list = (await json(await call(`/api/t/ag-pub/clientes?q=Joana`))).body;
    expect(list).toHaveLength(1); // mesmo telefone = mesmo cliente

    expect((await call(pub, "POST", { ...body, start: at(600) })).status).toBe(409); // ocupado
    expect((await call(pub, "POST", { ...body, start: at(1050) })).status).toBe(400); // 17:30 + 60 passa de 18:00
    expect((await call(pub, "POST", { ...body, start: at(420) })).status).toBe(400); // 07:00 antes do expediente
    expect((await call(pub, "POST", { ...body, start: at(600, localDate(TZ, -1)) })).status).toBe(400); // passado
    expect((await call(pub, "POST", { ...body, phone: "123", start: at(900) })).status).toBe(400);
  });

  it("isolamento: não usa profissional/serviço/cliente de outra empresa nem cancela agendamento alheio", async () => {
    const a = await setup("ag-iso-a");
    const b = await setup("ag-iso-b");
    expect((await a.book(at(600), { professional_id: b.prof.id })).status).toBe(400);
    expect((await a.book(at(600), { service_id: b.svc.id })).status).toBe(400);
    expect((await a.book(at(600), { customer_id: b.cust.id })).status).toBe(400);

    const bk = await b.book(at(600));
    expect((await call(`${a.a}/agendamentos/${bk.body.id}`, "PATCH", { status: "cancelled" })).status).toBe(404);
    expect((await call(`${a.a}/profissionais/${b.prof.id}/horarios`, "PUT", { hours: [] })).status).toBe(404);
    expect((await call(`${a.a}/servicos/${b.svc.id}`, "PATCH", { name: "x" })).status).toBe(404);
    expect((await json(await call(`${a.a}/agendamentos?date=${DAY}`))).body).toEqual([]);
  });

  it("profissional ou serviço inativo não recebe reserva", async () => {
    const s = await setup("ag-inativo");
    await call(`${s.a}/servicos/${s.svc.id}`, "PATCH", { active: false });
    expect((await s.book(at(600))).status).toBe(400);
    await call(`${s.a}/servicos/${s.svc.id}`, "PATCH", { active: true });
    await call(`${s.a}/profissionais/${s.prof.id}`, "PATCH", { active: false });
    expect((await s.book(at(600))).status).toBe(400);
  });

  it("lista do dia, cliente com agendamento não é excluído, remover empresa apaga tudo", async () => {
    const s = await setup("ag-del");
    await s.book(at(600));
    const day = (await json(await call(`${s.a}/agendamentos?date=${DAY}`))).body;
    expect(day).toHaveLength(1);
    expect(day[0]).toMatchObject({ customer: "Ana", service: "Manicure", professional: "Carla", status: "booked" });

    expect((await call(`/api/t/ag-del/clientes/${s.cust.id}`, "DELETE")).status).toBe(409);
    expect((await call(`/api/admin/tenants/${s.tenantId}`, "DELETE", { confirm: "ag-del" })).status).toBe(200);
  });

  it("bloqueado sem módulo agendamento", async () => {
    const s = await setup("ag-gate");
    await setModule(s.tenantId, "agendamento", false);
    expect((await call(`/api/t/ag-gate/agendar/catalogo`)).status).toBe(403);
    expect((await call(`${s.a}/servicos`)).status).toBe(403);
  });
});
