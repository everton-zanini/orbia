import { type FormEvent, Fragment, useEffect, useState } from "react";
import { api } from "./api";

type Module = { key: string; name: string; requires: string[] };
type Tenant = { id: string; slug: string; name: string; timezone: string; active: boolean; modules: string[] };

const toSlug = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

export function AdminPage() {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [modules, setModules] = useState<Module[]>([]);
  const [error, setError] = useState("");
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [usersOf, setUsersOf] = useState<string | null>(null);

  const load = () => api<Tenant[]>("/admin/tenants").then(setTenants);
  const run = (p: Promise<unknown>) => p.then(() => (setError(""), load())).catch((e: Error) => setError(e.message));

  useEffect(() => {
    api<Module[]>("/admin/modules").then(setModules);
    load();
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    run(api("/admin/tenants", "POST", { name, slug }).then(() => (setName(""), setSlug(""), setSlugTouched(false))));
  };

  const remove = (t: Tenant) => {
    const typed = prompt(`Remover "${t.name}" apaga TODOS os dados da empresa e não pode ser desfeito.\nPara reverter depois, prefira Inativar.\n\nDigite o slug "${t.slug}" para confirmar:`);
    if (typed !== null) run(api(`/admin/tenants/${t.id}`, "DELETE", { confirm: typed }));
  };

  return (
    <main className="wrap">
      <h1>Empresas</h1>
      {error && <p role="alert" className="error">{error}</p>}

      <form onSubmit={submit} className="card row">
        <label>Nome<input required value={name} onChange={(e) => { setName(e.target.value); if (!slugTouched) setSlug(toSlug(e.target.value)); }} /></label>
        <label>Slug<input required value={slug} pattern="[a-z0-9-]{3,40}" onChange={(e) => { setSlug(e.target.value); setSlugTouched(true); }} /></label>
        <button>Criar empresa</button>
      </form>

      <table>
        <thead>
          <tr><th>Empresa</th><th>Status</th>{modules.map((m) => <th key={m.key}>{m.name}</th>)}<th /></tr>
        </thead>
        <tbody>
          {tenants.map((t) => (
            <Fragment key={t.id}>
            <tr className={t.active ? "" : "muted"}>
              <td>{t.name}<br /><a href={`/${t.slug}`}>/{t.slug}</a> · <a href={`/${t.slug}/painel`}>painel</a></td>
              <td>{t.active ? "Ativa" : "Inativa"}</td>
              {modules.map((m) => (
                <td key={m.key}>
                  <input type="checkbox" aria-label={`${m.name} para ${t.name}`} checked={t.modules.includes(m.key)}
                    onChange={(e) => run(api(`/admin/tenants/${t.id}/modules/${m.key}`, "PUT", { enabled: e.target.checked }))} />
                </td>
              ))}
              <td className="actions">
                <button className="ghost" onClick={() => setUsersOf(usersOf === t.id ? null : t.id)}>Acessos</button>
                <button onClick={() => run(api(`/admin/tenants/${t.id}`, "PATCH", { active: !t.active }))}>{t.active ? "Inativar" : "Ativar"}</button>
                <button className="danger" onClick={() => remove(t)}>Remover</button>
              </td>
            </tr>
            {usersOf === t.id && (
              <tr className="subrow"><td colSpan={modules.length + 3}><TenantUsers tenant={t} /></td></tr>
            )}
            </Fragment>
          ))}
          {!tenants.length && <tr><td colSpan={modules.length + 3}>Nenhuma empresa ainda.</td></tr>}
        </tbody>
      </table>
    </main>
  );
}

type StaffUser = { id: string; email: string };

/** Logins da equipe de uma empresa (entram em /:slug/painel). */
function TenantUsers({ tenant }: { tenant: Tenant }) {
  const base = `/admin/tenants/${tenant.id}/users`;
  const [users, setUsers] = useState<StaffUser[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const load = () => api<StaffUser[]>(base).then(setUsers);
  const run = (p: Promise<unknown>) => p.then(() => (setError(""), load())).catch((e: Error) => setError(e.message));
  useEffect(() => void load(), []);

  const add = (e: FormEvent) => {
    e.preventDefault();
    run(api(base, "POST", { email, password }).then(() => (setEmail(""), setPassword(""))));
  };
  const resetPassword = (u: StaffUser) => {
    const p = prompt(`Nova senha para ${u.email} (mínimo 8 caracteres):`);
    if (p) run(api(`${base}/${u.id}/password`, "PUT", { password: p }));
  };

  return (
    <div>
      <strong>Acessos ao painel de {tenant.name}</strong>
      {error && <p role="alert" className="error">{error}</p>}
      <ul className="list">
        {users.map((u) => (
          <li key={u.id}>
            {u.email}
            <div className="actions">
              <button className="ghost" onClick={() => resetPassword(u)}>Trocar senha</button>
              <button className="danger" onClick={() => confirm(`Remover acesso de ${u.email}?`) && run(api(`${base}/${u.id}`, "DELETE"))}>Remover</button>
            </div>
          </li>
        ))}
        {!users.length && <li className="sub">Nenhum acesso criado.</li>}
      </ul>
      <form onSubmit={add} className="row" style={{ marginTop: 12 }}>
        <label>E-mail<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>Senha inicial<input type="password" required minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button>Criar acesso</button>
      </form>
    </div>
  );
}
