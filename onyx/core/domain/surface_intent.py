"""Whether a message asks for something to look at or to write in: a chart, a table, a map, an app, a draft.

Only an order counts („направи графика на …“), never a question about one („как се прави графика?“). What looks like the
same word but means another thing stays out: a schedule, a bank card, an annex to a contract, an Excel file, a floor plan.
"""

from __future__ import annotations

import re

from core.domain.surface_words import chart_words, fact_words, map_words, step_words, table_words

_ORDER = (
    r"(?:направ(?:и|ете|иш|ите)|начерта(?:й|йте|еш)|нарисува(?:й|йте|ш)|пока(?:жи|жете|жеш)|изобраз(?:и|ете|иш)|сложи|подреди|сравни|създай(?:те)?|"
    r"състав(?:и|ете|иш)|постро(?:й|иш)|изгради|генерирай|искам|трябва ми|дай ми|напиш(?:и|ете|еш)|подготв(?:и|ете|иш)|нахвърл(?:и|яй)|чернова\b|графика\b|таблица\b)"
)
_ORDERED = re.compile(rf"(?:^|[.!?\n,]\s*|\b(?:моля|моля те|хайде|сега|после|и|а|може ли да|можеш ли да)\s+(?:ми\s+|ни\s+|те\s+|се\s+)?){_ORDER}", re.IGNORECASE)
_QUESTION = re.compile(r"^\s*(?:как(?:во|ъв|ва|ви)?|кога|защо|колко|кой|коя|къде|дали|има ли|трябва ли)\b", re.IGNORECASE)
_FILE = re.compile(r"\b(?:excel|ексел|xlsx|csv|pdf|пдф|word|уърд|docx|файл|презентаци\w*|google|гугъл)\b", re.IGNORECASE)
_URL = re.compile(r"https?://", re.IGNORECASE)

_KINDS: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (tool, re.compile(pattern, re.IGNORECASE))
    for tool, pattern in (
        ("generate_web_app", r"\b(?:уеб\s?|мини\s?|малко\s|просто\s|ново\s|работещо\s)*приложение(?!\s*(?:№|n|към|\d|по\s+договор|за\s+закона))\b|\bweb\s?app\b"),
        ("render_calculator", r"\bкалкулатор\b(?!\w)"),
        ("manage_canvas", r"\bчернова(?:та)?\s+(?:на|за|с|от|по)\b|\bчернова\s*:"),
        ("render_chart", r"\bграфика(?:та)?\b|\b(?:кръгова|линейна|стълбовидна|точкова)?\s?диаграма\b"),
        ("render_table", r"\bтаблица(?:та)?\b|\bтаблично\b"),
        ("render_map", r"\b(?:на|върху)\s+карта(?:та)?\b|\bкарта\s+(?:с|със|на)\s+(?:точк|мест|оглед|имот|адрес|маршрут|квартал)|\bмаршрут\b.*\bот\b.*\bдо\b"),
        ("render_form", r"\b(?:форма|формуляр|анкета|въпросник)\s*(?:за|с|:)"),
        ("render_visual_card", r"\bплан\b.*\b(?:стъпк|етап|задач|отмят)|\b(?:чеклист|чек-лист)\b|\bсписък\b.*\b(?:за отмятане|с отметки|със стъпки)"),
        ("render_interactive_card", r"\b(?:картичка|визитка)\b|\bкарта\s+(?:на|за)\s+(?:обява|оферта|клиент|апартамент|къща|кола)"),
        ("render_dynamic_ui", r"\b(?:преглед|изглед|табло)\s+(?:на|за|с|от)\b|\b(?:преглед|изглед|табло)\s*:"),
    )
)
_FLOOR_PLAN = re.compile(r"\bплан\w*\s+на\s+(?:апартамент|къща|етаж|жилищ|имот|стая|стаи)", re.IGNORECASE)
# „от казаното“, „от това“: данните са по-горе в разговора. „предимства и недостатъци“: таблица от обяснения, не от данни.
_FROM_TALK = re.compile(r"\b(?:казаното|това|тези|горното|горните|числата|данните ми)\b", re.IGNORECASE)
_GENERAL = re.compile(r"\b(?:предимств|недостатъ|разлик|за и против|плюсове|минуси|срещу)", re.IGNORECASE)
_STEPS = re.compile(r"\b(?:стъпк|етап|задач|отмят)", re.IGNORECASE)


def surface_intent(message: str) -> str:
    """The tool the message orders, or an empty string. For a chart, a view or a card the data has to be in the words:
    without it the ordinary answer goes on, for it can look things up."""
    text = (message or "").strip()
    if len(text) < 8 or _URL.search(text) or _QUESTION.search(text) or not _ORDERED.search(text):
        return ""
    head = text[:300]
    tool = next((tool for tool, pattern in _KINDS if pattern.search(head)), "")
    if not tool:
        return ""
    if attached_table(text):
        return tool if tool in {"render_table", "render_chart"} else ""
    if _FILE.search(text) and tool in {"render_table", "render_chart", "render_form", "manage_canvas"}:
        return ""
    if tool == "render_visual_card" and _FLOOR_PLAN.search(head) and not _STEPS.search(head):
        return ""
    if tool in {"render_dynamic_ui", "render_interactive_card"}:
        facts = fact_words(text)
        return tool if facts and facts["facts"] and len(facts["facts"]) + len(facts["notes"]) > 1 else ""
    if tool == "render_map":
        return tool if map_words(text) else ""
    if tool == "render_chart":
        return tool if chart_words(text) or len(re.findall(r"\d+", text)) > 1 or _FROM_TALK.search(text) else ""
    if tool == "render_table":
        return tool if table_words(text) or len(re.findall(r"\d+", text)) > 1 or _FROM_TALK.search(text) or _GENERAL.search(text) else ""
    if tool == "render_visual_card" and not step_words(text) and len(text.split()) < 4:
        return ""
    return tool


def attached_table(text: str) -> str:
    """The attached CSV or Excel file of the message, or an empty string."""
    found = re.search(r"\n\s*Файл:\s*(\S[^\n]*\.(?:csv|xlsx))\s*$", text or "", re.IGNORECASE)
    return found[1].strip() if found else ""


# --------------------------------------------------------------------------- changing what is already made

_CHANGE = re.compile(
    r"^\s*(?:(?:моля(?: те)?|сега|добре|ок|а|и|може ли да|можеш ли да)[, ]+)*"
    r"(?:го\s+|я\s+|ги\s+)?(?:скъс(?:и|иш)|съкрати(?:ш)?|удължи|разшири|поправи|оправи|коригирай|промени(?:ш)?|смени(?:ш)?|добави(?:ш)?|махни|премахни|изтрий\s+\w|пренапиши|"
    r"преработи|подобри|замени|редактирай|подпиши|сложи|увеличи|намали|премести|оцвети|преведи (?:го|я|черновата|текста|писмото|имейла)|"
    r"направи (?:го|я|ги|текста|черновата|писмото|имейла|тона|фона|бутон\w*|шрифта|приложението|цвета)\b|по-\w+)",
    re.IGNORECASE,
)
_DRAFT_WORD = re.compile(r"\b(?:чернова|текст|писмо|имейл|мейл|съобщение|обява)\w*", re.IGNORECASE)
_APP_WORD = re.compile(r"\bприложение\w*", re.IGNORECASE)
CHANGE_CHARS = 600


def wants_change(message: str) -> bool:
    """„скъси го“, „смени цвета“, „добави поле за телефон“: an order about the thing on the screen."""
    text = (message or "").strip()
    return 0 < len(text) <= CHANGE_CHARS and bool(_CHANGE.match(text)) and not _URL.search(text)


def names_draft(message: str) -> bool:
    return bool(_DRAFT_WORD.search(message or ""))


def names_app(message: str) -> bool:
    return bool(_APP_WORD.search(message or ""))
