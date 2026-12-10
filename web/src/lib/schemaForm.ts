export type FieldKind = "string" | "number" | "integer" | "boolean" | "enum" | "json";
export type Field = {
  name: string;
  label: string;
  kind: FieldKind;
  required: boolean;
  description?: string;
  options?: string[];
};
export type FormValues = Record<string, string | boolean>;

type JsonSchema = {
  type?: string;
  properties?: Record<string, { type?: string; enum?: unknown[]; description?: string }>;
  required?: string[];
};

export function fieldsFromSchema(schema: JsonSchema | undefined): Field[] {
  const required = new Set(schema?.required ?? []);
  return Object.entries(schema?.properties ?? {}).map(([name, p]) => {
    const options = Array.isArray(p.enum) ? p.enum.map(String) : undefined;
    const kind: FieldKind = options
      ? "enum"
      : p.type === "string" || p.type === "number" || p.type === "integer" || p.type === "boolean"
        ? p.type
        : "json";
    return { name, label: name, kind, required: required.has(name), description: p.description, options };
  });
}

/** Convierte el texto (ya recortado y no vacío) de un campo no booleano a su valor tipado. */
export function coerceText(f: Field, text: string): { ok: true; value: unknown } | { ok: false; error: string } {
  if (f.kind === "number" || f.kind === "integer") {
    const n = Number(text);
    if (Number.isNaN(n)) return { ok: false, error: "Número inválido" };
    if (f.kind === "integer" && !Number.isInteger(n)) return { ok: false, error: "Debe ser un entero" };
    return { ok: true, value: n };
  }
  if (f.kind === "json") {
    try {
      return { ok: true, value: JSON.parse(text) };
    } catch {
      return { ok: false, error: "JSON inválido" };
    }
  }
  return { ok: true, value: text };
}

export function buildArgs(
  fields: Field[],
  values: FormValues,
): { args: Record<string, unknown>; errors: Record<string, string> } {
  const args: Record<string, unknown> = {};
  const errors: Record<string, string> = {};

  for (const f of fields) {
    const raw = values[f.name];

    if (f.kind === "boolean") {
      if (raw === true || f.required) args[f.name] = raw === true;
      continue;
    }

    const text = typeof raw === "string" ? raw.trim() : "";
    if (text === "") {
      if (f.required) errors[f.name] = "Requerido";
      continue;
    }

    const c = coerceText(f, text);
    if (c.ok) args[f.name] = c.value;
    else errors[f.name] = c.error;
  }
  return { args, errors };
}
