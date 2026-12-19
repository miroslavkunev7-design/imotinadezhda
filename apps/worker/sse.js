"use strict";

function writeSse(res, event, data) {
  if (res.writableEnded) return;
  res.write("event: " + event + "\n");
  res.write("data: " + JSON.stringify(data) + "\n\n");
}

function openSse(res) {
  res.statusCode = 200;
  res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") res.flushHeaders();
  res.write(":ok\n\n");
}

async function attachStream(runtime, req, res, taskId, tenantId) {
  openSse(res);
  const task = await runtime.store.getTask(taskId, tenantId);
  if (!task) {
    writeSse(res, "error", { ok: false, error: "not_found" });
    res.end();
    return;
  }
  writeSse(res, "token", { text: "", taskId, first: true });
  const past = await runtime.store.listEvents(taskId);
  for (const ev of past) writeSse(res, ev.type || "message", ev);
  if (task.status === "done" || task.status === "aborted") {
    writeSse(res, "done", { ok: task.status === "done", text: task.result && task.result.text, status: task.status });
    res.end();
    return;
  }
  const unsub = runtime.subscribe(taskId, (ev) => {
    writeSse(res, ev.type || "message", ev);
    if (ev.type === "done" || ev.type === "aborted" || ev.type === "interrupted") {
      try { res.end(); } catch (e) { /* already closed */ }
    }
  });
  req.on("close", () => { unsub(); });
}

module.exports = { writeSse, openSse, attachStream };
