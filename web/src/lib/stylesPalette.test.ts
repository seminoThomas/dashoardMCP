import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");

const LIGHT = ["#2f6fed", "#e8590c", "#2f9e44", "#ae3ec9", "#f08c00", "#0c8599", "#c2255c", "#6741d9"];
const DARK = ["#6ea0ff", "#ff922b", "#51cf66", "#da77f2", "#ffd43b", "#3bc9db", "#f783ac", "#9775fa"];

test("la paleta clara y oscura está completa", () => {
  for (const hex of [...LIGHT, ...DARK]) assert.ok(css.includes(hex), `falta ${hex}`);
});

test("--series-1..8 se define en claro y en oscuro", () => {
  for (let i = 1; i <= 8; i++) {
    const count = (css.match(new RegExp(`--series-${i}:`, "g")) ?? []).length;
    assert.equal(count, 2, `--series-${i} debería definirse 2 veces (claro y oscuro)`);
  }
});

test("incluye las clases del constructor", () => {
  for (const cls of [".subnav", ".board-bar", ".chart-box", ".chart-warnings", ".chart-warning.warn", ".chart-warning.info", ".editor", ".source-card", ".measure-row"]) {
    assert.ok(css.includes(cls), `falta ${cls}`);
  }
});
