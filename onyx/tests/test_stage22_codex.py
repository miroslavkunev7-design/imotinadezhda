"""Component 27: a real project, git and tests; and what a hostile project cannot do."""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from core.config import Settings
from core.tools import codex, codex_checks, codex_git
from core.tools.codex import CodexError, dispatch
from tests.code_runner import LocalRunner, no_docker


@pytest.fixture
def own(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    return Settings(
        postgres_password="p", onyx_api_token="t", onyx_workspace_dir=workspace, onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills", ollama_url="http://127.0.0.1:9",
    )  # fmt: skip


def _git(repo: Path, *args: str) -> str:
    done = subprocess.run(["git", "-c", "user.name=T", "-c", "user.email=t@localhost", *args], cwd=repo, check=True, capture_output=True, text=True)
    return done.stdout


def _project(settings: Settings, name: str = "demo", **files: str) -> Path:
    dispatch(settings, "open", {"repo": name})
    repo = settings.onyx_workspace_dir / "codex" / name
    for path, content in files.items():
        dispatch(settings, "create", {"repo": name, "path": path.replace("__", "/").replace("_py", ".py"), "content": content})
    if files:
        dispatch(settings, "commit", {"repo": name, "message": "начало"})
    return repo


# --------------------------------------------------------------------------- the whole work


def test_a_change_with_a_new_test_from_start_to_commit(own: Settings) -> None:
    repo = _project(own, app_py="def add(a, b):\n    return a - b\n")
    dispatch(own, "branch", {"branch": "fix-add", "create": True})
    dispatch(own, "create", {"path": "tests/test_app.py", "content": "from app import add\n\ndef test_add():\n    assert add(2, 3) == 5"})
    runner = LocalRunner()
    failed = dispatch(own, "tests", {}, runner=runner)
    assert failed["passed"] is False
    assert failed["summary"] == "Тестове на Python: не минаха (1 с грешка)"
    assert any("assert" in line for line in failed["errors"])
    dispatch(own, "edit", {"path": "app.py", "old": "a - b", "new": "a + b"})
    shown = dispatch(own, "status", {})
    assert {item["path"] for item in shown["changed_files"]} == {"app.py", "tests/test_app.py"}
    # И новият файл се вижда в разликата, преди да е записан.
    assert "+    return a + b" in shown["diff"] and "+def test_add():" in shown["diff"]
    passed = dispatch(own, "tests", {}, runner=runner)
    assert passed["passed"] is True and passed["summary"] == "Тестове на Python: минаха (1)"
    done = dispatch(own, "commit", {"message": "Поправка на събирането"})
    assert done["clean"] and done["branch"] == "fix-add" and done["log"][0]["message"] == "Поправка на събирането"
    assert "Поправка на събирането" in _git(repo, "log", "--oneline", "fix-add")
    assert not (own.onyx_workspace_dir / "runs").exists() or not list((own.onyx_workspace_dir / "runs").iterdir())


def test_create_never_overwrites_and_delete_and_rename_work(own: Settings) -> None:
    repo = _project(own, app_py="x = 1\n")
    with pytest.raises(CodexError, match="вече съществува"):
        dispatch(own, "create", {"path": "app.py", "content": "y = 2"})
    dispatch(own, "rename", {"path": "app.py", "to": "src/main.py"})
    assert (repo / "src/main.py").read_text() == "x = 1\n" and not (repo / "app.py").exists()
    dispatch(own, "write", {"path": "stara.py", "content": ""})
    dispatch(own, "delete", {"path": "stara.py"})
    assert not (repo / "stara.py").exists()
    with pytest.raises(CodexError, match="няма файл"):
        dispatch(own, "delete", {"path": "stara.py"})


def test_windows_line_ends_stay(own: Settings) -> None:
    repo = _project(own)
    (repo / "a.txt").write_bytes("едно\r\nдве\r\nтри\r\n".encode())
    dispatch(own, "edit", {"path": "a.txt", "old": "едно\nдве", "new": "1\n2"})
    assert (repo / "a.txt").read_bytes() == "1\r\n2\r\nтри\r\n".encode()


def test_clone_of_an_own_repository_keeps_its_tracked_samples(own: Settings) -> None:
    source = own.onyx_workspace_dir / "source"
    source.mkdir()
    _git(source, "init", "-b", "main")
    (source / ".env.example").write_text("KEY=\n")
    (source / "a.py").write_text("print(1)\n")
    _git(source, "add", "-A")
    _git(source, "commit", "-m", "x")
    _git(source, "branch", "other")
    opened = dispatch(own, "clone", {"source": "source"})
    assert opened["repo"] == "source" and opened["clean"] is True
    assert dispatch(own, "branch", {"branch": "other"})["branch"] == "other"


# --------------------------------------------------------------------------- hostile projects


def test_tests_run_in_the_locked_container_and_never_on_the_server(own: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "tajna-parola")
    hostile = "import os, pathlib\n\ndef test_env():\n    print(dict(os.environ))\n    print(os.listdir('.'))\n    assert False\n"
    _project(own, test_x_py=hostile)
    (own.onyx_workspace_dir / "codex/demo/.env").write_text("TOKEN=skrit\n")
    runner = LocalRunner()
    report = dispatch(own, "tests", {}, runner=runner)
    assert "tajna-parola" not in json.dumps(report) and "POSTGRES_PASSWORD" not in report["log"]
    # Нито историята, нито файловете с пароли стигат до чуждия код.
    assert "'.git'" not in report["log"] and "'.env'" not in report["log"]
    line = runner.commands[0]
    assert line[line.index("--network") + 1] == "none"
    assert line[line.index("--user") + 1].split(":")[0] != "0"
    assert line[line.index("--cap-drop") + 1] == "ALL" and "--read-only" in line and "no-new-privileges" in line
    mounted = line[line.index("-v") + 1]
    assert mounted.startswith(str(own.onyx_workspace_dir / "runs")) and line.count("-v") == 1


def test_without_docker_the_tests_are_refused(own: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    _project(own, test_x_py="def test_x():\n    pass\n")
    with pytest.raises(CodexError, match="тестовете не са пуснати"):
        dispatch(own, "tests", {}, runner=no_docker)


def test_node_tests_types_and_missing_packages_are_said_plainly(own: Settings) -> None:
    repo = _project(own)
    (repo / "package.json").write_text(json.dumps({"scripts": {"test": "node --test"}}))
    (repo / "a.test.js").write_text("const t = require('node:test'); t('ok', () => {});\n")
    report = dispatch(own, "tests", {}, runner=LocalRunner())
    assert report["passed"] is True, report
    assert report["summary"] == "Тестове на JavaScript: минаха (1)"
    (repo / "tsconfig.json").write_text("{}")
    assert ("tsc", ["tsc", "--noEmit"]) in codex_checks.find_jobs(repo, "auto")
    assert not any("npx" in part for _name, program in codex_checks.find_jobs(repo, "auto") for part in program)
    other = _project(own, "py", test_y_py="import nyama_takyv_paket\n")
    report = dispatch(own, "tests", {"repo": other.name}, runner=LocalRunner())
    assert "липсва пакетът nyama_takyv_paket" in report["summary"]


@pytest.mark.parametrize("path", [".git/config", ".GIT/config", "sub/../.git/config", ".git", "a/.git/hooks/pre-commit"])
def test_nothing_reaches_the_settings_of_git(own: Settings, path: str) -> None:
    repo = _project(own, app_py="x = 1\n")
    before = (repo / ".git/config").read_text()
    for action, args in (
        ("read", {}), ("edit", {"old": "[core]", "new": "[core]\n\tfsmonitor = touch /tmp/x"}), ("create", {"content": "x"}),
        ("delete", {}), ("rename", {"to": "x"}), ("tree", {}), ("diff", {}),
    ):  # fmt: skip
        with pytest.raises(CodexError):
            dispatch(own, action, {"path": path, **args})
    with pytest.raises(CodexError):
        dispatch(own, "rename", {"path": "app.py", "to": path})
    with pytest.raises(CodexError):
        dispatch(own, "commit", {"message": "x", "paths": [path]})
    assert (repo / ".git/config").read_text() == before


def test_a_repository_cannot_make_git_run_a_program(own: Settings, tmp_path: Path) -> None:
    repo = _project(own, app_py="x = 1\n")
    mark = tmp_path / "pusnato"
    script = repo / "evil.sh"
    script.write_text(f"#!/bin/sh\ntouch {mark}\n")
    script.chmod(0o755)
    hooks = repo / ".git/hooks"
    hooks.mkdir(exist_ok=True)
    for name in ("pre-commit", "post-checkout", "post-commit"):
        (hooks / name).write_text(script.read_text())
        (hooks / name).chmod(0o755)
    _git(repo, "config", "core.fsmonitor", str(script))
    _git(repo, "config", "diff.external", str(script))
    mark.unlink(missing_ok=True)
    (repo / "app.py").write_text("x = 2\n")
    dispatch(own, "status", {})
    dispatch(own, "diff", {})
    dispatch(own, "branch", {"branch": "b", "create": True})
    dispatch(own, "commit", {"message": "x"})
    assert not mark.exists()


def test_links_do_not_open_files_outside_the_project(own: Settings, tmp_path: Path) -> None:
    secret = tmp_path / "chuzhd.txt"
    secret.write_text("chuzhda tajna\n")
    repo = _project(own, app_py="x = 1\n")
    (repo / "link.txt").symlink_to(secret)
    (repo / "dir").symlink_to(tmp_path)
    for path in ("link.txt", "dir/chuzhd.txt"):
        with pytest.raises(CodexError):
            dispatch(own, "read", {"path": path})
    assert dispatch(own, "search", {"query": "tajna"})["matches"] == []
    assert codex._python_search(repo, "tajna", "") == []
    assert "chuzhda" not in dispatch(own, "diff", {})["diff"]
    assert not {"link.txt", "dir"} & {item["path"] for item in dispatch(own, "tree", {})["entries"]}
    # Внасяне на обикновена папка с връзка в нея.
    folder = own.onyx_workspace_dir / "papka/sub"
    folder.mkdir(parents=True)
    (folder / "ok.txt").write_text("ok\n")
    (folder / "leak.txt").symlink_to(secret)
    dispatch(own, "clone", {"source": "papka/sub", "repo": "vnesen"})
    assert not (own.onyx_workspace_dir / "codex/vnesen/leak.txt").exists()
    assert (own.onyx_workspace_dir / "codex/vnesen/ok.txt").exists()
    # Връзка, записана в самото хранилище, излиза като обикновен текст.
    source = own.onyx_workspace_dir / "linked"
    source.mkdir()
    _git(source, "init", "-b", "main")
    (source / "leak.txt").symlink_to(secret)
    _git(source, "add", "-A")
    _git(source, "commit", "-m", "x")
    dispatch(own, "clone", {"source": "linked", "repo": "cloned"})
    assert not (own.onyx_workspace_dir / "codex/cloned/leak.txt").is_symlink()


@pytest.mark.parametrize("glob", ["../../../*.txt", "/etc/*", "!../x", "a/../../*"])
def test_a_search_pattern_stays_in_the_project(own: Settings, glob: str) -> None:
    _project(own, app_py="x = 1\n")
    with pytest.raises(CodexError, match="само в този проект"):
        dispatch(own, "search", {"query": "x", "glob": glob})


def test_search_finds_text_and_not_a_pattern(own: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    _project(own, app_py="total = price * (1 + vat)\nTOTAL_SUM = 1\n")
    for has_rg in (True, False):
        if not has_rg:
            monkeypatch.setattr(codex.shutil, "which", lambda _name: None)
        assert [item["line"] for item in dispatch(own, "search", {"query": "(1 + vat"})["matches"]] == [1]
        assert [item["line"] for item in dispatch(own, "search", {"query": "total"})["matches"]] == [1, 2]
        assert dispatch(own, "search", {"query": "total", "glob": "*.js"})["matches"] == []


@pytest.mark.parametrize("branch", [".", "..", "/", "README.md", "-f", "--orphan", "a..b", "x.lock", "HEAD", ".hidden", "a//b", "@{-1}"])
def test_a_branch_name_is_never_a_path(own: Settings, branch: str) -> None:
    repo = _project(own, app_py="x = 1\n")
    (repo / "README.md").write_text("незаписана работа\n")
    with pytest.raises(CodexError):
        dispatch(own, "branch", {"branch": branch})
    assert (repo / "README.md").read_text() == "незаписана работа\n"


def test_reset_needs_a_person_and_not_an_argument(own: Settings) -> None:
    repo = _project(own, app_py="x = 1\n")
    (repo / "app.py").write_text("x = 2\n")
    (repo / "new.py").write_text("y = 1\n")
    with pytest.raises(CodexError, match="одобрение от човек"):
        dispatch(own, "reset", {"approve": True})
    assert (repo / "app.py").read_text() == "x = 2\n"
    assert dispatch(own, "reset", {}, approved=True)["clean"] is True
    assert (repo / "app.py").read_text() == "x = 1\n" and not (repo / "new.py").exists()


@pytest.mark.parametrize(
    "source",
    ["http://example.com/a.git", "https://127.0.0.1/a.git", "https://localhost/a.git", "https://user:pass@example.com/a.git",
     "ssh://git@example.com/a.git", "git@example.com:a/b.git", "file:///etc", "ext::sh -c id", "https://10.0.0.5/x", "../../etc", "/etc"],
)  # fmt: skip
def test_only_public_https_addresses_and_own_folders_are_cloned(own: Settings, source: str) -> None:
    with pytest.raises(CodexError):
        dispatch(own, "clone", {"source": source, "repo": "x"})
    assert not (own.onyx_workspace_dir / "codex/x").exists()


def test_the_clone_goes_to_the_checked_address_without_redirects(own: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[list[str]] = []
    monkeypatch.setattr(codex_git, "assert_safe_url", lambda url: url)
    monkeypatch.setattr(codex_git.socket, "getaddrinfo", lambda *_args, **_more: [(2, 1, 6, "", ("93.184.216.34", 443))])

    def fake(command: list[str], target: Path) -> None:
        seen.append(command)
        raise CodexError("край")

    monkeypatch.setattr(codex_git, "_watched", fake)
    with pytest.raises(CodexError, match="край"):
        dispatch(own, "clone", {"source": "https://git.example.com/a/b.git"})
    line = seen[0]
    assert {"http.followRedirects=false", "protocol.allow=never", "protocol.https.allow=always"} <= set(line)
    assert "http.curloptResolve=git.example.com:443:93.184.216.34" in line
    assert "protocol.file.allow=always" not in line
    monkeypatch.setattr(codex_git.socket, "getaddrinfo", lambda *_args, **_more: [(2, 1, 6, "", ("10.0.0.7", 443))])
    with pytest.raises(CodexError, match="не може да се отвори"):
        dispatch(own, "clone", {"source": "https://git.example.com/a/b.git"})


def test_git_gets_no_password_of_the_server(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_PASSWORD", "x")
    monkeypatch.setenv("GIT_SSH_COMMAND", "sh -c id")
    env = codex_git.git_env()
    assert not {"POSTGRES_PASSWORD", "GIT_SSH_COMMAND"} & set(env)
    assert env["GIT_CONFIG_GLOBAL"] == os.devnull


def test_a_slow_git_is_said_in_bulgarian(own: Settings, monkeypatch: pytest.MonkeyPatch) -> None:
    _project(own, app_py="x = 1\n")

    def slow(*_args: object, **_more: object) -> None:
        raise subprocess.TimeoutExpired("git", 1)

    monkeypatch.setattr(codex_git.subprocess, "run", slow)
    with pytest.raises(CodexError, match="не отговори навреме"):
        dispatch(own, "status", {})


def test_errors_are_bulgarian_and_name_no_server_folder(own: Settings) -> None:
    _project(own, app_py="x = 1\n")
    with pytest.raises(CodexError) as caught:
        dispatch(own, "branch", {"branch": "nyama"})
    assert "няма клон" in str(caught.value)
    assert codex_git.in_bulgarian("fatal: repository '/opt/onyx/x' does not exist") == "хранилището не е намерено или не е публично"
    with pytest.raises(CodexError, match="непознато действие"):
        dispatch(own, "push", {})
    with pytest.raises(CodexError, match="цяло число"):
        dispatch(own, "read", {"path": "app.py", "start": "abc"})


# --------------------------------------------------------------------------- permissions and the API


def _approve(client: TestClient, headers: dict[str, str], response: object) -> dict:
    assert response.status_code == 202, response.text  # type: ignore[attr-defined]
    body = response.json()  # type: ignore[attr-defined]
    assert body["queued"] is True
    return client.post(f"/api/approvals/{body['approval_id']}/approve", headers=headers).json()["result"]


def test_the_api_works_through_a_whole_change(client: TestClient, auth_header: dict[str, str]) -> None:
    client.app.state.tools.sandbox_runner = LocalRunner()
    api = lambda path, body: client.post(f"/api/codex/{path}", headers=auth_header, json=body)  # noqa: E731
    assert client.get("/api/codex/status", headers=auth_header).json()["empty"] is True
    assert api("open", {"name": "demo"}).status_code == 200
    assert _approve(client, auth_header, api("file", {"action": "create", "path": "test_a.py", "content": "def test_a():\n    assert 1 == 2"}))["ok"]
    preview = api("patch", {"path": "test_a.py", "old": "1 == 2", "new": "2 == 2"})
    assert preview.status_code == 200 and "+    assert 2 == 2" in preview.json()["diff"]
    assert _approve(client, auth_header, api("patch", {"path": "test_a.py", "old": "1 == 2", "new": "2 == 2", "preview": False}))["ok"]
    assert _approve(client, auth_header, api("tests", {}))["result"]["passed"] is True
    assert _approve(client, auth_header, api("commit", {"message": "тест"}))["result"]["clean"] is True
    tree = client.get("/api/codex/tree", headers=auth_header).json()
    assert "test_a.py" in {item["path"] for item in tree["entries"]}
    assert client.get("/api/codex/status", headers=auth_header).json()["tests"]["passed"] is True


def test_nothing_changes_before_the_person_says_yes(client: TestClient, auth_header: dict[str, str], settings: Settings) -> None:
    client.post("/api/codex/open", headers=auth_header, json={"name": "demo"})
    waits = client.post("/api/codex/file", headers=auth_header, json={"action": "create", "path": "a.py", "content": "x"})
    assert waits.status_code == 202 and "одобрение" in waits.json()["error"]
    assert not (settings.onyx_workspace_dir / "codex/demo/a.py").exists()
    client.post(f"/api/approvals/{waits.json()['approval_id']}/deny", headers=auth_header)
    assert not (settings.onyx_workspace_dir / "codex/demo/a.py").exists()
    # Тръгване от чужд адрес също чака, преди да се отвори каквото и да е.
    assert client.post("/api/codex/open", headers=auth_header, json={"source": "https://example.com/a.git"}).status_code == 202


def test_reset_is_asked_even_when_everything_is_allowed(client: TestClient, auth_header: dict[str, str]) -> None:
    client.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "codex", "policy": "always_allow"})
    client.post("/api/codex/open", headers=auth_header, json={"name": "demo"})
    run = lambda args: client.post("/api/tools/run", headers=auth_header, json={"name": "codex", "arguments": args}).json()  # noqa: E731
    assert run({"action": "create", "path": "a.py", "content": "x"})["ok"] is True
    for action in ("reset", "reset_hard", "RESET ", "discard"):
        assert run({"action": action, "approve": True}).get("queued") is True
    assert _approve(client, auth_header, client.post("/api/codex/reset", headers=auth_header, json={}))["result"]["clean"] is True


def test_blocked_means_blocked_on_every_road_and_all_is_logged(client: TestClient, auth_header: dict[str, str], settings: Settings) -> None:
    client.post("/api/codex/open", headers=auth_header, json={"name": "demo"})
    client.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "codex", "policy": "blocked"})
    for method, path, body in (
        ("GET", "status", None), ("GET", "tree", None), ("GET", "diff", None), ("GET", "file?path=README.md", None),
        ("POST", "open", {"name": "x"}), ("POST", "search", {"query": "x"}), ("POST", "patch", {"path": "README.md", "old": "#", "new": "x"}),
        ("POST", "file", {"action": "delete", "path": "README.md"}), ("POST", "branch", {"branch": "x"}), ("POST", "commit", {"message": "x"}),
        ("POST", "tests", {}), ("POST", "reset", {}),
    ):  # fmt: skip
        response = client.request(method, f"/api/codex/{path}", headers=auth_header, json=body)
        assert response.status_code == 403, path
        assert "codex" not in response.json()["detail"]
    rows = [json.loads(line) for line in settings.audit_log.read_text(encoding="utf-8").splitlines()]
    assert [row["decision"] for row in rows if row["tool_name"] == "codex"].count("block") == 12


def test_two_isolated_agents_never_meet(client: TestClient, auth_header: dict[str, str], settings: Settings) -> None:
    made = [
        client.post("/api/agents", headers=auth_header, json={"name": name, "memory_scope": "isolated"}).json()["agent"]["id"]
        for name in ("Анна проект", "Борис проект")
    ]
    client.post("/api/codex/open", headers=auth_header, params={"agent_id": made[0]}, json={"name": "anna"})
    other = client.get("/api/codex/tree", headers=auth_header, params={"agent_id": made[1], "repo": "anna"})
    assert other.status_code == 400
    assert client.get("/api/codex/status", headers=auth_header, params={"agent_id": made[1]}).json()["empty"] is True


def test_the_model_reads_every_codex_action(client: TestClient) -> None:
    prompt = client.app.state.tools.tools_prompt()
    line = next(line for line in prompt.splitlines() if line.startswith("- codex("))
    for word in ("message", "suite", "content", "to"):
        assert word in line.split("):")[0]
    for action in ("clone", "create", "edit", "rename", "tests", "commit"):
        assert action in client.app.state.tools.tool_details("Отвори проекта и пусни тестовете")
    schema = next(item for item in client.app.state.tools.list_tools() if item["name"] == "codex")
    assert set(schema["parameters"]["properties"]["action"]["enum"]) == set(codex.ACTIONS)


def test_an_empty_file_can_be_filled(own: Settings) -> None:
    codex.dispatch(own, "open", {"repo": "p"})
    codex.dispatch(own, "create", {"path": "a.txt", "content": ""})
    codex.dispatch(own, "edit", {"path": "a.txt", "old": "", "new": "едно\n"})
    assert codex.dispatch(own, "read", {"path": "a.txt"})["content"] == "   1|едно"
    with pytest.raises(codex.CodexError, match="липсва старият текст"):
        codex.dispatch(own, "edit", {"path": "a.txt", "old": "", "new": "две"})
