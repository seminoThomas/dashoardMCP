export function JsonView({ value, open = false }: { value: unknown; open?: boolean }) {
  return (
    <details open={open}>
      <summary className="muted">JSON</summary>
      <pre className="json">{JSON.stringify(value, null, 2)}</pre>
    </details>
  );
}
