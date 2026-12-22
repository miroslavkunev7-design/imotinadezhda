from __future__ import annotations

import asyncio
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from core.config import Settings
from core.tools.coding import CodingError, analyze_data, compute_math, debug_code, execute_code, explain_code, generate_code
from core.tools.codex import (
    CodexError,
    apply_edit,
    clone_workspace,
    file_tree,
    git_branch,
    git_commit,
    git_reset_hard,
    open_workspace,
    preview_edit,
    read_file,
    resolve_coder_model,
    run_checks,
    search_repo,
    status,
)
from core.tools.registry import ToolRegistry
from tests.code_runner import LocalRunner


def _settings(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    return Settings(
        postgres_password="p",
        onyx_api_token="t",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        ollama_url="http://127.0.0.1:9",
    )


class FakeCoder:
    async def chat(self, messages, model=None, stream=False, **_extra):
        last = messages[-1]["content"]
        if "Напиши само кода" in last:
            return "```python\ndef add(a, b):\n    return a + b\n```"
        if "Обясни на български" in last:
            return "Функцията събира две числа."
        return "Липсва двуеточие след def. Добави го."


def _seed_repo(root: Path) -> Path:
    repo = root / "sample"
    repo.mkdir(parents=True)
    (repo / "app.py").write_text("def greet(name):\n    return f'hello {name}'\n", encoding="utf-8")
    (repo / "test_app.py").write_text("from app import greet\n\ndef test_greet():\n    assert greet('onyx') == 'hello onyx'\n", encoding="utf-8")
    (repo / ".env").write_text("SECRET=1\n", encoding="utf-8")
    subprocess.run(["git", "init", "-b", "main"], cwd=repo, check=True, capture_output=True)
    subprocess.run(["git", "config", "user.name", "Test"], cwd=repo, check=True, capture_output=True)
    subprocess.run(["git", "config", "user.email", "test@localhost"], cwd=repo, check=True, capture_output=True)
    subprocess.run(["git", "add", "app.py", "test_app.py"], cwd=repo, check=True, capture_output=True)
    subprocess.run(["git", "commit", "-m", "seed"], cwd=repo, check=True, capture_output=True)
    return repo


def test_module4_generate_explain_debug() -> None:
    llm = FakeCoder()
    generated = asyncio.run(generate_code(llm, "напиши add", model="onyx:coder"))
    assert generated["capability"] == 21
    assert "def add" in generated["code"]
    explained = asyncio.run(explain_code(llm, generated["code"], model="onyx:core"))
    assert explained["capability"] == 22
    assert "събира" in explained["explanation"]
    debugged = asyncio.run(debug_code(llm, "def add(a, b)\n    return a + b\n", "SyntaxError", model="onyx:core"))
    assert debugged["capability"] == 23
    assert "двуеточие" in debugged["diagnosis"]
    assert "SyntaxError" in debugged["local"]["notes"]


def test_module4_execute_analyze_math(tmp_path: Path) -> None:
    settings = _settings(tmp_path)

    def runner(command, timeout):
        class Done:
            returncode = 0
            stdout = "3\n"
            stderr = ""

        return Done()

    executed = execute_code(settings, "print(1+2)", runner=runner)
    assert executed["capability"] == 24
    assert executed["passed"] is True
    table = settings.onyx_workspace_dir / "nums.csv"
    table.write_text("x,y\n1,2\n2,4\n3,6\n", encoding="utf-8")
    analyzed = analyze_data(settings, "nums.csv", target="y")
    assert analyzed["capability"] == 25
    assert analyzed["numeric"]["y"]["mean"] == 4
    assert analyzed["correlation"]["x"] == pytest.approx(1.0)
    math = compute_math("sqrt(x) + y * 2", {"x": 9, "y": 3})
    assert math["capability"] == 26
    assert math["value"] == 9
    with pytest.raises(CodingError):
        compute_math("__import__('os').system('id')")
    with pytest.raises(CodingError):
        analyze_data(settings, "../nums.csv")


def test_codex_workspace_search_edit_git_and_pytest(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    opened = open_workspace(settings, "repo")
    assert opened["branch"] in {"main", "master"}
    source = _seed_repo(settings.onyx_workspace_dir)
    cloned = clone_workspace(settings, "sample", "cloned")
    assert cloned["repo"] == "cloned"
    tree = file_tree(settings, "cloned")
    paths = {item["path"] for item in tree["entries"]}
    assert "app.py" in paths
    assert ".env" not in paths
    found = search_repo(settings, "greet", "cloned")
    assert found["count"] >= 1
    read = read_file(settings, "app.py", "cloned")
    assert "1|" in read["content"] or "   1|" in read["content"]
    assert any(item["name"] == "greet" for item in read["symbols"])
    preview = preview_edit(settings, "app.py", "hello", "здравей", "cloned")
    assert preview["preview"] is True
    assert "здравей" in preview["diff"]
    apply_edit(settings, "app.py", "hello", "здравей", "cloned")
    after = read_file(settings, "app.py", "cloned")
    assert "здравей" in after["content"]
    diff = status(settings, "cloned")
    assert diff["changed_files"]
    git_branch(settings, "fix-greet", "cloned", create=True)
    committed = git_commit(settings, "fix: greet in bg", "cloned")
    assert committed["commit"]
    assert committed["branch"] == "fix-greet"
    tests = run_checks(settings, "cloned", suite="pytest", timeout=40, runner=LocalRunner())
    assert tests["passed"] is False
    (settings.onyx_workspace_dir / "codex" / "cloned" / "test_app.py").write_text(
        "from app import greet\n\ndef test_greet():\n    assert greet('onyx') == 'здравей onyx'\n",
        encoding="utf-8",
    )
    git_commit(settings, "test: match greeting", "cloned")
    passed = run_checks(settings, "cloned", suite="pytest", timeout=40, runner=LocalRunner())
    assert passed["passed"] is True
    with pytest.raises(CodexError):
        git_reset_hard(settings, "cloned", approve=False)
    reset = git_reset_hard(settings, "cloned", approve=True)
    assert reset["clean"] is True
    assert source.is_dir()


def test_codex_path_traversal_secrets_and_isolation(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    open_workspace(settings, "repo")
    (settings.onyx_workspace_dir / "codex" / "repo" / ".env").write_text("TOKEN=abc\n", encoding="utf-8")
    with pytest.raises(CodexError):
        read_file(settings, "../.env", "repo")
    with pytest.raises(CodexError):
        read_file(settings, "/etc/passwd", "repo")
    with pytest.raises(CodexError):
        read_file(settings, ".env", "repo")
    with pytest.raises(CodexError):
        clone_workspace(settings, "/etc", "stolen")
    other = Settings(
        postgres_password="p",
        onyx_api_token="t",
        onyx_workspace_dir=tmp_path / "other-agent",
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
    )
    other.onyx_workspace_dir.mkdir()
    open_workspace(other, "private")
    (other.onyx_workspace_dir / "codex" / "private" / "secret.txt").write_text("anna-only\n", encoding="utf-8")
    with pytest.raises(CodexError):
        read_file(settings, "secret.txt", "private")
    profile = resolve_coder_model(settings, available=["onyx:core"])
    assert profile["fallback"] is True
    assert profile["model"] == "onyx:core"
    ready = resolve_coder_model(settings, available=["onyx:coder", "onyx:core"])
    assert ready["fallback"] is False
    assert ready["model"] == "onyx:coder"
    missing = resolve_coder_model(settings, available=[])
    assert missing["fallback"] is True
    assert missing["model"] == "onyx:core"


def test_codex_api_module4_tools_and_agent_isolation(client: TestClient, auth_header: dict[str, str], settings: Settings) -> None:
    assert client.get("/api/codex/status").status_code == 401
    names = {item["name"] for item in client.get("/api/tools", headers=auth_header).json()["tools"]}
    assert {
        "generate_code",
        "explain_code",
        "debug_code",
        "execute_code",
        "analyze_data",
        "compute_math",
        "codex",
        "code_sandbox",
    } <= names

    math = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "compute_math", "arguments": {"expression": "2 + 3 * 4"}},
    )
    assert math.json()["ok"] is True
    assert math.json()["result"]["value"] == 14

    settings.onyx_workspace_dir.mkdir(parents=True, exist_ok=True)
    (settings.onyx_workspace_dir / "sales.csv").write_text("n,v\n1,10\n2,20\n", encoding="utf-8")
    analyzed = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "analyze_data", "arguments": {"path": "sales.csv"}},
    )
    assert analyzed.json()["ok"] is True
    assert analyzed.json()["result"]["rows"] == 2

    opened = client.post("/api/codex/open", headers=auth_header, json={"name": "studio"})
    assert opened.status_code == 200
    status_body = client.get("/api/codex/status", headers=auth_header)
    assert status_body.status_code == 200
    assert status_body.json()["repo"] == "studio"

    traversal = client.get("/api/codex/file", headers=auth_header, params={"path": "../.env"})
    assert traversal.status_code == 400

    anna = client.post(
        "/api/agents",
        headers=auth_header,
        json={"name": "Анна код", "memory_scope": "isolated"},
    ).json()["agent"]["id"]
    boris = client.post(
        "/api/agents",
        headers=auth_header,
        json={"name": "Борис код", "memory_scope": "isolated"},
    ).json()["agent"]["id"]
    anna_open = client.post(
        "/api/codex/open",
        headers=auth_header,
        params={"agent_id": anna},
        json={"name": "anna-repo", "agent_id": anna},
    )
    assert anna_open.status_code == 200
    stolen = client.get("/api/codex/status", headers=auth_header, params={"agent_id": boris})
    assert stolen.status_code == 200
    assert stolen.json().get("empty") is True or stolen.json().get("repo") != "anna-repo"

    registry = ToolRegistry(settings)
    assert any(item["name"] == "codex" for item in registry.list_tools())
