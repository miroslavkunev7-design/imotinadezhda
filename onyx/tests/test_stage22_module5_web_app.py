"""Item 34: a web app is written, shown in a sandbox, changed, restored and downloaded without leaving Onyx."""

from __future__ import annotations

import re
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest
from conftest import FakeDatabase, FakeEmbeddings
from fastapi.testclient import TestClient
from surface_llm import SurfaceLLM

from core.app import create_app
from core.memory.manager import MemoryManager
from core.tools.dynamic_ui import CSP, SANDBOX, DynamicUIError, validate_web_app
from core.web_apps import read_app

AUTH = {"Authorization": "Bearer test-token"}
ROOT = Path(__file__).resolve().parents[1]
STUDIO = (ROOT / "studio/src/WebAppSandbox.tsx").read_text(encoding="utf-8")
CALC = """<!DOCTYPE html><html><head><title>Ипотека</title></head><body>
<main>
<label for="price">Цена</label><input id="price" type="number">
<label for="down">Самоучастие %</label><input id="down" type="number">
<label for="rate">Лихва %</label><input id="rate" type="number">
<label for="years">Години</label><input id="years" type="number">
<button id="go">Сметни</button>
<p id="out">Попълни числата.</p>
</main>
<script>
document.getElementById("go").onclick = function () {
  var price = +document.getElementById("price").value, down = +document.getElementById("down").value;
  var rate = +document.getElementById("rate").value, years = +document.getElementById("years").value;
  if (!price || !rate || !years) { document.getElementById("out").textContent = "Попълни цена, лихва и години."; return; }
  var loan = price * (1 - down / 100), monthly = rate / 100 / 12, n = years * 12;
  var pay = loan * monthly / (1 - Math.pow(1 + monthly, -n));
  document.getElementById("out").textContent = "Вноска: " + pay.toFixed(2) + " €";
};
</script></body></html>"""
LISTING = """<!DOCTYPE html><html><head><title>Обява</title></head><body>
<main>
<h1>Тристаен в Лозенец</h1>
<p>Въведи цена и площ, за да видиш цена на квадрат.</p>
<label for="price">Цена €</label><input id="price" type="number">
<label for="area">Площ м²</label><input id="area" type="number">
<button id="go">Покажи</button>
<p id="out"></p>
</main>
<script>
document.getElementById("go").onclick = function () {
  var price = +document.getElementById("price").value, area = +document.getElementById("area").value;
  document.getElementById("out").textContent = price && area ? (price / area).toFixed(0) + " €/м²" : "Попълни цена и площ.";
};
</script></body></html>"""


def refused(payload: dict[str, Any]) -> str:
    with pytest.raises(DynamicUIError) as caught:
        validate_web_app(payload)
    message = str(caught.value)
    assert message and not re.search(r"[A-Za-z]{4,}", message.replace("HTML", "").replace("JSON", ""))
    return message


class Chat:
    def __init__(self, client: TestClient, llm: SurfaceLLM, db: FakeDatabase) -> None:
        self.client, self.llm, self.db = client, llm, db
        self.session = ""

    def say(self, message: str, **more: Any) -> dict[str, Any]:
        body = {"message": message, "stream": False, **({"session_id": self.session} if self.session else {}), **more}
        reply = self.client.post("/api/chat", headers=AUTH, json=body)
        assert reply.status_code == 200, reply.text
        data = reply.json()
        self.session = data["session_id"]
        return data


@pytest.fixture
def studio(settings, fake_db):
    clients: list[TestClient] = []

    def make(**script: Any) -> Chat:
        llm = SurfaceLLM(**script)
        embeddings = FakeEmbeddings()
        memory = MemoryManager(settings, fake_db, llm, embeddings)
        app = create_app(settings=settings, db=fake_db, llm=llm, embeddings=embeddings, memory=memory, run_migrations=False, start_scheduler=False)
        client = TestClient(app)
        client.__enter__()
        clients.append(client)
        return Chat(client, llm, fake_db)

    yield make
    for client in clients:
        client.__exit__(None, None, None)


# --------------------------------------------------------------------------- the document itself


def test_mortgage_calculator_and_listing_are_self_contained() -> None:
    for title, page in (("Ипотека", CALC), ("Обява", LISTING)):
        spec = validate_web_app({"title": title, "html": page})
        document = spec["document"]
        assert spec["type"] == "web_app" and spec["capability"] == 34 and spec["sandbox"] == SANDBOX == "allow-scripts allow-forms"
        assert "allow-same-origin" not in spec["sandbox"] and "allow-top-navigation" not in spec["sandbox"]
        assert document.index("Content-Security-Policy") < document.index("<script>")
        assert CSP in document and "connect-src 'none'" in document and "form-action 'none'" in document
        assert 'name="viewport"' in document and "width=device-width" in document
        assert "min-height:44px" in document and "max-width:100%" in document
        assert "Сметни" in document or "Покажи" in document
        assert "https://" not in document and "http://" not in document


def test_model_policy_base_and_early_script_cannot_stand_before_ours() -> None:
    page = (
        '<html><head><meta http-equiv="Content-Security-Policy" content="default-src *"><base href="https://evil.test/">'
        "<script>var early=1</script></head><body><p>Здравей</p></body></html>"
    )
    document = validate_web_app({"title": "А <b>", "html": page})["document"]
    assert document.count("Content-Security-Policy") == 1
    assert document.index("Content-Security-Policy") < document.index("early=1")
    assert "evil.test" not in document and "default-src *" not in document
    assert "<title>А &lt;b&gt;</title>" in document


@pytest.mark.parametrize(
    "payload",
    [
        {"title": "x", "html": "<p>x</p>", "js": "parent.location='https://evil.test'"},
        {"title": "x", "html": "<p>x</p>", "js": "top.location='https://evil.test'"},
        {"title": "x", "html": "<p>x</p>", "js": "window.parent.document.cookie"},
        {"title": "x", "html": "<p>x</p>", "js": "frames['parent'].location='https://evil.test'"},
        {"title": "x", "html": '<button onclick="parent.location=\'https://evil.test\'">x</button>'},
        {"title": "x", "html": "<p>x</p>", "js": "location.href='https://evil.test'"},
        {"title": "x", "html": "<p>x</p>", "js": "document.location.assign('https://evil.test')"},
        {"title": "x", "html": "<p>x</p>", "js": "window.open('https://evil.test')"},
        {"title": "x", "html": "<p>x</p>", "js": "open('https://evil.test')"},
        {"title": "x", "html": "<p>x</p>", "js": "fetch('https://evil.test')"},
        {"title": "x", "html": "<p>x</p>", "js": "new XMLHttpRequest()"},
        {"title": "x", "html": "<p>x</p>", "js": "new WebSocket('wss://evil.test')"},
        {"title": "x", "html": '<script src="https://cdn.example.com/x.js"></script><p>x</p>'},
        {"title": "x", "html": "<video src='https://cdn.example.com/a.mp4'></video>"},
        {"title": "x", "html": "<img src=//cdn.example.com/a.png>"},
        {"title": "x", "html": "<p>x</p>", "css": "@import url(https://fonts.test/a.css);"},
        {"title": "x", "html": "<style>@import url(https://fonts.test/a.css);</style><p>x</p>"},
        {"title": "x", "html": "<p style=\"background:url(https://x.test/a.png)\">x</p>"},
        {"title": "x", "html": "<form action='https://evil.test'><button>ok</button></form>"},
        {"title": "x", "html": "<a href='https://evil.test'>вън</a>"},
        {"title": "x", "html": "<a href='javascript:parent.location=1'>вън</a>"},
    ],
)
def test_code_that_leaves_the_frame_or_the_network_is_refused(payload: dict[str, Any]) -> None:
    refused(payload)


def test_plain_words_and_local_style_are_kept() -> None:
    spec = validate_web_app(
        {
            "title": "x",
            "html": "<p>Виж https://imoti.bg за обяви</p><dialog id=d></dialog>",
            "css": "p{margin-top:4px}",
            "js": "const topRow = 1; box.style.top = '4px'; node.parentNode; d.open();",
        }
    )
    assert "https://imoti.bg" in spec["html"]
    assert spec["document"].count("Content-Security-Policy") == 1


def test_cut_code_is_not_shown() -> None:
    assert "прекъснат" in refused({"title": "x", "html": "<html><body><p>x</p>"})
    assert validate_web_app({"title": "x", "html": CALC})["html"] == CALC


def test_read_app_takes_a_fenced_page_or_json() -> None:
    assert "Сметни" in read_app(f"```html\n{CALC}\n```")["html"]
    data = read_app('```json\n{"title":"Ипотека","html":"<p>x</p>","css":"","js":""}\n```')
    assert data["title"] == "Ипотека" and data["html"] == "<p>x</p>"


# --------------------------------------------------------------------------- conversation, rights, Basic


def test_plain_words_make_a_calculator_on_basic_effort(studio: Callable[..., Chat]) -> None:
    chat = studio(apps=[f"```html\n{CALC}\n```"])
    body = chat.say("Направи приложение: калкулатор за ипотека с цена, самоучастие, лихва и години", effort="basic")
    spec = body["surface"]
    assert spec["type"] == "web_app" and spec["capability"] == 34
    assert spec["sandbox"] == SANDBOX and "allow-same-origin" not in spec["sandbox"]
    assert "Сметни" in spec["document"] and body["effort"]["id"] == "basic"
    assert body["reply"].startswith("Готово е приложението")
    assert "generate_web_app" not in body["reply"] and "web_app" not in body["reply"]


def test_listing_page_can_be_changed_and_the_old_version_kept(studio: Callable[..., Chat]) -> None:
    chat = studio(apps=[f"```html\n{LISTING}\n```", f"```html\n{LISTING.replace('Лозенец', 'Изток')}\n```"])
    first = chat.say("/web-app интерактивна обява с цена и площ")["surface"]
    changed = chat.say("смени квартала на Изток")["surface"]
    assert (first["version"], changed["version"], changed["app_id"]) == (1, 2, first["app_id"])
    assert "Изток" in changed["html"] and "Лозенец" in chat.llm.asks("app")[1][-1]["content"]
    back = chat.client.post(f"/api/web-apps/{first['app_id']}/restore", headers=AUTH, json={"version": 1}).json()["app"]
    assert back["version"] == 3 and "Лозенец" in back["html"]


def test_agent_without_the_right_and_blocked_tool_speak_bulgarian(studio: Callable[..., Chat], fake_db: FakeDatabase) -> None:
    chat = studio(answer="Нямам такова действие.", apps=[f"```html\n{CALC}\n```"])
    agent = chat.client.post("/api/agents", headers=AUTH, json={"name": "Ема", "system_prompt": "Ема", "allowed_tools": ["translate_text"]}).json()["agent"]
    denied = chat.say("/web-app калкулатор за ипотека", agent_id=agent["id"])
    assert "surface" not in denied and "няма право" in denied["reply"] and "generate_web_app" not in denied["reply"]
    blocked_chat = studio(answer="Нямам такова действие.")
    blocked_chat.client.put("/api/permissions/tools", headers=AUTH, json={"tool_name": "generate_web_app", "policy": "blocked"})
    blocked = blocked_chat.say("/web-app калкулатор за ипотека")
    assert "surface" not in blocked and "няма право" in blocked["reply"] and "generate_web_app" not in blocked["reply"]


def test_web_app_api_isolates_agents_and_needs_auth(studio: Callable[..., Chat], fake_db: FakeDatabase) -> None:
    chat = studio(apps=[f"```html\n{CALC}\n```"])
    anna = chat.client.post("/api/agents", headers=AUTH, json={"name": "Анна", "system_prompt": "Анна"}).json()["agent"]["id"]
    boris = chat.client.post("/api/agents", headers=AUTH, json={"name": "Борис", "system_prompt": "Борис"}).json()["agent"]["id"]
    fake_db.private_agents.update({anna, boris})
    made = chat.say("/web-app калкулатор за ипотека", agent_id=anna)["surface"]
    app_id = made["app_id"]
    assert chat.client.get("/api/web-apps", headers=AUTH, params={"agent_id": boris}).json()["apps"] == []
    assert chat.client.get(f"/api/web-apps/{app_id}", headers=AUTH, params={"agent_id": boris}).status_code == 404
    assert chat.client.post(f"/api/web-apps/{app_id}/restore", headers=AUTH, json={"version": 1, "agent_id": boris}).status_code == 404
    assert chat.client.delete(f"/api/web-apps/{app_id}", headers=AUTH, params={"agent_id": boris}).status_code == 404
    mine = chat.client.get(f"/api/web-apps/{app_id}", headers=AUTH, params={"agent_id": anna}).json()["app"]
    assert mine["document"] == made["document"]
    assert chat.client.get("/api/web-apps").status_code == 401
    assert chat.client.get(f"/api/web-apps/{app_id}").status_code == 401


def test_empty_command_and_failed_code_ask_in_bulgarian(studio: Callable[..., Chat]) -> None:
    empty = studio().say("/web-app")
    assert "surface" not in empty and "Какво да прави приложението" in empty["reply"]
    outside = '```html\n<main></main><script src="https://cdn.example.com/x.js"></script>\n```'
    failed = studio(apps=[outside, outside]).say("/web-app брояч")
    assert "surface" not in failed and failed["reply"].startswith("Не се получи")
    assert "generate_web_app" not in failed["reply"]


# --------------------------------------------------------------------------- Studio frame


def test_studio_keeps_the_frame_sandboxed_and_the_labels_bulgarian() -> None:
    assert f'const SANDBOX = "{SANDBOX}"' in STUDIO and "sandbox={SANDBOX}" in STUDIO
    assert "allow-same-origin" not in SANDBOX and "srcDoc={code}" in STUDIO
    assert STUDIO.count("key={run}") == 2, "цял екран също трябва да почва отначало"
    assert "saveBlob" in STUDIO and "Свали" in STUDIO and "text/html" in STUDIO
    assert "max-w-[390px]" in STUDIO and "Покажи като на телефон" in STUDIO
    shown = re.findall(r'(?:aria-label|title|placeholder|label)="([^"]*)"', STUDIO) + re.findall(
        r">\s*([^<>{}=;()&|]*[A-Za-zА-Яа-я][^<>{}=;()&|]*)\s*</", STUDIO
    )
    for text in shown:
        assert not re.search(r"[A-Za-z]{4,}", re.sub(r"Onyx|Excel|https?|\.txt|\.md|\.html", "", text)), text
    assert "generate_web_app" not in STUDIO and "dangerouslySetInnerHTML" not in STUDIO
