import type { WidgetConfig, WidgetInput } from "./boardTypes";
type W = Pick<WidgetInput, "layout"> & { id?: string };
export const sortedWidgets = <T extends W>(ws: T[]): T[] => ws.map((w, i) => ({ w, i })).sort((a, b) => a.w.layout.order - b.w.layout.order || a.i - b.i).map((x) => x.w);
export function moveWidget<T extends W>(ws: T[], id: string, dir: "up" | "down"): T[] {
  const s = sortedWidgets(ws);
  const i = s.findIndex((w) => w.id === id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= s.length) return ws;
  const a = s[i], b = s[j];
  if (new Set(ws.map((x) => x.layout.order)).size < ws.length) {          // order duplicados: renumerar 0..n-1 según el orden visual y recién ahí intercambiar
    const rank = new Map<T, number>(s.map((x, k) => [x, k === i ? j : k === j ? i : k]));
    return ws.map((x) => ({ ...x, layout: { ...x.layout, order: rank.get(x)! } }));
  }
  return ws.map((w) => (w === a ? { ...w, layout: { ...w.layout, order: b.layout.order } } : w === b ? { ...w, layout: { ...w.layout, order: a.layout.order } } : w));
}
export const nextOrder = (ws: W[]): number => (ws.length ? Math.max(...ws.map((w) => w.layout.order)) + 1 : 0);
export const cardClass = (w: W): string => (w.layout.span === 2 ? "card widget span-2" : "card widget");
export type { WidgetConfig };
