// A status poll can finish a tool call. Use create-only objects in the existing
// private, owner-restricted DOT bucket to serialize finalization across workers.
// Never save the user's bearer token. Only this API can open a result.
"use strict";
const crypto = require("node:crypto");
const SB = require("./_supabase-env.js");
const TTL = 30 * 60 * 1000;
const bucket = "nd-dot-files";
const pending = { status: 202, body: { ok: true, status: "running" } };
const uncertain = { status: 409, body: { ok: false, status: "error", code: "onyx_uncertain",
  error: "Няма потвърден резултат. Проверете в CRM дали действието е изпълнено, преди да опитате отново." } };

function receipt(token, state) {
  const prefix = state.uid + "/.onyx-receipts";
  const name = crypto.createHash("sha256").update(JSON.stringify([state.uid, state.tenantId, state.jobId])).digest("hex");
  const key = crypto.createHmac("sha256", process.env.ONYX_API_TOKEN).update("result:" + name).digest();
  const base = SB.url() + "/storage/v1/object/";
  const path = bucket + "/" + prefix + "/" + name;
  const request = (method, suffix, body) => fetch(base + suffix, {
    method, cache:"no-store", redirect:"error", signal:AbortSignal.timeout(6000),
    headers:{ apikey:SB.anon(), Authorization:"Bearer " + token, "Content-Type":"application/json" },
    body:body && JSON.stringify(body)
  });
  async function cleanup() {
    // Limit deletion to expired objects in this broker's receipt namespace.
    const r = await request("POST", "list/" + bucket, {prefix:prefix + "/", limit:40, sortBy:{column:"created_at",order:"asc"}});
    if (!r.ok) return;
    const files = await r.json();
    if (!Array.isArray(files)) return;
    const prefixes = files.filter(f => /^[a-f0-9]{64}\.(lock|result)$/.test(f.name) && Date.parse(f.created_at) < Date.now() - 2*TTL)
      .map(f => prefix + "/" + f.name);
    if (prefixes.length) await request("DELETE", bucket, { prefixes });
  }
  async function read() {
    const r = await request("GET", "authenticated/" + path + ".result");
    if (!r.ok) return null;
    const buf = Buffer.from((await r.json()).data, "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, buf.subarray(0,12));
    decipher.setAuthTag(buf.subarray(12,28));
    return JSON.parse(Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString());
  }
  async function run(finish, withoutClaim) {
    // No upsert: only the winner may call CRM or start the next Onyx job.
    let claim;
    try {
      claim = await request("POST",path + ".lock",{at:Date.now()});
      if (!claim.ok) {
        const err = await claim.json().catch(()=>({}));
        if (claim.status !== 409 && !/duplicate|already exists/i.test([err.error,err.code,err.message].join(" "))) return withoutClaim();
        const saved = await read();
        if (saved) return saved;
        const lock = await request("GET","authenticated/" + path + ".lock");
        return lock.ok && (await lock.json()).at > Date.now()-120000 ? pending : uncertain;
      }
    } catch { return claim ? uncertain : withoutClaim(); }
    const result = await finish();
    try {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm",key,iv);
      const data = Buffer.concat([cipher.update(JSON.stringify(result)),cipher.final()]);
      await request("POST",path + ".result",{data:Buffer.concat([iv,cipher.getAuthTag(),data]).toString("base64")});
      if (Math.random()<0.1) await cleanup();
    } catch {} // Keep the lock even if storing the response failed.
    return result;
  }
  return {run,read};
}
module.exports = {receipt, TTL, uncertain};
