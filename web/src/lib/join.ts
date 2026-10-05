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
  // (avisos de la regla 5: se implementan en L3-14)
  return { keyKind: opts.keyKind, keyLabel: opts.keyLabel, ...(opts.grain ? { grain: opts.grain } : {}), rows, series, warnings };
}
