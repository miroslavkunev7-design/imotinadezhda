"""Ted's hands on the server: a real page, a real command in the locked container, and his own address."""

from __future__ import annotations

import base64
import os
import subprocess

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from core.dot_hands import HOME, build_dot_hands_router, mount_ted
from core.tools.ssrf import SSRFError
from core.tools.web_browse import BrowseError

HEAD = {"X-Onyx-Dot": "1"}


def b64(text: str) -> str:
    return base64.b64encode(text.encode()).decode()


@pytest.fixture
def door(settings, monkeypatch):
    monkeypatch.setattr(os, "getuid", lambda: 1000, raising=False)
    settings.onyx_site_token = "site-only"

    def make(browse=None, runner=None, session=True):
        app = FastAPI()
        app.include_router(build_dot_hands_router(settings, lambda _request: session, browse=browse, runner=runner))
        return TestClient(app)

    return make


class Shell:
    """Docker as the sandbox calls it: remembers the line and does to the copy what the command would do."""

    def __init__(self, settings, act=lambda work: None, out="", err="", code=0):
        self.settings, self.act, self.out, self.err, self.code, self.line = settings, act, out, err, code, []

    def __call__(self, command, timeout):
        self.line = command
        work = next((self.settings.onyx_workspace_dir / "runs").iterdir())
        self.act(work)
        return subprocess.CompletedProcess(command, self.code, self.out, self.err)


# ------------------------------------------------------------------ who may come in


@pytest.mark.parametrize("path", ["page", "run"])
def test_a_stranger_stays_outside(door, path):
    body = {"url": "https://example.com", "command": "ls"}
    assert door(session=False).post(f"/api/v1/dot/{path}", json=body, headers=HEAD).status_code == 401
    # Влязъл собственик, но заявката идва от чужда страница: без реда, който само нашата може да сложи.
    assert door().post(f"/api/v1/dot/{path}", json=body).status_code == 401
    assert door().post(f"/api/v1/dot/{path}", json=body, headers={"Authorization": "Bearer other"}).status_code == 401


# ------------------------------------------------------------------ pages


def test_a_page_comes_with_its_text_and_links(door):
    async def browse(url):
        links = [{"text": "Още", "href": "https://example.com/2"}, {"text": "Зло", "href": "file:///etc/passwd"}]
        return {"url": url + "/", "title": "Лихви", "text": "2,9 %" * 300, "links": links, "status": 200}

    got = door(browse).post("/api/v1/dot/page", json={"url": "https://example.com", "max_chars": 500}, headers=HEAD).json()
    assert got["url"] == "https://example.com/" and got["title"] == "Лихви"
    assert len(got["text"]) == 500 and got["truncated"] is True
    assert [link["href"] for link in got["links"]] == ["https://example.com/2"]


@pytest.mark.parametrize(
    ("wrong", "status", "code"),
    [(SSRFError("Този адрес е вътрешен и е блокиран."), 403, "forbidden"), (BrowseError("Няма връзка с този адрес."), 502, "upstream")],
)
def test_a_page_that_does_not_open_says_why(door, wrong, status, code):
    async def browse(_url):
        raise wrong

    got = door(browse).post("/api/v1/dot/page", json={"url": "http://10.0.0.1"}, headers=HEAD)
    assert got.status_code == status and got.json()["error"]["code"] == code and got.json()["error"]["message"] == str(wrong)


def test_an_error_page_is_not_given_as_an_answer(door):
    async def browse(url):
        return {"url": url, "text": "Not found", "status": 404}

    got = door(browse).post("/api/v1/dot/page", json={"url": "https://example.com/x"}, headers=HEAD).json()
    assert got["error"]["code"] == "not_found" and "404" in got["error"]["message"]


# ------------------------------------------------------------------ commands


def test_a_command_gets_the_files_and_gives_back_only_what_changed(door, settings):
    def act(work):
        assert (work / "Документи" / "a.txt").read_text(encoding="utf-8") == "стар"
        (work / "Документи" / "a.txt").write_text("нов", encoding="utf-8")
        (work / "b.txt").unlink()
        (work / "изход").mkdir()
        (work / "изход" / "c.txt").write_text("готово", encoding="utf-8")

    shell = Shell(settings, act, out="/work/изход/c.txt\n")
    files = [
        {"path": f"{HOME}/Документи", "dir": True},
        {"path": f"{HOME}/Документи/a.txt", "b64": b64("стар")},
        {"path": f"{HOME}/b.txt", "b64": b64("b")},
        {"path": f"{HOME}/same.txt", "b64": b64("същият")},
    ]
    body = {"command": f"python {HOME}/x.py && ls {HOME}", "cwd": f"{HOME}/Документи", "files": files}
    got = door(runner=shell).post("/api/v1/dot/run", json=body, headers=HEAD).json()
    assert got["exit_code"] == 0 and got["stdout"] == f"{HOME}/изход/c.txt\n"
    by_path = {item["path"]: item for item in got["files"]}
    assert set(by_path) == {f"{HOME}/Документи/a.txt", f"{HOME}/изход", f"{HOME}/изход/c.txt"}
    assert by_path[f"{HOME}/Документи/a.txt"]["b64"] == b64("нов") and by_path[f"{HOME}/изход"]["dir"]
    assert got["removed"] == [f"{HOME}/b.txt"]
    # Командата стига като една отделна дума и в същия заключен контейнер без мрежа.
    assert shell.line[-2:] == ["/work/Документи", "python /work/x.py && ls /work"]
    assert shell.line[shell.line.index("--network") + 1] == "none" and "--read-only" in shell.line
    assert not any((settings.onyx_workspace_dir / "runs").iterdir())


def test_a_failed_command_says_so(door, settings):
    got = door(runner=Shell(settings, err="няма такъв файл", code=1)).post("/api/v1/dot/run", json={"command": "cat x"}, headers=HEAD).json()
    assert got["exit_code"] == 1 and "няма такъв файл" in got["stderr"] and got["files"] == [] and got["removed"] == []


@pytest.mark.parametrize("path", ["/etc/passwd", f"{HOME}/../../etc/x", "x.txt", f"{HOME}2/a", f"{HOME}/a\\..\\b"])
def test_a_file_outside_the_home_folder_is_refused(door, settings, path):
    shell = Shell(settings)
    got = door(runner=shell).post("/api/v1/dot/run", json={"command": "ls", "files": [{"path": path, "b64": ""}]}, headers=HEAD)
    assert got.status_code == 422 and shell.line == []


def test_a_link_is_never_followed(door, settings, tmp_path):
    secret = tmp_path / "secret.txt"
    secret.write_text("тайна", encoding="utf-8")

    def act(work):
        try:
            (work / "link.txt").symlink_to(secret)
        except OSError:
            pytest.skip("тук не може да се направи връзка към файл")

    got = door(runner=Shell(settings, act)).post("/api/v1/dot/run", json={"command": "ln -s x"}, headers=HEAD).json()
    assert got["files"] == []


def test_without_docker_nothing_is_claimed(door, settings):
    def runner(_command, timeout):
        raise FileNotFoundError("docker")

    got = door(runner=runner).post("/api/v1/dot/run", json={"command": "ls"}, headers=HEAD)
    assert got.status_code == 503 and "не е пуснат" in got.json()["error"]["message"]


# ------------------------------------------------------------------ his address


def test_ted_lives_at_his_own_address(tmp_path):
    (tmp_path / "js").mkdir()
    (tmp_path / "index.html").write_text("<title>Тед</title>", encoding="utf-8")
    (tmp_path / "js" / "main.js").write_text("1", encoding="utf-8")
    app = FastAPI()
    assert mount_ted(app, tmp_path)
    client = TestClient(app)
    page = client.get("/ted")
    assert page.url.path == "/ted/" and "Тед" in page.text and "connect-src 'self'" in page.headers["content-security-policy"]
    assert "javascript" in client.get("/ted/js/main.js").headers["content-type"]
    assert client.get("/ted/../secret").status_code == 404


def test_without_his_files_the_server_starts_as_before(tmp_path):
    app = FastAPI()
    assert mount_ted(app, tmp_path / "none") is False
    assert TestClient(app).get("/ted/").status_code == 404
