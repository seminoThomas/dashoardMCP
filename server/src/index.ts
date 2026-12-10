import "dotenv/config";
import { resolve } from "node:path";
import { serve } from "@hono/node-server";
import { ApprovalStore } from "./approvals.js";
import { createApp } from "./app.js";
import { openFileBoardStore } from "./boardStore.js";
import type { ChatResume } from "./chatLoop.js";
import { loadConfig } from "./config.js";
import { createHelmcodeClient } from "./helmcode.js";
import { createMcpGateway } from "./mcpGateway.js";
import { ToolService } from "./toolService.js";

const config = loadConfig(process.env);
const dataDir = resolve(process.cwd(), config.dataDir);
const boards = await openFileBoardStore({ dir: dataDir });

const tools = new ToolService<ChatResume>({
  gateway: createMcpGateway({ url: config.mcpUrl, key: config.mcpKey }),
  approvals: new ApprovalStore<ChatResume>(),
});
const llm = createHelmcodeClient({ apiKey: config.helmcodeApiKey, baseUrl: config.helmcodeBaseUrl });
const app = createApp({
  token: config.dashboardToken,
  defaultModel: config.defaultModel,
  tools,
  llm,
  secrets: [config.mcpKey, config.helmcodeApiKey, config.dashboardToken],
  boards,
});

serve({ fetch: app.fetch, hostname: config.host, port: config.port }, (info) => {
  // Nunca se loguean keys ni el token.
  console.log(`anepsa-dashboard (API) escuchando en http://${config.host}:${info.port} → MCP ${config.mcpUrl} · tableros en ${dataDir}`);
});
