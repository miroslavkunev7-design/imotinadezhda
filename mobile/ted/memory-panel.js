/* MemoryPanel overlay for /mobile/ted/: list and delete Memory Engine rows via /api/assistant?action=memories */
(function () {
  if (window.__tedMemoryPanel) return;
  window.__tedMemoryPanel = true;
  function token() {
    try {
      var raw = localStorage.getItem("ted-web:secure:session") || localStorage.getItem("nd-crm-auth");
      var sess = raw ? JSON.parse(raw) : null;
      if (sess && sess.currentSession) sess = sess.currentSession;
      return sess && (sess.access_token || sess.accessToken) || "";
    } catch (e) { return ""; }
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function mount() {
    if (document.getElementById("ted-memory-panel")) return;
    var root = el("div", "");
    root.id = "ted-memory-panel";
    root.setAttribute("data-testid", "memory-panel");
    root.style.cssText = "position:fixed;right:12px;bottom:72px;z-index:40;max-width:min(360px,92vw);background:linear-gradient(145deg,rgba(86,132,230,.34),rgba(12,42,128,.72));border:1px solid rgba(232,244,255,.55);border-radius:18px;padding:10px 12px;box-shadow:inset 0 1px 5px rgba(255,255,255,.22),0 8px 22px rgba(4,17,51,.28);backdrop-filter:blur(16px) saturate(135%);color:#f4f8ff;font:14px/1.4 sans-serif;display:none";
    var head = el("div", "", "Памет");
    head.style.cssText = "font-weight:700;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center";
    var close = el("button", "", "×");
    close.style.cssText = "border:0;background:transparent;font-size:20px;cursor:pointer";
    close.onclick = function () { root.style.display = "none"; };
    head.appendChild(close);
    var list = el("div", "");
    list.id = "ted-memory-panel-list";
    root.appendChild(head);
    root.appendChild(list);
    document.body.appendChild(root);
    var fab = el("button", "", "Памет");
    fab.id = "ted-memory-panel-open";
    fab.style.cssText = "position:fixed;right:12px;bottom:16px;z-index:40;border:0;border-radius:999px;padding:8px 14px;background:#7a1226;color:#fff;cursor:pointer";
    fab.onclick = function () { root.style.display = root.style.display === "none" ? "block" : "none"; load(); };
    document.body.appendChild(fab);
  }
  async function api(method, qs) {
    var t = token();
    if (!t) return { ok: false, error: "Влезте в профила си." };
    var r = await fetch("/api/assistant?action=memories" + (qs || ""), { method: method, headers: { Authorization: "Bearer " + t } });
    return r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; });
  }
  async function load() {
    var list = document.getElementById("ted-memory-panel-list");
    if (!list) return;
    list.textContent = "Зареждам…";
    var j = await api("GET", "&limit=40");
    list.textContent = "";
    if (!j.ok) { list.appendChild(el("div", "", j.error || "Паметта не се зареди.")); return; }
    var rows = j.memories || [];
    if (!rows.length) { list.appendChild(el("div", "", "Няма записани спомени.")); return; }
    rows.forEach(function (m) {
      var row = el("div", "mem");
      row.style.cssText = "display:flex;gap:8px;align-items:flex-start;margin:6px 0";
      var tx = el("div", "", (m.content || m.text || "") + " ");
      tx.style.flex = "1";
      var small = el("small", "", m.kind || "");
      small.style.display = "block";
      tx.appendChild(small);
      var del = el("button", "", "Изтрий");
      del.onclick = async function () {
        var d = await api("DELETE", "&id=" + encodeURIComponent(m.id));
        if (d.ok) load();
      };
      row.appendChild(tx);
      row.appendChild(del);
      list.appendChild(row);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
