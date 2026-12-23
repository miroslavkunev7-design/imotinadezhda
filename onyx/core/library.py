"""The files of an agent, found by name and by what is written in them. Postgres keeps the index, the disk keeps the truth."""

from __future__ import annotations

import asyncio
import hashlib
import logging
import math
import os
import re
import shutil
import threading
import time
from collections.abc import Callable, Iterator
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from core.config import Settings
from core.textmatch import cyrillic, latin, names_in, stems, without_orders
from core.tools import doc_blocks, doc_read
from core.tools.doc_io import DocumentError, new_file, relative, resolve_inside, safe_name, source_file, workspace_paths

log = logging.getLogger("onyx.library")

TRASH = ".trash"
# Папки, които не са на човека: работни файлове на кода, гласови записи, добавки.
INSIDE = {"runs", "voice", "codex", "plugins", "skills", "sync", "computer-shots"}
PLACES = {"uploads", "outputs", "templates"}
BODY_CHARS = 200_000
READ_BYTES = 40 * 1024 * 1024
SEARCH_SECONDS = 25
PICTURES_A_PASS = 40
NEAR = 0.52
KINDS: dict[str, tuple[str, ...]] = {
    "pdf": ("pdf",),
    "word": ("docx", "doc", "odt", "rtf"),
    "excel": ("xlsx", "xls", "ods", "csv"),
    "presentation": ("pptx", "ppt", "odp"),
    "picture": ("png", "jpg", "jpeg", "webp", "heic", "heif", "gif"),
    "text": ("txt", "md", "html", "htm"),
    "audio": ("mp3", "wav", "ogg", "m4a", "opus"),
    "video": ("mp4", "mov", "webm", "mkv", "avi"),
}
_KIND_WORDS = {
    "уърд": "word", "ворд": "word", "ексел": "excel", "таблиц": "excel", "презентац": "presentation", "повърпойнт": "presentation", "powerpoint": "presentation",
    "снимк": "picture", "изображен": "picture", "image": "picture", "текст": "text", "аудио": "audio", "запис": "audio", "видео": "video", "клип": "video",
}
# Думи, които казват на асистента какво да прави, а не какво пише във файла.
_ASK = stems(
    "намери намерете търся потърси открий файл файла файлове документ документа документи папка качен качения библиотека отвори прочети виж кажи покажи дай ми "
    "че или във със за на от до где къде има ли моите нашите последния последните всички колко какъв каква какво"
)


def kinds_of(kind: Any) -> list[str]:
    """„word“, „снимка“, „.xlsx“ → the endings they stand for. Empty for any file."""
    text = str(kind or "").strip().lower().lstrip(".")
    if not text or text in {"any", "all", "всички", "файл"}:
        return []
    group = text if text in KINDS else next((name for word, name in _KIND_WORDS.items() if text.startswith(word)), "")
    group = group or next((name for name, endings in KINDS.items() if text in endings), "")
    if not group:
        raise DocumentError("видът може да е PDF, Word, Excel, презентация, снимка, текст, аудио или видео")
    return [text] if text in KINDS[group] and text != group else list(KINDS[group])


def words_of(text: str) -> set[str]:
    found = stems(text)
    return found | stems(latin(text)) if re.search("[а-я]", text.lower()) else found


def shown_kind(path: Path) -> str:
    return path.suffix.lower().lstrip(".")


# --------------------------------------------------------------------------- the disk


def own_file(settings: Settings, path: str) -> Path:
    """A file the person may rename or delete: one of theirs, never a database or a working file."""
    target = source_file(settings, path)
    if not _is_own(target.relative_to(workspace_paths(settings)["root"])):
        raise DocumentError("този файл е служебен и не се пипа оттук")
    return target


def _is_own(place: Path) -> bool:
    parts = place.parts
    if any(part.startswith((".", "~$")) for part in parts) or (len(parts) > 1 and parts[0] in INSIDE):
        return False
    return parts[0] in PLACES or place.suffix.lower().lstrip(".") in {ending for endings in KINDS.values() for ending in endings}


def files_on_disk(settings: Settings) -> Iterator[Path]:
    root = workspace_paths(settings)["root"]
    for folder, folders, names in os.walk(root):
        top = Path(folder) == root
        folders[:] = sorted(name for name in folders if not name.startswith(".") and not (top and name in INSIDE) and not Path(folder, name).is_symlink())
        for name in names:
            path = Path(folder, name)
            if not path.is_symlink() and _is_own(path.relative_to(root)):
                yield path


def rename_file(settings: Settings, path: str, name: str) -> dict[str, Any]:
    """The same file under another name, in its folder and with its own ending."""
    source = own_file(settings, path)
    wanted = safe_name(name.strip())
    if Path(wanted).suffix.lower() != source.suffix.lower():
        wanted += source.suffix
    target = resolve_inside(source.parent, wanted)
    if target == source:
        return entry(settings, source)
    # На диск без разлика между големи и малки букви това е същият файл.
    if target.exists() and not target.samefile(source):
        raise DocumentError(f"вече има файл {wanted}")
    source.rename(target)
    return entry(settings, target)


def trash_file(settings: Settings, path: str) -> dict[str, Any]:
    """Put a file aside. It can be brought back with the ticket this returns."""
    source = own_file(settings, path)
    place = relative(settings, source)
    ticket = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-%f")
    target = workspace_paths(settings)["root"] / TRASH / ticket / place
    target.parent.mkdir(parents=True, exist_ok=True)
    source.rename(target)
    return {"path": place, "name": source.name, "trash": ticket}


def restore_file(settings: Settings, ticket: str) -> dict[str, Any]:
    root = workspace_paths(settings)["root"]
    folder = root / TRASH / safe_name(ticket)
    source = next((item for item in folder.rglob("*") if item.is_file()), None) if folder.is_dir() else None
    if source is None:
        raise DocumentError("този файл вече го няма в кошчето")
    with new_file(resolve_inside(root, source.parent.relative_to(folder).as_posix()), source.name) as target:
        source.replace(target)
    shutil.rmtree(folder, ignore_errors=True)
    return entry(settings, target)


def entry(settings: Settings, path: Path) -> dict[str, Any]:
    info = path.stat()
    return {
        "path": relative(settings, path), "name": path.name, "type": "file", "kind": shown_kind(path), "bytes": info.st_size,
        "modified": datetime.fromtimestamp(info.st_mtime, timezone.utc).isoformat(timespec="seconds"),
    }


# --------------------------------------------------------------------------- the index


def _stands(word: str, words: list[str]) -> bool:
    """A short stem is the start of a word: „наем“ is also in „наемна“. The SQL does the same with :*."""
    return any(item.startswith(word) for item in words) if len(word) < 5 and not word[0].isdigit() else word in words


class MemoryIndex:
    """The same questions as in Postgres, answered from memory. For a run without a database and for the tests."""

    def __init__(self) -> None:
        self.rows: dict[tuple[str | None, str], dict[str, Any]] = {}

    def _of(self, owner: str | None, kinds: list[str] | None = None) -> list[dict[str, Any]]:
        return [row for (whose, _path), row in self.rows.items() if whose == owner and (not kinds or row["kind"] in kinds)]

    def library_index(self, owner: str | None) -> dict[str, dict[str, Any]]:
        return {row["path"]: {**row, "has_vector": row.get("embedding") is not None} for row in self._of(owner)}

    def save_library_file(self, owner: str | None, row: dict[str, Any]) -> None:
        before = self.rows.get((owner, row["path"])) or {}
        self.rows[(owner, row["path"])] = {**row, "embedding": before.get("embedding") if before.get("sha256") == row["sha256"] else None}

    def drop_library_files(self, owner: str | None, paths: list[str]) -> None:
        for path in paths:
            self.rows.pop((owner, path), None)

    def match_library(self, owner: str | None, words: list[str], kinds: list[str]) -> list[dict[str, Any]]:
        found = []
        for row in self._of(owner, kinds):
            hits = {place: [word for word in words if _stands(word, row[column].split())] for place, column in (("in_name", "name_words"), ("in_body", "body_words"))}
            if not words or hits["in_name"] or hits["in_body"]:
                found.append({key: row[key] for key in ("path", "name", "kind", "bytes", "modified")} | hits)
        return sorted(found, key=lambda row: -row["modified"])[:2000]

    def near_library(self, owner: str | None, vector: list[float], kinds: list[str], limit: int = 10) -> list[dict[str, Any]]:
        def cosine(other: list[float]) -> float:
            size = math.sqrt(sum(a * a for a in vector)) * math.sqrt(sum(b * b for b in other))
            return sum(a * b for a, b in zip(vector, other, strict=True)) / size if size else 0.0

        rows = [{key: row[key] for key in ("path", "name", "kind", "bytes", "modified")} | {"cosine": cosine(row["embedding"])} for row in self._of(owner, kinds) if row.get("embedding")]
        return sorted(rows, key=lambda row: -row["cosine"])[:limit]

    def library_bodies(self, owner: str | None, paths: list[str]) -> dict[str, str]:
        return {row["path"]: row["body"] for row in self._of(owner) if row["path"] in paths}

    def set_library_vector(self, owner: str | None, path: str, vector: list[float]) -> None:
        if row := self.rows.get((owner, path)):
            row["embedding"] = list(vector)


class FileLibrary:
    def __init__(self, settings: Settings, db: Any | None = None, embeddings: Any | None = None, settings_for: Callable[[str | None], Settings] | None = None) -> None:
        self.settings = settings
        self.index = db if hasattr(db, "match_library") else MemoryIndex()
        self.embeddings = embeddings
        self.settings_for = settings_for or (lambda _agent_id: settings)
        self._locks: dict[str | None, threading.Lock] = {}
        self._guard = threading.Lock()

    def scope(self, agent_id: str | None) -> tuple[Settings, str | None]:
        """(the folder, whose rows). A shared agent reads the common folder and the rows without an owner."""
        scoped = self.settings_for(agent_id)
        own = scoped.onyx_workspace_dir != self.settings.onyx_workspace_dir
        return scoped, str(agent_id) if own else None

    def _lock(self, owner: str | None) -> threading.Lock:
        with self._guard:
            return self._locks.setdefault(owner, threading.Lock())

    # ------------------------------------------------------------------ keeping up with the disk

    def refresh(self, agent_id: str | None, seconds: float = SEARCH_SECONDS, thorough: bool = False) -> int:
        """Read what is new or changed since the last time, forget what is gone. Returns how many files still wait.

        A search does this first, so a file made a second ago is found. ``thorough`` is the pass in the background:
        it also reads the text on pictures and comes back to long scans.
        """
        scoped, owner = self.scope(agent_id)
        lock = self._lock(owner)
        if not lock.acquire(timeout=seconds):
            return 1
        try:
            known = self.index.library_index(owner)
            disk = {relative(scoped, path): path for path in files_on_disk(scoped)}
            if gone := [path for path in known if path not in disk]:
                self.index.drop_library_files(owner, gone)
            changed = [(path, target) for path, target in disk.items() if self._changed(known.get(path), target, thorough)]
            changed.sort(key=lambda item: -_modified(item[1]))
            end, pictures = time.monotonic() + seconds, 0
            for number, (path, target) in enumerate(changed):
                left = end - time.monotonic()
                if left <= 0:
                    return len(changed) - number
                picture = shown_kind(target) in KINDS["picture"]
                pictures += picture
                self._read(scoped, owner, path, target, min(left, 90 if thorough else 12), text=not picture or (thorough and pictures <= PICTURES_A_PASS))
            return 0
        finally:
            lock.release()

    @staticmethod
    def _changed(row: dict[str, Any] | None, target: Path, thorough: bool) -> bool:
        try:
            info = target.stat()
        except OSError:
            return False
        if row is None or row["bytes"] != info.st_size or abs(row["modified"] - info.st_mtime) > 0.001 or (thorough and not row["complete"]):
            return True
        # Еднакъв размер в същата секунда още може да е нов текст. Хешът го хваща.
        return bool(row.get("sha256")) and row["sha256"] != _sha(target)

    def _read(self, settings: Settings, owner: str | None, path: str, target: Path, seconds: float, text: bool) -> None:
        try:
            info = target.stat()
            body, complete = _text(settings, target, info.st_size, seconds) if text else ("", False)
            name = f"{target.stem} {' '.join(Path(path).parts[1:-1])}"
            self.index.save_library_file(owner, {
                "path": path, "name": target.name, "kind": shown_kind(target), "bytes": info.st_size, "modified": info.st_mtime, "sha256": _sha(target),
                "body": body.replace("\x00", "")[:BODY_CHARS], "complete": complete,
                "name_words": " ".join(sorted(words_of(re.sub(r"[_\W]+", " ", name)))), "body_words": " ".join(sorted(stems(body[:BODY_CHARS]))),
            })
        except OSError:
            log.info("файлът %s изчезна, докато се четеше", path)

    async def learn(self, agent_id: str | None, limit: int = 30) -> int:
        """Vectors for files without one, so „наемът на Колев“ also finds „месечна вноска“. Stops when the model is away."""
        if self.embeddings is None:
            return 0
        _scoped, owner = self.scope(agent_id)
        known = await asyncio.to_thread(self.index.library_index, owner)
        waiting = [path for path, row in known.items() if not row["has_vector"]][:limit]
        bodies = await asyncio.to_thread(self.index.library_bodies, owner, waiting)
        done = 0
        for path in waiting:
            body = bodies.get(path) or ""
            if len(body) < 40:
                continue
            try:
                vector = await asyncio.wait_for(self.embeddings.embed(f"{Path(path).stem}\n{body[:1500]}"), 30)
            except Exception:  # noqa: BLE001 - без вектори търсенето по думи пак работи
                log.info("векторите на файловете чакат")
                break
            await asyncio.to_thread(self.index.set_library_vector, owner, path, vector)
            done += 1
        return done

    async def keep_up(self, agents: list[str | None]) -> None:
        """The pass in the background, after a start and after an upload."""
        for agent_id in agents:
            try:
                await asyncio.to_thread(self.refresh, agent_id, 600, True)
                await self.learn(agent_id)
            except Exception:  # noqa: BLE001 - индексът се наваксва и при следващото търсене
                log.warning("файловете не се прочетоха докрай", exc_info=True)

    # ------------------------------------------------------------------ search

    async def search(self, agent_id: str | None, query: str = "", kind: str = "", limit: int = 8, names: list[str] | None = None) -> dict[str, Any]:
        """The files that fit best, with the place in the text where the words stand. Without words: the newest.

        With names (or numbers) each file also says whether all of them stand in it; a stem alone is too weak for a surname.
        """
        kinds, limit = kinds_of(kind), max(1, min(int(limit or 8), 50))
        scoped, owner = self.scope(agent_id)
        waiting = await asyncio.to_thread(self.refresh, agent_id)
        asked = stems(query) - _ASK
        ways = {word: {word, *stems(latin(part)), *(stems(cyrillic(part)) if part.isascii() else ())} for part in re.findall(r"[A-Za-zА-Яа-я0-9]+", query) for word in stems(part) if word in asked}
        flat = sorted({way for group in ways.values() for way in group})
        if query.strip() and not flat and not kinds:
            flat = sorted(stems(query))
            ways = {word: {word} for word in flat}
        rows = await asyncio.to_thread(self.index.match_library, owner, flat, kinds)
        found = ranked(rows, ways) if flat else [{**row, "score": 0.0, "words": []} for row in rows]
        if flat and self.embeddings is not None and (not found or len(found[0]["words"]) < len(ways)):
            found = await self._with_near(owner, query, kinds, found)
        # Изтритото между прочита и търсенето не се предлага.
        found = [row for row in found if (scoped.onyx_workspace_dir / row["path"]).is_file()]
        top = found[: max(limit, 20) if names else limit]
        bodies = await asyncio.to_thread(self.index.library_bodies, owner, [row["path"] for row in top])
        if names:
            top = [{**row, "named": names_in(names, f"{row['name']}\n{bodies.get(row['path']) or ''}")} for row in top]
            top = sorted(top, key=lambda row: not row["named"])[:limit]
        files = [
            {
                "path": row["path"], "name": row["name"], "kind": row["kind"], "bytes": row["bytes"],
                "modified": datetime.fromtimestamp(row["modified"], timezone.utc).isoformat(timespec="seconds"),
                "snippet": snippet(bodies.get(row["path"]) or "", set(flat)),
                "all_words": bool(ways) and len(row["words"]) == len(ways),
                # Подобен по смисъл файл без нито една от думите не е намереното и се казва.
                **({"near": True} if flat and not row["words"] else {}),
                **({"named": row["named"], "words": row["words"]} if names else {}),
            }
            for row in top
        ]
        note = f" Още {waiting} файла чакат да бъдат прочетени." if waiting else ""
        summary = (f"Намерени са {len(found)}." if len(found) != 1 else "Намерен е 1 файл.") if found else "Няма такъв файл."
        if flat and found and not any(row["words"] for row in found):
            summary = "Няма файл с тези думи. Изброените само приличат по смисъл."
        return {"read": True, "query": query, "files": files, "total": len(found), "summary": summary + note}

    async def _with_near(self, owner: str | None, query: str, kinds: list[str], found: list[dict[str, Any]]) -> list[dict[str, Any]]:
        try:
            vector = await asyncio.wait_for(self.embeddings.embed(query), 10)
            near = await asyncio.to_thread(self.index.near_library, owner, vector, kinds, 5)
        except Exception:  # noqa: BLE001 - смисълът е добавка към думите
            return found
        have = {row["path"] for row in found}
        return [*found, *({**row, "score": 0.0, "words": []} for row in near if row["cosine"] >= NEAR and row["path"] not in have)]


def ranked(rows: list[dict[str, Any]], ways: dict[str, set[str]]) -> list[dict[str, Any]]:
    """Files with all the words come first; a rare word weighs more than one that stands everywhere; the name more than the text."""
    hits = [({word for word, group in ways.items() if group & set(row["in_name"])}, {word for word, group in ways.items() if group & set(row["in_body"])}) for row in rows]
    common = {word: sum(word in name or word in body for name, body in hits) for word in ways}

    def weight(word: str) -> float:
        return 1 + math.log((1 + len(rows)) / (1 + common[word]))

    scored = [
        {**row, "words": sorted(name | body), "score": sum(weight(word) * (1.4 if word in name else 1.0) for word in name | body)}
        for row, (name, body) in zip(rows, hits, strict=True)
    ]
    best = max((row["score"] for row in scored), default=0)
    # Файл само с най-обикновената дума не е отговор, щом друг има и рядката.
    return sorted((row for row in scored if row["score"] >= best * 0.45), key=lambda row: (-len(row["words"]), -row["score"], -row["modified"]))


def snippet(body: str, words: set[str], size: int = 220) -> str:
    """The line that has most of the words, without sentences that try to command the assistant."""
    lines = [re.sub(r"^#+ ", "", re.sub(r"\s+", " ", line).strip()) for line in without_orders(body).splitlines()]
    lines = [line for line in lines if line]
    if not lines:
        return ""
    best = max(range(len(lines)), key=lambda at: (len(stems(lines[at]) & words), -at))
    line = lines[best]
    if len(line) > size:
        starts = [match.start() for match in re.finditer(r"\w+", line) if stems(match[0]) & words]
        start = max(0, (starts[0] if starts else 0) - size // 3)
        line = ("…" if start else "") + line[start : start + size].strip() + ("…" if start + size < len(line) else "")
    elif best + 1 < len(lines) and len(line) + len(lines[best + 1]) < size:
        line = f"{line} · {lines[best + 1]}"
    return line


def _text(settings: Settings, target: Path, size: int, seconds: float) -> tuple[str, bool]:
    """(text, read to the end). A file that cannot be read is found by its name."""
    if target.suffix.lower() not in doc_read.READABLE or not size or size > READ_BYTES:
        return "", True
    try:
        found = doc_read.load(settings, target, seconds=seconds)
    except DocumentError:
        return "", True
    except Exception:  # noqa: BLE001 - един повреден файл не спира останалите
        log.info("файлът %s не се разчете", target.name)
        return "", True
    return doc_blocks.to_text(found.blocks), not found.missing


def _modified(path: Path) -> float:
    try:
        return path.stat().st_mtime
    except OSError:
        return 0.0


def _sha(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()
