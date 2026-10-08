/**
 * Aplica un borrador de widget a la lista de widgets del tablero POR ID (nunca por índice):
 * sin id agrega al final; con id reemplaza ese widget. Si el id ya no está (se quitó mientras el editor
 * estaba abierto, o la versión del servidor es distinta) lanza, para que el guardado lo muestre y no se pierda la edición.
 */
export function applyWidgetDraft<W extends { id?: string }>(widgets: readonly W[], draft: W): W[] {
  if (draft.id === undefined) return [...widgets, draft];
  if (!widgets.some((w) => w.id === draft.id)) {
    throw new Error("El widget que estabas editando ya no existe en el tablero. Cancelá y volvé a abrirlo.");
  }
  return widgets.map((w) => (w.id === draft.id ? draft : w));
}
