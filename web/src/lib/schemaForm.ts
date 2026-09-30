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

    if (f.kind === "number" || f.kind === "integer") {
      const n = Number(text);
      if (Number.isNaN(n)) errors[f.name] = "Número inválido";
      else if (f.kind === "integer" && !Number.isInteger(n)) errors[f.name] = "Debe ser un entero";
      else args[f.name] = n;
    } else if (f.kind === "json") {
      try {
        args[f.name] = JSON.parse(text);
      } catch {
        errors[f.name] = "JSON inválido";
      }
    } else {
      args[f.name] = text;
    }
  }
  return { args, errors };
}
