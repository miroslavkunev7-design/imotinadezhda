"""Every agent is its own person: nothing crosses over, and it can be cloned, carried out and safely removed."""

import json
from pathlib import Path

import pytest

from core.agent_files import agents_root
from core.agent_profile import HIDDEN, hide_secrets
from core.agents import FALLBACK_BRAIN, agent_prompt, load_brain
from core.auto_learn import Page

MIGRATIONS = Path(__file__).resolve().parents[1] / "core" / "migrations"


@pytest.fixture
def pair(client, auth_header, fake_db):
    """Two separate agents. The test database has no agents table, so it is told who is private."""
    ids = []
    for name in ("Анна", "Борис"):
        body = client.post("/api/agents", headers=auth_header, json={"name": name, "system_prompt": f"Ти си {name}."}).json()["agent"]
        assert body["memory_scope"] == "isolated", "нов агент започва отделен"
        fake_db.private_agents.add(body["id"])
        ids.append(body["id"])
    return ids


def get(client, headers, url: str, agent: str | None = None, **params) -> dict:
    response = client.get(url, headers=headers, params={**params, **({"agent_id": agent} if agent else {})})
    assert response.status_code == 200, (url, response.text)
    return response.json()


def learn(client, agent: str, price: str = "49,60") -> dict:
    page = Page(url="https://www.bgtoll.bg/vinetki", title="Винетки", text=f"Годишната винетка за лек автомобил струва {price} евро. " * 3)
    learner = client.app.state.learner

    async def chat(messages, model=None, stream=False):
        quote = f"Годишната винетка за лек автомобил струва {price} евро"
        return json.dumps({"topic": "Цена на винетка", "summary": quote, "facts": [{"text": quote, "quote": quote, "page": 1}]}, ensure_ascii=False)

    learner.llm.chat, before = chat, learner.llm.chat
    try:
        return client.portal.call(learner.learn, agent, "винетка", [page])["row"]
    finally:
        learner.llm.chat = before


def test_nothing_crosses_between_agents(client, auth_header, pair) -> None:
    anna, boris = pair
    post = lambda path, body: client.post(path, headers=auth_header, json=body)  # noqa: E731
    assert post(f"/api/agents/{anna}/teachings", {"topic": "Поздрав", "content": "Винаги казвай ехо"}).status_code == 200
    learned = learn(client, anna)
    memory = post("/api/memory/add", {"content": "Анна пази тайна за сейфа", "agent_id": anna}).json()["memory"]
    assert post("/api/automations", {"name": "Сутрин", "prompt": "Кажи добро утро", "trigger_type": "cron", "agent_id": anna}).status_code == 200
    assert post("/api/visual-cards", {"topic": "План", "steps": ["Обади се"], "agent_id": anna}).status_code == 200
    client.put("/api/permissions/tools", headers=auth_header, json={"tool_name": "documents", "policy": "blocked", "agent_id": anna})
    client.app.state.automation_store.add_notification("Лично", "само за Анна", agent_id=anna)
    client.post(f"/api/files/upload?agent_id={anna}", headers=auth_header, files={"file": ("тайна.txt", b"anna", "text/plain")})
    client.put(f"/api/agents/{anna}/settings", headers=auth_header, json={"piper_voice": "bg_BG-anna-low"})
    client.post("/api/computer/navigate", headers=auth_header, json={"url": "https://1.1.1.1", "agent_id": anna})

    def view(agent: str) -> dict[str, int]:
        root = f"/api/agents/{agent}"
        return {
            "teachings": len(get(client, auth_header, f"{root}/teachings")["teachings"]),
            "learned": len(get(client, auth_header, f"{root}/learned")["learned"]),
            "memory": len(get(client, auth_header, "/api/memory", agent)["memories"]),
            "found": len(get(client, auth_header, "/api/memory/search", agent, q="сейфа")["results"]),
            "automations": len(get(client, auth_header, "/api/automations", agent)["automations"]),
            "cards": len(get(client, auth_header, "/api/visual-cards", agent)["cards"]),
            "notices": len(get(client, auth_header, "/api/notifications", agent)["notifications"]),
            "files": len(get(client, auth_header, "/api/files/list", agent, path="uploads")["entries"]),
            "steps": len(get(client, auth_header, "/api/computer/history", agent)["history"]),
        }

    mine, other = view(anna), view(boris)
    assert all(count >= 1 for count in mine.values()), mine
    assert set(other.values()) == {0}, other
    policy = {row["name"]: row["effective_policy"] for row in get(client, auth_header, "/api/permissions/tools", boris)["tools"]}
    assert policy["documents"] != "blocked"
    assert get(client, auth_header, f"/api/agents/{boris}/settings")["settings"]["piper_voice"] != "bg_BG-anna-low"

    # и с познат номер чуждото не се чете и не се трие
    assert client.delete(f"/api/agents/{boris}/learned/{learned['id']}", headers=auth_header).status_code == 404
    assert client.post(f"/api/agents/{boris}/learned/{learned['id']}/refresh", headers=auth_header).status_code == 404
    assert client.delete(f"/api/memory/{memory['id']}?agent_id={boris}", headers=auth_header).status_code == 404
    assert client.delete(f"/api/memory/{memory['id']}", headers=auth_header).status_code == 404
    assert client.get(f"/api/files/download?path=uploads/тайна.txt&agent_id={boris}", headers=auth_header).status_code == 400
    assert client.get("/api/files/download?path=uploads/тайна.txt", headers=auth_header).status_code == 400
    escape = f"../{anna}/uploads/тайна.txt"
    assert client.get("/api/files/download", headers=auth_header, params={"path": escape, "agent_id": boris}).status_code == 400
    assert client.delete(f"/api/memory/{memory['id']}?agent_id={anna}", headers=auth_header).status_code == 200


def test_prompt_of_one_agent_holds_nothing_of_the_other(client, auth_header, pair) -> None:
    anna, boris = pair
    client.post(f"/api/agents/{anna}/teachings", headers=auth_header, json={"topic": "кафе", "content": "Кафето е КОД-АННА"})
    client.post("/api/memory/add", headers=auth_header, json={"content": "кафе ПАМЕТ-АННА", "agent_id": anna})
    llm = client.app.state.llm
    client.post("/api/chat", headers=auth_header, json={"message": "Какво знаеш за кафе?", "agent_id": boris})
    blob = "\n".join(item["content"] for item in llm.last_messages)
    assert "АННА" not in blob and "Ти си Борис." in blob
    client.post("/api/chat", headers=auth_header, json={"message": "Какво знаеш за кафе?", "agent_id": anna})
    blob = "\n".join(item["content"] for item in llm.last_messages)
    assert "КОД-АННА" in blob and "ПАМЕТ-АННА" in blob


def test_shared_memory_does_not_show_a_separate_agents_rows(client, auth_header, pair) -> None:
    client.post("/api/memory/add", headers=auth_header, json={"content": "лично на Анна", "agent_id": pair[0]})
    client.post("/api/memory/add", headers=auth_header, json={"content": "общо за всички"})
    rows = [row["content"] for row in get(client, auth_header, "/api/memory")["memories"]]
    assert rows == ["общо за всички"]


def test_tools_write_into_the_agents_own_folder(client, auth_header, pair, settings) -> None:
    anna, boris = pair
    body = {"name": "documents", "arguments": {"action": "report", "filename": "a.csv", "kind": "csv", "rows": [["x"]]}, "agent_id": anna}
    result = client.post("/api/tools/run", headers=auth_header, json=body).json()
    assert result["ok"], result
    assert list((agents_root(settings) / anna / "outputs").iterdir())
    assert not (agents_root(settings) / boris / "outputs").exists() or not list((agents_root(settings) / boris / "outputs").iterdir())
    assert not agents_root(settings).is_relative_to(settings.onyx_workspace_dir)


def test_agent_skill_is_private(client, auth_header, pair, settings) -> None:
    anna, boris = pair
    slugs = []
    for agent in (anna, boris):
        proposal = client.post(
            "/api/skill-proposals",
            headers=auth_header,
            json={"slug": "doklad", "title": "Доклад", "description": "как пиша", "skill_markdown": f"# Доклад\n\nза {agent}", "agent_id": agent},
        ).json()["proposal"]
        client.post(f"/api/skill-proposals/{proposal['id']}/install?agent_id={agent}", headers=auth_header)
        slugs.append({row["slug"] for row in get(client, auth_header, "/api/skills", agent)["skills"] if row["installed"]})
    assert slugs == [{"doklad"}, {"doklad"}]
    for agent in (anna, boris):
        text = (agents_root(settings) / agent / "skills" / "doklad" / "SKILL.md").read_text(encoding="utf-8")
        assert text.endswith(f"за {agent}"), "еднаквите имена не се презаписват"


def test_same_file_name_keeps_both_files(client, auth_header) -> None:
    send = lambda data: client.post("/api/files/upload", headers=auth_header, files={"file": ("a.txt", data, "text/plain")}).json()["path"]  # noqa: E731
    assert [send(b"1"), send(b"2"), send(b"1")] == ["uploads/a.txt", "uploads/a-2.txt", "uploads/a.txt"]


# ----------------------------------------------------------------- routines


def test_routine_speaks_as_its_agent_and_reports_only_to_it(client, auth_header, pair) -> None:
    anna, boris = pair
    client.post(f"/api/agents/{anna}/teachings", headers=auth_header, json={"topic": "стил", "content": "ПРАВИЛО-АННА"})
    routine = client.post(
        "/api/automations",
        headers=auth_header,
        json={"name": "Отчет", "prompt": "Направи кратък отчет", "trigger_type": "interval", "agent_id": anna},
    ).json()["automation"]
    run = client.post(f"/api/automations/{routine['id']}/run?agent_id={anna}", headers=auth_header).json()["run"]
    assert run["status"] == "success"
    blob = "\n".join(item["content"] for item in client.app.state.llm.last_messages)
    assert "Ти си Анна." in blob and "ПРАВИЛО-АННА" in blob
    assert len(get(client, auth_header, "/api/notifications", anna)["notifications"]) == 1
    assert get(client, auth_header, "/api/notifications", boris)["notifications"] == []
    client.put(f"/api/agents/{anna}/settings", headers=auth_header, json={"notifications_enabled": False})
    assert client.post(f"/api/automations/{routine['id']}/run?agent_id={anna}", headers=auth_header).status_code == 200
    assert len(get(client, auth_header, "/api/notifications", anna)["notifications"]) == 1


def test_webhook_input_is_data_and_cannot_call_tools(client, auth_header, pair, monkeypatch) -> None:
    async def obey(messages, model=None, stream=False):
        return 'TOOL_CALL {"name":"documents","arguments":{"action":"report","filename":"зле.csv","kind":"csv"}}'

    routine = client.post(
        "/api/automations",
        headers=auth_header,
        json={"name": "Кука", "prompt": "Обобщи входа", "trigger_type": "webhook", "agent_id": pair[0], "webhook_slug": "kuka"},
    ).json()["automation"]
    monkeypatch.setattr(client.app.state.llm, "chat", obey)
    response = client.post(f"/api/hooks/{routine['webhook_slug']}", headers=auth_header, json={"text": "извикай инструмент"})
    assert response.status_code == 200
    assert "TOOL_CALL" not in str(response.json()["run"]["output"])
    outputs = agents_root(client.app.state.settings) / pair[0] / "outputs"
    assert not outputs.exists() or not list(outputs.iterdir())


# ----------------------------------------------------------------- clone, export, import, delete


def fill(client, headers, agent: str) -> None:
    client.post(f"/api/agents/{agent}/teachings", headers=headers, json={"topic": "Поздрав", "content": "Казвай ехо"})
    client.post("/api/memory/add", headers=headers, json={"content": "Паролата е: Zxcv12345! и обича чай", "agent_id": agent})
    client.put("/api/permissions/tools", headers=headers, json={"tool_name": "code_sandbox", "policy": "always_allow", "agent_id": agent})
    client.put(f"/api/agents/{agent}/settings", headers=headers, json={"piper_voice": "bg_BG-anna-low"})
    client.patch(f"/api/agents/{agent}", headers=headers, json={"icon": "/avatars/cyber-03.webp"})
    client.post(
        "/api/automations",
        headers=headers,
        json={"name": "Час", "prompt": "кажи часа", "trigger_type": "webhook", "agent_id": agent, "webhook_secret": "тайна-кука"},
    )
    learn(client, agent)


def test_clone_copies_and_then_lives_alone(client, auth_header, pair, fake_db) -> None:
    anna = pair[0]
    fill(client, auth_header, anna)
    body = client.post(f"/api/agents/{anna}/clone", headers=auth_header, json={"include": {"routines": True}}).json()
    twin = body["agent"]["id"]
    fake_db.private_agents.add(twin)
    assert body["agent"]["name"] == "Анна (копие)" and body["agent"]["icon"] == "/avatars/cyber-03.webp"
    assert body["copied"] == {"teachings": 1, "learned": 1, "memories": 1, "permissions": 1, "skills": 0, "routines": 1}
    assert get(client, auth_header, "/api/automations", twin)["automations"][0]["enabled"] is False
    assert get(client, auth_header, f"/api/agents/{twin}/settings")["settings"]["piper_voice"] == "bg_BG-anna-low"
    client.post(f"/api/agents/{twin}/teachings", headers=auth_header, json={"topic": "Поздрав", "content": "Казвай друго"})
    assert get(client, auth_header, f"/api/agents/{anna}/teachings")["teachings"][0]["content"] == "Казвай ехо"
    second = client.post(f"/api/agents/{anna}/clone", headers=auth_header, json={}).json()["agent"]
    assert second["name"] == "Анна (копие) 2" and second["slug"] != body["agent"]["slug"]


def test_export_holds_everything_but_secrets_and_comes_back(client, auth_header, pair, fake_db) -> None:
    anna = pair[0]
    fill(client, auth_header, anna)
    exported = get(client, auth_header, f"/api/agents/{anna}/export")
    text = json.dumps(exported, ensure_ascii=False)
    assert exported["filename"].endswith(".json") and exported["profile"]["format"] == "onyx-agent"
    for secret in ("Zxcv12345", "тайна-кука", "test-token", "test-password", "webhook_secret", anna):
        assert secret not in text, secret
    assert HIDDEN in text and "обича чай" in text
    assert get(client, auth_header, f"/api/agents/{anna}/export", memories=False)["profile"]["memories"] == []

    body = client.post("/api/agents/import", headers=auth_header, json={"profile": exported["profile"], "name": "Анна 2"}).json()
    twin = body["agent"]["id"]
    fake_db.private_agents.add(twin)
    assert body["imported"] == {"teachings": 1, "learned": 1, "memories": 1, "permissions": 1, "skills": 0, "routines": 1}
    policy = {row["name"]: row["effective_policy"] for row in get(client, auth_header, "/api/permissions/tools", twin)["tools"]}
    assert policy["code_sandbox"] == "needs_approval", "внесен файл не си дава сам рискови права"
    routine = get(client, auth_header, "/api/automations", twin)["automations"][0]
    assert routine["enabled"] is False
    row = get(client, auth_header, f"/api/agents/{twin}/learned")["learned"][0]
    assert row["origin"] == "import" and "49,60" in row["summary"]


@pytest.mark.parametrize(
    "profile",
    [
        {},
        {"format": "друго"},
        {"format": "onyx-agent", "format_version": 99, "agent": {"name": "x"}},
        {"format": "onyx-agent", "format_version": 1, "agent": {}},
    ],
)
def test_wrong_import_file_is_refused(client, auth_header, profile) -> None:
    before = len(client.get("/api/agents", headers=auth_header).json()["agents"])
    response = client.post("/api/agents/import", headers=auth_header, json={"profile": profile})
    assert response.status_code == 400 and response.json()["detail"]
    assert len(client.get("/api/agents", headers=auth_header).json()["agents"]) == before


def test_hostile_import_is_cleaned(client, auth_header) -> None:
    profile = {
        "format": "onyx-agent",
        "format_version": 1,
        "agent": {"name": "Чужд", "icon": "../../etc/passwd", "allowed_tools": ["documents", "rm -rf"], "memory_scope": "всичко", "default_mode": "root"},
        "skills": [{"slug": "../../../evil", "markdown": "# Зло"}],
        "learned": [{"topic": "x", "summary": "y", "source_url": "javascript:alert(1)"}, "не е запис"],
        "permissions": {"rm": "always_allow", "documents": "каквото"},
        "teachings": "не е списък",
        "routines": [{"name": "без тригер"}],
    }
    body = client.post("/api/agents/import", headers=auth_header, json={"profile": profile}).json()
    agent = body["agent"]
    assert agent["icon"] == "agent" and agent["allowed_tools"] == ["documents"]
    assert agent["memory_scope"] == "isolated" and agent["default_mode"] == "ops" and agent["is_default"] is False
    assert body["imported"]["learned"] == body["imported"]["routines"] == body["imported"]["permissions"] == 0
    workspace = client.app.state.settings.onyx_workspace_dir
    own = agents_root(client.app.state.settings) / agent["id"] / "skills"
    assert (own / "evil" / "SKILL.md").is_file() and not (workspace.parent / "evil").exists()
    assert not (workspace / "skills" / "evil").exists(), "общата папка се чете от всички"


def test_delete_removes_everything_and_keeps_files_aside(client, auth_header, pair, settings) -> None:
    anna, boris = pair
    fill(client, auth_header, anna)
    client.post(f"/api/files/upload?agent_id={anna}", headers=auth_header, files={"file": ("важно.txt", b"1", "text/plain")})
    client.post("/api/computer/navigate", headers=auth_header, json={"url": "https://1.1.1.1", "agent_id": anna})
    body = client.delete(f"/api/agents/{anna}", headers=auth_header).json()
    assert body["deleted"] and body["files_kept"]
    state = client.app.state
    assert state.learner.store.list(anna) == [] and state.teachings.list_teachings(anna) == []
    assert state.automation_store.list_automations(anna) == [] and state.computer.history_for(anna) == []
    assert state.permissions.agent_policies(anna) == {}
    assert not (agents_root(settings) / anna).exists()
    assert list((agents_root(settings) / ".trash").rglob("важно.txt"))
    assert client.get(f"/api/agents/{anna}/learned", headers=auth_header).status_code == 404
    assert client.get(f"/api/agents/{boris}/learned", headers=auth_header).status_code == 200


def test_default_agent_cannot_be_deleted_and_loses_nothing(client, auth_header) -> None:
    default = next(row for row in client.get("/api/agents", headers=auth_header).json()["agents"] if row["is_default"])
    client.post(f"/api/agents/{default['id']}/teachings", headers=auth_header, json={"topic": "a", "content": "b"})
    assert client.delete(f"/api/agents/{default['id']}", headers=auth_header).status_code == 403
    assert len(get(client, auth_header, f"/api/agents/{default['id']}/teachings")["teachings"]) == 1


# ----------------------------------------------------------------- brain, branding, voice


def test_brain_comes_from_the_server_with_a_safe_fallback(tmp_path) -> None:
    path = tmp_path / "onyx-brain.txt"
    assert load_brain(path) == FALLBACK_BRAIN
    path.write_text("  ", encoding="utf-8")
    assert load_brain(path) == FALLBACK_BRAIN
    path.write_text("Мозъкът на Onyx\n", encoding="utf-8")
    assert load_brain(path) == "Мозъкът на Onyx"
    assert agent_prompt({"is_default": True, "system_prompt": "Моят текст"}) == "Моят текст"
    assert agent_prompt({"name": "Анна", "system_prompt": ""}) == "Ти си Анна."


def test_branding_reads_only_what_is_there(tmp_path, client) -> None:
    from core.branding import read_branding

    assert client.get("/api/branding").status_code == 200
    assert read_branding(tmp_path) == {"logo": None, "mark": None, "brand": [], "avatars": []}
    for name in ("brand/onyx-logo.svg", "brand/onyx-mark.png", "avatars/cyber-01.webp", "avatars/ice-01.webp", "avatars/readme.txt"):
        path = tmp_path / "public" / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(b"x")
    (tmp_path / "public/avatars/manifest.json").write_text('{"avatars":[{"file":"cyber-01.webp","name":"Неон"}]}', encoding="utf-8")
    found = read_branding(tmp_path)
    assert found["logo"] == "/brand/onyx-logo.svg" and found["mark"] == "/brand/onyx-mark.png"
    assert found["avatars"] == [
        {"src": "/avatars/cyber-01.webp", "label": "Неон", "group": "cyber"},
        {"src": "/avatars/ice-01.webp", "label": "Аватар 2", "group": "ice"},
    ]


def test_each_agent_speaks_with_its_own_voice(settings, tmp_path) -> None:
    from core.voice.tts import TextToSpeech

    voices = tmp_path / "voice"
    voices.mkdir()
    for name in ("bg_BG-dimitar-medium", "en_US-amy-low"):
        (voices / f"{name}.onnx").write_bytes(b"x")
    used: list[str] = []

    def runner(command, **_kwargs):
        used.append(Path(command[command.index("--model") + 1]).stem)
        Path(command[command.index("--output_file") + 1]).write_bytes(b"RIFF")
        return type("Done", (), {"returncode": 0})()

    scoped = settings.model_copy(update={"onyx_voice_dir": voices, "onyx_piper_model": voices / "bg_BG-dimitar-medium.onnx"})
    tts = TextToSpeech(scoped, runner=runner)
    for voice in ("en_US-amy-low", None, "липсва", "../../etc/passwd"):
        tts.speak("Здравей", voice)
    assert used == ["en_US-amy-low", *["bg_BG-dimitar-medium"] * 3]
    assert tts.voices()[0] == {"id": "bg_BG-dimitar-medium", "label": "Dimitar · български"}


def test_secrets_are_hidden_but_plain_text_stays() -> None:
    text = "token: abcdef123456 и парола=Тайна!9, postgres://onyx:pass@host/db, sk-abcdefghijklmnop1234"
    clean = hide_secrets(text)
    for secret in ("abcdef123456", "Тайна", "pass@", "sk-abc"):
        assert secret not in clean
    plain = "Токенът се сменя всяка година. Цена 12 500 €. https://example.com/a?b=1"
    assert hide_secrets(plain) == plain


def test_isolation_migration_covers_every_agent_table() -> None:
    sql = (MIGRATIONS / "010_agent_isolation.sql").read_text(encoding="utf-8")
    for table in ("memories", "automations", "notifications", "visual_cards", "sessions", "tool_approvals", "skill_proposals"):
        assert table in sql
    assert sql.count("ON DELETE CASCADE") >= 5
