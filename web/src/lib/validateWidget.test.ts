import { test } from "node:test";
import assert from "node:assert/strict";
import { validateWidget } from "./validateWidget";
import { catalogFor, envSchema, errorsListSchema, handoffRateSchema, measureN, opaqueSchema, recN, sessionsActiveSchema, src, str, tool, widget } from "./pipelineFixtures";

const catalog = catalogFor(tool("obs__metrics_handoff_rate", handoffRateSchema), tool("obs__errors_list", errorsListSchema));

test("widget válido", () => {
  const w = widget({
    sources: [
      src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }]),
      src("b", "obs__errors_list", "data.errores", [{ path: "*", agg: "count" }], { keyPath: "inicio" }),
    ],
  });
  assert.deepEqual(validateWidget(w, catalog), { ok: true, obsolete: false, issues: [] });
});

test("sum sobre tasa es agg_not_allowed", () => {
  const w = widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "sum" }])] });
  const v = validateWidget(w, catalog);
  assert.equal(v.ok, false);
  const issue = v.issues.find((i) => i.code === "agg_not_allowed")!;
  assert.equal(issue.severity, "error");
  assert.equal(issue.path, "sources.0.measures.0");
});

test("tool de escritura", () => {
  const v = validateWidget(widget(), catalogFor(tool("obs__metrics_handoff_rate", handoffRateSchema, { readOnly: false })));
  assert.equal(v.ok, false);
  assert.ok(v.issues.some((i) => i.code === "tool_not_readonly"));
});

test("tool ausente → obsolete", () => {
  const v = validateWidget(widget(), []);
  assert.ok(v.issues.some((i) => i.code === "tool_not_found"));
  assert.equal(v.obsolete, true);
});

test("los mensajes citan la etiqueta amigable de la tool, no el nombre técnico", () => {
  const missing = validateWidget(widget(), []).issues.find((i) => i.code === "tool_not_found")!;
  assert.ok(missing.message.includes("Tasa de derivación a humano") && !missing.message.includes("obs__"), missing.message);
  const write = validateWidget(widget(), catalogFor(tool("obs__metrics_handoff_rate", handoffRateSchema, { readOnly: false, title: "Mi título" }))).issues.find((i) => i.code === "tool_not_readonly")!;
  assert.ok(write.message.includes("Mi título") && !write.message.includes("obs__"), write.message);
});

test("0 fuentes, 7 fuentes y alias repetido", () => {
  assert.ok(validateWidget(widget({ sources: [] }), catalog).issues.some((i) => i.code === "no_sources"));
  const seven = Array.from({ length: 7 }, (_, i) => src(`a${i}`, "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }]));
  assert.ok(validateWidget(widget({ sources: seven }), catalog).issues.some((i) => i.code === "too_many_sources"));
  const dup = [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }]), src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }])];
  assert.ok(validateWidget(widget({ sources: dup }), catalog).issues.some((i) => i.code === "duplicate_alias"));
});

test("contrato ausente u opaco → obsolete", () => {
  const v1 = validateWidget(widget(), [tool("obs__metrics_handoff_rate", undefined)]);
  assert.ok(v1.issues.some((i) => i.code === "no_contract"));
  assert.equal(v1.obsolete, true);
  const v2 = validateWidget(widget(), [tool("obs__metrics_handoff_rate", opaqueSchema)]);
  assert.ok(v2.issues.some((i) => i.code === "opaque_tool"));
  assert.equal(v2.obsolete, true);
});

test("rowSet inexistente → rowset_missing", () => {
  const v = validateWidget(widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.items", [{ path: "tasa_pct", agg: "avg" }])] }), catalog);
  assert.ok(v.issues.some((i) => i.code === "rowset_missing"));
  assert.equal(v.obsolete, true);
});

test("measure_missing, * count OK y count_distinct sobre dimensión", () => {
  assert.ok(validateWidget(widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "nope", agg: "avg" }])] }), catalog).issues.some((i) => i.code === "measure_missing"));
  assert.equal(validateWidget(widget({ sources: [src("b", "obs__errors_list", "data.errores", [{ path: "*", agg: "count" }])] }), catalog).ok, true);
  assert.equal(validateWidget(widget({ sources: [src("b", "obs__errors_list", "data.errores", [{ path: "execution_id", agg: "count_distinct" }])] }), catalog).ok, true);
});

test("fuente sin medidas", () => {
  assert.ok(validateWidget(widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [])] }), catalog).issues.some((i) => i.code === "no_measures"));
});

test("llave de tiempo inexistente: error si es la única, warning si otra la tiene", () => {
  const motivos = src("a", "obs__metrics_handoff_rate", "data.motivos_de_derivacion", [{ path: "valor", agg: "count" }]);
  const only = validateWidget(widget({ sources: [motivos] }), catalog);
  assert.equal(only.issues.find((i) => i.code === "key_missing")!.severity, "error");
  assert.equal(only.obsolete, true);
  const both = validateWidget(widget({ sources: [motivos, src("b", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }])] }), catalog);
  assert.equal(both.issues.find((i) => i.code === "key_missing")!.severity, "warning");
  assert.equal(both.ok, true);
});

test("llave de dimensión por nombre", () => {
  const w = widget({ key: { kind: "dimension", by: "intencion" }, sources: [src("a", "obs__metrics_handoff_rate", "data.por_intencion_inicial", [{ path: "tasa_pct", agg: "avg" }])] });
  assert.ok(!validateWidget(w, catalog).issues.some((i) => i.code === "key_missing"));
});

test("args requeridos: from/to no cuentan", () => {
  const t = tool("obs__metrics_handoff_rate", handoffRateSchema, { inputSchema: { type: "object", properties: { from: {}, to: {}, workflow_id: {} }, required: ["from", "to", "workflow_id"] } });
  assert.equal(validateWidget(widget(), catalogFor(t)).issues.find((i) => i.code === "missing_required_args")!.message, "Falta indicar: workflow_id");
});

test("requires-one-of", () => {
  const t = tool("obs__metrics_handoff_rate", { ...handoffRateSchema, "x-requires-one-of": [["session_id", "phone"]] });
  assert.equal(validateWidget(widget(), catalogFor(t)).issues.find((i) => i.code === "missing_required_args")!.message, "Falta indicar: session_id o phone");
  const ok = validateWidget(widget({ sources: [src("a", "obs__metrics_handoff_rate", "data.por_dia", [{ path: "tasa_pct", agg: "avg" }], { args: { phone: "x" } })] }), catalogFor(t));
  assert.ok(!ok.issues.some((i) => i.code === "missing_required_args"));
});

test("pie con llave de tiempo avisa; con dimensión no", () => {
  assert.ok(validateWidget(widget({ chart: "pie" }), catalog).issues.some((i) => i.code === "pie_needs_dimension" && i.severity === "warning"));
  const ok = validateWidget(widget({ chart: "pie", key: { kind: "dimension", by: "intencion" }, sources: [src("a", "obs__metrics_handoff_rate", "data.por_intencion_inicial", [{ path: "tasa_pct", agg: "avg" }])] }), catalog);
  assert.ok(!ok.issues.some((i) => i.code === "pie_needs_dimension"));
});

test("unpivot: record OK, array falla y medidas deben ser measure", () => {
  const funnel = envSchema(recN("funnel", "Embudo", { a: measureN("count"), b: measureN("count"), nota: str() }));
  const t = tool("obs__metrics_funnel", funnel);
  const record = widget({ key: { kind: "dimension", by: "metrica" }, chart: "bar", sources: [src("a", "obs__metrics_funnel", "data", [{ path: "a", agg: "sum" }, { path: "b", agg: "sum" }], { unpivot: true })] });
  assert.equal(validateWidget(record, catalogFor(t)).ok, true);
  const onArray = widget({ key: { kind: "dimension", by: "metrica" }, sources: [src("a", "obs__errors_list", "data.errores", [{ path: "inicio", agg: "sum" }], { unpivot: true })] });
  assert.ok(validateWidget(onArray, catalog).issues.some((i) => i.code === "unpivot_needs_record"));
  const notMeasure = widget({ key: { kind: "dimension", by: "metrica" }, sources: [src("a", "obs__metrics_funnel", "data", [{ path: "a", agg: "sum" }], { unpivot: true }), src("b", "obs__metrics_funnel", "data", [{ path: "nota", agg: "count" }], { unpivot: true })] });
  assert.ok(validateWidget(notMeasure, catalogFor(t)).issues.some((i) => i.code === "measure_missing"));
});

test("PII como dimensión solo avisa", () => {
  const t = tool("conversations__sessions_active", sessionsActiveSchema);
  const w = widget({ key: { kind: "dimension", by: "telefono" }, sources: [src("a", "conversations__sessions_active", "data.items", [{ path: "etapa", agg: "count" }])] });
  const v = validateWidget(w, catalogFor(t));
  const pii = v.issues.find((i) => i.code === "pii_dimension")!;
  assert.equal(pii.severity, "warning");
  assert.equal(pii.message, 'La dimensión "Telefono" contiene datos personales.');
  assert.equal(v.ok, true);
});
