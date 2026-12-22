"""Git for repositories nobody has checked: no hooks, no programs from their settings, no secrets, no other addresses."""

from __future__ import annotations

import ipaddress
import logging
import os
import re
import shutil
import signal
import socket
import subprocess
import time
from contextlib import suppress
from pathlib import Path
from urllib.parse import urlsplit

from core.tools.ssrf import SSRFError, assert_safe_url, is_public_ip

log = logging.getLogger("onyx.codex")

GIT_SECONDS = 30
CLONE_SECONDS = 120
MAX_CLONE_BYTES = 500_000_000
CLONE_DEPTH = 50
# Всичко, което кодът тук изпълнява. push, fetch, rebase и другите ги няма.
COMMANDS = {"init", "add", "commit", "rev-parse", "status", "diff", "show-ref", "check-ref-format", "switch", "reset", "for-each-ref", "log", "clean"}
# Хранилището може да носи настройки и файлове, които карат git да пусне чужда програма.
SAFE = (
    "-c", "core.fsmonitor=false",
    "-c", "core.hooksPath=/dev/null",
    "-c", "core.symlinks=false",
    "-c", "core.quotepath=false",
    "-c", "core.pager=cat",
    "-c", "core.attributesFile=/dev/null",
    "-c", "commit.gpgsign=false",
    "-c", "gc.auto=0",
    "-c", "protocol.allow=never",
    "-c", "submodule.recurse=false",
)  # fmt: skip
_ENV = ("PATH", "SSL_CERT_FILE", "SSL_CERT_DIR", "GIT_SSL_CAINFO")
_MESSAGES = (
    (r"would be overwritten|commit your changes or stash", "има незаписани промени, които ще се загубят. Първо ги запази или ги отхвърли"),
    (r"returned error: 30\d|redirect", "адресът пренасочва към друго място. Дай прекия адрес на хранилището"),
    (r"remote branch .* not found", "няма такъв клон в това хранилище"),
    (r"already exists", "вече съществува"),
    (r"nothing to commit|no changes added", "няма промени за записване"),
    (r"not found|does not exist|repository .* not", "хранилището не е намерено или не е публично"),
    (r"could not read username|authentication failed|terminal prompts disabled", "хранилището не е публично и иска вход"),
    (r"could not resolve|could not connect|timed out|connection", "няма връзка с адреса на хранилището"),
    (r"no space left", "дискът на сървъра е пълен"),
)


class CodexError(RuntimeError):
    """What went wrong, in words for the person."""


def git_env() -> dict[str, str]:
    """No password of the server, no settings of its user."""
    return {
        **{key: os.environ[key] for key in _ENV if key in os.environ},
        "HOME": "/nonexistent",
        "LC_ALL": "C",
        "GIT_CONFIG_NOSYSTEM": "1",
        "GIT_CONFIG_GLOBAL": "/dev/null",
        "GIT_TERMINAL_PROMPT": "0",
        "GIT_LITERAL_PATHSPECS": "1",
        "GIT_OPTIONAL_LOCKS": "0",
        "GIT_AUTHOR_NAME": "Onyx",
        "GIT_AUTHOR_EMAIL": "onyx@localhost",
        "GIT_COMMITTER_NAME": "Onyx",
        "GIT_COMMITTER_EMAIL": "onyx@localhost",
    }


def git(repo: Path, args: list[str], check: bool = True) -> str:
    """One git command over this repository and no other, also when a folder in it pretends to be one."""
    if not args or args[0] not in COMMANDS:
        raise CodexError("това действие с git не е позволено")
    command = ["git", *SAFE, "-c", "safe.directory=*", f"--git-dir={repo / '.git'}", f"--work-tree={repo}", *args]
    try:
        done = subprocess.run(command, cwd=repo, capture_output=True, timeout=GIT_SECONDS, check=False, env=git_env())
    except subprocess.TimeoutExpired as exc:
        raise CodexError("хранилището е твърде голямо и git не отговори навреме") from exc
    except OSError as exc:
        raise CodexError("git липсва на сървъра") from exc
    if check and done.returncode != 0:
        raise CodexError(in_bulgarian(done.stderr.decode("utf-8", "replace")))
    return done.stdout.decode("utf-8", "replace")


def exists(repo: Path, ref: str) -> bool:
    return bool(git(repo, ["show-ref", "--verify", ref], check=False).strip())


def clone(source: str, target: Path, branch: str | None = None) -> None:
    """A public https address, or a repository inside the agent's own folder. ``target`` is removed on failure."""
    web = "://" in source
    allowed = [*_pinned(source), "-c", "protocol.https.allow=always"] if web else ["-c", "protocol.file.allow=always"]
    command = ["git", *SAFE, *allowed, "-c", "safe.directory=*", "clone", "--quiet", "--template=", "--no-recurse-submodules"]
    # Локалното копие минава през протокола, за да не се пренесат връзки към файлове на сървъра.
    command += ["--depth", str(CLONE_DEPTH)] if web else ["--no-local"]
    if branch:
        command += ["--branch", branch]
    try:
        _watched([*command, "--", source, str(target)], target)
    except BaseException:
        shutil.rmtree(target, ignore_errors=True)
        raise


def in_bulgarian(text: str) -> str:
    """Git speaks English and names server folders; the person gets the reason in their own words."""
    log.info("git: %s", text.strip()[-500:])
    return next((said for pattern, said in _MESSAGES if re.search(pattern, text, re.IGNORECASE)), "git не успя да изпълни действието")


def _pinned(source: str) -> list[str]:
    """The checked address is the one git connects to: no redirects and no second look at the name."""
    parts = urlsplit(source)
    if parts.scheme != "https" or not parts.hostname:
        raise CodexError("хранилище се тегли само от адрес, който започва с https://")
    if parts.username or parts.password:
        raise CodexError("не слагай потребител или парола в адреса")
    try:
        assert_safe_url(source)
        found = socket.getaddrinfo(parts.hostname, parts.port or 443, type=socket.SOCK_STREAM)
    except (SSRFError, ValueError, OSError) as exc:
        raise CodexError("този адрес не може да се отвори") from exc
    addresses = list(dict.fromkeys(str(item[4][0]) for item in found))
    if not addresses or not all(is_public_ip(address) for address in addresses):
        raise CodexError("този адрес не може да се отвори")
    shown = ",".join(f"[{address}]" if ipaddress.ip_address(address).version == 6 else address for address in addresses)
    return ["-c", "http.followRedirects=false", "-c", f"http.curloptResolve={parts.hostname}:{parts.port or 443}:{shown}"]


def _watched(command: list[str], target: Path) -> None:
    """The clone with a limit on time and on disk. Its helper programs end with it."""
    try:
        process = subprocess.Popen(
            command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, env=git_env(), start_new_session=True
        )
    except OSError as exc:
        raise CodexError("git липсва на сървъра") from exc
    deadline = time.monotonic() + CLONE_SECONDS
    try:
        while True:
            try:
                _out, err = process.communicate(timeout=0.5)
                break
            except subprocess.TimeoutExpired:
                if time.monotonic() > deadline:
                    raise CodexError(f"тегленето не свърши за {CLONE_SECONDS} секунди и беше спряно") from None
                if _bytes(target) > MAX_CLONE_BYTES:
                    raise CodexError("хранилището е твърде голямо за този сървър") from None
    except BaseException:
        with suppress(OSError):
            os.killpg(process.pid, signal.SIGKILL)
        process.wait()
        raise
    if process.returncode != 0:
        raise CodexError(in_bulgarian(err.decode("utf-8", "replace")))


def _bytes(folder: Path) -> int:
    total = 0
    for base, _folders, names in os.walk(folder):
        for name in names:
            with suppress(OSError):
                total += os.lstat(os.path.join(base, name)).st_size
    return total
