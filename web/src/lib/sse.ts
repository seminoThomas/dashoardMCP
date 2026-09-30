export type SseEvent = { event: string; data: string };

/** Parser incremental de Server-Sent Events: acepta chunks partidos en cualquier punto. */
export function createSseParser() {
  let buffer = "";
  return {
    feed(chunk: string): SseEvent[] {
      buffer = (buffer + chunk).replace(/\r\n/g, "\n");
      const events: SseEvent[] = [];
      let idx: number;
      while ((idx = buffer.indexOf("\n\n")) !== -1) {
        const raw = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        let event = "message";
        const data: string[] = [];
        for (const line of raw.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""));
        }
        if (data.length > 0) events.push({ event, data: data.join("\n") });
      }
      return events;
    },
  };
}
