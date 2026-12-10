import { coerceText, type Field } from "./schemaForm";

export type ArgChange = { args: Record<string, unknown>; error?: string };

/** Descarta claves con "" o null (boards guardados con el bug de strings crudos). */
export function pruneEmptyArgs(args: Record<string, unknown> | undefined): Record<string, unknown> {
  return Object.fromEntries(Object.entries(args ?? {}).filter(([, v]) => v !== "" && v !== null && v !== undefined));
}

/**
 * Aplica un cambio de un campo de fuente y devuelve los args nuevos tipados según el schema.
 * Vacío elimina la clave; un valor inválido no se guarda (args sin cambio) y devuelve el error.
 */
export function setSourceArg(fields: Field[], args: Record<string, unknown>, name: string, raw: string | boolean): ArgChange {
  const f = fields.find((x) => x.name === name) ?? { name, label: name, kind: "string" as const, required: false };

  if (f.kind === "boolean") return { args: { ...args, [name]: raw === true } };

  const text = typeof raw === "string" ? raw.trim() : "";
  if (text === "") {
    const { [name]: _removed, ...rest } = args;
    return f.required ? { args: rest, error: "Requerido" } : { args: rest };
  }

  const c = coerceText(f, text);
  return c.ok ? { args: { ...args, [name]: c.value } } : { args, error: c.error };
}
