import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_SOURCES, RANGE_FIXED_NOTE, AGG_OPTIONS, CHART_OPTIONS, FIELD_HELP, GRAIN_OPTIONS, INTRO_STEPS, KEY_KIND_OPTIONS, SPAN_OPTIONS, aggLabel, chartLabel, helpId } from "./fieldHelp";

const REQUIRED_FIELDS = [
  "widget.title", "widget.chart", "widget.range", "widget.rangeFrom", "widget.rangeTo", "widget.span",
  "key.kind", "key.grain", "key.by",
  "source.tool", "source.search", "source.rowSet", "source.keyPath", "source.unpivot",
  "source.measures", "source.measureColumn", "source.measureAgg", "source.measureLabel", "source.args",
  "section.general", "section.key", "section.sources",
];

test("cada campo registrado tiene label y hint no vacíos", () => {
  for (const [id, h] of Object.entries(FIELD_HELP)) {
    assert.ok(h.label.trim().length > 0, `label vacío en ${id}`);
    assert.ok(h.hint.trim().length > 10, `hint vacío en ${id}`);
  }
});

test("cubre todos los campos de WidgetEditor y SourceEditor", () => {
  for (const id of REQUIRED_FIELDS) assert.ok(FIELD_HELP[id], `falta ${id}`);
});

test("ayudas explican con palabras de negocio y voseo", () => {
  assert.match(FIELD_HELP["key.kind"].hint, /Tiempo/);
  assert.match(FIELD_HELP["key.kind"].hint, /Dimensión/);
  assert.match(FIELD_HELP["key.grain"].hint, /hora|día|semana/);
  assert.match(FIELD_HELP["widget.span"].hint, /dos columnas/);
});

test("tipos de gráfico en español, con una línea de cuándo conviene", () => {
  assert.deepEqual(CHART_OPTIONS.map((c) => [c.value, c.label]), [["bar", "Barras"], ["line", "Líneas"], ["pie", "Torta"], ["table", "Tabla"]]);
  for (const c of CHART_OPTIONS) assert.ok(c.hint.length > 10, c.value);
  assert.equal(chartLabel("pie"), "Torta");
});

test("agregaciones, granos, cruce y ancho tienen etiqueta amigable (sin valores internos)", () => {
  assert.deepEqual(AGG_OPTIONS.map((a) => a.value).sort(), ["avg", "count", "count_distinct", "max", "min", "sum"]);
  assert.equal(aggLabel("sum"), "Suma");
  assert.equal(aggLabel("count_distinct"), "Valores distintos");
  assert.deepEqual(GRAIN_OPTIONS.map((g) => g.label), ["Hora", "Día", "Semana"]);
  assert.deepEqual(KEY_KIND_OPTIONS.map((k) => k.label), ["Tiempo", "Dimensión"]);
  assert.deepEqual(SPAN_OPTIONS.map((s) => s.value), [1, 2]);
  for (const o of [...AGG_OPTIONS, ...GRAIN_OPTIONS, ...KEY_KIND_OPTIONS, ...SPAN_OPTIONS]) assert.ok(o.label && !o.label.includes("_"));
});

test("introducción de tres pasos", () => {
  assert.equal(INTRO_STEPS.length, 3);
  assert.match(INTRO_STEPS[0], /Fuentes/);
  assert.match(INTRO_STEPS[1], /Llave del cruce/);
  assert.match(INTRO_STEPS[2], /rango/);
});

test("textos fijos de la UI", () => {
  assert.equal(RANGE_FIXED_NOTE, "El widget queda fijo en estas fechas; no se actualiza con el paso del tiempo.");
  assert.equal(EMPTY_SOURCES, "Todavía no hay fuentes. Agregá la primera y elegí qué datos querés mostrar.");
});

test("helpId: id estable y apto para aria-describedby", () => {
  assert.equal(helpId("widget.chart"), "help-widget-chart");
  assert.equal(helpId("source.measureAgg", "a"), "help-source-measureAgg-a");
});
