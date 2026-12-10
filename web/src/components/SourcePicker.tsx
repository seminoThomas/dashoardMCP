import { useState } from "react";
import { FIELD_HELP, helpId } from "../lib/fieldHelp";
import { groupTools } from "../lib/sourcePicker";
import { toolLabel } from "../lib/toolLabels";
import type { Catalog } from "../lib/types";
import { Hint } from "./FieldHint";

export function SourcePicker({ catalog, value, onPick, alias = "" }: { catalog: Catalog; value: string; onPick: (tool: string) => void; alias?: string }) {
  const [query, setQuery] = useState("");
  const grouped = groupTools(catalog.tools, query);
  const selected = catalog.tools.find((t) => t.name === value);
  const selectId = `tool-${alias}`;
  const searchId = `tool-search-${alias}`;
  return (
    <div className="field">
      <label htmlFor={selectId}>{FIELD_HELP["source.tool"].label}</label>
      <Hint field="source.tool" suffix={alias} />
      <input id={searchId} type="search" aria-label={FIELD_HELP["source.search"].label} aria-describedby={helpId("source.search", alias)} placeholder="Buscar por nombre o área…" value={query} onChange={(e) => setQuery(e.target.value)} />
      <Hint field="source.search" suffix={alias} />
      <select id={selectId} aria-describedby={helpId("source.tool", alias)} value={value} onChange={(e) => onPick(e.target.value)} title={selected?.name}>
        <option value="">Elegí qué datos querés usar…</option>
        {grouped.available.map((g) => (
          <optgroup key={g.domain} label={g.label}>
            {g.tools.map((t) => <option key={t.name} value={t.name} title={t.name}>{toolLabel(t)}</option>)}
          </optgroup>
        ))}
      </select>
      {selected && <p className="hint tech-name">Nombre técnico: <code>{selected.name}</code></p>}
      {grouped.available.length === 0 && query.trim() !== "" && <p className="hint">Ningún dato coincide con «{query.trim()}». Probá con otra palabra.</p>}
      {grouped.unavailable.length > 0 && (
        <details>
          <summary>No disponibles ({grouped.unavailable.length})</summary>
          <ul>
            {grouped.unavailable.map((u) => <li key={u.tool.name} title={u.tool.name}><strong>{toolLabel(u.tool)}</strong>: {u.message}</li>)}
          </ul>
        </details>
      )}
      {catalog.stale && <p className="note">Catálogo desactualizado: el MCP no respondió.</p>}
    </div>
  );
}
