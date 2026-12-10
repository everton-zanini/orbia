import { type FormEvent, useEffect, useState } from "react";
import { api } from "./api";
import { type Professional, type Service, type Slot, dateIn, dayLabel, money, timeIn, todayIn } from "./format";

const DAYS_AHEAD = 14;
const SAVED = "orbia:cliente"; // lembra nome/telefone neste aparelho

type Done = { professional: string; service: string; start: string };

export function Booking({ slug, tz }: { slug: string; tz: string }) {
  const base = `/t/${encodeURIComponent(slug)}/agendar`;
  const [catalog, setCatalog] = useState<{ services: Service[]; professionals: Professional[] } | null>(null);
  const [service, setService] = useState<Service | null>(null);
  const [prof, setProf] = useState(""); // "" = qualquer profissional
  const [date, setDate] = useState(todayIn(tz));
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [who, setWho] = useState<{ name: string; phone: string }>(() => JSON.parse(localStorage.getItem(SAVED) ?? '{"name":"","phone":""}'));
  const [done, setDone] = useState<Done | null>(null);
  const [error, setError] = useState("");

  useEffect(() => void api<typeof catalog>(`${base}/catalogo`).then(setCatalog).catch((e: Error) => setError(e.message)), []);

  const loadSlots = () => {
    setSlot(null);
    setSlots(null);
    if (service)
      api<Slot[]>(`${base}/disponibilidade?date=${date}&service_id=${service.id}${prof ? `&professional_id=${prof}` : ""}`)
        .then(setSlots)
        .catch((e: Error) => setError(e.message));
  };
  useEffect(loadSlots, [service, prof, date]);

  // "Qualquer profissional": um botão por horário, com o primeiro profissional livre.
  const shown = prof ? slots : slots?.filter((s, i, all) => all.findIndex((x) => x.start === s.start) === i);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!slot || !service) return;
    localStorage.setItem(SAVED, JSON.stringify(who));
    api<Done>(base, "POST", { ...who, service_id: service.id, professional_id: slot.professional_id, start: slot.start })
      .then((d) => (setDone(d), setError("")))
      .catch((e: Error & { status?: number }) => {
        setError(e.status === 409 ? "Esse horário acabou de ser ocupado. Escolha outro." : e.message);
        if (e.status === 409) loadSlots();
      });
  };

  if (done)
    return (
      <section className="card">
        <h2>Agendado!</h2>
        <p>{done.service} com {done.professional}</p>
        <p><strong>{dayLabel(dateIn(done.start, tz))} às {timeIn(done.start, tz)}</strong></p>
        <p className="sub">Para cancelar ou remarcar, fale com o salão.</p>
        <button className="ghost" onClick={() => (setDone(null), setService(null), setSlot(null))}>Novo agendamento</button>
      </section>
    );

  if (!catalog) return <p>{error || "Carregando…"}</p>;
  if (!catalog.services.length || !catalog.professionals.length) return <p className="card">Agendamento online ainda não disponível.</p>;

  return (
    <>
      {error && <p role="alert" className="error">{error}</p>}
      <section className="card">
        <h2>1. Serviço</h2>
        <div className="chips">
          {catalog.services.map((s) => (
            <button key={s.id} className={service?.id === s.id ? "" : "ghost"} onClick={() => setService(s)}>
              {s.name} · {s.duration_min} min {money(s.price_cents) && `· ${money(s.price_cents)}`}
            </button>
          ))}
        </div>
      </section>

      {service && (
        <section className="card">
          <h2>2. Profissional e dia</h2>
          <div className="chips">
            <button className={prof === "" ? "" : "ghost"} onClick={() => setProf("")}>Qualquer</button>
            {catalog.professionals.map((p) => (
              <button key={p.id} className={prof === p.id ? "" : "ghost"} onClick={() => setProf(p.id)}>{p.name}</button>
            ))}
          </div>
          <div className="chips scroll">
            {Array.from({ length: DAYS_AHEAD }, (_, i) => todayIn(tz, i)).map((d) => (
              <button key={d} className={date === d ? "" : "ghost"} onClick={() => setDate(d)}>{dayLabel(d)}</button>
            ))}
          </div>
          <h2 style={{ marginTop: 16 }}>3. Horário</h2>
          {!shown ? <p className="sub">Carregando…</p> : !shown.length ? <p className="sub">Sem horários neste dia.</p> : (
            <div className="chips">
              {shown.map((s) => (
                <button key={s.start + s.professional_id} className={slot?.start === s.start ? "" : "ghost"} onClick={() => setSlot(s)}>
                  {s.time}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {slot && service && (
        <form className="card grid" onSubmit={submit}>
          <h2 className="full">4. Seus dados</h2>
          <p className="full sub">{service.name} · {dayLabel(date)} às {slot.time} com {slot.professional_name}</p>
          <label>Nome<input required maxLength={120} autoComplete="name" value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} /></label>
          <label>Telefone (com DDD)<input required type="tel" autoComplete="tel" inputMode="tel" placeholder="(11) 98888-7777" value={who.phone} onChange={(e) => setWho({ ...who, phone: e.target.value })} /></label>
          <div className="full"><button>Confirmar agendamento</button></div>
        </form>
      )}
    </>
  );
}
