import { useEffect, useState } from "react";

type PromptEvent = Event & { prompt: () => Promise<void> };

/** Botão "Instalar app": aparece só quando o navegador oferece instalação (Chrome/Edge/Android). */
export function InstallButton() {
  const [evt, setEvt] = useState<PromptEvent | null>(null);
  useEffect(() => {
    const on = (e: Event) => (e.preventDefault(), setEvt(e as PromptEvent));
    const off = () => setEvt(null);
    addEventListener("beforeinstallprompt", on);
    addEventListener("appinstalled", off);
    return () => (removeEventListener("beforeinstallprompt", on), removeEventListener("appinstalled", off));
  }, []);
  if (!evt) return null;
  return <button className="ghost" onClick={() => evt.prompt().then(() => setEvt(null))}>Instalar app</button>;
}
