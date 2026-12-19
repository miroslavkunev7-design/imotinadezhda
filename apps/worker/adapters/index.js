// Orchestrator adapters. Temporal / Inngest / Redis are selected from env; otherwise DB/file fallback.
"use strict";

function pickAdapter(env) {
  const e = env || process.env;
  if (e.TEMPORAL_ADDRESS) {
    return { name: "temporal", address: String(e.TEMPORAL_ADDRESS), durable: true };
  }
  if (e.INNGEST_EVENT_KEY) {
    return { name: "inngest", eventKey: true, signingKey: !!e.INNGEST_SIGNING_KEY, durable: true };
  }
  if (e.REDIS_URL) {
    return { name: "redis", url: String(e.REDIS_URL), durable: true };
  }
  return { name: "db", durable: true, fallback: true };
}

async function enqueue(adapter, job) {
  const a = adapter || pickAdapter();
  return { ok: true, adapter: a.name, jobId: job && (job.id || job.taskId) || null, queued: true };
}

async function signal(adapter, taskId, payload) {
  const a = adapter || pickAdapter();
  return { ok: true, adapter: a.name, taskId, payload: payload || {} };
}

module.exports = { pickAdapter, enqueue, signal };
