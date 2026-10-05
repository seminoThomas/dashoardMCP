import type { Unit } from "./rowSets";
import { fillBucketRange, type Grain } from "./timeBuckets";

export const NO_DATA_KEY = "(sin dato)";
export type WarningCode =
  | "source_no_dimension" | "partial_sample" | "no_overlap" | "tz_mismatch" | "utc_bucket_shift"
  | "mixed_units" | "non_additive_agg" | "approx_agg" | "finer_than_source" | "dropped_no_key"
  | "source_failed" | "source_stub" | "source_empty" | "truncated_keys" | "others_grouped"
  | "pie_first_series_only" | "bucket_span_too_large" | "pii_dimension";
export type Warning = { code: WarningCode; severity: "info" | "warn"; message: string; source?: string; detail?: Record<string, unknown> };
export type SeriesMeta = { key: string; alias: string; path: string; label: string; unit?: Unit; additive: boolean; approx?: boolean };
export type JoinInput = {
  alias: string; hasKey: boolean; keys: string[];
  values: Map<string, Record<string, number | null>>;
  series: SeriesMeta[]; tz?: "utc" | "cdmx"; partial: boolean;
};
export type JoinedRow = { key: string; values: Record<string, number | null> };
export type JoinedTable = {
  keyKind: "time" | "dimension"; keyLabel: string; grain?: Grain;
  rows: JoinedRow[]; series: SeriesMeta[]; warnings: Warning[];
};
export type JoinOpts = { keyKind: "time" | "dimension"; keyLabel: string; grain?: Grain; fillGaps?: boolean; maxGapBuckets?: number };

function sortByFirstSeries(keys: string[], inputs: JoinInput[]): string[] {
  const first = inputs.flatMap((i) => i.series.map((s) => ({ i, s })))
    .find(({ i, s }) => i.keys.some((k) => typeof i.values.get(k)?.[s.path] === "number"));
  const val = (k: string): number | null => { const v = first?.i.values.get(k)?.[first.s.path]; return typeof v === "number" ? v : null; };
  return [...keys].sort((a, b) => {
    const va = val(a), vb = val(b);
    if (va === null && vb === null) return a.localeCompare(b, "es");
    if (va === null) return 1;
    if (vb === null) return -1;
    return vb - va || a.localeCompare(b, "es");
  });
}

export function outerJoin(inputs: JoinInput[], opts: JoinOpts): JoinedTable {
  const warnings: Warning[] = [];
  const withKey = inputs.filter((i) => i.hasKey);
  const series = inputs.flatMap((i) => i.series);
  const order: string[] = [];
  const seen = new Set<string>();
  for (const i of withKey) for (const k of i.keys) if (!seen.has(k)) { seen.add(k); order.push(k); }
  let keys = order;
  if (opts.keyKind === "time") {
    keys = [...order].sort();                                  // lexicográfico = cronológico para un mismo grano
    if ((opts.fillGaps ?? true) && opts.grain && keys.length >= 2) {
      const filled = fillBucketRange(keys[0], keys[keys.length - 1], opts.grain, opts.maxGapBuckets ?? 400);
      if (filled) keys = filled;
      else warnings.push({ code: "bucket_span_too_large", severity: "info", message: "El rango tiene demasiados intervalos: se omitió el relleno de huecos" });
    }
  } else keys = sortByFirstSeries(order, withKey);
  const rows: JoinedRow[] = keys.map((key) => {
    const values: Record<string, number | null> = {};
    for (const inp of inputs) {
      const g = inp.hasKey ? inp.values.get(key) : undefined;
      for (const s of inp.series) values[s.key] = g?.[s.path] ?? null;      // `??` conserva 0; ausente → null (NUNCA 0)
    }
    return { key, values };
  });
  const push = (code: WarningCode, severity: Warning["severity"], message: string, source?: string) =>
    warnings.push({ code, severity, message, ...(source ? { source } : {}) });
  for (const i of inputs) if (!i.hasKey) push("source_no_dimension", "warn", `La fuente ${i.alias} no tiene la dimensión "${opts.keyLabel}": no aporta datos al cruce.`, i.alias);
  for (const i of inputs) if (i.partial) push("partial_sample", "warn", `La fuente ${i.alias} devolvió una muestra parcial: los números pueden estar incompletos.`, i.alias);
  const withKeys = withKey.filter((i) => i.keys.length > 0);
  if (withKeys.length >= 2) {
    const inter = withKeys.map((i) => new Set(i.keys)).reduce((a, b) => new Set([...a].filter((x) => b.has(x))));
    if (inter.size === 0) push("no_overlap", "warn", `Las fuentes no tienen ${opts.keyKind === "time" ? "ningún intervalo" : "ninguna categoría"} en común.`);
  }
  if (opts.keyKind === "time" && new Set(withKey.map((i) => i.tz ?? "cdmx")).size > 1)
    push("tz_mismatch", "warn", "Las fuentes usan husos distintos (UTC y CDMX): los días pueden estar desfasados hasta 6 h.");
  const units = [...new Set(series.map((s) => s.unit).filter((u): u is Unit => !!u))];
  if (units.length === 2) push("mixed_units", "info", `Las series usan unidades distintas (${units[0]} y ${units[1]}): se dibujan en ejes separados.`);
  if (units.length >= 3) push("mixed_units", "warn", `Hay más de dos unidades distintas (${units.join(", ")}): solo se dibujan dos ejes.`);
  for (const s of series) if (s.approx && !s.additive) push("approx_agg", "info", `La serie "${s.label}" es un promedio simple de tasas/percentiles: es aproximada.`, s.alias);
  const sorted = [...warnings.filter((x) => x.severity === "warn"), ...warnings.filter((x) => x.severity === "info")];
  return { keyKind: opts.keyKind, keyLabel: opts.keyLabel, ...(opts.grain ? { grain: opts.grain } : {}), rows, series, warnings: sorted };
}
