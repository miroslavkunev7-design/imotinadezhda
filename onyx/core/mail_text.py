"""Letters: read any mail as plain text, and write one with Cyrillic headers, a reply and an attachment."""

from __future__ import annotations

import mimetypes
import re
from email import policy
from email.message import EmailMessage
from email.parser import BytesParser
from email.utils import make_msgid, parseaddr, parsedate_to_datetime
from typing import Any

from bs4 import BeautifulSoup

from core.connector_base import ConnectorError, addresses, item, text_of, title_of

MAX_TEXT = 20_000


def read_letter(raw: bytes, id: str, received: Any = None, complete: bool = True, snippet: bool = False, **more: Any) -> dict[str, Any]:
    letter = BytesParser(policy=policy.default).parsebytes(raw)
    body = letter_text(letter)
    try:
        when = received or parsedate_to_datetime(str(letter["date"] or ""))
    except (TypeError, ValueError):
        when = received
    return item(
        id,
        _header(letter, "subject"),
        " ".join(body.split())[:200] if snippet else body[:MAX_TEXT],
        when,
        kind="mail",
        complete=complete and not snippet and len(body) <= MAX_TEXT,
        **{"from": _header(letter, "from"), "to": _header(letter, "to")},
        files=[name for part in _attachments(letter) if (name := part.get_filename())],
        message_id=_header(letter, "message-id"),
        **more,
    )


def _header(letter: Any, name: str) -> str:
    try:
        return " ".join(str(letter[name] or "").split())
    except (ValueError, IndexError, AttributeError):
        return ""


def _attachments(letter: Any) -> list[Any]:
    return [part for part in letter.walk() if part.get_content_disposition() == "attachment"]


def letter_text(letter: Any) -> str:
    """The plain text of the letter, or the HTML one without its tags."""
    for kind in ("plain", "html"):
        part = letter.get_body(preferencelist=(kind,)) if hasattr(letter, "get_body") else None
        if part is None:
            continue
        try:
            text = part.get_content()
        except (LookupError, UnicodeDecodeError, KeyError):
            text = (part.get_payload(decode=True) or b"").decode("utf-8", errors="replace")
        text = plain(text) if kind == "html" else text
        if text.strip():
            return re.sub(r"\n{3,}", "\n\n", text.replace("\r\n", "\n")).strip()
    return ""


def plain(html: str) -> str:
    soup = BeautifulSoup(html, "lxml")
    for tag in soup(["script", "style", "head", "title"]):
        tag.decompose()
    return "\n".join(line for line in (part.strip() for part in soup.get_text("\n").splitlines()) if line)


def write_letter(args: dict[str, Any], sender: str, original: dict[str, Any] | None = None, attachment: tuple[str, bytes] | None = None) -> EmailMessage:
    """A whole RFC 822 letter. An answer keeps the thread and, without another address, goes to who wrote."""
    to = args.get("to") or (parseaddr(original.get("from") or "")[1] if original else "")
    subject = title_of(args)
    if original and not subject:
        subject = original["title"] if original["title"].lower().startswith("re:") else f"Re: {original['title']}"
    if not subject:
        raise ConnectorError("кажи темата на писмото")
    if not text_of(args):
        raise ConnectorError("кажи какво да пише в писмото")
    letter = EmailMessage(policy=policy.SMTP)
    try:
        letter["To"] = ", ".join(addresses(to))
        if args.get("cc"):
            letter["Cc"] = ", ".join(addresses(args["cc"]))
        if sender:
            letter["From"] = sender
        letter["Subject"] = subject
        letter["Message-ID"] = make_msgid(domain=sender.rpartition("@")[2] or "onyx.local")
        if original and original.get("message_id"):
            letter["In-Reply-To"] = letter["References"] = original["message_id"]
    except ConnectorError:
        raise
    except ValueError as exc:
        raise ConnectorError("адресът или темата имат непозволени знаци") from exc
    letter.set_content(text_of(args) + "\n")
    if attachment:
        kind, _encoding = mimetypes.guess_type(attachment[0])
        main, _, sub = (kind or "application/octet-stream").partition("/")
        # Без кодировката пощата на получателя показва кирилицата в текстов файл като въпросителни.
        params = {"charset": "utf-8"} if main == "text" and _is_utf8(attachment[1]) else None
        letter.add_attachment(attachment[1], maintype=main, subtype=sub, filename=attachment[0], params=params)
    return letter


def _is_utf8(content: bytes) -> bool:
    try:
        content.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True
