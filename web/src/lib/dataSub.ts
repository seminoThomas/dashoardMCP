export type Sub = "widgets" | "boards";
export const SUB_KEY = "anepsa-data-sub";
export function readSub(storage?: Pick<Storage, "getItem">): Sub {
  try { return storage?.getItem(SUB_KEY) === "boards" ? "boards" : "widgets"; } catch { return "widgets"; }
}
export function writeSub(storage: Pick<Storage, "setItem"> | undefined, sub: Sub): void {
  try { storage?.setItem(SUB_KEY, sub); } catch { /* sin storage: no pasa nada */ }
}
