export type JobInfo = { status: "pending" | "running" | "done" | "error"; result?: unknown; error?: string };
export type PollOutcome = { outcome: "done" | "error" | "timeout"; job?: JobInfo };

/** Consulta un job async hasta que termina o se agota el tiempo. */
export async function pollJob(
  fetchJob: () => Promise<JobInfo | undefined>,
  opts: { intervalMs: number; timeoutMs: number; sleep?: (ms: number) => Promise<void>; now?: () => number },
): Promise<PollOutcome> {
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const start = now();
  while (true) {
    const job = await fetchJob();
    if (job?.status === "done") return { outcome: "done", job };
    if (job?.status === "error") return { outcome: "error", job };
    if (now() - start >= opts.timeoutMs) return { outcome: "timeout", job };
    await sleep(opts.intervalMs);
  }
}
