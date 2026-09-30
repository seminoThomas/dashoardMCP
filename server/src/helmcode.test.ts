import { test } from "node:test";
import assert from "node:assert/strict";
import { createToolCallAccumulator, isChatModel, toOpenAiMessages, toToolDef } from "./helmcode.js";

test("toToolDef quita $schema y garantiza un objeto de parámetros", () => {
  const def = toToolDef({
    name: "crm__contacts_by_email",
    domain: "crm",
    description: "Busca por email",
    inputSchema: { $schema: "http://json-schema.org/draft-07/schema#", type: "object", properties: { email: { type: "string" } } },
    readOnly: true,
    async: false,
  });
  assert.equal(def.type, "function");
  assert.equal(def.function.name, "crm__contacts_by_email");
  assert.ok(!("$schema" in def.function.parameters));
  assert.deepEqual(def.function.parameters.properties, { email: { type: "string" } });

  const empty = toToolDef({ name: "a__b", domain: "a", description: "", inputSchema: {}, readOnly: true, async: false });
  assert.deepEqual(empty.function.parameters, { type: "object", properties: {} });
});

test("toOpenAiMessages convierte tool_calls al formato OpenAI", () => {
  const out = toOpenAiMessages([
    { role: "system", content: "s" },
    { role: "user", content: "u" },
    { role: "assistant", content: null, tool_calls: [{ id: "c1", name: "t", arguments: "{}" }] },
    { role: "tool", tool_call_id: "c1", content: "{\"ok\":true}" },
    { role: "assistant", content: "listo" },
  ]);
  assert.deepEqual(out[2], {
    role: "assistant",
    content: null,
    tool_calls: [{ id: "c1", type: "function", function: { name: "t", arguments: "{}" } }],
  });
  assert.deepEqual(out[3], { role: "tool", tool_call_id: "c1", content: "{\"ok\":true}" });
  assert.deepEqual(out[4], { role: "assistant", content: "listo" });
});

test("el acumulador junta deltas de tool_calls por índice, en orden", () => {
  const acc = createToolCallAccumulator();
  acc.push({ index: 1, id: "b", function: { name: "segunda", arguments: "{\"x\"" } });
  acc.push({ index: 0, id: "a", function: { name: "primera", arguments: "{" } });
  acc.push({ index: 0, function: { arguments: "}" } });
  acc.push({ index: 1, function: { arguments: ":1}" } });
  assert.deepEqual(acc.flush(), [
    { id: "a", name: "primera", arguments: "{}" },
    { id: "b", name: "segunda", arguments: "{\"x\":1}" },
  ]);
});

test("el acumulador tolera proveedores que repiten el nombre y que omiten el id", () => {
  const acc = createToolCallAccumulator();
  acc.push({ index: 0, function: { name: "t", arguments: "{" } });
  acc.push({ index: 0, function: { name: "t", arguments: "}" } });
  assert.deepEqual(acc.flush(), [{ id: "call_0", name: "t", arguments: "{}" }]);
});

test("isChatModel descarta embeddings, rerank, audio e imágenes", () => {
  for (const id of ["qwen3.6", "deepseek-v4-flash", "claude-sonnet-5", "gpt-5.6-terra", "gemini-3.6-flash"]) {
    assert.equal(isChatModel(id), true, id);
  }
  for (const id of ["text-embedding-x", "bge-rerank", "tts-1", "whisper-large", "gpt-image-1", "voxtral-transcribe"]) {
    assert.equal(isChatModel(id), false, id);
  }
});
