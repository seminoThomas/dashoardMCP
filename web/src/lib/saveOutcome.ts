import type { SaveResult } from "./boardSaver";

export const DELETED_BY_OTHER = "El tablero fue borrado por otra persona";

export type SaveOutcome = {
  ok: boolean;
  /** `null` = limpiar el aviso; `undefined` = no tocarlo (conflicto/obsoleto los maneja el saver). */
  message: string | null | undefined;
  /** El tablero cargado ya no existe en el servidor: hay que soltarlo del saver (`load(null)`). */
  clearBoard: boolean;
  reloadList: boolean;
  closeEditor: boolean;
};

/** Decisión pura sobre qué hace la pantalla con el resultado de un guardado (BAJO-10). */
export function decideSaveOutcome(r: SaveResult): SaveOutcome {
  if (r.status === "ok") return { ok: true, message: null, clearBoard: false, reloadList: false, closeEditor: false };
  if (r.status === "error") {
    if (r.code === "not_found") return { ok: false, message: DELETED_BY_OTHER, clearBoard: true, reloadList: true, closeEditor: true };
    return { ok: false, message: r.message, clearBoard: false, reloadList: false, closeEditor: false };
  }
  return { ok: false, message: undefined, clearBoard: false, reloadList: false, closeEditor: false };
}
