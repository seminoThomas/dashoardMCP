import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DOMAIN_LABELS, TOOL_TITLES, domainLabel, toolLabel } from "./toolLabels";

// Catálogo real del MCP (82 de lectura + 13 de escritura).
const READ_TOOLS = `conversations__sessions_list conversations__sessions_get conversations__sessions_timeline conversations__sessions_history
conversations__sessions_state conversations__sessions_active conversations__intents_classifications conversations__intents_distribution
conversations__intents_misroutes conversations__intents_classify handoff__handoffs_list handoff__handoffs_get handoff__handoffs_stats
handoff__handoffs_sentiment_trend handoff__handoffs_error_rate handoff__handoffs_response_time followup__followups_list
followup__followups_no_quote_sent followup__followups_missing_folio followup__workorders_get followup__workorders_status_timeline
intake__intakes_list intake__intakes_get intake__intakes_incomplete intake__exceptions_list intake__catalog_services
intake__catalog_services_search intake__routing_advisor intake__intakes_checklist crm__contacts_by_phone crm__contacts_by_email
crm__contacts_summary crm__contacts_conversations crm__owners_list crm__owners_slack crm__phone_normalize crm__contacts_notes_list
crm__contacts_tasks_list crm__contacts_calls_list crm__contacts_emails_list crm__tickets_list crm__tickets_get crm__deals_list
crm__deals_get crm__pipeline_stats faq__faq_search faq__faq_unanswered faq__faq_coverage plates__plates_calculate plates__plates_catalog
plates__plates_variants plates__plates_blocked plates__images_get_analysis vehicles__vehicles_calculate vehicles__vehicles_market_range
vehicles__vehicles_purposes vehicles__vehicles_normalize delivery__quotes_get delivery__quotes_pdf delivery__deliveries_list
delivery__emails_list delivery__quotes_time_to_quote obs__metrics_funnel obs__metrics_latency obs__metrics_handoff_rate
obs__metrics_conversion obs__errors_list obs__ai_runs obs__flow_health obs__flow_failures obs__flow_failure_hotspots jira__projects_list
jira__issues_search jira__issue_get jira__issue_comments_list jira__project_statuses confluence__spaces_list confluence__pages_search
confluence__page_get confluence__page_children_list jobs__jobs_get jobs__jobs_list`.split(/\s+/);
const WRITE_TOOLS = `handoff__handoffs_create crm__contacts_note_create crm__contacts_task_create crm__tickets_create faq__faq_documents_upsert
plates__plates_quote_create plates__images_analyze vehicles__vehicles_quote_create delivery__quotes_resend delivery__sessions_send_message
delivery__sessions_pause_bot delivery__sessions_resume_bot delivery__followups_nudge`.split(/\s+/);

const tool = (name: string, title?: string) => ({ name, ...(title ? { title } : {}) });

test("el diccionario cubre las 82 tools de lectura y las 13 de escritura", () => {
  assert.equal(READ_TOOLS.length, 82);
  assert.equal(WRITE_TOOLS.length, 13);
  for (const n of [...READ_TOOLS, ...WRITE_TOOLS]) assert.ok(TOOL_TITLES[n], `falta título de ${n}`);
});

test("títulos: sin jerga técnica, no vacíos y sin repetirse", () => {
  const titles = Object.values(TOOL_TITLES);
  for (const t of titles) { assert.ok(t.trim().length > 3); assert.ok(!t.includes("_"), t); }
  assert.equal(new Set(titles).size, titles.length, "hay títulos repetidos");
});

test("todo dominio de una tool tiene etiqueta", () => {
  for (const n of Object.keys(TOOL_TITLES)) assert.ok(DOMAIN_LABELS[n.split("__")[0]], `falta dominio de ${n}`);
});

test("etiquetas pedidas explícitamente", () => {
  assert.equal(toolLabel(tool("crm__deals_list")), "Negocios (lista)");
  assert.equal(toolLabel(tool("obs__metrics_handoff_rate")), "Tasa de derivación a humano");
  assert.equal(domainLabel("conversations"), "Conversaciones");
  assert.equal(domainLabel("crm"), "CRM");
  assert.equal(domainLabel("delivery"), "Entregas");
  assert.equal(domainLabel("followup"), "Seguimientos");
  assert.equal(domainLabel("handoff"), "Derivaciones a humano");
});

test("toolLabel: title del MCP > diccionario > fallback legible", () => {
  assert.equal(toolLabel(tool("crm__deals_list", "Lista de negocios del MCP")), "Lista de negocios del MCP");
  assert.equal(toolLabel(tool("crm__deals_list", "   ")), "Negocios (lista)");
  assert.equal(toolLabel(tool("nuevo__reporte_ventas_mensual")), "Reporte ventas mensual");
  assert.equal(toolLabel(tool("suelta")), "Suelta");
});

test("domainLabel: fallback capitalizado", () => {
  assert.equal(domainLabel("nuevo_dominio"), "Nuevo dominio");
  assert.equal(domainLabel("otros"), "Otras");
});

test("tool-titles.json (openspec/changes/widget-builder-ux) no diverge del diccionario", () => {
  const path = fileURLToPath(new URL("../../../openspec/changes/widget-builder-ux/tool-titles.json", import.meta.url));
  const json = JSON.parse(readFileSync(path, "utf8")) as { domains: Record<string, string>; tools: Record<string, string> };
  assert.deepEqual(json.domains, DOMAIN_LABELS);
  assert.deepEqual(json.tools, TOOL_TITLES);
});

test("domainLabel/toolLabel: nombres del prototipo no devuelven funciones", () => {
  assert.equal(domainLabel("constructor"), "Constructor");
  assert.equal(typeof toolLabel({ name: "toString" }), "string");
  assert.equal(toolLabel({ name: "toString" }), "ToString");
});
