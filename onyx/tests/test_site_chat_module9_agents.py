"""Module 9 (№54–№61) and the page-1 blue translation banner."""

from __future__ import annotations

import asyncio
import inspect
from pathlib import Path
from typing import Any

from pypdf import PdfReader

from core.agent_tasks import TaskStore
from core.agents import AgentStore
from core.app import create_app
from core.automation.engine import AutomationEngine
from core.automation.runner import AutomationRunner
from core.automation.store import AutomationStore
from core.config import Settings
from core.site_chat import SiteChat, SiteChatRequest, agent_automation_intent, tool_call_intent
from core.tools.pdf_translate import language_label, render_html, write_pdf


class FakePrepared:
    def __init__(self, text: str) -> None:
        self.messages = [{"role": "user", "content": text}]
        self.model = "onyx"


class BoomLLM:
    async def complete(self, *args: Any, **kwargs: Any) -> dict[str, Any]:
        raise AssertionError("Module 9 native agents must not need a successful model call")

    async def chat(self, *args: Any, **kwargs: Any) -> str:
        raise AssertionError("Module 9 native agents must not need a successful model call")


class DummyLLM:
    async def chat(self, messages, model=None, stream=False):
        return "ok"

    async def complete(self, messages, model=None, options=None):
        return {"message": {"content": "ok"}}


def _settings(tmp_path: Path) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir(parents=True, exist_ok=True)
    return Settings(
        postgres_password="p",
        onyx_api_token="site-only",
        onyx_site_token="site-only",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        onyx_inbox_dir=workspace / "inbox",
        onyx_upload_max_mb=20,
    )


def _chat(tmp_path: Path, *, engine: AutomationEngine | None = None) -> tuple[SiteChat, dict[str, Any]]:
    settings = _settings(tmp_path)
    agents = AgentStore()
    automations = AutomationStore()
    tasks = TaskStore()
    chat = SiteChat(settings, BoomLLM())
    chat.bind_native(agents=agents, automations=automations, engine=engine, tasks=tasks)
    return chat, {"agents": agents, "automations": automations, "tasks": tasks, "engine": engine, "settings": settings}


def _ask(chat: SiteChat, text: str) -> str:
    native = asyncio.run(chat._native_agents(SiteChatRequest(messages=[{"role": "user", "content": text}]), FakePrepared(text)))
    assert native is not None, text
    return str(native[0]["content"])


def _pdf_pages(path: Path) -> list[str]:
    return [(page.extract_text() or "") for page in PdfReader(str(path)).pages]


def test_pdf_banner_is_full_width_blue_on_page_one_only(tmp_path: Path) -> None:
    assert language_label("nl") == "Превод от нидерландски на български език"
    assert language_label("en") == "Превод от английски на български език"
    assert language_label("unknown") == "Превод на български език"
    artifact = {
        "label": language_label("nl"),
        "title": "Договор",
        "source_lang": "nl",
        "target_lang": "bg",
        "doc_name": "huurcontract",
        "footer": "Превод – huurcontract",
        "pages": [
            {"blocks": [{"kind": "p", "text": "Първа страница на превода."}], "title": ""},
            {"blocks": [{"kind": "p", "text": "Втора страница на превода."}], "title": ""},
        ],
    }
    html = render_html(artifact, with_letterhead=False)
    assert html.count('class="source-label"') == 1
    assert "Превод от нидерландски на български език" in html
    assert "background: #164C86" in html
    assert "color: #FFFFFF" in html
    assert "text-align: center" in html
    assert "font-size: 9.5pt" in html
    assert "font-weight: 700" in html
    assert "padding: 5px 12px" in html
    assert "margin: 0 0 12px 0" in html
    assert "border-radius: 2px" in html
    assert '"Тина 96" ЕООД' not in html
    first, second = html.split('<section class="sheet">')[1:]
    assert "source-label" in first
    assert "source-label" not in second
    pdf = tmp_path / "prevod.pdf"
    write_pdf(html, pdf)
    pages = _pdf_pages(pdf)
    assert len(pages) == 2
    assert pages[0].count("Превод от нидерландски на български език") == 1
    assert "Превод от" not in pages[1]
    assert "— Оригинал, стр. 1 —" in pages[0]
    assert "— Оригинал, стр. 2 —" in pages[1]
    assert "ДЕКЛАРАЦИЯ НА ПРЕВОДАЧА" not in pages[0]
    assert "Аз, долуподписаният/ата" not in pages[0]
    assert "ДЕКЛАРАЦИЯ НА ПРЕВОДАЧА" in pages[-1]
    assert "Аз, долуподписаният/ата" in pages[-1]
    assert "от нидерландски на български език" in pages[-1]
    assert "„huurcontract“" in pages[-1]
    assert "Превод – huurcontract" in html
    assert "counter(page)" in html and "counter(pages)" in html
    headed = render_html(artifact, with_letterhead=True)
    assert '"Тина 96" ЕООД' in headed
    assert headed.count('class="source-label"') == 1
    headed_pdf = tmp_path / "prevod-letterhead.pdf"
    write_pdf(headed, headed_pdf)
    headed_pages = _pdf_pages(headed_pdf)
    assert '"Тина 96" ЕООД' in headed_pages[0]
    assert all('"Тина 96" ЕООД' not in page for page in headed_pages[1:])
    plain_pdf = tmp_path / "prevod-plain.pdf"
    write_pdf(render_html(artifact, with_letterhead=False), plain_pdf)
    assert all('"Тина 96" ЕООД' not in page for page in _pdf_pages(plain_pdf))


def test_unknown_source_declaration_omits_from_language(tmp_path: Path) -> None:
    artifact = {
        "label": language_label("unknown"),
        "title": "Бележка",
        "source_lang": "unknown",
        "target_lang": "bg",
        "doc_name": "note",
        "footer": "Превод – note",
        "pages": [{"blocks": [{"kind": "p", "text": "Кратък превод."}], "title": ""}],
    }
    html = render_html(artifact, with_letterhead=False)
    assert "извършеният от мен превод на български език" in html
    assert "превод от unknown" not in html
    assert "Оригинал, стр." not in html
    pdf = tmp_path / "note.pdf"
    write_pdf(html, pdf)
    pages = _pdf_pages(pdf)
    assert len(pages) == 1
    assert "Превод на български език" in pages[0]
    assert "ДЕКЛАРАЦИЯ НА ПРЕВОДАЧА" in pages[0]
    assert "Аз, долуподписаният/ата" in pages[0]


def test_bind_native_is_wired_in_create_app(client) -> None:
    source = inspect.getsource(create_app)
    assert "bind_native(" in source
    assert "agents=agent_store" in source
    assert "automations=automation_store" in source
    assert "engine=automation_engine" in source
    assert "tasks=agent_tasks.store" in source
    chat = client.app.state.site_chat
    assert chat._m9["agents"] is client.app.state.agent_store
    assert chat._m9["automations"] is client.app.state.automation_store
    assert chat._m9["engine"] is client.app.state.automation_engine
    assert chat._m9["tasks"] is client.app.state.agent_tasks.store


def test_bind_native_falls_back_when_a_store_is_omitted(tmp_path: Path) -> None:
    chat = SiteChat(_settings(tmp_path), BoomLLM())
    chat.bind_native(agents=AgentStore())
    stores = chat._m9_stores()
    assert stores["agents"] is not None
    assert stores["automations"] is not None
    assert stores["tasks"] is not None


def test_54_59_autonomous_plan_and_multistep_table_are_accurate(tmp_path: Path) -> None:
    assert agent_automation_intent("Стартирай автономен план: изчисли 25*79 и 10+5, таблица и обща сума")[0] == "workflow_run"
    assert agent_automation_intent("Стартирай автономна задача: изчисли 25*79")[0] == "workflow_run"
    chat, _ = _chat(tmp_path)
    reply = _ask(chat, "Стартирай автономен план: изчисли 25*79 и 10+5, направи таблица и обща сума")
    assert "1. " in reply and "2. " in reply and "3. " in reply
    assert "✅ Стъпка 1" in reply and "✅ Стъпка 2" in reply
    assert "| Израз | Резултат |" in reply
    assert "1975" in reply and "15" in reply
    assert "1990" in reply
    multi = _ask(chat, "Стартирай многостъпкова задача: изчисли 12*12 и 8+2, таблица и сума")
    assert "✅ Стъпка 1" in multi
    assert "144" in multi and "10" in multi and "154" in multi
    listed = _ask(chat, "Покажи автономните задачи")
    assert "изчисли 25*79" in listed


def test_55_personal_agent_create_list_delete_persist(tmp_path: Path) -> None:
    chat, stores = _chat(tmp_path)
    created = _ask(chat, "Създай нов агент „Оценител Шумен“ с роля експерт по оценки на имоти")
    assert "Оценител Шумен" in created
    listed = _ask(chat, "Покажи моите Onyx агенти")
    assert "Оценител Шумен" in listed
    restarted = SiteChat(_settings(tmp_path / "again"), BoomLLM())
    restarted.bind_native(agents=stores["agents"], automations=stores["automations"], tasks=stores["tasks"])
    still = _ask(restarted, "Покажи моите Onyx агенти")
    assert "Оценител Шумен" in still
    deleted = _ask(restarted, "Изтрий агент „Оценител Шумен“")
    assert "Изтрих" in deleted
    gone = _ask(restarted, "Покажи моите Onyx агенти")
    assert "**Оценител Шумен**" not in gone
    assert all(row.get("name") != "Оценител Шумен" for row in stores["agents"].list_agents())


def test_56_one_time_scheduled_task(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    store = AutomationStore()
    engine = AutomationEngine(settings, store, AutomationRunner(store, DummyLLM()))
    engine.start()
    try:
        chat = SiteChat(settings, BoomLLM())
        chat.bind_native(agents=AgentStore(), automations=store, engine=engine, tasks=TaskStore())
        assert agent_automation_intent("Насрочи еднократна задача утре в 10:00 да проверя новите оферти")[0] == "routine_create"
        once = _ask(chat, "Насрочи еднократна задача утре в 10:00 да проверя новите оферти")
        assert "насрочена" in once
        assert "Europe/Sofia" in once
        planned = _ask(chat, "Създай планирана задача утре в 09:00 да изпратя отчет")
        assert "насрочена" in planned
        rows = store.list_automations()
        assert len(rows) == 2
        assert all(row["trigger_type"] == "once" for row in rows)
        assert all(engine.scheduler.get_job(f"auto-{row['id']}") is not None for row in rows)
        listed = _ask(chat, "Покажи рутините ми")
        assert "следващо пускане" in listed
    finally:
        engine.shutdown()


def test_57_recurring_routine_pause_resume_and_manual_run(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    store = AutomationStore()
    engine = AutomationEngine(settings, store, AutomationRunner(store, DummyLLM()))
    engine.start()
    try:
        chat = SiteChat(settings, BoomLLM())
        chat.bind_native(agents=AgentStore(), automations=store, engine=engine, tasks=TaskStore())
        created = _ask(chat, "Създай рутина всеки понеделник в 09:00 да проверява нови оферти в Шумен")
        assert "насрочена" in created
        auto = _ask(chat, "автоматично проверявай всеки ден в 09:00 нови оферти в Шумен")
        assert "насрочена" in auto
        rows = store.list_automations()
        assert len(rows) == 2
        monday = next(row for row in rows if "понеделник" in str(row.get("name")))
        paused = _ask(chat, f"Паузирай рутина „{monday['name']}“")
        assert "пауза" in paused.lower() or "Спрях" in paused
        assert store.get_automation(str(monday["id"]))["enabled"] is False
        resumed = _ask(chat, f"Възобнови рутина „{monday['name']}“")
        assert "Включих" in resumed
        ran = _ask(chat, f"Пусни рутина „{monday['name']}“")
        assert "Пуснах" in ran
        listed = _ask(chat, "Покажи рутините ми")
        assert "следващо пускане" in listed
        assert engine.next_run(store.get_automation(str(monday["id"]))) is not None
    finally:
        engine.shutdown()


def test_58_calculator_tool_trace_is_real_and_visible(tmp_path: Path) -> None:
    intent = tool_call_intent("Използвай калкулатора като инструмент и изчисли 25*79")
    assert intent == {"tool": "calculator", "expression": "25*79"}
    assert tool_call_intent("изчисли с инструмент 25*79")["expression"] == "25*79"
    assert tool_call_intent("извикай калкулатор 25*79")["expression"] == "25*79"
    chat, _ = _chat(tmp_path)
    reply = _ask(chat, "Използвай калкулатора като инструмент и изчисли 25*79")
    assert "1975" in reply
    assert "calculator" in reply
    assert "25*79" in reply
    assert "вход" in reply and "изход" in reply
    again = _ask(chat, "извикай калкулатор и изчисли 25*79")
    assert "1975" in again and "calculator" in again
