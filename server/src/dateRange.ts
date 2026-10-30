// Validación pura de rangos de fechas absolutos (AAAA-MM-DD). Compartida con la SPA: sin dependencias de Node.
export const MAX_ABSOLUTE_DAYS = 90;

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

/** Fecha de calendario real (rechaza 2026-02-31, meses 13, formatos sueltos). */
export function isRealDay(s: string): boolean {
  const m = DAY_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}

/** Número de día (días desde epoch, UTC) de una fecha ya validada. */
export function dayNumber(s: string): number {
  const m = DAY_RE.exec(s)!;
  return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS);
}

/** Devuelve el mensaje de error (español) o null si el rango es válido. Ancho máximo inclusive. */
export function validateAbsoluteRange(from: string, to: string): string | null {
  if (!isRealDay(from)) return "La fecha «Desde» no es válida. Usá el formato AAAA-MM-DD.";
  if (!isRealDay(to)) return "La fecha «Hasta» no es válida. Usá el formato AAAA-MM-DD.";
  const width = dayNumber(to) - dayNumber(from) + 1;
  if (width < 1) return "La fecha «Desde» no puede ser posterior a «Hasta».";
  if (width > MAX_ABSOLUTE_DAYS) return `El rango no puede superar ${MAX_ABSOLUTE_DAYS} días.`;
  return null;
}
