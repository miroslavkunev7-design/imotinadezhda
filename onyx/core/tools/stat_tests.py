"""#26: picks a statistical method from the data, computes it exactly and says why this one.

Only the standard library is needed: the distributions stand on the incomplete beta and gamma functions, and the
results are checked in the tests against reference values from SciPy.
"""

from __future__ import annotations

import math
import re
import statistics
from collections import Counter
from collections.abc import Callable, Iterable
from typing import Any

from core.calc import format_number
from core.config import Settings
from core.tools.tables import (
    DATE,
    NUMBER,
    TEXT,
    CodingError,
    Column,
    Table,
    _column_notes,
    _condition_text,
    _passes,
    columns_in,
    describe,
    find_column,
    group_rows,
    load_table,
    paired,
    pearson,
    quantile,
    read_filter,
    shown_number,
    strength,
)

ALPHA = 0.05
SMALL = 30
MAX_LEVELS = 20
EXACT_UP_TO = 8
DAYS_IN_MONTH = 30.4375
METHODS = {
    "pearson": "корелация на Пиърсън с линейна регресия",
    "spearman": "рангова корелация на Спирман",
    "welch": "t-тест на Уелч",
    "mann_whitney": "тест на Ман–Уитни",
    "anova": "дисперсионен анализ (ANOVA)",
    "kruskal": "тест на Крускал–Уолис",
    "chi_square": "хи-квадрат тест за независимост",
    "fisher": "точен тест на Фишър",
}
_DEPENDS = re.compile(r"\bзавис\w*(.{0,80}?)\bот\b(.{0,80})|\bвлия\w*(.{0,80}?)\b(?:на|върху)\b(.{0,80})", re.IGNORECASE)
_GROUPS_ASKED = re.compile(r"разлик|различ|по-(?:висок|нис|скъп|евтин|голям|малк)|сравн|между групи|\bгруп", re.IGNORECASE)
_MONEY = {"€", "лв", "$", "£"}
_MONEY_NAME = re.compile(r"цен|наем|сум|стойност|приход|разход|оборот|заплат|price|amount|cost|revenue", re.IGNORECASE)


def analyze_statistics(
    settings: Settings,
    path: str,
    question: str = "",
    *,
    target: str | None = None,
    group: str | None = None,
    method: str | None = None,
    filter: Any = None,  # noqa: A002
    sheet: str | None = None,
) -> dict[str, Any]:
    """Which method fits these two columns, its result with n and p, and what it does not prove."""
    table = load_table(settings, path, sheet)
    conditions = read_filter(filter, table)
    rows = [row for row in range(table.rows) if all(_passes(item, row) for item in conditions)]
    if not rows:
        raise CodingError("няма редове, които отговарят на условието")
    outcome, factor = _two_columns(table, question or "", target, group)
    asked = (method or "").strip().lower().replace("-", "_").replace(" ", "_")
    if asked and asked not in METHODS:
        raise CodingError("този метод не се смята тук. Има: " + ", ".join(METHODS.values()))
    grouped = bool(group) or (bool(_GROUPS_ASKED.search(question or "")) and factor.kind == NUMBER)
    if outcome.kind == TEXT and factor.kind == TEXT:
        result = _two_texts(outcome, factor, rows)
    elif factor.kind == TEXT or asked in {"welch", "mann_whitney", "anova", "kruskal"} or (grouped and _levels(factor, rows) <= 10):
        result = _groups(outcome, factor, rows, asked)
    else:
        result = _two_numbers(outcome, factor, rows, asked)
    notes = [*table.notes, *_column_notes(outcome), *_column_notes(factor)]
    if conditions:
        notes.append(f"Филтър: {'; '.join(_condition_text(item) for item in conditions)}.")
    p = result["p_value"]
    result = {
        "capability": 26,
        "path": table.path,
        "columns": [outcome.name, factor.name],
        "alpha": ALPHA,
        "significant": p is not None and p < ALPHA,
        **result,
        "notes": notes,
    }
    lines = [
        f"Метод: {result['method']}. Избран е, защото {result['why']}.",
        *result.pop("lines"),
        *[f"Внимание: {warning}" for warning in result["warnings"]],
        *([f"Бележки: {' '.join(notes)}"] if notes else []),
    ]
    result["table"] = "\n".join(lines)
    result["summary"] = f"{result['method']}: n = {result['n']}, {shown_p(p)}"
    return result


def _two_columns(table: Table, question: str, target: str | None, group: str | None) -> tuple[Column, Column]:
    """(what is explained, what explains it). The names given come first, then those in the question."""
    outcome, factor = find_column(target, table, strict=True), find_column(group, table, strict=True)
    named = [column for column in columns_in(question, table) if column not in (outcome, factor)]
    depends = _DEPENDS.search(question)
    if not outcome and not factor and depends and len(named) >= 2:
        first, second = (columns_in(part or "", table) for part in ((depends[1], depends[2]) if depends[2] is not None else (depends[4], depends[3])))
        if first and second and first[0] is not second[0]:
            return _ordered(first[0], second[0], fixed=True)
    chosen = [column for column in (outcome, factor) if column]
    chosen += named[: 2 - len(chosen)]
    if len(chosen) < 2:
        rest = [column for column in table.columns if column not in chosen]
        if len(rest) + len(chosen) == 2:
            chosen += rest
    if len(chosen) < 2 or chosen[0] is chosen[1]:
        raise CodingError(f"не е ясно кои две колони да се сравнят. В таблицата има: {', '.join(table.names())}")
    if outcome:
        other = next(column for column in chosen if column is not outcome)
        return _ordered(outcome, other, fixed=True)
    if factor:
        other = next(column for column in chosen if column is not factor)
        return _ordered(other, factor, fixed=True)
    return _ordered(chosen[1], chosen[0])


def _ordered(outcome: Column, factor: Column, fixed: bool = False) -> tuple[Column, Column]:
    """A number is explained by a group or a date, never the other way round; a price is explained by the area."""
    if outcome.kind != NUMBER and factor.kind == NUMBER:
        return factor, outcome
    if not fixed and factor.kind == outcome.kind == NUMBER and _is_money(factor) and not _is_money(outcome):
        return factor, outcome
    return outcome, factor


def _is_money(column: Column) -> bool:
    return column.unit in _MONEY or bool(_MONEY_NAME.search(column.name))


def _levels(column: Column, rows: list[int]) -> int:
    return len(group_rows(column, rows))


# --------------------------------------------------------------------------- two numbers


def _two_numbers(outcome: Column, factor: Column, rows: list[int], asked: str) -> dict[str, Any]:
    if DATE in (outcome.kind, factor.kind):
        factor = _as_months(factor) if factor.kind == DATE else factor
        outcome = _as_months(outcome) if outcome.kind == DATE else outcome
    xs, ys = paired(factor, outcome, rows)
    n = len(xs)
    if n < 3:
        raise CodingError(f"само {n} реда имат стойност и в двете колони; за връзка трябват поне 3")
    r = pearson(xs, ys)
    if r is None:
        raise CodingError("едната колона има само една и съща стойност, затова няма какво да се сравни")
    rho = pearson(ranks(xs), ranks(ys)) or 0.0
    odd = [name for name, values in ((factor.name, xs), (outcome.name, ys)) if _uneven(values)]
    curved = abs(rho) - abs(r) > 0.1
    use = asked if asked in {"pearson", "spearman"} else "spearman" if odd or curved else "pearson"
    line = regression(xs, ys)
    if use == "pearson":
        value, why = r, "и двете колони са числа без силно изкривяване и крайни стойности"
    else:
        value = rho
        why = (
            f"и двете колони са числа, но в „{'“ и „'.join(odd)}“ има крайни стойности или силно изкривяване, а ранговете не се влияят от тях"
            if odd
            else "връзката е в една посока, но не е по права линия"
        )
    if asked == use:
        why = "така е поискано"
    p = correlation_p(value, n)
    sign = "r" if use == "pearson" else "ρ"
    lines = [f"n = {n}, {sign} = {format_number(value, 3)}, {shown_p(p)}: {strength(value)}."]
    if use == "pearson":
        step = f"при увеличение на „{factor.name}“ с 1" if factor.kind != DATE else "за един месец"
        lines.append(
            f"По правата линия {step} „{outcome.name}“ се променя средно с {shown_number(line['slope'], outcome.unit)} "
            f"(95% интервал от {shown_number(line['slope_low'], outcome.unit)} до {shown_number(line['slope_high'], outcome.unit)}). "
            f"R² = {format_number(line['r_squared'], 3)}: толкова от разликите се обясняват с тази колона."
        )
    lines.append(_verdict(p, "Връзката"))
    warnings = [*_small(n), "връзката не доказва, че едното причинява другото."]
    if use == "spearman":
        line = {}
    return {
        "method": METHODS[use], "method_id": use, "why": why, "n": n, "p_value": p, "coefficient": value,
        "pearson": r, "spearman": rho, "regression": line, "warnings": warnings, "lines": lines,
    }


def _as_months(column: Column) -> Column:
    first = min((day for day in column.values if day is not None), default=None)
    values = [(day - first).days / DAYS_IN_MONTH if day is not None and first else None for day in column.values]
    return Column(column.name, column.raw, DATE, values, column.empty, column.skipped, column.examples)


def regression(xs: list[float], ys: list[float]) -> dict[str, float]:
    """Least squares with the 95% interval of the slope."""
    n = len(xs)
    mean_x, mean_y = statistics.fmean(xs), statistics.fmean(ys)
    spread = math.fsum((x - mean_x) ** 2 for x in xs)
    slope = math.fsum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys, strict=True)) / spread
    start = mean_y - slope * mean_x
    total = math.fsum((y - mean_y) ** 2 for y in ys)
    left = math.fsum((y - start - slope * x) ** 2 for x, y in zip(xs, ys, strict=True))
    error = math.sqrt(left / (n - 2) / spread) if n > 2 else 0.0
    margin = error * t_critical(n - 2) if n > 2 else 0.0
    return {
        "slope": slope, "intercept": start, "r_squared": 1 - left / total if total else 0.0,
        "slope_error": error, "slope_low": slope - margin, "slope_high": slope + margin,
    }


def correlation_p(value: float, n: int) -> float | None:
    """Two sided, with n - 2 degrees of freedom, for Pearson and for the ranks alike."""
    if n < 3:
        return None
    if abs(value) > 1 - 1e-12:
        return 0.0
    return t_two_sided(value * math.sqrt((n - 2) / (1 - value * value)), n - 2)


# --------------------------------------------------------------------------- a number in groups


def _groups(outcome: Column, factor: Column, rows: list[int], asked: str) -> dict[str, Any]:
    if outcome.kind != NUMBER:
        raise CodingError(f"„{outcome.name}“ не е с числа, затова групите не могат да се сравнят по нея")
    known = {name: outcome.numbers(members) for name, members in group_rows(factor, rows).items()}
    groups = {name: values for name, values in known.items() if len(values) > 1}
    left_out = [name for name, values in known.items() if len(values) < 2]
    if len(groups) < 2:
        raise CodingError(f"в „{factor.name}“ няма поне две групи с по две стойности и повече")
    if len(groups) > MAX_LEVELS:
        raise CodingError(f"„{factor.name}“ има {len(groups)} различни стойности; за сравнение на групи са твърде много")
    samples = list(groups.values())
    n = sum(map(len, samples))
    if all(len(set(values)) == 1 for values in samples):
        raise CodingError("във всяка група стойностите са еднакви, затова тест не може да се направи")
    normal = all(not _uneven(values) or (len(values) >= SMALL and abs(skewness(values)) < 2) for values in samples)
    spreads = [statistics.variance(values) for values in samples]
    even = max(spreads) <= 4 * min(spreads)
    if len(samples) == 2:
        use = asked if asked in {"welch", "mann_whitney"} else "welch" if normal else "mann_whitney"
        why = "числата се сравняват между две групи" + (
            " без силно изкривяване и крайни стойности" if use == "welch" else ", а в тях има крайни стойности или силно изкривяване"
        )
    else:
        use = asked if asked in {"anova", "kruskal"} else "anova" if normal and even else "kruskal"
        why = f"числата се сравняват между {len(samples)} групи" + (
            " с близко разсейване и без крайни стойности" if use == "anova" else ", а разсейването им е различно или има крайни стойности"
        )
    if asked == use:
        why = "така е поискано"
    test = {"welch": welch, "mann_whitney": mann_whitney, "anova": anova, "kruskal": kruskal}[use](*samples)
    ordered = sorted(groups.items(), key=lambda item: -statistics.fmean(item[1]))
    lines = [f"| {factor.name} | n | {outcome.name} – средно | медиана | станд. отклонение |", "| --- | --- | --- | --- | --- |"]
    lines += [
        f"| {name} | {len(values)} | {shown_number(statistics.fmean(values), outcome.unit)} | {shown_number(statistics.median(values), outcome.unit)} "
        f"| {shown_number(statistics.stdev(values), outcome.unit)} |"
        for name, values in ordered
    ]
    lines += ["", f"n = {n}, {_statistic(use, test)}, {shown_p(test['p'])}."]
    if use == "welch":
        first, second = ordered[0], ordered[1]
        apart = welch(first[1], second[1])
        lines.append(
            f"Средното в „{first[0]}“ е с {shown_number(apart['difference'], outcome.unit)} над това в „{second[0]}“ "
            f"(95% интервал от {shown_number(apart['low'], outcome.unit)} до {shown_number(apart['high'], outcome.unit)})."
        )
    lines.append(_verdict(test["p"], "Разликата между групите"))
    warnings = [] if min(map(len, samples)) >= SMALL else [f"най-малката група има само {min(map(len, samples))} стойности, затова резултатът е ориентировъчен."]
    if left_out:
        warnings.append(f"групите с една стойност не влизат: {', '.join(left_out[:6])}.")
    if len(samples) > 2 and test["p"] < ALPHA:
        warnings.append("тестът казва, че поне една група е различна, а не коя точно.")
    return {
        "method": METHODS[use], "method_id": use, "why": why, "n": n, "p_value": test["p"], "statistic": test["statistic"],
        "details": test,
        "groups": [{"group": name, **{key: described[key] for key in ("count", "mean", "median", "stdev")}} for name, values in ordered if (described := describe(values))],
        "warnings": warnings, "lines": lines,
    }


def _statistic(use: str, test: dict[str, float]) -> str:
    value = format_number(test["statistic"], 3)
    if use == "welch":
        return f"t = {value}, степени на свобода {format_number(test['df'], 1)}"
    if use == "anova":
        return f"F({int(test['df'])}, {int(test['df_within'])}) = {value}, η² = {format_number(test['eta_squared'], 3)}"
    if use == "kruskal":
        return f"H = {value}, степени на свобода {int(test['df'])}"
    return f"U = {value}"


def welch(left: list[float], right: list[float]) -> dict[str, float]:
    """The means of two groups without assuming the same spread."""
    one, two = statistics.variance(left) / len(left), statistics.variance(right) / len(right)
    error = math.sqrt(one + two)
    difference = statistics.fmean(left) - statistics.fmean(right)
    df = (one + two) ** 2 / (one**2 / (len(left) - 1) + two**2 / (len(right) - 1))
    value = difference / error
    margin = error * t_critical(df)
    return {"statistic": value, "df": df, "p": t_two_sided(value, df), "difference": difference, "low": difference - margin, "high": difference + margin}


def mann_whitney(left: list[float], right: list[float]) -> dict[str, float]:
    """Two sided. Exact for a small group without equal values, otherwise normal with corrections for ties and continuity."""
    n, m = len(left), len(right)
    order = ranks([*left, *right])
    u = math.fsum(order[:n]) - n * (n + 1) / 2
    ties = [count for count in Counter([*left, *right]).values() if count > 1]
    top = max(u, n * m - u)
    if not ties and min(n, m) <= EXACT_UP_TO and n * m <= 4000:
        ways = _u_ways(n, m)
        p = min(1.0, 2 * sum(ways[int(top) :]) / sum(ways))
        return {"statistic": u, "p": p, "exact": 1.0}
    total = n + m
    spread = math.sqrt(n * m / 12 * (total + 1 - sum(count**3 - count for count in ties) / (total * (total - 1))))
    z = (top - n * m / 2 - 0.5) / spread if spread else 0.0
    return {"statistic": u, "p": min(1.0, 2 * normal_above(z)), "exact": 0.0}


def _u_ways(n: int, m: int) -> list[int]:
    """In how many ways each U comes out when both groups are the same: the coefficients of the Gaussian binomial."""
    ways = [1] + [0] * (n * m)
    for part in range(1, n + 1):
        step = m + part
        for place in range(n * m, step - 1, -1):
            ways[place] -= ways[place - step]
        for place in range(part, n * m + 1):
            ways[place] += ways[place - part]
    return ways


def anova(*samples: list[float]) -> dict[str, float]:
    everything = [value for values in samples for value in values]
    mean = statistics.fmean(everything)
    between = math.fsum(len(values) * (statistics.fmean(values) - mean) ** 2 for values in samples)
    within = math.fsum((value - statistics.fmean(values)) ** 2 for values in samples for value in values)
    df, df_within = len(samples) - 1, len(everything) - len(samples)
    if within == 0:
        return {"statistic": math.inf, "df": df, "df_within": df_within, "p": 0.0, "eta_squared": 1.0}
    value = between / df / (within / df_within)
    return {"statistic": value, "df": df, "df_within": df_within, "p": f_above(value, df, df_within), "eta_squared": between / (between + within)}


def kruskal(*samples: list[float]) -> dict[str, float]:
    everything = [value for values in samples for value in values]
    order, total = ranks(everything), len(everything)
    place, value = 0, 0.0
    for values in samples:
        value += math.fsum(order[place : place + len(values)]) ** 2 / len(values)
        place += len(values)
    value = 12 / (total * (total + 1)) * value - 3 * (total + 1)
    ties = 1 - sum(count**3 - count for count in Counter(everything).values()) / (total**3 - total)
    value = value / ties if ties else 0.0
    return {"statistic": value, "df": len(samples) - 1, "p": chi_above(value, len(samples) - 1)}


# --------------------------------------------------------------------------- two kinds of groups


def _two_texts(outcome: Column, factor: Column, rows: list[int]) -> dict[str, Any]:
    left, right = group_rows(factor, rows), group_rows(outcome, rows)
    where = {row: name for name, members in right.items() for row in members}
    cells = {name: Counter(where[row] for row in members if row in where) for name, members in left.items()}
    cells = {name: counts for name, counts in cells.items() if counts}
    across = [name for name in right if any(counts[name] for counts in cells.values())]
    if len(cells) < 2 or len(across) < 2:
        raise CodingError("за сравнение на групи трябват поне две различни стойности във всяка колона")
    if len(cells) > MAX_LEVELS or len(across) > MAX_LEVELS:
        raise CodingError("в тези колони има твърде много различни стойности, за да се сравнят като групи")
    grid = [[counts[name] for name in across] for counts in cells.values()]
    test = chi_square(grid)
    n = int(sum(map(sum, grid)))
    small = test["small_expected"]
    use, why = "chi_square", "и двете колони са с групи, а не с числа"
    p = test["p"]
    if small and len(grid) == len(across) == 2:
        use, p = "fisher", fisher(grid)
        why += ", а в някои клетки се очакват под 5 случая"
    lines = [f"| {factor.name} | {' | '.join(across)} |", f"| --- |{' --- |' * len(across)}"]
    lines += [f"| {name} | {' | '.join(str(counts[column]) for column in across)} |" for name, counts in cells.items()]
    shown = f"χ² = {format_number(test['statistic'], 3)}, степени на свобода {int(test['df'])}, " if use == "chi_square" else ""
    lines += ["", f"n = {n}, {shown}{shown_p(p)}, V на Крамер = {format_number(test['v'], 3)}.", _verdict(p, "Връзката между групите")]
    warnings = _small(n)
    if small and use == "chi_square":
        warnings.append("в част от клетките се очакват под 5 случая, затова резултатът е ориентировъчен.")
    return {
        "method": METHODS[use], "method_id": use, "why": why, "n": n, "p_value": p, "statistic": test["statistic"],
        "details": test, "counts": {name: dict(counts) for name, counts in cells.items()}, "warnings": warnings, "lines": lines,
    }


def chi_square(grid: list[list[int]]) -> dict[str, Any]:
    """Independence of rows and columns. Two by two gets the correction of Yates, as SciPy does."""
    down, across = [sum(row) for row in grid], [sum(column) for column in zip(*grid, strict=True)]
    total = sum(down)
    expected = [[one * other / total for other in across] for one in down]
    df = (len(down) - 1) * (len(across) - 1)

    def value(correct: bool) -> float:
        return math.fsum(
            max(0.0, abs(have - want) - (min(0.5, abs(have - want)) if correct else 0)) ** 2 / want
            for row, wanted in zip(grid, expected, strict=True)
            for have, want in zip(row, wanted, strict=True)
        )

    result = value(df == 1)
    cells = [want for row in expected for want in row]
    small = sum(want < 5 for want in cells) > (0 if df == 1 else 0.2 * len(cells))
    return {
        "statistic": result, "df": df, "p": chi_above(result, df), "small_expected": small,
        "v": math.sqrt(value(False) / total / min(len(down) - 1, len(across) - 1)),
    }


def fisher(grid: list[list[int]]) -> float:
    """Two sided: every table with these totals that is no more likely than the one we have."""
    (a, b), (c, d) = grid
    row, column, total = a + b, a + c, a + b + c + d

    def chance(value: int) -> float:
        return math.comb(row, value) * math.comb(total - row, column - value) / math.comb(total, column)

    have = chance(a)
    return min(1.0, math.fsum(p for value in range(max(0, column - (c + d)), min(row, column) + 1) if (p := chance(value)) <= have * (1 + 1e-7)))


# --------------------------------------------------------------------------- shape of the data


def ranks(values: list[float]) -> list[float]:
    """1 for the smallest; equal values share the middle rank."""
    order = sorted(range(len(values)), key=values.__getitem__)
    out = [0.0] * len(values)
    place = 0
    while place < len(order):
        end = place
        while end + 1 < len(order) and values[order[end + 1]] == values[order[place]]:
            end += 1
        for index in order[place : end + 1]:
            out[index] = (place + end) / 2 + 1
        place = end + 1
    return out


def skewness(values: list[float]) -> float:
    mean = statistics.fmean(values)
    spread = statistics.pstdev(values)
    return math.fsum((value - mean) ** 3 for value in values) / len(values) / spread**3 if spread else 0.0


def _uneven(values: list[float]) -> bool:
    """Strong skew, or a value beyond three interquartile ranges: the mean no longer describes such data."""
    if len(values) < 4:
        return False
    ordered = sorted(values)
    low, high = quantile(ordered, 0.25), quantile(ordered, 0.75)
    far = 3 * (high - low)
    return abs(skewness(values)) > 1.5 or (far > 0 and (ordered[0] < low - far or ordered[-1] > high + far))


def _small(n: int) -> list[str]:
    return [f"редовете са само {n}, затова резултатът е ориентировъчен."] if n < SMALL else []


def _verdict(p: float | None, what: str) -> str:
    if p is None:
        return f"{what} не може да се прецени."
    if p < ALPHA:
        return f"Извод: {what[0].lower()}{what[1:]} е статистически значима (p < 0,05), тоест трудно се обяснява със случайност."
    return f"Извод: {what[0].lower()}{what[1:]} не е статистически значима (p ≥ 0,05): може да е случайна."


def shown_p(p: float | None) -> str:
    if p is None:
        return "p не може да се сметне"
    return "p < 0,001" if p < 0.001 else f"p = {format_number(p, 3)}"


# --------------------------------------------------------------------------- distributions


def normal_above(z: float) -> float:
    return math.erfc(z / math.sqrt(2)) / 2


def t_two_sided(value: float, df: float) -> float:
    return beta_part(df / (df + value * value), df / 2, 0.5)


def f_above(value: float, df: float, df_within: float) -> float:
    return beta_part(df_within / (df_within + df * value), df_within / 2, df / 2) if value > 0 else 1.0


def chi_above(value: float, df: float) -> float:
    return gamma_above(df / 2, value / 2) if value > 0 else 1.0


def t_critical(df: float, alpha: float = ALPHA) -> float:
    """The t whose two sided p is alpha."""
    low, high = 0.0, 1e6
    for _step in range(200):
        middle = (low + high) / 2
        low, high = (middle, high) if t_two_sided(middle, df) > alpha else (low, middle)
    return (low + high) / 2


def beta_part(x: float, a: float, b: float) -> float:
    """The regularized incomplete beta function."""
    if x <= 0 or x >= 1:
        return 0.0 if x <= 0 else 1.0
    front = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log1p(-x))
    if x < (a + 1) / (a + b + 2):
        return front * _beta_fraction(x, a, b) / a
    return 1 - front * _beta_fraction(1 - x, b, a) / b


def _beta_fraction(x: float, a: float, b: float) -> float:
    def terms() -> Iterable[float]:
        for m in range(1, 500):
            yield m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m))
            yield -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))

    first = -(a + b) * x / (a + 1)
    return _fraction([first, *terms()], lambda _index: 1.0)


def _fraction(over: list[float], under: Callable[[int], float]) -> float:
    """1/(1 + a1/(b1 + a2/(b2 + …))) by the method of Lentz."""
    tiny = 1e-300
    c, d = 1.0, 1.0 + over[0]
    d = 1 / (d if abs(d) > tiny else tiny)
    value = d
    for index, term in enumerate(over[1:], start=1):
        base = under(index)
        d = base + term * d
        d = 1 / (d if abs(d) > tiny else tiny)
        c = base + term / c
        c = c if abs(c) > tiny else tiny
        value *= c * d
        if abs(c * d - 1) < 1e-15:
            break
    return value


def gamma_above(a: float, x: float) -> float:
    """The regularized upper incomplete gamma function."""
    front = math.exp(a * math.log(x) - x - math.lgamma(a))
    if x < a + 1:
        term = total = 1 / a
        for step in range(1, 1000):
            term *= x / (a + step)
            total += term
            if term < total * 1e-16:
                break
        return max(0.0, 1 - front * total)
    b = x + 1 - a
    c, d = 1e300, 1 / b
    value = d
    for step in range(1, 1000):
        term = -step * (step - a)
        b += 2
        d = 1 / (term * d + b)
        c = b + term / c
        value *= c * d
        if abs(c * d - 1) < 1e-15:
            break
    return front * value
