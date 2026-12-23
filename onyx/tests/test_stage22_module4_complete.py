"""Module 4 items #22, #23, #24 and #27: real runs, real repairs, real projects, Basic and UltraCode."""

from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from core.config import Settings
from core.effort import get_level, working_at
from core.tools.code_sandbox import run_code_sandbox
from core.tools.coding import CodingError, debug_code, execute_code, generate_code
from core.tools.codex import CodexError, dispatch, refused_path
from tests.code_runner import LocalRunner, no_docker

INTERNAL = re.compile(
    r"run_code_sandbox|generate_code|debug_code|execute_code|code_sandbox|check_in_container|"
    r"onyx:coder|onyx:core|onyx:ultra|qwen|LocalRunner|docker run",
    re.IGNORECASE,
)
PNG = b"\x89PNG\r\n\x1a\n"


@pytest.fixture
def own(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    (workspace / "uploads").mkdir(parents=True)
    return Settings(
        postgres_password="p",
        onyx_api_token="t",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        ollama_url="http://127.0.0.1:9",
    )


class Coder:
    def __init__(self, *answers: str) -> None:
        self.answers = list(answers)
        self.asked: list[str] = []

    async def chat(self, messages: list[dict[str, str]], model: str | None = None, stream: bool = False, **_more: Any) -> str:
        self.asked.append(messages[-1]["content"])
        return self.answers.pop(0)


def _fenced(code: str, language: str = "python") -> str:
    return f"```{language}\n{code}\n```"


def _plain(text: str) -> None:
    assert not INTERNAL.search(text), text


def _tool(client: TestClient, headers: dict[str, str], name: str, args: dict[str, Any]) -> dict[str, Any]:
    return client.post("/api/tools/run", headers=headers, json={"name": name, "arguments": args}).json()


# --------------------------------------------------------------------------- #22 Python execution


@pytest.mark.parametrize("level", ["basic", "ultracode"])
def test_python_runs_and_returns_stdout_stderr_and_exit_code(own: Settings, level: str) -> None:
    with working_at(get_level(level)):
        ok = execute_code(own, "import sys\nprint('сбор', 2 + 3)\nprint('шум', file=sys.stderr)\n", runner=LocalRunner())
        bad = execute_code(own, "print(1 / 0)\n", runner=LocalRunner())
    assert ok["passed"] is True and ok["returncode"] == 0
    assert ok["stdout"] == "сбор 5\n" and "шум" in ok["stderr"]
    assert bad["passed"] is False and bad["returncode"] != 0
    assert "деление на нула" in bad["error"]
    _plain(bad["error"])
    _plain(bad["summary"])
    if level == "ultracode":
        assert bad["local"]["type"] == "ZeroDivisionError" and bad["local"]["line"] == 1
        assert "1 / 0" in bad["local"]["around"]
    else:
        assert "local" not in bad


def test_a_chart_and_a_table_reach_the_person(own: Settings) -> None:
    code = (
        "import matplotlib\nmatplotlib.use('Agg')\nimport matplotlib.pyplot as plt\n"
        "plt.plot([1, 2, 3], [2, 3, 5])\nplt.savefig('grafika.png')\n"
        "open('smetka.csv', 'w', encoding='utf-8').write('цена\\n10\\n')\nprint('готово')\n"
    )
    result = execute_code(own, code, runner=LocalRunner())
    names = {item["name"] for item in result["files"]}
    assert result["passed"] is True and result["stdout"] == "готово\n"
    assert names == {"grafika.png", "smetka.csv"}
    assert [item["name"] for item in result["charts"]] == ["grafika.png"]
    chart = own.onyx_workspace_dir / "outputs" / "grafika.png"
    assert chart.read_bytes().startswith(PNG)
    assert (own.onyx_workspace_dir / "outputs" / "smetka.csv").read_text(encoding="utf-8").startswith("цена")


def test_timeout_and_memory_stay_on_the_container_line(own: Settings) -> None:
    runner = LocalRunner()
    timed = execute_code(own, "while True:\n    pass\n", timeout=2, runner=LocalRunner(seconds=0.4))
    assert timed["timed_out"] is True and timed["passed"] is False
    assert "спряна" in timed["error"]
    _plain(timed["error"])
    run_code_sandbox(own, "print(1)", runner=runner)
    line = runner.commands[0]
    option = lambda name: line[line.index(name) + 1]  # noqa: E731
    assert option("--memory") == option("--memory-swap") == "1g"
    assert option("--network") == "none" and option("--pids-limit") == "64"
    assert "--read-only" in line and option("--cap-drop") == "ALL"


def test_python_never_runs_on_the_server_when_the_sandbox_is_missing(own: Settings) -> None:
    with pytest.raises(CodingError, match="не е пуснат") as caught:
        execute_code(own, "print(1)", runner=no_docker)
    _plain(str(caught.value))
    assert "docker" not in str(caught.value).lower()


# --------------------------------------------------------------------------- #23 code generation


@pytest.mark.parametrize("level", ["basic", "ultracode"])
def test_generated_python_is_syntax_checked_on_every_level(own: Settings, level: str) -> None:
    llm = Coder(_fenced("def add(a, b)\n    return a + b"), _fenced("def add(a, b):\n    return a + b"))
    with working_at(get_level(level)):
        result = asyncio.run(generate_code(llm, "събери две числа", settings=own, runner=LocalRunner()))
    assert result["code"] == "def add(a, b):\n    return a + b"
    assert result["checked"] is True and result["ran"] is False
    _plain(result["summary"])
    ast_ok = compile(result["code"], "add.py", "exec")
    assert ast_ok is not None


def test_ultracode_repairs_syntax_a_second_time_when_basic_stops(own: Settings) -> None:
    broken, still, fixed = "def f(:", "def f((:", "def f():\n    return 1"
    basic = Coder(_fenced(broken), _fenced(still), _fenced(fixed))
    with working_at(get_level("basic")):
        first = asyncio.run(generate_code(basic, "функция", settings=own, runner=LocalRunner()))
    assert first["checked"] is False and first["code"] == still
    ultra = Coder(_fenced(broken), _fenced(still), _fenced(fixed))
    with working_at(get_level("ultracode")):
        second = asyncio.run(generate_code(ultra, "функция", settings=own, runner=LocalRunner()))
    assert second["checked"] is True and second["code"] == fixed
    assert "граничните случаи" in ultra.asked[0]
    assert "граничните случаи" not in basic.asked[0]


@pytest.mark.parametrize(
    ("language", "source"),
    [
        ("javascript", "function add(a, b) { return a + b; }"),
        ("sql", "SELECT city FROM clients WHERE city = 'Габрово';"),
        ("bash", "echo hello"),
        ("typescript", "export function add(a: number, b: number) { return a + b; }"),
    ],
)
def test_other_languages_are_generated_without_being_called_run(own: Settings, language: str, source: str) -> None:
    llm = Coder(_fenced(source, language if language != "javascript" else "js"))
    result = asyncio.run(generate_code(llm, "напиши", language, settings=own, runner=LocalRunner()))
    assert source.split()[0] in result["code"]
    assert result["ran"] is False
    _plain(result["summary"])


def test_generated_python_can_be_run_and_the_real_output_comes_back(own: Settings) -> None:
    llm = Coder(_fenced("print(6 * 7)"))
    result = asyncio.run(generate_code(llm, "умножи", settings=own, runner=LocalRunner(), run=True))
    assert result["ran"] is True and result["output"] == "42\n" and result["checked"] is True


def test_generation_errors_are_bulgarian_and_name_no_internal_tool() -> None:
    with pytest.raises(CodingError, match="липсва описание") as missing:
        asyncio.run(generate_code(Coder(), "  "))
    _plain(str(missing.value))
    with pytest.raises(CodingError, match="не е на разположение") as silent:
        asyncio.run(generate_code(None, "напиши"))
    _plain(str(silent.value))


# --------------------------------------------------------------------------- #24 debugging


@pytest.mark.parametrize("level", ["basic", "ultracode"])
def test_a_bug_is_reproduced_diagnosed_patched_and_verified(own: Settings, level: str) -> None:
    source = "print(sum(['1', 2]))\n"
    llm = Coder("Първото число е текст, а второто е цяло.\n" + _fenced("print(sum([1, 2]))"))
    with working_at(get_level(level)):
        result = asyncio.run(debug_code(llm, source, settings=own, runner=LocalRunner()))
    assert result["verified"] is True and result["output"] == "3\n"
    assert "TypeError" in result["error_before"]
    assert result["local"]["line"] == 1 and result["local"]["type"] == "TypeError"
    assert "-print(sum(['1', 2]))" in result["diff"] and "+print(sum([1, 2]))" in result["diff"]
    assert "unsupported operand" in llm.asked[0]
    _plain(result["summary"])
    if level == "ultracode":
        assert "Редът с грешката" in result["diagnosis"]
        assert "print(sum(['1', 2]))" in result["diagnosis"]


def test_ultracode_keeps_trying_after_the_basic_limit(own: Settings) -> None:
    answers = [f"Опит {number}.\n{_fenced(f'print(nyama{number})')}" for number in range(6)]
    with working_at(get_level("basic")):
        basic = asyncio.run(debug_code(Coder(*answers), "print(nyama)", settings=own, runner=LocalRunner()))
    with working_at(get_level("ultracode")):
        ultra = asyncio.run(debug_code(Coder(*answers), "print(nyama)", settings=own, runner=LocalRunner()))
    assert basic["rounds"] == 3 and ultra["rounds"] == 5
    assert basic["verified"] is False and ultra["verified"] is False


def test_an_unverified_patch_is_never_called_a_repair(own: Settings) -> None:
    llm = Coder("Липсва двуеточие.\n" + _fenced("def f():\n    return 1"))
    result = asyncio.run(debug_code(llm, "def f()\n    return 1", settings=own, runner=no_docker))
    assert result["verified"] is False and result["fixed_code"].startswith("def f():")
    assert "не е проверена" in result["note"]
    _plain(result["note"])
    _plain(result["summary"])


# --------------------------------------------------------------------------- #27 software development


def test_a_project_is_edited_searched_tested_and_kept_apart(own: Settings, tmp_path: Path) -> None:
    dispatch(own, "open", {"repo": "kalk"})
    dispatch(own, "create", {"repo": "kalk", "path": "app.py", "content": "def add(a, b):\n    return a - b\n"})
    dispatch(own, "create", {"repo": "kalk", "path": "tests/test_app.py", "content": "from app import add\n\ndef test_add():\n    assert add(2, 3) == 5\n"})
    dispatch(own, "commit", {"repo": "kalk", "message": "начало"})
    found = dispatch(own, "search", {"repo": "kalk", "query": "return a - b"})
    assert found["count"] == 1 and found["matches"][0]["path"] == "app.py"
    preview = dispatch(own, "preview", {"repo": "kalk", "path": "app.py", "old": "a - b", "new": "a + b"})
    assert preview["preview"] is True and "+    return a + b" in preview["diff"]
    runner = LocalRunner()
    failed = dispatch(own, "tests", {"repo": "kalk"}, runner=runner)
    assert failed["passed"] is False
    dispatch(own, "edit", {"repo": "kalk", "path": "app.py", "old": "a - b", "new": "a + b"})
    shown = dispatch(own, "diff", {"repo": "kalk"})
    assert "+    return a + b" in shown["diff"]
    passed = dispatch(own, "tests", {"repo": "kalk"}, runner=runner)
    assert passed["passed"] is True
    line = runner.commands[0]
    assert line[line.index("--network") + 1] == "none"
    other = Settings(
        postgres_password="p",
        onyx_api_token="t",
        onyx_workspace_dir=tmp_path / "other-agent",
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        ollama_url="http://127.0.0.1:9",
    )
    other.onyx_workspace_dir.mkdir()
    dispatch(other, "open", {"repo": "tajen"})
    dispatch(other, "create", {"repo": "tajen", "path": "secret.py", "content": "KEY = 'anna'\n"})
    with pytest.raises(CodexError):
        dispatch(own, "read", {"repo": "tajen", "path": "secret.py"})
    with pytest.raises(CodexError, match="вътре в проекта"):
        dispatch(own, "read", {"repo": "kalk", "path": "../other-agent/secret.py"})
    assert refused_path("../.env") == "пътят трябва да е вътре в проекта"


def test_ultracode_search_shows_the_lines_around_the_hit(own: Settings) -> None:
    dispatch(own, "open", {"repo": "demo"})
    dispatch(own, "create", {"path": "app.py", "content": "a = 1\nb = 2\ntotal = a + b\nprint(total)\n"})
    with working_at(get_level("basic")):
        basic = dispatch(own, "search", {"query": "total = a + b"})
    with working_at(get_level("ultracode")):
        ultra = dispatch(own, "search", {"query": "total = a + b"})
    assert "around" not in basic["matches"][0]
    assert "total = a + b" in ultra["matches"][0]["around"]
    assert "b = 2" in ultra["matches"][0]["around"]


def test_default_permissions_queue_running_and_refuse_a_path_outside_the_project(
    client: TestClient, auth_header: dict[str, str]
) -> None:
    client.app.state.tools.sandbox_runner = LocalRunner()
    client.app.state.tools.llm = Coder(_fenced("print(1)"))
    queued = _tool(client, auth_header, "execute_code", {"code": "print(1)"})
    assert queued.get("queued") is True
    generated = _tool(client, auth_header, "generate_code", {"prompt": "печат на единица"})
    assert generated.get("ok") is True and "print(1)" in generated["result"]["code"]
    debug = _tool(client, auth_header, "debug_code", {"code": "print(a)"})
    assert debug.get("queued") is True
    opened = client.post("/api/codex/open", headers=auth_header, json={"name": "studio"})
    assert opened.status_code == 200
    traversal = client.get("/api/codex/file", headers=auth_header, params={"path": "../.env"})
    assert traversal.status_code == 400
    assert "вътре в проекта" in traversal.json()["detail"]
    _plain(traversal.json()["detail"])
    write = client.post("/api/codex/file", headers=auth_header, json={"action": "create", "path": "a.py", "content": "x = 1\n"})
    assert write.status_code == 202
    blocked = client.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "codex", "policy": "blocked"})
    assert blocked.status_code == 200
    assert client.get("/api/codex/status", headers=auth_header).status_code == 403


def test_codex_errors_stay_bulgarian_and_hide_server_paths(own: Settings) -> None:
    dispatch(own, "open", {"repo": "demo"})
    with pytest.raises(CodexError) as missing:
        dispatch(own, "read", {"path": "nyama.py"})
    text = str(missing.value)
    assert "няма файл" in text
    assert str(own.onyx_workspace_dir) not in text
    _plain(text)
    with pytest.raises(CodexError, match="одобрение от човек"):
        dispatch(own, "reset", {"approve": True})


def test_two_agents_keep_separate_projects_through_the_api(client: TestClient, auth_header: dict[str, str], settings: Settings) -> None:
    anna = client.post("/api/agents", headers=auth_header, json={"name": "Анна код 22", "memory_scope": "isolated"}).json()["agent"]["id"]
    boris = client.post("/api/agents", headers=auth_header, json={"name": "Борис код 22", "memory_scope": "isolated"}).json()["agent"]["id"]
    opened = client.post("/api/codex/open", headers=auth_header, params={"agent_id": anna}, json={"name": "anna-repo"})
    assert opened.status_code == 200
    stolen = client.get("/api/codex/tree", headers=auth_header, params={"agent_id": boris, "repo": "anna-repo"})
    assert stolen.status_code == 400
    empty = client.get("/api/codex/status", headers=auth_header, params={"agent_id": boris}).json()
    assert empty.get("empty") is True
    roots = list((settings.onyx_workspace_dir.parent).glob("*-agents"))
    assert roots, "изолираният агент трябва да има своя папка"
    blob = json.dumps(empty, ensure_ascii=False)
    assert "anna-repo" not in blob
