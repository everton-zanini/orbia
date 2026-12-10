import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { api } from "./api";

type Me = { email: string; role: "platform" | "staff"; slug: string | null };

/** Mostra `children` só com sessão válida: admin da plataforma, ou equipe da empresa `slug`. */
export function RequireLogin({ slug, children }: { slug?: string; children: ReactNode }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const load = () => api<Me>("/auth/me").then(setMe).catch(() => setMe(null));
  useEffect(() => void load(), []);

  if (me === undefined) return <main className="wrap"><p>Carregando…</p></main>;
  const ok = me && (me.role === "platform" || (slug && me.slug === slug));
  if (!ok) return <Login slug={slug} other={me?.email} onDone={load} />;

  const logout = () => api("/auth/logout", "POST").finally(() => setMe(null));
  return (
    <>
      <div className="wrap userbar sub">{me.email} · <button className="link" onClick={logout}>Sair</button></div>
      {children}
    </>
  );
}

function Login({ slug, other, onDone }: { slug?: string; other?: string; onDone: () => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    api("/auth/login", "POST", { email, password, ...(slug ? { slug } : {}) })
      .then(onDone)
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false));
  };

  return (
    <main className="wrap narrow">
      <h1>{slug ? "Entrar no painel" : "Orbia · Plataforma"}</h1>
      <form className="card grid" onSubmit={submit}>
        {other && <p className="full sub">Você está conectado como {other}, sem acesso aqui.</p>}
        {error && <p role="alert" className="error full">{error}</p>}
        <label className="full">E-mail<input type="email" required autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="full">Senha<input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <div className="full"><button disabled={busy}>{busy ? "Entrando…" : "Entrar"}</button></div>
      </form>
    </main>
  );
}
