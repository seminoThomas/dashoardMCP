// Los tipos viven en el servidor; la SPA solo los importa (se borran al compilar).
export type { ToolInfo, ToolResult } from "../../../server/src/tools";
export type { PublicApproval } from "../../../server/src/approvals";
export type { CatalogSnapshot as Catalog } from "../../../server/src/toolService";
export type { ChatEvent } from "../../../server/src/chatLoop";
