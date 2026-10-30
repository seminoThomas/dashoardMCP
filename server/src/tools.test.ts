import { test } from "node:test";
import assert from "node:assert/strict";
import { parseToolResult, toToolInfo } from "./tools.js";

test("toToolInfo: dominio, readOnly y async salen de nombre, annotations y descripción", () => {
  const info = toToolInfo({
    name: "faq__faq_documents_upsert",
    description: "Sube un doc.\n\n⚠️ Operación asíncrona: si la respuesta trae \"job_id\"...",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: false },
  });
  assert.equal(info.domain, "faq");
  assert.equal(info.readOnly, false);
  assert.equal(info.async, true);
});

test("toToolInfo: sin annotations la tool cuenta como escritura", () => {
  const info = toToolInfo({ name: "crm__contacts_by_email", description: "x" });
  assert.equal(info.readOnly, false);
  assert.deepEqual(info.inputSchema, { type: "object", properties: {} });
});

test("toToolInfo: readOnlyHint=true es lectura y no async", () => {
  const info = toToolInfo({
    name: "obs__metrics_funnel",
    description: "Embudo",
    annotations: { readOnlyHint: true },
  });
  assert.equal(info.readOnly, true);
  assert.equal(info.async, false);
});

test("toToolInfo: nombre sin separador cae al dominio 'otros'", () => {
  assert.equal(toToolInfo({ name: "suelta" }).domain, "otros");
});

test("toToolInfo: copia outputSchema si es objeto plano", () => {
  const outputSchema = { type: "object", properties: { data: { "x-rows": { id: "funnel", label: "Embudo" } } } };
  const info = toToolInfo({
    name: "obs__metrics_funnel", description: "d", inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true }, outputSchema,
  });
  assert.deepEqual(info.outputSchema, outputSchema);
  assert.equal(info.readOnly, true);
});

test("toToolInfo: MCP viejo sin outputSchema no trae la clave", () => {
  const info = toToolInfo({ name: "crm__owners_list", description: "d" });
  assert.equal(Object.hasOwn(info, "outputSchema"), false);
  assert.deepEqual(info.inputSchema, { type: "object", properties: {} });
});

test("toToolInfo: outputSchema no plano se ignora", () => {
  for (const bad of ["texto", [1], null]) {
    const info = toToolInfo({ name: "x__y", description: "d", outputSchema: bad });
    assert.equal(Object.hasOwn(info, "outputSchema"), false, JSON.stringify(bad));
  }
});

test("toToolInfo: title sale de tool.title o, si no, de annotations.title", () => {
  assert.equal(toToolInfo({ name: "a__b", title: "Directo", annotations: { title: "Anot" } }).title, "Directo");
  assert.equal(toToolInfo({ name: "a__b", annotations: { title: "Anot", readOnlyHint: true } }).title, "Anot");
});

test("toToolInfo: sin title no trae la clave (ni vacío)", () => {
  assert.equal(Object.hasOwn(toToolInfo({ name: "a__b" }), "title"), false);
  assert.equal(Object.hasOwn(toToolInfo({ name: "a__b", title: "  " }), "title"), false);
});

test("parseToolResult: parsea el JSON que envía el MCP", () => {
  const r = parseToolResult({
    content: [{ type: "text", text: JSON.stringify({ ok: true, data: { n: 1 }, trace_id: "t1", took_ms: 12 }) }],
  });
  assert.deepEqual(r, { ok: true, data: { n: 1 }, trace_id: "t1", took_ms: 12 });
});

test("parseToolResult: conserva job_id de las ops async", () => {
  const r = parseToolResult({ content: [{ type: "text", text: JSON.stringify({ ok: true, job_id: "j1", data: {} }) }] });
  assert.equal(r.job_id, "j1");
});

test("parseToolResult: texto que no es JSON es un error, no una excepción", () => {
  const r = parseToolResult({ content: [{ type: "text", text: "boom" }], isError: true });
  assert.equal(r.ok, false);
  assert.equal(r.error, "boom");
});

test("parseToolResult: isError fuerza ok=false aunque el JSON no traiga ok", () => {
  const r = parseToolResult({ content: [{ type: "text", text: JSON.stringify({ error: "x" }) }], isError: true });
  assert.equal(r.ok, false);
  assert.equal(r.error, "x");
});

test("parseToolResult: respuesta vacía es error", () => {
  assert.equal(parseToolResult({}).ok, false);
  assert.equal(parseToolResult({ content: [] }).ok, false);
});

test("parseToolResult: prefiere structuredContent sobre el texto", () => {
  const r = parseToolResult({ structuredContent: { ok: true, data: { n: 1 }, trace_id: "t" }, content: [{ type: "text", text: "NO-JSON" }] });
  assert.deepEqual(r, { ok: true, data: { n: 1 }, trace_id: "t" });
});

test("parseToolResult: isError fuerza ok:false con structuredContent", () => {
  const r = parseToolResult({ isError: true, structuredContent: { ok: true, data: {} }, content: [] });
  assert.equal(r.ok, false);
});

test("parseToolResult: structuredContent sin ok cae al texto", () => {
  const r = parseToolResult({ structuredContent: { foo: 1 }, content: [{ type: "text", text: '{"ok":true,"data":{}}' }] });
  assert.deepEqual(r, { ok: true, data: {} });
});

test("parseToolResult: structuredContent array se ignora", () => {
  const r = parseToolResult({ structuredContent: [1, 2], content: [{ type: "text", text: '{"ok":true}' }] });
  assert.deepEqual(r, { ok: true });
});
