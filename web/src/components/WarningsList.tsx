import type { Warning } from "../lib/join";
import { orderWarnings } from "../lib/warnings";

export function WarningsList({ warnings }: { warnings: Warning[] }) {
  if (warnings.length === 0) return null;
  return (
    <ul className="chart-warnings">
      {orderWarnings(warnings).map((w, i) => <li key={i} className={`chart-warning ${w.severity}`}>{w.message}</li>)}
    </ul>
  );
}
