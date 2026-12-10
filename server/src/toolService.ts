import { hashArgs, toPublic, type ApprovalStore, type Args, type PendingApproval, type PublicApproval } from "./approvals.js";
import type { McpGateway } from "./mcpGateway.js";
import type { ToolInfo, ToolResult } from "./tools.js";

export type CatalogSnapshot = { tools: ToolInfo[]; stale: boolean; fetchedAt: number };
export type Scope = "playground" | "chat";

export type GuardedCall =
  | { status: "ok"; result: ToolResult }
  | { status: "approval_required"; approval: PublicApproval }
  | { status: "unknown_tool"; error: string };

export type RunApproved<C> =
  | { status: "executed"; approval: PendingApproval<C>; result: ToolResult }
  | { status: "rejected"; reason: "not_found" | "expired" | "hash_mismatch" | "wrong_scope" | "unknown_tool" };

type Deps<C> = {
  gateway: McpGateway;
  approvals: ApprovalStore<C>;
  now?: () => number;
  catalogTtlMs?: number;
  /** TTL de la caché de lecturas idénticas. 0 la desactiva (el dedupe en vuelo SIGUE activo). Default 30 s. */
  readCacheTtlMs?: number;
  readCacheMax?: number;
};

type ReadEntry = { promise: Promise<ToolResult>; settledAt: number | null };

/**
 * Única puerta hacia las tools: cachea el catálogo, deja pasar las lecturas y convierte
 * cualquier escritura (o tool desconocida) en un pedido de aprobación / rechazo.
 */
export class ToolService<C = unknown> {
  private cache: CatalogSnapshot | null = null;
  private reads = new Map<string, ReadEntry>();

  constructor(private deps: Deps<C>) {}

  private now(): number {
    return this.deps.now?.() ?? Date.now();
  }

  async getCatalog(): Promise<CatalogSnapshot> {
    const ttl = this.deps.catalogTtlMs ?? 60_000;
    if (this.cache && !this.cache.stale && this.now() - this.cache.fetchedAt < ttl) return this.cache;
    try {
      const tools = await this.deps.gateway.listTools();
      this.cache = { tools, stale: false, fetchedAt: this.now() };
    } catch (err) {
      if (!this.cache) throw err;
      this.cache = { ...this.cache, stale: true };
    }
    return this.cache;
  }

  async find(name: string): Promise<ToolInfo | undefined> {
    return (await this.getCatalog()).tools.find((t) => t.name === name);
  }

  requestApproval(tool: string, args: Args, context?: C): PublicApproval {
    return toPublic(this.deps.approvals.create({ tool, args, context }));
  }

  async call(name: string, args: Args): Promise<GuardedCall> {
    const snapshot = await this.getCatalog();
    const info = snapshot.tools.find((t) => t.name === name);
    if (!info) return { status: "unknown_tool", error: `Tool desconocida: ${name}` };
    if (snapshot.stale || !info.readOnly) return { status: "approval_required", approval: this.requestApproval(name, args) };
    return { status: "ok", result: await this.cachedRead(name, args) };
  }

  /** Dedupe en vuelo + TTL corto. Nunca cachea ok:false. Afecta también al chat IA (30 s): aceptado, documentarlo. */
  private cachedRead(name: string, args: Args): Promise<ToolResult> {
    const ttl = this.deps.readCacheTtlMs ?? 30_000;
    const max = this.deps.readCacheMax ?? 200;
    const key = `${name}:${hashArgs(args)}`;
    const hit = this.reads.get(key);
    if (hit) {
      const fresh = hit.settledAt === null || (ttl > 0 && this.now() - hit.settledAt < ttl);   // en vuelo o dentro del TTL
      if (fresh) return hit.promise;
      this.reads.delete(key);
    }
    const entry: ReadEntry = { promise: undefined as unknown as Promise<ToolResult>, settledAt: null };
    entry.promise = this.deps.gateway.callTool(name, args).then(
      (r) => { if (r.ok && ttl > 0) entry.settledAt = this.now(); else if (this.reads.get(key) === entry) this.reads.delete(key); return r; },
      (err) => { if (this.reads.get(key) === entry) this.reads.delete(key); throw err; },
    );
    this.reads.set(key, entry);
    while (this.reads.size > max) this.reads.delete(this.reads.keys().next().value as string);
    return entry.promise;
  }

  private scopeOf(approval: PendingApproval<C>): Scope {
    return approval.context === undefined ? "playground" : "chat";
  }

  async claimAndRun(id: string, argsHash: string, scope: Scope): Promise<RunApproved<C>> {
    const pending = this.deps.approvals.peek(id);
    if (pending && this.scopeOf(pending) !== scope) return { status: "rejected", reason: "wrong_scope" };
    if (pending) {
      const toolInfo = await this.find(pending.tool);
      if (!toolInfo) return { status: "rejected", reason: "unknown_tool" };
    }
    const claim = this.deps.approvals.claim(id, argsHash);
    if (!claim.ok) return { status: "rejected", reason: claim.reason };
    let result: ToolResult;
    try {
      result = await this.deps.gateway.callTool(claim.approval.tool, claim.approval.args);
    } finally {
      // Una escritura aprobada ya se ejecutó (con ok true o false, o incluso si la llamada falló a mitad de camino):
      // cualquier lectura cacheada o en vuelo puede estar desactualizada. Se vacía TODO para que las lecturas
      // posteriores arranquen de cero y no compartan promesas anteriores a la escritura. Los rechazos
      // (hash_mismatch, expired, etc.) retornan antes y no llegan acá, así que no invalidan nada.
      this.reads.clear();
    }
    return { status: "executed", approval: claim.approval, result };
  }

  deny(id: string, scope: Scope): PendingApproval<C> | null {
    const pending = this.deps.approvals.peek(id);
    if (!pending || this.scopeOf(pending) !== scope) return null;
    return this.deps.approvals.deny(id);
  }
}
