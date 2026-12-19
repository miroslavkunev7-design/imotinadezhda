"use strict";
const crypto = require("node:crypto");
const { UUID, rest, ids, fault } = require("./index.js");
// Each bot is explicitly provisioned for a single verified tenant/user/chat.
// The webhook URL contains only the public bot ID, never a credential.
function binding(botId) {
  let bindings;
  try { bindings = JSON.parse(process.env.TED_TELEGRAM_BINDINGS || "{}"); } catch { throw fault("telegram_config"); }
  if (!/^\d{1,20}$/.test(botId || "") || !Object.hasOwn(bindings,botId)) throw fault("invalid_bot",403);
  const rec = bindings[botId];
  ids(rec);
  if (!/^-?\d+$/.test(rec.chatId) || !/^[a-zA-Z0-9_-]{32,256}$/.test(rec.secret || ""))
    throw fault("telegram_config");
  return rec;
}
async function webhook(raw, botId, token) {
  const b = binding(botId);
  const a = Buffer.from(token || ""), secret = Buffer.from(b.secret);
  if (a.length !== secret.length || !crypto.timingSafeEqual(a,secret)) throw fault("invalid_bot",403);
  let u;
  try { u = JSON.parse(raw.toString("utf8")); } catch { throw fault("invalid_update",400); }
  const msg = u?.message;
  if (!Number.isSafeInteger(u?.update_id) || !msg || msg.from?.is_bot || String(msg.chat?.id) !== String(b.chatId)
      || typeof msg.text !== "string" || !msg.text.trim()) return {ok:true,result:"ignored"};
  const rows = await rest("telegram_inbox?on_conflict=tenant_id,user_id,bot_id,update_id","POST",{
    tenant_id:b.tenantId,user_id:b.userId,bot_id:botId,chat_id:String(b.chatId),update_id:u.update_id,
    message:msg.text.slice(0,4096)
  },"resolution=ignore-duplicates,return=representation");
  return {ok:true,result:rows.length ? "queued" : "duplicate"};
}
async function inbox(ctx, b) {
  const {p_user,p_tenant} = ids(ctx);
  const base = "telegram_inbox?tenant_id=eq." + p_tenant + "&user_id=eq." + p_user;
  if (b.action === "telegram.inbox") {
    const items = await rest(base + "&state=in.(pending,sending,uncertain)&order=received_at.asc&limit=50&select=id,message,state,received_at,chat_id,bot_id");
    return {ok:true,items};
  }
  if (!UUID.test(b.id) || b.confirmed !== true) throw fault("approval_required",409);
  const path = base + "&id=eq." + b.id;
  if (b.action === "telegram.dismiss") {
    const rows = await rest(path + "&state=in.(pending,uncertain)","PATCH",{state:"dismissed"});
    return {ok:rows.length === 1};
  }
  if (b.action !== "telegram.reply" || typeof b.text !== "string" || !b.text.trim() || b.text.length > 4096)
    throw fault("invalid_reply",400);
  const [msg] = await rest(path + "&state=eq.pending&select=bot_id,chat_id");
  if (!msg) throw fault("already_handled",409);
  const link = binding(msg.bot_id);
  if (link.tenantId !== p_tenant || link.userId !== p_user || String(link.chatId) !== msg.chat_id)
    throw fault("binding_changed",409);
  // One conditional claim across all workers. Never resend an ambiguous delivery.
  const claim = await rest(path + "&state=eq.pending","PATCH",{state:"sending"});
  if (claim.length !== 1) throw fault("already_handled",409);
  try {
    await require("../../api/_connectors.js").core.tgSend(p_user,b.text,{bot:msg.bot_id,chat:msg.chat_id});
    await rest(path + "&state=eq.sending","PATCH",{state:"sent"});
    return {ok:true};
  } catch {
    await rest(path + "&state=eq.sending","PATCH",{state:"uncertain"}).catch(() => {});
    throw fault("check_telegram_before_retry",502);
  }
}
module.exports = {webhook,inbox};
