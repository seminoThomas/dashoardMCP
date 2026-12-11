export type DashboardConfig = {
  mcpUrl: string;
  mcpKey: string;
  helmcodeApiKey: string;
  helmcodeBaseUrl: string;
  dashboardToken: string;
  host: string;
  port: number;
  defaultModel: string;
  dataDir: string;
};

type Env = Record<string, string | undefined>;

const MIN_TOKEN_LENGTH = 16;
const REQUIRED = ["MCP_HTTP_KEY", "HELMCODE_API_KEY", "DASHBOARD_TOKEN"] as const;

function parsePort(raw: string | undefined): number {
  const n = Number(raw?.trim());
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : 8788;
}

export function loadConfig(env: Env): DashboardConfig {
  const missing = REQUIRED.filter((name) => !env[name]?.trim());
  if (missing.length > 0) {
    throw new Error(`Faltan variables de entorno: ${missing.join(", ")}. Ver .env.example.`);
  }
  const dashboardToken = env.DASHBOARD_TOKEN!.trim();
  if (dashboardToken.length < MIN_TOKEN_LENGTH) {
    throw new Error(`DASHBOARD_TOKEN demasiado corto (mínimo ${MIN_TOKEN_LENGTH} caracteres).`);
  }
  return {
    mcpUrl: env.MCP_URL?.trim() || "http://127.0.0.1:8787/mcp",
    mcpKey: env.MCP_HTTP_KEY!.trim(),
    helmcodeApiKey: env.HELMCODE_API_KEY!.trim(),
    helmcodeBaseUrl: (env.HELMCODE_BASE_URL?.trim() || "https://api.helmcode.com/v1").replace(/\/+$/, ""),
    dashboardToken,
    host: env.DASHBOARD_HOST?.trim() || "127.0.0.1",
    port: parsePort(env.DASHBOARD_PORT),
    defaultModel: env.DASHBOARD_DEFAULT_MODEL?.trim() || "qwen3.6",
    dataDir: env.DASHBOARD_DATA_DIR?.trim() || "./data",
  };
}
