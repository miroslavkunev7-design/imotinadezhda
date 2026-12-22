"""The tables of Module 2: every check runs on the test database and, when a server is given, on real Postgres.

ONYX_TEST_PG=postgresql://postgres@127.0.0.1:5432 python -m pytest tests/test_stage22_memory_tables.py
"""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from psycopg.errors import UniqueViolation

from core.textmatch import stems


def near(*marks: int) -> list[float]:
    vector = [0.0] * 1024
    for mark in marks:
        vector[mark] = 1.0
    return vector


def words(text: str) -> list[str]:
    return sorted(stems(text))


@pytest.fixture(params=["fake", "postgres"])
def db(request, fake_db):
    return fake_db if request.param == "fake" else request.getfixturevalue("pg_db")


@pytest.fixture
def agent(db):
    """Makes an agent and says to the test database whether it is a separate one."""

    def make(name: str, isolated: bool = True) -> str:
        if hasattr(db, "private_agents"):
            ident = str(uuid4())
            if isolated:
                db.private_agents.add(ident)
            return ident
        scope = "isolated" if isolated else "shared"
        row = db.create_agent({"name": name, "slug": f"{name}-{uuid4().hex[:6]}", "system_prompt": "x", "memory_scope": scope})
        return str(row["id"])

    return make


def talk(db, owner, *lines: str, title: str = "Разговор"):
    session = db.create_session(title=title, agent_id=owner)["id"]
    for index, line in enumerate(lines):
        db.add_message(session, "assistant" if index % 2 else "user", line)
    return session


# ----------------------------------------------------------------- memories


def test_without_a_vector_a_memory_is_found_by_any_of_its_words(db) -> None:
    db.add_memory("fact", "Кучето се казва Рекс", 3, None)
    db.add_memory("fact", "Ключът за склада е при Петя", 3, None)
    found = db.search_memories("Как се казва кучето ми?", None)
    assert [row["content"] for row in found] == ["Кучето се казва Рекс"]
    assert found[0]["cosine"] == 0
    assert [row["content"] for row in db.search_memories("при кого са ключовете от склада", None)] == ["Ключът за склада е при Петя"]


@pytest.mark.parametrize("query", ["100%", "_", "%", "' OR 1=1 --", "\\", "(", "[а", "*"])
def test_signs_in_the_question_are_only_signs(db, query: str) -> None:
    db.add_memory("fact", "Кучето се казва Рекс", 3, None)
    db.add_memory("fact", "Комисионата е 100 евро", 3, None)
    assert "Кучето се казва Рекс" not in [row["content"] for row in db.search_memories(query, None)]
    assert db.search_messages(query, None, agent_id=str(uuid4()), terms=words(query)) == []


def test_a_memory_that_still_has_no_vector_reaches_the_first_rows(db) -> None:
    for number in range(12):
        # Толкова далеч стоят несвързаните текстове при bge-m3 (около 0,45).
        db.add_memory("fact", f"Дреболия {number}", 3, near(1, *range(100 + number, 104 + number)))
    db.add_memory("fact", "Кучето се казва Рекс", 3, None)
    top = db.search_memories("Как се казва кучето?", near(1), limit=5)
    assert "Кучето се казва Рекс" in [row["content"] for row in top]


def test_a_missing_vector_is_listed_once_and_then_found_by_meaning(db) -> None:
    row = db.add_memory("fact", "Кучето се казва Рекс", 3, None)
    waiting = db.list_without_vector("memories")
    assert [(item["id"], item["content"]) for item in waiting] == [(row["id"], "Кучето се казва Рекс")]
    db.set_vector("memories", row["id"], near(7))
    assert db.list_without_vector("memories") == []
    assert db.search_memories("домашният любимец", near(7))[0]["cosine"] == pytest.approx(1)


# ----------------------------------------------------------------- preferences


def test_a_new_preference_replaces_the_old_one_and_stays_with_its_agent(db, agent) -> None:
    anna, boris, team, other = agent("анна"), agent("борис"), agent("екип", False), agent("друг", False)
    db.upsert_preference("валута", "лева", anna, True)
    db.upsert_preference("валута", "евро", anna, True)
    assert [(row["key"], row["value"]) for row in db.list_preferences(anna, True)] == [("валута", "евро")]
    assert db.list_preferences(boris, True) == [] and db.list_preferences(team, False) == []

    db.upsert_preference("тон", "официален", team, False)
    db.upsert_preference("тон", "приятелски", other, False)
    assert [row["value"] for row in db.list_preferences(team, False)] == ["приятелски"], "общата памет е една"
    assert not db.delete_preference("валута", boris, True) and not db.delete_preference("валута", team, False)
    assert db.delete_preference("тон", team, False) and db.list_preferences(other, False) == []
    assert db.delete_preference("валута", anna, True) and db.list_preferences(anna, True) == []


# ----------------------------------------------------------------- projects and decisions


def test_two_agents_may_have_a_project_with_the_same_name(db, agent) -> None:
    anna, boris = agent("анна"), agent("борис")
    first = db.upsert_project("Сграда Дунав", summary="на Анна", agent_id=anna, isolated=True, instructions="без ДДС")
    second = db.upsert_project("Сграда Дунав", summary="на Борис", agent_id=boris, isolated=True)
    assert first["id"] != second["id"] and first["status"] == "active"
    again = db.upsert_project("сграда дунав", status="на пауза", next_steps="акт 15", agent_id=anna, isolated=True)
    assert again["id"] == first["id"] and again["summary"] == "на Анна" and again["instructions"] == "без ДДС"
    assert (again["status"], again["next_steps"]) == ("на пауза", "акт 15")
    assert [row["summary"] for row in db.list_projects(boris, True)] == ["на Борис"]
    assert db.get_project(first["id"], boris, True) is None and db.get_project(first["id"]) is None
    assert db.get_project(first["id"], anna, True)["name"] == "Сграда Дунав"
    third = db.upsert_project("Друг", agent_id=anna, isolated=True)
    with pytest.raises(UniqueViolation):
        db.update_project(third["id"], {"name": "Сграда Дунав"})
    assert db.update_project(third["id"], {"summary": None, "name": "Трети"})["name"] == "Трети"


def test_decisions_are_found_by_topic_and_by_project(db, agent) -> None:
    anna, boris = agent("анна"), agent("борис")
    project = db.upsert_project("Сграда Дунав", agent_id=anna, isolated=True)
    db.add_decision("Комисиона", "2,5% от купувача", "уговорено", anna, project["id"])
    row = db.add_decision("Нотариус", "работим с Пенева", None, anna)
    assert [item["topic"] for item in db.list_decisions(agent_id=anna, isolated=True, terms=words("каква комисиона взимаме"))] == ["Комисиона"]
    assert [item["topic"] for item in db.list_decisions(agent_id=anna, isolated=True, project_id=project["id"])] == ["Комисиона"]
    assert [item["topic"] for item in db.list_decisions(agent_id=anna, isolated=True)] == ["Нотариус", "Комисиона"]
    assert db.list_decisions(agent_id=boris, isolated=True) == [] and db.list_decisions() == []
    assert not db.delete_decision(row["id"], boris, True) and db.delete_decision(row["id"], anna, True)


def test_the_parts_of_a_file_go_with_it(db, agent) -> None:
    anna = agent("анна")
    project = db.upsert_project("Сграда Дунав", agent_id=anna, isolated=True)
    other = db.upsert_project("Друг", agent_id=anna, isolated=True)
    file = db.add_project_file(project["id"], "uploads/dogovor.pdf", "dogovor.pdf")
    assert file["state"] == "reading"
    db.save_project_chunks(file["id"], project["id"], ["Неустойката е 12 000 евро.", "Срокът е 30 дни."])
    waiting = db.list_chunks_without_vector(file_id=file["id"])
    assert [row["content"] for row in waiting] == ["Неустойката е 12 000 евро.", "Срокът е 30 дни."]
    assert [row["content"] for row in db.search_project_chunks(project["id"], words("каква е неустойката"), None)] == ["Неустойката е 12 000 евро."]
    db.set_vector("project_chunks", waiting[1]["id"], near(5))
    found = db.search_project_chunks(project["id"], words("докога"), near(5))
    assert [(row["content"], row["title"]) for row in found] == [("Срокът е 30 дни.", "dogovor.pdf")]
    assert db.search_project_chunks(other["id"], words("неустойката"), near(5)) == []

    db.set_project_file(file["id"], "ready", None, "1-2")
    same = db.add_project_file(project["id"], "uploads/dogovor.pdf", "dogovor.pdf")
    assert same["id"] == file["id"] and len(db.list_project_files(project["id"])) == 1
    assert not db.delete_project_file(other["id"], file["id"]) and db.delete_project_file(project["id"], file["id"])
    assert db.search_project_chunks(project["id"], words("неустойката"), None) == []


def test_a_deleted_project_leaves_its_conversations(db, agent) -> None:
    anna = agent("анна")
    project = db.upsert_project("Сграда Дунав", agent_id=anna, isolated=True)
    session = talk(db, anna, "Здравей", "Здравей!")
    db.set_session_project(session, project["id"])
    assert [row["id"] for row in db.list_sessions(anna, project_id=project["id"])] == [session]
    assert db.list_projects(anna, True)[0]["sessions"] == 1
    assert db.delete_project(project["id"]) and not db.delete_project(project["id"])
    assert db.get_session(session)["project_id"] is None and len(db.list_sessions(anna)) == 1


# ----------------------------------------------------------------- conversations


def test_the_result_of_a_command_is_kept_with_its_message(db) -> None:
    session = db.create_session(title="x")["id"]
    db.add_message(session, "user", "/table имоти")
    db.add_message(session, "assistant", "Готова е таблицата.", payload={"text": "Град: Русе", "surface": {"type": "chart"}})
    rows = db.list_messages(session)
    assert rows[0]["payload"] is None and rows[1]["payload"]["surface"] == {"type": "chart"}


def test_the_summary_of_a_conversation_is_kept(db) -> None:
    session = db.create_session(title="x")["id"]
    assert db.get_session_summary(session) == {"summary": "", "count": 0}
    db.set_session_summary(session, "Търси се апартамент.", 9)
    assert db.get_session_summary(session) == {"summary": "Търси се апартамент.", "count": 9}


def test_old_conversations_are_searched_only_for_their_agent(db, agent) -> None:
    anna, boris = agent("анна"), agent("борис")
    old = talk(db, anna, "Към кого да се обърна за сделката?", "Препоръчвам нотариус Пенева в Русе.", title="Сделка")
    talk(db, boris, "Кой нотариус?", "Нотариус Борисов.")
    here = talk(db, anna, "Кой нотариус ми препоръча миналия път?")
    query = "Кой нотариус ми препоръча миналия път?"
    rows = db.search_messages(query, None, agent_id=anna, exclude_session_id=here, terms=words(query))
    assert [row["session_id"] for row in rows] == [old]
    assert rows[0]["title"] == "Сделка" and "Пенева" in rows[0]["content"]
    assert rows[0]["other"] == "Към кого да се обърна за сделката?"
    question = db.search_messages("сделката", None, agent_id=anna, terms=words("сделката"))
    assert "Пенева" in question[0]["other"], "намереният въпрос идва с отговора си"
    assert db.delete_session(old)
    assert db.search_messages(query, None, agent_id=anna, exclude_session_id=here, terms=words(query)) == []


def test_a_piece_of_a_word_or_a_phone_is_found_too(db, agent) -> None:
    anna = agent("анна")
    talk(db, anna, "Телефонът на Иван е 0888 123 456", "Записах го.")
    for query in ("0888 123", "лефонът на Ив"):
        assert len(db.search_messages(query, None, agent_id=anna, terms=[])) == 1, query


def test_conversations_without_an_owner_are_only_for_the_main_agent(db, agent) -> None:
    anna = agent("анна")
    talk(db, None, "нотариус Пенева")
    assert db.search_messages("Пенева", None, agent_id=anna, terms=words("Пенева")) == []
    assert len(db.search_messages("Пенева", None, agent_id=anna, include_unowned=True, terms=words("Пенева"))) == 1


def test_an_exchange_is_found_by_its_meaning(db, agent) -> None:
    anna = agent("анна")
    session = talk(db, anna, "Към кого да се обърна за сделката?", "Препоръчвам Пенева.")
    waiting = db.list_without_vector("messages")
    assert len(waiting) == 1 and "Препоръчвам Пенева." in waiting[0]["content"]
    db.set_vector("messages", waiting[0]["id"], near(3))
    found = db.search_messages("нотариус", near(3), agent_id=anna, terms=words("нотариус"))
    assert [row["session_id"] for row in found] == [session]
    assert db.search_messages("нотариус", near(4), agent_id=anna, terms=words("нотариус")) == []


def test_a_very_long_message_is_still_saved(db) -> None:
    session = db.create_session(title="x")["id"]
    db.add_message(session, "user", " ".join(f"дума{number}" for number in range(200_000)))
    assert db.count_messages(session) == 1


# ----------------------------------------------------------------- the migration itself, only on real Postgres


def test_the_migration_keeps_the_rows_from_before_and_runs_twice(pg_db) -> None:
    main = next(row for row in pg_db.list_agents() if row["is_default"])
    with pg_db.pool.connection() as conn:
        # Както е изглеждало преди: ключът и името са единствени за всички и нямат собственик.
        for sql in (
            "DROP INDEX preferences_agent_key_idx",
            "ALTER TABLE preferences DROP CONSTRAINT preferences_pkey",
            "ALTER TABLE preferences DROP COLUMN id, DROP COLUMN agent_id",
            "ALTER TABLE preferences ADD PRIMARY KEY (key)",
            "INSERT INTO preferences (key, value) VALUES ('валута', 'евро')",
            "DROP INDEX projects_agent_name_idx",
            "ALTER TABLE projects DROP COLUMN agent_id CASCADE, DROP COLUMN instructions",
            "ALTER TABLE projects ADD CONSTRAINT projects_name_key UNIQUE (name)",
            "INSERT INTO projects (name, summary) VALUES ('Сграда Дунав', 'акт 14')",
            "INSERT INTO decisions (topic, decision) VALUES ('Комисиона', '2,5%')",
            "ALTER TABLE messages DROP COLUMN payload, DROP COLUMN search",
            "INSERT INTO sessions (title) VALUES ('стар')",
            "INSERT INTO messages (session_id, role, content) SELECT id, 'user', 'Нотариус Пенева' FROM sessions",
        ):
            conn.execute(sql)
    for _again in range(2):
        pg_db.apply_migrations()
    owner = str(main["id"])
    assert [(row["key"], str(row["agent_id"])) for row in pg_db.list_preferences(owner, False)] == [("валута", owner)]
    assert [(row["name"], str(row["agent_id"])) for row in pg_db.list_projects(owner, False)] == [("Сграда Дунав", owner)]
    assert [str(row["agent_id"]) for row in pg_db.list_decisions(agent_id=owner)] == [owner]
    assert len(pg_db.search_messages("нотариуса", None, agent_id=owner, include_unowned=True, terms=words("нотариуса"))) == 1


def test_the_search_uses_its_index(pg_db) -> None:
    session = pg_db.create_session(title="x")["id"]
    with pg_db.pool.connection() as conn:
        conn.execute(
            "INSERT INTO messages (session_id, role, content) SELECT %s, 'user', 'съобщение номер ' || n || md5(n::text) FROM generate_series(1, 5000) n",
            (session,),
        )
        conn.execute("ANALYZE messages")
        conn.execute("SET enable_seqscan = off")
        plan = "\n".join(
            row["QUERY PLAN"] for row in conn.execute("EXPLAIN SELECT id FROM messages WHERE search @@ to_tsquery('simple', 'нотар:*')").fetchall()
        )
    assert "messages_search_idx" in plan


def test_the_agent_takes_its_rows_with_it(pg_db) -> None:
    row = pg_db.create_agent({"name": "анна", "slug": "anna", "system_prompt": "x", "memory_scope": "isolated"})
    pg_db.upsert_preference("тон", "кратък", row["id"], True)
    project = pg_db.upsert_project("Дунав", agent_id=row["id"], isolated=True)
    file = pg_db.add_project_file(project["id"], "a.pdf", "a.pdf")
    pg_db.save_project_chunks(file["id"], project["id"], ["а"])
    pg_db.add_decision("а", "б", None, row["id"], project["id"])
    assert pg_db.delete_agent(str(row["id"]))
    with pg_db.pool.connection() as conn:
        for table in ("preferences", "projects", "project_files", "project_chunks", "decisions"):
            assert conn.execute(f"SELECT count(*) AS n FROM {table}").fetchone()["n"] == 0, table


def test_recent_memories_have_their_vector_as_a_list(pg_db) -> None:
    pg_db.add_memory("fact", "а", 3, near(1))
    [row] = pg_db.list_recent_memories(datetime.now(timezone.utc) - timedelta(hours=1))
    assert isinstance(row["embedding"], list) and row["embedding"][1] == 1.0
