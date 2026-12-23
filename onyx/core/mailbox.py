"""A real mailbox by IMAP and SMTP with an app password. No Google project and no foreign service in between."""

from __future__ import annotations

import imaplib
import re
import smtplib
import socket
import ssl
from collections.abc import Callable, Iterator
from contextlib import contextmanager, suppress
from datetime import datetime, timedelta, timezone
from time import mktime
from typing import Any

from core.connector_base import SYNC_LIMIT, BaseAdapter, Changes, ConnectorError, limit_of, need, utc_now
from core.mail_text import read_letter, write_letter
from core.tools.ssrf import SSRFError, assert_safe_url

TIMEOUT = 20
HOSTS = {
    ("gmail.com", "googlemail.com"): ("imap.gmail.com", "smtp.gmail.com", 465),
    ("abv.bg", "gyuvetch.bg"): ("imap.abv.bg", "smtp.abv.bg", 465),
    ("mail.bg",): ("imap.mail.bg", "smtp.mail.bg", 465),
    ("yahoo.com", "yahoo.co.uk"): ("imap.mail.yahoo.com", "smtp.mail.yahoo.com", 465),
    ("icloud.com", "me.com", "mac.com"): ("imap.mail.me.com", "smtp.mail.me.com", 587),
}
MICROSOFT = {"outlook.com", "hotmail.com", "live.com", "msn.com"}
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def mail_hosts(credentials: dict[str, Any]) -> tuple[str, str, int]:
    """The servers of this address: the known ones, or what the person filled in."""
    domain = str(credentials.get("email") or "").strip().lower().rpartition("@")[2]
    known = next((hosts for names, hosts in HOSTS.items() if domain in names), None)
    if domain in MICROSOFT:
        raise ConnectorError("Outlook и Hotmail вече не приемат парола от други програми, затова тази поща не може да се свърже така")
    imap = str(credentials.get("imap_host") or (known[0] if known else "")).strip().lower()
    smtp = str(credentials.get("smtp_host") or (known[1] if known else imap.replace("imap.", "smtp.", 1))).strip().lower()
    if not imap or not smtp:
        raise ConnectorError("не знам сървърите на тази поща; попълни ги от настройките на доставчика (IMAP и SMTP)")
    try:
        port = int(credentials.get("smtp_port") or (known[2] if known else 465))
    except (TypeError, ValueError):
        port = 0
    if port not in {465, 587}:
        raise ConnectorError("портът за изпращане трябва да е 465 или 587")
    return imap, smtp, port


def _public(host: str) -> str:
    if not re.fullmatch(r"[a-z0-9][a-z0-9.-]{1,250}", host):
        raise ConnectorError("адресът на пощенския сървър не е верен")
    try:
        assert_safe_url(f"https://{host}/")
    except SSRFError as exc:
        raise ConnectorError(f"пощенският сървър не е позволен: {exc}") from exc
    return host


def open_imap(host: str) -> imaplib.IMAP4:
    return imaplib.IMAP4_SSL(_public(host), 993, ssl_context=ssl.create_default_context(), timeout=TIMEOUT)


def open_smtp(host: str, port: int) -> smtplib.SMTP:
    if port == 465:
        return smtplib.SMTP_SSL(_public(host), port, timeout=TIMEOUT, context=ssl.create_default_context())
    server = smtplib.SMTP(_public(host), port, timeout=TIMEOUT)
    server.starttls(context=ssl.create_default_context())
    return server


class MailAdapter(BaseAdapter):
    provider = "mail"
    name = "Пощата"
    writes = ("draft", "send")
    open_imap: Callable[[str], imaplib.IMAP4] = staticmethod(open_imap)
    open_smtp: Callable[[str, int], smtplib.SMTP] = staticmethod(open_smtp)

    @property
    def email(self) -> str:
        return str(self.credentials.get("email") or "").strip()

    def _password(self) -> str:
        # Google показва паролата за приложение на четворки с интервали между тях.
        password = str(self.credentials.get("password") or "")
        return re.sub(r"\s", "", password) if re.fullmatch(r"[a-z]{4}(?:\s?[a-z]{4}){3}", password.strip()) else password

    @contextmanager
    def _box(self, folder: str | None = "INBOX", readonly: bool = True) -> Iterator[imaplib.IMAP4]:
        host = mail_hosts(self.credentials)[0]
        if not self.email or not self._password():
            raise ConnectorError("попълни имейла и паролата за приложение")
        try:
            box = self.open_imap(host)
        except (OSError, imaplib.IMAP4.error) as exc:
            raise ConnectorError("няма връзка с пощенския сървър") from exc
        try:
            try:
                box.login(self.email, self._password())
            except (imaplib.IMAP4.error, UnicodeError) as exc:
                raise ConnectorError("пощата отказа вход: провери имейла и паролата за приложение (не обикновената парола)") from exc
            if folder:
                self._ok(box.select(folder, readonly=readonly))
            yield box
        except (socket.timeout, OSError, imaplib.IMAP4.error) as exc:
            raise ConnectorError("връзката с пощата прекъсна; опитай пак") from exc
        finally:
            with suppress(OSError, imaplib.IMAP4.error):
                box.logout()

    @staticmethod
    def _ok(answer: tuple[str, list[Any]]) -> list[Any]:
        if answer[0] != "OK":
            raise ConnectorError("пощата не прие заявката")
        return answer[1]

    def _uids(self, box: imaplib.IMAP4, *criteria: str) -> list[int]:
        data = self._ok(box.uid("SEARCH", *criteria))
        return sorted(int(uid) for uid in b" ".join(part for part in data if part).split())

    def _fetch(self, box: imaplib.IMAP4, uids: list[int], size: int, snippet: bool) -> list[dict[str, Any]]:
        if not uids:
            return []
        data = self._ok(box.uid("FETCH", ",".join(map(str, uids)), f"(UID INTERNALDATE BODY.PEEK[]<0.{size}>)"))
        stamp = self._validity(box)
        letters = []
        for index, part in enumerate(data):
            if not isinstance(part, tuple):
                continue
            # Номерът и датата може да са и след текста на писмото, според сървъра.
            after = data[index + 1] if index + 1 < len(data) and isinstance(data[index + 1], bytes) else b""
            head = part[0] + b" " + after
            uid = re.search(rb"UID (\d+)", head)
            when = imaplib.Internaldate2tuple(head)
            received = _moment(when) if when else None
            if uid:
                letters.append(read_letter(part[1], f"{stamp}-{int(uid[1])}", received, complete=len(part[1]) < size, snippet=snippet))
        order = {uid: place for place, uid in enumerate(uids)}
        return sorted(letters, key=lambda letter: order.get(_uid(letter["id"])[1], 0))

    @staticmethod
    def _validity(box: imaplib.IMAP4) -> str:
        found = box.response("UIDVALIDITY")[1]
        value = found[0].decode() if found and found[0] else ""
        # response() го дава само веднъж, а тук се чете за всяко писмо.
        box.untagged_responses.setdefault("UIDVALIDITY", [value.encode()])
        return value or "0"

    # ------------------------------------------------------------------ actions

    def health(self) -> dict[str, Any]:
        with self._box() as box:
            total = len(self._uids(box, "UNSEEN"))
        result = {"ok": True, "account": self.email, "unread": total}
        try:
            with self._smtp():
                return result
        except ConnectorError as exc:
            return {**result, "warning": f"четенето работи, но изпращането още не: {exc}"}

    def do_list(self, args: dict[str, Any]) -> dict[str, Any]:
        with self._box() as box:
            uids = self._uids(box, "UNSEEN" if args.get("unread") else "ALL")[-limit_of(args) :][::-1]
            return {"items": self._fetch(box, uids, 30_000, snippet=True)}

    def do_search(self, args: dict[str, Any]) -> dict[str, Any]:
        query = need(args, "query", "кажи какво да търся в пощата")
        with self._box() as box:
            uids = self._search(box, query)
            return {"items": self._fetch(box, uids[-limit_of(args) :][::-1], 30_000, snippet=True), "found": len(uids)}

    def _search(self, box: imaplib.IMAP4, query: str) -> list[int]:
        gmail = "gmail" in mail_hosts(self.credentials)[0]
        try:
            # Кирилицата минава само като отделен блок с байтове след командата.
            box.literal = query.encode("utf-8")
            return self._uids(box, "CHARSET", "UTF-8", "X-GM-RAW" if gmail else "TEXT")
        except (ConnectorError, imaplib.IMAP4.error):
            box.literal = None
        words = query.lower().split()
        recent = self._fetch(box, self._uids(box, "ALL")[-SYNC_LIMIT:], 30_000, snippet=False)
        found = [letter for letter in recent if all(word in f"{letter['title']} {letter.get('from')} {letter['body']}".lower() for word in words)]
        return [_uid(letter["id"])[1] for letter in found]

    def do_read(self, args: dict[str, Any]) -> dict[str, Any]:
        return {"item": self._letter(need(args, "id", "кажи кое писмо: първо ги потърси или изброй"))}

    def _letter(self, letter_id: str) -> dict[str, Any]:
        stamp, uid = _uid(letter_id)
        with self._box() as box:
            if stamp and stamp != self._validity(box):
                raise ConnectorError("пощата е пренаредена; потърси писмото отново")
            found = self._fetch(box, [uid], 400_000, snippet=False)
        if not found:
            raise ConnectorError("това писмо вече го няма в пощата")
        return found[0]

    def _written(self, args: dict[str, Any]) -> Any:
        original = self._letter(str(args["id"])) if args.get("id") else None
        attachment = self._files(str(args["file"])) if args.get("file") and self._files else None
        return write_letter(args, self.email, original, attachment)

    def do_draft(self, args: dict[str, Any]) -> dict[str, Any]:
        letter = self._written(args)
        with self._box(None) as box:
            folder = self._folder(box, b"\\Drafts")
            if not folder:
                raise ConnectorError("в пощата няма папка за чернови")
            self._ok(box.append(folder, "(\\Draft)", None, letter.as_bytes()))
        return {"ok": True, "to": letter["To"], "title": letter["Subject"], "done": "черновата е в пощата"}

    def do_send(self, args: dict[str, Any]) -> dict[str, Any]:
        letter = self._written(args)
        with self._smtp() as server:
            try:
                refused = server.send_message(letter)
            except smtplib.SMTPRecipientsRefused as exc:
                raise ConnectorError("писмото не тръгна: пощата не приема този адрес") from exc
            except (smtplib.SMTPException, OSError) as exc:
                raise ConnectorError("писмото не тръгна: пощата отказа изпращането") from exc
        if "gmail" not in mail_hosts(self.credentials)[1]:
            # Gmail сам пази изпратеното, при другите го слагаме ние.
            with suppress(ConnectorError), self._box(None) as box:
                if folder := self._folder(box, b"\\Sent"):
                    box.append(folder, "(\\Seen)", None, letter.as_bytes())
        result = {"ok": True, "id": letter["Message-ID"], "to": letter["To"], "title": letter["Subject"], "done": "писмото е изпратено"}
        return {**result, "refused": sorted(refused)} if refused else result

    @contextmanager
    def _smtp(self) -> Iterator[smtplib.SMTP]:
        """Many server providers close port 465, so the other one is tried too."""
        host, port = mail_hosts(self.credentials)[1:]
        server = None
        for number in (port, 587 if port == 465 else 465):
            with suppress(OSError, smtplib.SMTPException):
                server = self.open_smtp(host, number)
                break
        if server is None:
            raise ConnectorError("няма връзка със сървъра за изпращане; доставчикът на сървъра може да е затворил портовете за поща")
        try:
            try:
                server.login(self.email, self._password())
            except (smtplib.SMTPException, UnicodeError, OSError) as exc:
                raise ConnectorError("пощата отказа вход за изпращане: провери паролата за приложение") from exc
            yield server
        finally:
            with suppress(OSError, smtplib.SMTPException):
                server.quit()

    @staticmethod
    def _folder(box: imaplib.IMAP4, mark: bytes) -> str | None:
        """The folder by its mark, because its name is in the language of the mailbox."""
        for row in box.list()[1]:
            if isinstance(row, bytes) and mark.lower() in row.lower():
                found = re.search(rb'(?:"(?:[^"\\]|\\.)*"|NIL)\s+("(?:[^"\\]|\\.)*"|\S+)\s*$', row)
                if found:
                    return found[1].decode("ascii", errors="ignore")
        return None

    # ------------------------------------------------------------------ sync

    def changes(self, cursor: str | None, known: set[str]) -> Changes:
        """New letters since the last number; at first those of the last 30 days. Old ones are only checked for being there."""
        with self._box() as box:
            stamp = self._validity(box)
            old_stamp, _, last = (cursor or "").partition(":")
            if last and old_stamp == stamp:
                uids = [uid for uid in self._uids(box, "UID", f"{int(last) + 1}:*") if uid > int(last)]
            else:
                day = utc_now() - timedelta(days=30)
                uids = self._uids(box, "SINCE", f"{day.day:02d}-{_MONTHS[day.month - 1]}-{day.year}")[-SYNC_LIMIT // 2 :]
                last = "0"
            # Наведнъж се вземат първите: останалите идват при следващото минаване, без да се прескачат.
            uids = uids[: SYNC_LIMIT // 2]
            letters = [letter for start in range(0, len(uids), 20) for letter in self._fetch(box, uids[start : start + 20], 60_000, snippet=False)]
            mine = sorted(_uid(remote)[1] for remote in known if _uid(remote)[0] == stamp)
            seen = {f"{stamp}-{uid}" for uid in uids}
            for start in range(0, len(mine), 100):
                seen |= {f"{stamp}-{uid}" for uid in self._uids(box, "UID", ",".join(map(str, mine[start : start + 100])))}
        same_box = all(_uid(remote)[0] == stamp for remote in known)
        return Changes(letters, [], f"{stamp}:{max([int(last), *uids])}", seen if same_box else None)


def _uid(value: str) -> tuple[str, int]:
    found = re.fullmatch(r"(?:(\d+)-)?(\d+)", str(value or "").strip())
    if not found:
        raise ConnectorError("няма такова писмо; първо го потърси")
    return found[1] or "", int(found[2])


def _moment(when: Any) -> datetime:
    return datetime.fromtimestamp(mktime(when), tz=timezone.utc)
