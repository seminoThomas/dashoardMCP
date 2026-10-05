export class RunRegistry {
  private ids = new Map<string, number>();
  start(id: string): number { const n = (this.ids.get(id) ?? 0) + 1; this.ids.set(id, n); return n; }
  isCurrent(id: string, n: number): boolean { return this.ids.get(id) === n; }
}
