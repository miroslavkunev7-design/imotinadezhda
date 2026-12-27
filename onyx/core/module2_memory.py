"""Module 2 — memory and conversation context for the site chat.

Keeps multi-turn hypothetical state, personal rules, inline user-provided items,
cross-chat markers and project scope from being hijacked by CRM tool routing.
Nothing here is tied to a single live prompt: parsers read the wording.
"""

from __future__ import annotations

import json
import re
from typing import Any

# --------------------------------------------------------------------------- shared text helpers

_USER_MARKER = "СЪОБЩЕНИЕ ОТ СЛУЖИТЕЛЯ"
_PROJECT_OPEN = "<project_context"
_PROJECT_CLOSE = "</project_context>"
_PREFS_RE = re.compile(r"<user_preferences>(.*?)</user_preferences>", re.DOTALL | re.IGNORECASE)
_PROJECT_BLOCK_RE = re.compile(
    r"<project_context\b[^>]*>.*?</project_context>",
    re.DOTALL | re.IGNORECASE,
)
_CODE_RE = re.compile(r"\b[A-ZА-ЯЁ0-9]+(?:-[A-ZА-ЯЁ0-9]+){1,6}\b")
_CONTAINER_KIND = r"(?:папк\w*|кути\w*|кошниц\w*|чекмедж\w*|кашон\w*|сандъ\w*|щайг\w*)"
_ITEM_NOUN = r"(?:договор\w*|документ\w*|лист\w*|файл\w*|папк\w*|карт\w*|билет\w*|жетон\w*|монет\w*|ябълк\w*|предмет\w*)"
_COLOR_OR_NAME = r"[A-Za-zА-Яа-яЁё]{3,24}"
_EXPLICIT_CRM_RE = re.compile(
    r"(?:\bcrm\b|в\s+crm|от\s+crm|в\s+базата|потърси\s+в|намери\s+в\s+crm|"
    r"покажи\s+(?:активн|клиент|имот)|колко\s+имот|имот\w*\s+имаме|"
    r"създай|добави\s+клиент|изтрий|редактирай)",
    re.I,
)
_RULE_QUESTION_RE = re.compile(
    r"(?:какво\s+предпочита|какво\s+правило|какво\s+знаеш|какво\s+помниш|"
    r"какво\s+научи|какво\s+е\s+записано|какви\s+предпочитан|"
    r"what\s+does\s+.+\s+prefer|what\s+do\s+you\s+know)",
    re.I,
)
_RECALL_CHAT_RE = re.compile(
    r"(?:предишен\s+(?:наш\s+)?разговор|предишн\w*\s+чат|минал\w*\s+разговор|"
    r"в\s+предишен|споменах\s+кода|какво\s+означава\s+(?:код|маркер)|"
    r"previous\s+(?:chat|conversation)|what\s+does\s+(?:the\s+)?code)",
    re.I,
)
_INLINE_COMPARE_RE = re.compile(
    r"(?:сравни|compare).{0,80}(?::|：)",
    re.I | re.DOTALL,
)
_INLINE_SUMMARY_RE = re.compile(
    r"(?:резюме|обобщи|обобщение|summary|summarize).{0,40}(?::|：)",
    re.I | re.DOTALL,
)
_ONE_SENTENCE_RE = re.compile(
    r"(?:едно\s+изречение|само\s+в\s+едно|in\s+one\s+sentence|one\s+sentence)",
    re.I,
)
_CONFIRM_ONLY_RE = re.compile(r"(?:само\s+потвърди|just\s+confirm|only\s+confirm)", re.I)
_REMEMBER_TURN_RE = re.compile(
    r"(?:запомни\s+за\s+този\s+разговор|remember\s+for\s+this\s+(?:chat|conversation)|"
    r"за\s+този\s+разговор)",
    re.I,
)
_STATE_QUERY_RE = re.compile(
    r"(?:колко|чия|чий|чие|сега|остана|има\s+(?:сега\s+)?в|how\s+many|whose)",
    re.I,
)
_TRANSFER_RE = re.compile(
    r"(?:премест\w*|прехвърл\w*|сложих\w*|пренесох\w*|moved|transferr?ed)",
    re.I,
)
_PRICE_RE = re.compile(
    r"(\d[\d\s\u00a0.,]*)\s*(€|EUR|евро|лв\.?|лева)",
    re.I,
)
_AREA_RE = re.compile(r"(\d[\d\s\u00a0.,]*)\s*(кв\.?\s*м|м²|m2)", re.I)
_ROOMS_RE = re.compile(r"(\d+)\s*[-–]?\s*стаен", re.I)
_CITY_RE = re.compile(
    r"\b(Шумен|Варна|Бургас|София|Пловдив|Русе|Стара\s+Загора|Плевен)\b",
    re.I,
)
_LABELED_ITEM_RE = re.compile(
    r"(?:^|[\s;])(?:([A-Za-zА-Яа-яЁё])\)|([A-Za-zА-Яа-яЁё])\.)\s*",
)
_MEMORY_KEEP_RE = re.compile(
    r"(?:<user_preferences>.*?</user_preferences>|"
    r"<project_context\b[^>]*>.*?</project_context>|"
    r"Потребителят е запазил следните лични инструкции[\s\S]{0,8000}?(?=\n\n[A-ZА-ЯЁ]|\Z)|"
    r"ДЪЛГОСРОЧНА ПАМЕТ[\s\S]{0,6000}?(?=\n\n[A-ZА-ЯЁ]|\Z)|"
    r"ПО-СТАРИ ЗАПИСИ ОТ ПАМЕТТА[\s\S]{0,6000}?(?=\n\n[A-ZА-ЯЁ]|\Z)|"
    r"ПРОФИЛ И ПРЕДПОЧИТАНИЯ ОТ ПРЕДИШНИ РАЗГОВОРИ[\s\S]{0,4000}?(?=\n\n[A-ZА-ЯЁ]|\Z)|"
    r"ХИБРИДНО ТЪРСЕНЕ В ПАМЕТТА[\s\S]{0,4000}?(?=\n\n[A-ZА-ЯЁ]|\Z)|"
    r"АКТИВЕН КАЗУС[\s\S]{0,4000}?(?=\n\n[A-ZА-ЯЁ]|\Z))",
    re.DOTALL | re.IGNORECASE,
)


def _norm(text: str) -> str:
    return " ".join((text or "").replace("\u00a0", " ").split())


def _fold(text: str) -> str:
    return _norm(text).casefold()


def _text(content: Any) -> str:
    if isinstance(content, list):
        return "\n".join(str(part.get("text") or "") for part in content if isinstance(part, dict)).strip()
    return "" if content is None else str(content)


def extract_user_text(messages: list[dict[str, Any]]) -> str:
    for msg in reversed(messages or []):
        if msg.get("role") == "user":
            raw = _text(msg.get("content"))
            if _USER_MARKER in raw:
                return raw.split(_USER_MARKER, 1)[1].strip()
            return raw.strip()
    return ""


def _system_text(messages: list[dict[str, Any]]) -> str:
    parts: list[str] = []
    for msg in messages or []:
        if msg.get("role") == "system":
            parts.append(_text(msg.get("content")))
    return "\n".join(parts)


def _history_blob(messages: list[dict[str, Any]]) -> str:
    chunks: list[str] = []
    for msg in messages or []:
        role = msg.get("role")
        if role in {"system", "user", "assistant"}:
            chunks.append(_text(msg.get("content")))
    return "\n".join(chunks)


def _user_turns(messages: list[dict[str, Any]]) -> list[str]:
    turns: list[str] = []
    for msg in messages or []:
        if msg.get("role") != "user":
            continue
        raw = _text(msg.get("content"))
        if _USER_MARKER in raw:
            raw = raw.split(_USER_MARKER, 1)[1]
        text = raw.strip()
        if text:
            turns.append(text)
    return turns


def _assistant_turns(messages: list[dict[str, Any]]) -> list[str]:
    return [_text(msg.get("content")).strip() for msg in messages or [] if msg.get("role") == "assistant"]


def bg_count_noun(count: int, singular: str, plural: str) -> str:
    n = abs(int(count))
    word = singular if n % 10 == 1 and n % 100 != 11 else plural
    return f"{count} {word}"


def _item_forms(noun: str) -> tuple[str, str]:
    folded = _fold(noun)
    table = {
        "договор": ("договор", "договора"),
        "договори": ("договор", "договора"),
        "договора": ("договор", "договора"),
        "документ": ("документ", "документа"),
        "документи": ("документ", "документа"),
        "документа": ("документ", "документа"),
        "файл": ("файл", "файла"),
        "файлове": ("файл", "файла"),
        "файла": ("файл", "файла"),
    }
    for key, forms in table.items():
        if folded.startswith(key[:5]) or folded == key:
            return forms
    stem = re.sub(r"(ите|ове|ища|та|ът|ят|а|я|и)$", "", folded) or folded
    return stem, stem + ("а" if not stem.endswith("а") else "")


# --------------------------------------------------------------------------- personal rules


def parse_personal_rules(blob: str) -> list[str]:
    """Personal rules in prompt order. LEARN injects newer items first."""
    found: list[str] = []
    seen: set[str] = set()

    def add(text: str) -> None:
        clean = _norm(text).strip(" -•")
        key = _fold(clean)
        if clean and key not in seen:
            seen.add(key)
            found.append(clean)

    for match in _PREFS_RE.finditer(blob or ""):
        raw = match.group(1).strip()
        parsed: Any = None
        try:
            parsed = json.loads(raw)
        except (TypeError, ValueError, json.JSONDecodeError):
            parsed = None
        if isinstance(parsed, list):
            for item in parsed:
                if isinstance(item, dict):
                    add(str(item.get("text") or item.get("rule") or item.get("title") or ""))
                else:
                    add(str(item))
        elif raw:
            for line in raw.splitlines():
                add(line)
    for line in (blob or "").splitlines():
        stripped = line.strip()
        if stripped.lower().startswith(("правило:", "rule:", "научено:", "лична инструкция:")):
            add(stripped.split(":", 1)[1])
    return found


def _distinctive_tokens(text: str) -> list[str]:
    tokens: list[str] = []
    for code in _CODE_RE.findall(text or ""):
        tokens.append(code)
    for word in re.findall(r"[A-Za-zА-Яа-яЁё0-9-]{4,}", text or ""):
        if _CODE_RE.fullmatch(word):
            continue
        folded = word.casefold()
        if folded in {
            "какво", "предпочита", "клиент", "клиентът", "тестовият", "оглед",
            "правило", "знаеш", "този", "тази", "когато", "винаги", "отговор",
        }:
            continue
        tokens.append(word)
    return tokens


def matching_personal_rules(question: str, rules: list[str]) -> list[str]:
    q = _fold(question)
    hits: list[str] = []
    for rule in rules:
        tokens = _distinctive_tokens(rule)
        codes = [tok for tok in tokens if _CODE_RE.fullmatch(tok)]
        if codes and any(_fold(code) in q for code in codes):
            hits.append(rule)
            continue
        overlap = [tok for tok in tokens if _fold(tok) in q]
        if len(overlap) >= 2 or (overlap and _RULE_QUESTION_RE.search(question)):
            hits.append(rule)
    return hits


def latest_matching_rule(question: str, rules: list[str]) -> str | None:
    hits = matching_personal_rules(question, rules)
    return hits[0] if hits else None


def is_personal_rule_recall(question: str, rules: list[str]) -> bool:
    if not question or not rules:
        return False
    if _EXPLICIT_CRM_RE.search(question):
        return False
    if not matching_personal_rules(question, rules):
        return False
    if _RULE_QUESTION_RE.search(question):
        return True
    codes = _CODE_RE.findall(question)
    return bool(codes) and any(_fold(code) in _fold(" ".join(rules)) for code in codes)


def answer_personal_rule(question: str, rules: list[str]) -> str | None:
    rule = latest_matching_rule(question, rules)
    if not rule:
        return None
    return rule[0].upper() + rule[1:] if rule else None


# --------------------------------------------------------------------------- conversation state (№09)


def _container_key(label: str, kind: str) -> str:
    return f"{_fold(label)}|{_fold(kind)[:4]}"


def parse_container_facts(text: str) -> list[dict[str, Any]]:
    facts: list[dict[str, Any]] = []
    pattern = re.compile(
        rf"(?P<label>{_COLOR_OR_NAME})\s+(?P<kind>{_CONTAINER_KIND})"
        rf"(?:\s+е\s+на\s+(?P<owner>[A-ZА-ЯЁ][A-Za-zА-Яа-яЁё'-]{{1,40}}))?"
        rf"(?:\s+и)?\s+има\s+(?P<count>\d+)\s+(?P<item>{_ITEM_NOUN})",
        re.I,
    )
    for match in pattern.finditer(text or ""):
        facts.append(
            {
                "label": match.group("label"),
                "kind": match.group("kind"),
                "owner": match.group("owner") or "",
                "count": int(match.group("count")),
                "item": match.group("item"),
            }
        )
    loose = re.compile(
        rf"(?P<label>{_COLOR_OR_NAME})\s+(?P<kind>{_CONTAINER_KIND}).{{0,40}}?"
        rf"(?:на\s+(?P<owner>[A-ZА-ЯЁ][A-Za-zА-Яа-яЁё'-]{{1,40}})).{{0,20}}?"
        rf"(?P<count>\d+)\s+(?P<item>{_ITEM_NOUN})",
        re.I,
    )
    if not facts:
        for match in loose.finditer(text or ""):
            facts.append(
                {
                    "label": match.group("label"),
                    "kind": match.group("kind"),
                    "owner": match.group("owner") or "",
                    "count": int(match.group("count")),
                    "item": match.group("item"),
                }
            )
    return facts


def parse_transfer(text: str) -> dict[str, Any] | None:
    pattern = re.compile(
        rf"(?:премест\w*|прехвърл\w*|сложих\w*|пренесох\w*|moved|transferr?ed)\s+"
        rf"(?P<count>\d+)\s+(?P<item>{_ITEM_NOUN})\s+"
        rf"(?:от|from)\s+(?:the\s+)?(?P<src>{_COLOR_OR_NAME})(?:\s+{_CONTAINER_KIND})?\s+"
        rf"(?:в|към|into|to)\s+(?:the\s+)?(?P<dst>{_COLOR_OR_NAME})",
        re.I,
    )
    match = pattern.search(text or "")
    if not match:
        return None
    return {
        "count": int(match.group("count")),
        "item": match.group("item"),
        "src": match.group("src"),
        "dst": match.group("dst"),
    }


def track_conversation_state(messages: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    state: dict[str, dict[str, Any]] = {}
    for turn in _user_turns(messages):
        for fact in parse_container_facts(turn):
            key = _fold(fact["label"])
            state[key] = dict(fact)
        transfer = parse_transfer(turn)
        if not transfer:
            continue
        src = _fold(transfer["src"])
        dst = _fold(transfer["dst"])
        src_row = next((row for key, row in state.items() if key.startswith(src[:4]) or src.startswith(key[:4])), None)
        dst_row = next((row for key, row in state.items() if key.startswith(dst[:4]) or dst.startswith(key[:4])), None)
        if src_row is None or dst_row is None:
            continue
        moved = int(transfer["count"])
        if src_row["count"] >= moved:
            src_row["count"] -= moved
            dst_row["count"] += moved
    return state


def _mentions_tracked_entity(question: str, state: dict[str, dict[str, Any]], history: str) -> bool:
    blob = _fold(question + " " + history)
    if not state:
        return bool(re.search(_CONTAINER_KIND, history or "", re.I) and re.search(_CONTAINER_KIND, question or "", re.I))
    for row in state.values():
        if _fold(row["label"])[:4] in _fold(question) or _fold(row["kind"])[:4] in _fold(question):
            return True
        if row.get("owner") and _fold(row["owner"]) in _fold(question):
            return True
        if _fold(row["item"])[:5] in _fold(question):
            return True
    return bool(re.search(_CONTAINER_KIND, blob, re.I))


def is_conversation_state_turn(messages: list[dict[str, Any]], question: str | None = None) -> bool:
    text = question if question is not None else extract_user_text(messages)
    if not text or _EXPLICIT_CRM_RE.search(text):
        return False
    history_users = _user_turns(messages)
    prior = " ".join(history_users[:-1] if history_users and history_users[-1] == text else history_users)
    state = track_conversation_state(messages)
    if _REMEMBER_TURN_RE.search(text) and (parse_container_facts(text) or _CONFIRM_ONLY_RE.search(text)):
        return True
    if parse_container_facts(text) and (_REMEMBER_TURN_RE.search(text) or _CONFIRM_ONLY_RE.search(text)):
        return True
    if parse_transfer(text) and (state or parse_container_facts(prior) or re.search(_CONTAINER_KIND, prior, re.I)):
        return True
    if state and (_STATE_QUERY_RE.search(text) or _mentions_tracked_entity(text, state, prior)):
        if re.search(rf"{_CONTAINER_KIND}|{_ITEM_NOUN}|двете|всяка|сега", text, re.I):
            return True
    if prior and parse_container_facts(prior) and (
        parse_transfer(text) or _STATE_QUERY_RE.search(text) or _CONFIRM_ONLY_RE.search(text)
    ):
        return True
    return False


def format_conversation_state(state: dict[str, dict[str, Any]]) -> str:
    parts: list[str] = []
    for row in state.values():
        singular, plural = _item_forms(str(row.get("item") or "договора"))
        count_text = bg_count_noun(int(row["count"]), singular, plural)
        label = str(row["label"])
        kind = str(row["kind"])
        title = f"{label[0].upper() + label[1:]} {kind}" if label else kind
        owner = str(row.get("owner") or "").strip()
        if owner:
            parts.append(f"{title} (на {owner}): {count_text}")
        else:
            parts.append(f"{title}: {count_text}")
    return "; ".join(parts) + ("." if parts else "")


def answer_conversation_state(messages: list[dict[str, Any]], question: str) -> str | None:
    if not is_conversation_state_turn(messages, question):
        return None
    state = track_conversation_state(messages)
    if _CONFIRM_ONLY_RE.search(question) or (
        _REMEMBER_TURN_RE.search(question) and parse_container_facts(question)
    ):
        if not state:
            facts = parse_container_facts(question)
            tmp = {_fold(item["label"]): item for item in facts}
            if tmp:
                return "Запомних за този разговор: " + format_conversation_state(tmp)
        return "Запомних за този разговор: " + format_conversation_state(state)
    if parse_transfer(question) and state:
        return "След преместването: " + format_conversation_state(state)
    if state and _STATE_QUERY_RE.search(question):
        return format_conversation_state(state)
    if state:
        return format_conversation_state(state)
    return None


# --------------------------------------------------------------------------- inline items (№11, №14)


def _after_colon(text: str) -> str:
    for sep in (":", "："):
        if sep in text:
            return text.split(sep, 1)[1].strip()
    return ""


def parse_inline_labeled_items(text: str) -> list[dict[str, str]]:
    payload = _after_colon(text) or text
    items: list[dict[str, str]] = []
    labels = _LABELED_ITEM_RE.findall(payload)
    chunks = _LABELED_ITEM_RE.split(payload)
    bodies = [chunk.strip(" ;,.") for chunk in chunks if chunk and not re.fullmatch(r"[A-Za-zА-Яа-яЁё]", chunk or "")]
    if labels and bodies:
        for idx, body in enumerate(bodies):
            if not body or not re.search(r"\d", body):
                continue
            body = re.sub(r"\s+и$", "", body, flags=re.I).strip(" ;,.")
            label = next((group for group in labels[idx] if group), "") if idx < len(labels) else ""
            items.append({"label": label, "text": body})
    if len(items) >= 2:
        return items
    # Fallback: split on " и " when both sides have a price.
    sides = re.split(r"\s+и\s+", payload)
    priced = [side.strip(" ;,.") for side in sides if _PRICE_RE.search(side)]
    if len(priced) >= 2:
        return [{"label": chr(ord("А") + i), "text": item} for i, item in enumerate(priced)]
    return items


def parse_inline_summary_fields(text: str) -> list[tuple[str, str]]:
    payload = _after_colon(text)
    if not payload:
        return []
    fields: list[tuple[str, str]] = []
    rooms = _ROOMS_RE.search(payload)
    if rooms:
        fields.append(("Тип", f"{rooms.group(1)}-стаен"))
    city = _CITY_RE.search(payload)
    if city:
        fields.append(("Град", city.group(1)))
    area = _AREA_RE.search(payload)
    if area:
        fields.append(("Площ", f"{_norm(area.group(1))} {area.group(2)}"))
    price = _PRICE_RE.search(payload)
    if price:
        fields.append(("Цена", f"{_norm(price.group(1))} {price.group(2)}"))
    if not fields:
        bits = [bit.strip() for bit in re.split(r"[,;]", payload) if bit.strip()]
        for idx, bit in enumerate(bits, start=1):
            fields.append((f"Параметър {idx}", bit))
    return fields


def is_inline_compare(question: str) -> bool:
    if not question or _EXPLICIT_CRM_RE.search(question):
        return False
    if _INLINE_COMPARE_RE.search(question) and (_after_colon(question) or parse_inline_labeled_items(question)):
        items = parse_inline_labeled_items(question)
        return len(items) >= 2 or bool(_PRICE_RE.search(question) and _after_colon(question))
    return False


def is_inline_summary(question: str) -> bool:
    if not question or _EXPLICIT_CRM_RE.search(question):
        return False
    if not _INLINE_SUMMARY_RE.search(question):
        return False
    payload = _after_colon(question)
    return bool(payload and (re.search(r"\d", payload) or len(payload) > 12))


def is_one_sentence_override(question: str) -> bool:
    return bool(question and _ONE_SENTENCE_RE.search(question))


def _price_first_line(item: dict[str, str]) -> str:
    text = item["text"]
    price = _PRICE_RE.search(text)
    rest = text
    if price:
        rest = (text[: price.start()] + text[price.end() :]).strip(" ,.-")
        price_text = f"{_norm(price.group(1))} {price.group(2)}"
        city = _CITY_RE.search(text)
        if city and (not rest or re.fullmatch(rf"(?:в|във)\s+{re.escape(city.group(1))}", rest, re.I)):
            prep = "във" if city.group(1).casefold()[:1] in "аеиоуъюя" else "в"
            detail = f"{prep} {city.group(1)}"
        else:
            detail = rest or text
        return f"- {price_text} — {detail}"
    return f"- {text}"


def compare_rule(rules: list[str]) -> str | None:
    for rule in rules:
        folded = _fold(rule)
        if "сравн" in folded or "имот" in folded or "два отделни реда" in folded or "тире" in folded:
            return rule
    return None


def summary_rule(rules: list[str]) -> str | None:
    for rule in rules:
        folded = _fold(rule)
        if "резюме" in folded or "markdown" in folded or "параметър" in folded or "таблица" in folded:
            return rule
    return None


def format_inline_compare(question: str, rules: list[str], *, one_sentence: bool = False) -> str | None:
    items = parse_inline_labeled_items(question)
    if len(items) < 2:
        return None
    if one_sentence:
        bits = [item["text"].rstrip(".") for item in items]
        if len(bits) == 2:
            left, right = bits
            left = left[0].upper() + left[1:] if left else left
            return f"{left}, а {right}."
        return "; ".join(bits) + "."
    rule = compare_rule(rules) or ""
    folded = _fold(rule)
    price_first = "първо" in folded and "цен" in folded
    two_lines = "два отделни реда" in folded or "тире" in folded or price_first
    if two_lines or price_first:
        lines = [_price_first_line(item) if price_first or two_lines else f"- {item['text']}" for item in items]
        return "\n".join(lines)
    return "\n".join(f"- {item['text']}" for item in items)


def format_inline_summary(question: str, rules: list[str]) -> str | None:
    fields = parse_inline_summary_fields(question)
    if not fields:
        return None
    rule = summary_rule(rules) or ""
    folded = _fold(rule)
    wants_table = (not rule) or ("таблица" in folded or "markdown" in folded or "параметър" in folded)
    if wants_table:
        lines = ["| Параметър | Стойност |", "| --- | --- |"]
        for key, value in fields:
            lines.append(f"| {key} | {value} |")
        return "\n".join(lines)
    return "; ".join(f"{key}: {value}" for key, value in fields)


def previous_inline_compare_question(messages: list[dict[str, Any]]) -> str | None:
    users = _user_turns(messages)
    for turn in reversed(users[:-1] if users else []):
        if is_inline_compare(turn):
            return turn
    return None


# --------------------------------------------------------------------------- cross-chat recall (№12)


def is_cross_chat_recall(question: str) -> bool:
    if not question:
        return False
    if _RECALL_CHAT_RE.search(question):
        return True
    return bool(_CODE_RE.search(question) and re.search(r"означава|какво\s+е|фигур", question, re.I))


def extract_marker_meaning(blob: str, code: str) -> str | None:
    if not blob or not code:
        return None
    patterns = [
        re.compile(
            rf"(?:код(?:ът)?\s+)?{re.escape(code)}\s+означава\s+(.+?)(?:\.|$)",
            re.I,
        ),
        re.compile(
            rf"{re.escape(code)}\s*[=:—-]\s*(.+?)(?:\.|$)",
            re.I,
        ),
        re.compile(
            rf"маркер[:\s]+(?:код\s+)?{re.escape(code)}\s+означава\s+(.+?)(?:\.|$)",
            re.I,
        ),
    ]
    for pattern in patterns:
        match = pattern.search(blob)
        if match:
            meaning = _norm(match.group(1)).strip(" .")
            meaning = re.split(r"(?:Запази|Само потвърди)", meaning, maxsplit=1)[0].strip(" .")
            if meaning:
                return meaning
    return None


def answer_cross_chat_recall(messages: list[dict[str, Any]], question: str) -> str | None:
    if not is_cross_chat_recall(question):
        return None
    codes = _CODE_RE.findall(question)
    blob = _history_blob(messages)
    for code in codes:
        meaning = extract_marker_meaning(blob, code)
        if meaning:
            # Faithful recall: never wrap a non-real-estate marker as a property.
            if not re.search(r"имот|апартамент|къщ", meaning, re.I):
                return f"Кодът {code} означава {meaning}."
            return f"Кодът {code} означава {meaning}."
    return None


def repair_cross_chat_answer(question: str, answer: str, messages: list[dict[str, Any]]) -> str:
    native = answer_cross_chat_recall(messages, question)
    if native:
        if re.search(r"имот", answer or "", re.I) and not re.search(r"имот", native, re.I):
            return native
        if native.split("означава", 1)[-1].strip(" .") not in (answer or ""):
            # Keep a faithful model answer if it already states the same meaning without inventing.
            meaning = native.split("означава", 1)[-1].strip(" .")
            if meaning and meaning in (answer or "") and not re.search(r"имотът", answer or "", re.I):
                return answer
            return native
    if is_cross_chat_recall(question) and re.search(r"имотът", answer or "", re.I):
        cleaned = re.sub(r"имотът\s+е\s+с\s+", "", answer, flags=re.I)
        cleaned = re.sub(r",?\s*че\s+имотът\s+", " ", cleaned, flags=re.I)
        return _norm(cleaned)
    return answer


# --------------------------------------------------------------------------- project scope (№13)


def project_context_block(
    project_id: str | None = None,
    project_name: str | None = None,
    project_rules: str | None = None,
) -> str:
    pid = str(project_id or "").strip()
    name = str(project_name or "").strip()
    rules = str(project_rules or "").strip()
    if not (pid or name or rules):
        return ""
    title = name or pid or "проект"
    lines = [
        f'<project_context id="{pid}" name="{name}">',
        f"АКТИВЕН ПРОЕКТ: „{title}“.",
        "Контекстът по-долу важи само за този проект. Не смесвай правила, факти или памет от други проекти или от общия чат.",
    ]
    if pid:
        lines.append(f"project_id: {pid}")
    if rules:
        lines.append("Правила на проекта:")
        lines.append(rules[:4000])
    lines.append(_PROJECT_CLOSE)
    return "\n".join(lines)


def strip_project_context(text: str) -> str:
    return _PROJECT_BLOCK_RE.sub("", text or "").strip()


def apply_project_scope(
    messages: list[dict[str, Any]],
    project_id: str | None = None,
    project_name: str | None = None,
    project_rules: str | None = None,
) -> list[dict[str, Any]]:
    """Inject only the requested project. Drop leftover project blocks from other scopes."""
    block = project_context_block(project_id, project_name, project_rules)
    out: list[dict[str, Any]] = []
    injected = False
    for idx, msg in enumerate(messages or []):
        row = dict(msg)
        content = _text(row.get("content"))
        if row.get("role") == "system":
            content = strip_project_context(content)
            if block and not injected:
                content = (content + "\n\n" + block).strip()
                injected = True
            row["content"] = content
        out.append(row)
    if block and not injected:
        out.insert(0, {"role": "system", "content": block})
    return out


def project_scope_leaks(messages: list[dict[str, Any]], project_id: str | None) -> bool:
    blob = _system_text(messages)
    blocks = _PROJECT_BLOCK_RE.findall(blob)
    if not project_id:
        return bool(blocks)
    wanted = str(project_id)
    for block in blocks:
        if f'id="{wanted}"' not in block and f"project_id: {wanted}" not in block:
            return True
    return False


# --------------------------------------------------------------------------- routing + prompt


def skip_crm_tools(messages: list[dict[str, Any]], question: str | None = None) -> bool:
    """True when this turn must stay conversational and must not call CRM tools."""
    text = question if question is not None else extract_user_text(messages)
    if not text:
        return False
    if _EXPLICIT_CRM_RE.search(text):
        return False
    rules = parse_personal_rules(_history_blob(messages))
    if is_conversation_state_turn(messages, text):
        return True
    if is_personal_rule_recall(text, rules):
        return True
    if is_inline_compare(text) or is_inline_summary(text):
        return True
    if is_one_sentence_override(text) and previous_inline_compare_question(messages):
        return True
    if is_cross_chat_recall(text):
        return True
    if _PROJECT_BLOCK_RE.search(_system_text(messages)) and re.search(
        r"правил\w*\s+на\s+проекта|в\s+този\s+проект|project", text, re.I
    ):
        return True
    return False


def module2_prompt_directive(messages: list[dict[str, Any]], question: str | None = None) -> str | None:
    text = question if question is not None else extract_user_text(messages)
    if not text:
        return None
    rules = parse_personal_rules(_history_blob(messages))
    parts: list[str] = []
    if is_conversation_state_turn(messages, text):
        state = track_conversation_state(messages)
        snapshot = format_conversation_state(state) if state else ""
        parts.append(
            "МОДУЛ 2 — КОНТЕКСТ НА РАЗГОВОРА: Работи с хипотетичното състояние от текущия разговор "
            "(папки, кутии, кошници, бройки). Не викай CRM инструменти и не питай за липсващи подробности, "
            "ако числата вече са дадени. Сметни преместванията точно."
            + (f" Текущо състояние: {snapshot}" if snapshot else "")
        )
    if is_personal_rule_recall(text, rules):
        latest = latest_matching_rule(text, rules) or ""
        parts.append(
            "МОДУЛ 2 — ЛИЧНИ ПРАВИЛА: Отговори директно от запазените лични правила в системния текст. "
            "Не викай clients.get / clients.search. Ако има няколко правила за същия обект, ползвай най-новото."
            + (f" Най-новото съвпадащо правило: {latest}" if latest else "")
        )
    if is_inline_compare(text) or (is_one_sentence_override(text) and previous_inline_compare_question(messages)):
        rule = compare_rule(rules)
        parts.append(
            "МОДУЛ 2 — ВГРАДЕНИ ОБЕКТИ: Потребителят е дал конкретните обекти в самото съобщение. "
            "Не викай properties.search. Сравни само подадените данни."
            + (f" Спазвай личното правило: {rule}" if rule else "")
            + (" Изключението за този отговор: само едно изречение." if is_one_sentence_override(text) else "")
        )
    if is_inline_summary(text):
        rule = summary_rule(rules)
        parts.append(
            "МОДУЛ 2 — РЕЗЮМЕ НА ПОДАДЕН ОБЕКТ: Данните са след двоеточието в съобщението. "
            "Не търси обекта в CRM и не казвай, че нямаш достъп."
            + (f" Спазвай личната инструкция: {rule}" if rule else "")
        )
    if is_cross_chat_recall(text):
        parts.append(
            "МОДУЛ 2 — ПРЕДИШЕН РАЗГОВОР: Предай буквално какво е казано за маркера/кода. "
            "Не добавяй рамка за имоти („имотът“) към факти, които не са за имот."
        )
    if rules and not parts:
        parts.append(
            "МОДУЛ 2 — Личните правила и инструкции в системния текст са задължителни за формата на отговора, "
            "освен ако потребителят изрично поиска изключение за текущия отговор."
        )
    return "\n".join(parts) if parts else None


def direct_module2_answer(messages: list[dict[str, Any]], question: str | None = None) -> str | None:
    """Deterministic Module 2 answers that must not go through CRM tools or a guess."""
    text = question if question is not None else extract_user_text(messages)
    if not text:
        return None
    blob = _history_blob(messages)
    rules = parse_personal_rules(blob)

    state_answer = answer_conversation_state(messages, text)
    if state_answer:
        return state_answer

    if is_personal_rule_recall(text, rules):
        ruled = answer_personal_rule(text, rules)
        if ruled:
            return ruled

    if is_one_sentence_override(text):
        previous = previous_inline_compare_question(messages)
        if previous:
            formatted = format_inline_compare(previous, rules, one_sentence=True)
            if formatted:
                return formatted

    if is_inline_compare(text):
        formatted = format_inline_compare(text, rules, one_sentence=is_one_sentence_override(text))
        if formatted:
            return formatted

    if is_inline_summary(text):
        formatted = format_inline_summary(text, rules)
        if formatted:
            return formatted

    recall = answer_cross_chat_recall(messages, text)
    if recall:
        return recall

    return None


def preserve_persistent_context(original_system: str, compacted_system: str) -> str:
    """Keep personal rules, memory snippets and project scope after conversational compaction."""
    kept: list[str] = []
    seen: set[str] = set()
    for match in _MEMORY_KEEP_RE.finditer(original_system or ""):
        block = match.group(0).strip()
        key = _fold(block)[:180]
        if block and key not in seen and block not in (compacted_system or ""):
            seen.add(key)
            kept.append(block)
    if not kept:
        return compacted_system
    return (compacted_system.rstrip() + "\n\n" + "\n\n".join(kept)).strip()


def repair_module2_answer(messages: list[dict[str, Any]], question: str, answer: str) -> str:
    text = question or extract_user_text(messages)
    native = direct_module2_answer(messages, text)
    if native and (
        is_conversation_state_turn(messages, text)
        or is_personal_rule_recall(text, parse_personal_rules(_history_blob(messages)))
        or is_inline_compare(text)
        or is_inline_summary(text)
        or is_one_sentence_override(text)
        or is_cross_chat_recall(text)
    ):
        return native
    return repair_cross_chat_answer(text, answer, messages)
