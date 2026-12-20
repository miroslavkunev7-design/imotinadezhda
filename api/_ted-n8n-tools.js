"use strict";

// Model outputs are proposals, not privileged requests. This registry is intentionally
// separate from the legacy compatibility endpoint and never accepts arbitrary tool names.
const deps = {
  async property(code, token) {
    const handler = require("./tools.js");
    const result = await new Promise((resolve, reject) => {
      const res = {
        statusCode: 200, setHeader() {},
        end(body) { try { resolve({ status: this.statusCode, data: JSON.parse(body) }); } catch (e) { reject(e); } }
      };
      Promise.resolve(handler({
        method: "POST", url: "/api/tools", headers: { authorization: "Bearer " + token },
        body: { tool: "properties.search", input: { text: code, status: "Публикуван" }, ted_safety: true }
      }, res)).catch(reject);
    });
    if (result.status !== 200 || result.data.ok !== true || !Array.isArray(result.data.result)) throw new Error("property lookup failed");
    return result.data.result;
  }
};

function output(data) {
  if (Array.isArray(data)) data = data.length === 1 ? data[0] : null;
  let value = data && (data.output || data.text || data.answer);
  if (data?.version === "ted-tool-v1") value = data;
  if (typeof value === "string" && value.trim().startsWith("{")) {
    try { const parsed = JSON.parse(value); if (parsed?.version === "ted-tool-v1") return parsed; } catch {}
  }
  return value;
}

async function resolve(data, { token, message }) {
  const value = output(data);
  if (value?.version === "ted-tool-v1") {
    if (value.tool !== "properties.public_lookup") {
      return { text: "Този инструмент още не е достъпен през GPT в n8n. Няма извършено действие.", actions: [] };
    }
    const code = typeof value.input?.code === "string" ? value.input.code.toUpperCase() : "";
    const refs = String(message || "").toUpperCase().match(/\bP-\d{1,8}\b/g) || [];
    if (!/^P-\d{1,8}$/.test(code) || new Set(refs).size !== 1 || refs[0] !== code || !token) {
      return { text: "За проверка посочи точния CRM код на един имот (например P-1001).", actions: [] };
    }
    try {
      const rows = await deps.property(code, token);
      const matches = rows.filter(p => p?.code === code && p.status === "Публикуван" && !p.archived && !p.is_archived && !p.archive);
      if (matches.length !== 1) return { text: "Не намерих еднозначен публикуван имот с код " + code + ".", actions: ["properties.public_lookup"] };
      const p = matches[0];
      // Never pass CRM rows, contact data, addresses, media, or notes to n8n.
      const fields = [code, "статус: Публикуван"];
      if (["Депозиран", "Капариран", "Резервиран", "Продаден"].includes(p.stage)) fields.push("етап: " + p.stage);
      else fields.push("наличността не е потвърдена");
      if (Number.isFinite(p.price) && p.price > 0) fields.push("цена: " + p.price.toLocaleString("bg-BG") + (["EUR", "BGN"].includes(p.currency) ? " " + p.currency : ""));
      return { text: fields.join(" · "), actions: ["properties.public_lookup"] };
    } catch { return { text: "Не успях да потвърдя статуса в CRM. Не е правена промяна.", actions: [] }; }
  }
  const text = typeof value === "string" ? value.replace(/\n*\[ATTACHMENTS\][\s\S]*?\[\/ATTACHMENTS\]\n*/g, "\n").trim().slice(0, 12000) : "";
  return text ? { text, actions: [] } : null;
}

module.exports = { resolve, _test: { deps } };
