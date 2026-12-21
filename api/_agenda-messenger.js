"use strict";
// Internal agenda runner. job.owner is the staff UUID from the claimed RPC,
// never a login, token or recipient supplied by the conversation.
const {createHash} = require("node:crypto");
const SB = require("./_supabase-env.js");
const PAGE = "Imoti Nadezhda";
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const pageId = id => typeof id === "string" && /^[1-9]\d{0,24}$/.test(id);
const digest = value => createHash("sha256").update(value).digest("hex").slice(0, 32);
const folders = [["inbox","Основна кутия"], ["requests","Message Requests"], ["spam","Спам"]];
const limit = 25;
const hour = 3600000;
const greeting = "Здравейте, как да помогна?";

async function graph(token, path, params, deadline) {
  const left = deadline - Date.now();
  if (left < 500) throw Error("timeout");
  const url = new URL("https://graph.facebook.com/v27.0/" + path);
  for (const [k,v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const res = await fetch(url.href, {
    method: "GET", headers: {Authorization: "Bearer " + token},
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(Math.min(left, 7000))
  });
  if (res.redirected || (res.url && res.url !== url.href)) throw Error("redirect");
  const data = await res.json();
  if (!res.ok || !data || data.error) {
    // A field may be unavailable on this version. Never retry auth or rate limits.
    const schema = res.status === 400 && data?.error?.code === 100 &&
      /nonexisting field|non-existent field|unknown field/i.test(data.error.message);
    throw Error(schema ? "schema" : "access");
  }
  return data;
}

async function readFolder(page, folder, deadline) {
  // Never request bodies from spam or requests, or dereference any content URLs.
  const base = "id,updated_time";
  const details = "id,created_time,from{id},to{id},message,tags,attachments.limit(1){id},shares.limit(1)";
  const fields = folder === "inbox" ? [
    base + ",messages.limit(2){" + details + ",sticker}",
    base + ",messages.limit(2){" + details + "}", base
  ] : [base];
  const rows = [];
  let after;
  for (;;) {
    let response;
    try {
      response = await graph(page.token, page.id + "/conversations", {
        platform: "MESSENGER", folder, fields: fields[0], limit, ...(after ? {after} : {})
      }, deadline);
      if (!Array.isArray(response.data) || response.data.length > limit ||
          response.data.some(row => typeof row?.id !== "string" || !row.id ||
            (row.folder && row.folder !== folder))) throw Error("shape");
    } catch (e) {
      if (!after && fields.length > 1 && e?.message === "schema") {
        fields.shift();
        continue;
      }
      return {rows, issue: rows.length ? "part" : "denied"};
    }
    rows.push(...response.data);
    if (!response.paging?.next)
      return {rows, issue: folder === "inbox" && fields[0] === base ? "metadata" : ""};
    // Use only an opaque cursor on the same fixed endpoint. Never fetch paging.next.
    const cursor = response.paging.cursors?.after;
    if (after || typeof cursor !== "string" || !cursor || cursor.length > 2048)
      return {rows, issue: "part"};
    after = cursor;
  }
}

function greetingOnly(m) {
  const text = typeof m.message === "string" ? m.message.trim() : "";
  if (m.message != null && typeof m.message !== "string") return false;
  if (m.attachments && (m.attachments.data?.length !== 0 || m.attachments.paging?.next)) return false;
  if (m.shares) {
    const data = m.shares.data;
    if (!Array.isArray(data) || m.shares.paging?.next) return false;
    if (data.length) return !text && data.length === 1 && data[0]?.type === "sticker";
  }
  if (m.sticker) return !text && typeof m.sticker === "string" && !!m.sticker.trim();
  if (text === "(Y)") return true;
  if (!text || text.length > 256) return false;
  try {
    const emoji = new RegExp("^\\p{RGI_Emoji}$", "v");
    const chars = new Intl.Segmenter("bg", {granularity: "grapheme"}).segment(text);
    for (const {segment} of chars) if (segment.trim() && !emoji.test(segment)) return false;
    return true;
  }
  catch { return false; }
}

function classify(row, id, now) {
  const list = row.messages?.data;
  if (!Array.isArray(list) || !list.length) return "unknown";
  const [last, previous] = list;
  if (!last || !pageId(last.from?.id)) return "unknown";
  if (last.from.id === id || last.reaction || last.reactions || last.is_reaction || last.is_deleted ||
      last.is_unsent || last.is_echo || last.type === "reaction" || last.is_spam || row.is_spam ||
      row.unread_count === 0) return "skip";
  const tags = last.tags?.data;
  if (!Array.isArray(tags)) return "unknown";
  if (tags.some(t => ["read","spam","requests","reaction"].includes(t?.name))) return "skip";
  const at = Date.parse(last.created_time);
  if (!Number.isFinite(at) || typeof last.id !== "string" || !last.id ||
      !Array.isArray(last.to?.data) || last.to.data.length !== 1 || last.to.data[0]?.id !== id ||
      !tags.some(t => t?.name === "inbox") || Date.parse(row.updated_time) !== at ||
      (list.length > 1 && !(Date.parse(previous?.created_time) < at))) return "unknown";
  if (at > now || now - at > hour) return "skip";
  if (greetingOnly(last))
    return previous?.from?.id === id && previous.message === greeting ? "review" : "greeting";
  return /(?:оглед|интересув|обява|оферт|свобод[еан]|квартир|продаж|наем|цен[аи]|имот|куп[яу]|апартамент|къща)/iu
    .test(last.message || "") ? "interest" : "review";
}

module.exports = async function messenger({job, state} = {}) {
  const owner = job?.owner;
  const seen = new Set((Array.isArray(state?.seen) ? state.seen : [])
    .filter(x => typeof x === "string" && /^[a-f0-9]{32}$/.test(x)).slice(-160));
  function report(status, text, issue, action = false) {
    return {status, text: PAGE + " · Messenger\n" + text + "\nНяма изпратени съобщения.",
      state: {issue, seen: [...seen].slice(-160)}, notify: action || !!issue && issue !== state?.issue};
  }
  const blocked = (code, message) => report("blocked", message +
    " Не са проверени основната кутия, Message Requests (You may know) и Спам.", code);
  if (job?.kind !== "messenger") return blocked("kind", "Непотвърдена задача.");
  const pin = process.env.ND_AGENDA_MESSENGER_PAGE_ID;
  if (typeof owner !== "string" || !UUID.test(owner) || !SB.serviceRole() ||
      (pin !== undefined && !pageId(pin)))
    return blocked("config", "Липсва потвърден служебен профил или валидна конфигурация.");
  let page;
  try { page = await require("./_connectors.js").core.metaPage(owner); }
  catch { return blocked("connection", "Личната връзка с Meta не е достъпна."); }
  if (!pageId(page?.id) || (pin && pin !== page.id) || page.name !== PAGE ||
      typeof page.token !== "string" || !/^[!-~]{20,1200}$/.test(page.token))
    return blocked("selection", "Не е потвърдена точната фирмена страница в личната връзка с Meta.");
  const deadline = Date.now() + 26000;
  let me;
  try { me = await graph(page.token, "me", {fields: "id,name", metadata: 1}, deadline); }
  catch { return blocked("identity", "Meta не потвърди самоличността на страницата."); }
  if (me.metadata?.type !== "page" || me.id !== page.id || me.name !== PAGE)
    return blocked("mismatch", "Типът, името или номерът на страницата не съвпада.");

  const results = [];
  for (const [folder] of folders) results.push(await readFolder(page, folder, deadline));
  const [main, requests, spam] = results;
  const lines = ["Meta потвърди името, номера и типа на избраната Facebook страница."];
  const issues = [];
  for (const [i, {rows, issue}] of results.entries()) {
    if (issue) issues.push(folders[i][0] + "-" + issue);
    const label = issue === "denied" ? "достъпът не е потвърден" : rows.length + (rows.length === 1 ? " разговор" : " разговора") +
      (issue === "part" ? " (частична проверка)" : issue === "metadata" ? " (само списък)" : "");
    lines.push(folders[i][1] + " — " + label + ".");
  }
  if (results.every(r => r.issue === "denied"))
    return report("blocked", lines.join("\n") + "\nНяма потвърден достъп за четене на разговори.", "denied");
  // The requests folder does not prove which items belong to the UI's You may know subset.
  lines.push("Подгрупата „You may know“ не е потвърдена отделно. За заявките и спама са поискани само списъци.");
  issues.push("requests-scope");
  const excluded = new Set([...requests.rows, ...spam.rows].map(r => r.id));
  let greetings = 0, interest = 0, review = 0, unknown = 0;
  const now = Date.now();
  for (const row of main.rows) {
    if (excluded.has(row.id)) { unknown++; continue; }
    const kind = classify(row, page.id, now);
    if (kind === "unknown") { unknown++; continue; }
    if (kind === "skip") continue;
    const key = digest([owner, page.id, row.id, row.messages.data[0].id].join("|"));
    if (seen.has(key)) continue;
    seen.add(key);
    if (kind === "greeting") greetings++;
    else if (kind === "interest") interest++;
    else review++;
  }
  if (unknown) {
    lines.push("Разговори без потвърдено последно съобщение — " + unknown + ".");
    issues.push("uncertain");
  }
  if (greetings) lines.push("Само емоджи или стикер — " + greetings +
    ". Чернова за преглед „" + greeting + "“");
  if (interest) lines.push("Възможни нови запитвания — " + interest + ". Нужна е проверка на конкретния имот и статуса му.");
  if (review) lines.push("Други нови съобщения за преглед — " + review + ".");
  return report("partial", lines.join("\n"), issues.join(","), greetings + interest > 0);
};
