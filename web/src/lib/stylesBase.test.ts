import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

/** Reglas planas `selector { cuerpo }` (ignora el anidado de @media: alcanza para chequear la base). */
const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1]!.trim(), body: m[2]! }));

test("declara color-scheme claro y oscuro", () => {
  assert.match(css, /color-scheme:\s*light dark/);
});

test("hay una regla base para input, select y textarea con fondo y color", () => {
  const base = rules.find(
    (r) =>
      /\binput\b/.test(r.selector) && /\bselect\b/.test(r.selector) && /\btextarea\b/.test(r.selector) &&
      !/[.#]/.test(r.selector.replace(/\[[^\]]*\]/g, "")) && /background:/.test(r.body) && /(^|[;\s])color:/.test(r.body),
  );
  assert.ok(base, "falta la regla base global de controles con background y color");
});

test("hay :focus-visible para controles", () => {
  assert.ok(rules.some((r) => /select/.test(r.selector) && /:focus-visible/.test(r.selector)), "falta :focus-visible de controles");
});

test("option usa los tokens de fondo y texto", () => {
  const opt = rules.find((r) => /^option\b/.test(r.selector));
  assert.ok(opt, "falta regla para option");
  assert.match(opt!.body, /background/);
});

test(".btn define disabled y las variantes secondary, ghost y danger", () => {
  for (const sel of [".btn:disabled", ".btn.secondary", ".btn.ghost", ".btn.danger", ".btn:hover", ".btn:active", ".btn:focus-visible"]) {
    assert.ok(rules.some((r) => r.selector.split(",").some((s) => s.trim().startsWith(sel))), `falta ${sel}`);
  }
});

test("define las variables de diseño (espaciado, radios, sombra)", () => {
  for (const v of ["--space-1", "--space-6", "--radius-sm", "--radius-md", "--radius-lg", "--shadow-sm"]) assert.ok(css.includes(`${v}:`), `falta ${v}`);
});
