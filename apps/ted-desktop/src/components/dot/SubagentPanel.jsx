import React, { useEffect, useState } from "react";

async function api(action, body) {
  const token = (() => {
    try {
      const raw = localStorage.getItem("ted-web:secure:session");
      const sess = raw ? JSON.parse(raw) : null;
      return (sess && (sess.access_token || sess.accessToken)) || "";
    } catch (e) { return ""; }
  })();
  const r = await fetch("/api/tools?action=" + encodeURIComponent(action), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token ? "Bearer " + token : "" },
    body: JSON.stringify(body || {})
  });
  return r.json().catch(() => ({ ok: false }));
}

export function SubagentPanel() {
  const [runs, setRuns] = useState([]);
  const [kind, setKind] = useState("executor");
  const [err, setErr] = useState("");
  async function refresh() {
    const r = await api("subagent_list", {});
    if (r && r.ok) setRuns(r.runs || []);
    else setErr((r && r.error) || "");
  }
  useEffect(() => { refresh(); const t = setInterval(refresh, 2500); return () => clearInterval(t); }, []);
  async function spawn() {
    setErr("");
    const r = await api("subagent_fanout", {
      jobs: [
        { kind, prompt: "паралелен 1", delayMs: 40 },
        { kind: "knowledgeWork", prompt: "паралелен 2", delayMs: 40 },
        { kind: "computerUse", prompt: "паралелен 3", delayMs: 40 }
      ]
    });
    if (!r || r.ok === false) setErr((r && r.error) || "fanout failed");
    await refresh();
  }
  async function cancel(id) {
    await api("subagent_cancel", { id });
    await refresh();
  }
  async function stopAll() {
    await api("subagent_stop_all", {});
    await refresh();
  }
  return (
    <div className="sheet" data-testid="subagent-panel">
      <div className="sec-h">Подагенти</div>
      <p>Паралелни фонови агенти с отделен бюджет. Статусът се обновява на живо.</p>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <select value={kind} onChange={(e) => setKind(e.target.value)} data-testid="subagent-kind">
          <option value="executor">executor</option>
          <option value="computerUse">computerUse</option>
          <option value="knowledgeWork">knowledgeWork</option>
          <option value="watchVideo">watchVideo</option>
          <option value="videoReview">videoReview</option>
        </select>
        <button className="b" onClick={spawn} data-testid="subagent-spawn">Пусни 3 паралелно</button>
        <button className="b" onClick={stopAll} data-testid="subagent-stop-all">Спри всички</button>
      </div>
      {err ? <div className="info">{err}</div> : null}
      <ul data-testid="subagent-runs">
        {runs.map((run) => (
          <li key={run.id} data-status={run.status} data-kind={run.kind}>
            <b>{run.kind}</b> · {run.status} · токени {run.tokens || 0}/{run.budget_tokens || "—"} · стъпки {run.steps || 0}/{run.budget_steps || "—"}
            {run.summary ? <small> — {run.summary}</small> : null}
            {run.status === "running" || run.status === "queued" ? <button className="lnk" onClick={() => cancel(run.id)}>Отказ</button> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default SubagentPanel;
