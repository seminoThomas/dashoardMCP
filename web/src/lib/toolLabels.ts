// Nombres amigables (lenguaje de negocio) para las tools del catálogo del MCP.
// Fuente de verdad para la SPA; openspec/changes/widget-builder-ux/tool-titles.json es su copia para poner `title` en el MCP.

export const DOMAIN_LABELS: Record<string, string> = {
  conversations: "Conversaciones",
  handoff: "Derivaciones a humano",
  followup: "Seguimientos",
  intake: "Levantamientos",
  crm: "CRM",
  faq: "Preguntas frecuentes",
  plates: "Placas y etiquetas",
  vehicles: "Vehículos",
  delivery: "Entregas",
  obs: "Métricas y monitoreo",
  jira: "Jira",
  confluence: "Confluence",
  jobs: "Tareas en segundo plano",
  otros: "Otras",
};

export const TOOL_TITLES: Record<string, string> = {
  // conversations
  conversations__sessions_list: "Conversaciones (lista)",
  conversations__sessions_get: "Resumen de una conversación",
  conversations__sessions_timeline: "Línea de tiempo de una conversación",
  conversations__sessions_history: "Mensajes de una conversación",
  conversations__sessions_state: "Estado actual de una conversación",
  conversations__sessions_active: "Conversaciones activas",
  conversations__intents_classifications: "Intenciones detectadas (detalle)",
  conversations__intents_distribution: "Distribución de intenciones",
  conversations__intents_misroutes: "Posibles errores de clasificación",
  conversations__intents_classify: "Probar la clasificación de un mensaje",
  // handoff
  handoff__handoffs_list: "Derivaciones a humano (lista)",
  handoff__handoffs_get: "Detalle de una derivación",
  handoff__handoffs_stats: "Derivaciones por motivo o sentimiento",
  handoff__handoffs_sentiment_trend: "Sentimiento en derivaciones (evolución)",
  handoff__handoffs_error_rate: "Derivaciones por error del bot",
  handoff__handoffs_response_time: "Tiempo de respuesta de los asesores",
  // followup
  followup__followups_list: "Seguimientos (lista)",
  followup__followups_no_quote_sent: "Seguimientos sin cotización enviada",
  followup__followups_missing_folio: "Negocios sin folio de orden de trabajo",
  followup__workorders_get: "Orden de trabajo (detalle)",
  followup__workorders_status_timeline: "Historial de estados de una orden de trabajo",
  // intake
  intake__intakes_list: "Levantamientos (lista)",
  intake__intakes_get: "Levantamiento (detalle)",
  intake__intakes_incomplete: "Levantamientos incompletos",
  intake__exceptions_list: "Levantamientos transferidos a humano",
  intake__catalog_services: "Catálogo de servicios",
  intake__catalog_services_search: "Buscar en el catálogo de servicios",
  intake__routing_advisor: "Asesor asignado según el área",
  intake__intakes_checklist: "Checklist de un levantamiento",
  // crm
  crm__contacts_by_phone: "Contacto por teléfono",
  crm__contacts_by_email: "Contacto por correo",
  crm__contacts_summary: "Resumen de un contacto",
  crm__contacts_conversations: "Conversaciones de un contacto",
  crm__owners_list: "Asesores (lista)",
  crm__owners_slack: "Usuario de Slack de un asesor",
  crm__phone_normalize: "Normalizar un teléfono",
  crm__contacts_notes_list: "Notas de un contacto",
  crm__contacts_tasks_list: "Tareas de un contacto",
  crm__contacts_calls_list: "Llamadas de un contacto",
  crm__contacts_emails_list: "Correos de un contacto",
  crm__tickets_list: "Tickets (lista)",
  crm__tickets_get: "Ticket (detalle)",
  crm__deals_list: "Negocios (lista)",
  crm__deals_get: "Negocio (detalle)",
  crm__pipeline_stats: "Embudo de negocios por etapa",
  // faq
  faq__faq_search: "Buscar en preguntas frecuentes",
  faq__faq_unanswered: "Preguntas sin respuesta",
  faq__faq_coverage: "Cobertura de preguntas frecuentes",
  // plates
  plates__plates_calculate: "Calcular el precio de placas",
  plates__plates_catalog: "Catálogo de placas y etiquetas",
  plates__plates_variants: "Variantes de un producto",
  plates__plates_blocked: "Cotizaciones de placas bloqueadas",
  plates__images_get_analysis: "Análisis de las imágenes de una conversación",
  // vehicles
  vehicles__vehicles_calculate: "Calcular la inspección de un vehículo",
  vehicles__vehicles_market_range: "Rango de precio de mercado de un vehículo",
  vehicles__vehicles_purposes: "Propósitos de valuación",
  vehicles__vehicles_normalize: "Normalizar marca y modelo",
  // delivery
  delivery__quotes_get: "Cotización por folio",
  delivery__quotes_pdf: "PDF de una cotización",
  delivery__deliveries_list: "Respuestas enviadas al cliente",
  delivery__emails_list: "Correos de cotización enviados",
  delivery__quotes_time_to_quote: "Tiempo hasta enviar la cotización",
  // obs
  obs__metrics_funnel: "Embudo de conversión",
  obs__metrics_latency: "Tiempo de respuesta del bot",
  obs__metrics_handoff_rate: "Tasa de derivación a humano",
  obs__metrics_conversion: "Conversión de cotización a negocio cerrado",
  obs__errors_list: "Errores de los flujos",
  obs__ai_runs: "Corridas de los agentes de IA",
  obs__flow_health: "Salud de un flujo",
  obs__flow_failures: "Fallas recientes de un flujo",
  obs__flow_failure_hotspots: "Dónde falla más un flujo",
  // jira
  jira__projects_list: "Proyectos de Jira",
  jira__issues_search: "Buscar tareas en Jira",
  jira__issue_get: "Tarea de Jira (detalle)",
  jira__issue_comments_list: "Comentarios de una tarea de Jira",
  jira__project_statuses: "Estados de un proyecto de Jira",
  // confluence
  confluence__spaces_list: "Espacios de Confluence",
  confluence__pages_search: "Buscar páginas en Confluence",
  confluence__page_get: "Contenido de una página de Confluence",
  confluence__page_children_list: "Subpáginas de una página de Confluence",
  // jobs
  jobs__jobs_get: "Estado de una tarea en segundo plano",
  jobs__jobs_list: "Tareas en segundo plano (lista)",
  // escrituras (no se usan como fuente, pero aparecen en «No disponibles»)
  handoff__handoffs_create: "Crear una derivación a humano",
  crm__contacts_note_create: "Crear una nota en un contacto",
  crm__contacts_task_create: "Crear una tarea en un contacto",
  crm__tickets_create: "Crear un ticket",
  faq__faq_documents_upsert: "Cargar preguntas frecuentes",
  plates__plates_quote_create: "Generar la cotización de placas",
  plates__images_analyze: "Analizar las imágenes del cliente",
  vehicles__vehicles_quote_create: "Generar la cotización de un vehículo",
  delivery__quotes_resend: "Reenviar una cotización",
  delivery__sessions_send_message: "Enviar un mensaje al cliente",
  delivery__sessions_pause_bot: "Pausar al bot en una conversación",
  delivery__sessions_resume_bot: "Reanudar al bot en una conversación",
  delivery__followups_nudge: "Disparar un seguimiento",
};

const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const humanize = (s: string) => capitalize(s.replace(/_+/g, " ").trim());

export function domainLabel(domain: string): string {
  return Object.hasOwn(DOMAIN_LABELS, domain) ? DOMAIN_LABELS[domain] : humanize(domain);
}

/** Etiqueta para mostrar: title del MCP → diccionario → nombre sin prefijo de dominio, legible. */
export function toolLabel(tool: { name: string; title?: string }): string {
  const title = tool.title?.trim();
  if (title) return title;
  if (Object.hasOwn(TOOL_TITLES, tool.name)) return TOOL_TITLES[tool.name];
  const i = tool.name.indexOf("__");
  return humanize(i >= 0 ? tool.name.slice(i + 2) : tool.name);
}
