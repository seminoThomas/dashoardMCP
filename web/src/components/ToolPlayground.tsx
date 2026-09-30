import { useState } from "react";
import { api, ApiError } from "../lib/api";
import type { PublicApproval, ToolInfo, ToolResult } from "../lib/types";
import { ApprovalCard } from "./ApprovalCard";
import { ResultPanel } from "./ResultPanel";
import { ToolForm } from "./ToolForm";

type CallResponse =
  | { status: "ok"; result: ToolResult }
  | { status: "approval_required"; approval: PublicApproval };

type DecisionResponse = { status: "executed"; result: ToolResult } | { status: "denied" };

const REASONS: Record<string, string> = {
  not_found: "La aprobación no existe o ya fue usada.",
  expired: "La aprobación venció.",
  hash_mismatch: "Los parámetros no coinciden con los aprobados.",
  wrong_scope: "La aprobación no corresponde a este flujo.",
};

export function ToolPlayground({ tool }: { tool: ToolInfo }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ToolResult | null>(null);
  const [approval, setApproval] = useState<PublicApproval | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const fail = (err: unknown) => {
    const reason = err instanceof ApiError ? (err.body as { reason?: string })?.reason : undefined;
    setNote(reason ? (REASONS[reason] ?? reason) : err instanceof Error ? err.message : String(err));
  };

  const run = async (args: Record<string, unknown>) => {
    setBusy(true);
    setResult(null);
    setApproval(null);
    setNote(null);
    try {
      const res = await api<CallResponse>(`/api/tools/${tool.name}/call`, { method: "POST", body: { args } });
      if (res.status === "ok") setResult(res.result);
      else setApproval(res.approval);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const decide = async (decision: "approve" | "deny") => {
    if (!approval) return;
    setBusy(true);
    try {
      const res = await api<DecisionResponse>(`/api/approvals/${approval.id}`, {
        method: "POST",
        body: { decision, argsHash: approval.argsHash },
      });
      setApproval(null);
      if (res.status === "executed") setResult(res.result);
      else setNote("Rechazaste la ejecución. No se hizo nada.");
    } catch (err) {
      setApproval(null);
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="panel">
      <h3 style={{ marginTop: 0, wordBreak: "break-all" }}>{tool.name}</h3>
      <p className="muted">{tool.description}</p>
      <div>
        <span className={`badge ${tool.readOnly ? "read" : "write"}`}>{tool.readOnly ? "lectura" : "escritura"}</span>
        {tool.async && <span className="badge async">async</span>}
      </div>
      <hr style={{ borderColor: "var(--border)" }} />
      <ToolForm tool={tool} busy={busy} onSubmit={run} />
      {approval && <ApprovalCard approval={approval} busy={busy} onDecision={decide} />}
      {note && <p className="muted">{note}</p>}
      {result && <ResultPanel result={result} />}
    </div>
  );
}
