import { useMemo, useState } from "react";
import { ToolPlayground } from "../components/ToolPlayground";
import type { Catalog, ToolInfo } from "../lib/types";

type Kind = "all" | "read" | "write" | "async";

export function CatalogView({ catalog }: { catalog: Catalog }) {
  const [query, setQuery] = useState("");
  const [domain, setDomain] = useState("all");
  const [kind, setKind] = useState<Kind>("all");
  const [selected, setSelected] = useState<ToolInfo | null>(null);

  const domains = useMemo(() => [...new Set(catalog.tools.map((t) => t.domain))].sort(), [catalog]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return catalog.tools.filter((t) => {
      if (domain !== "all" && t.domain !== domain) return false;
      if (kind === "read" && !t.readOnly) return false;
      if (kind === "write" && t.readOnly) return false;
      if (kind === "async" && !t.async) return false;
      return !q || t.name.toLowerCase().includes(q) || t.description.toLowerCase().includes(q);
    });
  }, [catalog, query, domain, kind]);

  return (
    <div className="split">
      <section>
        <div className="filters">
          <input placeholder="Buscar tool o descripción…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar" />
          <select value={domain} onChange={(e) => setDomain(e.target.value)} aria-label="Dominio">
            <option value="all">Todos los dominios ({domains.length})</option>
            {domains.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <select value={kind} onChange={(e) => setKind(e.target.value as Kind)} aria-label="Tipo">
            <option value="all">Lectura y escritura</option>
            <option value="read">Solo lectura</option>
            <option value="write">Solo escritura</option>
            <option value="async">Solo async</option>
          </select>
          <span className="muted" style={{ alignSelf: "center" }}>
            {visible.length} de {catalog.tools.length}
          </span>
        </div>
        <div className="grid">
          {visible.map((t) => (
            <button key={t.name} className="card" aria-pressed={selected?.name === t.name} onClick={() => setSelected(t)}>
              <h3>{t.name}</h3>
              <div>
                <span className="badge">{t.domain}</span>
                <span className={`badge ${t.readOnly ? "read" : "write"}`}>{t.readOnly ? "lectura" : "escritura"}</span>
                {t.async && <span className="badge async">async</span>}
              </div>
              <p>{t.description}</p>
            </button>
          ))}
        </div>
      </section>
      {selected ? (
        <ToolPlayground key={selected.name} tool={selected} />
      ) : (
        <div className="panel muted">Elegí una tool para ver su schema y probarla.</div>
      )}
    </div>
  );
}
