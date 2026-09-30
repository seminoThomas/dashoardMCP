import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { parseToolResult, toToolInfo, type ToolInfo, type ToolResult } from "./tools.js";

export interface McpGateway {
  listTools(): Promise<ToolInfo[]>;
  callTool(name: string, args: Record<string, unknown>): Promise<ToolResult>;
}

/**
 * Cliente del Anepsa MCP por Streamable HTTP. El MCP corre stateless (no guarda sesiones),
 * así que se abre una conexión por operación y se cierra al terminar.
 */
export function createMcpGateway(opts: { url: string; key: string }): McpGateway {
  async function withClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
    const client = new Client({ name: "anepsa-dashboard", version: "0.1.0" });
    const transport = new StreamableHTTPClientTransport(new URL(opts.url), {
      requestInit: { headers: { "X-MCP-Key": opts.key } },
    });
    await client.connect(transport);
    try {
      return await fn(client);
    } finally {
      await client.close().catch(() => undefined);
    }
  }

  return {
    async listTools() {
      return withClient(async (client) => {
        const tools: ToolInfo[] = [];
        let cursor: string | undefined;
        do {
          const page = await client.listTools(cursor ? { cursor } : undefined);
          tools.push(...page.tools.map((t) => toToolInfo(t as Parameters<typeof toToolInfo>[0])));
          cursor = page.nextCursor;
        } while (cursor);
        return tools;
      });
    },

    async callTool(name, args) {
      try {
        return await withClient(async (client) => {
          const res = await client.callTool({ name, arguments: args });
          return parseToolResult(res as Parameters<typeof parseToolResult>[0]);
        });
      } catch (err) {
        return { ok: false, error: `Fallo al llamar al MCP (${name}): ${err instanceof Error ? err.message : String(err)}` };
      }
    },
  };
}
