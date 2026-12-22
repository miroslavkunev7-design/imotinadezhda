"""#66 Two-way sync between local Onyx knowledge/tasks and native connectors. No n8n."""

from __future__ import annotations

import hashlib
import json
import sqlite3
import threading
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from core.connectors import ConnectorError, ConnectorStore
from core.memory.markdown_sync import atomic_write

POLICIES = ("local_wins", "remote_wins", "newest_wins", "manual_review")
SCHEMA = """
CREATE TABLE IF NOT EXISTS local_records (
    id TEXT PRIMARY KEY,
    agent_id TEXT,
    kind TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_state (
    provider TEXT NOT NULL,
    resource TEXT NOT NULL DEFAULT 'default',
    cursor TEXT,
    watermark TEXT,
    policy TEXT NOT NULL DEFAULT 'newest_wins',
    schedule_seconds INTEGER,
    last_sync_at TEXT,
    PRIMARY KEY (provider, resource)
);
CREATE TABLE IF NOT EXISTS sync_runs (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    dry_run INTEGER NOT NULL,
    policy TEXT NOT NULL,
    summary_json TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_conflicts (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    record_id TEXT NOT NULL,
    local_json TEXT NOT NULL,
    remote_json TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_links (
    provider TEXT NOT NULL,
    local_id TEXT NOT NULL,
    remote_id TEXT NOT NULL,
    content_hash TEXT NOT NULL,
    PRIMARY KEY (provider, local_id)
);
"""


class SyncError(ValueError):
    pass


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def content_hash(title: str, body: str) -> str:
    blob = f"{title}\n{body}".encode("utf-8")
    return hashlib.sha256(blob).hexdigest()


class SyncEngine:
    def __init__(
        self,
        connectors: ConnectorStore,
        workspace_for: Callable[[str | None], Path],
        memory_dir_for: Callable[[str | None], Path] | None = None,
    ) -> None:
        self.connectors = connectors
        self.workspace_for = workspace_for
        self.memory_dir_for = memory_dir_for
        self._lock = threading.Lock()
        self.scheduler = None

    def _root(self, agent_id: str | None) -> Path:
        root = Path(self.workspace_for(agent_id))
        root.mkdir(parents=True, exist_ok=True)
        (root / "sync").mkdir(parents=True, exist_ok=True)
        return root

    def _db(self, agent_id: str | None) -> sqlite3.Connection:
        conn = sqlite3.connect(self._root(agent_id) / "integrations.sqlite")
        conn.row_factory = sqlite3.Row
        conn.executescript(SCHEMA)
        return conn

    def put_local(
        self,
        agent_id: str | None,
        title: str,
        body: str,
        kind: str = "note",
        record_id: str | None = None,
        updated_at: str | None = None,
    ) -> dict[str, Any]:
        rid = record_id or str(uuid4())
        stamp = updated_at or _now()
        digest = content_hash(title, body)
        with self._lock, self._db(agent_id) as conn:
            conn.execute(
                """
                INSERT INTO local_records (id, agent_id, kind, title, body, content_hash, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    kind = excluded.kind,
                    title = excluded.title,
                    body = excluded.body,
                    content_hash = excluded.content_hash,
                    updated_at = excluded.updated_at
                """,
                (rid, str(agent_id) if agent_id else None, kind, title, body, digest, stamp),
            )
            conn.commit()
        self._write_markdown(agent_id)
        return self.get_local(agent_id, rid) or {}

    def get_local(self, agent_id: str | None, record_id: str) -> dict[str, Any] | None:
        with self._db(agent_id) as conn:
            row = conn.execute("SELECT * FROM local_records WHERE id = ?", (record_id,)).fetchone()
        return dict(row) if row else None

    def list_local(self, agent_id: str | None) -> list[dict[str, Any]]:
        with self._db(agent_id) as conn:
            rows = conn.execute("SELECT * FROM local_records ORDER BY updated_at DESC").fetchall()
        return [dict(row) for row in rows]

    def configure(
        self,
        agent_id: str | None,
        provider: str,
        policy: str | None = None,
        schedule_seconds: int | None = None,
        resource: str = "default",
    ) -> dict[str, Any]:
        if policy and policy not in POLICIES:
            raise SyncError("непозната политика за конфликт")
        current = self.state(agent_id, provider, resource)
        next_policy = policy or current.get("policy") or "newest_wins"
        seconds = schedule_seconds if schedule_seconds is not None else current.get("schedule_seconds")
        with self._lock, self._db(agent_id) as conn:
            conn.execute(
                """
                INSERT INTO sync_state (provider, resource, cursor, watermark, policy, schedule_seconds, last_sync_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(provider, resource) DO UPDATE SET
                    policy = excluded.policy,
                    schedule_seconds = excluded.schedule_seconds
                """,
                (
                    provider,
                    resource,
                    current.get("cursor"),
                    current.get("watermark"),
                    next_policy,
                    seconds,
                    current.get("last_sync_at"),
                ),
            )
            conn.commit()
        if seconds and self.scheduler is not None:
            self._schedule(agent_id, provider, int(seconds))
        return self.state(agent_id, provider, resource)

    def state(self, agent_id: str | None, provider: str, resource: str = "default") -> dict[str, Any]:
        with self._db(agent_id) as conn:
            row = conn.execute(
                "SELECT * FROM sync_state WHERE provider = ? AND resource = ?",
                (provider, resource),
            ).fetchone()
        if not row:
            return {
                "provider": provider,
                "resource": resource,
                "cursor": None,
                "watermark": None,
                "policy": "newest_wins",
                "schedule_seconds": None,
                "last_sync_at": None,
            }
        return dict(row)

    def history(self, agent_id: str | None, limit: int = 20) -> list[dict[str, Any]]:
        with self._db(agent_id) as conn:
            rows = conn.execute(
                "SELECT * FROM sync_runs ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
        out = []
        for row in rows:
            item = dict(row)
            try:
                item["summary"] = json.loads(item.pop("summary_json"))
            except json.JSONDecodeError:
                item["summary"] = {}
            item["dry_run"] = bool(item.get("dry_run"))
            out.append(item)
        return out

    def conflicts(self, agent_id: str | None, status: str = "open") -> list[dict[str, Any]]:
        with self._db(agent_id) as conn:
            rows = conn.execute(
                "SELECT * FROM sync_conflicts WHERE status = ? ORDER BY created_at DESC",
                (status,),
            ).fetchall()
        result = []
        for row in rows:
            item = dict(row)
            item["local"] = json.loads(item.pop("local_json"))
            item["remote"] = json.loads(item.pop("remote_json"))
            result.append(item)
        return result

    def resolve_conflict(self, agent_id: str | None, conflict_id: str, winner: str) -> dict[str, Any]:
        if winner not in {"local", "remote"}:
            raise SyncError("избери local или remote")
        with self._db(agent_id) as conn:
            row = conn.execute("SELECT * FROM sync_conflicts WHERE id = ?", (conflict_id,)).fetchone()
        if not row:
            raise SyncError("конфликтът не е намерен")
        local = json.loads(row["local_json"])
        remote = json.loads(row["remote_json"])
        if winner == "remote":
            self.put_local(agent_id, remote.get("title") or "", remote.get("body") or "", record_id=local.get("id") or remote.get("id"))
        else:
            adapter = self.connectors.adapter(agent_id, row["provider"])
            adapter.upsert_item(local)
        with self._lock, self._db(agent_id) as conn:
            conn.execute("UPDATE sync_conflicts SET status = ? WHERE id = ?", (f"resolved_{winner}", conflict_id))
            conn.commit()
        return {"ok": True, "id": conflict_id, "winner": winner}

    def run(
        self,
        agent_id: str | None,
        provider: str,
        policy: str | None = None,
        dry_run: bool = False,
        resource: str = "default",
    ) -> dict[str, Any]:
        state = self.state(agent_id, provider, resource)
        chosen = policy or state.get("policy") or "newest_wins"
        if chosen not in POLICIES:
            raise SyncError("непозната политика за конфликт")
        try:
            adapter = self.connectors.adapter(agent_id, provider)
            remote_items = adapter.list_items()
        except ConnectorError as exc:
            raise SyncError(str(exc)) from exc
        local_items = self.list_local(agent_id)
        links = self._links(agent_id, provider)
        planned: list[dict[str, Any]] = []
        conflicts: list[dict[str, Any]] = []
        pulled = pushed = skipped = 0

        remote_by_id = {str(item.get("id")): item for item in remote_items if item.get("id")}
        local_by_id = {str(item["id"]): item for item in local_items}

        # Remote -> local
        for remote in remote_items:
            rid = str(remote.get("id") or "")
            local_id = next((lid for lid, link in links.items() if link["remote_id"] == rid), rid)
            local = local_by_id.get(local_id)
            remote_hash = content_hash(str(remote.get("title") or ""), str(remote.get("body") or ""))
            if local is None:
                planned.append({"op": "pull", "id": rid, "title": remote.get("title")})
                if not dry_run:
                    self.put_local(
                        agent_id,
                        str(remote.get("title") or rid),
                        str(remote.get("body") or ""),
                        kind=str(remote.get("kind") or "remote"),
                        record_id=rid,
                        updated_at=str(remote.get("updated_at") or _now()),
                    )
                    self._link(agent_id, provider, rid, rid, remote_hash)
                pulled += 1
                continue
            if local["content_hash"] == remote_hash:
                skipped += 1
                continue
            winner = self._winner(chosen, local, remote)
            if winner == "conflict":
                conflict = {
                    "id": str(uuid4()),
                    "provider": provider,
                    "record_id": local["id"],
                    "local": local,
                    "remote": remote,
                }
                conflicts.append(conflict)
                planned.append({"op": "conflict", "id": local["id"]})
                if not dry_run:
                    self._save_conflict(agent_id, conflict)
                continue
            if winner == "remote":
                planned.append({"op": "pull", "id": local["id"]})
                if not dry_run:
                    self.put_local(
                        agent_id,
                        str(remote.get("title") or local["title"]),
                        str(remote.get("body") or ""),
                        kind=local.get("kind") or "note",
                        record_id=local["id"],
                        updated_at=str(remote.get("updated_at") or _now()),
                    )
                    self._link(agent_id, provider, local["id"], rid, remote_hash)
                pulled += 1
            else:
                planned.append({"op": "push", "id": local["id"]})
                if not dry_run:
                    adapter.upsert_item({**local, "id": rid})
                    self._link(agent_id, provider, local["id"], rid, local["content_hash"])
                pushed += 1

        # Local -> remote for records never seen remotely
        linked_locals = set(links)
        for local in local_items:
            if local["id"] in remote_by_id or local["id"] in linked_locals:
                continue
            if any(str(item.get("id")) == local["id"] for item in remote_items):
                continue
            planned.append({"op": "push", "id": local["id"], "title": local["title"]})
            if not dry_run:
                created = adapter.upsert_item(local)
                remote_id = str(created.get("id") or local["id"])
                self._link(agent_id, provider, local["id"], remote_id, local["content_hash"])
            pushed += 1

        cursor = hashlib.sha256(
            json.dumps({"remote": [item.get("id") for item in remote_items], "local": [item["id"] for item in self.list_local(agent_id)]}, sort_keys=True).encode()
        ).hexdigest()[:16]
        summary = {
            "pulled": pulled,
            "pushed": pushed,
            "skipped": skipped,
            "conflicts": len(conflicts),
            "planned": planned,
            "dry_run": dry_run,
            "policy": chosen,
            "cursor": cursor,
        }
        if not dry_run:
            with self._lock, self._db(agent_id) as conn:
                conn.execute(
                    """
                    INSERT INTO sync_state (provider, resource, cursor, watermark, policy, schedule_seconds, last_sync_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(provider, resource) DO UPDATE SET
                        cursor = excluded.cursor,
                        watermark = excluded.watermark,
                        policy = excluded.policy,
                        last_sync_at = excluded.last_sync_at
                    """,
                    (provider, resource, cursor, _now(), chosen, state.get("schedule_seconds"), _now()),
                )
                conn.commit()
        run_id = str(uuid4())
        with self._lock, self._db(agent_id) as conn:
            conn.execute(
                "INSERT INTO sync_runs (id, provider, dry_run, policy, summary_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
                (run_id, provider, 1 if dry_run else 0, chosen, json.dumps(summary, ensure_ascii=False), _now()),
            )
            conn.commit()
        return {"ok": True, "run_id": run_id, "provider": provider, **summary, "conflict_rows": conflicts}

    def status(self, agent_id: str | None) -> dict[str, Any]:
        connectors = self.connectors.list_connectors(agent_id)
        states = []
        for item in connectors:
            if item.get("connected"):
                states.append({**self.state(agent_id, item["provider"]), "name": item.get("name")})
        return {
            "ok": True,
            "local": self.list_local(agent_id),
            "states": states,
            "history": self.history(agent_id, 10),
            "conflicts": self.conflicts(agent_id),
        }

    def dispatch(self, args: dict[str, Any], agent_id: str | None) -> dict[str, Any]:
        action = str(args.get("action") or "status")
        if action == "status":
            return self.status(agent_id)
        if action == "put_local":
            return self.put_local(
                agent_id,
                str(args.get("title") or "Бележка"),
                str(args.get("body") or args.get("content") or ""),
                kind=str(args.get("kind") or "note"),
                record_id=args.get("id"),
            )
        if action == "configure":
            return self.configure(
                agent_id,
                str(args.get("provider") or ""),
                args.get("policy"),
                args.get("schedule_seconds"),
            )
        if action in {"run", "sync", "preview"}:
            return self.run(
                agent_id,
                str(args.get("provider") or ""),
                args.get("policy"),
                dry_run=action == "preview" or bool(args.get("dry_run")),
            )
        if action == "history":
            return {"history": self.history(agent_id)}
        if action == "conflicts":
            return {"conflicts": self.conflicts(agent_id)}
        if action == "resolve":
            return self.resolve_conflict(agent_id, str(args.get("id") or ""), str(args.get("winner") or ""))
        raise SyncError(f"непознато действие: {action}")

    def attach_scheduler(self, scheduler: Any) -> None:
        self.scheduler = scheduler

    def restore_schedules(self, agent_ids: list[str | None]) -> None:
        if self.scheduler is None:
            return
        for agent_id in agent_ids:
            with self._db(agent_id) as conn:
                rows = conn.execute("SELECT provider, schedule_seconds FROM sync_state WHERE schedule_seconds IS NOT NULL").fetchall()
            for row in rows:
                if row["schedule_seconds"]:
                    self._schedule(agent_id, row["provider"], int(row["schedule_seconds"]))

    def _schedule(self, agent_id: str | None, provider: str, seconds: int) -> None:
        if self.scheduler is None or seconds < 60:
            return
        job_id = f"onyx-sync-{agent_id or 'shared'}-{provider}"
        if self.scheduler.get_job(job_id):
            self.scheduler.remove_job(job_id)
        self.scheduler.add_job(
            lambda: self.run(agent_id, provider),
            "interval",
            seconds=seconds,
            id=job_id,
            replace_existing=True,
        )

    def _winner(self, policy: str, local: dict[str, Any], remote: dict[str, Any]) -> str:
        if policy == "local_wins":
            return "local"
        if policy == "remote_wins":
            return "remote"
        if policy == "manual_review":
            return "conflict"
        local_ts = str(local.get("updated_at") or "")
        remote_ts = str(remote.get("updated_at") or "")
        if remote_ts > local_ts:
            return "remote"
        return "local"

    def _links(self, agent_id: str | None, provider: str) -> dict[str, dict[str, Any]]:
        with self._db(agent_id) as conn:
            rows = conn.execute("SELECT * FROM sync_links WHERE provider = ?", (provider,)).fetchall()
        return {row["local_id"]: dict(row) for row in rows}

    def _link(self, agent_id: str | None, provider: str, local_id: str, remote_id: str, digest: str) -> None:
        with self._lock, self._db(agent_id) as conn:
            conn.execute(
                """
                INSERT INTO sync_links (provider, local_id, remote_id, content_hash)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(provider, local_id) DO UPDATE SET remote_id = excluded.remote_id, content_hash = excluded.content_hash
                """,
                (provider, local_id, remote_id, digest),
            )
            conn.commit()

    def _save_conflict(self, agent_id: str | None, conflict: dict[str, Any]) -> None:
        with self._lock, self._db(agent_id) as conn:
            conn.execute(
                "INSERT INTO sync_conflicts (id, provider, record_id, local_json, remote_json, status, created_at) VALUES (?, ?, ?, ?, ?, 'open', ?)",
                (
                    conflict["id"],
                    conflict["provider"],
                    conflict["record_id"],
                    json.dumps(conflict["local"], ensure_ascii=False, default=str),
                    json.dumps(conflict["remote"], ensure_ascii=False, default=str),
                    _now(),
                ),
            )
            conn.commit()

    def _write_markdown(self, agent_id: str | None) -> None:
        rows = self.list_local(agent_id)
        lines = ["# Onyx sync knowledge", ""]
        for row in rows:
            lines.append(f"## {row['title']}")
            lines.append("")
            lines.append(row["body"])
            lines.append("")
        atomic_write(self._root(agent_id) / "sync" / "knowledge.md", "\n".join(lines))
        tasks = [row for row in rows if row.get("kind") == "task"]
        atomic_write(
            self._root(agent_id) / "sync" / "tasks.json",
            json.dumps(tasks, ensure_ascii=False, indent=2, default=str),
        )
