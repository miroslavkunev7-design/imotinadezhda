// Google Drive: search, read/export. Upload and rename require Stage 06 approval.
"use strict";

const crypto = require("crypto");
const RT = require("./runtime.js");

function stripCrlf(v) {
  return String(v || "").replace(/[\r\n]+/g, "").trim();
}

async function search(ctx, args) {
  const q = String((args && (args.q || args.query)) || "trashed = false");
  const url = "https://www.googleapis.com/drive/v3/files?pageSize=20&supportsAllDrives=true&includeItemsFromAllDrives=true&fields=nextPageToken,files(id,name,mimeType,modifiedTime,size)&q=" + encodeURIComponent(q);
  const got = await RT.authed(ctx, "drive", url);
  if (!got.ok) return got;
  if (!Array.isArray(got.json?.files)) return { ok:false, error:"invalid_drive_list" };
  const files = got.json.files;
  return { ok: true, files, hasMore: !!got.json.nextPageToken, fenced: RT.SAFETY.fence("drive:search", JSON.stringify(files)) };
}

async function read(ctx, args) {
  const id = String((args && (args.id || args.fileId)) || "");
  if (!id) return { ok: false, error: "id_required" };
  if (!/^[\w-]{1,200}$/.test(id)) return {ok:false,error:"invalid_id"};
  const meta = await RT.authed(ctx, "drive", "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id) + "?supportsAllDrives=true&fields=id,name,mimeType,size");
  if (!meta.ok) return meta;
  const mime = String((meta.json && meta.json.mimeType) || "");
  if (mime === "application/vnd.google-apps.folder") {
    const result = await search(ctx, {q: "'" + id + "' in parents and trashed = false"});
    if (!result.ok) return result;
    return { ...result, folder: {id, name:meta.json.name} };
  }
  const target = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id);
  const exportAs = {
    "application/vnd.google-apps.document":"text/plain",
    "application/vnd.google-apps.presentation":"text/plain",
    "application/vnd.google-apps.spreadsheet":"text/csv"
  }[mime];
  if (!exportAs && (!/^(text\/|application\/(json|xml)$)/i.test(mime) ||
      !Number.isFinite(Number(meta.json?.size)) || Number(meta.json.size)>2000000)) {
    if (!exportAs && !(mime==="text/plain" && meta.json?.size==null)) return {ok:false,error:"open_in_drive"};
  }
  const raw=await RT.authed(ctx,"drive",target+(exportAs?"/export?mimeType="+encodeURIComponent(exportAs):"?alt=media&supportsAllDrives=true"),{asText:true});
  if (!raw.ok) return raw;
  const content = (exportAs==="text/csv" ? "Първи лист\n" : "") + raw.text;
  const file = { id, name: meta.json && meta.json.name, mimeType: mime, content: String(content).slice(0, 20000)+(content.length>20000?"…":"") };
  return { ok: true, file: RT.fencePayload("drive:read", file), fenced: RT.SAFETY.fence("drive:read", JSON.stringify(file)) };
}

async function upload(ctx, args) {
  const payload = {
    name: args.name || args.filename || "untitled.txt",
    mimeType: stripCrlf(args.mimeType || "text/plain") || "text/plain",
    content: args.content || args.body || "",
    parents: Array.isArray(args.parents) ? args.parents.slice() : []
  };
  const gate = await RT.requireWrite(ctx, "drive", "upload", { name: payload.name, mimeType: payload.mimeType, content: payload.content, parents: payload.parents }, args.approvalId || args.approval_id);
  if (!gate.ok) {
    gate.card = RT.draftCard("drive", gate.approval || {}, payload);
    return gate;
  }
  const boundary = crypto.randomBytes(16).toString("hex");
  const meta = JSON.stringify({ name: payload.name, mimeType: payload.mimeType, parents: payload.parents.length ? payload.parents : undefined });
  const body = "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + meta +
    "\r\n--" + boundary + "\r\nContent-Type: " + payload.mimeType + "\r\n\r\n" + payload.content +
    "\r\n--" + boundary + "--";
  const got = await RT.authed(ctx, "drive", "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name", {
    method: "POST",
    headers: { "Content-Type": "multipart/related; boundary=" + boundary },
    body
  });
  if (!got.ok) return got;
  return { ok: true, file: got.json };
}

async function rename(ctx, args) {
  const id = String(args.id || args.fileId || "");
  const name = String(args.name || "");
  if (!id || !name) return { ok: false, error: "id_and_name_required" };
  const payload = { id, name };
  const gate = await RT.requireWrite(ctx, "drive", "rename", payload, args.approvalId || args.approval_id);
  if (!gate.ok) {
    gate.card = RT.draftCard("drive", gate.approval || {}, payload);
    return gate;
  }
  const got = await RT.authed(ctx, "drive", "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(id) + "?fields=id,name", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name })
  });
  if (!got.ok) return got;
  return { ok: true, file: got.json };
}

async function exec(ctx, op, args) {
  if (op === "search") return search(ctx, args || {});
  if (op === "read" || op === "export") return read(ctx, args || {});
  if (op === "upload") return upload(ctx, args || {});
  if (op === "rename") return rename(ctx, args || {});
  return { ok: false, error: "unknown_op" };
}

module.exports = { exec, search, read, upload, rename, stripCrlf };
