/** WBU-02/WBU-09: el gráfico (ResponsiveContainer) solo se monta con la vista activa y un resultado listo; el estado vive afuera. */
export const shouldMountChart = (o: { active: boolean; phase: "idle" | "loading" | "ok" | "error"; hasRun: boolean }): boolean =>
  o.active && o.phase === "ok" && o.hasRun;
