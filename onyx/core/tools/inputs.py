"""The person's own files as input for code and analysis: found by name, never outside the agent's folder."""

from __future__ import annotations

import os
import re
from collections.abc import Iterable
from pathlib import Path

from core.config import Settings
from core.tools.documents import DocumentError, resolve_inside

SECRET_NAMES = {
    "id_rsa",
    "id_ed25519",
    "id_ecdsa",
    "credentials.json",
    "secrets.json",
    "service-account.json",
    ".git-credentials",
    ".netrc",
    ".npmrc",
    ".pypirc",
}
SECRET_SUFFIXES = {".pem", ".key", ".p12", ".pfx", ".kdbx"}
# Образци без истински пароли. Те са част от проекта и се виждат.
SECRET_SAMPLES = {".env.example", ".env.sample", ".env.template", ".env.dist"}
# Където човекът търси файл само по име.
FOLDERS = ("uploads", "outputs", "inbox")
# Така чатът записва прикачения файл в съобщението.
_ATTACHED = re.compile(r"(?m)^\s*Файл:\s*(\S.*?)\s*$")
_UPLOADED = re.compile(r"(?<![\w/])((?:uploads|outputs|inbox)/[^\s\"'`<>|«»„“]+\.\w{1,8})")


def is_secret(path: Path) -> bool:
    name = path.name.lower()
    if name in SECRET_SAMPLES:
        return False
    return name in SECRET_NAMES or name.startswith(".env") or path.suffix.lower() in SECRET_SUFFIXES


def workspace_file(settings: Settings, name: str) -> Path:
    """An ordinary file of this agent, by its path or only by its name. Links and secret files are refused."""
    root = settings.onyx_workspace_dir.resolve()
    raw = str(name or "").strip().removeprefix("./")
    if not raw:
        raise DocumentError("не е казано кой файл")
    given = Path(raw)
    candidates = [raw] if given.is_absolute() or len(given.parts) > 1 else [*(f"{folder}/{raw}" for folder in FOLDERS), raw]
    for candidate in candidates:
        target = resolve_inside(root, candidate)
        if not target.is_file():
            continue
        # Път, който минава през връзка, води другаде, дори когато целта е в същата папка.
        if Path(os.path.normpath(root / candidate)) != target:
            raise DocumentError(f"„{target.name}“ е връзка към друг файл и не се отваря")
        if is_secret(target) or ".git" in target.relative_to(root).parts:
            raise DocumentError(f"„{target.name}“ може да съдържа пароли и не се отваря")
        return target
    raise DocumentError(f"няма файл „{given.name}“ в папката на този агент")


def attached_files(texts: Iterable[str]) -> list[str]:
    """Files named in the person's messages, the first message first: „Файл: uploads/наеми.csv“ or a bare uploads/… path."""
    found: list[str] = []
    for text in texts:
        for match in (*_ATTACHED.finditer(text or ""), *_UPLOADED.finditer(text or "")):
            if match[1] not in found and not any(match[1] in known for known in found):
                found.append(match[1])
    return found
