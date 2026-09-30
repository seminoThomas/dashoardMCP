import { useEffect, useState } from "react";
import type { PublicApproval } from "../lib/types";
import { JsonView } from "./JsonView";

export function ApprovalCard({
  approval,
  busy,
  onDecision,
}: {
  approval: PublicApproval;
  busy: boolean;
  onDecision: (decision: "approve" | "deny") => void;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.floor((approval.expiresAt - now) / 1000));
  const expired = left === 0;

  return (
    <div className="approval" role="alert">
      <h4>Requiere tu autorización</h4>
      <div>
        <strong>{approval.tool}</strong> <span className="muted">· hash {approval.argsHash.slice(0, 8)}</span>
      </div>
      <JsonView value={approval.args} open />
      <div className="muted">{expired ? "Venció: volvé a pedirlo." : `Vence en ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`}</div>
      <div className="actions">
        <button className="btn danger" disabled={busy || expired} onClick={() => onDecision("approve")}>
          Aprobar y ejecutar
        </button>
        <button className="btn secondary" disabled={busy} onClick={() => onDecision("deny")}>
          Rechazar
        </button>
      </div>
    </div>
  );
}
