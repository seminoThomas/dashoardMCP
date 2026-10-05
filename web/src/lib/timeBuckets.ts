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

const MONTH_DAY = (date: string) => { const [, m, d] = date.split("-"); return `${d}/${m}`; };
export function formatBucket(bucket: string, grain: Grain): string {
  const [date, hh] = bucket.split("T");
  const base = MONTH_DAY(date);
  return grain === "hour" ? `${base} ${hh}:00` : grain === "week" ? `Sem ${base}` : base;
}
export function nextBucket(key: string, grain: Grain): string {
  const [date, hh] = key.split("T");
  const [y, m, d] = date.split("-").map(Number);
  if (grain === "hour") {
    const h = Number(hh) + 1;
    if (h < 24) return `${date}T${pad(h)}`;
    const t = new Date(Date.UTC(y, m - 1, d) + DAY);
    return `${ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())}T00`;
  }
  const t = new Date(Date.UTC(y, m - 1, d) + (grain === "week" ? 7 : 1) * DAY);
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate());
}
/** Todas las llaves entre first y last (inclusive) o null si superan `max` (no se rellena). */
export function fillBucketRange(first: string, last: string, grain: Grain, max: number): string[] | null {
  const out: string[] = [];
  for (let k = first; k <= last; k = nextBucket(k, grain)) { out.push(k); if (out.length > max) return null; }
  return out;
}
