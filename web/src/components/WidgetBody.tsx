import { formatNumber } from "../lib/format";
import type { Bar, Part, View } from "../lib/widgetViews";

function Stats({ items }: { items: { label: string; value: string }[] }) {
  return (
    <div className="stats">
      {items.map((s) => (
        <div key={s.label} className="stat">
          <div className="stat-value">{s.value}</div>
          <div className="stat-label">{s.label}</div>
        </div>
      ))}
    </div>
  );
}

function Bars({ title, bars }: { title?: string; bars: Bar[] }) {
  const max = Math.max(...bars.map((b) => b.value), 0);
  return (
    <div className="bars">
      {title && <div className="part-title">{title}</div>}
      {bars.map((b) => (
        <div key={b.label} className="bar-row" title={`${b.label}: ${b.display ?? formatNumber(b.value)}`}>
          <span className="bar-label">{b.label}</span>
          <span className="bar-track">
            <span className="bar-fill" style={{ width: max > 0 ? `${Math.max((b.value / max) * 100, b.value > 0 ? 2 : 0)}%` : 0 }} />
          </span>
          <span className="bar-value">{b.display ?? formatNumber(b.value)}</span>
        </div>
      ))}
    </div>
  );
}

function Table({ columns, rows }: { columns: string[]; rows: string[][] }) {
  return (
    <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((cell, j) => (
                <td key={j}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PartView({ part }: { part: Part }) {
  switch (part.kind) {
    case "stats":
      return <Stats items={part.items} />;
    case "bars":
      return part.bars.length > 0 ? <Bars title={part.title} bars={part.bars} /> : null;
    case "table":
      return part.rows.length > 0 ? <Table columns={part.columns} rows={part.rows} /> : null;
  }
}

export function WidgetBody({ view }: { view: View }) {
  switch (view.kind) {
    case "unavailable":
      return (
        <div className="unavailable">
          <span className="badge async">Próximamente</span>
          <p>Esta métrica todavía no está disponible.</p>
          <p className="muted">{view.reason}</p>
        </div>
      );
    case "failed":
      return (
        <div className="widget-error">
          <p>n8n no pudo leer la fuente de estos datos.</p>
          <p className="muted">{view.message}</p>
        </div>
      );
    case "empty":
      return <p className="muted empty">Sin datos en este período.</p>;
    case "composite":
      return (
        <div className="parts">
          {view.parts.map((p, i) => (
            <PartView key={i} part={p} />
          ))}
          {view.notes.map((n) => (
            <p key={n} className="note">
              {n}
            </p>
          ))}
        </div>
      );
    default:
      return <PartView part={view} />;
  }
}
