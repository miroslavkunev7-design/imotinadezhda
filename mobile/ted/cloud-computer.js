/* Cloud Computer overlay for /mobile/ted/: live screenshot, takeover/handback, sleep/wake via /api/tools */
(function () {
  if (window.__tedCloudComputer) return;
  window.__tedCloudComputer = true;
  function token() {
    try {
      var raw = localStorage.getItem("ted-web:secure:session");
      var sess = raw ? JSON.parse(raw) : null;
      return sess && (sess.access_token || sess.accessToken) || "";
    } catch (e) { return ""; }
  }
  function api(action, body) {
    return fetch("/api/tools?action=" + encodeURIComponent(action), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: token() ? "Bearer " + token() : "" },
      body: JSON.stringify(body || {})
    }).then(function (r) { return r.json().catch(function () { return { ok: false }; }); });
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function mount() {
    if (document.getElementById("ted-cloud-computer")) return;
    var root = el("div", "");
    root.id = "ted-cloud-computer";
    root.setAttribute("data-testid", "mobile-cloud-computer");
    root.style.cssText = "position:fixed;left:12px;bottom:72px;z-index:40;max-width:min(360px,92vw);background:#fffdf9;border:1px solid #f2b1357a;border-radius:14px;padding:10px 12px;box-shadow:0 8px 24px #0002;font:14px/1.4 sans-serif;display:none";
    var head = el("div", "", "Компютърът на Дот");
    head.style.cssText = "font-weight:700;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center";
    var close = el("button", "", "×");
    close.style.cssText = "border:0;background:transparent;font-size:20px;cursor:pointer";
    close.onclick = function () { root.style.display = "none"; };
    head.appendChild(close);
    var status = el("div", "");
    status.setAttribute("data-testid", "mobile-sleep-status");
    var img = el("img", "");
    img.alt = "Екран на компютъра";
    img.style.cssText = "width:100%;border-radius:10px;background:#efe8de;min-height:80px";
    img.setAttribute("data-testid", "mobile-live-fallback");
    var btns = el("div", "");
    btns.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;margin-top:8px";
    function btn(label, testid, fn) {
      var b = el("button", "", label);
      b.setAttribute("data-testid", testid);
      b.style.cssText = "border:1px solid #7a1226;background:#7a1226;color:#fff;border-radius:8px;padding:6px 8px";
      b.onclick = fn;
      btns.appendChild(b);
    }
    async function refresh() {
      var st = await api("sandbox_status", {});
      status.textContent = st && st.sandbox && st.sandbox.status === "sleeping" ? "Компютърът спи" : "Компютърът е буден";
      var look = await api("browser_look", {});
      var shot = look && look.view && look.view.shot;
      if (shot) img.src = shot;
    }
    btn("Поеми", "mobile-takeover", async function () { await api("takeover_start", {}); refresh(); });
    btn("Върни", "mobile-handback", async function () { await api("takeover_handback", {}); refresh(); });
    btn("Сън/събуди", "mobile-sleep", async function () {
      var st = await api("sandbox_status", {});
      await api(st && st.sandbox && st.sandbox.status === "sleeping" ? "sandbox_wake" : "sandbox_sleep", {});
      refresh();
    });
    root.appendChild(head);
    root.appendChild(status);
    root.appendChild(img);
    root.appendChild(btns);
    document.body.appendChild(root);
    var open = el("button", "", "Компютър");
    open.id = "ted-cloud-computer-open";
    open.setAttribute("data-testid", "mobile-cloud-open");
    open.style.cssText = "position:fixed;left:12px;bottom:24px;z-index:41;border:0;background:#7a1226;color:#fff;border-radius:999px;padding:8px 12px";
    open.onclick = function () { root.style.display = "block"; refresh(); };
    document.body.appendChild(open);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
