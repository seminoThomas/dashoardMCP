import type { Warning } from "./join";

const keyOf = (x: Warning) => `${x.code}\u0000${x.source ?? ""}\u0000${x.message}`;

/** `warn` antes que `info`, conservando el orden relativo dentro de cada severidad. */
export const orderWarnings = (ws: Warning[]): Warning[] =>
  [...ws.filter((x) => x.severity === "warn"), ...ws.filter((x) => x.severity === "info")];

/**
 * Avisos de ejecución (`run.warnings`) que el gráfico NO dibuja ya: `run.warnings` incluye los de `model.warnings`
 * y `ChartView` ya los muestra, así que se descuentan (una vez por ocurrencia) y se quitan repetidos exactos.
 */
export function extraRunWarnings(run: { model: { warnings: Warning[] }; warnings: Warning[] }): Warning[] {
  const pending = new Map<string, number>();
  for (const m of run.model.warnings) pending.set(keyOf(m), (pending.get(keyOf(m)) ?? 0) + 1);
  const seen = new Set<string>();
  const out: Warning[] = [];
  for (const x of run.warnings) {
    const k = keyOf(x);
    const left = pending.get(k) ?? 0;
    if (left > 0) { pending.set(k, left - 1); continue; }
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(x);
  }
  return orderWarnings(out);
}
