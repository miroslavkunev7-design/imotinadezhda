"""Ephemeral Docker sandbox for untrusted Python/Bash."""

from __future__ import annotations

import subprocess
import uuid
from pathlib import Path
from typing import Any

from core.config import Settings


class SandboxError(RuntimeError):
    pass


def build_sandbox_command(
    settings: Settings,
    language: str,
    run_dir: Path,
) -> list[str]:
    lang = (language or "python").strip().lower()
    if lang not in {"python", "bash"}:
        raise SandboxError("поддържат се само python и bash")
    runner = ["python", "/work/main.py"] if lang == "python" else ["bash", "/work/main.sh"]
    return [
        "docker",
        "run",
        "--rm",
        "--network",
        "none",
        "--memory",
        "1g",
        "--cpus",
        "2",
        "--pids-limit",
        "64",
        "-v",
        f"{run_dir}:/work",
        "-w",
        "/work",
        settings.onyx_sandbox_image,
        *runner,
    ]


def run_code_sandbox(
    settings: Settings,
    code: str,
    language: str = "python",
    timeout: int = 30,
    runner: Any | None = None,
) -> dict[str, Any]:
    source = code or ""
    if not source.strip():
        raise SandboxError("празен код")
    run_id = uuid.uuid4().hex
    run_dir = settings.onyx_workspace_dir / "runs" / run_id
    run_dir.mkdir(parents=True, exist_ok=True)
    run_dir.chmod(0o777)
    lang = (language or "python").strip().lower()
    target = run_dir / ("main.py" if lang == "python" else "main.sh")
    target.write_text(source, encoding="utf-8")
    command = build_sandbox_command(settings, lang, run_dir)
    execute = runner or _run_subprocess
    try:
        completed = execute(command, timeout=timeout)
    except subprocess.TimeoutExpired as exc:
        raise SandboxError("sandbox timeout 30s") from exc
    return {
        "run_id": run_id,
        "language": lang,
        "command": command,
        "returncode": completed.returncode,
        "stdout": (completed.stdout or "")[-20000:],
        "stderr": (completed.stderr or "")[-8000:],
        "workdir": str(run_dir),
    }


def _run_subprocess(command: list[str], timeout: int) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        command,
        check=False,
        capture_output=True,
        text=True,
        timeout=timeout,
    )
