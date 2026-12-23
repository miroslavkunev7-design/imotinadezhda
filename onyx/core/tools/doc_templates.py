"""Templates with {{places}} to fill: four of our own and the ones the owner uploads. What is not given stays blank and is asked for."""

from __future__ import annotations

import json
import re
from copy import deepcopy
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any, BinaryIO

from core.config import Settings
from core.textmatch import evidence_numbers, latin, stems
from core.tools import doc_blocks, doc_edit, doc_office, doc_render
from core.tools.doc_blocks import open_docx
from core.tools.doc_io import DocumentError, date_text, named, new_file, relative, resolve_inside, safe_name, workspace_paths, written

OWN = Path(__file__).resolve().parents[1] / "assets" / "templates"
PLACE = re.compile(r"\{\{\s*([^{}]+?)\s*\}\}")
BLANK = "……………………"
FILLS = ".fills"
LETTERHEAD = "бланка"
BUILT_IN = "onyx:"
NOTE = "Образецът е общ. Преди подписване го прегледай с юрист."
_TODAY = re.compile(r"(?i)днес|днешна(?:та)? дата|today")


# --------------------------------------------------------------------------- which templates there are


def templates_folder(settings: Settings) -> Path:
    return workspace_paths(settings)["root"] / "templates"


def list_templates(settings: Settings) -> list[dict[str, Any]]:
    """The agent's own templates first, then the ones that come with Onyx. A broken file is shown as such.

    A Word file with {{places}} that was simply uploaded is a template too: people do not think in folders.
    """
    root = workspace_paths(settings)["root"]
    rows = []
    for folder in (root / "templates", root / "uploads"):
        files = [path for path in folder.glob("*.docx") if not path.name.startswith((".", "~"))] if folder.is_dir() else []
        for path in sorted(files, key=lambda item: -item.stat().st_mtime)[:60]:
            info = path.stat()
            fields, head, error = _own_file(str(path), info.st_mtime_ns, info.st_size)
            letterhead = path.stem.lower().startswith(LETTERHEAD)
            if folder.name == "uploads" and (not fields or letterhead):
                continue
            row = {"id": relative(settings, path), "name": path.stem, "title": _title(path.stem), "own": True, "path": relative(settings, path), "letterhead": letterhead, "fields": list(fields), "head": head}
            rows.append(row | ({"error": error} if error else {}))
    taken = {_key(row["name"]) for row in rows}
    return rows + [
        {"id": f"{BUILT_IN}{path.stem}", "name": path.stem, "title": _title(path.stem), "own": False, "letterhead": False, "fields": list(_own_fields(path)), "head": ""}
        for path in sorted(OWN.glob("*.md")) if _key(path.stem) not in taken
    ]


@lru_cache(maxsize=256)
def _own_file(path: str, _changed: int, _size: int) -> tuple[tuple[str, ...], str, str]:
    """(places, first line, error) of a Word file. Opened again only when it changes."""
    try:
        document = open_docx(Path(path))
    except DocumentError as exc:
        return (), "", str(exc)
    return tuple(fields_of(document)), next((line.text.strip()[:120] for line in document.paragraphs if line.text.strip()), ""), ""


def _title(stem: str) -> str:
    text = re.sub(r"[-_]+", " ", stem).strip()
    return text[:1].upper() + text[1:]


def _key(name: str) -> str:
    return re.sub(r"[\s_\-–]+", " ", str(name)).strip().lower()


@lru_cache(maxsize=16)
def _own_fields(path: Path) -> tuple[str, ...]:
    return tuple(dict.fromkeys(match[1] for match in PLACE.finditer(path.read_text(encoding="utf-8"))))


def fields_of(document: Any) -> list[str]:
    found = []
    for paragraph in doc_edit.paragraphs_of(document):
        found += [match[1] for match in PLACE.finditer("".join(node.text or "" for node in doc_edit.texts_of(paragraph)))]
    return list(dict.fromkeys(found))


def find_template(settings: Settings, wanted: str) -> dict[str, Any]:
    """The template a person names: „договора за наем“, „протокол“, or its id from the list."""
    rows = [row for row in list_templates(settings) if not row["letterhead"] and not row.get("error")]
    wanted = str(wanted or "").strip()
    if exact := next((row for row in rows if wanted in {row["id"], f"{row['name']}.docx"}), None):
        return exact
    if not _key(wanted):
        raise DocumentError(f"кажи кой шаблон. Има: {_names(rows)}")
    best = closest(rows, wanted)
    if not best:
        raise DocumentError(f"няма шаблон „{wanted}“. Има: {_names(rows)}. Можеш да качиш и свой")
    if len(best) > 1:
        raise DocumentError(f"кой от шаблоните: {', '.join(row['title'] for row in best)}?")
    return best[0]


def closest(rows: list[dict[str, Any]], words: str, least: float = 0.5) -> list[dict[str, Any]]:
    """The templates whose name stands in the words, several when they are equally close. An own one wins over ours."""
    said = stems(words) | stems(latin(words))

    def share(name: set[str]) -> float:
        return len(name & said) / len(name) if name else 0.0

    scored = []
    for row in rows:
        # „dogovor-naem.docx“ и файл „образец 2“ със заглавие „Договор за наем …“ са същият договор.
        head = list(dict.fromkeys(stem for word in row.get("head", "").split() for stem in stems(word)))[:2]
        score = max(share(stems(_key(row["name"]))), share(set(head)) if len(head) > 1 else 0.0)
        if score >= least:
            scored.append((score + (0.35 if row["own"] else 0), row))
    top = max((score for score, _row in scored), default=0)
    return [row for score, row in scored if score > top - 0.01]


def _names(rows: list[dict[str, Any]]) -> str:
    return ", ".join(row["title"] for row in rows)


def template_document(settings: Settings, row: dict[str, Any]) -> Any:
    if row["own"]:
        return open_docx(resolve_inside(workspace_paths(settings)["root"], row["path"]))
    text = (OWN / f"{row['name']}.md").read_text(encoding="utf-8")
    return doc_render.to_docx(doc_blocks.from_markdown(text), row["title"])


def template_copy(settings: Settings, name: str) -> dict[str, Any]:
    """An own copy of a template that comes with Onyx, to change it in Word."""
    row = find_template(settings, name)
    if row["own"]:
        return written(settings, resolve_inside(workspace_paths(settings)["root"], row["path"]), row["title"])
    with new_file(templates_folder(settings), f"{row['name']}.docx") as target:
        template_document(settings, row).save(str(target))
    return written(settings, target, f"{row['title']}: вече имаш свое копие")


def save_template(settings: Settings, filename: str, source: BinaryIO) -> dict[str, Any]:
    """An uploaded Word file. It must have places to fill, or be the company's own sheet."""
    name = safe_name(Path(filename.replace("\\", "/")).name)
    if Path(name).suffix.lower() != ".docx":
        raise DocumentError("шаблонът трябва да е Word файл (.docx)")
    data = source.read()
    if len(data) > settings.onyx_upload_max_mb * 1024 * 1024:
        raise DocumentError(f"файлът е твърде голям: най-много {settings.onyx_upload_max_mb} MB")
    with new_file(templates_folder(settings), name) as target:
        target.write_bytes(data)
        fields = fields_of(open_docx(target))
        letterhead = target.stem.lower().startswith(LETTERHEAD)
        if not fields and not letterhead:
            raise DocumentError("във файла няма места за попълване. Напиши ги така: {{наемател}}, {{наем}}")
    return {"name": target.stem, "title": _title(target.stem), "own": True, "path": relative(settings, target), "letterhead": letterhead, "fields": fields}


# --------------------------------------------------------------------------- filling


def fill_template(settings: Settings, template: str = "", values: dict[str, Any] | None = None, output_name: str | None = None, kind: str = "docx", path: str = "", conversation: str = "") -> dict[str, Any]:
    """A filled document in outputs/. ``path`` is one filled before: the new values are added to those it already has."""
    given = dict(values or {}) if isinstance(values, dict) else {}
    if path:
        before = _remembered(settings, path)
        template, given = str(before["template"]), {**before["values"], **given}
        output_name = output_name or Path(path).name
    kind = {"word": "docx", "": "docx"}.get(str(kind or "").lower().lstrip("."), str(kind).lower().lstrip("."))
    if kind not in {"docx", "pdf"}:
        raise DocumentError("попълненият документ може да е Word или PDF")
    row = find_template(settings, template)
    document = template_document(settings, row)
    fields = fields_of(document)
    ready, unused = match_values(fields, given)
    missing = [field for field in dict.fromkeys(field.partition(".")[0] for field in fields) if field not in ready]
    if len(missing) == len({field.partition(".")[0] for field in fields}):
        raise DocumentError(f"за „{row['title']}“ още нямам нито една стойност. Нужни са: {', '.join(missing)}")
    _fill_rows(document, ready)
    for paragraph in doc_edit.paragraphs_of(document):
        _fill_paragraph(paragraph, ready)
    name = named(Path(output_name).with_suffix("").name if output_name else None, _file_title(row, ready), f".{kind}")
    with new_file(workspace_paths(settings)["outputs"], name) as target:
        if kind == "docx":
            document.save(str(target))
        else:
            _as_pdf(document, target, row["title"])
    _remember(settings, target, {"template": row["id"], "values": ready, "missing": missing, "conversation": conversation})
    summary = f"{row['title']}: попълнени са {len(ready)} от {len(ready) + len(missing)} места."
    if missing:
        summary += f" Празни останаха: {', '.join(missing)}."
    note = {} if row["own"] else {"note": NOTE}
    return written(settings, target, summary, template=row["title"], filled=ready, missing=missing, unused=unused, **note)


def _file_title(row: dict[str, Any], values: dict[str, Any]) -> str:
    who = next((str(values[key]) for key in ("наемател", "възложител", "клиент", "купувач", "имот") if isinstance(values.get(key), str)), "")
    return f"{row['title']} {who}"[:80].strip()


def _as_pdf(document: Any, target: Path, title: str) -> None:
    if doc_office.available():
        draft = target.with_name(f".{target.stem}.docx")
        try:
            document.save(str(draft))
            doc_office.office_convert(draft, target)
        finally:
            draft.unlink(missing_ok=True)
        return
    doc_render.to_pdf(doc_blocks.from_docx(document), target, title)


def match_values(fields: list[str], given: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """({place: value}, names that fit no place). „Наемател“, „наемател“ and „име на наемателя“ are the same place."""
    names = list(dict.fromkeys(field.partition(".")[0] for field in fields))
    ready: dict[str, Any] = {}
    unused = []
    for name, value in given.items():
        if value in (None, "", [], {}):
            continue
        field = next((item for item in names if _key(item) == _key(name)), None)
        if field is None:
            words = stems(_key(name)) - {"име", "имена"}
            close = [item for item in names if item not in ready and words and stems(_key(item)) == words]
            field = close[0] if len(close) == 1 else None
        if field is None:
            unused.append(str(name))
            continue
        ready[field] = value if isinstance(value, list) else _shown(value)
    return ready, unused


def _shown(value: Any) -> str:
    if isinstance(value, date):
        return date_text(value)
    text = str(value).strip()
    return f"{date_text(date.today())} г." if _TODAY.fullmatch(text) else text


def _fill_paragraph(paragraph: Any, values: dict[str, Any]) -> None:
    nodes = doc_edit.texts_of(paragraph)
    joined = "".join(node.text or "" for node in nodes)
    spans = []
    for match in PLACE.finditer(joined):
        value = values.get(match[1])
        spans.append((match.start(), match.end(), value if isinstance(value, str) else BLANK))
    if spans:
        doc_edit.put_spans(nodes, spans)


def _fill_rows(document: Any, values: dict[str, Any]) -> None:
    """A row with {{опис.вещ}} is repeated for every item of the list „опис“."""
    from docx.oxml.ns import qn

    for row in list(document.element.body.iter(qn("w:tr"))):
        text = "".join(node.text or "" for node in row.iter(qn("w:t")))
        groups = {match[1].partition(".")[0] for match in PLACE.finditer(text) if "." in match[1]}
        if len(groups) != 1:
            continue
        group = groups.pop()
        items = values.get(group)
        if not isinstance(items, list) or not items:
            continue
        columns = [match[1].partition(".")[2] for match in PLACE.finditer(text) if "." in match[1]]
        for item in items:
            copy = deepcopy(row)
            row.addprevious(copy)
            for paragraph in copy.iter(qn("w:p")):
                _fill_paragraph(paragraph, {**values, **_item(group, columns, item)})
        row.getparent().remove(row)


def _item(group: str, columns: list[str], item: Any) -> dict[str, str]:
    if isinstance(item, dict):
        given = {_key(key): _shown(value) for key, value in item.items() if value not in (None, "")}
        return {f"{group}.{column}": given[_key(column)] for column in columns if _key(column) in given}
    cells = item if isinstance(item, (list, tuple)) else [item]
    return {f"{group}.{column}": _shown(value) for column, value in zip(columns, cells, strict=False) if value not in (None, "")}


def _remember(settings: Settings, target: Path, record: dict[str, Any]) -> None:
    """What was put in, so a later „наемодателят е Георги Колев“ fills the next blank of the same document."""
    folder = workspace_paths(settings)["root"] / FILLS
    folder.mkdir(parents=True, exist_ok=True)
    (folder / f"{target.name}.json").write_text(json.dumps(record, ensure_ascii=False), encoding="utf-8")


def last_fill(settings: Settings, conversation: str) -> dict[str, Any] | None:
    """The document filled last in this conversation, while its file is still there."""
    folder = workspace_paths(settings)["root"] / FILLS
    for item in sorted(folder.glob("*.json"), key=lambda path: -path.stat().st_mtime)[:20] if conversation and folder.is_dir() else []:
        try:
            record = json.loads(item.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        path = f"outputs/{item.name.removesuffix('.json')}"
        if record.get("conversation") == conversation and (workspace_paths(settings)["root"] / path).is_file():
            return {**record, "path": path}
    return None


def _remembered(settings: Settings, path: str) -> dict[str, Any]:
    name = safe_name(Path(path).name)
    try:
        saved = json.loads((workspace_paths(settings)["root"] / FILLS / f"{name}.json").read_text(encoding="utf-8"))
        return {"template": saved["template"], "values": dict(saved["values"])}
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise DocumentError(f"{name} не е попълнен от шаблон. Кажи кой шаблон да ползвам") from exc


# --------------------------------------------------------------------------- values from the person's words


def grounded(values: Any, words: str) -> dict[str, Any]:
    """Only what the person really said: every number and every word of a value must stand in the message."""
    if not isinstance(values, dict):
        return {}
    known, numbers = stems(words), evidence_numbers(words)
    lowered = re.sub(r"\s+", " ", words.lower())

    def said(value: Any) -> bool:
        text = re.sub(r"\s+", " ", str(value)).strip().lower()
        if not text or PLACE.search(text):
            return False
        if text in lowered or _TODAY.fullmatch(text) and _TODAY.search(lowered):
            return True
        return bool(stems(text)) and stems(text) <= known and evidence_numbers(text) <= numbers

    kept: dict[str, Any] = {}
    for name, value in values.items():
        if isinstance(value, list):
            rows = [{key: cell for key, cell in row.items() if said(cell)} if isinstance(row, dict) else row for row in value if isinstance(row, dict) or said(row)]
            if rows := [row for row in rows if row]:
                kept[str(name)] = rows
        elif isinstance(value, (str, int, float)) and not isinstance(value, bool) and said(value):
            kept[str(name)] = value
    return kept


__all__ = ["fill_template", "find_template", "grounded", "list_templates", "save_template", "template_copy"]
