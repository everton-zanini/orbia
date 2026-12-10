export const todayIn = (tz: string, plusDays = 0) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(Date.now() + plusDays * 86_400_000);

export const dateIn = (iso: string, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));

export const timeIn = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export const dayLabel = (date: string) =>
  new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC", weekday: "short", day: "2-digit", month: "2-digit" }).format(new Date(`${date}T00:00:00Z`));

export const money = (cents: number | null) =>
  cents == null ? "" : (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const minToHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export const hhmmToMin = (s: string) => {
  const [h, m] = s.split(":").map(Number);
  return h * 60 + m;
};

export type Slot = { professional_id: string; professional_name: string; start: string; time: string };
export type Service = { id: string; name: string; duration_min: number; price_cents: number | null; active?: boolean };
export type Professional = { id: string; name: string; active?: boolean; hours?: { weekday: number; start_min: number; end_min: number }[] };
