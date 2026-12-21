/* Stage 14 mobile device bridge overlay for /mobile/ted/ via /api/tools and /api/push */
(function () {
  if (window.__tedDeviceBridge) return;
  window.__tedDeviceBridge = true;
  var CAPS = ["home", "health", "reminders", "alarms", "calendar", "contacts", "location"];
  function token() {
    try {
      var raw = localStorage.getItem("ted-web:secure:session");
      var sess = raw ? JSON.parse(raw) : null;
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
    root.style.cssText = "position:fixed;left:12px;bottom:132px;z-index:40;max-width:min(360px,92vw);background:#fffdf9;border:1px solid #f2b1357a;border-radius:14px;padding:10px 12px;box-shadow:0 8px 24px #0002;font:14px/1.4 sans-serif;display:none";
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
    var open = el("button", "", "Мост");
    open.setAttribute("data-testid", "mobile-bridge-open");
    open.style.cssText = "position:fixed;left:12px;bottom:132px;z-index:39;border:1px solid #7a1226;background:#7a1226;color:#fff;border-radius:999px;padding:8px 12px";
    open.onclick = function () {
      root.style.display = "block";
      api("/api/tools", "mobile_register", { platform: "pwa", name: "Ted PWA" }).then(function (r) {
        if (r && r.ok && r.device) root.dataset.deviceId = r.device.id;
        status.textContent = r && r.ok ? "регистрирано" : ((r && r.error) || "няма връзка");
      });
    };
    root.appendChild(head);
    root.appendChild(status);
    root.appendChild(caps);
    document.body.appendChild(root);
    document.body.appendChild(open);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
