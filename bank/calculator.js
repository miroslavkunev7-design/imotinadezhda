(function () {
  'use strict';
  const form = document.getElementById('mortgage-form');
  const error = document.getElementById('mortgage-error');
  const result = document.getElementById('result');
  const placeholder = document.getElementById('before-result');
  const resultTitle = document.getElementById('result-title');
  const fields = ['price', 'down', 'term', 'rate'].map(name => form.elements.namedItem(name));
  const euro = new Intl.NumberFormat('bg-BG', { style: 'currency', currency: 'EUR' });
  const decimal = new Intl.NumberFormat('bg-BG', { maximumFractionDigits: 6 });

  function number(input) {
    const value = input.value.trim().replace(/\s/g, '').replace(',', '.');
    return /^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value) ? Number(value) : NaN;
  }

  function showError(field, message) {
    error.textContent = message;
    error.hidden = false;
    field.setAttribute('aria-invalid', 'true');
    field.focus();
  }

  function setText(id, value) {
    document.getElementById(id).textContent = value;
  }

  form.addEventListener('input', () => {
    error.hidden = true;
    fields.forEach(field => field.removeAttribute('aria-invalid'));
    result.hidden = true;
    placeholder.hidden = false;
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    const [priceInput, downInput, termInput, rateInput] = fields;
    const [price, down, years, rate] = fields.map(number);
    if (!Number.isFinite(price) || price <= 0) return showError(priceInput, 'Въведете цена, по-голяма от 0 €.');
    if (!Number.isFinite(down) || down < 0 || down > 100) return showError(downInput, 'Самоучастието трябва да е между 0 и 100%.');
    const months = years * 12;
    if (!Number.isInteger(years) || years < 1 || !Number.isSafeInteger(months)) return showError(termInput, 'Въведете срока в цели години.');
    if (!Number.isFinite(rate) || rate < 0) return showError(rateInput, 'Въведете годишна лихва от 0% нагоре.');

    const principal = price * (1 - down / 100);
    const monthlyRate = rate / 1200;
    const payment = monthlyRate ? principal * (monthlyRate / -Math.expm1(-months * Math.log1p(monthlyRate))) : principal / months;
    const total = payment * months;
    if (!Number.isFinite(total)) return showError(rateInput, 'Въведените стойности не позволяват изчисление.');

    setText('monthly', euro.format(payment));
    setText('principal', euro.format(principal));
    setText('total', euro.format(total));
    setText('interest', euro.format(Math.max(0, total - principal)));
    setText('conditions', 'Цена ' + euro.format(price) + ' · Самоучастие ' + decimal.format(down) +
      '% · Срок ' + decimal.format(years) + ' г. · Годишна лихва ' + decimal.format(rate) + '%');
    error.hidden = true;
    placeholder.hidden = true;
    result.hidden = false;
    resultTitle.focus();
  });

  document.getElementById('print-result').addEventListener('click', () => window.print());
})();
