"""Live 7.3 DOT auth, Cloud CRM URL, and effort-level tool/skill access."""

from __future__ import annotations

from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from core.dot_access import is_uuid, site_activity_ids
from core.effort import TOOLS_FOLLOW_EFFORT, get_level, level_id, working_at
from core.site_chat import CLOUD_CRM_SUPABASE, SiteChatRequest, crm_supabase_url
from core.site_dot_agents import get_store, reset_stores
from core.tools.registry import TOOL_SCHEMAS

HEADERS = {"Authorization": "Bearer test-token"}
SITE = {"Authorization": "Bearer site-only"}
SITE_KEY = {"X-Site-Key": "site-only"}
EFFORTS = ("low", "medium", "high", "extra_high")


def _site(settings) -> None:
    settings.onyx_site_token = "site-only"
    reset_stores()


def test_activity_all_site_token_is_200_and_not_shadowed(client: TestClient, settings) -> None:
    _site(settings)
    store = get_store(settings)
    ana = store.create_agent({"name": "Ана сайт"})
    studio = client.post("/api/agents", headers=HEADERS, json={"name": "Студио агент", "memory_scope": "isolated"})
    assert studio.status_code == 200, studio.text
    studio_id = studio.json()["agent"]["id"]
    events = client.app.state.dot_activity
    events.record("default", ana["id"], "system", "info", "Сайт събитие", "за сайта")
    events.record("default", studio_id, "system", "info", "Студио събитие", "не за сайта")

    denied = client.get("/api/dot/activity/all")
    assert denied.status_code == 401

    site = client.get("/api/dot/activity/all", headers=SITE, params={"limit": 50})
    assert site.status_code == 200, site.text
    assert site.json().get("detail") != "няма такъв запис"
    titles = {row["title"] for row in site.json()["events"]}
    assert "Сайт събитие" in titles
    assert "Студио събитие" not in titles

    keyed = client.get("/api/dot/activity/all", headers=SITE_KEY, params={"limit": 50})
    assert keyed.status_code == 200, keyed.text


def test_seed_dot_activity_scope_is_uuid_safe(client: TestClient, settings) -> None:
    _site(settings)
    ids = site_activity_ids(settings, client.app.state.agent_store)
    assert ids
    assert all(is_uuid(item) for item in ids)
    feed = client.get("/api/dot/activity/all", headers=SITE)
    assert feed.status_code == 200, feed.text
    assert "events" in feed.json()


def test_translator_history_accepts_site_token(client: TestClient, settings) -> None:
    _site(settings)
    created = client.post(
        "/api/site-chat/agents/create",
        headers=SITE,
        json={"id": "translator", "name": "Translator"},
    )
    assert created.status_code == 200, created.text

    missing = client.get("/api/dot/translator/history", params={"limit": 50})
    assert missing.status_code == 401

    site = client.get("/api/dot/translator/history", headers=SITE, params={"limit": 50})
    assert site.status_code == 200, site.text
    body = site.json()
    assert "messages" in body
    mapped = get_store(settings).get_agent("translator")
    assert mapped is not None
    UUID(str(mapped.get("studio_id")))

    keyed = client.get("/api/dot/translator/history", headers=SITE_KEY, params={"limit": 50})
    assert keyed.status_code == 200, keyed.text

    memory = client.get("/api/dot/translator/memory", headers=SITE)
    assert memory.status_code == 200, memory.text
    activity = client.get("/api/dot/translator/activity", headers=SITE)
    assert activity.status_code == 200, activity.text
    proactivity = client.get("/api/dot/translator/proactivity", headers=SITE)
    assert proactivity.status_code == 200, proactivity.text


def test_site_token_cannot_read_studio_only_dot(client: TestClient, settings) -> None:
    _site(settings)
    studio = client.post("/api/agents", headers=HEADERS, json={"name": "Само студио", "memory_scope": "isolated"})
    studio_id = studio.json()["agent"]["id"]
    hidden = client.get(f"/api/dot/{studio_id}/history", headers=SITE, params={"limit": 10})
    assert hidden.status_code == 404
    admin = client.get(f"/api/dot/{studio_id}/history", headers=HEADERS, params={"limit": 10})
    assert admin.status_code == 200, admin.text
    workspace = client.get(f"/api/dot/{studio_id}/tasks", headers=SITE)
    assert workspace.status_code == 401


def test_cloud_supabase_url_default_and_env_override(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ONYX_CRM_SUPABASE_URL", raising=False)
    monkeypatch.delenv("ND_SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    assert crm_supabase_url() == CLOUD_CRM_SUPABASE
    assert "bxtxygakafwusstpptkg.supabase.co" in crm_supabase_url()
    assert "169-58-15-6" not in crm_supabase_url()
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    assert crm_supabase_url() == "https://example.supabase.co"
    from pathlib import Path

    source = (Path(__file__).resolve().parents[1] / "core" / "site_chat.py").read_text(encoding="utf-8")
    assert "db.169-58-15-6.sslip.io" not in source
    assert "bxtxygakafwusstpptkg.supabase.co" in source


@pytest.mark.parametrize("effort", EFFORTS)
def test_site_chat_keeps_every_tool_on_every_effort(effort: str, client: TestClient) -> None:
    tools = [{"type": "function", "function": {"name": name, "parameters": {"type": "object"}}} for name in list(TOOL_SCHEMAS)[:8]]
    body = SiteChatRequest(
        messages=[{"role": "user", "content": "провери офертата"}],
        tools=tools,
        effort=effort,
    )
    assert body.requested_effort()
    assert level_id(effort) in {"light", "medium", "high", "xhigh"}
    prepared = client.portal.call(client.app.state.site_chat._prepare, body)
    assert prepared.meta["tools_enabled"] == len(tools)
    assert len(prepared.tools) == len(tools)
    assert prepared.level.id == get_level(effort).id


def test_registry_offers_the_same_tools_on_every_effort(client: TestClient) -> None:
    assert TOOLS_FOLLOW_EFFORT is False
    tools = client.app.state.tools
    baseline = None
    budgets = []
    for effort in EFFORTS:
        level = get_level(effort)
        budgets.append((level.num_predict, level.num_ctx, level.think, level.sources))
        with working_at(level):
            offered = tuple(tools._offered(None, None, None))
            prompt = tools.tools_prompt(None, None, None)
        if baseline is None:
            baseline = offered
        assert offered == baseline
        for name in offered:
            assert name in prompt
    assert len(set(budgets)) > 1
    assert set(baseline) <= set(TOOL_SCHEMAS)


def test_skills_load_and_dot_agents_get_full_tools_and_skills(client: TestClient, settings) -> None:
    _site(settings)
    skills = client.app.state.skills.load_all()
    assert skills
    slugs = {skill.slug for skill in skills}
    assert "code-architect" in slugs or "real-estate-strategist" in slugs

    created = client.post(
        "/api/site-chat/agents/create",
        headers=SITE,
        json={"id": "translator", "name": "Translator"},
    )
    assert created.status_code == 200, created.text
    history = client.get("/api/dot/translator/history", headers=SITE, params={"limit": 5})
    assert history.status_code == 200, history.text

    from core.dot_access import resolve_studio_dot

    studio = resolve_studio_dot(
        "translator",
        agent_store=client.app.state.agent_store,
        settings=settings,
        site_only=True,
    )
    assert studio["role"] == "site-dot"
    assert not studio.get("allowed_tools")
    offered = client.app.state.tools._offered(None, None, str(studio["id"]))
    baseline = client.app.state.tools._offered(None, None, None)
    assert set(offered) == set(baseline)

    loaded = client.app.state.engine.skills_for(str(studio["id"]), "здравей")
    loaded_slugs = {skill.slug for skill in loaded}
    usable = {skill.slug for skill in skills}
    assert usable <= loaded_slugs

    client.app.state.permissions.set_policy("web_search", "blocked", str(studio["id"]))
    blocked = client.app.state.tools._offered(None, None, str(studio["id"]))
    assert "web_search" not in blocked
    assert set(blocked) == set(baseline) - {"web_search"}


def test_effort_aliases_low_and_extra_high() -> None:
    assert level_id("low") == "light"
    assert level_id("extra_high") == "xhigh"
    assert level_id("extra-high") == "xhigh"
    assert get_level("low").id == "light"
    assert get_level("extra_high").id == "xhigh"
