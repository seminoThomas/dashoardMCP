// Humaniza los paths internos de validateWidget ("sources.0.tool") para mostrarlos en el editor.
import { humanizeKey } from "./format";
import type { WidgetInput } from "./boardTypes";

const TOP: Record<string, string> = {
  sources: "Fuentes", key: "Llave del cruce", range: "Rango", chart: "Tipo de gráfico", title: "Título", layout: "Ancho",
};
const SOURCE_FIELD: Record<string, string> = {
  tool: "Datos", rowSet: "Conjunto de filas", keyPath: "Columna llave", args: "Parámetros", unpivot: "Despivotar", alias: "Alias", measures: "Medidas",
};

/** Etiqueta humana de un path interno; null si no lo reconoce. Acepta `sources.0.tool` y `sources[0].tool`. */
export function issuePathLabel(path: string, widget?: Pick<WidgetInput, "sources">): string | null {
  const parts = path.replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
  if (parts.length === 0) return null;
  if (parts[0] !== "sources") return TOP[parts[0]] ?? null;
  if (parts.length === 1) return TOP.sources;
  const idx = Number(parts[1]);
  if (!Number.isInteger(idx) || idx < 0) return null;
  const alias = widget?.sources[idx]?.alias;
  const name = `Fuente ${alias ? alias.toUpperCase() : idx < 6 ? "ABCDEF"[idx] : idx + 1}`;
  if (parts.length === 2) return name;
  if (parts[2] === "measures" && parts.length >= 4) return `${name} · Medida ${Number(parts[3]) + 1}`;
  const field = SOURCE_FIELD[parts[2]];
  return field ? `${name} · ${field}` : name;
}

/** "Fuentes: El widget necesita al menos una fuente." Si no reconoce el path, deja solo el mensaje. */
export function formatIssue(issue: { path: string; message: string }, widget?: Pick<WidgetInput, "sources">): string {
  const label = issuePathLabel(issue.path, widget);
  return label ? `${label}: ${issue.message}` : issue.message;
}

/** Nombre para mostrar de una dimensión; el valor interno ("metrica") no cambia. */
export function dimensionLabel(name: string): string {
  return name === "metrica" ? "Nombre de la métrica" : humanizeKey(name);
}
