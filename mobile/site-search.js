(function () {
  "use strict";

  const cities = ["Шумен", "Бургас", "Варна", "Нови пазар"];
  const types = ["Апартамент", "Мезонет", "Ателие / Таван", "Къща", "Етаж от къща", "Вила", "Парцел", "Земеделска земя", "Офис", "Магазин", "Заведение", "Склад", "Гараж", "Паркомясто", "Хотел", "Промишлен имот"];
  const fields = ["deal", "city", "hood", "town", "type", "priceMin", "priceMax", "areaMin", "areaMax", "rooms"];
  const units = ["price", "area"];

  function normalize(value) {
    return String(value || "").trim().replace(/\s+/g, " ").toLocaleLowerCase("bg");
  }

  function cityName(value) {
    return window.NDPlaces ? window.NDPlaces.city(value) : value;
  }

  function districts(city) {
    return (window.NDPlaces && window.NDPlaces.PLACES[city]) || [];
  }

  function path(values) {
    const query = new URLSearchParams();
    fields.forEach(key => {
      const value = values[key];
      if (value !== undefined && value !== null && value !== "" && value !== "Всички") {
        query.set(key, value);
      }
    });
    const encoded = query.toString();
    return "/search" + (encoded ? "?" + encoded : "");
  }

  function parse(route) {
    const query = new URLSearchParams(route.split("?")[1]);
    return Object.fromEntries(fields.filter(key => query.has(key)).map(key => [key, query.get(key)]));
  }

  function fromForm(form) {
    const values = Object.fromEntries(new FormData(form));
    units.forEach(unit => ["Min", "Max"].forEach(end => {
      const name = unit + end;
      if (values[name]) values[name] = values[name].replace(/\s+/g, "").replace(",", ".");
    }));
    return values;
  }

  function validRange(values) {
    return units.every(unit => {
      const low = values[unit + "Min"];
      const high = values[unit + "Max"];
      return !low || !high || Number(low) <= Number(high);
    });
  }

  function bindHome(form) {
    const {city, hood, type} = form.elements;
    const fill = (select, blank, values) => select.replaceChildren(new Option(blank, ""), ...values.map(value => new Option(value, value)));
    const show = select => document.getElementById("v-" + select.name).textContent = select.value || "Всички";
    const updateDistricts = () => {
      fill(hood, "Всички", districts(city.value));
      show(city);
      show(hood);
    };
    fill(city, "Всички градове", cities);
    fill(type, "Всички", types);
    updateDistricts();
    show(type);
    city.addEventListener("change", updateDistricts);
    [hood, type].forEach(select => select.addEventListener("change", () => show(select)));

    units.forEach(unit => {
      const { [unit + "Min"]: low, [unit + "Max"]: high } = form.elements;
      [low, high].forEach(input => input.addEventListener("input", () => {
        high.setCustomValidity("");
        if (unit === "price") {
          input.value = input.value.replace(/\D/g, "").slice(0, 9).replace(/\B(?=(\d{3})+(?!\d))/g, " ");
        } else {
          input.value = input.value.replace(/[^\d.,]/g, "").match(/^\d{0,5}(?:[.,]\d{0,2})?/)[0];
        }
      }));
    });

    const toggle = form.querySelector("[aria-controls='advp']");
    const advanced = document.getElementById("advp");
    function showAdvanced(show) {
      advanced.hidden = !show;
      toggle.setAttribute("aria-expanded", String(show));
    }
    toggle.addEventListener("click", () => showAdvanced(advanced.hidden));
    form.addEventListener("keydown", event => {
      if (event.key === "Escape" && !advanced.hidden) {
        showAdvanced(false);
        toggle.focus();
      }
    });
    form.addEventListener("submit", event => {
      event.preventDefault();
      const values = fromForm(form);
      if (!validRange(values)) {
        const unit = units.find(unit => !validRange({[unit + "Min"]: values[unit + "Min"], [unit + "Max"]: values[unit + "Max"]}));
        const high = form.elements[unit + "Max"];
        high.setCustomValidity("Максимумът трябва да е поне колкото минимума.");
        high.reportValidity();
        return;
      }
      location.href = "/mobile/ilj.html#" + path(values);
    });
  }

  function matches(property, values) {
    if (values.deal && property.deal !== values.deal) return false;
    if (values.city) {
      const city = cityName(values.city);
      const location = city === "Нови пазар" && property.town ? property.town : property.city;
      if (cityName(location) !== city) return false;
    }
    if (values.town && normalize(property.town) !== normalize(values.town)) return false;
    if (values.hood) {
      if (!values.town && values.city !== "Нови пазар" && property.town) return false;
      if (normalize(property.hood) !== normalize(values.hood)) return false;
    }
    if (values.type) {
      const selectedTypes = values.type.split("|").map(normalize);
      if (!selectedTypes.includes(normalize(property.type))) return false;
    }
    if (values.rooms && !(Number(property.rooms) >= Number(values.rooms))) return false;

    return units.every(unit => {
      const low = values[unit + "Min"];
      const high = values[unit + "Max"];
      const quantity = Number(property[unit]);
      return (!low && !high) || (quantity > 0 && (!low || quantity >= Number(low)) && (!high || quantity <= Number(high)));
    });
  }

  window.NDSearch = {cities, types, districts, path, parse, fromForm, validRange, matches, bindHome};
})();
