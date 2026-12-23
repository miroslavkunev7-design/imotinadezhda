"""The commands /vision, /video, /screen, /ocr and /image: what was typed, and the finding in plain Bulgarian words."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from core import file_text
from core.config import Settings
from core.naming import public_fields
from core.slash import NOT_ALLOWED
from core.tools.images import cutout_ready, drawing_ready
from core.tools.video import clock, video_ready
from core.tools.vision import vision_status

COMMANDS = {
    "vision": ("analyze_image", "Разглеждам снимката"),
    "video": ("analyze_video", "Гледам видеото"),
    "screen": ("understand_screen", "Разглеждам екрана"),
    "ocr": ("extract_ocr", "Чета текста"),
    "image": ("generate_image", "Рисувам картинката"),
}
# Инструментите, чийто файл е на човека. Той не се показва като нов готов файл.
LOOKING = {"analyze_image", "analyze_video", "understand_screen", "extract_ocr"}
MODES = {
    "описание": "describe",
    "предмети": "objects",
    "обекти": "objects",
    "имот": "real_estate_inspect",
    "щети": "car_damage_inspect",
    "надписи": "ocr_extract",
    "текст": "ocr_extract",
}
NEEDS_FILE = {
    "vision": "Качи снимка с бутона „Снимка“ и ще я разгледам.",
    "video": "Качи клип с бутона „Видео“ и ще го изгледам.",
    "ocr": "Качи снимка или документ с бутона „Прочети текста“ и ще препиша текста.",
    "image": "Кажи ми какво да нарисувам. Например: /image къща с червен покрив и градина.",
}
OUTSIDE = "Този файл е извън папката и не мога да го отворя."
WAITS = "Това чака твоето одобрение. Щом го разрешиш, помоли ме пак."
FAILED = "Не се получи. Опитай пак след малко."
MAX_REPLY = 7000

_COMMAND = re.compile(r"/(vision|video|screen|ocr|image)(?=\s|$)", re.IGNORECASE)
_KINDS = {
    "vision": r"png|jpe?g|webp",
    "screen": r"png|jpe?g|webp",
    "video": r"mp4|webm|mov|mkv|avi",
    "ocr": r"png|jpe?g|webp|pdf|docx|txt|md",
}


@dataclass(frozen=True)
class MediaCommand:
    name: str
    tool: str
    status: str
    arguments: dict[str, Any] = field(default_factory=dict)
    # Какво липсва, за да се изпълни. Празно, когато всичко е налице.
    missing: str = ""


def parse(message: str) -> MediaCommand | None:
    """A command only as a whole first word: „/visionary“ is not one. Then the file, then the person's own question."""
    text = message.strip()
    match = _COMMAND.match(text)
    if not match:
        return None
    name = match[1].lower()
    tool, status = COMMANDS[name]
    rest = text[match.end() :].strip()
    if name == "image":
        level = re.match(r"(?:ниво\s*)?([1-3])\s+(?=\D)", rest, re.IGNORECASE)
        prompt = rest[level.end() :].strip() if level else rest
        arguments = {"prompt": prompt, **({"level": int(level[1])} if level else {})}
        return MediaCommand(name, tool, status, arguments, "" if prompt else NEEDS_FILE[name])
    arguments = {}
    if name == "vision":
        chosen = re.match(rf"({'|'.join(MODES)})(?=\s)", rest, re.IGNORECASE)
        if chosen:
            arguments["mode"] = MODES[chosen[1].lower()]
            rest = rest[chosen.end() :].strip()
    path, question = _split(rest, _KINDS[name])
    if path and _outside(path):
        return MediaCommand(name, tool, status, arguments, OUTSIDE)
    if path:
        arguments["path"] = path
    if question and name != "ocr":
        arguments["prompt"] = question
    if name == "screen":
        arguments["source"] = "upload" if path else "computer"
        return MediaCommand(name, tool, status, arguments)
    return MediaCommand(name, tool, status, arguments, "" if path else NEEDS_FILE[name])


def _outside(path: str) -> bool:
    """A command may only name a file inside the person's folder. Parent steps and absolute paths stay out."""
    raw = path.replace("\\", "/").strip()
    return raw.startswith(("/", "~")) or raw == ".." or raw.startswith("../") or "/../" in f"/{raw}/"


def _split(rest: str, kinds: str) -> tuple[str, str]:
    """The file, also with spaces in its name or in quotes, and what comes after it."""
    found = re.match(rf"[\"“„'«](?P<quoted>[^\"“”„'»\n]+)[\"“”'»]|(?P<plain>[^\n]+?\.(?:{kinds}))(?=[\s,;:?!]|$)", rest, re.IGNORECASE)
    if not found:
        return "", rest
    return (found["quoted"] or found["plain"]).strip(), rest[found.end() :].strip(" \t\n,;:")


def readiness(settings: Settings) -> dict[str, Any]:
    """What of this can be used on this server now. It only looks for the programs and asks for the list of models."""
    return public_fields(
        {
            **vision_status(settings),
            "parts": {
                "text": file_text.available(),
                "video": video_ready(settings),
                "drawing": drawing_ready(settings),
                "cutout": cutout_ready(settings),
            },
        }
    )


def refusal(result: dict[str, Any]) -> str:
    """Why it did not happen, in words for the person. The names inside the system are not theirs to know."""
    if result.get("decision") == "approval" or result.get("queued"):
        return WAITS
    if result.get("decision") == "block":
        return NOT_ALLOWED
    error = str(result.get("error") or "").strip()
    if not re.search(r"[а-я]{3}", error, re.IGNORECASE):
        return FAILED
    return error[0].upper() + error[1:] + ("" if error[-1] in ".!?…" else ".")


# ---------------------------------------------------------------------- the finding in words

LABELS = {
    "details": "Подробности",
    "rooms": "Помещения",
    "features": "Предимства",
    "issues": "Забележки",
    "buttons": "Бутони",
    "forms": "Полета за попълване",
    "errors": "Грешки на екрана",
    "prices": "Цени",
    "next_steps": "Следващи стъпки",
}


def describe(tool: str, found: dict[str, Any]) -> str:
    """The whole finding as a message, so that it stays in the conversation and can be asked about later."""
    if tool == "generate_image":
        return _drawn(found)
    if tool == "extract_ocr":
        return _read(found)[:MAX_REPLY]
    parts = [_first(found)]
    if tool == "analyze_video":
        parts += _clip(found)
    else:
        parts += _picture(found.get("findings") or {})
    notes = [str(found.get("note") or ""), *(found.get("notes") or [])]
    if (found.get("findings") or {}).get("cut"):
        notes.append("Описанието беше прекъснато, защото стана твърде дълго.")
    parts += [note for note in notes if note]
    return "\n\n".join(part for part in parts if part)[:MAX_REPLY]


def _first(found: dict[str, Any]) -> str:
    answer, summary = str(found.get("answer") or "").strip(), str(found.get("summary") or "").strip()
    if found.get("question") and not answer:
        return f"{summary}\n\nНа въпроса ти не намерих отговор в това, което се вижда."
    return f"{answer}\n\n{summary}" if answer and summary and summary != answer else answer or summary


def _plain(value: Any) -> str:
    """One line of text, also when the model answered with a small object instead of words."""
    if isinstance(value, dict):
        value = ", ".join(str(item) for item in value.values() if isinstance(item, (str, int, float)) and str(item).strip())
    return " ".join(str(value).split())


def _picture(findings: dict[str, Any]) -> list[str]:
    parts = []
    objects = [row for row in findings.get("objects") or [] if isinstance(row, dict) and row.get("name")]
    if objects:
        parts.append("**Предмети**\n" + "\n".join(f"- {_plain(row['name'])}: {row.get('count') or 1}{_after(row.get('where'))}" for row in objects))
    damages = [row for row in findings.get("damages") or [] if isinstance(row, dict) and row.get("part")]
    if damages:
        parts.append(
            "**Щети**\n" + "\n".join(f"- {_plain(row['part'])}: {_plain(row.get('severity') or 'без оценка')}{_after(row.get('note'))}" for row in damages)
        )
    if isinstance(findings.get("safe_to_drive"), bool):
        parts.append(
            "По снимката " + ("няма щета, която да пречи на движението." if findings["safe_to_drive"] else "колата не изглежда безопасна за движение.")
            + " Това не замества преглед в сервиз."
        )
    for key, label in (("setting", "Място"), ("condition", "Състояние")):
        if findings.get(key):
            parts.append(f"**{label}:** {_plain(findings[key])}")
    for key, label in LABELS.items():
        rows = [_plain(item) for item in findings.get(key) or []] if isinstance(findings.get(key), list) else []
        rows = [row for row in rows if row]
        if rows:
            parts.append(f"**{label}**\n" + "\n".join(f"- {row}" for row in rows))
    if findings.get("text"):
        parts.append(f"**Надписи**\n{_quote(str(findings['text']))}")
    return parts


def _after(text: Any) -> str:
    return f", {_plain(text)}" if text and _plain(text) else ""


def _quote(text: str) -> str:
    """Words from a file, exactly as they are: nothing in them becomes a link, a picture or formatting."""
    return "```\n" + text.replace("```", "'''").strip() + "\n```"


def _clip(found: dict[str, Any]) -> list[str]:
    parts = []
    frames = found.get("frames") or []
    if frames:
        parts.append("**По време**\n" + "\n".join(f"- {clock(float(row.get('t') or 0))} {_plain(row.get('summary'))}" for row in frames))
    if found.get("transcript"):
        parts.append(f"**Казано във видеото**\n{_quote(str(found['transcript'])[:3000])}")
    return parts


def _read(found: dict[str, Any]) -> str:
    text, why = str(found.get("text") or "").strip(), str(found.get("why") or "")
    if not text:
        return f"Няма четлив текст. {why}".strip()
    name = str(found.get("path") or "").rsplit("/", 1)[-1]
    parts = [f"Ето текста от „{name}“:" if name else "Ето текста:", _quote(text[: MAX_REPLY - 800]), why]
    pages, read = int(found.get("pages") or 0), int(found.get("read_pages") or 0)
    if read and pages > read:
        parts.append(f"Прочетох първите {read} от {pages} страници.")
    elif found.get("cut") or len(text) > MAX_REPLY - 800:
        parts.append("Текстът е дълъг и тук е само началото му.")
    return "\n\n".join(part for part in parts if part)


def _drawn(found: dict[str, Any]) -> str:
    size = found.get("size") or []
    seconds = round(float(found.get("seconds") or 0))
    how = [f"{size[0]} на {size[1]} пиксела" if len(size) == 2 else "", f"готова за {seconds} сек." if seconds else ""]
    detail = ", ".join(part for part in how if part)
    return f"Нарисувах: {_plain(found.get('prompt'))}." + (f"\n\nКартинката е {detail}" if detail else "") + ("." if detail and not detail.endswith(".") else "")
