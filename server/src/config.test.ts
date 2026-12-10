import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "./config.js";

const base = {
  MCP_HTTP_KEY: "mcp-key",
  HELMCODE_API_KEY: "helm-key",
  DASHBOARD_TOKEN: "0123456789abcdef0123",
};

test("carga la config mínima con defaults seguros", () => {
  const cfg = loadConfig(base);
  assert.equal(cfg.mcpUrl, "http://127.0.0.1:8787/mcp");
  assert.equal(cfg.helmcodeBaseUrl, "https://api.helmcode.com/v1");
  assert.equal(cfg.host, "127.0.0.1");
  assert.equal(cfg.port, 8788);
  assert.equal(cfg.defaultModel, "qwen3.6");
});

test("sin DASHBOARD_TOKEN se niega a arrancar y lista todo lo que falta", () => {
  assert.throws(
    () => loadConfig({ MCP_HTTP_KEY: "x" }),
    (err: Error) => /HELMCODE_API_KEY/.test(err.message) && /DASHBOARD_TOKEN/.test(err.message),
  );
});

test("un DASHBOARD_TOKEN corto se rechaza", () => {
  assert.throws(() => loadConfig({ ...base, DASHBOARD_TOKEN: "corto" }), /demasiado corto/);
});

test("recorta espacios y sanea la URL base de HelmCode", () => {
  const cfg = loadConfig({
    ...base,
    MCP_HTTP_KEY: "  mcp-key  ",
    HELMCODE_BASE_URL: "https://api.helmcode.com/v1///",
  });
  assert.equal(cfg.mcpKey, "mcp-key");
  assert.equal(cfg.helmcodeBaseUrl, "https://api.helmcode.com/v1");
});

test("un puerto inválido cae al default", () => {
  assert.equal(loadConfig({ ...base, DASHBOARD_PORT: "abc" }).port, 8788);
  assert.equal(loadConfig({ ...base, DASHBOARD_PORT: "0" }).port, 8788);
  assert.equal(loadConfig({ ...base, DASHBOARD_PORT: "9000" }).port, 9000);
});

test("dataDir por defecto y con trim", () => {
  assert.equal(loadConfig(base).dataDir, "./data");
  assert.equal(loadConfig({ ...base, DASHBOARD_DATA_DIR: "  /var/lib/dash  " }).dataDir, "/var/lib/dash");
});
