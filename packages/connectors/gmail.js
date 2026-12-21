// Gmail: search, read, create draft. Send only after Stage 06 Draft Approval.
"use strict";

const RT = require("./runtime.js");

function header(payload, name) {
  const headers = (payload && payload.headers) || [];
  const hit = headers.find((h) => String(h.name || "").toLowerCase() === name.toLowerCase());
  return hit ? String(hit.value || "") : "";
}

function decodeBody(payload) {
  if (!payload) return "";
  if (payload.body && payload.body.data) {
    try { return Buffer.from(String(payload.body.data).replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); }
    catch (e) { return ""; }
  }
  const parts = payload.parts || [];
  for (const p of parts) {
    const t = decodeBody(p);
    if (t) return t;
  }
  return payload.snippet || "";
}

function summarize(msg) {
  const payload = msg && msg.payload;
  return {
    id: msg.id,
    threadId: msg.threadId,
    snippet: msg.snippet || "",
    from: header(payload, "From"),
    to: header(payload, "To"),
    subject: header(payload, "Subject"),
    date: header(payload, "Date"),
    body: decodeBody(payload).slice(0, 8000)
  };
}

async function search(ctx, args) {
  const q = String((args && (args.q || args.query)) || "");
  const url = "https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=10&q=" + encodeURIComponent(q);
  const listed = await RT.authed(ctx, "gmail", url);
  if (!listed.ok) return listed;
  const ids = ((listed.json && listed.json.messages) || []).map((m) => m.id).filter(Boolean);
  const messages = [];
  for (const id of ids.slice(0, 10)) {
    const got = await RT.authed(ctx, "gmail", "https://gmail.googleapis.com/gmail/v1/users/me/messages/" + encodeURIComponent(id) + "?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date");
    if (got.ok && got.json) messages.push(summarize(got.json));
  }
  return { ok: true, messages: RT.fencePayload("gmail:search", { text: JSON.stringify(messages), items: messages }).items || messages, fenced: RT.SAFETY.fence("gmail:search", JSON.stringify(messages)) };
}

async function read(ctx, args) {
  const id = String((args && (args.id || args.messageId)) || "");
  if (!id) return { ok: false, error: "id_required" };
  const got = await RT.authed(ctx, "gmail", "https://gmail.googleapis.com/gmail/v1/users/me/messages/" + encodeURIComponent(id) + "?format=full");
  if (!got.ok) return got;
  const msg = summarize(got.json || {});
  return { ok: true, message: RT.fencePayload("gmail:read", msg), fenced: RT.SAFETY.fence("gmail:read", JSON.stringify(msg)) };
}

function stripCrlf(v) {
  return String(v || "").replace(/[\r\n]+/g, " ").trim();
}

function rfc822(draft) {
  const to = stripCrlf(draft.to || draft.recipients || "");
  const subject = stripCrlf(draft.subject || "");
  const body = String(draft.body || "");
  return [
    "To: " + to,
    "Subject: " + subject,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "",
    body
  ].join("\r\n");
}

async function createDraft(ctx, args) {
  const draft = {
    to: args.to || args.recipients || "",
    recipients: args.to || args.recipients || "",
    subject: args.subject || "",
    body: args.body || "",
    threadId: args.threadId || ""
  };
  const raw = Buffer.from(rfc822(draft)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const created = await RT.authed(ctx, "gmail", "https://gmail.googleapis.com/gmail/v1/users/me/drafts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: { raw, threadId: draft.threadId || undefined } })
  });
  if (!created.ok) return created;
  const carded = await RT.prepareEmailDraft(ctx, draft);
  return {
    ok: true,
    needs_approval: true,
    draft_id: created.json ? created.json.id : null,
    approval: carded.approval,
    card: carded.card
  };
}

async function prepareReply(ctx, args) {
  let original = null;
  if (args.id || args.messageId) {
    const got = await read(ctx, args);
    if (got.ok) original = got.message;
  } else if (args.q || args.query) {
    const found = await search(ctx, args);
    if (found.ok && found.messages && found.messages[0]) original = found.messages[0];
  }
  const to = args.to || (original && original.from) || "";
  const subject = args.subject || (original && original.subject ? (/^re:/i.test(original.subject) ? original.subject : "Re: " + original.subject) : "");
  const body = args.body || "";
  return createDraft(ctx, { to, subject, body, threadId: original && original.threadId });
}

async function send(ctx, args) {
  const approvalId = args.approvalId || args.approval_id;
  const submitted = {
    channel: "email",
    recipients: args.to || args.recipients || "",
    subject: args.subject || "",
    body: args.body || ""
  };
  const sent = await RT.SAFETY.sendDraft(ctx, Object.assign({ approvalId }, submitted.recipients || submitted.subject || submitted.body ? submitted : {}));
  if (!sent.ok) return sent;
  const card = sent.card || submitted;
  const raw = Buffer.from(rfc822({ to: card.recipients, subject: card.subject, body: card.body })).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const upstream = await RT.authed(ctx, "gmail", "https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ raw })
  });
  if (!upstream.ok) return { ok: false, error: upstream.error || "gmail_send_failed", approved: true };
  return { ok: true, sent: true, id: upstream.json && upstream.json.id, card };
}

async function exec(ctx, op, args) {
  if (op === "search") return search(ctx, args || {});
  if (op === "read") return read(ctx, args || {});
  if (op === "create_draft" || op === "draft") return createDraft(ctx, args || {});
  if (op === "prepare_reply" || op === "reply") return prepareReply(ctx, args || {});
  if (op === "send") return send(ctx, args || {});
  return { ok: false, error: "unknown_op" };
}

module.exports = { exec, search, read, createDraft, prepareReply, send, rfc822, stripCrlf };
