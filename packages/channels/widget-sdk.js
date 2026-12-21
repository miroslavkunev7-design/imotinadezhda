/* Ted Dot Web Widget SDK. CRM embed preserves collect/upload/video/mail + nd-data-changed.
   Public visitor lead bot talks only to widget_lead. Does not load mobile/ash.js internals. */
(function (root) {
  "use strict";

  function qs(sel, el) { return (el || document).querySelector(sel); }

  function changed() {
    try { root.dispatchEvent(new CustomEvent("nd-data-changed")); } catch (e) {}
  }

  function post(url, body, token) {
    var headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;
    return fetch(url, { method: "POST", headers: headers, body: JSON.stringify(body || {}) })
      .then(function (r) { return r.json(); });
  }

  function mountCrm(opts) {
    var o = opts || {};
    var host = typeof o.el === "string" ? qs(o.el) : (o.el || document.body);
    if (!host) return null;
    var box = document.createElement("div");
    box.className = "ted-dot-crm-widget";
    box.setAttribute("data-ted-widget", "crm");
    box.innerHTML = '<button type="button" data-act="collect">Събиране</button>' +
      '<button type="button" data-act="upload">Качване</button>' +
      '<button type="button" data-act="video">Видео</button>' +
      '<button type="button" data-act="mail">Поща</button>';
    host.appendChild(box);
    box.addEventListener("click", function (ev) {
      var act = ev.target && ev.target.getAttribute("data-act");
      if (!act) return;
      var token = o.token || "";
      if (act === "collect") post("/api/collect", { action: "collect" }, token).then(changed);
      if (act === "upload") {
        var input = document.createElement("input");
        input.type = "file";
        input.onchange = function () { changed(); };
        input.click();
      }
      if (act === "video") post("/api/video", { action: "status" }, token).then(changed);
      if (act === "mail") post("/api/email", { action: "providers" }, token).then(changed);
    });
    return box;
  }

  function mountLead(opts) {
    var o = opts || {};
    var host = typeof o.el === "string" ? qs(o.el) : (o.el || document.body);
    if (!host) return null;
    var box = document.createElement("form");
    box.className = "ted-dot-lead-widget";
    box.setAttribute("data-ted-widget", "lead");
    box.innerHTML = '<input name="name" placeholder="Име" />' +
      '<input name="phone" placeholder="Телефон" />' +
      '<textarea name="text" placeholder="Какво търсите?"></textarea>' +
      '<button type="submit">Изпрати</button><p class="ted-dot-lead-reply"></p>';
    host.appendChild(box);
    box.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var fd = new FormData(box);
      post("/api/tools?action=widget_lead", {
        action: "widget_lead",
        name: fd.get("name"),
        phone: fd.get("phone"),
        text: fd.get("text"),
        sessionId: o.sessionId || ""
      }).then(function (j) {
        var p = box.querySelector(".ted-dot-lead-reply");
        if (p) p.textContent = (j && (j.reply || j.error)) || "";
      });
    });
    return box;
  }

  var api = { mountCrm: mountCrm, mountLead: mountLead, notifyChanged: changed };
  root.TedDotWidget = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
