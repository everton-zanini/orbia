// Conversão hora local da empresa ↔ UTC só com Intl (sem dependência).

/** Diferença local − UTC (ms) no fuso `tz`, no instante dado. */
function offsetMs(instant: number, tz: string): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(instant)
      .map((x) => [x.type, x.value]),
  );
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return asUtc - Math.floor(instant / 1000) * 1000;
}

/** Data local (YYYY-MM-DD) + minutos desde 00:00 no fuso → instante UTC (ms). */
export function localToUtc(date: string, minutes: number, tz: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const wall = Date.UTC(y, m - 1, d, 0, minutes);
  const guess = wall - offsetMs(wall, tz);
  return wall - offsetMs(guess, tz); // 2ª passada acerta dias com troca de horário de verão
}

/** Instante UTC → data local, minutos desde 00:00 e dia da semana (0 = domingo). */
export function utcToLocal(instant: number, tz: string) {
  const local = new Date(instant + offsetMs(instant, tz));
  return {
    date: local.toISOString().slice(0, 10),
    minutes: local.getUTCHours() * 60 + local.getUTCMinutes(),
    weekday: local.getUTCDay(),
  };
}

export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export const isDate = (s: unknown): s is string =>
  typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/** Data local de hoje + n dias no fuso. */
export const localDate = (tz: string, plusDays = 0) => utcToLocal(Date.now() + plusDays * 86_400_000, tz).date;
