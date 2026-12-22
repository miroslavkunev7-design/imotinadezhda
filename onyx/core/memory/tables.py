"""SQL for preferences, projects, decisions, project files and search in old conversations. Mixed into Database."""

from __future__ import annotations

from typing import Any


def pool_scope(agent_id: Any, isolated: bool, alias: str) -> tuple[str, dict[str, Any]]:
    """SQL condition for the rows one agent may read and change.

    An isolated agent has only its own rows. A shared agent has the common pool: rows without an owner, its own, and
    those of the other shared agents; never those of an isolated one.
    """
    if agent_id and isolated:
        return f"{alias}.agent_id = %(owner)s", {"owner": str(agent_id)}
    return (
        f"({alias}.agent_id IS NULL OR EXISTS ("
        f"SELECT 1 FROM agents a WHERE a.id = {alias}.agent_id AND a.memory_scope = 'shared'))",
        {},
    )


def word_queries(terms: list[str]) -> list[str]:
    """Stems as tsquery texts: a stem matches the start of a word, a number only itself."""
    return [term if term.isdigit() else f"{term}:*" for term in terms]


def word_patterns(terms: list[str]) -> list[str]:
    """The same as regular expressions, for the tables that need no index."""
    return [rf"\m{term}\M" if term.isdigit() else rf"\m{term}" for term in terms]


def like_text(text: str) -> str:
    """The text as a part of a LIKE pattern: % and _ stand for themselves."""
    return "%" + text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


_PROJECT = "p.id, p.agent_id, p.name, p.status, p.summary, p.next_steps, p.instructions, p.created_at, p.updated_at"
_FILE = "id, project_id, path, title, state, note, stamp, added_at"


class MemoryTables:
    pool: Any

    def _rows(self, sql: str, params: dict[str, Any]) -> list[dict[str, Any]]:
        with self.pool.connection() as conn:
            return [dict(row) for row in conn.execute(sql, params).fetchall()]

    def _row(self, sql: str, params: dict[str, Any]) -> dict[str, Any] | None:
        with self.pool.connection() as conn:
            row = conn.execute(sql, params).fetchone()
        return dict(row) if row else None

    def _run(self, sql: str, params: dict[str, Any]) -> None:
        with self.pool.connection() as conn:
            conn.execute(sql, params)

    # ------------------------------------------------------------------ preferences

    def upsert_preference(self, key: str, value: str, agent_id: Any = None, isolated: bool = False) -> dict[str, Any]:
        """The new value replaces the old one, also when another agent with the common memory wrote it."""
        visible, owner = pool_scope(agent_id, isolated, "o")
        with self.pool.connection() as conn, conn.transaction():
            conn.execute(
                f"DELETE FROM preferences o WHERE o.key = %(key)s AND {visible} AND o.agent_id IS DISTINCT FROM %(agent)s",
                {"key": key, "agent": agent_id, **owner},
            )
            row = conn.execute(
                """
                INSERT INTO preferences (agent_id, key, value, updated_at)
                VALUES (%(agent)s, %(key)s, %(value)s, now())
                ON CONFLICT (agent_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
                RETURNING id, agent_id, key, value, updated_at
                """,
                {"agent": agent_id, "key": key, "value": value},
            ).fetchone()
        return dict(row)

    def list_preferences(self, agent_id: Any = None, isolated: bool = False) -> list[dict[str, Any]]:
        visible, owner = pool_scope(agent_id, isolated, "p")
        return self._rows(
            f"""
            SELECT DISTINCT ON (p.key) p.id, p.agent_id, p.key, p.value, p.updated_at
            FROM preferences p WHERE {visible}
            ORDER BY p.key, p.updated_at DESC
            """,
            owner,
        )

    def delete_preference(self, key: str, agent_id: Any = None, isolated: bool = False) -> bool:
        visible, owner = pool_scope(agent_id, isolated, "p")
        return bool(self._rows(f"DELETE FROM preferences p WHERE p.key = %(key)s AND {visible} RETURNING p.id", {"key": key, **owner}))

    # ------------------------------------------------------------------ projects

    def list_projects(self, agent_id: Any = None, isolated: bool = False) -> list[dict[str, Any]]:
        visible, owner = pool_scope(agent_id, isolated, "p")
        return self._rows(
            f"""
            SELECT {_PROJECT},
                   (SELECT count(*) FROM project_files f WHERE f.project_id = p.id) AS files,
                   (SELECT count(*) FROM sessions s WHERE s.project_id = p.id) AS sessions
            FROM projects p WHERE {visible}
            ORDER BY p.updated_at DESC, p.name
            """,
            owner,
        )

    def get_project(self, project_id: Any, agent_id: Any = None, isolated: bool = False) -> dict[str, Any] | None:
        visible, owner = pool_scope(agent_id, isolated, "p")
        return self._row(f"SELECT {_PROJECT} FROM projects p WHERE p.id = %(id)s AND {visible}", {"id": project_id, **owner})

    def upsert_project(
        self,
        name: str,
        status: str | None = None,
        summary: str | None = None,
        next_steps: str | None = None,
        agent_id: Any = None,
        isolated: bool = False,
        instructions: str | None = None,
    ) -> dict[str, Any]:
        """A project is known by its name, whatever the case. What is not given stays as it was."""
        visible, owner = pool_scope(agent_id, isolated, "p")
        values = {
            "name": name, "status": status, "summary": summary, "next": next_steps, "rules": instructions, "agent": agent_id, **owner,
        }
        row = self._row(
            f"""
            UPDATE projects p
            SET status = COALESCE(%(status)s, p.status), summary = COALESCE(%(summary)s, p.summary),
                next_steps = COALESCE(%(next)s, p.next_steps), instructions = COALESCE(%(rules)s, p.instructions),
                updated_at = now()
            WHERE p.id = (SELECT p.id FROM projects p WHERE lower(p.name) = lower(%(name)s) AND {visible} ORDER BY p.updated_at DESC LIMIT 1)
            RETURNING {_PROJECT}
            """,
            values,
        )
        return row or self._row(
            f"""
            INSERT INTO projects AS p (agent_id, name, status, summary, next_steps, instructions, updated_at)
            VALUES (%(agent)s, %(name)s, COALESCE(%(status)s, 'active'), %(summary)s, %(next)s, %(rules)s, now())
            ON CONFLICT (agent_id, name) DO UPDATE SET updated_at = now()
            RETURNING {_PROJECT}
            """,
            values,
        )

    def update_project(self, project_id: Any, patch: dict[str, Any]) -> dict[str, Any] | None:
        fields = [name for name in ("name", "status", "summary", "next_steps", "instructions") if name in patch]
        changes = ", ".join([*(f"{name} = %({name})s" for name in fields), "updated_at = now()"])
        return self._row(f"UPDATE projects p SET {changes} WHERE p.id = %(id)s RETURNING {_PROJECT}", {**patch, "id": project_id})

    def delete_project(self, project_id: Any) -> bool:
        return bool(self._row("DELETE FROM projects WHERE id = %(id)s RETURNING id", {"id": project_id}))

    # ------------------------------------------------------------------ decisions

    def add_decision(
        self,
        topic: str,
        decision: str,
        rationale: str | None = None,
        agent_id: Any = None,
        project_id: Any = None,
    ) -> dict[str, Any]:
        return self._row(
            """
            INSERT INTO decisions (topic, decision, rationale, agent_id, project_id)
            VALUES (%(topic)s, %(decision)s, %(why)s, %(agent)s, %(project)s)
            RETURNING id, agent_id, project_id, topic, decision, rationale, created_at
            """,
            {"topic": topic, "decision": decision, "why": rationale, "agent": agent_id, "project": project_id},
        ) or {}

    def list_decisions(
        self,
        limit: int = 50,
        agent_id: Any = None,
        isolated: bool = False,
        project_id: Any = None,
        terms: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        """The newest decisions; with words, only those that hold at least one of them, the best first."""
        visible, owner = pool_scope(agent_id, isolated, "d")
        return self._rows(
            f"""
            SELECT * FROM (
                SELECT d.id, d.agent_id, d.project_id, d.topic, d.decision, d.rationale, d.created_at,
                       (SELECT count(*) FROM unnest(%(words)s::text[]) w WHERE concat_ws(' ', d.topic, d.decision, d.rationale) ~* w) AS hits
                FROM decisions d
                WHERE {visible} AND (%(project)s::uuid IS NULL OR d.project_id = %(project)s::uuid)
            ) found
            WHERE hits > 0 OR %(all)s
            ORDER BY hits DESC, created_at DESC
            LIMIT %(limit)s
            """,
            {"words": word_patterns(terms or []), "project": project_id, "all": terms is None, "limit": limit, **owner},
        )

    def delete_decision(self, decision_id: Any, agent_id: Any = None, isolated: bool = False) -> bool:
        visible, owner = pool_scope(agent_id, isolated, "d")
        return bool(self._row(f"DELETE FROM decisions d WHERE d.id = %(id)s AND {visible} RETURNING d.id", {"id": decision_id, **owner}))

    # ------------------------------------------------------------------ files of a project

    def list_project_files(self, project_id: Any) -> list[dict[str, Any]]:
        return self._rows(f"SELECT {_FILE} FROM project_files WHERE project_id = %(id)s ORDER BY added_at, title", {"id": project_id})

    def list_unread_files(self) -> list[dict[str, Any]]:
        return self._rows(
            """
            SELECT f.id, f.project_id, f.path, f.title, p.agent_id
            FROM project_files f JOIN projects p ON p.id = f.project_id WHERE f.state = 'reading' ORDER BY f.added_at
            """,
            {},
        )

    def add_project_file(self, project_id: Any, path: str, title: str) -> dict[str, Any]:
        return self._row(
            f"""
            INSERT INTO project_files (project_id, path, title) VALUES (%(id)s, %(path)s, %(title)s)
            ON CONFLICT (project_id, path) DO UPDATE SET title = EXCLUDED.title, state = 'reading', note = NULL
            RETURNING {_FILE}
            """,
            {"id": project_id, "path": path, "title": title},
        ) or {}

    def set_project_file(self, file_id: Any, state: str, note: str | None = None, stamp: str | None = None) -> None:
        self._run(
            "UPDATE project_files SET state = %(state)s, note = %(note)s, stamp = %(stamp)s WHERE id = %(id)s",
            {"id": file_id, "state": state, "note": note, "stamp": stamp},
        )

    def delete_project_file(self, project_id: Any, file_id: Any) -> bool:
        return bool(
            self._row("DELETE FROM project_files WHERE id = %(id)s AND project_id = %(project)s RETURNING id", {"id": file_id, "project": project_id})
        )

    def save_project_chunks(self, file_id: Any, project_id: Any, texts: list[str]) -> None:
        with self.pool.connection() as conn, conn.transaction():
            conn.execute("DELETE FROM project_chunks WHERE file_id = %(id)s", {"id": file_id})
            conn.execute(
                """
                INSERT INTO project_chunks (file_id, project_id, position, content)
                SELECT f.id, f.project_id, t.position, t.content
                FROM project_files f, unnest(%(texts)s::text[]) WITH ORDINALITY AS t(content, position)
                WHERE f.id = %(id)s AND f.project_id = %(project)s
                """,
                {"id": file_id, "project": project_id, "texts": texts},
            )

    def list_chunks_without_vector(self, limit: int = 100, file_id: Any = None) -> list[dict[str, Any]]:
        return self._rows(
            """
            SELECT id, content FROM project_chunks
            WHERE embedding IS NULL AND (%(file)s::uuid IS NULL OR file_id = %(file)s::uuid)
            ORDER BY file_id, position LIMIT %(limit)s
            """,
            {"file": file_id, "limit": limit},
        )

    def search_project_chunks(
        self,
        project_id: Any,
        terms: list[str],
        embedding: list[float] | None,
        limit: int = 4,
    ) -> list[dict[str, Any]]:
        """The parts of the project files closest to the question, by meaning and by its words."""
        return self._rows(
            """
            SELECT id, title, position, content, cosine, words FROM (
                SELECT c.id, f.title, c.position, c.content,
                       CASE WHEN %(vector)s::vector IS NULL OR c.embedding IS NULL THEN 0.0
                            ELSE 1 - (c.embedding <=> %(vector)s::vector) END AS cosine,
                       (SELECT count(*) FROM unnest(%(words)s::text[]) w WHERE c.content ~* w)::float
                           / GREATEST(cardinality(%(words)s::text[]), 1) AS words
                FROM project_chunks c JOIN project_files f ON f.id = c.file_id
                WHERE c.project_id = %(project)s
            ) found
            WHERE cosine > 0.4 OR words > 0
            ORDER BY 0.7 * cosine + 0.5 * words DESC, position
            LIMIT %(limit)s
            """,
            {"project": project_id, "words": word_patterns(terms), "vector": embedding, "limit": limit},
        )

    def set_session_project(self, session_id: Any, project_id: Any) -> None:
        self._run("UPDATE sessions SET project_id = %(project)s WHERE id = %(id)s", {"id": session_id, "project": project_id})

    # ------------------------------------------------------------------ the conversation

    def get_session_summary(self, session_id: Any) -> dict[str, Any]:
        """The summary of the older part and how many messages from the start it covers."""
        row = self._row("SELECT summary, summary_count AS count FROM sessions WHERE id = %(id)s", {"id": session_id}) or {}
        return {"summary": row.get("summary") or "", "count": int(row.get("count") or 0)}

    def set_session_summary(self, session_id: Any, summary: str, count: int) -> None:
        self._run(
            "UPDATE sessions SET summary = %(summary)s, summary_count = %(count)s WHERE id = %(id)s",
            {"id": session_id, "summary": summary, "count": count},
        )

    def search_messages(
        self,
        query: str,
        embedding: list[float] | None = None,
        agent_id: Any = None,
        include_unowned: bool = False,
        exclude_session_id: Any = None,
        limit: int = 10,
        terms: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        """Messages from the conversations of one agent that hold the words of the query or are close to it in meaning.

        The other half of the exchange comes along: the answer to a found question and the question of a found answer.
        """
        words = word_queries(terms or [])
        return self._rows(
            """
            SELECT found.*, other.content AS other
            FROM (
                SELECT m.id, m.session_id, s.title, m.role, m.content, m.created_at,
                       (SELECT count(*) FROM unnest(%(words)s::text[]) w WHERE m.search @@ to_tsquery('simple', w)) AS hits,
                       (%(phrase)s AND m.content ILIKE %(like)s) AS whole,
                       CASE WHEN %(vector)s::vector IS NULL OR m.embedding IS NULL THEN 0.0
                            ELSE 1 - (m.embedding <=> %(vector)s::vector) END AS cosine
                FROM messages m JOIN sessions s ON s.id = m.session_id
                WHERE (s.agent_id = %(agent)s::uuid OR (%(unowned)s AND s.agent_id IS NULL))
                  AND m.role IN ('user', 'assistant')
                  AND (%(skip)s::uuid IS NULL OR m.session_id <> %(skip)s::uuid)
                  AND ((%(any)s <> '' AND m.search @@ to_tsquery('simple', %(any)s))
                       OR (%(phrase)s AND m.content ILIKE %(like)s)
                       OR (%(vector)s::vector IS NOT NULL AND m.embedding <=> %(vector)s::vector < 0.45))
            ) found
            LEFT JOIN LATERAL (
                SELECT o.content FROM messages o
                WHERE o.session_id = found.session_id
                  AND ((found.role = 'user' AND o.role = 'assistant' AND o.created_at > found.created_at)
                       OR (found.role = 'assistant' AND o.role = 'user' AND o.created_at < found.created_at))
                ORDER BY CASE WHEN found.role = 'user' THEN o.created_at END, o.created_at DESC
                LIMIT 1
            ) other ON true
            ORDER BY whole DESC, hits + 2 * cosine DESC, created_at DESC
            LIMIT %(limit)s
            """,
            {
                "words": words,
                "any": " | ".join(words),
                "phrase": len(query.strip()) > 2,
                "like": like_text(query.strip()),
                "vector": embedding,
                "agent": agent_id,
                "unowned": include_unowned,
                "skip": exclude_session_id,
                "limit": limit,
            },
        )

    # ------------------------------------------------------------------ vectors that are still missing

    def list_without_vector(self, table: str, limit: int = 200) -> list[dict[str, Any]]:
        """Rows saved while the embedding model was not answering. For messages the text is the question with its answer."""
        if table == "memories":
            return self._rows("SELECT id, content FROM memories WHERE embedding IS NULL ORDER BY created_at DESC LIMIT %(limit)s", {"limit": limit})
        if table == "project_chunks":
            return self.list_chunks_without_vector(limit)
        return self._rows(
            """
            SELECT m.id, concat_ws(E'\n', (
                SELECT q.content FROM messages q
                WHERE q.session_id = m.session_id AND q.role = 'user' AND q.created_at < m.created_at
                ORDER BY q.created_at DESC LIMIT 1
            ), m.content) AS content
            FROM messages m WHERE m.embedding IS NULL AND m.role = 'assistant'
            ORDER BY m.created_at DESC LIMIT %(limit)s
            """,
            {"limit": limit},
        )

    def set_vector(self, table: str, row_id: Any, embedding: list[float]) -> None:
        if table not in {"memories", "messages", "project_chunks"}:
            raise ValueError("непозната таблица")
        self._run(f"UPDATE {table} SET embedding = %(vector)s::vector WHERE id = %(id)s", {"id": row_id, "vector": embedding})

