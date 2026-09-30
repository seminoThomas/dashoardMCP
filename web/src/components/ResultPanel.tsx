import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { pollJob, type JobInfo } from "../lib/jobs";
import type { ToolResult } from "../lib/types";
import { JsonView } from "./JsonView";

function JobTracker({ jobId }: { jobId: string }) {
  const [state, setState] = useState<string>("consultando…");
  const [job, setJob] = useState<JobInfo | undefined>();

  useEffect(() => {
    let cancelled = false;
    void pollJob(
      async () => {
        const res = await api<{ status: string; result?: ToolResult }>("/api/tools/jobs__jobs_get/call", {
          method: "POST",
          body: { args: { job_id: jobId } },
        });
        const data = res.result?.data as JobInfo | undefined;
        if (!cancelled && data) setJob(data);
        return data;
      },
      { intervalMs: 1500, timeoutMs: 60_000 },
    )
      .then((r) => !cancelled && setState(r.outcome === "timeout" ? `sigue en ${r.job?.status ?? "running"} (se dejó de consultar)` : r.outcome))
      .catch((err) => !cancelled && setState(`error: ${err instanceof Error ? err.message : String(err)}`));
    return () => {
      cancelled = true;
    };
  }, [jobId]);

  return (
    <div>
      <div className="muted">
        Job <code>{jobId}</code>: {state}
      </div>
      {job && <JsonView value={job} open />}
    </div>
  );
}

export function ResultPanel({ result }: { result: ToolResult }) {
  return (
    <div>
      <div>
        <span className={`badge ${result.ok ? "read" : "write"}`}>{result.ok ? "ok" : "error"}</span>
        {result.took_ms !== undefined && <span className="muted">{result.took_ms} ms · </span>}
        {result.trace_id && <span className="muted">trace {result.trace_id}</span>}
      </div>
      {result.error && <p style={{ color: "var(--bad)" }}>{result.error}</p>}
      {result.job_id && <JobTracker jobId={result.job_id} />}
      {result.data !== undefined && <JsonView value={result.data} open />}
    </div>
  );
}
