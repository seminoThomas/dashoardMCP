// Formateo para humanos: las respuestas del MCP vienen en snake_case, en ms y con montos crudos.

import type { Unit } from "./rowSets";

const LABELS: Record<string, string> = {
  tasa_lead_a_registro_pct: "Tasa lead → registro",
  tasa_registro_a_cotizacion_pct: "Tasa registro → cotización",
  leads_registrados_hubspot: "Registrados en HubSpot",
  total_eventos: "Total de eventos",
  total_deals_en_pagina: "Deals",
  monto_total: "Monto total",
  tiempo_respuesta_promedio_ms: "Tiempo promedio",
  tareas_sin_fecha_completado: "Sin fecha de cierre",
  excluidos_sin_campo: "Excluidos sin dato",
  workflow_id: "ID del workflow de n8n",
};

export function humanizeKey(key: string): string {
  if (Object.hasOwn(LABELS, key)) return LABELS[key];
  const words = key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const num = (max: number) => new Intl.NumberFormat("es-MX", { maximumFractionDigits: max });

export function formatNumber(n: number): string {
  return num(1).format(n);
}

export function formatMoney(amount: number, currency = ""): string {
  const suffix = currency ? ` ${currency}` : "";
  const abs = Math.abs(amount);
  if (abs >= 1_000_000) return `$${num(2).format(amount / 1_000_000)} M${suffix}`;
  if (abs >= 1_000) return `$${num(1).format(amount / 1_000)} mil${suffix}`;
  return `$${num(2).format(amount)}${suffix}`;
}

export function formatDuration(ms: number): string {
  if (ms < 1_000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${num(1).format(ms / 1_000)} s`;
  if (ms < 3_600_000) return `${num(1).format(ms / 60_000)} min`;
  if (ms < 86_400_000) return `${num(1).format(ms / 3_600_000)} h`;
  const days = ms / 86_400_000;
  return `${num(1).format(days)} ${days === 1 ? "día" : "días"}`;
}

export function formatByUnit(value: number | null | undefined, unit?: Unit): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  switch (unit) {
    case "pct": return `${formatNumber(value)}%`;
    case "mxn": return formatMoney(value);
    case "ms": return formatDuration(value);
    case "s": return formatDuration(value * 1_000);
    case "h": return formatDuration(value * 3_600_000);
    default: return formatNumber(value);   // count / score / sin unidad
  }
}

export function formatValue(v: unknown, key = ""): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "boolean") return v ? "Sí" : "No";
  if (typeof v === "number") {
    if (key.endsWith("_pct")) return `${formatNumber(v)}%`;
    if (key.endsWith("_ms")) return formatDuration(v);
    return formatNumber(v);
  }
  if (typeof v === "string") return v;
  if (Array.isArray(v)) {
    if (v.length === 0) return "—";
    if (v.every((x) => typeof x !== "object" || x === null)) return v.map((x) => formatValue(x)).join(", ");
    return `${v.length} elementos`;
  }
  const entries = Object.entries(v as Record<string, unknown>);
  if (entries.length === 0) return "—";
  return entries.map(([k, x]) => `${k}: ${formatValue(x, k)}`).join(", ");
}
