"""Components 21-24: code that runs in isolation, sees the person's files, is checked when written and repaired by running."""

from __future__ import annotations

import asyncio
import json
import shutil
import subprocess
import threading
import time
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from core.config import Settings
from core.tools import code_sandbox, codex
from core.tools.code_sandbox import SandboxError, run_code_sandbox
from core.tools.code_text import code_blocks, read_error, short_error, without_blocks
from core.tools.coding import CodingError, compute_math, debug_code, execute_code, generate_code
from core.tools.registry import ToolRegistry
from tests.code_runner import LocalRunner, no_docker


@pytest.fixture
def own(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    (workspace / "uploads").mkdir(parents=True)
    return Settings(
        postgres_password="p", onyx_api_token="t", onyx_workspace_dir=workspace, onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills", ollama_url="http://127.0.0.1:9",
    )  # fmt: skip


class Coder:
    """Answers in order and remembers what it was asked."""

    def __init__(self, *answers: str) -> None:
        self.answers = list(answers)
        self.asked: list[str] = []
        self.models: list[str | None] = []

    async def chat(self, messages: list[dict[str, str]], model: str | None = None, stream: bool = False, **_more: Any) -> str:
        self.asked.append(messages[-1]["content"])
        self.models.append(model)
        return self.answers.pop(0)


def _fenced(code: str, language: str = "python") -> str:
    return f"```{language}\n{code}\n```"


# --------------------------------------------------------------------------- 21: the isolated environment


def test_the_container_line_locks_everything(own: Settings) -> None:
    runner = LocalRunner()
    result = run_code_sandbox(own, "print(sum(range(100)))", runner=runner)
    assert result["stdout"] == "4950\n" and result["returncode"] == 0
    line = runner.commands[0]
    option = lambda name: line[line.index(name) + 1]  # noqa: E731
    assert option("--name").startswith("onyx-run-")
    assert option("--network") == "none" and option("--pull") == "never" and option("--cap-drop") == "ALL"
    assert option("--memory") == option("--memory-swap") == "1g"
    assert option("--security-opt") == "no-new-privileges" and "--read-only" in line and "--init" in line
    assert not option("--user").startswith("0:")
    # Програмата спира сама, преди да изтече времето на инструмента.
    program = line[line.index(own.onyx_sandbox_image) + 1 :]
    assert program[:4] == ["timeout", "-k", "2", "25"]
    from core.tools.registry import TOOL_SCHEMAS

    assert int(program[3]) + code_sandbox.CLIENT_EXTRA_SECONDS + code_sandbox._SLOT_SECONDS < TOOL_SCHEMAS["execute_code"]["timeout_seconds"]


def test_an_endless_loop_removes_its_container(own: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    removed: list[str] = []
    monkeypatch.setattr(code_sandbox, "remove_container", removed.append)
    seen: list[list[str]] = []

    def hangs(command: list[str], timeout: float) -> Any:
        seen.append(command)
        raise subprocess.TimeoutExpired(command, timeout, output=b"start\n")

    result = execute_code(own, "while True: pass", runner=hangs)
    assert result["timed_out"] is True and result["passed"] is False and result["stdout"] == "start\n"
    assert "беше спряна" in result["error"]
    assert removed == [seen[0][seen[0].index("--name") + 1]]


def _fake_docker(tmp_path: Path, monkeypatch: pytest.MonkeyPatch, script: str) -> Path:
    """A `docker` program that writes down what it was asked, for the code that really starts processes."""
    folder = tmp_path / "bin"
    folder.mkdir()
    calls = tmp_path / "calls"
    program = folder / "docker"
    program.write_text(f'#!/bin/bash\necho "$1 $2 $3" >> {calls}\n[ "$1" = rm ] && exit 0\nenv > {tmp_path / "env"}\n{script}\n')
    program.chmod(0o755)
    monkeypatch.setenv("PATH", f"{folder}:/usr/bin:/bin")
    return calls


def test_stop_and_flood_end_the_container(own: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "tajna")
    calls = _fake_docker(tmp_path, monkeypatch, "exec yes AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA")
    with pytest.raises(SandboxError, match="твърде много текст"):
        run_code_sandbox(own, "print(1)")
    assert "rm -f onyx-run-" in calls.read_text()
    # Клиентът на Docker също не получава паролите на сървъра.
    assert "tajna" not in (tmp_path / "env").read_text()
    calls.unlink()
    (tmp_path / "bin/docker").write_text((tmp_path / "bin/docker").read_text().replace("exec yes AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "exec sleep 30"))
    stop = threading.Event()
    threading.Timer(0.3, stop.set).start()
    began = time.monotonic()
    with pytest.raises(SandboxError, match="спряно"):
        run_code_sandbox(own, "print(1)", stop=stop)
    assert time.monotonic() - began < 5 and "rm -f onyx-run-" in calls.read_text()


def test_a_cancelled_call_stops_the_container(own: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    calls = _fake_docker(tmp_path, monkeypatch, "exec sleep 30")

    async def pressed_stop() -> None:
        task = asyncio.create_task(ToolRegistry(own).run("execute_code", {"code": "while True: pass"}))
        await asyncio.sleep(0.5)
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
        for _step in range(40):
            if "rm -f onyx-run-" in calls.read_text():
                return
            await asyncio.sleep(0.05)
        raise AssertionError("контейнерът остана")

    asyncio.run(pressed_stop())


def test_a_program_that_fills_the_disk_is_stopped(own: Settings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(code_sandbox, "MAX_WORK_BYTES", 1_000_000)
    calls = _fake_docker(tmp_path, monkeypatch, f"cd {own.onyx_workspace_dir}/runs/*/ && head -c 5000000 /dev/zero > big && exec sleep 30")
    with pytest.raises(SandboxError, match="твърде много данни"):
        run_code_sandbox(own, "x")
    assert "rm -f onyx-run-" in calls.read_text()
    assert list((own.onyx_workspace_dir / "runs").iterdir()) == []


@pytest.mark.parametrize(
    ("code", "text", "said"),
    [
        (125, "Unable to find image 'onyx-sandbox:latest' locally", "не е подготвена"),
        (125, "docker: Cannot connect to the Docker daemon at unix:///var/run/docker.sock.", "не работи"),
    ],
)
def test_a_missing_environment_is_said_and_never_replaced_by_the_server(own: Settings, code: int, text: str, said: str) -> None:
    with pytest.raises(CodingError, match=said):
        execute_code(own, "print(1)", runner=lambda command, timeout: SimpleNamespace(returncode=code, stdout="", stderr=text))
    with pytest.raises(CodingError, match="не е пуснат"):
        execute_code(own, "print(1)", runner=no_docker)


def test_created_files_reach_the_person_and_links_do_not(own: Settings) -> None:
    code = (
        "import os, csv\n"
        "open('chart.png','wb').write(b'x')\nos.makedirs('out')\nopen('out/r.csv','w').write('a')\n"
        "open('.hidden','w').write('x')\nos.symlink('/etc/passwd','leak.txt')\n"
    )
    (own.onyx_workspace_dir / "outputs").mkdir()
    (own.onyx_workspace_dir / "outputs/chart.png").write_bytes(b"old")
    result = execute_code(own, code, runner=LocalRunner())
    assert [item["path"] for item in result["files"]] == ["outputs/chart-2.png", "outputs/r.csv"]
    assert (own.onyx_workspace_dir / "outputs/chart.png").read_bytes() == b"old"
    assert result["files"][1] == {"path": "outputs/r.csv", "name": "r.csv", "bytes": 1}
    assert list((own.onyx_workspace_dir / "runs").iterdir()) == []


def test_old_run_folders_are_removed(own: Settings) -> None:
    import os

    runs = own.onyx_workspace_dir / "runs"
    for name, days in (("old", 5), ("new", 0)):
        (runs / name).mkdir(parents=True)
        os.utime(runs / name, (time.time() - days * 86400,) * 2)
    run_code_sandbox(own, "print(1)", runner=LocalRunner())
    assert [item.name for item in runs.iterdir()] == ["new"]


_HAS_IMAGE = bool(shutil.which("docker")) and subprocess.run(
    ["docker", "image", "inspect", "onyx-sandbox:latest"], capture_output=True, check=False
).returncode == 0  # fmt: skip


@pytest.mark.skipif(not _HAS_IMAGE, reason="няма Docker или образа onyx-sandbox")
def test_the_real_container(own: Settings) -> None:
    code = (
        "import os, socket\nprint(sum(range(100)), os.getuid() != 0, 'POSTGRES_PASSWORD' in os.environ)\n"
        "try:\n    socket.create_connection(('1.1.1.1', 53), 2)\n    print('net')\nexcept OSError:\n    print('no net')\n"
        "open('a.txt', 'w').write('x')\n"
    )
    result = execute_code(own, code)
    assert result["stdout"].split("\n")[:2] == ["4950 True False", "no net"]
    assert [item["name"] for item in result["files"]] == ["a.txt"]
    assert run_code_sandbox(own, "while True: pass", timeout=3)["timed_out"] is True
    left = subprocess.run(["docker", "ps", "-q", "--filter", "name=onyx-run-"], capture_output=True, text=True, check=True)
    assert left.stdout == ""


# --------------------------------------------------------------------------- 22: Python over the person's data


def test_a_script_reads_the_uploaded_file(own: Settings) -> None:
    (own.onyx_workspace_dir / "uploads/ceni.csv").write_text("цена\n100\n200\n330\n", encoding="utf-8")
    code = (
        "import csv\nfor path in ('input/ceni.csv', 'uploads/ceni.csv'):\n"
        "    values = [float(row['цена']) for row in csv.DictReader(open(path, encoding='utf-8'))]\n    print(sum(values) / len(values))\n"
    )
    result = execute_code(own, code, runner=LocalRunner(), files=["uploads/ceni.csv"])
    assert result["stdout"] == "210.0\n210.0\n" and result["input"] == ["input/ceni.csv"]
    # Качените файлове не се връщат като нови, а промяна в копието не пипа оригинала.
    assert result["files"] == []
    execute_code(own, "open('uploads/ceni.csv','w').write('x')", runner=LocalRunner(), files=["ceni.csv"])
    assert (own.onyx_workspace_dir / "uploads/ceni.csv").read_text(encoding="utf-8").startswith("цена")


@pytest.mark.parametrize("name", ["../other/secret.txt", "/etc/passwd", "uploads/link.csv", "uploads/.env", "uploads/none.csv"])
def test_a_script_gets_only_ordinary_files_of_its_agent(own: Settings, tmp_path: Path, name: str) -> None:
    (tmp_path / "secret.txt").write_text("tajna")
    (own.onyx_workspace_dir / "uploads/link.csv").symlink_to(tmp_path / "secret.txt")
    (own.onyx_workspace_dir / "uploads/.env").write_text("A=1")
    runner = LocalRunner()
    with pytest.raises(CodingError):
        execute_code(own, "print(1)", runner=runner, files=[name])
    assert runner.commands == []


def test_a_missing_package_is_named(own: Settings) -> None:
    result = execute_code(own, "import nyama_takyv", runner=LocalRunner())
    assert "Липсва пакетът nyama_takyv" in result["note"] and result["passed"] is False


# --------------------------------------------------------------------------- 23: written code is checked


def test_broken_code_is_repaired_before_the_person_sees_it(own: Settings) -> None:
    llm = Coder(_fenced("def add(a, b)\n    return a + b"), _fenced("def add(a, b):\n    return a + b"))
    result = asyncio.run(generate_code(llm, "събира две числа", settings=own, runner=LocalRunner()))
    assert result["code"] == "def add(a, b):\n    return a + b" and result["checked"] is True and result["error"] == ""
    assert "SyntaxError: expected ':' (ред 1)" in llm.asked[1]
    assert "не е пускан" in result["summary"]


def test_code_that_stays_broken_is_said_to_be_broken(own: Settings) -> None:
    llm = Coder(_fenced("def f(:"), _fenced("def f(((:"))
    result = asyncio.run(generate_code(llm, "x", settings=own, runner=LocalRunner()))
    assert result["checked"] is False and "SyntaxError" in result["error"] and "още има грешка" in result["summary"]
    assert len(llm.asked) == 2


def test_bash_and_javascript_are_checked_in_the_container(own: Settings) -> None:
    runner = LocalRunner()
    llm = Coder(_fenced("if true; then echo 1", "bash"), _fenced("if true; then echo 1; fi", "bash"))
    result = asyncio.run(generate_code(llm, "x", "bash", settings=own, runner=runner))
    assert result["checked"] is True and result["code"].endswith("fi")
    assert runner.commands[0][-3:-1] == ["bash", "-n"]
    llm = Coder(_fenced("const a = ;", "js"), _fenced("const a = 1;", "js"))
    assert asyncio.run(generate_code(llm, "x", "js", settings=own, runner=runner))["code"] == "const a = 1;"
    # Без изолирана среда кодът се дава, но се казва, че никой не го е проверил.
    unknown = asyncio.run(generate_code(Coder(_fenced("echo 1", "bash")), "x", "bash", settings=own, runner=no_docker))
    assert unknown["checked"] is False and "не е проверен" in unknown["note"]
    assert asyncio.run(generate_code(Coder(_fenced("SELECT 1", "sql")), "x", "sql", settings=own))["checked"] is False


def test_code_can_be_written_and_run_in_one_step(own: Settings) -> None:
    llm = Coder(_fenced("print(1 / 0)"), "Дели на нула.\n" + _fenced("print(10 / 4)"))
    result = asyncio.run(generate_code(llm, "раздели", settings=own, runner=LocalRunner(), run=True))
    assert result["ran"] is True and result["output"] == "2.5\n" and result["code"] == "print(10 / 4)"


def test_every_block_is_kept_with_its_name() -> None:
    text = "Ето:\n\n**app.py**\n```python\nprint(1)\n```\n\n```json title=data/a.json\n{}\n```\n\n````md\n```\nx\n```\n````\nкрай\n```bash\necho 1"
    blocks = code_blocks(text)
    assert [(item["name"], item["language"]) for item in blocks] == [("app.py", "python"), ("data/a.json", "json"), ("", "md"), ("", "bash")]
    assert blocks[2]["code"] == "```\nx\n```" and blocks[3]["code"] == "echo 1"
    assert without_blocks(text) == "Ето:\n\n**app.py**\n\nкрай"


def test_the_installed_code_model_is_used(own: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    import httpx

    asked: list[str] = []

    def tags(url: str, timeout: float) -> httpx.Response:
        asked.append(url)
        return httpx.Response(200, json={"models": [{"name": "onyx:core"}, {"name": "onyx:coder"}]}, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx, "get", tags)
    monkeypatch.setattr(codex, "_models", {})
    llm = Coder(*[_fenced("x = 1")] * 3)
    registry = ToolRegistry(own, llm=llm)
    for _turn in range(2):
        assert asyncio.run(registry.run("generate_code", {"prompt": "x"}))["ok"] is True
    # Име, което моделът си е измислил, не стига до Ollama.
    asyncio.run(registry.run("generate_code", {"prompt": "x", "model": "gpt-9"}))
    assert llm.models == ["onyx:coder"] * 3 and len(asked) == 1
    monkeypatch.setattr(codex, "_models", {})
    monkeypatch.setattr(httpx, "get", lambda *_args, **_more: (_ for _ in ()).throw(httpx.ConnectError("x")))
    assert codex.coder_model(own) == "onyx:core"


# --------------------------------------------------------------------------- 24: a fix is run, not only proposed


def test_a_fix_is_run_and_its_real_output_comes_back(own: Settings) -> None:
    llm = Coder("Смесват се число и текст.\n" + _fenced("print(sum([int(x) for x in ['1', 2]]))"))
    result = asyncio.run(debug_code(llm, "print(sum(['1',2]))", settings=own, runner=LocalRunner()))
    assert result["verified"] is True and result["output"] == "3\n" and result["rounds"] == 1
    assert "TypeError" in result["error_before"] and result["diagnosis"] == "Смесват се число и текст."
    assert "-print(sum(['1',2]))" in result["diff"] and "+print(sum([int(x)" in result["diff"]
    # Моделът получава истинската грешка и реда ѝ.
    assert "unsupported operand" in llm.asked[0] and ">   1 | print(sum(['1',2]))" in llm.asked[0]


def test_a_failed_fix_is_tried_again_at_most_three_times(own: Settings) -> None:
    llm = Coder(*[f"Опит.\n{_fenced(f'print(nyama{number})')}" for number in range(5)])
    result = asyncio.run(debug_code(llm, "print(nyama)", settings=own, runner=LocalRunner()))
    assert result["rounds"] == 3 and len(llm.answers) == 2
    assert result["verified"] is False and "nyama2" in result["last_error"] and "не е успешна" in result["note"]
    llm = Coder("А.\n" + _fenced("print(b)"), "Б.\n" + _fenced("print('ok')"))
    second = asyncio.run(debug_code(llm, "print(a)", settings=own, runner=LocalRunner()))
    assert second["verified"] is True and second["output"] == "ok\n" and "name 'b'" in llm.asked[1]


def test_without_the_environment_the_fix_is_not_called_verified(own: Settings) -> None:
    llm = Coder("Липсва двуеточие.\n" + _fenced("def f():\n    return 1"))
    result = asyncio.run(debug_code(llm, "def f()\n    return 1", settings=own, runner=no_docker))
    assert result["verified"] is False and "Поправката не е проверена" in result["note"] and result["last_error"] == ""
    assert result["local"]["line"] == 1


def test_working_code_is_not_changed_but_a_wrong_result_is(own: Settings) -> None:
    llm = Coder()
    fine = asyncio.run(debug_code(llm, "print(2)", settings=own, runner=LocalRunner()))
    assert fine["verified"] is True and fine["fixed_code"] == "" and llm.asked == []
    llm = Coder("Знакът е обърнат.\n" + _fenced("print(5 + 3)"))
    wrong = asyncio.run(debug_code(llm, "print(5 - 3)", "трябва да излезе 8", settings=own, runner=LocalRunner()))
    assert wrong["output"] == "8\n" and "трябва да излезе 8" in llm.asked[0] and "2" in llm.asked[0]


def test_a_fix_that_throws_the_program_away_is_said(own: Settings) -> None:
    source = "\n".join(f"x{number} = {number}" for number in range(20)) + "\nprint(nyama)"
    llm = Coder("Готово.\n" + _fenced("print(1)"))
    assert "маха голяма част" in asyncio.run(debug_code(llm, source, settings=own, runner=LocalRunner()))["note"]


def test_a_traceback_gives_the_line_of_the_program() -> None:
    text = (
        'Traceback (most recent call last):\n  File "/work/main.py", line 2, in <module>\n    json.loads("x")\n'
        '  File "/usr/lib/python3.12/json/__init__.py", line 346, in loads\n    return x\njson.decoder.JSONDecodeError: Expecting value: line 1\n'
    )
    found = read_error(text, 'import json\njson.loads("x")\n')
    assert (found["type"], found["line"]) == ("JSONDecodeError", 2) and '>   2 | json.loads("x")' in found["around"]


def test_the_time_for_a_repair_ends_with_what_is_known(own: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("core.tools.coding.DEBUG_SECONDS", 1.5)

    class Slow(Coder):
        async def chat(self, *args: Any, **more: Any) -> str:
            if self.asked:
                await asyncio.sleep(30)
            return await super().chat(*args, **more)

    llm = Slow("Опит.\n" + _fenced("print(b)"), "x")
    result = asyncio.run(debug_code(llm, "print(a)", settings=own, runner=LocalRunner()))
    assert result["fixed_code"] == "print(b)" and result["verified"] is False and "не е успешна" in result["note"]


# --------------------------------------------------------------------------- permissions on the way to running


def _tool(client: TestClient, headers: dict[str, str], name: str, args: dict[str, Any]) -> dict[str, Any]:
    return client.post("/api/tools/run", headers=headers, json={"name": name, "arguments": args}).json()


def test_no_name_goes_around_the_rule_for_running(client: TestClient, auth_header: dict[str, str]) -> None:
    tools = client.app.state.tools
    runner = tools.sandbox_runner = LocalRunner()
    tools.llm = Coder("Опит.\n" + _fenced("print(1)"), _fenced("print(2)"))
    policy = lambda tool, value: client.put("/api/permissions/tools", headers=auth_header, json={"tool_name": tool, "policy": value})  # noqa: E731
    for stored, other in (("code_sandbox", "execute_code"), ("execute_code", "code_sandbox")):
        policy(stored, "needs_approval")
        assert _tool(client, auth_header, other, {"code": "print(1)"}).get("queued") is True
        assert _tool(client, auth_header, "debug_code", {"code": "print(a)"}).get("queued") is True
        assert _tool(client, auth_header, "generate_code", {"prompt": "x", "run": True}).get("queued") is True
        policy(stored, "always_allow")
    assert runner.commands == []
    policy("execute_code", "blocked")
    fixed = _tool(client, auth_header, "debug_code", {"code": "print(a)"})
    assert fixed["ok"] is True and fixed["result"]["verified"] is False and runner.commands == []
    assert "не е разрешено" in fixed["result"]["note"]


def test_the_model_sees_one_way_to_run_code(client: TestClient) -> None:
    tools = client.app.state.tools
    prompt = tools.tools_prompt()
    assert "- execute_code(code, language, files)" in prompt and "- code_sandbox(" not in prompt
    assert "Module 4" not in "".join(line for line in prompt.splitlines() if "code" in line)
    assert "execute_code; грешка в код → debug_code; нов код → generate_code" in prompt
    # Агент, на когото е разрешено само старото име, не остава без инструмента.
    assert "- code_sandbox(" in tools.tools_prompt(["code_sandbox"])


# --------------------------------------------------------------------------- exact formulas


@pytest.mark.parametrize(
    ("expression", "value"),
    [
        ("2^3", 8), ("15% * 200", 30), ("200 + 15%", 230), ("1,5 + 2", 3.5), ("median(1,2,3)", 2), ("mean(1,2)", 1.5), ("10 % 3", 1),
        ("1.0583**25", 4.123062357604973), ("200000*(0,03/12)/(1-(1+0,03/12)^-240)", 1109.1951957078413), ("120 000 × 3%", 3600),
        ("stdev(1,2,3,4)", 1.2909944487358056), ("max(1,2)", 2), ("2 ** 0.5", 1.4142135623730951),
    ],
)  # fmt: skip
def test_formulas_as_people_write_them(expression: str, value: float) -> None:
    assert compute_math(expression)["value"] == pytest.approx(value, rel=1e-12)


@pytest.mark.parametrize("expression", ["9**9**9", "1/0", "x + 1", "2 +", "(-8)**0.5", "().__class__", "sqrt(-1)", "round(1,2,3)", "'a'*9"])
def test_a_bad_formula_is_refused_in_bulgarian(expression: str) -> None:
    with pytest.raises(CodingError) as caught:
        compute_math(expression)
    text = str(caught.value)
    assert not any(word in text for word in ("invalid", "error", "math", "argument", "division"))


def test_run_results_carry_no_server_details(own: Settings) -> None:
    result = asyncio.run(ToolRegistry(own, sandbox_runner=LocalRunner()).run("execute_code", {"code": "import sys; print(sys.argv[0]); x"}))
    assert str(own.onyx_workspace_dir) not in json.dumps(result, ensure_ascii=False)
    assert "command" not in result["result"] and "workdir" not in result["result"]


@pytest.mark.parametrize(
    ("raw", "said"),
    [
        ("Traceback (most recent call last):\n  File \"/work/main.py\", line 1, in <module>\nZeroDivisionError: division by zero", "деление на нула (ZeroDivisionError, ред 1)"),
        ("NameError: name 'x' is not defined", "използва се името „x“, което не е зададено (NameError)"),
        ("TypeError: unsupported operand type(s) for +: 'int' and 'str'", "действието + не може да се извърши между int и str (TypeError)"),
        ("SyntaxError: '(' was never closed (ред 3)", "скобата „(“ не е затворена (SyntaxError, ред 3)"),
        ("CustomError: нещо свое", "CustomError: нещо свое"),
    ],
)
def test_an_error_is_told_in_bulgarian_with_its_name(raw: str, said: str) -> None:
    assert short_error(raw) == said


def test_a_script_may_write_into_an_output_folder(own: Settings) -> None:
    result = run_code_sandbox(own, "open('output/x.txt', 'w').write('1')", runner=LocalRunner())
    assert result["returncode"] == 0 and [row["name"] for row in result["files"]] == ["x.txt"]


# --------------------------------------------------------------------------- what the server needs

FAKE_DOCKER = """#!/bin/bash
echo "docker $*" >> "$LOG"
case "$1 $2" in
  "info ") exit "${DOCKER_INFO:-0}" ;;
  "image inspect") [ -f "$LOG.label" ] && cat "$LOG.label" || exit 1 ;;
  "build --label") echo "${3#onyx.recipe=}" > "$LOG.label" ;;
esac
"""


def _setup(tmp_path: Path, *args: str, **more: str) -> tuple[subprocess.CompletedProcess[str], list[str]]:
    tools = tmp_path / "bin"
    tools.mkdir(exist_ok=True)
    fakes = {"docker": FAKE_DOCKER, "python3": '#!/bin/bash\necho "python3 $*" >> "$LOG"\n', "ollama": '#!/bin/bash\necho "ollama $*" >> "$LOG"\n[ "$1" = list ] && echo "onyx:coder latest"\nexit 0\n'}
    for name, text in fakes.items():
        (tools / name).write_text(text, "utf-8")
        (tools / name).chmod(0o755)
    log = tmp_path / "log"
    log.write_text("", "utf-8")
    script = Path(__file__).parents[1] / "scripts/stage22-code.sh"
    env = {"PATH": f"{tools}:/usr/bin:/bin", "LOG": str(log), "ONYX_ROOT": str(tmp_path / "none"), **more}
    done = subprocess.run(["bash", str(script), *args], env=env, capture_output=True, text=True, check=False)
    return done, log.read_text("utf-8").splitlines()


def test_the_setup_builds_once_and_checks_the_lock(tmp_path: Path) -> None:
    first, did = _setup(tmp_path)
    assert first.returncode == 0 and "Готово" in first.stdout, first.stderr
    assert sum(line.startswith("docker build") for line in did) == 1
    run = next(line for line in did if line.startswith("docker run"))
    assert "--network none" in run and "--user 10001:10001" in run and "--pull never" in run
    assert not any("pull qwen" in line for line in did)
    again, did = _setup(tmp_path)
    assert again.returncode == 0 and not any(line.startswith("docker build") for line in did)


def test_the_setup_says_when_docker_does_not_answer(tmp_path: Path) -> None:
    done, did = _setup(tmp_path, "--without-model", DOCKER_INFO="1")
    assert done.returncode == 1 and "Docker не отговаря" in done.stderr
    assert not any(line.startswith("docker build") for line in did)


def test_the_environment_has_what_the_tests_of_a_project_need() -> None:
    recipe = (Path(__file__).parents[1] / "sandbox/Dockerfile").read_text("utf-8")
    assert all(name in recipe for name in ("pytest", "scipy", "xlrd", "typescript@", "/usr/local/bin/node", "USER sandbox"))
