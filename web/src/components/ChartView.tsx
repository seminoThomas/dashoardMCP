import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ChartModel } from "../lib/chartModel";
import { formatByUnit } from "../lib/format";

const color = (index: number) => `var(--series-${(index % 8) + 1})`;

function Warnings({ warnings }: { warnings: ChartModel["warnings"] }) {
  if (warnings.length === 0) return null;
  const ordered = [...warnings.filter((w) => w.severity === "warn"), ...warnings.filter((w) => w.severity === "info")];
  return (
    <ul className="chart-warnings">
      {ordered.map((w, i) => <li key={i} className={`chart-warning ${w.severity}`}>{w.message}</li>)}
    </ul>
  );
}

export default function ChartView({ model }: { model: ChartModel }) {
  if (model.kind === "empty") {
    return <p className="note">{model.reason === "no_rows" ? "Sin datos para mostrar." : "Elegí al menos una medida."}</p>;
  }
  if (model.kind === "pie") {
    return (
      <div>
        <div className="chart-box">
          <ResponsiveContainer width="100%" height="100%" minWidth={280}>
            <PieChart>
              <Pie data={model.data} dataKey="value" nameKey="name" isAnimationActive={false} label>
                {model.data.map((_, i) => <Cell key={i} fill={color(i)} />)}
              </Pie>
              <Tooltip formatter={((value: unknown) => formatByUnit(typeof value === "number" ? value : Number(value), model.unit)) as never} />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </div>
        <Warnings warnings={model.warnings} />
      </div>
    );
  }
  if (model.kind === "table") {
    return (
      <div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>{model.columns.map((c) => <th key={c.key}>{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {model.rows.map((row, i) => (
                <tr key={i}>
                  {model.columns.map((c) => {
                    const v = row[c.key];
                    return <td key={c.key}>{typeof v === "number" || v === null ? formatByUnit(v as number | null, c.unit) : String(v)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {model.truncated && <p className="note">Se muestran las primeras 500 filas.</p>}
        <Warnings warnings={model.warnings} />
      </div>
    );
  }
  // cartesian
  const hasRight = model.series.some((s) => s.axis === "right");
  const tooltip = ((value: unknown, _name: unknown, item: unknown) => {
    const key = (item as { dataKey?: string } | undefined)?.dataKey;
    const unit = key ? model.series.find((s) => s.key === key)?.unit : undefined;
    return formatByUnit(typeof value === "number" ? value : Number(value), unit);
  }) as never;
  const axes = (
    <>
      <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
      <XAxis dataKey="x" tick={{ fontSize: 12 }} />
      <YAxis yAxisId="left" tick={{ fontSize: 12 }} />
      {hasRight && <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 12 }} />}
      <Tooltip formatter={tooltip} />
      <Legend />
    </>
  );
  return (
    <div>
      <div className="chart-box">
        <ResponsiveContainer width="100%" height="100%" minWidth={280}>
          {model.type === "bar" ? (
            <BarChart data={model.data}>
              {axes}
              {model.series.map((s, i) => (
                <Bar key={s.key} dataKey={s.key} name={s.label} fill={color(i)} yAxisId={s.axis} isAnimationActive={false} />
              ))}
            </BarChart>
          ) : (
            <LineChart data={model.data}>
              {axes}
              {model.series.map((s, i) => (
                <Line key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={color(i)} connectNulls={false} yAxisId={s.axis} dot={{ r: 2 }} isAnimationActive={false} />
              ))}
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>
      <Warnings warnings={model.warnings} />
    </div>
  );
}
