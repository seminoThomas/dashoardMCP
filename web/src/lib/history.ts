type Msg = { role: "user" | "assistant"; content: string };

/**
 * Recorta el historial para no superar los límites del servidor (cantidad de mensajes y largo de cada uno).
 * Conserva los últimos `maxMessages`, trunca cada contenido y descarta los assistant iniciales
 * para que la conversación siempre empiece con un mensaje del usuario.
 */
export function trimHistory(messages: Msg[], opts: { maxMessages?: number; maxChars?: number } = {}): Msg[] {
  const { maxMessages = 40, maxChars = 20_000 } = opts;
  const out = messages.slice(-maxMessages).map((m) => ({ role: m.role, content: m.content.slice(0, maxChars) }));
  const firstUser = out.findIndex((m) => m.role === "user");
  return firstUser === -1 ? [] : out.slice(firstUser);
}
