// Confirm a single CRM Google action across stateless function invocations.
// The worker has a different approvals store. This path is only for the CRM.
"use strict";
const crypto = require("node:crypto");
const RT = require("./runtime.js");
const CRM = require("./crm-store.js");
const SUITE = require("./google-suite.js");
const OAUTH = require("../tools/oauth.js");
const MAX_BYTES = 2 * 1024 * 1024;
const GOOGLE = "https://www.googleapis.com";
const builders = {gmail:mail,drive,calendar};
const fail = error => ({ok:false,error});
const ownKeys = (obj,keys) => Object.keys(obj).every(k => keys.includes(k));
const validId = id => typeof id==="string" && /^[\w-]{1,256}$/.test(id);
const singleLine = (s,max) => typeof s==="string" && s.length<=max && !!s.trim() &&
  !/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(s);
const validText = (s,max) => typeof s==="string" && s.length<=max && !s.includes("\0");

// UTF-8 encoded words must be folded between code points, never inside one.
function encodedSubject(text) {
  const words=[];
  let chunk="";
  for (const ch of text) {
    if (Buffer.byteLength(chunk+ch)>42) { words.push(chunk); chunk=""; }
    chunk+=ch;
  }
  words.push(chunk);
  return words.map(w => "=?UTF-8?B?"+Buffer.from(w).toString("base64")+"?=").join("\r\n ");
}

function mail(op,a) {
  if (!ownKeys(a,["to","subject","body"]) || !singleLine(a.to,254) ||
      !/^[a-zA-Z0-9._%+'-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(a.to) ||
      !singleLine(a.subject,512) || !validText(a.body,100000) || !a.body.trim()) return null;
  const body = Buffer.from(a.body.replace(/\r\n?|\n/g,"\r\n")).toString("base64");
  const raw = Buffer.from([
    "To: "+a.to, "Subject: "+encodedSubject(a.subject),"MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8","Content-Transfer-Encoding: base64",
    "",body.match(/.{1,76}/g).join("\r\n")
  ].join("\r\n")).toString("base64url");
  const draft=op==="create_draft";
  return {
    url:"https://gmail.googleapis.com/gmail/v1/users/me/"+(draft?"drafts":"messages/send"),
    body:JSON.stringify(draft ? {message:{raw}} : {raw}),
    result:j => draft ? {draft_id:j.id} : {sent:true,id:j.id}
  };
}

function drive(op,a) {
  if (!singleLine(a.name,255)) return null;
  const result = j => ({file:{id:j.id,name:j.name || a.name}});
  const options = "supportsAllDrives=true&fields=id,name";
  if (op==="rename") {
    if (!ownKeys(a,["id","name"]) || !validId(a.id)) return null;
    return {method:"PATCH",url:GOOGLE+"/drive/v3/files/"+a.id+"?"+options,
      body:JSON.stringify({name:a.name}),result};
  }
  if (!ownKeys(a,["name","mimeType","content","contentBase64","parents"]) ||
      (Object.hasOwn(a,"content")===Object.hasOwn(a,"contentBase64"))) return null;
  const parents = a.parents===undefined ? [] : a.parents;
  if (!Array.isArray(parents) || parents.length>1 || !parents.every(validId)) return null;
  const binary = Object.hasOwn(a,"contentBase64");
  const mimeType = a.mimeType===undefined ? (binary?"application/octet-stream":"text/plain") : a.mimeType;
  if (typeof mimeType!=="string" || !/^[a-z0-9][a-z0-9!#$&^_.+-]{0,126}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$/i.test(mimeType) ||
      /^application\/vnd\.google-apps\./i.test(mimeType)) return null;
  let bytes;
  if (binary) {
    if (typeof a.contentBase64!=="string" || a.contentBase64.length>4*Math.ceil(MAX_BYTES/3)) return null;
    bytes=Buffer.from(a.contentBase64,"base64");
    if (bytes.toString("base64")!==a.contentBase64) return null;
  } else {
    if (!validText(a.content,MAX_BYTES)) return null;
    bytes=Buffer.from(a.content);
  }
  if (bytes.length>MAX_BYTES) return null;
  const boundary = crypto.randomBytes(24).toString("hex");
  const meta = JSON.stringify({name:a.name,mimeType,parents:parents.length ? parents : undefined});
  const body=Buffer.concat([
    Buffer.from("--"+boundary+"\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"+meta+
        "\r\n--"+boundary+"\r\nContent-Type: "+mimeType+"\r\n\r\n"),
    bytes, Buffer.from("\r\n--"+boundary+"--\r\n")
  ]);
  return {url:GOOGLE+"/upload/drive/v3/files?uploadType=multipart&"+options,
    contentType:"multipart/related; boundary="+boundary,body,result};
}

function eventTime(value) {
  const t = typeof value==="string" ? {dateTime:value} : value;
  if (!t || !ownKeys(t,["dateTime","timeZone"]) || typeof t.dateTime!=="string" ||
      !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)$/.test(t.dateTime) ||
      !Number.isFinite(Date.parse(t.dateTime)) ||
      (t.timeZone!==undefined && !["Europe/Sofia","UTC"].includes(t.timeZone))) return null;
  const date=t.dateTime.slice(0,10);
  if (new Date(date+"T00:00:00Z").toISOString().slice(0,10)!==date) return null;
  return {dateTime:t.dateTime, timeZone:t.timeZone};
}
function calendar(op,a) {
  const patch=op==="update";
  if (!ownKeys(a,["summary","location","description","start","end","calendarId","id"]) ||
      (a.calendarId!==undefined && a.calendarId!=="primary") ||
      (patch ? !validId(a.id) : a.id!==undefined)) return null;
  const event={};
  if (!patch || a.summary!==undefined) {
    if (!singleLine(a.summary,1024)) return null;
    event.summary=a.summary;
  }
  for (const field of ["location","description"]) {
    if (a[field]===undefined) continue;
    if (!validText(a[field],field==="location" ? 1024 : 16000)) return null;
    event[field]=a[field];
  }
  if (!patch || a.start!==undefined || a.end!==undefined) {
    event.start=eventTime(a.start);
    event.end=eventTime(a.end);
    if (!event.start || !event.end || Date.parse(event.start.dateTime)>=Date.parse(event.end.dateTime)) return null;
  }
  if (!Object.keys(event).length) return null;
  return {
    url:GOOGLE+"/calendar/v3/calendars/primary/events"+(patch?"/"+a.id:""),
    method:patch?"PATCH":"POST", body:JSON.stringify(event),
    result:j => ({event:{id:j.id,summary:j.summary || event.summary || ""}})
  };
}

async function exec(ctx,provider,op,input) {
  if (!CRM.enabled() || !RT.ctxOk(ctx)) return fail("forbidden");
  const tool=provider+"."+op;
  if (!Object.hasOwn(builders,provider) || !Object.hasOwn(RT.WRITE_OPS,tool)) return fail("unknown_op");
  if (!input || Object.getPrototypeOf(input)!==Object.prototype) return fail("invalid_arguments");
  const {approvalId,decision,...args}=input;
  const preview=approvalId===undefined && (decision===undefined || decision==="preview");
  if (!preview && (typeof approvalId!=="string" || !/^[0-9a-f-]{36}$/.test(approvalId) ||
      !["approve","reject"].includes(decision))) return fail("approval_invalid");
  const request=builders[provider](op,args);
  if (!request) return fail("invalid_arguments");

  const policy=await RT.SAFETY.classify({ctx,tool,args});
  const audit=decision => RT.SAFETY.audit(ctx,{action:"google_action",target:tool,decision});
  if (policy.decision==="block") { await audit("block"); return fail("blocked"); }
  const auth=await RT.TOKENS.ensureAccess(ctx,provider);
  if (!auth.ok || !auth.access_token || !auth.connector_id) return fail(auth.error || "not_connected");
  if (auth.read_only!==false || !Array.isArray(auth.scopes) ||
      !SUITE.capabilities(auth.scopes,provider).includes(op)) return fail("read_only");

  // A new login, different operation or any payload edit invalidates approval.
  const id=preview ? crypto.randomUUID() : approvalId;
  const secret=OAUTH.oauthSecret();
  if (!secret) return fail("storage_unavailable");
  const digest=crypto.createHmac("sha256",secret)
    .update(JSON.stringify(["ted-google-preview-v1",id,auth.connector_id,RT.SAFETY.idemKey(ctx,tool,args)]))
    .digest("hex");
  try {
    if (preview) {
      const exp=Date.now()+10*60*1000;
      await CRM.saveGoogleApproval(RT.deps.fetch,ctx,{id,digest,exp});
      await audit("ask");
      return {ok:false,error:"approval_required",needs_approval:true,approval:{id,expires_at:new Date(exp).toISOString()}};
    }
    const claimed=await CRM.claimGoogleApproval(RT.deps.fetch,ctx,id,digest);
    if (!claimed) return fail("approval_invalid");
  } catch { return fail("storage_unavailable"); }

  await audit(decision);
  if (decision==="reject") return {ok:true,rejected:true};
  // Use exactly the credential checked above. Never retry a write on timeout.
  try {
    const response=await RT.api(request.url,{
      method:request.method || "POST", cache:"no-store",redirect:"error",body:request.body,
      headers:{Authorization:"Bearer "+auth.access_token, Accept:"application/json",
        "Content-Type":request.contentType || "application/json"}
    });
    if (!response.ok) return fail(response.status>=500 ? "unconfirmed" : "upstream_"+response.status);
    if (typeof response.json?.id!=="string" || !response.json.id) return fail("unconfirmed");
    return {ok:true,...request.result(response.json)};
  } catch { return fail("unconfirmed"); }
}
module.exports={exec};
