export type Grain = "hour" | "day" | "week";
const RE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}))?/;
const DAY = 86_400_000;
const pad = (n: number, w = 2) => String(n).padStart(w, "0");
const ymd = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
function validDate(y: number, m: number, d: number): boolean {
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
export const grainRank = (g: Grain): number => ({ hour: 0, day: 1, week: 2 })[g];
export const isFinerThan = (requested: Grain, source: Grain | undefined): boolean => source !== undefined && grainRank(requested) < grainRank(source);

/** Reloj local del STRING (ignora offset y Z; sin Date zonal). hour→"YYYY-MM-DDTHH"; day→"YYYY-MM-DD"; week→lunes. */
export function bucketTime(value: unknown, grain: Grain): string | null {
  if (typeof value !== "string") return null;
  const m = RE.exec(value.trim());
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3], h = m[4] !== undefined ? +m[4] : null;
  if (!validDate(y, mo, d) || (h !== null && h > 23)) return null;
  if (grain === "hour") return h === null ? null : `${ymd(y, mo, d)}T${pad(h)}`;
  if (grain === "day") return ymd(y, mo, d);
  const t = Date.UTC(y, mo - 1, d);
  const monday = new Date(t - ((new Date(t).getUTCDay() + 6) % 7) * DAY);
  return ymd(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate());
}
