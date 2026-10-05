import { useCallback, useEffect, useState } from "react";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { api, ApiError, getToken, setToken } from "./lib/api";
import type { Catalog } from "./lib/types";
import { CatalogView } from "./views/CatalogView";
import { ChatView } from "./views/ChatView";
import { DataView } from "./views/DataView";

type Tab = "catalog" | "data" | "chat";
const TABS: [Tab, string][] = [
  ["catalog", "Catálogo"],
  ["data", "Datos"],
  ["chat", "Chat IA"],
];

function TokenGate({ onSubmit }: { onSubmit: (token: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <form className="panel gate" onSubmit={(e) => (e.preventDefault(), value.trim() && onSubmit(value.trim()))}>
      <h2 style={{ marginTop: 0 }}>Anepsa MCP · Dashboard</h2>
      <p className="muted">Pegá el DASHBOARD_TOKEN de tu .env.</p>
      <div className="field">
        <label htmlFor="token">Token</label>
        <input id="token" type="password" value={value} onChange={(e) => setValue(e.target.value)} autoFocus />
      </div>
      <button className="btn">Entrar</button>
    </form>
  );
}

export function App() {
  const [token, setTokenState] = useState(getToken());
  const [tab, setTab] = useState<Tab>("catalog");
  const [visited, setVisited] = useState<Set<Tab>>(() => new Set<Tab>(["catalog"]));
  const selectTab = (id: Tab) => {
    setTab(id);
    setVisited((prev) => new Set(prev).add(id));
  };
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setCatalog(await api<Catalog>("/api/tools"));
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setToken("");
        setTokenState("");
        return;
      }
      const msg = err instanceof Error ? err.message : String(err);
      const fromMcp = err instanceof ApiError && typeof err.body === "object" && err.body !== null && (err.body as { error?: unknown }).error === "mcp_unavailable";
      setError(fromMcp ? `MCP no disponible: ${msg}` : `No se pudo cargar el catálogo desde la API del dashboard: ${msg}`);
    }
  }, []);

  useEffect(() => {
    if (token) void load();
  }, [token, load]);

  if (!token) {
    return (
      <TokenGate
        onSubmit={(t) => {
          setToken(t);
          setTokenState(t);
        }}
      />
    );
  }

  return (
    <>
      <header className="top">
        <h1>Anepsa MCP</h1>
        <nav className="tabs" role="tablist">
          {TABS.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} onClick={() => selectTab(id)}>
              {label}
            </button>
          ))}
        </nav>
        <span className="spacer" />
        <span className="muted">{catalog ? `${catalog.tools.length} tools` : "cargando…"}</span>
      </header>
      {error && <div className="banner bad">{error}</div>}
      {catalog?.stale && <div className="banner">Catálogo desactualizado: el MCP no respondió, se muestra el último conocido.</div>}
      <main>
        {!catalog && tab !== "chat" && <p className="muted">Cargando catálogo…</p>}
        <div hidden={tab !== "catalog"}>
          <ErrorBoundary name="Catálogo">{visited.has("catalog") && catalog && <CatalogView catalog={catalog} />}</ErrorBoundary>
        </div>
        <div hidden={tab !== "data"}>
          <ErrorBoundary name="Datos">{visited.has("data") && catalog && <DataView catalog={catalog} active={tab === "data"} />}</ErrorBoundary>
        </div>
        <div hidden={tab !== "chat"}>
          <ErrorBoundary name="Chat IA">{visited.has("chat") && <ChatView />}</ErrorBoundary>
        </div>
      </main>
    </>
  );
}
