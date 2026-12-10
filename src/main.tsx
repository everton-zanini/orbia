import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AdminPage } from "./admin";
import { RequireLogin } from "./session";
import { TenantPage } from "./tenant";
import "./styles.css";

// Rotas: /admin | /:slug | /:slug/painel. Sem router: só 3 telas.
const [first, second] = location.pathname.split("/").filter(Boolean);
const panel = second === "painel";

if (first && first !== "admin") {
  // Manifest da empresa: cliente e painel viram apps separados (escopos /:slug/ e /:slug/painel/).
  const link = document.createElement("link");
  link.rel = "manifest";
  link.href = `/api/t/${encodeURIComponent(first)}/${panel ? "painel" : "manifest"}.webmanifest`;
  document.head.appendChild(link);
  document.title = panel ? "Painel" : "Agendar";
}

// Só em produção: em dev o SW atrapalharia o hot reload.
if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");

function App() {
  if (!first) return <main className="wrap"><h1>Orbia</h1><p><a href="/admin">Painel da plataforma</a></p></main>;
  if (first === "admin") return <RequireLogin><AdminPage /></RequireLogin>;
  if (panel) return <RequireLogin slug={first}><TenantPage slug={first} panel /></RequireLogin>;
  return <TenantPage slug={first} panel={false} />;
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
