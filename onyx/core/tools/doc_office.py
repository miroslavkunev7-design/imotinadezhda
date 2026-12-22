"""LibreOffice on this machine: one run at a time, its own profile, no network and no foreign files."""

from __future__ import annotations

import logging
import os
import re
import shutil
import signal
import subprocess
import tempfile
import threading
import time
import zipfile
from pathlib import Path

from core.tools.doc_io import DocumentError

log = logging.getLogger("onyx.documents")

OFFICE_SECONDS = 90
MISSING = "за тази работа трябва LibreOffice, а той не е инсталиран на сървъра"
_running = threading.Lock()
_XML = 'xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"'


def _setting(path: str, name: str, value: str) -> str:
    return f'<item oor:path="/org.openoffice.{path}"><prop oor:name="{name}" oor:op="fuse"><value>{value}</value></prop></item>'


# Документ от клиент може да сочи снимка в мрежата или файл на сървъра. Връзките не се отварят, макросите не тръгват,
# а каквото все пак поиска адрес, отива при прокси, което го няма.
_PROFILE = f'<?xml version="1.0" encoding="UTF-8"?><oor:items {_XML}>' + "".join([
    _setting("Office.Common/Security/Scripting", "BlockUntrustedRefererLinks", "true"),
    _setting("Office.Common/Security/Scripting", "DisableMacrosExecution", "true"),
    _setting("Office.Common/Security/Scripting", "DisableActiveContent", "true"),
    _setting("Office.Common/Security/Scripting", "MacroSecurityLevel", "3"),
    _setting("Office.Writer/Content/Update", "Link", "0"),
    _setting("Office.Calc/Content/Update", "Link", "2"),
    _setting("Office.Calc/Formula/Load", "OOXMLRecalcMode", "0"),
    _setting("Office.Calc/Formula/Load", "ODFRecalcMode", "0"),
    _setting("Setup/L10N", "ooSetupSystemLocale", "bg-BG"),
    _setting("Inet/Settings", "ooInetProxyType", "2"),
    _setting("Inet/Settings", "ooInetHTTPProxyName", "127.0.0.1"),
    _setting("Inet/Settings", "ooInetHTTPProxyPort", "9"),
    _setting("Inet/Settings", "ooInetHTTPSProxyName", "127.0.0.1"),
    _setting("Inet/Settings", "ooInetHTTPSProxyPort", "9"),
    _setting("Inet/Settings", "ooInetNoProxy", ""),
]) + "</oor:items>"


def available() -> bool:
    return _binary() is not None


def _binary() -> str | None:
    return shutil.which("soffice") or shutil.which("libreoffice")


def office_convert(source: Path, target: Path, infilter: str = "", outfilter: str = "", seconds: float = OFFICE_SECONDS) -> None:
    """Convert by the endings of the two files. The time includes the waiting for another run to finish."""
    binary = _binary()
    if binary is None:
        raise DocumentError(MISSING)
    until = time.monotonic() + seconds
    if not _running.acquire(timeout=seconds):
        raise DocumentError("в момента се обработва друг документ. Опитай пак след малко")
    try:
        with tempfile.TemporaryDirectory(prefix="onyx-office-", ignore_cleanup_errors=True) as folder:
            work = Path(folder)
            settings = work / "profile" / "user"
            settings.mkdir(parents=True)
            (settings / "registrymodifications.xcu").write_text(_PROFILE, encoding="utf-8")
            (work / "in").mkdir()
            (work / "out").mkdir()
            # Чуждото име не стига до командния ред.
            clean = work / "in" / f"file{source.suffix.lower()}"
            without_links(source, clean)
            wanted = target.suffix.lower().lstrip(".")
            command = [binary, f"-env:UserInstallation={(work / 'profile').as_uri()}", "--headless", "--norestore", "--nolockcheck", "--nodefault"]
            command += [f"--infilter={infilter}"] if infilter else []
            command += ["--convert-to", f"{wanted}:{outfilter}" if outfilter else wanted, "--outdir", str(work / "out"), str(clean)]
            _run(command, work, max(5.0, until - time.monotonic()))
            made = next((item for item in (work / "out").iterdir() if item.suffix.lower() == f".{wanted}" and item.stat().st_size), None)
            if made is None:
                raise DocumentError("файлът не може да се обработи. Може да е повреден или защитен с парола")
            shutil.copyfile(made, target)
    finally:
        _running.release()


def _run(command: list[str], work: Path, seconds: float) -> None:
    env = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": str(work), "TMPDIR": str(work), "LANG": os.environ.get("LANG", "C.UTF-8")}
    try:
        process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=env, start_new_session=True)
    except OSError as exc:
        raise DocumentError(MISSING) from exc
    try:
        _out, err = process.communicate(timeout=seconds)
    except subprocess.TimeoutExpired as exc:
        # soffice е обвивка: истинската програма е нейно дете и спира само с цялата група.
        os.killpg(process.pid, signal.SIGKILL)
        process.wait()
        raise DocumentError("обработката на документа отне твърде дълго и я спрях") from exc
    if process.returncode:
        log.warning("LibreOffice спря с код %s: %s", process.returncode, err.decode("utf-8", "replace")[:400])


_EXTERNAL = re.compile(rb"<Relationship\b[^>]*\bTargetMode\s*=\s*[\"']External[\"'][^>]*?(?:/>|>\s*</Relationship\s*>)", re.IGNORECASE)
_LINKS = re.compile(rb"(xlink:href\s*=\s*[\"'])(?:https?|ftp|file|smb|vnd\.[\w.]+):[^\"']*", re.IGNORECASE)
# Само в полета и формули: същите думи в обикновен текст остават.
_FIELD_WORDS = rb"INCLUDE(?:PICTURE|TEXT)|DDE(?:AUTO)?\b|WEBSERVICE\s*\("
_FIELDS = re.compile(rb"(<w:instrText\b[^>]*>|\bw:instr\s*=\s*[\"']|<f\b[^>]*>)([^<\"']*?)(?:" + _FIELD_WORDS + rb")", re.IGNORECASE)
_RTF_FIELDS = re.compile(rb"(\\fldinst\b[^}]*?)INCLUDE(?:PICTURE|TEXT)", re.IGNORECASE)


def without_links(source: Path, target: Path) -> None:
    """A copy whose pictures, templates and fields point at nothing outside the file. Web links in the text stay text."""
    if not zipfile.is_zipfile(source):
        data = source.read_bytes()
        if source.suffix.lower() == ".rtf":
            data = _RTF_FIELDS.sub(rb"\1", data)
        target.write_bytes(data)
        return
    try:
        with zipfile.ZipFile(source) as package, zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as copy:
            if sum(item.file_size for item in package.infolist()) > 800_000_000:
                raise DocumentError("файлът е твърде голям")
            for item in package.infolist():
                data = package.read(item)
                if item.filename.endswith(".rels"):
                    data = _EXTERNAL.sub(_only_hyperlinks, data)
                elif item.filename.endswith(".xml"):
                    data = _FIELDS.sub(rb"\1\2", _LINKS.sub(rb"\1", data))
                copy.writestr(item, data)
    except (zipfile.BadZipFile, OSError, NotImplementedError, RuntimeError) as exc:
        raise DocumentError("файлът е повреден или защитен с парола") from exc


def _only_hyperlinks(match: re.Match[bytes]) -> bytes:
    found = match[0]
    web = re.search(rb"/hyperlink[\"']", found) and re.search(rb"Target\s*=\s*[\"'](?:https?|mailto|tel):", found, re.IGNORECASE)
    return found if web else re.sub(rb"(\bTarget\s*=\s*[\"'])[^\"']*", rb"\1about:blank", found)
