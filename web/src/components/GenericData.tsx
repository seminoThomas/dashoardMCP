import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { detectShape } from "../lib/dataShape";
import { JsonView } from "./JsonView";

const fmt = (v: unknown) => (v === null || v === undefined ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v));

export function GenericData({ data }: { data: unknown }) {
  const shape = detectShape(data);

  switch (shape.kind) {
    case "empty":
      return <p className="muted">Sin datos en este período.</p>;
    case "scalar":
      return <strong style={{ fontSize: 28 }}>{fmt(shape.value)}</strong>;
    case "kv":
      return (
        <>
          <dl className="kv">
            {shape.entries.map(([k, v]) => (
              <div key={k} style={{ display: "contents" }}>
                <dt>{k}</dt>
                <dd>{fmt(v)}</dd>
              </div>
            ))}
          </dl>
          <JsonView value={data} />
        </>
      );
    case "bars":
      return (
        <>
          <div style={{ width: "100%", height: 220 }}>
            <ResponsiveContainer>
              <BarChart data={shape.rows} margin={{ top: 4, right: 8, bottom: 4, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey={shape.label} tick={{ fontSize: 11, fill: "var(--muted)" }} />
                <YAxis tick={{ fontSize: 11, fill: "var(--muted)" }} />
                <Tooltip />
                <Bar dataKey={shape.value} fill="var(--accent)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <JsonView value={data} />
        </>
      );
    case "table":
      return (
        <>
          <div style={{ overflow: "auto", maxHeight: 280 }}>
            <table className="data">
              <thead>
                <tr>
                  {shape.columns.map((c) => (
                    <th key={c}>{c}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shape.rows.slice(0, 50).map((row, i) => (
                  <tr key={i}>
                    {shape.columns.map((c) => (
                      <td key={c}>{fmt(row[c])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shape.rows.length > 50 && <p className="muted">Mostrando 50 de {shape.rows.length} filas.</p>}
        </>
      );
  }
}
