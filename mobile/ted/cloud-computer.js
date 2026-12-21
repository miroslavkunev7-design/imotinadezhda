/* Cloud Computer overlay for /mobile/ted/: live screenshot, takeover/handback, sleep/wake via /api/tools */
(function () {
  if (window.__tedCloudComputer) return;
  window.__tedCloudComputer = true;
  function session() {
    try {
      var raw = localStorage.getItem("ted-web:secure:session");
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function token(owner) {
    var sess = session();
    if (owner && (!sess || !sess.user || sess.user.id !== owner)) return "";
    return sess && (sess.access_token || sess.accessToken) || "";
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
    root.style.cssText = "position:fixed;left:12px;bottom:72px;z-index:40;width:min(360px,92vw);max-height:calc(100dvh - 95px);overflow:auto;box-sizing:border-box;color:#fff4da;background:linear-gradient(155deg,#44071db5,#4c061dec 43%,#250411 96%),url('/mobile/crm/assets/agreements/translation-1.webp') center top/cover;border:1px solid #efcc86;border-radius:18px;padding:14px;box-shadow:0 8px 32px #17020866;font:14px/1.4 sans-serif;display:none";
    root.style.maxHeight = "calc(100dvh - 94px)";
    root.style.overflowY = "auto";
    root.style.boxSizing = "border-box";
    var head = el("div", "", "Компютърът на Тед");
    head.style.cssText = "color:#ffe7bb;font:700 19px/1.2 Georgia,serif;margin-bottom:12px;display:flex;justify-content:space-between;align-items:center";
    var close = el("button", "", "×");
    close.style.cssText = "border:1px solid #e8bc78;border-radius:50%;width:32px;height:32px;color:#ffe9bc;background:#51081bb5;font-size:20px;cursor:pointer";
    close.onclick = function () { root.style.display = "none"; };
    head.appendChild(close);
    var status = el("div", "");
    status.setAttribute("data-testid", "mobile-sleep-status");
    var img = el("img", "");
    img.alt = "Екран на компютъра";
    img.style.cssText = "width:100%;border-radius:10px;background:#27030c75;min-height:80px";
    img.setAttribute("data-testid", "mobile-live-fallback");
    var btns = el("div", "");
    btns.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;margin-top:8px";
    function btn(label, testid, fn, parent) {
      var b = el("button", "", label);
      b.type = "button";
      b.setAttribute("data-testid", testid);
      b.style.cssText = "cursor:pointer;flex:auto;min-height:40px;border:1px solid #e9c88d99;background:linear-gradient(148deg,#a72e52c0,#520617dc);color:#fff3dc;border-radius:11px;padding:7px 10px";
      b.onclick = fn;
      (parent || btns).appendChild(b);
    }
    var personal = el("div"), note = el("div"), opening = false;
    personal.style.cssText = "display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px";
    note.setAttribute("role", "status");
    function shortcut(label, mode) {
      btn(label, "mobile-ted-" + mode, async function () {
        if (opening) return;
        var s = session(), owner = s && s.user && s.user.id;
        if (!owner || !token(owner)) { note.textContent = "Първо влез в профила си в Тед."; return; }
        opening = true;
        note.textContent = "Зареждам…";
        try {
          var m = await import("/mobile/ted-habits.js?v=learn1");
          if (root.style.display === "none" || !token(owner)) { note.textContent = ""; return; }
          await m.openHabits({ mode: mode, token: async function () { return token(owner); } });
          note.textContent = "";
          root.style.display = "none";
        } catch (e) { note.textContent = "Не успях да отворя прозореца. Опитай отново."; }
        finally { opening = false; }
      }, personal);
    }
    shortcut("Вход в сайт", "computer");
    shortcut("Всекидневни проверки", "daily");
    shortcut("Правила и умения", "learn");
    async function refresh() {
      var st = await api("sandbox_status", {});
      status.textContent = st && st.sandbox && st.sandbox.status === "sleeping" ? "Компютърът спи" : st && st.ok ? "Компютърът е буден" : "Състоянието не е достъпно";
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
    root.appendChild(personal);
    root.appendChild(note);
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
