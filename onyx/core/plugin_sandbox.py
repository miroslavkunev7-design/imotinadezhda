"""Where plugin code runs: a container without network, files, rights or secrets. Never on the server itself."""

from __future__ import annotations

import os
import selectors
import shutil
import subprocess
import time
from pathlib import Path
from typing import Any
from uuid import uuid4

MEMORY = "256m"
MAX_LINE = 2_000_000
NOT_READY = "Защитената среда за разширения още не е включена на този сървър, затова разширението не беше пуснато."
TOO_SLOW = "Разширението не отговори навреме и беше спряно."


class SandboxError(ValueError):
    pass


class DockerRunner:
    """Starts one short-lived container for one job. The plugin sees only its own folder, and only for reading."""

    def __init__(self, image: str) -> None:
        self.image = image
        self._ready = False

    def command(self, name: str, folder: Path, plugin_id: str, argv: list[str], network: bool) -> list[str]:
        return [
            "docker", "run", "--rm", "-i", "--name", name,
            "--network", "bridge" if network else "none",
            "--memory", MEMORY, "--memory-swap", MEMORY, "--cpus", "1", "--pids-limit", "64",
            "--user", "10001:10001", "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
            "--read-only", "--tmpfs", "/tmp:rw,noexec,nosuid,size=16m",
            "--env", f"ONYX_PLUGIN_ID={plugin_id}", "--env", "PYTHONDONTWRITEBYTECODE=1", "--env", "PYTHONIOENCODING=utf-8",
            "--volume", f"{folder}:/plugin:ro", "--workdir", "/plugin",
            "--entrypoint", "python", self.image, "-I", "-u", *argv,
        ]  # fmt: skip

    def start(self, folder: Path, plugin_id: str, argv: list[str], network: bool = False) -> "Job":
        self._check()
        name = f"onyx-plugin-{uuid4().hex[:12]}"
        return Job(self.command(name, folder, plugin_id, argv, network), stop=["docker", "kill", name])

    def _check(self) -> None:
        if self._ready:
            return
        if not shutil.which("docker"):
            raise SandboxError(NOT_READY)
        try:
            found = subprocess.run(["docker", "image", "inspect", self.image], capture_output=True, timeout=10, check=False)
        except (OSError, subprocess.TimeoutExpired) as exc:
            raise SandboxError(NOT_READY) from exc
        if found.returncode != 0:
            raise SandboxError(NOT_READY)
        self._ready = True


class Job:
    """A running plugin: lines in, lines out, and a deadline that really ends it."""

    def __init__(self, command: list[str], stop: list[str] | None = None, cwd: Path | None = None) -> None:
        # Клиентът на Docker получава само това, което му трябва. Тайните на сървъра не стигат и до него.
        env = {key: os.environ[key] for key in ("PATH", "DOCKER_HOST", "DOCKER_CONFIG") if key in os.environ}
        self._stop = stop
        self._buffer = b""
        self._process = subprocess.Popen(
            command, cwd=cwd, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL
        )

    def send(self, line: str) -> None:
        try:
            assert self._process.stdin is not None
            self._process.stdin.write(line.encode() + b"\n")
            self._process.stdin.flush()
        except (BrokenPipeError, ValueError) as exc:
            raise SandboxError("Разширението спря, преди да отговори.") from exc

    def read_line(self, deadline: float) -> str:
        """The next line, or an error when the time is up. The process does not outlive the deadline."""
        assert self._process.stdout is not None
        with selectors.DefaultSelector() as waiting:
            waiting.register(self._process.stdout, selectors.EVENT_READ)
            while b"\n" not in self._buffer:
                left = deadline - time.monotonic()
                if left <= 0 or not waiting.select(left):
                    self.close()
                    raise SandboxError(TOO_SLOW)
                chunk = os.read(self._process.stdout.fileno(), 65536)
                if not chunk:
                    if self._buffer.strip():
                        break
                    raise SandboxError("Разширението спря, преди да отговори.")
                self._buffer += chunk
                if len(self._buffer) > MAX_LINE:
                    self.close()
                    raise SandboxError("Разширението върна твърде много данни и беше спряно.")
        line, _, self._buffer = self._buffer.partition(b"\n")
        return line.decode("utf-8", errors="replace")

    def close(self) -> None:
        if self._process.stdin and not self._process.stdin.closed:
            try:
                self._process.stdin.close()
            except BrokenPipeError:
                pass
        try:
            self._process.wait(timeout=0.5)
        except subprocess.TimeoutExpired:
            if self._stop:
                # Убитият клиент на Docker не спира контейнера, затова се спира самият контейнер.
                try:
                    subprocess.run(self._stop, capture_output=True, timeout=10, check=False)
                except (OSError, subprocess.TimeoutExpired):
                    pass
            self._process.kill()
            self._process.wait()
        if self._process.stdout:
            self._process.stdout.close()


def runner_for(settings: Any) -> DockerRunner:
    return DockerRunner(str(settings.onyx_sandbox_image))
