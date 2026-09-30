import { Component, type ReactNode } from "react";

type Props = { name: string; children: ReactNode };
type State = { error: Error | null };

/** Aísla cada vista: si una falla al renderizar, el resto de la app sigue funcionando. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(`[dashboard] la vista "${this.props.name}" falló:`, error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="panel crash" role="alert">
        <h3 style={{ marginTop: 0 }}>Algo falló en {this.props.name}</h3>
        <p className="muted">Las otras pestañas siguen funcionando. Podés reintentar esta vista.</p>
        <details>
          <summary className="muted">Detalle técnico</summary>
          <pre className="json">{this.state.error.message}</pre>
        </details>
        <button className="btn" style={{ marginTop: 12 }} onClick={() => this.setState({ error: null })}>
          Reintentar
        </button>
      </div>
    );
  }
}
