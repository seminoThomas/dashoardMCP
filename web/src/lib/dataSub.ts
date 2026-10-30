export type Sub = "widgets" | "boards";
export const SUB_KEY = "anepsa-data-sub";
/** Ambos paneles quedan montados (el borrador del editor y el tablero elegido sobreviven al cambio de sub-vista); solo se oculta el inactivo. */
export const subPanelHidden = (current: Sub, panel: Sub): boolean => current !== panel;
export function readSub(storage?: Pick<Storage, "getItem">): Sub {
  try { return storage?.getItem(SUB_KEY) === "boards" ? "boards" : "widgets"; } catch { return "widgets"; }
}
export function writeSub(storage: Pick<Storage, "setItem"> | undefined, sub: Sub): void {
  try { storage?.setItem(SUB_KEY, sub); } catch { /* sin storage: no pasa nada */ }
}
