import { type FormEvent, useEffect, useState } from "react";
import { localToUtc } from "../worker/time";
import { api } from "./api";
import { formatPhone } from "./customers";
import { type Professional, type Service, type Slot, hhmmToMin, timeIn, todayIn } from "./format";

type Appointment = {
  id: string; start_at: string; end_at: string; status: "booked" | "cancelled"; source: string;
  professional: string; service: string; customer: string; phone: string;
};
type Customer = { id: string; name: string; phone: string };

export function Agenda({ slug, tz }: { slug: string; tz: string }) {
  const base = `/t/${encodeURIComponent(slug)}/agenda`;
  const [date, setDate] = useState(todayIn(tz));
  const [list, setList] = useState<Appointment[]>([]);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);

  const load = () => api<Appointment[]>(`${base}/agendamentos?date=${date}`).then(setList).catch((e: Error) => setError(e.message));
  useEffect(() => void load(), [date]);

  const cancel = (a: Appointment) => {
    if (confirm(`Cancelar ${a.service} de ${a.customer} às ${timeIn(a.start_at, tz)}?`))
      api(`${base}/agendamentos/${a.id}`, "PATCH", { status: "cancelled" }).then(load).catch((e: Error) => setError(e.message));
  };

  return (
    <section className="card">
      <div className="row between">
        <h2>Agenda</h2>
        <div className="row">
          <input type="date" aria-label="Dia" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
          {!creating && <button onClick={() => setCreating(true)}>Novo agendamento</button>}
        </div>
      </div>
      {error && <p role="alert" className="error">{error}</p>}
      {creating && <NewAppointment base={base} slug={slug} tz={tz} date={date} onDone={() => (setCreating(false), load())} />}
      <ul className="list">
        {list.map((a) => (
          <li key={a.id} className={a.status === "cancelled" ? "cancelled" : ""}>
            <div>
              <strong>{timeIn(a.start_at, tz)}–{timeIn(a.end_at, tz)}</strong> · {a.service} · {a.professional}
              <div className="sub">
                {a.customer} · {formatPhone(a.phone)}
                {a.source === "online" && " · online"}
                {a.status === "cancelled" && " · cancelado"}
              </div>
            </div>
            {a.status === "booked" && <button className="ghost" onClick={() => cancel(a)}>Cancelar</button>}
          </li>
        ))}
        {!list.length && <li className="sub">Nenhum agendamento neste dia.</li>}
      </ul>
    </section>
  );
}

function NewAppointment({ base, slug, tz, date, onDone }: { base: string; slug: string; tz: string; date: string; onDone: () => void }) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [profs, setProfs] = useState<Professional[]>([]);
  const [q, setQ] = useState("");
  const [f, setF] = useState({ customer_id: "", service_id: "", professional_id: "", time: "" });
  const [slots, setSlots] = useState<Slot[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Service[]>(`${base}/servicos`).then((s) => setServices(s.filter((x) => x.active)));
    api<Professional[]>(`${base}/profissionais`).then((p) => setProfs(p.filter((x) => x.active)));
  }, []);
  useEffect(() => {
    const t = setTimeout(() => api<Customer[]>(`/t/${encodeURIComponent(slug)}/clientes?q=${encodeURIComponent(q)}`).then(setCustomers), 250);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => {
    setSlots([]);
    if (f.service_id && f.professional_id)
      api<Slot[]>(`${base}/disponibilidade?date=${date}&service_id=${f.service_id}&professional_id=${f.professional_id}`).then(setSlots);
  }, [f.service_id, f.professional_id, date]);

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const start = new Date(localToUtc(date, hhmmToMin(f.time), tz)).toISOString();
    api(`${base}/agendamentos`, "POST", { ...f, start }).then(onDone).catch((e: Error) => setError(e.message));
  };

  return (
    <form onSubmit={submit} className="grid">
      {error && <p role="alert" className="error full">{error}</p>}
      <label>Buscar cliente<input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="nome ou telefone" /></label>
      <label>Cliente
        <select required value={f.customer_id} onChange={set("customer_id")}>
          <option value="">Selecione…</option>
          {customers.map((c) => <option key={c.id} value={c.id}>{c.name} · {formatPhone(c.phone)}</option>)}
        </select>
      </label>
      <label>Serviço
        <select required value={f.service_id} onChange={set("service_id")}>
          <option value="">Selecione…</option>
          {services.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.duration_min} min)</option>)}
        </select>
      </label>
      <label>Profissional
        <select required value={f.professional_id} onChange={set("professional_id")}>
          <option value="">Selecione…</option>
          {profs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>
      {f.service_id && f.professional_id && (
        <div className="full">
          <div className="sub">Horários livres no expediente{slots.length ? "" : ": nenhum neste dia"}</div>
          <div className="chips">
            {slots.map((s) => (
              <button type="button" key={s.start} className={f.time === s.time ? "" : "ghost"} onClick={() => setF({ ...f, time: s.time })}>{s.time}</button>
            ))}
          </div>
        </div>
      )}
      <label>Horário (pode encaixar fora da lista)<input type="time" required value={f.time} onChange={set("time")} /></label>
      <div className="row full">
        <button>Agendar</button>
        <button type="button" className="ghost" onClick={onDone}>Cancelar</button>
      </div>
    </form>
  );
}
