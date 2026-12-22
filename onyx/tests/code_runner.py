"""Stands in for Docker where there is none: runs the program of a `docker run` line for real, in the folder it mounts.

Only the program, the mounted folder and the given environment are taken from the line, so a test also sees what a wrong
line would do. It isolates nothing. The real container has its own test, which runs where Docker and the image exist.
"""

from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any


class LocalRunner:
    def __init__(self, seconds: float | None = None) -> None:
        self.commands: list[list[str]] = []
        self.seconds = seconds

    def __call__(self, command: list[str], timeout: float) -> subprocess.CompletedProcess[str]:
        self.commands.append(command)
        assert command[:3] == ["docker", "run", "--rm"], command
        image = next(index for index, part in enumerate(command) if part.startswith("onyx-sandbox"))
        options, program = command[3:image], command[image + 1 :]
        work = Path(_after(options, "-v")[0].rsplit(":", 1)[0])
        env = dict(item.split("=", 1) for item in _after(options, "--env"))
        env["PATH"] = os.environ["PATH"]
        assert program[:3] == ["timeout", "-k", "2"], program
        inner = [part.replace("/work", str(work)) for part in program[4:]]
        inner[0] = sys.executable if inner[0] == "python" else inner[0]
        if not (shutil.which(inner[0]) or (work / inner[0]).exists()):
            return subprocess.CompletedProcess(command, 127, "", f"timeout: failed to run command '{inner[0]}': No such file or directory\n")
        limit = self.seconds or min(float(program[3]), timeout)
        try:
            done = subprocess.run(inner, cwd=work, env=env, capture_output=True, text=True, timeout=limit, check=False)
        except subprocess.TimeoutExpired as exc:
            return subprocess.CompletedProcess(command, 124, _text(exc.stdout), _text(exc.stderr))
        done.stdout, done.stderr = (text.replace(str(work), "/work") for text in (done.stdout, done.stderr))
        return done


def no_docker(command: list[str], timeout: float) -> Any:
    raise FileNotFoundError("docker")


def _after(options: list[str], name: str) -> list[str]:
    return [options[index + 1] for index, part in enumerate(options) if part == name]


def _text(value: Any) -> str:
    return value.decode("utf-8", "replace") if isinstance(value, bytes) else value or ""
