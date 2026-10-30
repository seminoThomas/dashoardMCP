// Textos de ayuda del constructor de widgets: lenguaje de negocio, voseo rioplatense, 1-2 frases con ejemplos.
import type { AggName, ChartType, GrainName } from "./boardTypes";

export type FieldHelp = { label: string; hint: string };

export const FIELD_HELP: Record<string, FieldHelp> = {
  "section.general": { label: "General", hint: "El nombre del widget y cómo se ve en el tablero." },
  "section.key": { label: "Llave del cruce", hint: "Es lo que une tus fuentes en un mismo gráfico: o bien el tiempo, o bien una categoría." },
  "section.sources": { label: "Fuentes", hint: "De dónde salen los datos. Podés combinar hasta 6 fuentes en un mismo gráfico." },

  "widget.title": { label: "Título", hint: "El nombre que se ve arriba del gráfico. Por ejemplo: «Derivaciones a humano por semana»." },
  "widget.chart": { label: "Tipo de gráfico", hint: "Cómo se dibujan los datos. Elegí según lo que quieras mostrar: comparar, ver una evolución, repartir un total o leer cifras exactas." },
  "widget.range": { label: "Rango", hint: "Qué período de datos se consulta. Los períodos fijos (últimos 7 días) se actualizan solos; «Personalizado» queda clavado en las fechas que elijas." },
  "widget.rangeFrom": { label: "Desde", hint: "Primer día que se incluye, en hora de la Ciudad de México." },
  "widget.rangeTo": { label: "Hasta", hint: "Último día que se incluye (entra completo). No puede ser posterior a hoy ni superar 90 días desde la fecha «Desde»." },
  "widget.span": { label: "Ancho", hint: "Doble ocupa dos columnas del tablero; sirve para gráficos con muchas barras o puntos." },

  "key.kind": { label: "Cruce por", hint: "Es lo que une tus fuentes. Con Tiempo, se alinean por día, hora o semana; con Dimensión, por una categoría (p.ej. etapa o intención)." },
  "key.grain": { label: "Grano", hint: "Qué tan fino es el corte de tiempo: cada hora, cada día o cada semana." },
  "key.by": { label: "Dimensión", hint: "La categoría que une las fuentes. Por ejemplo, «etapa» muestra una barra por cada etapa del embudo." },

  "source.tool": { label: "Datos de la fuente", hint: "Elegí qué información querés traer. Podés buscar por nombre (p.ej. «negocios») o por área; el nombre técnico aparece al pasar el mouse." },
  "source.search": { label: "Buscar", hint: "Escribí una palabra, como «derivación» o «cotización», para acotar la lista." },
  "source.rowSet": { label: "Conjunto de filas", hint: "Algunas fuentes traen más de una tabla (p.ej. «por día» o «por motivo»). Elegí cuál querés graficar." },
  "source.keyPath": { label: "Columna llave", hint: "La columna que se cruza con las otras fuentes (la fecha o la categoría). En «Automática» el dashboard elige la más adecuada." },
  "source.unpivot": { label: "Despivotar medidas", hint: "Convierte cada medida en una barra o categoría propia, en lugar de una serie por fecha. Sirve para resúmenes con varios totales." },
  "source.measures": { label: "Medidas", hint: "Los números que se grafican, por ejemplo «tasa de derivación» o «cantidad de sesiones». Agregá al menos una." },
  "source.measureColumn": { label: "Columna", hint: "El dato que se mide. «Filas (*)» cuenta cuántos registros hay." },
  "source.measureAgg": { label: "Cómo se calcula", hint: "Cómo se junta ese dato cuando hay varias filas en el mismo día o categoría: sumarlo, promediarlo, contarlo…" },
  "source.measureLabel": { label: "Etiqueta", hint: "Nombre que se ve en el gráfico y la leyenda. Si lo dejás vacío se usa el nombre de la columna." },
  "source.args": { label: "Parámetros", hint: "Filtros propios de estos datos, como un motivo o un identificador. Los marcados con * son obligatorios. El rango de fechas se define arriba, no acá." },
};

export const helpId = (field: string, suffix?: string): string => `help-${field.replace(/\./g, "-")}${suffix ? `-${suffix}` : ""}`;

export const CHART_OPTIONS: { value: ChartType; label: string; hint: string }[] = [
  { value: "bar", label: "Barras", hint: "Ideal para comparar categorías o períodos entre sí." },
  { value: "line", label: "Líneas", hint: "Ideal para ver cómo evoluciona algo en el tiempo." },
  { value: "pie", label: "Torta", hint: "Ideal para ver cómo se reparte un total entre pocas categorías." },
  { value: "table", label: "Tabla", hint: "Ideal para leer los números exactos o muchas columnas." },
];
export const chartLabel = (c: ChartType): string => CHART_OPTIONS.find((o) => o.value === c)?.label ?? c;

export const AGG_OPTIONS: { value: AggName; label: string; hint: string }[] = [
  { value: "sum", label: "Suma", hint: "Suma todos los valores." },
  { value: "avg", label: "Promedio", hint: "Promedia los valores." },
  { value: "count", label: "Cantidad", hint: "Cuenta cuántas filas hay." },
  { value: "min", label: "Mínimo", hint: "Toma el valor más chico." },
  { value: "max", label: "Máximo", hint: "Toma el valor más grande." },
  { value: "count_distinct", label: "Valores distintos", hint: "Cuenta cuántos valores diferentes hay (sin repetir)." },
];
export const aggLabel = (a: AggName): string => AGG_OPTIONS.find((o) => o.value === a)?.label ?? a;

export const GRAIN_OPTIONS: { value: GrainName; label: string }[] = [
  { value: "hour", label: "Hora" }, { value: "day", label: "Día" }, { value: "week", label: "Semana" },
];
export const KEY_KIND_OPTIONS: { value: "time" | "dimension"; label: string }[] = [
  { value: "time", label: "Tiempo" }, { value: "dimension", label: "Dimensión" },
];
export const SPAN_OPTIONS: { value: 1 | 2; label: string }[] = [
  { value: 1, label: "Normal" }, { value: 2, label: "Doble" },
];

export const INTRO_TITLE = "¿Cómo se arma un widget?";
export const INTRO_STEPS: string[] = [
  "1. Elegí de dónde salen los datos (Fuentes).",
  "2. Elegí cómo se cruzan (Llave del cruce).",
  "3. Elegí cómo se dibuja (tipo de gráfico y rango).",
];
export const RANGE_FIXED_NOTE = "El widget queda fijo en estas fechas; no se actualiza con el paso del tiempo.";
export const EMPTY_SOURCES = "Todavía no hay fuentes. Agregá la primera y elegí qué datos querés mostrar.";
export const NO_ISSUES = "Todo en orden: ya podés guardar el widget.";
