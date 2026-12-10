import { type FormEvent, useEffect, useState } from "react";
import { api } from "./api";
import { type Professional, type Service, hhmmToMin, minToHHMM, money } from "./format";

const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
type DayRow = { on: boolean; start: string; end: string; breakStart: string; breakEnd: string };

/** Expediente → 7 linhas editáveis (um intervalo + pausa opcional por dia). */
function toRows(hours: Professional["hours"] = []): DayRow[] {
  return WEEKDAYS.map((_, wd) => {
    const h = hours.filter((x) => x.weekday === wd).sort((a, b) => a.start_min - b.start_min);
    if (!h.length) return { on: false, start: "09:00", end: "18:00", breakStart: "", breakEnd: "" };
    const last = h[h.length - 1];
    return {
      on: true,
      start: minToHHMM(h[0].start_min),
      end: minToHHMM(last.end_min),
      // shortcut: a tela edita 1 pausa por dia; mais intervalos só via API.
      breakStart: h.length > 1 ? minToHHMM(h[0].end_min) : "",
      breakEnd: h.length > 1 ? minToHHMM(h[1].start_min) : "",
    };
  });
}

function fromRows(rows: DayRow[]) {
  return rows.flatMap((r, weekday) => {
    if (!r.on) return [];
    const [s, e] = [hhmmToMin(r.start), hhmmToMin(r.end)];
    if (r.breakStart && r.breakEnd) {
      return [
        { weekday, start_min: s, end_min: hhmmToMin(r.breakStart) },
        { weekday, start_min: hhmmToMin(r.breakEnd), end_min: e },
      ];
    }
    return [{ weekday, start_min: s, end_min: e }];
  });
}

export function Setup({ slug }: { slug: string }) {
  const base = `/t/${encodeURIComponent(slug)}/agenda`;
  const [profs, setProfs] = useState<Professional[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [editing, setEditing] = useState<{ id: string; rows: DayRow[] } | null>(null);
  const [svc, setSvc] = useState<{ id?: string; name: string; duration: string; price: string } | null>(null);
  const [newProf, setNewProf] = useState("");
  const [error, setError] = useState("");

  const load = () => {
    api<Professional[]>(`${base}/profissionais`).then(setProfs);
    api<Service[]>(`${base}/servicos`).then(setServices);
  };
  const run = (p: Promise<unknown>) => p.then(() => (setError(""), load())).catch((e: Error) => setError(e.message));
  useEffect(load, []);

  const addProf = (e: FormEvent) => {
    e.preventDefault();
    run(api(`${base}/profissionais`, "POST", { name: newProf }).then(() => setNewProf("")));
  };

  const saveHours = (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    run(api(`${base}/profissionais/${editing.id}/horarios`, "PUT", { hours: fromRows(editing.rows) }).then(() => setEditing(null)));
  };

  const saveSvc = (e: FormEvent) => {
    e.preventDefault();
    if (!svc) return;
    const body = {
      name: svc.name,
      duration_min: Number(svc.duration),
      price_cents: svc.price ? Math.round(Number(svc.price.replace(",", ".")) * 100) : null,
    };
    run((svc.id ? api(`${base}/servicos/${svc.id}`, "PATCH", body) : api(`${base}/servicos`, "POST", body)).then(() => setSvc(null)));
  };

  const setRow = (i: number, patch: Partial<DayRow>) =>
    editing && setEditing({ ...editing, rows: editing.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

  return (
    <>
      {error && <p role="alert" className="error">{error}</p>}
      <section className="card">
        <h2>Profissionais</h2>
        <form onSubmit={addProf} className="row" style={{ margin: "12px 0" }}>
          <input required aria-label="Nome do profissional" placeholder="Nome" value={newProf} onChange={(e) => setNewProf(e.target.value)} />
          <button>Adicionar</button>
        </form>
        <ul className="list">
          {profs.map((p) => (
            <li key={p.id} className={p.active ? "" : "cancelled"}>
              <div style={{ flex: 1 }}>
                <strong>{p.name}</strong>
                <div className="sub">
                  {p.hours?.length
                    ? WEEKDAYS.filter((_, wd) => p.hours!.some((h) => h.weekday === wd)).join(", ")
                    : "sem expediente: não aparece para agendamento"}
                </div>
                {editing?.id === p.id && (
                  <form onSubmit={saveHours} className="hours">
                    {editing.rows.map((r, i) => (
                      <div key={i} className="row">
                        <label className="inline"><input type="checkbox" aria-label={`Atende ${WEEKDAYS[i]}`} checked={r.on} onChange={(e) => setRow(i, { on: e.target.checked })} />{WEEKDAYS[i]}</label>
                        {r.on && (
                          <>
                            <input type="time" aria-label={`${WEEKDAYS[i]} início`} required value={r.start} onChange={(e) => setRow(i, { start: e.target.value })} />
                            até
                            <input type="time" aria-label={`${WEEKDAYS[i]} fim`} required value={r.end} onChange={(e) => setRow(i, { end: e.target.value })} />
                            <span className="sub">pausa</span>
                            <input type="time" aria-label={`${WEEKDAYS[i]} pausa início`} value={r.breakStart} onChange={(e) => setRow(i, { breakStart: e.target.value })} />
                            <input type="time" aria-label={`${WEEKDAYS[i]} pausa fim`} value={r.breakEnd} onChange={(e) => setRow(i, { breakEnd: e.target.value })} />
                          </>
                        )}
                      </div>
                    ))}
                    <div className="row">
                      <button>Salvar expediente</button>
                      <button type="button" className="ghost" onClick={() => setEditing(null)}>Cancelar</button>
                    </div>
                  </form>
                )}
              </div>
              <div className="actions">
                {editing?.id !== p.id && <button className="ghost" onClick={() => setEditing({ id: p.id, rows: toRows(p.hours) })}>Expediente</button>}
                <button className="ghost" onClick={() => run(api(`${base}/profissionais/${p.id}`, "PATCH", { active: !p.active }))}>{p.active ? "Desativar" : "Ativar"}</button>
              </div>
            </li>
          ))}
          {!profs.length && <li className="sub">Cadastre ao menos um profissional com expediente.</li>}
        </ul>
      </section>

      <section className="card">
        <div className="row between">
          <h2>Serviços</h2>
          {!svc && <button onClick={() => setSvc({ name: "", duration: "60", price: "" })}>Novo serviço</button>}
        </div>
        {svc && (
          <form onSubmit={saveSvc} className="grid">
            <label>Nome<input required autoFocus value={svc.name} onChange={(e) => setSvc({ ...svc, name: e.target.value })} /></label>
            <label>Duração (min)<input required type="number" min={5} max={600} step={5} value={svc.duration} onChange={(e) => setSvc({ ...svc, duration: e.target.value })} /></label>
            <label>Preço (R$)<input inputMode="decimal" placeholder="40,00" value={svc.price} onChange={(e) => setSvc({ ...svc, price: e.target.value })} /></label>
            <div className="row full">
              <button>{svc.id ? "Salvar" : "Cadastrar"}</button>
              <button type="button" className="ghost" onClick={() => setSvc(null)}>Cancelar</button>
            </div>
          </form>
        )}
        <ul className="list">
          {services.map((s) => (
            <li key={s.id} className={s.active ? "" : "cancelled"}>
              <div><strong>{s.name}</strong><div className="sub">{s.duration_min} min {money(s.price_cents) && `· ${money(s.price_cents)}`}</div></div>
              <div className="actions">
                <button className="ghost" onClick={() => setSvc({ id: s.id, name: s.name, duration: String(s.duration_min), price: s.price_cents == null ? "" : (s.price_cents / 100).toFixed(2).replace(".", ",") })}>Editar</button>
                <button className="ghost" onClick={() => run(api(`${base}/servicos/${s.id}`, "PATCH", { active: !s.active }))}>{s.active ? "Desativar" : "Ativar"}</button>
              </div>
            </li>
          ))}
          {!services.length && <li className="sub">Nenhum serviço cadastrado.</li>}
        </ul>
      </section>
    </>
  );
}
