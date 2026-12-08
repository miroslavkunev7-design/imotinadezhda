/* CRM intake. Current site requests are in nd_inquiries. Earlier requests remain
   available as activity history, alongside links to communication workspaces. */
(function () {
  "use strict";
  var D = window.ND, U = window.NDUI;
  if (!D || !U) return;
  var esc = U.esc, ic = U.ic, money = U.money;
  var css =
    "#ndq{position:fixed;z-index:70;display:flex;flex-direction:column;border-radius:26px;border:1.5px solid rgba(237,196,122,.9);background:linear-gradient(165deg,rgba(255,250,244,.97),rgba(251,236,224,.96));box-shadow:0 0 0 1px rgba(255,255,255,.5) inset,0 0 26px rgba(255,214,150,.55),0 18px 44px rgba(60,8,18,.35);color:#3a0c12;font:400 15px/1.35 var(--cond,'Roboto Condensed',Arial,sans-serif);overflow:hidden;isolation:isolate;opacity:0;pointer-events:none;transition:opacity .22s ease,transform .26s cubic-bezier(.2,.8,.2,1)}" +
    "#ndq::after{content:'';position:absolute;right:0;top:0;bottom:0;width:48%;background:url(/mobile/crm/assets/nd/ph09.jpg) center/cover;opacity:.16;z-index:-1;-webkit-mask-image:linear-gradient(270deg,#000 15%,transparent);mask-image:linear-gradient(270deg,#000 15%,transparent)}" +
    "#ndq.show{opacity:1;pointer-events:auto;transform:none}" +
    "#ndq{left:12px;right:12px;bottom:calc(128px + env(safe-area-inset-bottom,0px));max-height:min(68vh,640px);transform:translateY(26px)}" +
    "html.rail #ndq{left:calc(var(--rail,112px) + 14px);right:auto;top:14px;bottom:14px;width:400px;max-height:none;transform:translateX(-26px)}" +
    "#ndq .ndq-h{display:flex;align-items:center;gap:10px;padding:14px 16px 12px;border-bottom:1px solid rgba(227,178,94,.55);background:linear-gradient(180deg,rgba(163,33,58,.08),transparent)}" +
    "#ndq .ndq-h h3{margin:0;font:700 20px/1 var(--cond,'Roboto Condensed',Arial,sans-serif);color:#6b0a1c;display:flex;align-items:center;gap:8px}#ndq .ndq-h h3 svg{width:22px;height:22px;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round}" +
    "#ndq .ndq-h .x{margin-left:auto;width:34px;height:34px;border-radius:50%;border:1.5px solid #e3b25e;background:#fffaf4;color:#6b0a1c;font-size:18px;cursor:pointer}" +
    "#ndq .ndq-l{overflow:auto;padding:10px 12px 14px;display:grid;gap:8px;align-content:start}" +
    "#ndq .ndq-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;padding:8px 12px;border-bottom:1px solid rgba(227,178,94,.55)}" +
    "#ndq .ndq-tabs button,#ndq .ndq-more{min-height:44px;padding:6px 8px;border:1px solid #d5ab70;border-radius:12px;background:#fffaf4;color:#6b0a1c;font:inherit;font-weight:700;cursor:pointer}#ndq .ndq-tabs button[aria-pressed=true]{background:#7a0f22;color:#fff3dc}#ndq button:focus-visible{outline:2px solid #7a0f22;outline-offset:2px}" +
    "#ndq .ndq-i{display:grid;grid-template-columns:40px 1fr auto;gap:10px;align-items:center;padding:9px 10px;border-radius:16px;border:1px solid rgba(227,178,94,.7);background:linear-gradient(180deg,#fffdf9,#fbefe5);box-shadow:0 0 8px rgba(255,214,150,.4);cursor:pointer;text-align:left;color:inherit;transition:transform .2s,box-shadow .2s}" +
    "#ndq .ndq-i:hover{transform:translateY(-1px);box-shadow:0 0 0 1px rgba(237,196,122,.9),0 0 16px rgba(255,214,150,.7)}" +
    "#ndq .ndq-i .ib{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;color:#fff3dc;background:linear-gradient(180deg,#b42446,#7a0f22 55%,#4f0716);box-shadow:0 0 0 1.5px #edc47a,0 0 8px rgba(255,190,120,.55)}#ndq .ndq-i .ib svg{width:20px;height:20px}" +
    "#ndq .ndq-i b{display:block;font-size:15.5px;color:#4e0912}#ndq .ndq-i span.s{display:block;font-size:13px;color:#6b4a40}#ndq .ndq-i .st{justify-self:end;display:grid;gap:4px;justify-items:end}#ndq .ndq-i .st em{font-style:normal;padding:2px 8px;border-radius:9px;font-size:11.5px;font-weight:700;color:#fff3dc;background:linear-gradient(180deg,#e0a02c,#b0730e)}#ndq .ndq-i .st em.ok{background:linear-gradient(180deg,#4f9a2a,#2b6a10)}#ndq .ndq-i .st small{font-size:11.5px;color:#8d6a50}" +
    "#ndq .ndq-empty{padding:18px 10px;color:#6b4a40;font-size:15px}" +
    ".nv .nvq{position:absolute;top:10px;right:16px;min-width:20px;height:20px;padding:0 6px;border-radius:10px;background:linear-gradient(180deg,#f2c56a,#d6a447);color:#4a2015;font:700 12px/20px var(--sans,Arial);text-align:center;box-shadow:0 0 0 1.5px #fff6ea}#ndside .nv .nvq{top:6px;right:8px}" +
    "#nd-fwin .ndq-doc{display:grid;grid-template-columns:34px 1fr auto;gap:10px;align-items:center;padding:8px 10px;border-radius:14px;border:1px solid rgba(227,178,94,.6);background:rgba(255,255,255,.55);cursor:pointer;margin-top:6px}#nd-fwin .ndq-doc .k{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;color:#fff;font-weight:700;background:linear-gradient(180deg,#4f9a2a,#2b6a10)}#nd-fwin .ndq-doc.bad .k{background:linear-gradient(180deg,#c8233f,#7a0f22)}#nd-fwin .ndq-doc b{display:block;font-size:15px;color:#4e0912}#nd-fwin .ndq-doc small{display:block;font-size:12.5px;color:#6b4a40}#nd-fwin .ndq-doc.bad small{color:#a1122c}#nd-fwin .ndq-doc .v{font-size:13px;color:#6b0a1c;font-weight:700}" +
    "#nd-fwin .ndq-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}#nd-fwin .ndq-acts button{flex:1;min-width:150px;height:42px;border-radius:14px;border:1.5px solid #e3b25e;background:linear-gradient(180deg,#fffcf9,#fbefe5);color:#6b0a1c;font:700 15px var(--cond,'Roboto Condensed',Arial,sans-serif);cursor:pointer}#nd-fwin .ndq-acts .pr{background:linear-gradient(180deg,#b42446,#7a0f22 55%,#4f0716);color:#fff3dc;border-color:#edc47a;box-shadow:0 0 12px rgba(255,190,120,.55)}#nd-fwin .ndq-acts button:disabled{opacity:.55}";
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  var MENU = '<svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
  var PAGE_SIZE = 30;
  var queues = {
    site: { label: "Обяви и огледи", rows: [], total: null, pending: null },
    mortgage: { label: "Ипотеки", rows: [], total: null, pending: null },
    history: { label: "По-стари входящи", rows: [], total: null },
    channels: { label: "Поща и чатове" }
  };
  var box = null, active = "site", opener = null, mailN = null, chatN = null;

  function inquiryQuery(view, columns, options) {
    var table = view === "history" ? "nd_activities" : view === "mortgage" ? "nd_inquiries" : "nd_site_inquiries";
    var q = D.sb().from(table).select(columns, options);
    if (view === "history") return q.eq("data->>source", "site").is("data->>inquiry_id", null).is("data->>site_inquiry_id", null);
    if (view === "mortgage") return q.eq("data->>kind", "mortgage");
    return q.in("data->>kind", ["inquiry", "viewing"]);
  }
  function refreshCounts() {
    return D.ready().then(function () {
      return Promise.all(["site", "mortgage"].map(function (view) {
        return inquiryQuery(view, "id", { count: "exact", head: true }).eq("data->>status", "Ново").then(function (r) {
          if (r.error) throw r.error;
          queues[view].pending = r.count;
        }).catch(function () { queues[view].pending = null; });
      }));
    }).catch(function () {}).then(function () { badge(); render(); });
  }
  function load(view, more) {
    var queue = queues[view];
    if (queue.loading) { render(); return queue.loading; }
    if (view === "channels") {
      queue.loading = D.ready().then(function () {
        return Promise.all([
          D.load("mail").then(function (rows) { mailN = rows.filter(function (m) { return m.folder === "in" && !m.read; }).length; }).catch(function () { mailN = null; }),
          D.load("chats").then(function (rows) { chatN = rows.reduce(function (n, c) { return n + (+c.unread || 0); }, 0); }).catch(function () { chatN = null; })
        ]);
      }).catch(function () {}).finally(function () { queue.loading = null; render(); });
      render();
      return queue.loading;
    }
    queue.error = false;
    var offset = more ? queue.rows.length : 0;
    var limit = more ? PAGE_SIZE : Math.max(PAGE_SIZE, queue.rows.length);
    queue.loading = D.ready().then(function () {
      return inquiryQuery(view, "id,data,created_at", { count: "exact" })
        .order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + limit - 1);
    }).then(function (r) {
      if (r.error) throw r.error;
      queue.total = r.count;
      var rows = r.data.map(function (row) { return Object.assign({}, row.data, { id: row.id, _created: row.created_at }); });
      queue.rows = more ? queue.rows.concat(rows) : rows;
    }).catch(function () { queue.error = true; }).finally(function () { queue.loading = null; render(); });
    render();
    return queue.loading;
  }
  function badge() {
    var known = queues.site.pending != null && queues.mortgage.pending != null;
    var n = known ? queues.site.pending + queues.mortgage.pending : 0;
    [].forEach.call(document.querySelectorAll('[data-nav="Запитвания"]'), function (b) {
      var q = b.querySelector(".nvq");
      if (!q) { q = document.createElement("b"); q.className = "nvq"; b.appendChild(q); }
      q.textContent = n || "";
      q.hidden = !n;
      b.setAttribute("aria-label", n ? "Запитвания, нови: " + n : "Запитвания");
    });
  }
  function when(t) { return t ? U.bgDateTime(t) : ""; }
  function go(url) { if (window.goTo) window.goTo(url); else location.href = url; }
  function render() {
    if (!box) return;
    var focus = document.activeElement, focusedView = focus && focus.getAttribute("data-view");
    var closeFocused = focus && box.contains(focus) && focus.matches(".x");
    var scrollTop = box.querySelector(".ndq-l");
    scrollTop = scrollTop ? scrollTop.scrollTop : 0;
    var queue = queues[active];
    var h = '<div class="ndq-h"><h3 id="ndq-title">' + MENU + 'Запитвания</h3><button type="button" class="x" aria-label="Затвори">✕</button></div><div class="ndq-tabs">';
    h += Object.keys(queues).map(function (view) {
      var entry = queues[view];
      return '<button type="button" data-view="' + view + '" aria-pressed="' + (view === active) + '">' + entry.label + (entry.pending > 0 ? " („Ново“: " + entry.pending + ")" : "") + "</button>";
    }).join("");
    h += '</div><div class="ndq-l" aria-busy="' + !!queue.loading + '">';
    if (active === "channels") {
      h += channel("mail", "Поща", "Входящи и изпратени имейли", mailN);
      h += channel("chat", "Чатове", "Разговори с клиенти", chatN);
      h += channel("assistant", "Тед · n8n", "AI асистент за CRM", null);
    } else {
      h += queue.rows.map(function (row, index) { return queueRow(row, index); }).join("");
      if (queue.loading) h += '<div class="ndq-empty" role="status">Зареждане…</div>';
      else if (queue.error) h += '<div class="ndq-empty" role="status">Записите не се заредиха.</div><button type="button" class="ndq-more" data-retry>Опитай отново</button>';
      else if (!queue.rows.length && queue.total != null) h += '<div class="ndq-empty">Няма записи в този изглед.</div>';
      else if (queue.rows.length < queue.total) h += '<button type="button" class="ndq-more" data-more>Покажи още (' + queue.rows.length + ' от ' + queue.total + ')</button>';
    }
    box.innerHTML = h + "</div>";
    box.querySelector(".ndq-l").scrollTop = scrollTop;
    if (!box.inert && focusedView && queues[focusedView]) box.querySelector('[data-view="' + focusedView + '"]').focus();
    if (!box.inert && closeFocused) box.querySelector(".x").focus();
  }
  function channel(key, title, caption, unread) {
    return '<button type="button" class="ndq-i" data-channel="' + key + '"><span class="ib">' + ic("mail") + '</span><span><b>' + title + '</b><span class="s">' + caption + '</span></span><span class="st">' + (unread == null ? "" : '<em>' + unread + ' непрочетени</em>') + '</span></button>';
  }
  function propertyLabel(row) {
    return typeof row.property === "string" ? row.property : row.property ? [row.property.code, row.property.title].filter(Boolean).join(" · ") : "";
  }
  function queueRow(row, index) {
    var mortgage = active === "mortgage", viewing = row.kind === "viewing";
    var title = esc(row.name || row.client || "Посетител");
    var caption = active === "history" ? row.text : [mortgage ? row.typeLabel : viewing ? "Заявка за оглед" : "Запитване", propertyLabel(row)].filter(Boolean).join(" · ");
    var docs = Array.isArray(row.docs) ? row.docs : [];
    var time = esc(when(row.at || row._created));
    if (mortgage) time = docs.filter(function (d) { return d.status === "ok"; }).length + "/" + docs.length + " док. · " + time;
    var status = row.status ? '<em class="' + (row.status === "Ново" ? "" : "ok") + '">' + esc(row.status) + "</em>" : "";
    return '<button type="button" class="ndq-i" data-inquiry-row="' + index + '"><span class="ib">' + ic(mortgage ? "landmark" : viewing ? "calendar" : "mail") + "</span><span><b>" + title + '</b><span class="s">' + esc(String(caption || "").slice(0, 140)) + '</span></span><span class="st">' + status + '<small>' + time + '</small></span></button>';
  }
  function build() {
    if (box) return box;
    box = document.createElement("section"); box.id = "ndq"; box.setAttribute("role", "region"); box.setAttribute("aria-labelledby", "ndq-title"); box.inert = true;
    document.body.appendChild(box);
    box.addEventListener("click", function (e) {
      if (e.target.closest(".x")) { hide(true); return; }
      var tab = e.target.closest("[data-view]");
      if (tab) { active = tab.getAttribute("data-view"); load(active); box.querySelector(".ndq-l").scrollTop = 0; return; }
      if (e.target.closest("[data-more]")) { load(active, true); return; }
      if (e.target.closest("[data-retry]")) { load(active); return; }
      var item = e.target.closest("[data-inquiry-row]");
      if (item) { var row = queues[active].rows[+item.getAttribute("data-inquiry-row")]; hide(true); if (active === "mortgage") card(row); else requestCard(row, active === "history"); return; }
      var channelButton = e.target.closest("[data-channel]");
      if (channelButton) {
        var channelKey = channelButton.getAttribute("data-channel");
        hide(true);
        if (channelKey === "assistant") { if (window.NDAsh && window.NDAsh.use) window.NDAsh.use("n8n"); return; }
        go(channelKey === "chat" ? "crm-chat.html" : "crm-poshta.html");
      }
    });
    document.addEventListener("click", function (e) { if (box && box.classList.contains("show") && !box.contains(e.target) && !e.target.closest('[data-nav="Запитвания"]')) hide(); }, true);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && box.classList.contains("show")) hide(true); });
    return box;
  }
  function show() {
    build(); box.inert = false; load(active); refreshCounts();
    requestAnimationFrame(function () { box.classList.add("show"); box.querySelector(".x").focus(); });
  }
  function hide(restoreFocus) { if (box) { box.classList.remove("show"); box.inert = true; } if (restoreFocus && opener) opener.focus(); }
  function toggle() { if (box && box.classList.contains("show")) hide(true); else show(); }

  function detailTable(rows) {
    return '<table class="ndq-t" style="width:100%;border-collapse:collapse;font-size:16px">' + rows.filter(function (row) { return row[1]; }).map(function (row) {
      return '<tr><th scope="row" style="padding:5px 10px 5px 0;color:#8d1530;text-align:left;vertical-align:top">' + esc(row[0]) + '</th><td style="padding:5px 0;white-space:pre-wrap"><b>' + esc(row[1]) + "</b></td></tr>";
    }).join("") + "</table>";
  }
  function relatedLinks(row, historical) {
    var destinations = [];
    if (!historical && row.kind === "viewing" && row.id && row.source === "site") destinations.push(["Планирай оглед", "crm-kalendar.html#viewing=" + encodeURIComponent(row.id)]);
    if (row.client_id) destinations.push(["Отвори клиента", "crm-klienti.html#" + encodeURIComponent(row.client_id)]);
    var prop = row.property_id || (row.property && row.property.id);
    if (prop) destinations.push(["Отвори имота", "crm-imoti.html#" + encodeURIComponent(prop)]);
    if (row.project_slug === "shumen-kv-366") {
      var unit = row.unit_number != null ? "?u=" + encodeURIComponent(row.unit_number) + "#plan" : "";
      destinations.push(["Отвори проекта", "/mobile/nc-shumen.html" + unit]);
    } else if (row.project_slug) {
      var query = "?p=" + encodeURIComponent(row.project_slug) + (row.unit_id ? "&u=" + encodeURIComponent(row.unit_id) : "");
      destinations.push(["Отвори проекта", "/mobile/nc.html" + query]);
    }
    return destinations.length ? '<div class="ndq-acts">' + destinations.map(function (entry) {
      return '<button type="button" data-inquiry-link="' + esc(entry[1]) + '">' + entry[0] + '</button>';
    }).join("") + "</div>" : "";
  }
  function followLink(e) {
    var link = e.target.closest("[data-inquiry-link]");
    if (!link) return;
    var href = link.getAttribute("data-inquiry-link");
    U.close();
    if (location.pathname.endsWith("/crm-kalendar.html") && href.startsWith("crm-kalendar.html#viewing=")) location.hash = href.slice(href.indexOf("#"));
    else go(href);
  }
  function requestCard(row, historical) {
    if (!row) return;
    var title = historical ? "Запис от сайта" : row.kind === "viewing" ? "Заявка за оглед" : "Запитване за имот";
    var details = [["Име", row.name || row.client], ["Телефон", row.phone], ["Имейл", row.email], ["Обява", propertyLabel(row)],
      ["Дата за оглед", row.viewing_date], ["Час за оглед", row.viewing_time], ["Съобщение", row.message || row.text],
      ["Подадено", when(row.at || row._created)], ["Статус", row.status]];
    var canReview = !historical && row.status === "Ново";
    var x = U.open({ title: title, icon: "mail", photo: "nd/ph13.jpg", inline: null, view: true, noSave: !canReview, stayAfterSave: false,
      html: '<div class="ndg noimg one"><div class="ndg-f">' + detailTable(details) + relatedLinks(row, historical) + "</div></div>",
      saveText: "Отбележи като разгледано", cancelText: "Затвори",
      onSave: function () {
        return D.sb().rpc("nd_review_site_inquiry", { p_inquiry_id: row.id }).then(function (r) {
          if (r.error) throw r.error;
          row.status = r.data;
          D.say("Запитването е разгледано.");
          refreshCounts(); render();
        });
      }
    });
    x.q("nd-f-body").onclick = followLink;
  }

  function card(i) {
    if (!i) return;
    var docs = (Array.isArray(i.docs) ? i.docs : []).map(function (d) { return Object.assign({}, d, { name: d.label || d.name || d.key, mime: d.mime || "" }); });
    var pay = i.payment && (i.payment.from || i.payment.to) ? "от € " + money(i.payment.from) + " до € " + money(i.payment.to) + " / месец (кредит € " + money(i.payment.loan) + ", " + (i.payment.years || "") + " г., " + (i.payment.rate || "") + ")" : "";
    var info = [["Име", i.name], ["Телефон", i.phone], ["Имейл", i.email], ["Кандидатства като", i.typeLabel], ["Обява", i.property ? [i.property.code, i.property.title, i.property.city, i.property.price ? "€ " + money(i.property.price) : ""].filter(Boolean).join(" · ") : ""], ["Вноска", pay], ["Период на извлеченията", i.months ? "последните " + i.months + " месеца" : ""], ["Подадено", when(i.at || i._created)], ["Статус", i.status || "Ново"]].filter(function (x) { return x[1]; });
    var okN = docs.filter(function (d) { return d.status === "ok"; }).length;
    var html = '<div class="ndg noimg one"><div class="ndg-h">' + ic("landmark") + 'Кандидатура за ипотечен кредит</div><div class="ndg-f">' + detailTable(info) + '</div></div>' +
      '<div class="ndg noimg one"><div class="ndg-h">' + ic("file-text") + "Документи (" + okN + " приети от " + docs.length + ')</div><div class="ndg-f" id="ndq-docs">' + (docs.length ? docs.map(function (d, k) { return '<button type="button" class="ndq-doc ' + (d.status === "ok" ? "ok" : "bad") + '" data-d="' + k + '"><span class="k" aria-hidden="true">' + (d.status === "ok" ? "✔" : "✖") + "</span><span><b>" + esc(d.name) + "</b><small>" + esc(d.status === "ok" ? (d.summary || "Приет") : ("Грешен документ" + (d.summary ? " – " + d.summary : ""))) + '</small></span><span class="v">Отвори</span></button>'; }).join("") : '<div class="ndempty">Няма прикачени документи.</div>') + "</div></div>" + relatedLinks(i);
    var isCurrent;
    var x = U.open({ title: "Кандидатура – " + (i.name || ""), icon: "landmark", photo: "nd/ph13.jpg", html: html, inline: null, view: true, noSave: !!i.client_id, saveText: "Запази карта на клиента", cancelText: "Затвори",
      ready: function (modal) { isCurrent = modal.isCurrent; },
      onSave: function () {
        return D.sb().rpc("nd_convert_mortgage_inquiry", { p_inquiry_id: i.id }).then(function (r) {
          if (r.error) throw r.error;
          i.status = "Записан"; i.client_id = r.data.client_id; i.saved_at = r.data.saved_at;
          D.say(r.data.existing ? "Клиентът вече е записан." : "Клиентът е записан. Приети документи: " + r.data.document_count + ".");
          window.dispatchEvent(new CustomEvent("nd-data-changed"));
          if (isCurrent()) card(i);
          return false;
        });
      },
      onDelete: function () { if (!confirm("Да изтрия ли кандидатурата?")) return false; return D.del("inquiries", i.id).then(function () { var queue = queues.mortgage; queue.rows = queue.rows.filter(function (z) { return z.id !== i.id; }); queue.total = Math.max(0, queue.total - 1); refreshCounts(); render(); D.say("Изтрито"); }); } });
    var body = x.q("nd-f-body");
    body.onclick = function (e) {
      var d = e.target.closest("[data-d]"); if (d) { window.NDDocs ? NDDocs.view(x.q("ndq-docs"), docs.map(function (z) { return { name: z.name, path: z.path, mime: z.mime }; }), +d.getAttribute("data-d")) : D.fileUrl(docs[+d.getAttribute("data-d")].path).then(function (u) { if (u) window.open(u, "_blank"); }); return; }
      followLink(e);
    };
  }

  document.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest('[data-nav="Запитвания"]'); if (b) { e.preventDefault(); e.stopImmediatePropagation(); opener = b; toggle(); } }, true);
  window.NDInquiries = { open: show, close: hide, card: card,
    reload: function () { return Promise.all([load(active), refreshCounts()]); },
    mailBadge: function (n) { mailN = n || 0; render(); }, chatBadge: function (n) { chatN = n || 0; render(); } };
  refreshCounts();
  window.addEventListener("nd-data-changed", refreshCounts);
})();
