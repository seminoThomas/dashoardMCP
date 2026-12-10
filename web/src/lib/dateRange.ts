import { MAX_ABSOLUTE_DAYS, dayNumber, isRealDay, validateAbsoluteRange } from "../../../server/src/dateRange";
import type { WidgetInput } from "./boardTypes";
import { roundedRange, type DateRange } from "./widgets";

export { MAX_ABSOLUTE_DAYS, isRealDay };
export type WidgetRange = WidgetInput["range"];
export type AbsoluteRange = Extract<WidgetRange, { kind: "absolute" }>;

const DAY_MS = 86_400_000;
const CDMX_OFFSET_H = 6;        // CDMX es UTC-6 fijo (sin horario de verano)

const dayString = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export const addDays = (day: string, n: number): string => dayString((dayNumber(day) + n) * DAY_MS);

/** "Hoy" calendario en CDMX (UTC-6). */
export const todayCdmx = (now: Date = new Date()): string => dayString(now.getTime() - CDMX_OFFSET_H * 3_600_000);

/** Desde = inicio del día `from` en CDMX; hasta = inicio del día siguiente a `to` (exclusivo). Determinista y cacheable. */
export function absoluteToRange(r: { from: string; to: string }): DateRange {
  return {
    from: new Date(dayNumber(r.from) * DAY_MS + CDMX_OFFSET_H * 3_600_000).toISOString(),
    to: new Date((dayNumber(r.to) + 1) * DAY_MS + CDMX_OFFSET_H * 3_600_000).toISOString(),
  };
}

export function defaultAbsoluteRange(now: Date = new Date()): AbsoluteRange {
  const to = todayCdmx(now);
  return { kind: "absolute", from: addDays(to, -6), to };
}

/** Mismo criterio que el servidor, más: «Hasta» no puede ser futura (hoy en CDMX). */
export function validateRange(range: WidgetRange, now: Date = new Date()): string | null {
  if (range.kind !== "absolute") return null;
  const msg = validateAbsoluteRange(range.from, range.to);
  if (msg) return msg;
  if (range.to > todayCdmx(now)) return "La fecha «Hasta» no puede ser futura.";
  return null;
}

/** min/max de los `<input type="date">`: ancho máximo 90 días inclusive y «Hasta» no mayor a hoy. */
export function dateInputBounds(r: { from: string; to: string }, now: Date = new Date()) {
  const today = todayCdmx(now);
  const span = MAX_ABSOLUTE_DAYS - 1;
  const toMax = isRealDay(r.from) ? [addDays(r.from, span), today].sort()[0] : today;
  return {
    from: { min: isRealDay(r.to) ? addDays(r.to, -span) : undefined, max: isRealDay(r.to) ? r.to : today },
    to: { min: isRealDay(r.from) ? r.from : undefined, max: toMax },
  };
}

export const RANGE_PRESETS: { value: string; label: string }[] = [
  { value: "1", label: "Últimas 24 h" }, { value: "7", label: "Últimos 7 días" }, { value: "30", label: "Últimos 30 días" },
  { value: "custom", label: "Personalizado…" },
];

/** Valor del select: un preset, "custom" (absoluto) o "custom-relative" (relativo guardado con otros días, p.ej. 14). */
export function rangeSelectValue(range: WidgetRange): string {
  if (range.kind === "absolute") return "custom";
  return RANGE_PRESETS.some((p) => p.value === String(range.days)) ? String(range.days) : "custom-relative";
}

export function rangeFromSelect(value: string, now: Date = new Date(), current?: WidgetRange): WidgetRange {
  if (value === "custom") return current?.kind === "absolute" ? current : defaultAbsoluteRange(now);
  return { kind: "relative", days: Number(value) };
}

const ddmmyyyy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

export function formatRangeLabel(range: WidgetRange): string {
  if (range.kind === "absolute") return `${ddmmyyyy(range.from)} – ${ddmmyyyy(range.to)}`;
  return range.days === 1 ? "Últimas 24 h" : `Últimos ${range.days} días`;
}

/** Rango concreto (ISO UTC) que se manda a las tools. */
export function resolveRange(range: WidgetRange, now: Date = new Date()): DateRange {
  return range.kind === "absolute" ? absoluteToRange(range) : roundedRange(range.days, now);
}
