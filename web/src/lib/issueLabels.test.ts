import { test } from "node:test";
import assert from "node:assert/strict";
import { dimensionLabel, formatIssue, issuePathLabel } from "./issueLabels";
import { widget, src } from "./pipelineFixtures";

const w = widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }]), src("b", "obs__errors_list", "data.errores", [{ path: "x", agg: "count" }])] });

test("paths de nivel widget se humanizan", () => {
  assert.equal(issuePathLabel("sources", w), "Fuentes");
  assert.equal(issuePathLabel("key", w), "Llave del cruce");
  assert.equal(issuePathLabel("range", w), "Rango");
  assert.equal(issuePathLabel("chart", w), "Tipo de gráfico");
  assert.equal(issuePathLabel("title", w), "Título");
  assert.equal(issuePathLabel("layout", w), "Ancho");
});

test("paths de fuente usan el alias en mayúscula y el campo", () => {
  assert.equal(issuePathLabel("sources.0", w), "Fuente A");
  assert.equal(issuePathLabel("sources.0.tool", w), "Fuente A · Datos");
  assert.equal(issuePathLabel("sources[1].tool", w), "Fuente B · Datos");
  assert.equal(issuePathLabel("sources.1.rowSet", w), "Fuente B · Conjunto de filas");
  assert.equal(issuePathLabel("sources.0.keyPath", w), "Fuente A · Columna llave");
  assert.equal(issuePathLabel("sources.0.args", w), "Fuente A · Parámetros");
  assert.equal(issuePathLabel("sources.0.unpivot", w), "Fuente A · Despivotar");
  assert.equal(issuePathLabel("sources.0.measures", w), "Fuente A · Medidas");
  assert.equal(issuePathLabel("sources.0.measures.1", w), "Fuente A · Medida 2");
  assert.equal(issuePathLabel("sources.0.measures.1.path", w), "Fuente A · Medida 2");
  assert.equal(issuePathLabel("sources.0.alias", w), "Fuente A · Alias");
});

test("sin widget o índice fuera de rango: letra por posición", () => {
  assert.equal(issuePathLabel("sources.2.tool"), "Fuente C · Datos");
  assert.equal(issuePathLabel("sources.9.tool", w), "Fuente 10 · Datos");
});

test("path desconocido no inventa nada: devuelve null", () => {
  assert.equal(issuePathLabel("cosa.rara", w), null);
});

test("formatIssue arma 'Etiqueta: mensaje' sin tocar el mensaje", () => {
  assert.equal(formatIssue({ path: "sources", message: "El widget necesita al menos una fuente." }, w), "Fuentes: El widget necesita al menos una fuente.");
  assert.equal(formatIssue({ path: "sources.0.tool", message: "La tool X no está en el catálogo." }, w), "Fuente A · Datos: La tool X no está en el catálogo.");
  assert.equal(formatIssue({ path: "cosa.rara", message: "Algo pasó." }, w), "Algo pasó.");
});

test("dimensionLabel: metrica se muestra como 'Nombre de la métrica'", () => {
  assert.equal(dimensionLabel("metrica"), "Nombre de la métrica");
  assert.equal(dimensionLabel("intencion"), "Intencion");
});
