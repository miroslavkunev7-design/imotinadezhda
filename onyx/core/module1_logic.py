"""Module 1 — general intelligence and logic helpers for the site chat.

Deterministic solvers and verification for strict formatting, exact-sum pack
minimization, transitive ordering, and simplification with certainty checks.
Nothing here is tied to a single live prompt: parsers read the user's wording.
"""

from __future__ import annotations

import re
from functools import reduce
from itertools import combinations
from math import gcd
from typing import Any, Iterable

# --------------------------------------------------------------------------- shared text helpers

_QUOTE_RE = re.compile(
    r"[„\"«“](.+?)[”\"»“]"
    r"|'([^']+)'"
    r"|‘([^’]+)’",
    re.DOTALL,
)
_NAME = r"[A-ZА-ЯЁ][A-Za-zА-Яа-яЁё'-]{1,40}"


def _norm(text: str) -> str:
    return " ".join((text or "").replace("\u00a0", " ").split())


def _fold(text: str) -> str:
    return _norm(text).casefold()


def quoted_spans(text: str) -> list[str]:
    found: list[str] = []
    for match in _QUOTE_RE.finditer(text or ""):
        span = next((group for group in match.groups() if group), "")
        span = span.strip()
        if span:
            found.append(span)
    return found


def _letters(token: str) -> str:
    return "".join(ch for ch in token if ch.isalpha())


def _is_all_lower(token: str) -> bool:
    letters = _letters(token)
    return bool(letters) and letters == letters.lower() and letters != letters.upper()


def _is_all_upper(token: str) -> bool:
    letters = _letters(token)
    return bool(letters) and letters == letters.upper() and letters != letters.lower()


def _is_capitalized(token: str) -> bool:
    letters = _letters(token)
    if len(letters) < 2:
        return bool(letters) and letters[0].isupper() and letters[0] != letters[0].lower()
    return letters[0].isupper() and letters[1:] == letters[1:].lower() and letters[0] != letters[0].lower()


# --------------------------------------------------------------------------- A. strict instruction filter


_STRICT_ONLY_RE = re.compile(
    r"(?:само\s+с|only(?:\s+with)?|answer\s+(?:now\s+)?(?:with\s+)?only|отговори(?:\s+\w+){0,4}\s+само)",
    re.I,
)
_LOWER_RE = re.compile(
    r"(?:малки(?:те)?\s+букви|изцяло\s+малки|lowercase|all[- ]lowercase|small\s+letters)",
    re.I,
)
_UPPER_RE = re.compile(
    r"(?:главни(?:те)?\s+букви|големи(?:те)?\s+букви|изцяло\s+главни|uppercase|all[- ]caps|capital\s+letters)",
    re.I,
)
_CAPITALIZED_RE = re.compile(
    r"(?:главна\s+буква|започва(?:т|щи)?\s+с\s+главна|capitali[sz]ed|title[- ]case)",
    re.I,
)
_NO_SPACE_RE = re.compile(r"(?:без\s+интервал|without\s+spaces?|no\s+spaces?)", re.I)
_WITH_SPACE_RE = re.compile(r"(?:с\s+интервал|with\s+spaces?)", re.I)


def _requested_property(question: str) -> str | None:
    if _LOWER_RE.search(question):
        return "lower"
    if _CAPITALIZED_RE.search(question) and not _UPPER_RE.search(question):
        return "capitalized"
    if _UPPER_RE.search(question):
        return "upper"
    if _CAPITALIZED_RE.search(question):
        return "capitalized"
    return None


def _instruction_without_quotes(question: str) -> str:
    text = question
    for span in quoted_spans(question):
        text = text.replace(span, " ")
    return text


def _requested_separator(question: str) -> tuple[str, bool | None]:
    instruction = _instruction_without_quotes(question)
    folded = _fold(instruction)
    spaces: bool | None
    if _NO_SPACE_RE.search(instruction):
        spaces = False
    elif _WITH_SPACE_RE.search(instruction):
        spaces = True
    else:
        spaces = None
    if re.search(r"наклонен\w*\s+черт|slash|forward\s+slash", folded):
        return "/", spaces
    if re.search(r"точк\w*\s+и\s+запет|semicolon", folded):
        return ";", True if spaces is None else spaces
    if re.search(r"запет|comma", folded):
        return ",", True if spaces is None else spaces
    if re.search(r"тире|dash|hyphen", folded):
        return "-", True if spaces is None else spaces
    if re.search(r"(?<!\w)/(?!\w)", instruction):
        return "/", spaces
    if ";" in instruction:
        return ";", True if spaces is None else spaces
    if "," in instruction:
        return ",", True if spaces is None else spaces
    if re.search(r"интервал|space", folded) and "без интервал" not in folded:
        return " ", True
    return "/", False if spaces is None else spaces


def _split_quoted_items(blob: str) -> list[str]:
    text = blob.strip()
    if not text:
        return []
    if re.search(r"[,;|/]", text):
        parts = re.split(r"\s*[,;|/]\s*", text)
    elif " – " in text or " — " in text or " - " in text:
        parts = re.split(r"\s+[–—-]\s+", text)
    else:
        parts = text.split()
    return [part.strip(" \t\"'„“”«»") for part in parts if part.strip(" \t\"'„“”«»")]


def _keep_item(item: str, prop: str) -> bool:
    token = item.strip()
    if not token:
        return False
    if prop == "lower":
        return _is_all_lower(token)
    if prop == "upper":
        return _is_all_upper(token)
    if prop == "capitalized":
        return _is_capitalized(token)
    return False


def parse_strict_instruction(question: str) -> dict[str, Any] | None:
    text = _norm(question)
    if not text or not quoted_spans(text):
        return None
    prop = _requested_property(text)
    if prop is None:
        return None
    if not (_STRICT_ONLY_RE.search(text) or re.search(r"\bсамо\b|\bonly\b", text, re.I)):
        return None
    items = _split_quoted_items(quoted_spans(text)[0])
    if len(items) < 2:
        return None
    separator, spaces = _requested_separator(text)
    return {"items": items, "property": prop, "separator": separator, "spaces": spaces}


def format_strict_instruction(question: str) -> str | None:
    parsed = parse_strict_instruction(question)
    if parsed is None:
        return None
    kept = [item for item in parsed["items"] if _keep_item(item, parsed["property"])]
    sep = parsed["separator"]
    spaces = parsed["spaces"]
    if sep == " ":
        joiner = " "
    elif spaces is False:
        joiner = sep
    elif spaces is True:
        joiner = f" {sep} " if sep != "," else ", "
        if sep == ",":
            joiner = ", "
        elif sep == ";":
            joiner = "; "
        elif sep == "-":
            joiner = " - "
        elif sep == "/":
            joiner = " / "
    else:
        joiner = sep if sep == "/" else (f"{sep} " if sep in {",", ";"} else sep)
        if sep == "-":
            joiner = "-"
    return joiner.join(kept)


# --------------------------------------------------------------------------- B. exact-sum pack minimization


_EXACT_N_RE = re.compile(
    r"(?:точно|exactly|exactly\s+need|need\s+exactly)\s+(\d+)"
    r"|(\d+)\s+(?:броя|брой|items?|pieces?)",
    re.I,
)
_MIN_COUNT_RE = re.compile(
    r"най[- ]малк|минималн|колкото\s+се\s+може\s+по[- ]малко|"
    r"fewest|smallest\s+(?:number|amount)|minimum\s+(?:number|amount)|least\s+(?:number|amount)",
    re.I,
)
_SIZE_RE = re.compile(r"(?:по|of|x|×)\s*(\d+)", re.I)
_OR_SIZES_RE = re.compile(
    r"(\d+)\s*(?:,|или|or|/)\s*(\d+)(?:\s*(?:,|или|or|/)\s*(\d+))?(?:\s*(?:,|или|or|/)\s*(\d+))?",
    re.I,
)

_CONTAINER_FORMS: dict[str, tuple[str, str]] = {
    "плик": ("плик", "плика"),
    "плика": ("плик", "плика"),
    "пликове": ("плик", "плика"),
    "пликът": ("плик", "плика"),
    "пакет": ("пакет", "пакета"),
    "пакета": ("пакет", "пакета"),
    "пакети": ("пакет", "пакета"),
    "пакетът": ("пакет", "пакета"),
    "чувал": ("чувал", "чувала"),
    "чувала": ("чувал", "чувала"),
    "чували": ("чувал", "чувала"),
    "кашон": ("кашон", "кашона"),
    "кашона": ("кашон", "кашона"),
    "кашони": ("кашон", "кашона"),
    "буркан": ("буркан", "буркана"),
    "буркана": ("буркан", "буркана"),
    "буркани": ("буркан", "буркана"),
    "кутия": ("кутия", "кутии"),
    "кутии": ("кутия", "кутии"),
    "кутията": ("кутия", "кутии"),
    "торба": ("торба", "торби"),
    "торби": ("торба", "торби"),
    "торбичка": ("торбичка", "торбички"),
    "торбички": ("торбичка", "торбички"),
    "бутилка": ("бутилка", "бутилки"),
    "бутилки": ("бутилка", "бутилки"),
    "bag": ("bag", "bags"),
    "bags": ("bag", "bags"),
    "box": ("box", "boxes"),
    "boxes": ("box", "boxes"),
    "pack": ("pack", "packs"),
    "packs": ("pack", "packs"),
    "container": ("container", "containers"),
    "containers": ("container", "containers"),
}


def bg_count_noun(n: int, singular: str, plural: str) -> str:
    """Bulgarian 1 / 21 / 31 take the singular; every other count takes the plural form."""
    if n % 10 == 1 and n % 100 != 11:
        return f"{n} {singular}"
    return f"{n} {plural}"


def _container_forms(question: str) -> tuple[str, str]:
    folded = _fold(question)
    for raw, forms in _CONTAINER_FORMS.items():
        if re.search(rf"\b{re.escape(raw)}\b", folded):
            return forms
    match = re.search(r"най[- ]малкия(?:т)?\s+брой\s+([A-Za-zА-Яа-яЁё]+)", question, re.I)
    if match:
        word = match.group(1)
        lower = word.casefold()
        if lower in _CONTAINER_FORMS:
            return _CONTAINER_FORMS[lower]
        if lower.endswith(("а", "я")):
            return word, word[:-1] + ("и" if lower.endswith("а") else "и")
        return word, word + "а"
    return "плик", "плика"


def _item_noun(question: str) -> str:
    match = re.search(
        r"точно\s+\d+\s+([A-Za-zА-Яа-яЁё]+)|exactly\s+\d+\s+([A-Za-zА-Яа-яЁё]+)",
        question,
        re.I,
    )
    if not match:
        return "бройки"
    return next(group for group in match.groups() if group)


def parse_pack_problem(question: str) -> dict[str, Any] | None:
    text = _norm(question)
    if not text or not _MIN_COUNT_RE.search(text):
        return None
    target_match = re.search(r"(?:точно|exactly)\s+(\d+)", text, re.I)
    if not target_match:
        target_match = _EXACT_N_RE.search(text)
    if not target_match:
        return None
    target = int(next(group for group in target_match.groups() if group))
    sizes = [int(value) for value in _SIZE_RE.findall(text)]
    if len(sizes) < 2:
        or_match = _OR_SIZES_RE.search(text)
        if or_match:
            sizes = [int(value) for value in or_match.groups() if value]
    sizes = sorted({size for size in sizes if size > 0}, reverse=True)
    if target <= 0 or len(sizes) < 2:
        return None
    singular, plural = _container_forms(text)
    return {
        "target": target,
        "sizes": sizes,
        "singular": singular,
        "plural": plural,
        "item": _item_noun(text),
    }


def _min_pack_solutions(target: int, sizes: list[int]) -> tuple[int | None, list[tuple[int, ...]]]:
    """Unbounded min-count combinations. Returns (min_count or None, list of count tuples aligned with sizes)."""
    ordered = list(sizes)
    best: int | None = None
    found: list[tuple[int, ...]] = []

    def walk(index: int, remaining: int, counts: list[int], used: int) -> None:
        nonlocal best
        if best is not None and used > best:
            return
        if index == len(ordered) - 1:
            size = ordered[index]
            if remaining % size:
                return
            take = remaining // size
            total = used + take
            if best is None or total < best:
                best = total
                found.clear()
                found.append(tuple(counts + [take]))
            elif total == best:
                found.append(tuple(counts + [take]))
            return
        size = ordered[index]
        max_take = remaining // size
        for take in range(max_take + 1):
            walk(index + 1, remaining - take * size, counts + [take], used + take)

    walk(0, target, [], 0)
    return best, found


def _combination_sum(sizes: list[int], counts: tuple[int, ...]) -> int:
    return sum(size * count for size, count in zip(sizes, counts, strict=True))


def _format_combination(sizes: list[int], counts: tuple[int, ...], singular: str, plural: str) -> str:
    parts: list[str] = []
    for size, count in zip(sizes, counts, strict=True):
        if count <= 0:
            continue
        noun = bg_count_noun(count, singular, plural)
        parts.append(f"{noun} по {size}")
    if not parts:
        return bg_count_noun(0, singular, plural)
    if len(parts) == 1:
        return parts[0]
    return ", ".join(parts[:-1]) + " и " + parts[-1]


def _sum_expression(sizes: list[int], counts: tuple[int, ...]) -> str:
    bits = [f"{count} × {size}" for size, count in zip(sizes, counts, strict=True) if count]
    total = _combination_sum(sizes, counts)
    return " + ".join(bits) + f" = {total}"


def _impossible_reason(target: int, sizes: list[int]) -> str:
    divisor = reduce(gcd, sizes)
    if target % divisor:
        return (
            f"Всяка опаковка е кратна на {divisor}, а {target} не се дели на {divisor}, "
            f"затова точна комбинация няма."
        )
    return f"Няма неотрицателни цели бройки, които да дадат точно {target} с размери {', '.join(map(str, sizes))}."


def _fewer_impossible_proof(target: int, sizes: list[int], min_count: int, singular: str, plural: str) -> str:
    if min_count <= 0:
        return ""
    fewer = min_count - 1
    if fewer == 0:
        return f"Нулата {plural} дава сбор 0, а не {target}."
    largest = max(sizes)
    max_sum = fewer * largest
    noun = bg_count_noun(fewer, singular, plural)
    if max_sum < target:
        return (
            f"С {noun} дори най-големият размер дава най-много {fewer} × {largest} = {max_sum}, "
            f"което е по-малко от {target}."
        )
    reachable: set[int] = {0}
    for _ in range(fewer):
        reachable = {current + size for current in reachable for size in sizes}
    nearby = sorted(value for value in reachable if abs(value - target) <= largest or value == max(reachable))
    shown = ", ".join(str(value) for value in nearby[:8]) or ", ".join(str(value) for value in sorted(reachable)[:8])
    return (
        f"С {noun} възможните точни сборове са например {shown}; {target} не е сред "
        f"възможните сборове с {noun}."
    )


def solve_pack_problem(question: str) -> str | None:
    parsed = parse_pack_problem(question)
    if parsed is None:
        return None
    target: int = parsed["target"]
    sizes: list[int] = parsed["sizes"]
    singular: str = parsed["singular"]
    plural: str = parsed["plural"]
    min_count, solutions = _min_pack_solutions(target, sizes)
    if min_count is None or not solutions:
        return (
            f"Няма комбинация, която да даде точно {target}. "
            + _impossible_reason(target, sizes)
        )
    unique = len(solutions) == 1
    lines: list[str] = []
    count_phrase = bg_count_noun(min_count, singular, plural)
    if unique:
        counts = solutions[0]
        lines.append(f"Най-малкият брой е {count_phrase}.")
        lines.append(
            f"Една точна комбинация е {_format_combination(sizes, counts, singular, plural)}: "
            f"{_sum_expression(sizes, counts)}."
        )
    else:
        lines.append(f"Най-малкият брой е {count_phrase}. Има повече от една такава комбинация:")
        for counts in solutions:
            lines.append(
                f"- {_format_combination(sizes, counts, singular, plural)}: {_sum_expression(sizes, counts)}."
            )
    proof = _fewer_impossible_proof(target, sizes, min_count, singular, plural)
    if proof:
        lines.append(proof)
    answer = " ".join(lines)
    if "пликона" in answer.casefold():
        answer = re.sub(r"пликона", "плика", answer, flags=re.I)
    return answer


# --------------------------------------------------------------------------- C. transitive ordering


_BEFORE_WORDS = r"пред|преди|before|in\s+front\s+of"
_AFTER_WORDS = r"след|зад|after|behind"
_REL_RE = re.compile(
    rf"\b({_NAME})\s+(?:е\s+|is\s+|stands\s+|стои\s+)?"
    rf"({_BEFORE_WORDS}|{_AFTER_WORDS})\s+"
    rf"({_NAME})\b",
    re.I,
)
_LAST_Q_RE = re.compile(r"последен|последна|последно|last\b", re.I)
_FIRST_Q_RE = re.compile(r"\bпърви|\bпърва|\bпърво|\bfirst\b", re.I)
_CLEAR_Q_RE = re.compile(r"ясно\s+ли\s+е|кой\s+е|who\s+is|which.+(?:first|last)|дали\s+е\s+ясно", re.I)


def _canonical_name(name: str) -> str:
    text = name.strip()
    if not text:
        return text
    return text[0].upper() + text[1:]


def parse_ordering_problem(question: str) -> dict[str, Any] | None:
    text = _norm(question)
    if not text:
        return None
    relations: list[tuple[str, str]] = []
    names: list[str] = []

    def add_name(name: str) -> str:
        canon = _canonical_name(name)
        if canon not in names:
            names.append(canon)
        return canon

    for match in _REL_RE.finditer(text):
        left = add_name(match.group(1))
        rel = _fold(match.group(2))
        right = add_name(match.group(3))
        if re.fullmatch(_AFTER_WORDS, rel, flags=re.I):
            relations.append((right, left))  # left after right => right before left
        else:
            relations.append((left, right))
    if len(relations) < 1 or len(names) < 2:
        return None
    wants_last = bool(_LAST_Q_RE.search(text))
    wants_first = bool(_FIRST_Q_RE.search(text))
    if not (wants_last or wants_first or _CLEAR_Q_RE.search(text)):
        return None
    if not (wants_last or wants_first):
        wants_last = True
    return {
        "names": names,
        "relations": relations,
        "ask_last": wants_last,
        "ask_first": wants_first,
    }


def _topological_orders(names: list[str], relations: list[tuple[str, str]]) -> list[list[str]]:
    succ: dict[str, set[str]] = {name: set() for name in names}
    pred_count: dict[str, int] = {name: 0 for name in names}
    for left, right in relations:
        if left not in succ or right not in succ or right in succ[left]:
            continue
        succ[left].add(right)
        pred_count[right] += 1
    orders: list[list[str]] = []

    def walk(remaining: set[str], built: list[str], degrees: dict[str, int]) -> None:
        if not remaining:
            orders.append(list(built))
            return
        ready = [name for name in names if name in remaining and degrees[name] == 0]
        for name in ready:
            nxt = dict(degrees)
            for child in succ[name]:
                nxt[child] -= 1
            built.append(name)
            remaining.remove(name)
            walk(remaining, built, nxt)
            remaining.add(name)
            built.pop()

    walk(set(names), [], dict(pred_count))
    return orders


def _order_text(order: Iterable[str]) -> str:
    return " – ".join(order)


def _feminine_name(name: str) -> bool:
    last = name[-1:].casefold()
    if last in {"а", "я"}:
        return True
    # Short names ending in -и (Ани, Ели) are feminine; longer ones such as Георги stay masculine.
    return last == "и" and len(name) <= 4


def _gendered_role(name: str, role: str) -> str:
    feminine = _feminine_name(name)
    if role == "last":
        return "последна" if feminine else "последен"
    return "първа" if feminine else "първи"


def _incomparable_pairs(names: list[str], orders: list[list[str]]) -> list[tuple[str, str]]:
    pairs: list[tuple[str, str]] = []
    for left, right in combinations(names, 2):
        before = 0
        after = 0
        for order in orders:
            if order.index(left) < order.index(right):
                before += 1
            else:
                after += 1
        if before and after:
            pairs.append((left, right))
    return pairs


def _position_answer(orders: list[list[str]], names: list[str], *, last: bool) -> str:
    chosen = [order[-1] if last else order[0] for order in orders]
    unique = set(chosen)
    role_word = "последен" if last else "първи"
    listed = " и ".join(_order_text(order) for order in orders)
    if len(unique) == 1:
        name = next(iter(unique))
        role = _gendered_role(name, "last" if last else "first")
        chain = _order_text(orders[0]) if len(orders) == 1 else listed
        extra = f" Подредбата е {chain}." if len(orders) == 1 else f" Възможните подредби са {listed}."
        return f"Да, ясно е — {name} е {role}.{extra}"
    loose = _incomparable_pairs(names, orders)
    if last:
        candidates = []
        for name in names:
            if any(order[-1] == name for order in orders):
                candidates.append(name)
    else:
        candidates = []
        for name in names:
            if any(order[0] == name for order in orders):
                candidates.append(name)
    who = " и ".join(candidates) if candidates else "повече от един човек"
    bits = [f"Не е ясно кой е {role_word}."]
    if loose:
        named = " и ".join(f"{a} и {b}" for a, b in loose)
        bits.append(f"Между {named} няма казана подредба.")
    bits.append(f"Като {role_word} могат да бъдат {who}.")
    bits.append(f"Възможните подредби са {listed}.")
    return " ".join(bits)


def solve_ordering_problem(question: str) -> str | None:
    parsed = parse_ordering_problem(question)
    if parsed is None:
        return None
    names: list[str] = parsed["names"]
    if len(names) > 8:
        return None
    orders = _topological_orders(names, parsed["relations"])
    if not orders:
        return "Няма валидна подредба: условията си противоречат."
    parts: list[str] = []
    if parsed["ask_first"]:
        parts.append(_position_answer(orders, names, last=False))
    if parsed["ask_last"]:
        parts.append(_position_answer(orders, names, last=True))
    return " ".join(parts)


# --------------------------------------------------------------------------- D. simplification + certainty


_SIMPLIFY_RE = re.compile(
    r"кажи\s+по[- ]просто|обясни\s+по[- ]просто|преформулирай|кажи\s+го\s+по[- ]просто|"
    r"say\s+(?:it\s+)?(?:more\s+)?simpl|rephrase|in\s+simpler",
    re.I,
)
_CERTAINTY_Q_RE = re.compile(
    r"сигурно\s+ли\s+е|означава\s+ли\s+със\s+сигурност|задължително\s+ли\s+е|"
    r"със\s+сигурност\s+ли|дали\s+е\s+сигурно|is\s+it\s+(?:certain|sure)|does\s+it\s+mean\s+for\s+sure",
    re.I,
)
_POSSIBILITY_SRC_RE = re.compile(
    r"не\s+е\s+изключено|не\s+е\s+невъзможно|не\s+е\s+изключена|"
    r"възможно\s+е|може\s+би|може\s+да|вероятно|по\s+всяка\s+вероятност|"
    r"it\s+is\s+possible|might|may\s+be|perhaps|maybe|not\s+impossible|not\s+ruled\s+out",
    re.I,
)
_CERTAINTY_SRC_RE = re.compile(
    r"със\s+сигурност|задължително|непременно|сигурно\s+е|няма\s+съмнение|"
    r"certainly|definitely|must\s+be|for\s+sure",
    re.I,
)
_CERTAINTY_ANSWER_RE = re.compile(
    r"не\s+е\s+сигурно|не\s+означава\s+със\s+сигурност|не\s+е\s+задължително|"
    r"само\s+възможно|само,\s+че\s+е\s+възможно|възможно,\s+но\s+не|"
    r"да,\s+сигурно|да,\s+означава\s+със\s+сигурност|"
    r"not\s+certain|only\s+possible|not\s+necessarily|yes,\s+it\s+is\s+certain",
    re.I,
)


def is_simplify_certainty_request(question: str) -> bool:
    text = _norm(question)
    return bool(text and _SIMPLIFY_RE.search(text) and _CERTAINTY_Q_RE.search(text) and quoted_spans(text))


def simplify_certainty_directive(question: str) -> str:
    quoted = quoted_spans(question)
    original = quoted[0] if quoted else ""
    return (
        "ЗАДАЧА ЗА ЕЗИК И ЛОГИКА:\n"
        "1) Кажи СЪЩАТА мисъл с по-прости, естествени български думи. "
        "НЕ повтаряй оригиналната цитирана фраза дословно"
        + (f" („{original}“)" if original else "")
        + ".\n"
        "2) Отговори ПРЯКО на въпроса за сигурност: разграничи възможност от сигурност. "
        "Ако фразата казва само, че нещо е възможно, кажи ясно, че НЕ е сигурно.\n"
        "Дай и двете части. Без инструменти и без излишни уводи."
    )


def _strip_epistemic(phrase: str) -> str:
    text = _norm(phrase).strip(" .!?")
    patterns = [
        r"^не\s+е\s+изключено(?:\s*,)?(?:\s+че)?\s+",
        r"^не\s+е\s+невъзможно(?:\s*,)?(?:\s+че)?\s+",
        r"^възможно\s+е(?:\s*,)?(?:\s+че)?\s+",
        r"^може\s+би\s+",
        r"^вероятно\s+",
        r"^it\s+is\s+possible\s+(?:that\s+)?",
        r"^maybe\s+",
        r"^perhaps\s+",
        r"^not\s+ruled\s+out\s+(?:that\s+)?",
        r"^със\s+сигурност\s+",
        r"^сигурно\s+(?:е\s+)?(?:че\s+)?",
        r"^задължително\s+",
    ]
    folded_start = text
    for pattern in patterns:
        updated = re.sub(pattern, "", folded_start, count=1, flags=re.I)
        if updated != folded_start:
            return updated.strip(" .!?")
    return text


def _simpler_paraphrase(phrase: str) -> str:
    core = _strip_epistemic(phrase)
    folded = _fold(phrase)
    ended = core if core.endswith((".", "!", "?")) else (core + "." if core else "")
    if _CERTAINTY_SRC_RE.search(phrase) and not _POSSIBILITY_SRC_RE.search(phrase):
        if core and _fold(core) != folded:
            return ended[0].upper() + ended[1:]
        return f"Това е сигурно: {core}."
    if core:
        if re.match(r"да\s+", core, re.I):
            return "Може " + ended[0].lower() + ended[1:]
        # Keep the clause intact so verb agreement stays grammatical.
        return "По-просто: възможно е следното — " + ended[0].lower() + ended[1:]
    return "Това е само възможност."


def fallback_simplify_certainty(question: str) -> str | None:
    if not is_simplify_certainty_request(question):
        return None
    original = quoted_spans(question)[0]
    paraphrase = _simpler_paraphrase(original)
    if _fold(paraphrase).strip(" .!?") == _fold(original).strip(" .!?"):
        paraphrase = "Казано по-просто: " + _strip_epistemic(original)
        if _fold(paraphrase).strip(" .!?") == _fold(original).strip(" .!?"):
            paraphrase = "С по-прости думи: става дума за възможност, не за сигурно твърдение."
    if _CERTAINTY_SRC_RE.search(original) and not _POSSIBILITY_SRC_RE.search(original):
        certainty = "Да, според тази формулировка твърдението е представено като сигурно."
    else:
        certainty = (
            "Не, не е сигурно. Фразата казва само, че това е възможно, "
            "а възможността не означава сигурност."
        )
    return f"{paraphrase} {certainty}"


def simplify_certainty_ok(question: str, answer: str) -> bool:
    if not is_simplify_certainty_request(question):
        return True
    text = _norm(answer)
    if not text:
        return False
    original = quoted_spans(question)[0]
    folded_answer = _fold(text).strip(" .!?\"„“”«»")
    folded_original = _fold(original).strip(" .!?\"„“”«»")
    if folded_answer == folded_original:
        return False
    if folded_original and folded_original in folded_answer and not _CERTAINTY_ANSWER_RE.search(text):
        # Echo plus no certainty verdict is not enough.
        simpler = _fold(_simpler_paraphrase(original)).strip(" .!?")
        if simpler not in folded_answer:
            return False
    if not _CERTAINTY_ANSWER_RE.search(text) and not re.search(r"сигурн|възможн|certain|possible", text, re.I):
        return False
    if not _CERTAINTY_ANSWER_RE.search(text):
        return False
    # The paraphrase must actually be simpler than repeating the quote.
    remainder = folded_answer.replace(folded_original, " ").strip()
    if not remainder:
        return False
    return True


def repair_simplify_certainty_answer(question: str, answer: str) -> str:
    if simplify_certainty_ok(question, answer):
        return answer
    fallback = fallback_simplify_certainty(question)
    return fallback or answer


def simplify_certainty_retry_messages(question: str, bad_answer: str) -> list[dict[str, str]]:
    original = quoted_spans(question)[0] if quoted_spans(question) else ""
    return [
        {
            "role": "system",
            "content": simplify_certainty_directive(question),
        },
        {
            "role": "user",
            "content": (
                f"{question}\n\n"
                f"Предишният отговор беше негоден, защото повтаряше оригинала или не каза дали е сигурно:\n"
                f"{bad_answer}\n\n"
                f"Оригиналната фраза е „{original}“. Напиши нов отговор: по-просто преформулиране "
                "и ясен отговор дали твърдението е сигурно или само възможно."
            ),
        },
    ]


# --------------------------------------------------------------------------- public entry points


def direct_module1_answer(question: str) -> str | None:
    """Deterministic Module 1 answers that must not go through the local model."""
    text = _norm(question)
    if not text:
        return None
    for solver in (format_strict_instruction, solve_pack_problem, solve_ordering_problem):
        answer = solver(text)
        if answer is not None:
            return answer
    return None


def module1_prompt_directive(question: str) -> str | None:
    if is_simplify_certainty_request(question):
        return simplify_certainty_directive(question)
    return None
