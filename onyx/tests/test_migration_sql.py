from pathlib import Path

SQL_PATH = Path(__file__).resolve().parents[1] / "core" / "migrations" / "001_init.sql"


def test_migration_contains_required_objects() -> None:
    sql = SQL_PATH.read_text(encoding="utf-8")
    required = [
        "CREATE EXTENSION IF NOT EXISTS vector;",
        "CREATE TABLE IF NOT EXISTS sessions",
        "CREATE TABLE IF NOT EXISTS messages",
        "CREATE TABLE IF NOT EXISTS memories",
        "CREATE TABLE IF NOT EXISTS projects",
        "CREATE TABLE IF NOT EXISTS decisions",
        "CREATE TABLE IF NOT EXISTS preferences",
        "embedding vector(1024)",
        "USING hnsw (embedding vector_cosine_ops)",
        "gen_random_uuid()",
        "CHECK (importance BETWEEN 1 AND 5)",
        "ON DELETE CASCADE",
        "ON DELETE SET NULL",
    ]
    for item in required:
        assert item in sql, item


def test_migration_is_idempotent_shape() -> None:
    sql = SQL_PATH.read_text(encoding="utf-8")
    assert sql.count("CREATE TABLE IF NOT EXISTS") == 6
    assert "CREATE INDEX IF NOT EXISTS memories_embedding_hnsw" in sql
