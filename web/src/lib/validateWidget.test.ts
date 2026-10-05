import { test } from "node:test";
import assert from "node:assert/strict";
import { validateWidget } from "./validateWidget";
import { catalogFor, errorsListSchema, handoffRateSchema, opaqueSchema, src, tool, widget } from "./pipelineFixtures";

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
