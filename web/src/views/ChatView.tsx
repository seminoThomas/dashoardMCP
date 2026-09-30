import { useCallback, useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ApprovalCard } from "../components/ApprovalCard";
import { JsonView } from "../components/JsonView";
import { api, streamSse } from "../lib/api";
import { trimHistory } from "../lib/history";
import type { ChatEvent, PublicApproval } from "../lib/types";

type Item =
  | { kind: "user" | "assistant" | "error"; text: string }
  | { kind: "tool"; id: string; name: string; args: string; state: "running" | "ok" | "error" | "denied"; result?: unknown }
  | { kind: "approval"; approval: PublicApproval; callId: string; status: "pending" | "sending" | "approved" | "denied" | "failed" };

type ModelsResponse = { models: string[]; default: string };

export function ChatView() {
  const [items, setItems] = useState<Item[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [model, setModel] = useState("");
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<ModelsResponse>("/api/models")
      .then((r) => {
        setModels(r.models);
        setModel(r.default);
      })
      .catch(() => setItems((it) => [...it, { kind: "error", text: "No se pudo cargar la lista de modelos de HelmCode." }]));
  }, []);

  // Llaves a propósito: Chrome devuelve una Promise en scrollIntoView y React la tomaría como cleanup.
  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [items]);

  const onEvent = useCallback((ev: ChatEvent) => {
    setItems((prev) => {
      const next = [...prev];
      switch (ev.type) {
        case "text": {
          const last = next[next.length - 1];
          if (last?.kind === "assistant") next[next.length - 1] = { kind: "assistant", text: last.text + ev.delta };
          else next.push({ kind: "assistant", text: ev.delta });
          break;
        }
        case "tool_call":
          next.push({ kind: "tool", id: ev.id, name: ev.name, args: ev.args, state: "running" });
          break;
        case "tool_result": {
          const i = next.findIndex((x) => x.kind === "tool" && x.id === ev.id);
          if (i >= 0) {
            const t = next[i] as Extract<Item, { kind: "tool" }>;
            next[i] = { ...t, state: ev.denied ? "denied" : ev.ok ? "ok" : "error", result: ev.result };
          }
          for (let j = 0; j < next.length; j++) {
            const x = next[j];
            if (x.kind === "approval" && x.callId === ev.id && x.status === "sending") {
              next[j] = { ...x, status: ev.denied ? "denied" : "approved" };
            }
          }
          break;
        }
        case "approval_required":
          next.push({ kind: "approval", approval: ev.approval, callId: ev.callId, status: "pending" });
          break;
        case "error":
          next.push({ kind: "error", text: ev.message });
          break;
        case "done":
          break;
      }
      return next;
    });
  }, []);

  const run = async (path: string, body: unknown) => {
    setBusy(true);
    try {
      await streamSse(path, body, onEvent);
    } catch (err) {
      onEvent({ type: "error", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const send = async () => {
    const text = input.trim();
    if (!text || busy) return;
    const history = trimHistory(
      [...items, { kind: "user" as const, text }]
        .filter((i): i is { kind: "user" | "assistant"; text: string } => i.kind === "user" || i.kind === "assistant")
        .map((i) => ({ role: i.kind, content: i.text })),
    );
    setItems((it) => [...it, { kind: "user", text }]);
    setInput("");
    await run("/api/chat", { model: model || undefined, messages: history });
  };

  const decide = async (approval: PublicApproval, decision: "approve" | "deny") => {
    setItems((it) => it.map((x) => (x.kind === "approval" && x.approval.id === approval.id ? { ...x, status: "sending" } : x)));
    await run(`/api/chat/approvals/${approval.id}`, { decision, argsHash: approval.argsHash });
    setItems((it) =>
      it.map((x) => (x.kind === "approval" && x.approval.id === approval.id && x.status === "sending" ? { ...x, status: "failed" } : x)),
    );
  };

  return (
    <div className="chat">
      <div className="filters">
        <label className="muted" htmlFor="model" style={{ alignSelf: "center" }}>
          Modelo
        </label>
        <select id="model" value={model} onChange={(e) => setModel(e.target.value)}>
          {models.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </select>
        <span className="muted" style={{ alignSelf: "center" }}>
          Las escrituras piden tu autorización antes de ejecutarse.
        </span>
      </div>

      {items.map((item, i) => {
        if (item.kind === "tool") {
          return (
            <div key={i} className="tool-card">
              <strong>{item.name}</strong> <span className="muted">· {item.state === "running" ? "ejecutando…" : item.state}</span>
              <JsonView value={{ args: safeParse(item.args), result: item.result }} />
            </div>
          );
        }
        if (item.kind === "approval") {
          return item.status === "pending" ? (
            <ApprovalCard key={i} approval={item.approval} busy={busy} onDecision={(d) => void decide(item.approval, d)} />
          ) : (
            <div key={i} className="tool-card muted">
              {item.approval.tool}: {approvalLabel[item.status]}
            </div>
          );
        }
        if (item.kind === "assistant") {
          return (
            <div key={i} className="msg assistant md">
              <Markdown remarkPlugins={[remarkGfm]} components={{ a: (props) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}>
                {item.text.trim()}
              </Markdown>
            </div>
          );
        }
        return (
          <div key={i} className={`msg ${item.kind}`}>
            {item.text}
          </div>
        );
      })}
      <div ref={endRef} />

      <form
        className="chat-input"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Preguntá sobre handoffs, cotizaciones, errores…" disabled={busy} aria-label="Mensaje" />
        <button className="btn" disabled={busy || !input.trim()}>
          {busy ? "…" : "Enviar"}
        </button>
      </form>
    </div>
  );
}

const approvalLabel = {
  pending: "pendiente",
  sending: "enviando…",
  approved: "aprobada y ejecutada",
  denied: "rechazada",
  failed: "no se ejecutó (la aprobación venció o falló)",
} as const;

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text || "{}");
  } catch {
    return text;
  }
}
