/* Stage 14 mobile device bridge overlay for /mobile/ted/ via /api/tools and /api/push */
(function () {
  if (window.__tedDeviceBridge) return;
  window.__tedDeviceBridge = true;
  var CAPS = ["home", "health", "reminders", "alarms", "calendar", "contacts", "location"];
  function token() {
    try {
      var raw = localStorage.getItem("ted-web:secure:session") || localStorage.getItem("nd-crm-auth");
      var sess = raw ? JSON.parse(raw) : null;
      if (sess && sess.currentSession) sess = sess.currentSession;
      return sess && (sess.access_token || sess.accessToken) || "";
    } catch (e) { return ""; }
  }
  function api(path, action, body) {
    return fetch(path + (path.indexOf("?") >= 0 ? "&" : "?") + "action=" + encodeURIComponent(action), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: token() ? "Bearer " + token() : "" },
      body: JSON.stringify(Object.assign({ action: action }, body || {}))
    }).then(function (r) { return r.json().catch(function () { return { ok: false, status: r.status }; }); });
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function mount() {
    if (document.getElementById("ted-device-bridge")) return;
    var root = el("div", "");
    root.id = "ted-device-bridge";
    root.setAttribute("data-testid", "mobile-device-bridge");
    root.style.cssText = "position:fixed;left:12px;bottom:132px;z-index:40;max-width:min(360px,92vw);background:linear-gradient(145deg,rgba(86,132,230,.34),rgba(12,42,128,.72));border:1px solid rgba(232,244,255,.55);border-radius:18px;padding:10px 12px;box-shadow:inset 0 1px 5px rgba(255,255,255,.22),0 8px 22px rgba(4,17,51,.28);backdrop-filter:blur(16px) saturate(135%);color:#f4f8ff;font:14px/1.4 sans-serif;display:none";
    var head = el("div", "", "Устройства");
    head.style.cssText = "font-weight:700;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center";
    var close = el("button", "", "×");
    close.style.cssText = "border:0;background:transparent;font-size:20px;cursor:pointer";
    close.onclick = function () { root.style.display = "none"; };
    head.appendChild(close);
    var status = el("div", "");
    status.setAttribute("data-testid", "mobile-bridge-status");
    var caps = el("div", "");
    CAPS.forEach(function (cap) {
      var b = el("button", "", cap);
      b.setAttribute("data-testid", "mobile-cap-" + cap);
      b.style.cssText = "margin:2px;border:1px solid #7a1226;background:#fff;border-radius:8px;padding:4px 6px";
      b.onclick = function () {
        api("/api/tools", "mobile_read", { capability: cap, device_id: root.dataset.deviceId }).then(function (r) {
          status.textContent = r && r.ok ? cap + " · разрешено" : ((r && r.error) || "отказано");
        });
      };
      caps.appendChild(b);
    });
    root.appendChild(head);
    root.appendChild(status);
    root.appendChild(caps);
    document.body.appendChild(root);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
