from pathlib import Path

SQL_PATH = Path(__file__).resolve().parents[1] / "core" / "migrations" / "004_agents.sql"


def test_agents_migration_filename_and_schema() -> None:
    assert SQL_PATH.name == "004_agents.sql"
    sql = SQL_PATH.read_text(encoding="utf-8")
    assert "CREATE TABLE IF NOT EXISTS agents" in sql
    assert "slug TEXT UNIQUE NOT NULL" in sql
    assert "allowed_tools JSONB" in sql
    assert "memory_scope TEXT NOT NULL DEFAULT 'shared'" in sql
    assert "ALTER TABLE sessions ADD COLUMN IF NOT EXISTS agent_id" in sql
    assert "Onyx 7.3" in sql
    assert "is_default" in sql
    automations = SQL_PATH.parent / "003_automations.sql"
    audit = SQL_PATH.parent / "002_tool_audit.sql"
    assert automations.is_file()
    assert audit.is_file()
