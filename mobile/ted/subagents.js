/* Stage 09 overlay: SubagentPanel + GroupRoom on /mobile/ted/ via /api/tools */
(function () {
  if (window.__tedSubagents) return;
  window.__tedSubagents = true;
  function token() {
    try {
      var raw = localStorage.getItem("ted-web:secure:session") || localStorage.getItem("nd-crm-auth");
      var sess = raw ? JSON.parse(raw) : null;
      if (sess && sess.currentSession) sess = sess.currentSession;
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
    if (document.getElementById("ted-subagents")) return;
    var root = el("div", "");
    root.id = "ted-subagents";
    root.setAttribute("data-testid", "mobile-subagents");
    root.style.cssText = "position:fixed;right:12px;bottom:72px;z-index:40;max-width:min(360px,92vw);background:linear-gradient(145deg,rgba(86,132,230,.34),rgba(12,42,128,.72));border:1px solid rgba(232,244,255,.55);border-radius:18px;padding:10px 12px;box-shadow:inset 0 1px 5px rgba(255,255,255,.22),0 8px 22px rgba(4,17,51,.28);backdrop-filter:blur(16px) saturate(135%);color:#f4f8ff;font:14px/1.4 sans-serif;display:none";
    var head = el("div", "", "Подагенти и стая");
    head.style.cssText = "font-weight:700;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center";
    var close = el("button", "", "×");
    close.style.cssText = "border:0;background:transparent;font-size:20px;cursor:pointer";
    close.onclick = function () { root.style.display = "none"; };
    head.appendChild(close);
    var status = el("div", "");
    status.setAttribute("data-testid", "mobile-subagent-status");
    var queued = el("div", "");
    queued.setAttribute("data-testid", "mobile-queued-badge");
    var spawn = el("button", "", "3 паралелни");
    spawn.onclick = function () {
      api("subagent_fanout", { jobs: [{ kind: "executor" }, { kind: "knowledgeWork" }, { kind: "computerUse" }] }).then(function (r) {
        status.textContent = (r && r.summary) || (r && r.error) || "";
      });
    };
    var roomBtn = el("button", "", "Неприоритетно");
    roomBtn.onclick = function () {
      api("teammate_list", {}).then(function (list) {
        var mates = (list && list.teammates) || [];
        var ensure = mates.length ? Promise.resolve(mates) : api("teammate_upsert", { bot_name: "Дот", role: "teammate", wake_policy: "priority" }).then(function (createdMate) {
          return createdMate && createdMate.teammate ? [createdMate.teammate] : [];
        });
        return ensure.then(function (ready) {
          if (!ready.length) return { ok: false, error: "no_teammate" };
          return api("room_list", {}).then(function (rooms) {
            var room = rooms && rooms.rooms && rooms.rooms[0];
            if (room && room.members && room.members.length) return { ok: true, room: room };
            return api("room_create", { name: "Екип", members: ready.map(function (m) { return m.id; }) }).then(function (createdRoom) {
              return createdRoom && createdRoom.room ? { ok: true, room: createdRoom.room } : createdRoom;
            });
          });
        });
      }).then(function (created) {
        var id = created && created.room && created.room.id;
        if (!id) return;
        return api("room_message", { roomId: id, body: "опашка", priority: false }).then(function () {
          return api("room_messages", { roomId: id });
        });
      }).then(function (msgs) {
        queued.textContent = "На опашка: " + ((msgs && msgs.queued) || 0);
      });
    };
    root.appendChild(head);
    root.appendChild(status);
    root.appendChild(queued);
    root.appendChild(spawn);
    root.appendChild(roomBtn);
    document.body.appendChild(root);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
