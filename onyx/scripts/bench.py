#!/usr/bin/env python3
"""How long Onyx takes on every level: a short answer, a one-page translation and a picture.

    cd /opt/onyx && .venv/bin/python scripts/bench.py                  every level
    cd /opt/onyx && .venv/bin/python scripts/bench.py --levels basic,pro --no-image

It works with the settings of the server and the models that are on it. A level whose model is missing is measured with
the model that would answer instead of it, and the table says so. Nothing is saved in any conversation.
"""

from __future__ import annotations

import argparse
import asyncio
import inspect
import sys
import tempfile
import time
from collections.abc import Awaitable, Callable
from pathlib import Path
from typing import Any

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from core.agents import FALLBACK_BRAIN  # noqa: E402
from core.brain import system_prompt  # noqa: E402
from core.cognitive.modes import mode_system_prompt  # noqa: E402
from core.config import Settings, get_settings  # noqa: E402
from core.effort import LEVELS, EffortLevel, level_id, model_of, working_at  # noqa: E402
from core.llm import OllamaClient  # noqa: E402
from core.tools.images import generate_image  # noqa: E402
from core.tools.registry import ToolRegistry  # noqa: E402
from core.tools.translate_edit import translate_text  # noqa: E402

QUESTION = "Какво да проверя, преди да платя капаро за апартамент? Отговори с две изречения."
PAGE = """The parties agree that the seller transfers to the buyer the ownership of the apartment described below, free of any
mortgages, liens, claims of third parties and unpaid taxes. The buyer pays a deposit of ten percent of the agreed price on the day
of signing of this preliminary contract, and the remaining amount on the day on which the final deed is signed before a notary.
If the seller refuses to complete the sale without a legal reason, the seller returns the deposit in double amount within seven
days. If the buyer refuses to complete the sale, the deposit remains with the seller as compensation.
The seller declares that all bills for electricity, water, heating and maintenance of the common parts are paid until the day of
the handover, and hands over the receipts together with the keys. The parties sign a handover protocol, which describes the
condition of the apartment, the readings of the meters and the furniture that stays in it.
All changes to this contract are valid only in writing. Disputes are resolved by agreement, and when this is not possible, by the
competent court at the location of the property. The contract is made in two identical copies, one for each of the parties."""
PICTURE = "a quiet stone house in the mountains, morning light"


def _reason(exc: Exception) -> str:
    if isinstance(exc, httpx.HTTPStatusError):
        return "моделът го няма на сървъра" if exc.response.status_code == 404 else f"сървърът на моделите върна грешка {exc.response.status_code}"
    if isinstance(exc, httpx.TransportError):
        return "сървърът на моделите не отговаря"
    return " ".join(str(exc).split())[:120] or type(exc).__name__


async def _timed(work: Callable[[], Awaitable[Any]]) -> tuple[float, str]:
    """Seconds, and why it did not work, when it did not."""
    started = time.monotonic()
    try:
        await work()
    except Exception as exc:  # noqa: BLE001 - едно неуспешно измерване не спира останалите
        return time.monotonic() - started, _reason(exc)
    return time.monotonic() - started, ""


async def _answer(llm: Any, rules: str, model: str) -> tuple[float, float]:
    """Seconds to the first word and to the end, with the real rules of the main agent before the question."""
    started = time.monotonic()
    first = 0.0
    async for part in llm.chat_stream([{"role": "system", "content": rules}, {"role": "user", "content": QUESTION}], model=model):
        if part.strip() and not first:
            first = time.monotonic() - started
    return first, time.monotonic() - started


async def measure(settings: Settings, llm: Any, level: EffortLevel, image: bool, rules: str, drawer: Any = generate_image) -> dict[str, Any]:
    """One level. The first question reads the rules, the second finds them read: this is what a person waits for in a chat."""
    row: dict[str, Any] = {"level": level.title, "problems": []}
    model = model_of(settings, level)
    with working_at(level):
        row["note"] = (await llm.choose(level)).note
        for key in ("cold", "warm"):
            times: list[float] = []

            async def ask() -> None:
                times.extend(await _answer(llm, rules, model))

            spent, problem = await _timed(ask)
            row[key] = {"first": times[0] if times else None, "all": spent if not problem else None}
            if problem:
                row["problems"].append(f"кратък отговор: {problem}")
        spent, problem = await _timed(lambda: translate_text(llm, PAGE, "en", "bg", model=model))
        row["page"] = None if problem else spent
        if problem:
            row["problems"].append(f"превод: {problem}")
        row["image"] = None
        if image:
            options = {"level": level.image} if "level" in inspect.signature(drawer).parameters else {}
            spent, problem = await _timed(lambda: asyncio.to_thread(drawer, settings, PICTURE, **options))
            row["image"] = None if problem else spent
            if problem:
                row["problems"].append(f"картинка: {problem}")
    return row


def table(rows: list[dict[str, Any]]) -> str:
    def seconds(value: float | None) -> str:
        return "–" if value is None else f"{value:.1f}"

    head = ("Ниво", "първа дума", "кратък отговор", "втори въпрос", "страница превод", "картинка")
    lines = [
        (
            row["level"],
            seconds(row["cold"]["first"]),
            seconds(row["cold"]["all"]),
            seconds(row["warm"]["all"]),
            seconds(row["page"]),
            seconds(row["image"]),
        )
        for row in rows
    ]
    widths = [max(len(line[index]) for line in (head, *lines)) for index in range(len(head))]
    text = ["  ".join(cell.ljust(width) for cell, width in zip(line, widths, strict=True)).rstrip() for line in (head, *lines)]
    notes = [f"{row['level']}: {line}" for row in rows for line in ([row["note"]] if row["note"] else []) + row["problems"]]
    return "\n".join(["Секунди за всяко ниво", "", *text, *([""] if notes else []), *notes])


async def run(args: argparse.Namespace, settings: Settings, llm: Any) -> list[dict[str, Any]]:
    chosen = [level for level in LEVELS if not args.levels or level.id in args.levels]
    rules = system_prompt(agent=FALLBACK_BRAIN, mode=mode_system_prompt("ops"), tools=ToolRegistry(settings).tools_prompt())
    rows = []
    with tempfile.TemporaryDirectory(prefix="onyx-bench-") as folder:
        # Картинките от измерването не остават при файловете на човека.
        scoped = settings.model_copy(update={"onyx_workspace_dir": Path(folder)})
        for level in chosen:
            print(f"Меря {level.title} …", file=sys.stderr, flush=True)
            rows.append(await measure(scoped, llm, level, not args.no_image, rules))
    return rows


def levels_from(text: str) -> list[str]:
    wanted = [part.strip() for part in text.split(",") if part.strip()]
    if unknown := [part for part in wanted if not level_id(part)]:
        raise argparse.ArgumentTypeError(f"непознато ниво: {', '.join(unknown)}")
    return [level_id(part) for part in wanted]


def main() -> int:
    parser = argparse.ArgumentParser(description="Мери колко секунди отнема всяко ниво на Onyx 7.3.")
    parser.add_argument("--levels", type=levels_from, default=[], help="например basic,pro; без него се мерят всички")
    parser.add_argument("--no-image", action="store_true", help="без рисуване на картинка")
    args = parser.parse_args()
    settings = get_settings()
    llm = OllamaClient(settings)
    if not asyncio.run(llm.ping()):
        print("Моделите не отговарят. Провери: systemctl status ollama", file=sys.stderr)
        return 1
    rows = asyncio.run(run(args, settings, llm))
    print(table(rows))
    return 1 if all(row["cold"]["all"] is None for row in rows) else 0


if __name__ == "__main__":
    raise SystemExit(main())
