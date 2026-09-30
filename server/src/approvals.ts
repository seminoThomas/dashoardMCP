import { createHash, randomUUID } from "node:crypto";

export type Args = Record<string, unknown>;

export type PublicApproval = {
  id: string;
  tool: string;
  args: Args;
  argsHash: string;
  expiresAt: number;
};

export type PendingApproval<C = unknown> = PublicApproval & { context?: C };

export type ClaimResult<C = unknown> =
  | { ok: true; approval: PendingApproval<C> }
  | { ok: false; reason: "not_found" | "expired" | "hash_mismatch" };

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Args)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, canonical(v)]),
    );
  }
  return value;
}

/** sha256 del JSON canónico: el mismo contenido da el mismo hash sin importar el orden de claves. */
export function hashArgs(args: Args): string {
  return createHash("sha256").update(JSON.stringify(canonical(args))).digest("hex");
}

export function toPublic(a: PendingApproval<unknown>): PublicApproval {
  return { id: a.id, tool: a.tool, args: a.args, argsHash: a.argsHash, expiresAt: a.expiresAt };
}

/**
 * Aprobaciones pendientes de escrituras. Los args quedan guardados en el servidor (el cliente
 * solo devuelve el id y el hash que vio), cada aprobación es de un solo uso y vence rápido.
 */
export class ApprovalStore<C = unknown> {
  private entries = new Map<string, PendingApproval<C>>();
  private ttlMs: number;
  private now: () => number;

  constructor(opts: { ttlMs?: number; now?: () => number } = {}) {
    this.ttlMs = opts.ttlMs ?? 5 * 60_000;
    this.now = opts.now ?? Date.now;
  }

  create(input: { tool: string; args: Args; context?: C }): PendingApproval<C> {
    this.purgeExpired();
    const args = structuredClone(input.args);
    const approval: PendingApproval<C> = {
      id: randomUUID(),
      tool: input.tool,
      args,
      argsHash: hashArgs(args),
      expiresAt: this.now() + this.ttlMs,
      context: input.context,
    };
    this.entries.set(approval.id, approval);
    return approval;
  }

  peek(id: string): PendingApproval<C> | undefined {
    return this.entries.get(id);
  }

  /** Un solo uso: cualquier intento (bueno o malo) consume la aprobación. */
  claim(id: string, argsHash: string): ClaimResult<C> {
    const approval = this.entries.get(id);
    if (!approval) return { ok: false, reason: "not_found" };
    this.entries.delete(id);
    if (this.now() >= approval.expiresAt) return { ok: false, reason: "expired" };
    if (hashArgs(approval.args) !== approval.argsHash) return { ok: false, reason: "hash_mismatch" };
    if (approval.argsHash !== argsHash) return { ok: false, reason: "hash_mismatch" };
    return { ok: true, approval };
  }

  deny(id: string): PendingApproval<C> | null {
    const approval = this.entries.get(id) ?? null;
    this.entries.delete(id);
    return approval;
  }

  private purgeExpired(): void {
    for (const [id, approval] of this.entries) {
      if (this.now() >= approval.expiresAt) this.entries.delete(id);
    }
  }
}
