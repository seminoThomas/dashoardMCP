import { useMemo, useState } from "react";
import { buildArgs, fieldsFromSchema, type FormValues } from "../lib/schemaForm";
import type { ToolInfo } from "../lib/types";

export function ToolForm({ tool, busy, onSubmit }: { tool: ToolInfo; busy: boolean; onSubmit: (args: Record<string, unknown>) => void }) {
  const fields = useMemo(() => fieldsFromSchema(tool.inputSchema), [tool]);
  const [values, setValues] = useState<FormValues>({});
  const [errors, setErrors] = useState<Record<string, string>>({});

  const set = (name: string, value: string | boolean) => setValues((v) => ({ ...v, [name]: value }));

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const built = buildArgs(fields, values);
        setErrors(built.errors);
        if (Object.keys(built.errors).length === 0) onSubmit(built.args);
      }}
    >
      {fields.length === 0 && <p className="muted">Esta tool no recibe parámetros.</p>}
      {fields.map((f) => (
        <div className="field" key={f.name}>
          <label htmlFor={`f-${f.name}`}>
            {f.label}
            {f.required ? " *" : ""}
          </label>
          {f.kind === "boolean" ? (
            <input id={`f-${f.name}`} type="checkbox" checked={values[f.name] === true} onChange={(e) => set(f.name, e.target.checked)} />
          ) : f.kind === "enum" ? (
            <select id={`f-${f.name}`} value={String(values[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value)}>
              <option value="">—</option>
              {f.options!.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          ) : f.kind === "json" ? (
            <textarea id={`f-${f.name}`} rows={3} value={String(values[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value)} />
          ) : (
            <input id={`f-${f.name}`} value={String(values[f.name] ?? "")} onChange={(e) => set(f.name, e.target.value)} />
          )}
          {f.description && <span className="muted">{f.description}</span>}
          {errors[f.name] && <span className="err">{errors[f.name]}</span>}
        </div>
      ))}
      <button className="btn" disabled={busy}>
        {tool.readOnly ? "Probar" : "Pedir ejecución (requiere autorización)"}
      </button>
    </form>
  );
}
