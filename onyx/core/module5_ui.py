"""Module 5 — dynamic interface for the site chat (items 33, 34, 35).

Geographic maps, self-contained web mini-apps, and editable canvas blocks.
Detection is deliberately narrow so Module 1–4 turns, charts, tables,
calculators and checklist/plan cards keep their own routes.
"""

from __future__ import annotations

import html
import json
import re
from math import asin, cos, radians, sin, sqrt
from typing import Any

# --------------------------------------------------------------------------- text helpers

_QUOTE_RE = re.compile(
    r"[„\"«“](.+?)[”\"»“]"
    r"|'([^']+)'"
    r"|‘([^’]+)’",
    re.DOTALL,
)
_WORD_EDGE = r"A-Za-zА-Яа-яЁё0-9"


def _norm(text: str) -> str:
    return " ".join((text or "").replace("\u00a0", " ").split())


def quoted_spans(text: str) -> list[str]:
    found: list[str] = []
    for match in _QUOTE_RE.finditer(text or ""):
        span = next((group for group in match.groups() if group), "")
        span = span.strip()
        if span:
            found.append(span)
    return found


def _escape(text: str) -> str:
    return html.escape(text or "", quote=True)


# --------------------------------------------------------------------------- shared exclusions

_CALC_RE = re.compile(r"калкулатор|calculator", re.I)
_GRAPHIC_CARD_RE = re.compile(
    r"/graphic-card|graphic[-_ ]card|графичн\w*\s+карт",
    re.I,
)
_CHECKLIST_RE = re.compile(
    r"интерактивн\w*\s+карт\w*\s+за\s+задач|"
    r"карт\w*\s+за\s+задач|"
    r"чек[- ]?лист|checklist|"
    r"план[- ]?карт",
    re.I,
)
_MEMORY_CARD_RE = re.compile(r"паметн\w*\s+карт|memory\s+cards?|карти\s+за\s+памет", re.I)
_PAYMENT_CARD_RE = re.compile(r"кредитн\w*\s+карт|банков\w*\s+карт|дебитн\w*\s+карт", re.I)
def _blocked_common(question: str) -> bool:
    text = question or ""
    if not text.strip():
        return True
    if _GRAPHIC_CARD_RE.search(text) or _CHECKLIST_RE.search(text):
        return True
    if _MEMORY_CARD_RE.search(text) or _PAYMENT_CARD_RE.search(text):
        return True
    return False


# --------------------------------------------------------------------------- №33 geographic maps

# Canonical label, latitude, longitude, spoken aliases (BG + Latin).
_CITY_ROWS: tuple[tuple[str, float, float, tuple[str, ...]], ...] = (
    ("Шумен", 43.2712, 26.9361, ("шумен", "shumen", "šumen")),
    ("Варна", 43.2141, 27.9147, ("варна", "varna")),
    ("София", 42.6977, 23.3219, ("софия", "sofia", "sofija")),
    ("Пловдив", 42.1354, 24.7453, ("пловдив", "plovdiv")),
    ("Бургас", 42.5048, 27.4626, ("бургас", "burgas", "bourgas")),
    ("Русе", 43.8356, 25.9657, ("русе", "ruse", "rousse")),
    ("Стара Загора", 42.4258, 25.6345, ("стара загора", "стара-загора", "stara zagora", "stara-zagora")),
    ("Плевен", 43.4170, 24.6067, ("плевен", "pleven")),
    ("Велико Търново", 43.0757, 25.6172, ("велико търново", "велико-търново", "търново", "veliko tarnovo", "veliko turnovo", "tarnovo", "turnovo")),
    ("Добрич", 43.5726, 27.8273, ("добрич", "dobrich", "dobric")),
    ("Разград", 43.5337, 26.5241, ("разград", "razgrad")),
    ("Търговище", 43.2512, 26.5722, ("търговище", "targovishte", "turgovishte")),
    ("Сливен", 42.6817, 26.3229, ("сливен", "sliven")),
    ("Благоевград", 42.0119, 23.0897, ("благоевград", "blagoevgrad")),
    ("Силистра", 44.1171, 27.2606, ("силистра", "silistra")),
    ("Габрово", 42.8742, 25.3187, ("габрово", "gabrovo")),
    ("Хасково", 41.9344, 25.5556, ("хасково", "haskovo", "khaskovo")),
    ("Ямбол", 42.4842, 26.5035, ("ямбол", "yambol", "jambol")),
    ("Перник", 42.6052, 23.0378, ("перник", "pernik")),
    ("Враца", 43.2100, 23.5529, ("враца", "vratsa", "vraca")),
    ("Видин", 43.9962, 22.8679, ("видин", "vidin")),
    ("Кърджали", 41.6338, 25.3777, ("кърджали", "kardzhali", "kurdzhali", "kardjali")),
    ("Смолян", 41.5774, 24.7011, ("смолян", "smolyan", "smolian")),
    ("Монтана", 43.4085, 23.2257, ("монтана", "montana")),
    ("Ловеч", 43.1370, 24.7142, ("ловеч", "lovech")),
    ("Пазарджик", 42.1928, 24.3336, ("пазарджик", "pazardzhik", "pazardjik")),
    ("Кюстендил", 42.2869, 22.6939, ("кюстендил", "kyustendil", "kustendil")),
    ("Лондон", 51.5074, -0.1278, ("лондон", "london")),
    ("Париж", 48.8566, 2.3522, ("париж", "paris")),
    ("Берлин", 52.5200, 13.4050, ("берлин", "berlin")),
    ("Рим", 41.9028, 12.4964, ("рим", "rome", "roma")),
    ("Виена", 48.2082, 16.3738, ("виена", "vienna", "wien")),
    ("Атина", 37.9838, 23.7275, ("атина", "athens", "athina")),
    ("Истанбул", 41.0082, 28.9784, ("истанбул", "istanbul", "constantinople")),
    ("Букурещ", 44.4268, 26.1025, ("букурещ", "bucharest", "bucuresti")),
    ("Белград", 44.7866, 20.4489, ("белград", "belgrade", "beograd")),
)

_MAP_ASK_RE = re.compile(
    r"(?:"
    r"географск\w*\s+карт|"
    r"покажи\s+на\s+карта|"
    r"маркер\w*\s+на\s+карта|"
    r"карта\s+с\s+маркер|"
    r"на\s+карта(?:та)?|"
    r"map\s+with\s+markers|"
    r"geographic(?:al)?\s+map|"
    r"\blat(?:itude)?\s*/\s*l(?:on|ng)\b|"
    r"координат"
    r")",
    re.I,
)
_COORD_PAIR_RE = re.compile(
    r"(?:(?:lat(?:itude)?|шир(?:ина)?)\s*[:=]?\s*)?"
    r"(-?\d{1,3}\.\d+)\s*[,;/\s]\s*"
    r"(?:(?:lng|lon(?:gitude)?|дълж(?:ина)?)\s*[:=]?\s*)?"
    r"(-?\d{1,3}\.\d+)",
    re.I,
)
_LABELED_COORD_RE = re.compile(
    r"(?:lat(?:itude)?|шир(?:ина)?)\s*[:=]?\s*(-?\d{1,3}(?:\.\d+)?)"
    r".{0,24}?"
    r"(?:lng|lon(?:gitude)?|дълж(?:ина)?)\s*[:=]?\s*(-?\d{1,3}(?:\.\d+)?)",
    re.I | re.DOTALL,
)


def _inflected_aliases(alias: str) -> list[str]:
    forms = {alias}
    parts = alias.split()
    last = parts[-1]
    prefix = (" ".join(parts[:-1]) + " ") if len(parts) > 1 else ""
    low = last.casefold()
    extras: list[str] = []
    if re.search(r"[ая]$", low):
        extras.append(last + "та")
    elif re.search(r"[еио]$", low):
        extras.append(last + "то")
    elif re.search(r"[ьй]$", low):
        extras.extend((last + "я", last + "ят"))
    else:
        extras.extend((last + "а", last + "ът"))
        if low.endswith("ец"):
            extras.append(last[:-2] + "че")
    for extra in extras:
        forms.add(prefix + extra)
    return [form for form in forms if form]


def _city_index() -> list[tuple[str, str, float, float]]:
    rows: list[tuple[str, str, float, float]] = []
    seen: set[str] = set()
    for label, lat, lng, aliases in _CITY_ROWS:
        for alias in aliases:
            for form in _inflected_aliases(alias):
                key = form.casefold()
                if key in seen:
                    continue
                seen.add(key)
                rows.append((form, label, lat, lng))
    rows.sort(key=lambda item: len(item[0]), reverse=True)
    return rows


_CITY_INDEX = _city_index()


def valid_coord(lat: float, lng: float) -> bool:
    return -90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Straight-line distance on a sphere of radius 6371 km, rounded later by the caller."""
    phi1, lam1, phi2, lam2 = (radians(value) for value in (lat1, lng1, lat2, lng2))
    half = sin((phi2 - phi1) / 2) ** 2 + cos(phi1) * cos(phi2) * sin((lam2 - lam1) / 2) ** 2
    return 2 * 6371.0 * asin(sqrt(half))


def extract_coordinates(question: str) -> list[tuple[float, float]]:
    found: list[tuple[float, float]] = []
    seen: set[tuple[float, float]] = set()
    text = question or ""
    for match in list(_LABELED_COORD_RE.finditer(text)) + list(_COORD_PAIR_RE.finditer(text)):
        try:
            lat = float(match.group(1))
            lng = float(match.group(2))
        except (TypeError, ValueError):
            continue
        if not valid_coord(lat, lng):
            continue
        key = (round(lat, 6), round(lng, 6))
        if key in seen:
            continue
        seen.add(key)
        found.append((lat, lng))
    return found


def extract_city_markers(question: str) -> list[dict[str, Any]]:
    text = question or ""
    occupied = [False] * (len(text) + 1)
    markers: list[tuple[int, dict[str, Any]]] = []
    folded = text  # search is case-insensitive via regex
    for alias, label, lat, lng in _CITY_INDEX:
        pattern = re.compile(
            rf"(?<![{_WORD_EDGE}]){re.escape(alias)}(?![{_WORD_EDGE}])",
            re.I,
        )
        for match in pattern.finditer(folded):
            start, end = match.start(), match.end()
            if any(occupied[start:end]):
                continue
            for index in range(start, end):
                occupied[index] = True
            markers.append((start, {"label": label, "lat": lat, "lng": lng}))
    markers.sort(key=lambda item: item[0])
    unique: list[dict[str, Any]] = []
    seen: set[str] = set()
    for _start, marker in markers:
        if marker["label"] in seen:
            continue
        seen.add(marker["label"])
        unique.append(marker)
    return unique


def is_map_request(question: str) -> bool:
    text = question or ""
    if _blocked_common(text) or _CALC_RE.search(text):
        return False
    if not _MAP_ASK_RE.search(text):
        return False
    return bool(extract_city_markers(text) or extract_coordinates(text) or _COORD_PAIR_RE.search(text) or _LABELED_COORD_RE.search(text))


def build_map_block(question: str) -> tuple[str, dict[str, Any]] | None:
    markers = extract_city_markers(question)
    for lat, lng in extract_coordinates(question):
        label = f"{lat:.4f}, {lng:.4f}"
        if any(abs(item["lat"] - lat) < 1e-6 and abs(item["lng"] - lng) < 1e-6 for item in markers):
            continue
        markers.append({"label": label, "lat": lat, "lng": lng})
    if not markers:
        return None
    center_lat = sum(item["lat"] for item in markers) / len(markers)
    center_lng = sum(item["lng"] for item in markers) / len(markers)
    labels = [str(item["label"]) for item in markers]
    if len(labels) == 1:
        title = f"Географска карта: {labels[0]}"
        short = labels[0]
    elif len(labels) == 2:
        title = f"Географска карта: {labels[0]} и {labels[1]}"
        short = f"{labels[0]} · {labels[1]}"
    else:
        title = "Географска карта: " + ", ".join(labels[:-1]) + f" и {labels[-1]}"
        short = " · ".join(labels)
    block: dict[str, Any] = {
        "type": "map",
        "title": title,
        "label": short,
        "lat": round(center_lat, 5),
        "lng": round(center_lng, 5),
        "markers": [
            {"label": item["label"], "lat": item["lat"], "lng": item["lng"]}
            for item in markers
        ],
    }
    distance = None
    if len(markers) >= 2:
        first, last = markers[0], markers[-1]
        distance = round(haversine_km(first["lat"], first["lng"], last["lat"], last["lng"]), 1)
        block["distance_km"] = distance
    lines = [title + "."]
    for item in markers:
        lines.append(f"- {item['label']}: {item['lat']}, {item['lng']}")
    if distance is not None:
        lines.append(
            f"Права линия между {markers[0]['label']} и {markers[-1]['label']}: {distance} км."
        )
    return "\n".join(lines), block


# --------------------------------------------------------------------------- №34 web apps

_WEB_ASK_RE = re.compile(
    r"(?:"
    r"уеб\s+приложени|"
    r"мини\s+приложени|"
    r"приложени\w*\s+за\s+гласуван|"
    r"гласуване\s+между|"
    r"анкета\s+с\s+бутон|"
    r"\bweb\s*apps?\b|"
    r"\bmini\s*apps?\b|"
    r"интерактивен\s+брояч|"
    r"таймер\s+приложени|"
    r"приложени\w*\s+(?:за\s+)?(?:брояч|таймер)|"
    r"(?:направи|създай|дай|покажи|искам).{0,40}(?:гласуван|анкет|брояч|таймер)"
    r")",
    re.I | re.DOTALL,
)
_VOTE_RE = re.compile(r"гласуван|анкет|\bpoll\b|\bvot(?:e|ing)\b", re.I)
_COUNTER_RE = re.compile(r"брояч|\bcounter\b", re.I)
_TIMER_RE = re.compile(r"таймер|\btimer\b", re.I)
_BETWEEN_RE = re.compile(r"между\s+(.+?)(?:\s+(?:с|със|with)\s+(?:бутон|брояч|процент|нулир|резултат|глас|live|button|counter)|[.?!]|$)", re.I)
_OPTION_SPLIT_RE = re.compile(r"\s*,\s*|\s+или\s+|\s+и\s+|\s+and\s+|\s*/\s*", re.I)


def is_web_app_request(question: str) -> bool:
    text = question or ""
    if _blocked_common(text) or _CALC_RE.search(text):
        return False
    return bool(_WEB_ASK_RE.search(text))


def parse_vote_options(question: str) -> list[str]:
    text = _norm(question)
    quoted = [span for span in quoted_spans(question) if span and len(span) <= 40]
    if len(quoted) >= 2:
        return quoted[:8]
    between = _BETWEEN_RE.search(text)
    if between:
        chunk = between.group(1).strip(" :,-")
        parts = [part.strip(" .,:;!?\"'«»„“") for part in _OPTION_SPLIT_RE.split(chunk) if part.strip(" .,:;!?\"'«»„“")]
        cleaned = [part for part in parts if part and part.casefold() not in {"и", "или", "and", "or"}]
        if len(cleaned) >= 2:
            return cleaned[:8]
    listed = re.search(
        r"(?:опции|варианти|options|избор)\s*[:\-]\s*(.+)$",
        text,
        re.I,
    )
    if listed:
        parts = [part.strip(" .,:;!?\"'«»„“") for part in _OPTION_SPLIT_RE.split(listed.group(1)) if part.strip()]
        if len(parts) >= 2:
            return parts[:8]
    comma = re.search(r"(?:гласуване|анкета|poll)\s*[:\-]\s*(.+)$", text, re.I)
    if comma:
        parts = [part.strip(" .,:;!?\"'«»„“") for part in re.split(r"\s*,\s*", comma.group(1)) if part.strip()]
        if len(parts) >= 2:
            return parts[:8]
    return ["Вариант А", "Вариант Б"]


_LIGHT_CSS = """
:root { color-scheme: light; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #ffffff; color: #0f172a;
  font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
body { padding: 16px; }
main { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 12px; padding: 16px; }
h1 { font-size: 18px; margin: 0 0 8px; color: #0f172a; }
p, .muted { color: #475569; margin: 0 0 12px; }
button { font: inherit; cursor: pointer; border-radius: 8px; border: 1px solid #e5e7eb;
  background: #ffffff; color: #0f172a; padding: 8px 12px; }
button.primary { background: #10a37f; border-color: #10a37f; color: #ffffff; }
button.accent { background: #2563eb; border-color: #2563eb; color: #ffffff; }
.row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.bar { height: 8px; background: #e5e7eb; border-radius: 999px; overflow: hidden; margin-top: 6px; }
.bar > span { display: block; height: 100%; width: 0; background: #10a37f; transition: width .25s ease; }
.opt { background: #ffffff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 10px; margin: 0 0 10px; }
.meta { display: flex; justify-content: space-between; color: #475569; font-size: 13px; }
.total { margin-top: 8px; color: #0f172a; font-weight: 600; }
.display { font-size: 36px; font-weight: 700; letter-spacing: .02em; margin: 8px 0 16px; }
""".strip()


def _html_document(title: str, body: str, script: str) -> str:
    return (
        "<!doctype html>\n"
        "<html lang=\"bg\">\n"
        "<head>\n"
        "<meta charset=\"utf-8\">\n"
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">\n"
        f"<title>{_escape(title)}</title>\n"
        f"<style>{_LIGHT_CSS}</style>\n"
        "</head>\n"
        "<body>\n"
        f"{body}\n"
        f"<script>\n{script}\n</script>\n"
        "</body>\n"
        "</html>\n"
    )


def build_vote_html(options: list[str], title: str) -> str:
    items = []
    for index, option in enumerate(options):
        items.append(
            "<div class=\"opt\">"
            f"<div class=\"row\"><button type=\"button\" data-vote=\"{index}\">{_escape(option)}</button>"
            f"<span class=\"meta\"><span data-count=\"{index}\">0</span> · <span data-pct=\"{index}\">0%</span></span></div>"
            f"<div class=\"bar\"><span data-bar=\"{index}\"></span></div>"
            "</div>"
        )
    body = (
        "<main>"
        f"<h1>{_escape(title)}</h1>"
        "<p class=\"muted\">Натисни бутон, за да гласуваш. Броят и процентът се обновяват веднага.</p>"
        + "".join(items)
        + "<div class=\"row\"><button type=\"button\" id=\"reset\">Нулирай</button>"
        "<span class=\"total\">Общо гласове: <span id=\"total\">0</span></span></div>"
        "</main>"
    )
    script = (
        f"const labels = {json.dumps(options, ensure_ascii=False)};\n"
        "const votes = labels.map(() => 0);\n"
        "function render(){\n"
        "  const total = votes.reduce((a,b) => a+b, 0);\n"
        "  document.getElementById('total').textContent = String(total);\n"
        "  votes.forEach((count, i) => {\n"
        "    const pct = total ? Math.round(count * 100 / total) : 0;\n"
        "    document.querySelector('[data-count=\"'+i+'\"]').textContent = String(count);\n"
        "    document.querySelector('[data-pct=\"'+i+'\"]').textContent = pct + '%';\n"
        "    document.querySelector('[data-bar=\"'+i+'\"]').style.width = pct + '%';\n"
        "  });\n"
        "}\n"
        "document.querySelectorAll('button[data-vote]').forEach((btn) => {\n"
        "  btn.addEventListener('click', () => { votes[Number(btn.getAttribute('data-vote'))] += 1; render(); });\n"
        "});\n"
        "document.getElementById('reset').addEventListener('click', () => { votes.fill(0); render(); });\n"
        "render();\n"
    )
    return _html_document(title, body, script)


def build_counter_html(title: str) -> str:
    body = (
        "<main>"
        f"<h1>{_escape(title)}</h1>"
        "<p class=\"muted\">Интерактивен брояч. Ползвай + / − и нулирай при нужда.</p>"
        "<div class=\"display\" id=\"value\">0</div>"
        "<div class=\"row\">"
        "<button type=\"button\" id=\"minus\">−</button>"
        "<button type=\"button\" class=\"primary\" id=\"plus\">+</button>"
        "<button type=\"button\" id=\"reset\">Нулирай</button>"
        "</div></main>"
    )
    script = (
        "let value = 0;\n"
        "const out = document.getElementById('value');\n"
        "function render(){ out.textContent = String(value); }\n"
        "document.getElementById('plus').addEventListener('click', () => { value += 1; render(); });\n"
        "document.getElementById('minus').addEventListener('click', () => { value -= 1; render(); });\n"
        "document.getElementById('reset').addEventListener('click', () => { value = 0; render(); });\n"
        "render();\n"
    )
    return _html_document(title, body, script)


def build_timer_html(title: str) -> str:
    body = (
        "<main>"
        f"<h1>{_escape(title)}</h1>"
        "<p class=\"muted\">Таймер приложение: старт, пауза и нулиране.</p>"
        "<div class=\"display\" id=\"value\">00:00</div>"
        "<div class=\"row\">"
        "<button type=\"button\" class=\"primary\" id=\"start\">Старт</button>"
        "<button type=\"button\" class=\"accent\" id=\"pause\">Пауза</button>"
        "<button type=\"button\" id=\"reset\">Нулирай</button>"
        "</div></main>"
    )
    script = (
        "let seconds = 0, handle = null;\n"
        "const out = document.getElementById('value');\n"
        "function fmt(n){ const m = String(Math.floor(n/60)).padStart(2,'0'); const s = String(n%60).padStart(2,'0'); return m+':'+s; }\n"
        "function render(){ out.textContent = fmt(seconds); }\n"
        "document.getElementById('start').addEventListener('click', () => {\n"
        "  if (handle) return; handle = setInterval(() => { seconds += 1; render(); }, 1000);\n"
        "});\n"
        "document.getElementById('pause').addEventListener('click', () => { if (handle) { clearInterval(handle); handle = null; } });\n"
        "document.getElementById('reset').addEventListener('click', () => { if (handle) { clearInterval(handle); handle = null; } seconds = 0; render(); });\n"
        "render();\n"
    )
    return _html_document(title, body, script)


def build_web_app_block(question: str) -> tuple[str, dict[str, Any]]:
    text = question or ""
    if _TIMER_RE.search(text) and not _VOTE_RE.search(text):
        title = "Таймер приложение"
        html_doc = build_timer_html(title)
        reply = "Ето таймер приложението в чата: старт, пауза и нулиране работят веднага."
    elif _COUNTER_RE.search(text) and not _VOTE_RE.search(text):
        title = "Интерактивен брояч"
        html_doc = build_counter_html(title)
        reply = "Ето интерактивния брояч в чата: бутоните +, − и Нулирай работят веднага."
    else:
        options = parse_vote_options(text)
        title = "Гласуване: " + " / ".join(options)
        html_doc = build_vote_html(options, title)
        reply = (
            "Ето живото приложение за гласуване между "
            + " и ".join(options)
            + ". Всеки бутон брои глас, показва процент и има Нулирай."
        )
    block = {"type": "web_app", "title": title, "html": html_doc}
    return reply, block


# --------------------------------------------------------------------------- №35 canvas

_CANVAS_ASK_RE = re.compile(
    r"(?:"
    r"редактируем\w*\s+текстов\w*\s+блок|"
    r"редактируем\w*\s+блок|"
    r"текстов\w*\s+редактор|"
    r"editable\s+text|"
    r"редактируем\w*\s+поле|"
    r"отвори\s+в\s+редактор|"
    r"текст\s+в\s+редактор|"
    r"канвас\s+за\s+редакц|"
    r"\bcanvas\b"
    r")",
    re.I,
)
_DRAFT_RE = re.compile(r"чернов|draft|напиши|съчини|подготви", re.I)
_AFTER_COLON_RE = re.compile(r":\s*(.+)$", re.DOTALL)


def is_canvas_request(question: str) -> bool:
    text = question or ""
    if _blocked_common(text) or _CALC_RE.search(text):
        return False
    return bool(_CANVAS_ASK_RE.search(text))


def extract_canvas_text(question: str) -> str:
    raw = (question or "").strip()
    quoted = quoted_spans(raw)
    if quoted:
        return quoted[-1]
    colon = _AFTER_COLON_RE.search(raw)
    if colon:
        body = colon.group(1).strip()
        if body:
            return body
    if _DRAFT_RE.search(raw):
        return (
            "Чернова\n\n"
            "Тема:\n"
            "Основни точки:\n"
            "- \n"
            "Следваща стъпка:\n"
        )
    return "Напиши текста тук. Можеш да го редактираш свободно."


def build_canvas_block(question: str) -> tuple[str, dict[str, Any]]:
    initial = extract_canvas_text(question)
    block = {
        "type": "canvas",
        "title": "Редактируем текстов блок",
        "text": initial,
    }
    reply = "Отворих редактируем текстов блок. Можеш да променяш текста директно в чата."
    return reply, block


# --------------------------------------------------------------------------- public entry

def try_module5_ui(question: str) -> tuple[str, list[dict[str, Any]]] | None:
    """Return (reply_text, ui_blocks) for items 33/34/35, or None when this is not a Module 5 UI turn."""
    text = question or ""
    if not text.strip():
        return None
    if is_map_request(text):
        built = build_map_block(text)
        if built is None:
            return None
        reply, block = built
        return reply, [block]
    if is_web_app_request(text):
        reply, block = build_web_app_block(text)
        return reply, [block]
    if is_canvas_request(text):
        reply, block = build_canvas_block(text)
        return reply, [block]
    return None
