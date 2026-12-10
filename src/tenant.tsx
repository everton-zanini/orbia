import { useEffect, useState } from "react";
import { Agenda } from "./agenda";
import { api } from "./api";
import { Booking } from "./booking";
import { Customers } from "./customers";
import { InstallButton } from "./install";
import { Setup } from "./setup";

type TenantInfo = { slug: string; name: string; timezone: string; modules: string[] };

export function TenantPage({ slug, panel }: { slug: string; panel: boolean }) {
  const [tenant, setTenant] = useState<TenantInfo | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("");

  useEffect(() => {
    api<TenantInfo>(`/t/${encodeURIComponent(slug)}`).then(setTenant).catch((e: Error) => setError(e.message));
  }, [slug]);

  if (error) return <main className="wrap"><h1>Indisponível</h1><p>{error}</p></main>;
  if (!tenant) return <main className="wrap"><p>Carregando…</p></main>;

  const has = (m: string) => tenant.modules.includes(m);

  if (!panel)
    return (
      <main className="wrap narrow">
        <header className="row between"><h1>{tenant.name}</h1><InstallButton /></header>
        {has("agendamento") ? <Booking slug={tenant.slug} tz={tenant.timezone} /> : <p className="card">Esta empresa não oferece agendamento online.</p>}
      </main>
    );

  const tabs = [
    has("agendamento") && ["agenda", "Agenda"],
    has("clientes") && ["clientes", "Clientes"],
    has("agendamento") && ["equipe", "Equipe e serviços"],
  ].filter(Boolean) as [string, string][];
  const current = tabs.some(([k]) => k === tab) ? tab : tabs[0]?.[0];

  return (
    <main className="wrap">
      <header className="row between"><h1>{tenant.name}</h1><InstallButton /></header>
      {tabs.length > 1 && (
        <nav className="tabs" role="tablist">
          {tabs.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={current === k} className={current === k ? "" : "ghost"} onClick={() => setTab(k)}>{label}</button>
          ))}
        </nav>
      )}
      {current === "agenda" && <Agenda slug={tenant.slug} tz={tenant.timezone} />}
      {current === "clientes" && <Customers slug={tenant.slug} />}
      {current === "equipe" && <Setup slug={tenant.slug} />}
      {!tabs.length && <p className="card">Nenhum módulo contratado.</p>}
    </main>
  );
}
