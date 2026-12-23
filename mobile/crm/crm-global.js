/* Global CRM windows available on every page: Сделки, Файлове, Отчети (bottom menu),
   Известия, Търсене, Настройки (header), Калкулатор, Всички дейности. Real data via crm-data.js. */
(function () {
  "use strict";
  var U = window.NDUI, D = window.ND;
  var esc = U.esc, ic = U.ic, fld = U.fld, row = U.row, section = U.section, money = U.money;
  var STAGES = ["Нова", "Оглед", "Оферта", "Предварителен договор", "Нотариус", "Приключена", "Отказана"];
  function say(m) { D.say(m); }
  function iso(d) { d = d || new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function confirmBtn(b, fn) {
    if (!b.dataset.ok) { b.dataset.ok = 1; b.style.boxShadow = "0 0 0 3px #c81a3a"; say("Натиснете отново за изтриване"); setTimeout(function () { delete b.dataset.ok; b.style.boxShadow = ""; }, 2500); return; }
    fn();
  }
  function go(url) { if (window.goTo) window.goTo(url); else location.href = url; }

  /* ---------- Сделки ---------- */
  function deals(opts) {
    opts = opts || {};
    var list = [], clients = [], props = [], brokers = [], ctx, editing = null;
    var selectedProperty = null;
    function propertyLabel(p) {
      return (p.num ? "И#" + p.num + " · " : "") + (p.code || "") + " · " + (p.title || "") + (p.city ? ", " + p.city : "");
    }
    var DKIND = ["Продажба", "Покупка", "Наем", "Отдаване под наем", "Замяна", "Лизинг"];
    var DRISK = ["Няма", "Наследство", "Съсобственост", "Ипотека за заличаване", "Възбрана", "Пълномощник", "Купувач чужденец", "Продавач фирма", "Имот в строеж", "Отказ – задържано капаро", "Отказ – върнато капаро", "Съдебен спор", "Друго"];
    function form(d) {
      if (!d && selectedProperty) {
        var p = selectedProperty, kind = p.deal === "rent" ? "Наем" : "Продажба";
        d = { stage: STAGES[0], commission_pct: p.commission == null ? 3 : p.commission, kind: kind,
          property: propertyLabel(p), amount: p.price, title: kind + " · " + (p.title || p.code || p.id) };
      }
      d = d || { stage: STAGES[0], commission_pct: 3 };
      var rows = list.slice().sort(function (a, b) { return String(b._updated).localeCompare(String(a._updated)); }).map(function (x) {
        var ct = U.commTotal(x), com = ct ? " · комисионна " + money(ct) + " €" : "";
        return row("handshake", x.title, (x.kind ? x.kind + " · " : "") + (x.client ? x.client + " · " : "") + (x.stage || "") + (x.amount ? " · " + money(x.amount) + " €" : "") + com, x.deadline ? "до " + U.bgDate(x.deadline + "T00:00") : "",
          '<button type="button" data-ed="' + esc(x.id) + '" aria-label="Редактирай">' + ic("pencil") + '</button><button type="button" class="rm" data-rm="' + esc(x.id) + '" aria-label="Изтрий">' + ic("trash-2") + "</button>");
      });
      return '<div class="wide" id="g-deals">' + section("Всички сделки (" + list.length + ")", "handshake", rows, "Още няма сделки.") + "</div>" +
        U.group(editing ? "Редакция на сделка" : "Нова сделка", "handshake", "nd/ph18.jpg",
        fld({ id: "s-title", label: "Сделка", icon: "handshake", value: d.title, required: true, wide: true, ph: "напр. Продажба – тристаен, Шумен" }) +
        fld({ id: "s-kind", label: "Вид сделка", icon: "tag", type: "select", value: d.kind || "Продажба", options: DKIND }) +
        fld({ id: "s-stage", label: "Етап", icon: "tag", type: "select", value: d.stage, options: STAGES }) +
        fld({ id: "s-client", label: "Купувач / наемател", icon: "user", type: "select", value: d.client_id || "", options: [["", "— без клиент —"]].concat(clients.map(function (c) { return [c.id, (c.num ? "К#" + c.num + " · " : "") + c.name]; })) }) +
        fld({ id: "s-seller", label: "Продавач / наемодател", icon: "user-round", value: d.seller, list: "s-clist" }) +
        '<datalist id="s-clist">' + clients.map(function (c) { return '<option value="' + esc(c.name) + '">'; }).join("") + "</datalist>" +
        fld({ id: "s-prop", label: "Имот", icon: "house", value: d.property, list: "s-plist", wide: true, ph: "изберете от имотите или въведете" }) +
        '<datalist id="s-plist">' + props.map(function (p) { return '<option value="' + esc(propertyLabel(p)) + '">'; }).join("") + "</datalist>" +
        fld({ id: "s-broker", label: "Брокер", icon: "contact-round", type: "select", value: d.broker || "", options: [["", "—"]].concat(brokers.map(function (b) { return [b.name, b.name]; })) }), { lw: 140 }) +
        U.group("Финанси по сделката", "coins", "nd/ph16.jpg",
        fld({ id: "s-amount", label: "Цена по сделката (€)", icon: "coins", value: d.amount, type: "number" }) +
        fld({ id: "s-dep", label: "Капаро / депозит (€)", icon: "circle-dollar-sign", value: d.deposit, type: "number" }) +
        fld({ id: "s-pay", label: "Плащане", icon: "landmark", type: "select", value: d.payment || "", options: ["", "Кеш", "Банков кредит", "Кеш + кредит", "Лизинг", "Замяна"].map(function (x) { return [x, x || "—"]; }) }) +
        fld({ id: "s-bank", label: "Банка", icon: "landmark", value: d.bank, list: "s-banks", ph: "при кредит" }) +
        '<datalist id="s-banks">' + ["Банка ДСК", "ОББ", "УниКредит Булбанк", "Fibank", "Пощенска банка", "Алианц Банк", "ЦКБ", "ПроКредит Банк", "Тексим Банк", "Инвестбанк", "БАКБ", "Общинска банка", "D Commerce Bank", "Токуда Банк"].map(function (b) { return '<option value="' + b + '">'; }).join("") + "</datalist>" +
        fld({ id: "s-loan", label: "Одобрен кредит (€)", icon: "coins", value: d.loan, type: "number" }), { lw: 140 }) +
        U.commHtml(d) +
        U.calcHtml(false, true) +
        U.group("Срокове и нотариус", "calendar", "nd/ph04.jpg",
        fld({ id: "s-dview", label: "Оглед", icon: "calendar-check", value: d.d_view, type: "date" }) +
        fld({ id: "s-dpre", label: "Предварителен договор", icon: "file-pen", value: d.d_pre, type: "date" }) +
        fld({ id: "s-dnot", label: "Нотариус – дата", icon: "landmark", value: d.d_notary, type: "date" }) +
        fld({ id: "s-dead", label: "Краен срок", icon: "calendar", value: d.deadline, type: "date" }) +
        fld({ id: "s-notary", label: "Нотариус", icon: "user-round", value: d.notary, ph: "име / район" }) +
        fld({ id: "s-keys", label: "Ключове предадени", icon: "key-round", type: "select", value: d.keys ? "1" : "", options: [["", "Не"], ["1", "Да"]] }), { lw: 140 }) +
        U.group("Особени обстоятелства", "shield", "nd/ph06.jpg",
        fld({ id: "s-risk", label: "Ситуация", icon: "shield", type: "select", value: d.risk || "Няма", options: DRISK }) +
        fld({ id: "s-lost", label: "Причина за отказ", icon: "circle-x", value: d.lost_reason, ph: "ако сделката е отказана" }) +
        fld({ id: "s-note", label: "Бележка", icon: "file-text", value: d.note, type: "ta", wide: true }), { lw: 140 });
    }
    function bind() {
      var pi = ctx.q("s-prop"); if (pi) pi.addEventListener("change", function () {
        var p = props.filter(function (x) { return pi.value.indexOf((x.num ? "И#" + x.num + " · " : "") + (x.code || "") + " · " + (x.title || "")) === 0; })[0]; if (!p) return;
        var a = ctx.q("cm-area"), m = ctx.q("s-amount");
        if (a && !a.value && p.area) a.value = p.area; if (m && !m.value && p.price) m.value = p.price;
        ctx.body.dispatchEvent(new Event("input"));
      });
      var box = ctx.q("g-deals"); if (!box) return;
      box.onclick = function (e) {
        var rm = e.target.closest("[data-rm]"), ed = e.target.closest("[data-ed]");
        if (rm) confirmBtn(rm, function () { var id = rm.getAttribute("data-rm"); D.del("deals", id).then(function () { list = list.filter(function (x) { return x.id !== id; }); say("Сделката е изтрита"); ctx.rerender(form()); }); });
        if (ed) { editing = list.filter(function (x) { return x.id === ed.getAttribute("data-ed"); })[0]; ctx.rerender(form(editing)); var t = ctx.q("s-title"); if (t) t.scrollIntoView({ behavior: "smooth", block: "center" }); }
      };
    }
    if (!opts.inline) {
      if (window.NDDealsAPI && window.NDDealsAPI.showList && !opts.focusNew) window.NDDealsAPI.showList();
      else go("crm-sdelki.html" + (opts.focusNew ? "#new" : ""));
      return;
    }
    U.open({
      inline: opts.inline || null, _tab: !!(opts.inline && opts.prop_id),
      title: "Сделки", icon: "handshake", photo: "nd/ph11.jpg", html: '<div class="wide ndempty">Зареждане…</div>', saveText: "Запиши сделката", keepOpen: true, required: ["s-title"],
      ready: function (x) { ctx = x; D.ready().then(function () { return Promise.all([D.load("deals"), D.load("clients"), D.load("properties", { cols: "light" }).catch(function () { return []; }), D.load("brokers").catch(function () { return []; })]); }).then(function (r) { list = r[0]; clients = r[1]; props = r[2] || []; brokers = r[3] || [];
        if (opts.prop_id) selectedProperty = props.find(function (p) { return p.id === opts.prop_id; }) || null;
        x.rerender(form());
        var target=location.hash.slice(1);
        if(!window.NDDeals4 && opts.inline && opts.inline.id==="dhost" && /^(?:deal|id)=/.test(target)){
          var query=new URLSearchParams(target), targetId=query.get("id")||query.get("deal");
          var chosen=list.find(function(d){return String(d.id)===targetId});
          if(chosen){
            history.replaceState(history.state,"",location.pathname+location.search);
            setTimeout(function(){
              if(window.NDDeals4&&window.NDDeals4.open)return window.NDDeals4.open(chosen.id);
              var btn=Array.from(document.querySelectorAll("#g-deals button[data-ed]")).find(function(b){return b.dataset.ed===String(chosen.id)});
              if(btn)btn.click()
            },100)
          }
        }
        if (opts.focusNew) { var t = x.q("s-title"); if (t) t.scrollIntoView({ block: "center" }); }
        if (opts.focusCalc) { var k = x.q("cm-cb"); if (k) { k.closest(".ndg").scrollIntoView({ block: "start" }); var sc = document.getElementById("nd-fscroll"); if (sc) sc.scrollTop -= 140; } } }); },
      ready2: function () { bind(); if (ctx.q("cm-res")) U.commBind(ctx, "s-amount"); if (ctx.q("k-res")) U.calcBind(ctx, "s-amount", null); },
      onSave: function (g) {
        var n = function (id) { var v = g(id).replace(/\s/g, "").replace(",", "."); return v === "" ? null : Number(v); };
        var c = clients.filter(function (x) { return x.id === g("s-client"); })[0];
        var d = editing || {}, isNew = !editing;
        if (isNew && selectedProperty && g("s-prop") === propertyLabel(selectedProperty).trim()) d.prop_id = selectedProperty.id;
        if (!isNew && d.prop_id && g("s-prop") !== String(d.property || "").trim()) delete d.prop_id;
        Object.assign(d, { title: g("s-title"), client_id: c ? c.id : null, client: c ? c.name : "", property: g("s-prop"), stage: g("s-stage"), amount: n("s-amount"), deadline: g("s-dead"), note: g("s-note"),
          kind: g("s-kind"), seller: g("s-seller"), broker: g("s-broker"), deposit: n("s-dep"), payment: g("s-pay"), bank: g("s-bank"), loan: n("s-loan"),
          d_view: g("s-dview"), d_pre: g("s-dpre"), d_notary: g("s-dnot"), notary: g("s-notary"), keys: g("s-keys") === "1", risk: g("s-risk"), lost_reason: g("s-lost") }, U.commSave(ctx, n("s-amount")));
        return D.put("deals", d).then(function (s) {
          if (isNew) list.push(s); editing = null;
          if (c) D.put("activities", { client_id: c.id, client: c.name, icon: "handshake", text: (isNew ? "Нова сделка: " : "Сделка – ") + s.title + " (" + s.stage + ")", at: new Date().toISOString() }).catch(function () {});
          say(isNew ? "Сделката е записана" : "Сделката е обновена"); ctx.rerender(form()); return false;
        });
      }
    });
  }

  /* ---------- Файлове (all files) ---------- */
  function documents() {
    var docs = [], props = [], originals = [], ctx;
    function form() {
      var all = docs.map(function (d) { return { name: d.name, sub: (d.folder || "Документ") + (d.client ? " · " + d.client : ""), at: d.at, path: d.path, mime:d.mime, clientId:d.client_id, id: d.id, kind: "doc" }; })
        .concat([].concat.apply([], props.map(function (p) { return (p.docs || []).map(function (d) { return { name: d.name, sub: "Имот " + (p.code || "") + " · " + (p.title || ""), at: d.at, path: d.path, mime:d.mime, propId:p.id }; }); })))
        .sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
      originals=all;
      function source(id,title,hint,checked){
        return '<label class="nd-source-row"><input type="radio" name="nd-source" value="'+id+'" '+(checked?'checked':'')+'><span><b>'+title+'</b><small>'+hint+'</small></span></label>';
      }
      return '<div class="wide" id="g-docs">' +
        '<div class="doc-query"><label>'+ic("search")+'<input type="search" id="d-query" aria-label="Търсене във файловете" placeholder="Файл, клиент или имот"></label><button type="button" class="doc-add">+ Добави</button></div><div class="doc-miss" role="status" hidden>Няма съвпадения.</div>'+
        section("Оригинални файлове (" + all.length + ")", "file-text", all.map(function (d, i) {
          var href=d.propId?'crm-imoti.html#'+encodeURIComponent(d.propId):d.clientId?'crm-klienti.html#'+encodeURIComponent(d.clientId):'';
          var link=href?'<a class="doc-link" href="'+esc(href)+'">'+(d.propId?'Имот':'Досие')+'</a>':'';
          return row("file-text", d.name, d.sub, U.bgDate(d.at), link+'<button type="button" data-open="'+i+'" aria-label="Отвори оригинала">'+ic("eye")+'</button>' +
            (d.kind === "doc" ? '<button type="button" class="rm" data-rm="' + esc(d.id) + '" aria-label="Изтрий">' + ic("trash-2") + "</button>" : ""));
        }), "Още няма качени документи.")+
        '<div class="doc-guide"><b>Списъци с изисквания</b><span>Отворете „Документи“ в <a href="crm-klienti.html">досие на клиент</a> или <a href="crm-imoti.html">карта на имот</a>, за да видите кои документи липсват.</span></div></div>' +
        U.group("Общ документ", "upload", "nd/ph20.jpg",
        fld({ id: "d-type", label: "Вид", icon: "tag", type: "select", value: "Друго", options: ["Договор", "Нотариален акт", "Скица", "Удостоверение", "Фактура", "Банкови документи", "Друго"], wide: true }) +
        '<fieldset class="wide doc-sources"><legend>Източник на документа</legend>'+
        source("gallery","От галерията","Снимки от устройството")+
        source("camera","Снимай сега","Използвайте камерата")+
        source("files","От файлове","PDF, документ или снимка",true)+'</fieldset>'+
        U.filebox("d-file", "Продължи", "Изберете файл. „Качи“ го записва без връзка с досие.", { nameId: "d-fname" }), { lw: 110, one: true });
    }
    function bind() {
      var f = ctx.q("d-file"), query=ctx.q("d-query");
      if(f){
        var group=f.closest(".ndg");
        function update(){ctx.q("d-fname").textContent=f.files.length?Array.from(f.files,function(x){return x.name}).join(", "):"Продължи";}
        f.onchange=update;
        group.querySelectorAll('input[name=nd-source]').forEach(function(radio){
          radio.onchange=function(){
            if(!radio.checked)return;
            f.value=""; f.removeAttribute("capture"); f.removeAttribute("accept");
            f.multiple=radio.value!=="camera";
            if(radio.value!=="files")f.accept="image/*";
            if(radio.value==="camera")f.setAttribute("capture","environment");
            update();
          };
        });
      }
      if(query)query.oninput=function(){
        var v=query.value.trim().toLocaleLowerCase("bg");
        box.querySelectorAll(".ndrow").forEach(function(el){el.hidden=!el.textContent.toLocaleLowerCase("bg").includes(v)});
        box.querySelector(".doc-miss").hidden=!v||!!box.querySelector(".ndrow:not([hidden])");
      };
      var box = ctx.q("g-docs"); if (!box) return;
      box.querySelector(".doc-add").onclick=function(){
        var choice=ctx.body.querySelector(".doc-sources input:checked");
        choice.closest("fieldset").scrollIntoView({block:"center"});choice.focus({preventScroll:true});
      };
      box.onclick = function (e) {
        var link = e.target.closest("a[href]");
        if (link) {
          // A hash-only navigation opens the record on this same page, underneath this window.
          e.stopPropagation();
          if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          if (!ctx.isCurrent()) return;
          if (ctx.q("nd-f-save").disabled) { say("Изчакайте качването да приключи."); return; }
          if (f && f.files.length && !confirm("Има избрани файлове, които още не са качени. Да продължа ли без тях?")) return;
          var href = link.getAttribute("href");
          U.close();
          go(href);
          return;
        }
        var op = e.target.closest("[data-open]"), rm = e.target.closest("[data-rm]");
        if (op) {
          var index=Number(op.dataset.open),item=originals[index];
          if (!item || !item.path) { say("Липсва файл към записа.");return; }
          if (window.NDDocs && window.NDDocs.view) {
            window.NDDocs.view(box.closest("#nd-fwin") || box.closest(".mwin") || box,originals.slice(),index);return;
          }
          var w=window.open("", "_blank");
          D.fileUrl(item.path).then(function(u){if(w){w.opener=null;w.location=u}}).catch(function(){if(w)w.close();say("Файлът не се отвори.")});
          return;
        }
        if (rm) confirmBtn(rm, function () {
          var d = docs.filter(function (x) { return x.id === rm.getAttribute("data-rm"); })[0];
          D.removeFile(d.path).then(function () { return D.del("documents", d.id); }).then(function () { docs = docs.filter(function (x) { return x.id !== d.id; }); say("Документът е изтрит"); ctx.rerender(form()); });
        });
      };
    }
    U.open({
      title: "Файлове", icon: "file-text", photo: "nd/ph06.jpg", focus: false, html: '<div class="wide ndempty">Зареждане…</div>', saveText: "Качи", keepOpen: true,
      ready: function (x) { ctx = x; D.ready().then(function () { return Promise.all([D.load("documents"), D.load("properties", { cols: ["code", "title", "docs", "city"] })]); }).then(function (r) { docs = r[0]; props = r[1]; x.rerender(form()); }); },
      ready2: bind,
      validate: function () { var f = ctx.q("d-file"); if (!f || !f.files.length) return "Изберете файл за качване."; },
      onSave: function (g) {
        var files = [].slice.call(ctx.q("d-file").files), type = g("d-type");
        return files.reduce(function (p, file) {
          return p.then(function () {
            var path = "general/" + Date.now() + "-" + file.name.replace(/[^\w.\-]+/g, "_").slice(-80);
            return D.upload(path, file).then(function () { return D.put("documents", { client_id: null, name: file.name, folder: type, path: path, mime: file.type, size: file.size, at: new Date().toISOString() }); }).then(function (s) { docs.unshift(s); });
          });
        }, Promise.resolve()).then(function () { say("Документът е качен"); ctx.rerender(form()); return false; });
      }
    });
  }

  /* ---------- Отчети ---------- */
  function reportSection(title, icon, entries, emptyLabel) {
    var content = entries.length ? '<table aria-label="' + esc(title) + '"><tbody>' + entries.map(function (entry) {
      return '<tr' + (entry[2] ? ' class="nd-report-total"' : '') + '><th scope="row">' + esc(entry[0]) +
        '</th><td>' + esc(entry[1]) + '</td></tr>';
    }).join("") + '</tbody></table>' : '<p class="nd-report-empty">' + esc(emptyLabel) + '</p>';
    return '<section class="nd-report-section"><h3>' + ic(icon) + esc(title) + '</h3>' + content + '</section>';
  }
  function reports() {
    var period=iso().slice(0,7);
    U.open({
      title: "Отчети", icon: "chart", photo: "nd/ph18.jpg", html: '<div class="wide ndempty" role="status">Изчисляване…</div>', noSave: true,
      ready: function (x) {
        function load() {
          D.ready().then(function () { return Promise.all([D.load("clients", { cols: ["cat"] }), D.load("properties", { cols: ["status"] }), D.load("deals"), D.load("events", { cols: ["date"] }), D.load("activities", { cols: ["at"] })]); }).then(function (r) {
            if (!x.isCurrent()) return;
            var cl = r[0], pr = r[1], dl = r[2], ev = r[3], ac = r[4];
            var now = new Date(), m0 = period+"-01", today = iso(now);
            var nextMonth = iso(new Date(+period.slice(0,4), +period.slice(5), 1));
            var thisMonth = function (value) { var d = String(value || "").slice(0, 10); return d >= m0 && d < nextMonth; };
            var active = pr.filter(function (p) { return ["Архивиран", "Продаден"].indexOf(p.status) < 0; });
            var won = dl.filter(function (d) { return d.stage === "Приключена"; }), lost = dl.filter(function (d) { return d.stage === "Отказана"; });
            var open = dl.filter(function (d) { return ["Приключена", "Отказана"].indexOf(d.stage) < 0; });
            var sum = function (a, f) { return a.reduce(function (total, d) { return total + (Number(f(d)) || 0); }, 0); };
            var expected = function (d) { return U.commTotal(d); };
            var summary = [
              ["Клиенти – покупка", cl.filter(function (c) { return c.cat !== "rent"; }).length],
              ["Клиенти – наем", cl.filter(function (c) { return c.cat === "rent"; }).length],
              ["Активни имоти", active.length],
              ["Публикувани имоти", pr.filter(function (p) { return p.status === "Публикуван"; }).length],
              ["Отворени сделки", open.length], ["Приключени сделки", won.length],
              ["Очаквана комисионна (отворени)", money(sum(open, expected)) + " €", true],
              ["Реализирана комисионна", money(sum(won, expected)) + " €"],
              ["Платено по сделки", money(sum(dl, function (d) { return d.paid; })) + " €"],
              ["Успеваемост", won.length + lost.length ? Math.round(won.length * 100 / (won.length + lost.length)) + "%" : "—"],
              ["Събития за периода", ev.filter(function (e) { return thisMonth(e.date); }).length],
              ["Предстоящи събития", ev.filter(function (e) { return e.date >= today; }).length],
              ["Активности за периода", ac.filter(function (a) { return thisMonth(a.at); }).length]
            ];
            var stages = STAGES.map(function (stage) {
              var records = dl.filter(function (d) { return d.stage === stage; });
              return records.length ? [stage, records.length + " бр. · " + money(sum(records, function (d) { return d.amount; })) + " €"] : null;
            }).filter(Boolean);
            var stat = {};
            pr.forEach(function (p) { var status = p.status || "Чернова"; stat[status] = (stat[status] || 0) + 1; });
            x.rerender('<article class="nd-report-card wide">' +
              '<label class="nd-period">Месец за събития и активности <input id="report-month" type="month" value="'+period+'"></label><p class="ndhint">Останалите показатели обхващат всички записи.</p>'+
              reportSection("Обобщение", "chart", summary, "") +
              reportSection("Сделки по етапи", "handshake", stages, "Още няма сделки.") +
              reportSection("Имоти по статус", "house", Object.keys(stat).map(function (k) { return [k, stat[k] + " бр."]; }), "Още няма имоти.") +
              '</article>');
            x.q("report-month").onchange=function(){if(/^\d{4}-(0[1-9]|1[0-2])$/.test(this.value)){period=this.value;load()}else this.value=period};
          }).catch(function () {
            if (!x.isCurrent()) return;
            x.rerender('<div class="wide ndempty" role="alert">Отчетите не се заредиха. <button type="button" class="nd-report-retry">Опитай отново</button></div>');
            x.body.querySelector(".nd-report-retry").onclick = function () {
              x.rerender('<div class="wide ndempty" role="status">Изчисляване…</div>');
              load();
            };
          });
        }
        load();
      }
    });
  }

  /* ---------- Известия ---------- */
  function notifications() {
    U.open({
      title: "Известия", icon: "bell", inline: false, photo: "nd/ph01.jpg", html: '<div class="wide ndempty" role="status">Зареждане…</div>', noSave: true,
      ready: function (x) {
        D.ready().then(function () { return Promise.all([D.load("events"), D.load("deals")]); }).then(function (r) {
          if (!x.isCurrent()) return;
          var today = iso(), wk = iso(new Date(Date.now() + 7 * 864e5));
          var ev = r[0].filter(function (e) { return e.date >= today && e.date <= wk; }).sort(function (a, b) { return (a.date + a.from).localeCompare(b.date + b.from); });
          var dl = r[1].filter(function (d) { return d.deadline && ["Приключена", "Отказана"].indexOf(d.stage) < 0 && d.deadline <= wk; }).sort(function (a, b) { return a.deadline.localeCompare(b.deadline); });
          x.rerender(
            '<div class="wide" id="g-ntf">' +
            section("Събития – следващите 7 дни", "calendar-check", ev.map(function (e) { return row("calendar-check", e.title, (e.client || "") + (e.prop ? " · " + e.prop : ""), (e.date === today ? "днес" : U.bgDate(e.date + "T00:00")) + " " + (e.from || ""), '<button type="button" data-go="crm-kalendar.html' + (e.id ? '#id=' + encodeURIComponent(e.id) : '') + '" aria-label="Към календара">' + ic("chev-r") + "</button>"); }), "Няма предстоящи събития.") +
            section("Срокове по сделки", "handshake", dl.map(function (d) { return row(d.deadline < today ? "circle-x" : "handshake", d.title, (d.client || "") + " · " + d.stage, (d.deadline < today ? "просрочен " : "до ") + U.bgDate(d.deadline + "T00:00")); }), "Няма наближаващи срокове.") +
            "</div>");
          var b = x.q("g-ntf");
          if(!b)return;
          var records=ev.concat(dl), unread=0;
          function count(){document.querySelectorAll(".bell b").forEach(function(el){el.textContent=unread||"";el.hidden=!unread})}
          b.querySelectorAll(".ndrow").forEach(function(row,index){
            var record=records[index], key=seenKey(record,index<ev.length);
            var toggle=document.createElement("button"),seen=false;
            try{seen=localStorage.getItem(key)==="1"}catch(ignore){}
            if(!seen)unread++;
            function paint(){row.classList.toggle("nd-unread",!seen);toggle.textContent=seen?"Прочетено":"Ново";toggle.setAttribute("aria-label",seen?"Отбележи като ново":"Отбележи като прочетено")}
            toggle.type="button";toggle.className="nd-seen";paint();
            toggle.onclick=function(){seen=!seen;unread+=seen?-1:1;try{localStorage.setItem(key,seen?"1":"0")}catch(ignore){}paint();count()};
            row.querySelector(".tx").appendChild(toggle);
            if(index>=ev.length&&record.id){
              var link=document.createElement("button");link.type="button";link.dataset.go="crm-sdelki.html#id="+encodeURIComponent(record.id);link.setAttribute("aria-label","Отвори сделката");link.innerHTML=ic("chev-r");row.appendChild(link);
            }
          });count();
          if (b) b.onclick = function (e) { var g = e.target.closest("[data-go]"); if (g) { var url = g.getAttribute("data-go"); U.close(); go(url); } };

        }).catch(function () { x.rerender('<div class="wide ndempty" role="alert">Известията не се заредиха. Затворете прозореца и опитайте отново.</div>'); });
      }
    });
  }

  /* ---------- Търсене ---------- */
  function search() {
    var data = null, ctx;
    function results(q) {
      q = q.toLocaleLowerCase("bg").trim();
      if (!data) return '<div class="ndempty">Зареждане…</div>';
      if (q.length < 2) return '<div class="ndempty">Въведете поне 2 символа.</div>';
      var has = function (o, ks) { return ks.some(function (k) { return String(o[k] || "").toLocaleLowerCase("bg").indexOf(q) >= 0; }); };
      var hits = [], groups=[]; function flush(title,icon){if(hits.length)groups.push(section(title+" ("+hits.length+")",icon,hits));hits=[]}
      data[0].filter(function (c) { return has(c, ["name", "phone", "email", "city", "hood"]); }).forEach(function (c) { hits.push(row("user", c.name, "Клиент · " + (c.phone || "") + (c.city ? " · " + c.city : ""), "", '<button type="button" data-go="crm-klienti.html#' + esc(c.id) + '">' + ic("chev-r") + "</button>")); });
      flush("Клиенти","user");data[1].filter(function (p) { return has(p, ["code", "title", "city", "hood", "client"]); }).forEach(function (p) { hits.push(row("house", p.title, "Имот " + (p.code || "") + " · " + (p.city || "") + (p.price ? " · " + money(p.price) + " €" : ""), "", '<button type="button" data-go="crm-imoti.html#' + esc(p.id) + '">' + ic("chev-r") + "</button>")); });
      flush("Имоти","house");data[2].filter(function (c) { return has(c, ["name", "phone", "email"]) || (c.emps || []).some(function (e) { return has(e, ["name"]); }); }).forEach(function (c) { hits.push(row("building-2", c.name, "Компания" + (c.phone ? " · " + c.phone : ""), "", '<button type="button" data-go="crm-kompanii.html#' + esc(c.id) + '">' + ic("chev-r") + "</button>")); });
      flush("Компании","building-2");data[3].filter(function (b) { return has(b, ["name", "phone", "email"]); }).forEach(function (b) { hits.push(row("user-round", b.name, "Брокер · " + (b.phone || ""), "", '<button type="button" data-go="crm-brokeri.html#' + esc(b.id) + '">' + ic("chev-r") + "</button>")); });
      flush("Брокери","user-round");return groups.join("")||section("Резултати","search",[],"Няма намерени записи.");
    }
    U.open({
      title: "Търсене", icon: "search", inline: false, photo: "nd/ph10.jpg", html: U.group("Търсене в CRM", "search", null, fld({ id: "g-q", label: "Търси", icon: "search", type: "search", wide: true, ph: "клиент, имот, компания, брокер, телефон…" }), { lw: 90, one: true }) + '<div class="wide" id="g-res"></div>', noSave: true,
      ready: function (x) {
        ctx = x;
        var inp = x.q("g-q"), out = x.q("g-res");
        inp.oninput = function () { out.innerHTML = results(inp.value); };
        out.onclick = function (e) { var g = e.target.closest("[data-go]"); if (g) { U.close(); go(g.getAttribute("data-go")); } };
        setTimeout(function () { if (x.isCurrent() && !matchMedia('(pointer:coarse)').matches) inp.focus(); }, 120);
        D.ready().then(function () { return Promise.all([D.load("clients", { cols: ["name", "phone", "email", "city", "hood"] }), D.load("properties", { cols: ["code", "title", "city", "hood", "client", "price"] }), D.load("companies"), D.load("brokers")]); }).then(function (r) { if (!x.isCurrent()) return; data = r; out.innerHTML = results(inp.value); }).catch(function () { if (x.isCurrent()) out.textContent = "Търсенето не се зареди. Опитайте отново."; });
      }
    });
  }

  /* ---------- Настройки (account) ---------- */
  /* „Моята поща за изпращане“ – паролата отива само към /api/email (сървър → nd_secrets); никога не се връща обратно в браузъра. */
  var MAILP = [["domain", "Поща на домейна (@imotinadezhda.bg)"], ["abv", "ABV.bg"], ["gmail", "Gmail"], ["mailbg", "Mail.bg"], ["outlook", "Outlook / Hotmail"], ["yahoo", "Yahoo"], ["icloud", "iCloud"], ["custom", "Друг (ръчно)"]];
  var MAILHINT = { domain: "Препоръчано – стига до всички пощи (ABV, Gmail, Outlook, Yahoo…). Еднократно и безплатно: resend.com → регистрация → Domains → Add domain „imotinadezhda.bg“ (регион Ireland) → добавете показаните DNS записи в SuperHosting → Verify → API Keys → Create API key → поставете ключа (re_…) тук.", abv: "Паролата на пощата (при двустепенна защита – парола за приложения от настройките на ABV).", gmail: "Нужна е „Парола за приложение“: Google акаунт → Сигурност → Потвърждаване в 2 стъпки → Пароли за приложения. Обикновената парола не работи.", mailbg: "Паролата на пощата в Mail.bg.", outlook: "Парола за приложение от Microsoft акаунта (Сигурност → Разширени опции).", yahoo: "Парола за приложение (Account Security → App passwords).", icloud: "App-specific password от appleid.apple.com.", custom: "SMTP сървър, порт и парола от вашия доставчик." };
  function guessProvider(email) { var d = String(email || "").split("@")[1] || ""; if (/imotinadezhda\.bg$/i.test(d)) return "domain"; if (/abv\.bg$/i.test(d)) return "abv"; if (/gmail|googlemail/i.test(d)) return "gmail"; if (/mail\.bg$/i.test(d)) return "mailbg"; if (/outlook|hotmail|live\.|msn\./i.test(d)) return "outlook"; if (/yahoo/i.test(d)) return "yahoo"; if (/icloud|me\.com|mac\.com/i.test(d)) return "icloud"; return ""; }
  function mailApi(body) { return D.token().then(function (t) { return fetch("/api/email", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + t }, body: JSON.stringify(body) }); }).then(function (r) { return r.json().catch(function () { return { ok: false, error: "HTTP " + r.status }; }); }); }
  function mailHtml(u) {
    return U.group("Моята поща за изпращане", "mail", null,
      '<div class="wide ndhint" id="m-state">Проверка…</div>' +
      fld({ id: "m-email", label: "Имейл адрес", icon: "mail", type: "email", value: u.email || "", ph: "ime@abv.bg", wide: true }) +
      fld({ id: "m-prov", label: "Доставчик", icon: "globe", type: "select", options: MAILP, value: guessProvider(u.email) || "custom", wide: true }) +
      fld({ id: "m-name", label: "Име на подателя", icon: "user-round", value: (D.broker && D.broker.name) || "", ph: "Мирослав Кънев", wide: true }) +
      fld({ id: "m-pass", label: "Парола за приложения", icon: "lock", type: "password", ph: "••••••••", wide: true }) +
      '<div class="wide" id="m-custom" hidden>' + fld({ id: "m-host", label: "SMTP сървър", icon: "globe", ph: "smtp.example.com" }) + fld({ id: "m-port", label: "Порт", icon: "settings", type: "number", value: 465 }) + "</div>" +
      '<div class="wide ndhint" id="m-hint"></div>' +
      '<div class="wide ndbtns"><button type="button" class="ndb" data-m="test">' + ic("check") + " Тест</button>" + '<button type="button" class="ndb pri" data-m="save">' + ic("save") + " Запази</button>" + '<button type="button" class="ndb rm" data-m="del" hidden>' + ic("trash") + " Премахни</button></div>", { lw: 150 });
  }
  function mailBind(x) {
    var q = function (id) { return x.q(id); }, st = q("m-state"), hint = q("m-hint"), del = x.body.querySelector('[data-m="del"]');
    function prov() { return q("m-prov").value; }
    function refresh() { var dm = prov() === "domain", lb = x.body.querySelector('label[for="m-pass"]'); q("m-custom").hidden = prov() !== "custom"; hint.textContent = MAILHINT[prov()] || ""; if (lb && lb.lastChild) lb.lastChild.nodeValue = dm ? "API ключ от Resend" : "Парола за приложения"; q("m-pass").placeholder = dm ? "re_…" : "••••••••"; }
    q("m-prov").onchange = refresh; q("m-email").oninput = function () { var g = guessProvider(q("m-email").value); if (g) { q("m-prov").value = g; refresh(); } }; refresh();
    mailApi({ action: "get" }).then(function (r) {
      if (!r.ok) { st.innerHTML = '<b style="color:#c0392b">' + esc(r.error || "Грешка") + "</b>"; return; }
      if (r.settings) { st.innerHTML = "✅ Изпращате от <b>" + esc(r.settings.email) + "</b> (" + esc(r.settings.provider === "domain" ? "поща на домейна – до всички пощи" : r.settings.host) + "). Тед и CRM ползват тази поща." ; q("m-email").value = r.settings.email; q("m-prov").value = r.settings.provider || "custom"; q("m-name").value = r.settings.name || ""; if (r.settings.provider === "custom") { q("m-host").value = r.settings.host || ""; q("m-port").value = r.settings.port || 465; } del.hidden = false; refresh(); }
      else st.innerHTML = "Няма настроена поща. Въведете адреса и паролата си – имейлите до клиенти ще тръгват <b>от вашата поща</b>.";
    });
    x.body.addEventListener("click", function (e) {
      var b = e.target.closest("[data-m]"); if (!b) return; var a = b.getAttribute("data-m");
      var body = { action: a === "save" ? "set" : a === "del" ? "delete" : "test", provider: prov(), email: q("m-email").value.trim(), password: q("m-pass").value, name: q("m-name").value.trim(), host: q("m-host").value.trim(), port: Number(q("m-port").value) || 465 };
      if (a === "del" && !confirm("Да премахна ли настроената поща?")) return;
      b.disabled = true; st.textContent = a === "del" ? "Премахване…" : "Свързване с пощата…";
      mailApi(body).then(function (r) {
        b.disabled = false;
        if (!r.ok) { st.innerHTML = '<b style="color:#c0392b">' + esc(r.error || "Неуспешно") + "</b>"; return; }
        if (a === "del") { st.textContent = "Пощата е премахната."; del.hidden = true; q("m-pass").value = ""; return; }
        q("m-pass").value = "";
        st.innerHTML = r.warning ? "⚠️ Ключът е приет" + (a === "save" ? " и запазен" : "") + ". " + esc(r.warning) : (a === "save" ? "✅ Запазено. Изпращате от <b>" : r.sent_to ? "✅ Работи! Изпратих тестов имейл до <b>" + esc(r.sent_to) + "</b> от <b>" : "✅ Връзката работи: <b>") + esc(r.settings.email) + "</b>" + (a === "save" ? ". Тед и CRM ползват тази поща." : ". Натиснете „Запази“.");
        if (a === "save") del.hidden = false;
      });
    });
  }
  /* „Известия на телефона“ – Web Push през crm-push.js: 2 ч и 1 ч преди задача, нова възложена задача, ескалация към екипа */
  function pushHtml() {
    return U.group("Известия на телефона", "bell", null,
      '<div class="wide ndhint" id="p-state">Проверка…</div>' +
      '<div class="wide ndhint">Когато CRM е на <b>началния екран</b>, новите писма излизат на <b>заключения екран</b>. Тед напомня и <b>2 часа</b> и <b>1 час</b> преди среща, оглед или задача. Ако не потвърдите до 10 минути, екипът получава известие.</div>' +
      '<div class="wide ndbtns"><button type="button" class="ndb pri" data-p="on">' + ic("bell") + " Включи известията</button>" + '<button type="button" class="ndb" data-p="test">' + ic("check") + " Тест</button>" + '<button type="button" class="ndb rm" data-p="off" hidden>' + ic("x") + " Изключи</button></div>", { lw: 150 });
  }
  function pushBind(x) {
    var st = x.q("p-state"), on = x.body.querySelector('[data-p="on"]'), off = x.body.querySelector('[data-p="off"]'), P = window.NDPush;
    function refresh() {
      if (!P) { st.textContent = "Модулът за известия не е зареден."; return; }
      P.status().then(function (r) {
        if (!r.supported) { st.innerHTML = r.reason === "ios-home" ? "На iPhone известията работят, когато CRM е добавен на началния екран: <b>Сподели → „Добави на началния екран“</b>, после отворете CRM оттам и натиснете „Включи известията“." : "Този браузър не поддържа известия на заключен екран."; on.disabled = r.reason !== "ios-home"; return; }
        if (r.subscribed) { st.innerHTML = "✅ Известията са <b>включени</b> на това устройство."; on.hidden = true; off.hidden = false; }
        else { st.innerHTML = r.permission === "denied" ? '<b style="color:#c0392b">Известията са забранени за сайта в настройките на браузъра.</b> Разрешете ги и опитайте пак.' : "Известията не са включени на това устройство."; on.hidden = false; off.hidden = true; }
      });
    }
    refresh();
    x.body.addEventListener("click", function (e) {
      var b = e.target.closest("[data-p]"); if (!b || !P) return; var a = b.getAttribute("data-p"); b.disabled = true;
      var pr = a === "on" ? P.enable().then(function (r) { st.innerHTML = "✅ Включено (" + (r.devices || 1) + " устройство). Изпращаме тестово известие…"; return P.test(); }) : a === "test" ? P.test() : P.disable();
      pr.then(function (r) { b.disabled = false; if (a === "off") { say("Известията са изключени"); refresh(); return; } if (r && r.ok === false) { st.innerHTML = '<b style="color:#c0392b">' + esc(r.error || "Неуспешно") + "</b>"; return; } say("Известието е изпратено"); refresh(); })
        .catch(function (err) { b.disabled = false; st.innerHTML = '<b style="color:#c0392b">' + esc(err && err.message || "Неуспешно") + "</b>"; });
    });
  }
  function settings(profile) {
    U.open({
      title: profile === true ? "Моят профил" : "Настройки", icon: profile === true ? "user-round" : "settings", inline: false,
      html: '<div class="wide ndempty" role="status">Зареждане на профила…</div>', noSave: true,
      ready: function (x) {
        D.ready().then(function () {
          if (!x.isCurrent()) return;
          var u = D.user || {}, meta = u.user_metadata || {};
          var details = profile === true ? section("Брокер", "user-round", [
            row("user-round", meta.full_name || meta.name || "Брокер", [u.phone || meta.phone, meta.office].filter(Boolean).join(" · "), "")
          ]) : "";
          x.rerender('<div class="wide nd-account">'+details +
          '<div class="ndres"><div class="big"><span>Влезли сте като</span><b>' + esc(u.email || "") + "</b></div></div>" +
          pushHtml() +
          mailHtml(u) +
          section("Акаунт", "user-round", [
            row("lock", "Смяна на парола", "Задайте нова парола за следващия вход", "", '<button type="button" data-a="pw" aria-label="Смени паролата">' + ic("lock") + "</button>"),
            row("x", "Изход от CRM", "Излизане от този акаунт на това устройство", "", '<button type="button" class="rm" data-a="out" aria-label="Изход">' + ic("x") + "</button>")
          ])+'</div>');
          pushBind(x); mailBind(x);
          x.body.onclick = function (e) {
            var a = e.target.closest("[data-a]"); if (!a) return;
            if (a.getAttribute("data-a") === "out") D.signOut();
            if (a.getAttribute("data-a") === "pw") U.brokerPassword({ name: meta.full_name || meta.name || u.email });
          };
        }).catch(function () { x.rerender('<div class="wide ndempty" role="alert">Профилът не се зареди. Затворете прозореца и опитайте отново.</div>'); });
      }
    });
  }

  /* ---------- Калкулатор (no client) ---------- */
  function calculator() {
    var ctx;
    var html = U.group("Параметри", "calculator", "nd/ph05.jpg", fld({ id: "c-price", label: "Цена на имота (€)", icon: "coins", value: 200000, type: "number" }) +
      fld({ id: "c-comm", label: "Комисионна (%)", icon: "handshake", value: 3, type: "number", step: "0.1" }) +
      fld({ id: "c-vat", label: "ДДС (%)", icon: "landmark", value: 20, type: "number" }) +
      fld({ id: "c-down", label: "Самоучастие (%)", icon: "coins", value: 20, type: "number" }) +
      fld({ id: "c-rate", label: "Годишна лихва (%)", icon: "landmark", value: 4.5, type: "number", step: "0.01" }) +
      fld({ id: "c-years", label: "Срок (години)", icon: "calendar", value: 30, type: "number" }), { lw: 170 }) + U.group("Резултат", "coins", null, '<div class="ndres" id="c-res"></div>', { one: true });
    function compute() {
      var n = function (id) { var v = ctx.num(id); return v == null || isNaN(v) ? 0 : v; }, r2 = function (v) { return Math.round(v * 100) / 100; };
      var price = n("c-price"), comm = price * n("c-comm") / 100, cv = comm * n("c-vat") / 100;
      var L = price * (1 - n("c-down") / 100), i = n("c-rate") / 100 / 12, m = Math.round(n("c-years") * 12), pay = m > 0 ? (i === 0 ? L / m : L * i / (1 - Math.pow(1 + i, -m))) : 0;
      var res = ctx.q("c-res"); if (!res) return;
      res.setAttribute("aria-live","polite");
      if(["c-price","c-comm","c-vat","c-down","c-rate","c-years"].some(function(id){return !ctx.get(id)||!isFinite(ctx.num(id))||ctx.num(id)<0})||n("c-down")>100||m<1||!isFinite(pay)){res.textContent="Попълнете всички полета с неотрицателни числа. Самоучастието е до 100%, а срокът е поне един месец.";return}
      res.innerHTML = '<div><span>Комисионна без ДДС</span><b>' + money(r2(comm)) + ' €</b></div><div><span>ДДС</span><b>' + money(r2(cv)) + ' €</b></div><div class="big"><span>Комисионна с ДДС</span><b>' + money(r2(comm + cv)) + " €</b></div>" +
        '<div><span>Размер на кредита</span><b>' + money(r2(L)) + ' €</b></div><div><span>Самоучастие</span><b>' + money(r2(price - L)) + ' €</b></div><div class="big"><span>Месечна вноска</span><b>' + money(r2(pay)) + " €</b></div>" +
        '<div><span>Обща сума за връщане</span><b>' + money(r2(pay * m)) + ' €</b></div><div><span>Обща лихва</span><b>' + money(r2(pay * m - L)) + " €</b></div>";
    }
    U.open({ title: "Калкулатор", icon: "calculator", photo: "nd/ph09.jpg", html: html, noSave: true, ready: function (x) { ctx = x; compute(); x.body.oninput = compute; } });
  }

  /* ---------- Всички дейности ---------- */
  function activities() {
    U.open({
      title: "Последни дейности", icon: "clock", photo: "nd/ph15.jpg", html: '<div class="wide ndempty">Зареждане…</div>', noSave: true,
      ready: function (x) {
        D.ready().then(function () { return D.load("activities"); }).then(function (l) {
          l.sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
          x.rerender('<div class="wide" id="g-acts">' + section("Всички дейности (" + l.length + ")", "clock", l.map(function (a) {
            return row(a.icon || "clock", a.text, a.client || "", U.bgDateTime(a.at), a.client_id ? '<button aria-label="Отвори клиента" type="button" data-go="crm-klienti.html#' + esc(a.client_id) + '">' + ic("chev-r") + "</button>" : "");
          }), "Още няма записана активност.") + "</div>");
          x.q("g-acts").onclick = function (e) { var g = e.target.closest("[data-go]"); if (g) { U.close(); go(g.getAttribute("data-go")); } };
        });
      }
    });
  }

  function contracts() { go("crm-dogovori.html"); }
  var NAV = { "Сделки": deals, "Документи": contracts, "Файлове": documents, "Договори": contracts, "Отчети": reports };
  function profile() { settings(true); }
  var MSG = { "Моят профил": profile, "Известия": notifications, "Търсене": search, "Настройки": settings, "Сделки": deals, "Нова сделка": function () { deals({ focusNew: true }); }, "Калкулатор": calculator, "Документи": contracts, "Файлове": documents, "Всички дейности": activities, "Банка": function () { U.bank({}); } };
  document.addEventListener("click", function (e) {
    if (!e.target.closest) return;
    var n = e.target.closest("[data-nav]");
    if (n && !n.getAttribute("data-href") && NAV[n.getAttribute("data-nav")]) { e.preventDefault(); e.stopImmediatePropagation(); NAV[n.getAttribute("data-nav")](); return; }
    var m = e.target.closest("[data-msg]");
    if (m && MSG[m.getAttribute("data-msg")]) { e.preventDefault(); e.stopImmediatePropagation(); MSG[m.getAttribute("data-msg")](); }
  }, true);

  window.NDGlobal = { deals: deals, documents: documents, reports: reports, notifications: notifications, search: search, settings: settings, profile: profile, calculator: calculator, activities: activities };

  function seenKey(record,event){
    return "nd-seen:"+((D.user||{}).id||"")+":"+(event?"event":"deal")+":"+record.id+":"+(record.deadline||record.date)+":"+(record.from||record.stage||"");
  }
  // Начало вече чете същите записи за обзора. Използваме ги само за първия брояч.
  var overviewPage=location.pathname.endsWith("/crm-nachalo.html");
  var initialCounts=overviewPage ? D.ready().then(function(){
    return Promise.all(["events","deals"].map(function(k){return D.load(k).catch(function(){return null;});}));
  }) : new Promise(function(resolve){setTimeout(resolve,450);}).then(function(){
    /* броячът гледа само следващите 7 дни – не целия календар */
    var from=iso(),to=iso(new Date(Date.now()+7*864e5));
    return D.ready().then(function(){return Promise.all([
      D.load("events",{cols:["date","from"],where:function(q){return q.gte("data->>date",from).lte("data->>date",to);}}),
      D.load("deals",{cols:["deadline","stage"],where:function(q){return q.lte("data->>deadline",to);}})
    ]);});
  });
  if(overviewPage) window.NDGlobal.firstCounts=initialCounts;
  initialCounts.then(function(r){
    if (!r[0] || !r[1]) return;
    var t=iso(),end=iso(new Date(Date.now()+7*864e5));
    function fresh(record,event){try{return localStorage.getItem(seenKey(record,event))!=="1"}catch(ignore){return true}}
    var n=r[0].filter(function(e){return e.date>=t&&e.date<=end&&fresh(e,true)}).length+r[1].filter(function(d){return d.deadline&&d.deadline<=end&&["Приключена","Отказана"].indexOf(d.stage)<0&&fresh(d,false)}).length;
    [].forEach.call(document.querySelectorAll(".bell b"), function (el) { el.textContent = n || ""; el.hidden = !n; });
  }).catch(function () {});
})();

/* every header logo opens the public start page – phones: the mobile home, computers: the desktop site */
(function () {
  function home() { return "/"; }
  function wire() {
    [].forEach.call(document.querySelectorAll('a.logo-link, img.logo, img[src$="assets/logo-v2.png"]:not(.nb-logo):not(.kc-logo):not([data-deco])'), function (el) {
      var a = el.closest("a") || el;
      if (a.tagName === "A") { a.href = home(); a.setAttribute("aria-label", "Начална страница на сайта"); }
      else { a.style.cursor = "pointer"; a.setAttribute("role", "link"); a.setAttribute("tabindex", "0"); a.setAttribute("aria-label", "Начална страница на сайта"); }
    });
  }
  document.addEventListener("click", function (e) {
    var el = e.target.closest && e.target.closest('a.logo-link, img.logo, img[src$="assets/logo-v2.png"]:not(.nb-logo):not(.kc-logo):not([data-deco])'); if (!el) return;
    e.preventDefault(); e.stopPropagation(); location.href = home();
  }, true);
  document.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.matches && e.target.matches('img.logo, img[src$="assets/logo-v2.png"]:not(.nb-logo):not(.kc-logo):not([data-deco])')) location.href = home(); });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire); else wire();
  setTimeout(wire, 1500);
})();
