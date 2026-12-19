// Composio and Pipedream catalog adapters. Keys come only from env.
"use strict";

function composioKey() { return String(process.env.COMPOSIO_API_KEY || ""); }
function pipedreamId() { return String(process.env.PIPEDREAM_CLIENT_ID || ""); }
function pipedreamSecret() { return String(process.env.PIPEDREAM_CLIENT_SECRET || ""); }

const OPTIONAL = Object.freeze({ n8n:"n8n", tiktok:"TikTok", metricool:"Metricool",
  canva:"Canva", figma:"Figma", higgsfield:"Higgsfield" });
function optional(id) { return Object.hasOwn(OPTIONAL,id); }

const BUILTIN = [
  ...Object.entries(OPTIONAL).map(([id,name]) => ({id,kind:"mcp",name,provider:id,
    description:"Собствен MCP адрес или адрес от Composio. Всяко действие изисква одобрение.",auth:"optional"})),
  { id: "mcp-custom", kind: "mcp", name: "Custom MCP", description: "Добавя MCP сървър по HTTPS URL без нов deploy.", provider: "custom", auth: "optional" },
  { id: "notion", kind: "oauth", name: "Notion", description: "Бележки и бази в Notion чрез OAuth 2.1 PKCE.", provider: "notion", auth: "oauth" },
  { id: "composio", kind: "adapter", name: "Composio", description: "Каталог инструменти през Composio.", provider: "composio", auth: "api_key" },
  { id: "pipedream", kind: "adapter", name: "Pipedream", description: "Конектори през Pipedream Connect.", provider: "pipedream", auth: "oauth_client" },
  { id: "skill-crm-docs", kind: "skill", name: "CRM документи", description: "PDF, договори и файлове от CRM – тялото се зарежда само при нужда.", provider: "skill", auth: "none" },
  { id: "skill-notion", kind: "skill", name: "Notion workspace", description: "Инструкции за работа с Notion след свързване.", provider: "skill", auth: "oauth" }
];

async function fetchJson(url, init) {
  const r = await fetch(url, Object.assign({ signal: AbortSignal.timeout(5000) }, init || {}));
  const j = await r.json().catch(() => null);
  return { ok: r.ok, status: r.status, json: j };
}

async function listComposio() {
  const key = composioKey();
  if (!key) return { ok: true, configured: false, items: [] };
  try {
    const r = await fetchJson("https://backend.composio.dev/api/v3/tools?limit=40", {
      headers: { "x-api-key": key, Accept: "application/json" }
    });
    const items = Array.isArray(r.json && (r.json.items || r.json.tools || r.json.data))
      ? (r.json.items || r.json.tools || r.json.data)
      : [];
    return {
      ok: true,
      configured: true,
      items: items.slice(0, 40).map((t) => ({
        id: "composio:" + String(t.slug || t.name || t.id || "tool"),
        kind: "adapter",
        name: String(t.name || t.slug || "Composio tool"),
        description: String(t.description || "Composio tool").slice(0, 240),
        provider: "composio"
      }))
    };
  } catch (e) {
    return { ok: false, configured: true, error: "composio_unreachable", items: [] };
  }
}

async function listPipedream() {
  const id = pipedreamId();
  const secret = pipedreamSecret();
  if (!id || !secret) return { ok: true, configured: false, items: [] };
  try {
    const tok = await fetchJson("https://api.pipedream.com/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ grant_type: "client_credentials", client_id: id, client_secret: secret })
    });
    if (!tok.ok || !tok.json || !tok.json.access_token) return { ok: false, configured: true, error: "pipedream_auth", items: [] };
    const apps = await fetchJson("https://api.pipedream.com/v1/apps?limit=40", {
      headers: { Authorization: "Bearer " + tok.json.access_token, Accept: "application/json" }
    });
    const rows = Array.isArray(apps.json && (apps.json.data || apps.json.apps)) ? (apps.json.data || apps.json.apps) : [];
    return {
      ok: true,
      configured: true,
      items: rows.slice(0, 40).map((a) => ({
        id: "pipedream:" + String(a.id || a.name_slug || a.name),
        kind: "adapter",
        name: String(a.name || a.name_slug || "Pipedream app"),
        description: String(a.description || "Pipedream connector").slice(0, 240),
        provider: "pipedream"
      }))
    };
  } catch (e) {
    return { ok: false, configured: true, error: "pipedream_unreachable", items: [] };
  }
}

async function marketplaceCatalog() {
  const [c, p] = await Promise.all([listComposio(), listPipedream()]);
  return {
    builtin: BUILTIN.slice(),
    composio: c,
    pipedream: p,
    items: BUILTIN.concat(c.items || [], p.items || [])
  };
}

module.exports = { OPTIONAL, optional, BUILTIN, marketplaceCatalog, listComposio, listPipedream, composioKey, pipedreamId, pipedreamSecret };
