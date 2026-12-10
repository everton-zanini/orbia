import { type FormEvent, useEffect, useState } from "react";
import { api } from "./api";

type Customer = { id: string; name: string; phone: string; email: string | null; notes: string | null };
type Draft = { id?: string; name: string; phone: string; email: string; notes: string };

const EMPTY: Draft = { name: "", phone: "", email: "", notes: "" };

export const formatPhone = (p: string) => {
  const d = p.startsWith("55") && p.length > 11 ? p.slice(2) : p;
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
    : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : p;
};

export function Customers({ slug }: { slug: string }) {
  const base = `/t/${encodeURIComponent(slug)}/clientes`;
  const [list, setList] = useState<Customer[]>([]);
  const [q, setQ] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");

  const load = () => api<Customer[]>(`${base}?q=${encodeURIComponent(q)}`).then(setList).catch((e: Error) => setError(e.message));

  useEffect(() => {
    const t = setTimeout(load, 250); // debounce da busca
    return () => clearTimeout(t);
  }, [q]);

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const { id, ...body } = draft;
    (id ? api(`${base}/${id}`, "PATCH", body) : api(base, "POST", body))
      .then(() => (setDraft(null), setError(""), load()))
      .catch((e: Error) => setError(e.message));
  };

  const remove = (c: Customer) => {
    if (confirm(`Excluir ${c.name}?`)) api(`${base}/${c.id}`, "DELETE").then(load).catch((e: Error) => setError(e.message));
  };

  const field = (k: keyof Omit<Draft, "id">) => ({
    value: draft?.[k] ?? "",
    onChange: (e: { target: { value: string } }) => setDraft((d) => d && { ...d, [k]: e.target.value }),
  });

  return (
    <section className="card">
      <div className="row between">
        <h2>Clientes</h2>
        {!draft && <button onClick={() => setDraft(EMPTY)}>Novo cliente</button>}
      </div>
      {error && <p role="alert" className="error">{error}</p>}

      {draft && (
        <form onSubmit={save} className="grid">
          <label>Nome<input required maxLength={120} autoFocus {...field("name")} /></label>
          <label>Telefone (com DDD)<input required type="tel" inputMode="tel" placeholder="(11) 98888-7777" {...field("phone")} /></label>
          <label>E-mail<input type="email" maxLength={200} {...field("email")} /></label>
          <label className="full">Observações<textarea maxLength={1000} rows={2} {...field("notes")} /></label>
          <div className="row full">
            <button>{draft.id ? "Salvar" : "Cadastrar"}</button>
            <button type="button" className="ghost" onClick={() => (setDraft(null), setError(""))}>Cancelar</button>
          </div>
        </form>
      )}

      <input type="search" aria-label="Buscar cliente" placeholder="Buscar por nome ou telefone" value={q} onChange={(e) => setQ(e.target.value)} className="search" />

      <ul className="list">
        {list.map((c) => (
          <li key={c.id}>
            <div>
              <strong>{c.name}</strong>
              <div className="sub">{formatPhone(c.phone)}{c.email && ` · ${c.email}`}</div>
              {c.notes && <div className="sub">{c.notes}</div>}
            </div>
            <div className="actions">
              <button className="ghost" onClick={() => setDraft({ id: c.id, name: c.name, phone: c.phone, email: c.email ?? "", notes: c.notes ?? "" })}>Editar</button>
              <button className="danger" onClick={() => remove(c)}>Excluir</button>
            </div>
          </li>
        ))}
        {!list.length && <li className="sub">{q ? "Nenhum cliente encontrado." : "Nenhum cliente cadastrado."}</li>}
      </ul>
    </section>
  );
}
