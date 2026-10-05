import { useState } from "react";
import { groupTools } from "../lib/sourcePicker";
import type { Catalog } from "../lib/types";

export function SourcePicker({ catalog, value, onPick }: { catalog: Catalog; value: string; onPick: (tool: string) => void }) {
  const [query, setQuery] = useState("");
  const grouped = groupTools(catalog.tools, query);
  return (
    <div className="field">
      <label>Tool de la fuente</label>
      <input placeholder="Buscar tool…" value={query} onChange={(e) => setQuery(e.target.value)} />
      <select value={value} onChange={(e) => onPick(e.target.value)}>
        <option value="">Elegí una tool…</option>
        {grouped.available.map((g) => (
          <optgroup key={g.domain} label={g.domain}>
            {g.tools.map((t) => <option key={t.name} value={t.name}>{t.name}</option>)}
          </optgroup>
        ))}
      </select>
      {grouped.unavailable.length > 0 && (
        <details>
          <summary>No disponibles ({grouped.unavailable.length})</summary>
          <ul>
            {grouped.unavailable.map((u) => <li key={u.tool.name}><strong>{u.tool.name}</strong>: {u.message}</li>)}
          </ul>
        </details>
      )}
      {catalog.stale && <p className="note">Catálogo desactualizado: el MCP no respondió.</p>}
    </div>
  );
}
