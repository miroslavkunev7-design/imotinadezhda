"""The first version kept each agent's connections in a file inside its downloadable folder. They move to Postgres once."""

from __future__ import annotations

import logging
import shutil
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from core.connectors import ConnectorStore
from core.data_sync import SyncEngine

log = logging.getLogger(__name__)
FILE = "integrations.sqlite"


def move_old_integrations(folder: Path, aside: Path, agent_id: str | None, connectors: ConnectorStore, sync: SyncEngine) -> bool:
    """Read the old file and take it out of the folder, so nobody can download the keys in it. True when there was one."""
    path = folder / FILE
    if not path.is_file():
        return False
    try:
        with closing(sqlite3.connect(f"file:{path}?mode=ro", uri=True)) as base:
            base.row_factory = sqlite3.Row
            _connections(base, agent_id, connectors)
            _notes(base, agent_id, sync)
    except (sqlite3.Error, ValueError, KeyError):
        log.exception("старите връзки не се прочетоха; файлът е запазен настрана")
    aside.mkdir(parents=True, exist_ok=True, mode=0o700)
    target = aside / f"{agent_id or 'main'}-{datetime.now(timezone.utc):%Y%m%d-%H%M%S}.sqlite"
    shutil.move(str(path), str(target))
    target.chmod(0o600)
    for rest in ("-wal", "-shm", "-journal"):
        Path(f"{path}{rest}").unlink(missing_ok=True)
    return True


def _rows(base: sqlite3.Connection, table: str) -> list[dict[str, Any]]:
    known = {row[0] for row in base.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
    return [dict(row) for row in base.execute(f'SELECT * FROM "{table}"')] if table in known else []


def _connections(base: sqlite3.Connection, agent_id: str | None, connectors: ConnectorStore) -> None:
    here = {row["provider"] for row in connectors.rows.find("agent_connectors", agent_id)}
    for row in _rows(base, "connectors"):
        provider, auth_type = str(row["provider"]), str(row["auth_type"])
        if provider == "gmail" and auth_type == "imap":
            provider, auth_type = "mail", "password"
        if provider not in here and row["status"] != "disconnected":
            try:
                connectors.take_over(agent_id, provider, auth_type, row["secret_ciphertext"], row["account_label"])
            except ValueError:
                log.warning("стара връзка не се прехвърли: %s", provider)


def _notes(base: sqlite3.Connection, agent_id: str | None, sync: SyncEngine) -> None:
    """Only what was written here. The rest comes again from the service it belongs to, and never goes to another."""
    from_outside = {row["local_id"] for row in _rows(base, "sync_links")}
    for row in _rows(base, "local_records"):
        if row["id"] not in from_outside and str(row["kind"]) in {"note", "local"}:
            try:
                sync.put_local(agent_id, row["title"], row["body"], "note")
            except ValueError:
                log.warning("стара бележка не се прехвърли")

