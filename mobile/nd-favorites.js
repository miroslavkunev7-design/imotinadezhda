(function () {
  "use strict";

  var LISTINGS_KEY = "ildjia-favorites";
  var UNITS_KEY = "nc-fav";
  var citySlugs = { "Шумен": "shumen", "Бургас": "burgas", "Варна": "varna", "Нови пазар": "novi-pazar" };
  var money = new Intl.NumberFormat("bg-BG", { style: "currency", currency: "EUR", minimumFractionDigits: 0, maximumFractionDigits: 2 });
  var area = new Intl.NumberFormat("bg-BG", { maximumFractionDigits: 2 });
  var status = document.getElementById("fav-status");
  var title = document.getElementById("fav-title");
  var retry = document.getElementById("fav-retry");
  var loading = true;

  function read(key) {
    var value = localStorage.getItem(key);
    try { return value ? JSON.parse(value) : null; } catch (e) { return null; }
  }

  function listingIds() {
    var value = read(LISTINGS_KEY);
    return Array.isArray(value) ? Array.from(new Set(value.filter(function (id) {
      return (typeof id === "string" && id.length > 0) || (typeof id === "number" && Number.isFinite(id));
    }).map(String))) : [];
  }

  function unitMarks() {
    var value = read(UNITS_KEY);
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  }

  function remove(key, id, label) {
    try {
      if (key === LISTINGS_KEY) {
        localStorage.setItem(key, JSON.stringify(listingIds().filter(function (value) { return value !== id; })));
      } else {
        var units = unitMarks();
        delete units[id];
        localStorage.setItem(key, JSON.stringify(units));
      }
    } catch (e) {
      status.textContent = "Промяната не може да се запази. Проверете настройките на браузъра.";
      return;
    }
    render();
    status.textContent = label + " — премахнато от любими. " + status.textContent;
    (document.querySelector(".fav-row button") || title).focus();
  }

  function item(key, id, label, href, note, image, price) {
    var row = document.createElement("li");
    row.className = "fav-row";
    if (image) {
      var photo = document.createElement("img");
      photo.src = image;
      photo.alt = "";
      photo.loading = "lazy";
      photo.addEventListener("error", function () { photo.remove(); });
      row.append(photo);
    }
    var copy = document.createElement("div");
    copy.className = "fav-copy";
    var name = document.createElement(href ? "a" : "strong");
    name.textContent = label;
    if (href) name.href = href;
    var meta = document.createElement("div");
    meta.className = "fav-meta";
    meta.textContent = note;
    copy.append(name, meta);
    if (price) {
      var value = document.createElement("strong");
      value.className = "fav-price";
      value.textContent = price;
      copy.append(value);
    }
    var button = document.createElement("button");
    button.type = "button";
    button.textContent = "Премахни";
    button.setAttribute("aria-label", "Премахни от любими: " + label);
    button.addEventListener("click", function () { remove(key, id, label); });
    row.append(copy, button);
    return row;
  }

  function updateSection(kind, rows) {
    document.getElementById("fav-" + kind + "-section").hidden = !rows.length;
    document.getElementById("fav-" + kind + "-list").replaceChildren(...rows);
  }

  function render() {
    var ids, marks;
    try { ids = listingIds(); marks = unitMarks(); } catch (e) {
      status.textContent = "Браузърът не дава достъп до запазените имоти.";
      return;
    }
    var byId = new Map((window.__ND_LISTINGS || []).map(function (p) { return [String(p.id), p]; }));
    var unavailable = window.__ND_LISTINGS_ERROR === true;
    var rows = loading ? [] : ids.map(function (id) {
      var p = byId.get(id);
      if (!p) return item(LISTINGS_KEY, id, "Запазена обява", null, unavailable ? "Данните за обявата временно не са достъпни." : "Обявата вече не е налична в каталога.");
      var city = citySlugs[p.city] || citySlugs[p.region];
      var href = "/mobile/ilj.html#/property/" + encodeURIComponent(id) + (city ? "/" + city : "");
      var price = p.price > 0 ? money.format(p.price) + (p.deal === "rent" ? " / месец" : "") : "";
      var note = [p.loc || [p.city, p.hood].filter(Boolean).join(", "), p.area > 0 ? area.format(p.area) + "\u00a0м²" : ""].filter(Boolean).join(" · ");
      return item(LISTINGS_KEY, id, p.title || p.name || "Имот", href, note, p.img, price);
    });
    var units = Object.keys(marks).filter(function (id) { return /^[1-6]$/.test(id) && marks[id] === true; }).map(function (id) {
      return item(UNITS_KEY, id, "Апартамент " + id, "/mobile/nc-shumen.html?u=" + id + "#plan", "Жилищна сграда — Шумен, кв. 366");
    });
    updateSection("listing", rows);
    updateSection("unit", units);
    document.getElementById("fav-panel").hidden = !rows.length && !units.length;
    var count = ids.length + units.length;
    status.textContent = ids.length && loading ? "Зареждаме запазените обяви…" : count ? "Запазени на този браузър: " + count + "." : "Все още няма запазени имоти.";
    retry.hidden = !(ids.length && unavailable);
  }

  retry.addEventListener("click", function () { window.location.reload(); });
  window.addEventListener("pageshow", render);
  window.addEventListener("storage", function (e) { if (!e.key || e.key === LISTINGS_KEY || e.key === UNITS_KEY) render(); });
  render();
  Promise.resolve(window.__ND_READY).finally(function () { loading = false; render(); });
})();
