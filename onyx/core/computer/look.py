"""What can be pressed and filled in on a page, read by a script inside it.

Passwords, codes and card numbers are never read: such a field is only marked as secret.
"""

from __future__ import annotations

MAX_CONTROLS = 40
MAX_OPTIONS = 15
SCREEN_TEXT = 1800
PAGE_TEXT = 5000

_DESCRIBE = """
  const clean = (value, size) => (value || '').replace(/\\s+/g, ' ').trim().slice(0, size);
  const FIELDS = 'input:not([type=hidden]):not([type=file]), textarea, select, [contenteditable=""], [contenteditable=true]';
  const PRESSED = 'a[href], button, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [onclick]';
  const secret = (el) => el.type === 'password' || /cc-|one-time-code|password/.test(el.autocomplete || '');
  const labelled = (el) => {
    const label = el.labels && el.labels[0];
    if (label) {
      const bare = label.cloneNode(true);
      bare.querySelectorAll('input, select, textarea, button').forEach((inner) => inner.remove());
      if (clean(bare.textContent, 80)) return clean(bare.textContent, 80);
    }
    const ids = (el.getAttribute('aria-labelledby') || '').split(/\\s+/).filter(Boolean);
    return clean(el.getAttribute('aria-label') || ids.map((id) => (document.getElementById(id) || {}).textContent).join(' '), 80);
  };
  const value = (el) => el.tagName === 'SELECT'
    ? clean(((el.selectedOptions || [])[0] || {}).text, 60)
    : clean(el.isContentEditable ? el.innerText : el.value, 60);
  const fieldName = (el) => labelled(el) || clean(el.placeholder || el.title || el.name, 80);
  const PUSH = /^(submit|button|image|reset)$/, TICK = /^(checkbox|radio)$/;
  const formOf = (el) => {
    const form = el.form || el.closest('form');
    if (!form) return null;
    const fields = [...form.elements].filter((item) => item.matches && item.matches(FIELDS) && !PUSH.test(item.type));
    const filled = fields.filter((item) => TICK.test(item.type) ? item.checked : value(item))
      .map((item) => [fieldName(item), secret(item) ? '' : TICK.test(item.type) ? 'да' : value(item)]);
    const personal = fields.some((item) => secret(item) || item.tagName === 'TEXTAREA' || /^(email|tel)$/.test(item.type));
    return {filled: filled.slice(0, 12), search: form.method === 'get' && !personal, action: form.action || ''};
  };
  const describe = (start) => {
    const el = start.closest(FIELDS + ', ' + PRESSED) || start;
    const type = (el.type || '').toLowerCase(), role = el.getAttribute('role') || '';
    const row = {kind: 'button', name: '', form: formOf(el), sends: false};
    if (el.matches(FIELDS) && !PUSH.test(type)) {
      row.name = fieldName(el);
      if (TICK.test(type)) return {...row, kind: 'tick', value: el.checked ? 'да' : 'не'};
      if (el.tagName === 'SELECT')
        return {...row, kind: 'choice', value: value(el), options: [...el.options].slice(0, OPTIONS).map((item) => clean(item.text, 40))};
      const many = el.tagName === 'TEXTAREA' || el.isContentEditable;
      if (secret(el)) return {...row, kind: 'secret'};
      return {...row, kind: 'field', type: many ? 'text+' : type || 'text', value: value(el)};
    }
    row.name = labelled(el) || clean(el.innerText || el.value || el.title || ((el.querySelector('img[alt]') || {}).alt), 80);
    const href = el.tagName === 'A' ? el.getAttribute('href') || '' : '';
    const by = (el.dataset.method || '').toLowerCase();
    if (href && !/^(#|javascript:)/i.test(href)) return {...row, kind: 'link', href: el.href, sends: !!by && by !== 'get'};
    row.sends = !!row.form && (el.tagName === 'BUTTON' ? type === 'submit' : /^(submit|image)$/.test(type));
    return row;
  };
""".replace("OPTIONS)", f"{MAX_OPTIONS})")

# Един елемент, прочетен наново точно преди действието. null, когато вече го няма на страницата.
CONTROL_JS = f"(el) => {{ {_DESCRIBE} return el.isConnected ? describe(el) : null; }}"
# Името на това, върху което е натиснато. Празно място във форма няма име.
POINTED_JS = f"(el) => {{ {_DESCRIBE} return el.closest(FIELDS + ', ' + PRESSED) ? describe(el).name : ''; }}"
FOCUSED_JS = """() => {
  let el = document.activeElement;
  while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
  return el && el !== document.body && el !== document.documentElement ? el : null;
}"""

# Видимото на екрана (или с whole текстът на цялата страница): текстът му и нещата за натискане и попълване. Полетата и бутоните са преди връзките.
LOOK_JS = f"""([limit, size, whole]) => {{ {_DESCRIBE}
  const near = (box) => box.bottom > 0 && box.top < innerHeight * 1.5;
  const shown = (el) => {{
    const box = el.getBoundingClientRect(), style = getComputedStyle(el);
    return box.width > 1 && box.height > 1 && style.visibility !== 'hidden' && style.display !== 'none' && style.opacity !== '0';
  }};
  const roots = [document];
  for (let i = 0; i < roots.length && i < 20; i++)
    for (const el of roots[i].querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot);
  const found = roots.flatMap((root) => [...root.querySelectorAll(FIELDS + ', ' + PRESSED)])
    .filter((el) => !el.disabled && shown(el) && !(el.parentElement && el.parentElement.closest('a[href], button')))
    .slice(0, 600).map((el) => ({{el, row: describe(el), near: near(el.getBoundingClientRect())}}))
    .filter((item) => item.row.name || /field|secret|choice/.test(item.row.kind));
  const rank = (item) => (item.near ? 0 : 2) + (item.row.kind === 'link' ? 1 : 0);
  const order = new Map(found.map((item, place) => [item, place]));
  const chosen = [...found].sort((a, b) => rank(a) - rank(b) || order.get(a) - order.get(b)).slice(0, limit)
    .sort((a, b) => order.get(a) - order.get(b));
  let text = '';
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(), seen = 0; node && seen < 6000 && text.length < size; node = walker.nextNode(), seen++) {{
    const words = clean(node.nodeValue, 400), box = node.parentElement;
    if (!words || !box || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(box.tagName) || !shown(box) || !(whole || near(box.getBoundingClientRect()))) continue;
    text += (text ? '\\n' : '') + words;
  }}
  return {{
    els: chosen.map((item) => item.el),
    page: {{
      controls: chosen.map((item) => item.row), more: found.length - chosen.length, text: text.slice(0, size),
      at_end: scrollY + innerHeight >= document.documentElement.scrollHeight - 2,
    }},
  }};
}}"""
