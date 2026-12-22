"""#62 Local plugin registry and JSON-RPC 2.0 MCP client. Per-agent, SSRF-guarded, no third-party hubs."""

from __future__ import annotations

import json
import os
import sqlite3
import subprocess
import sys
import threading
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx

from core.config import Settings
from core.tools.ssrf import SSRFError, assert_safe_url

KINDS = ("python", "http", "mcp-stdio", "mcp-http")
DEFAULT_TIMEOUT = 12
SCHEMA = """
CREATE TABLE IF NOT EXISTS plugins (
    plugin_id TEXT PRIMARY KEY,
    agent_id TEXT,
    name TEXT NOT NULL,
    kind TEXT NOT NULL,
    enabled INTEGER NOT NULL DEFAULT 1,
    manifest_json TEXT NOT NULL,
    tools_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS plugin_calls (
    id TEXT PRIMARY KEY,
    agent_id TEXT,
    plugin_id TEXT NOT NULL,
    tool_name TEXT NOT NULL,
    ok INTEGER NOT NULL,
    preview TEXT,
    created_at TEXT NOT NULL
);
"""


class PluginError(ValueError):
    pass


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def builtin_plugins_dir() -> Path:
    return Path(__file__).resolve().parents[1] / "plugins"


def load_manifest(path: Path) -> dict[str, Any]:
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise PluginError("манифестът трябва да е JSON обект")
    plugin_id = str(data.get("id") or "").strip()
    kind = str(data.get("kind") or "").strip()
    if not plugin_id or kind not in KINDS:
        raise PluginError("манифестът няма валидни id и kind")
    data["id"] = plugin_id
    data["kind"] = kind
    data["name"] = str(data.get("name") or plugin_id)
    data["permissions"] = [str(item) for item in (data.get("permissions") or [])]
    data["tools"] = list(data.get("tools") or [])
    return data


class PluginStore:
    """SQLite registry in the agent workspace. Isolated agents never share a file."""

    def __init__(
        self,
        settings: Settings,
        workspace_for: Callable[[str | None], Path],
        permissions: Any | None = None,
        http_transport: Any | None = None,
        timeout: int = DEFAULT_TIMEOUT,
    ) -> None:
        self.settings = settings
        self.workspace_for = workspace_for
        self.permissions = permissions
        self.http_transport = http_transport
        self.timeout = timeout
        self._lock = threading.Lock()

    def _root(self, agent_id: str | None) -> Path:
        root = Path(self.workspace_for(agent_id))
        root.mkdir(parents=True, exist_ok=True)
        (root / "plugins").mkdir(parents=True, exist_ok=True)
        return root

    def _db(self, agent_id: str | None) -> sqlite3.Connection:
        conn = sqlite3.connect(self._root(agent_id) / "integrations.sqlite")
        conn.row_factory = sqlite3.Row
        conn.executescript(SCHEMA)
        return conn

    def catalog(self) -> list[dict[str, Any]]:
        rows = []
        folder = builtin_plugins_dir()
        if not folder.is_dir():
            return rows
        for manifest in sorted(folder.glob("*/manifest.json")):
            try:
                data = load_manifest(manifest)
            except (OSError, json.JSONDecodeError, PluginError):
                continue
            rows.append(
                {
                    "id": data["id"],
                    "name": data["name"],
                    "kind": data["kind"],
                    "version": data.get("version") or "1.0.0",
                    "tools": data.get("tools") or [],
                    "builtin": True,
                }
            )
        return rows

    def list_plugins(self, agent_id: str | None) -> list[dict[str, Any]]:
        with self._db(agent_id) as conn:
            rows = conn.execute(
                "SELECT plugin_id, agent_id, name, kind, enabled, manifest_json, tools_json, created_at, updated_at "
                "FROM plugins ORDER BY name"
            ).fetchall()
        return [self._public(dict(row)) for row in rows]

    def get(self, agent_id: str | None, plugin_id: str) -> dict[str, Any] | None:
        with self._db(agent_id) as conn:
            row = conn.execute("SELECT * FROM plugins WHERE plugin_id = ?", (plugin_id,)).fetchone()
        return self._public(dict(row)) if row else None

    def install(
        self,
        agent_id: str | None,
        plugin_id: str | None = None,
        manifest: dict[str, Any] | None = None,
        source_dir: str | None = None,
    ) -> dict[str, Any]:
        data, folder = self._resolve_source(plugin_id, manifest, source_dir)
        self._guard_manifest(data)
        target = self._root(agent_id) / "plugins" / data["id"]
        target.mkdir(parents=True, exist_ok=True)
        if folder is not None:
            self._copy_plugin(folder, target)
        (target / "manifest.json").write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        tools = data.get("tools") or []
        now = _now()
        with self._lock, self._db(agent_id) as conn:
            conn.execute(
                """
                INSERT INTO plugins (plugin_id, agent_id, name, kind, enabled, manifest_json, tools_json, created_at, updated_at)
                VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?)
                ON CONFLICT(plugin_id) DO UPDATE SET
                    name = excluded.name,
                    kind = excluded.kind,
                    enabled = 1,
                    manifest_json = excluded.manifest_json,
                    tools_json = excluded.tools_json,
                    updated_at = excluded.updated_at
                """,
                (
                    data["id"],
                    str(agent_id) if agent_id else None,
                    data["name"],
                    data["kind"],
                    json.dumps(data, ensure_ascii=False),
                    json.dumps(tools, ensure_ascii=False),
                    now,
                    now,
                ),
            )
            conn.commit()
        discovered = self.discover(agent_id, data["id"])
        return discovered

    def set_enabled(self, agent_id: str | None, plugin_id: str, enabled: bool) -> dict[str, Any]:
        row = self.get(agent_id, plugin_id)
        if not row:
            raise PluginError("плъгинът не е намерен")
        with self._lock, self._db(agent_id) as conn:
            conn.execute(
                "UPDATE plugins SET enabled = ?, updated_at = ? WHERE plugin_id = ?",
                (1 if enabled else 0, _now(), plugin_id),
            )
            conn.commit()
        updated = self.get(agent_id, plugin_id)
        assert updated is not None
        return updated

    def uninstall(self, agent_id: str | None, plugin_id: str) -> dict[str, Any]:
        row = self.get(agent_id, plugin_id)
        if not row:
            raise PluginError("плъгинът не е намерен")
        folder = self._root(agent_id) / "plugins" / plugin_id
        if folder.is_dir():
            for child in sorted(folder.rglob("*"), reverse=True):
                if child.is_file():
                    child.unlink()
                elif child.is_dir():
                    child.rmdir()
            folder.rmdir()
        with self._lock, self._db(agent_id) as conn:
            conn.execute("DELETE FROM plugins WHERE plugin_id = ?", (plugin_id,))
            conn.commit()
        return {"ok": True, "uninstalled": plugin_id}

    def discover(self, agent_id: str | None, plugin_id: str) -> dict[str, Any]:
        row = self._require(agent_id, plugin_id)
        manifest = json.loads(row["manifest_json"])
        tools = list(manifest.get("tools") or [])
        if manifest["kind"] in {"mcp-stdio", "mcp-http"}:
            tools = self._mcp_list_tools(agent_id, manifest)
        elif manifest["kind"] == "python":
            tools = self._python_list_tools(agent_id, manifest) or tools
        with self._lock, self._db(agent_id) as conn:
            conn.execute(
                "UPDATE plugins SET tools_json = ?, updated_at = ? WHERE plugin_id = ?",
                (json.dumps(tools, ensure_ascii=False), _now(), plugin_id),
            )
            conn.commit()
        public = self.get(agent_id, plugin_id)
        assert public is not None
        public["tools"] = tools
        return public

    def call(
        self,
        agent_id: str | None,
        plugin_id: str,
        tool_name: str,
        arguments: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        row = self._require(agent_id, plugin_id)
        if not row["enabled"]:
            raise PluginError("плъгинът е изключен")
        manifest = json.loads(row["manifest_json"])
        self._check_tool_permission(agent_id, plugin_id, tool_name, manifest)
        args = arguments if isinstance(arguments, dict) else {}
        kind = manifest["kind"]
        if kind == "python":
            result = self._python_call(agent_id, manifest, tool_name, args)
        elif kind == "http":
            result = self._http_call(manifest, tool_name, args)
        elif kind in {"mcp-stdio", "mcp-http"}:
            result = self._mcp_call(agent_id, manifest, tool_name, args)
        else:
            raise PluginError("непознат вид плъгин")
        preview = json.dumps(result, ensure_ascii=False, default=str)[:500]
        with self._lock, self._db(agent_id) as conn:
            conn.execute(
                "INSERT INTO plugin_calls (id, agent_id, plugin_id, tool_name, ok, preview, created_at) VALUES (?, ?, ?, ?, 1, ?, ?)",
                (str(uuid4()), str(agent_id) if agent_id else None, plugin_id, tool_name, preview, _now()),
            )
            conn.commit()
        return {"ok": True, "plugin_id": plugin_id, "tool": tool_name, "result": result}

    def dispatch(self, args: dict[str, Any], agent_id: str | None) -> dict[str, Any]:
        action = str(args.get("action") or "list")
        if action == "list":
            return {"plugins": self.list_plugins(agent_id), "catalog": self.catalog()}
        if action == "install":
            return self.install(agent_id, args.get("plugin_id"), args.get("manifest"), args.get("source_dir"))
        plugin_id = str(args.get("plugin_id") or "")
        if action == "enable":
            return self.set_enabled(agent_id, plugin_id, True)
        if action == "disable":
            return self.set_enabled(agent_id, plugin_id, False)
        if action == "uninstall":
            return self.uninstall(agent_id, plugin_id)
        if action == "discover":
            return self.discover(agent_id, plugin_id)
        if action == "call":
            return self.call(agent_id, plugin_id, str(args.get("tool") or ""), args.get("arguments") or {})
        raise PluginError(f"непознато действие: {action}")

    def _require(self, agent_id: str | None, plugin_id: str) -> dict[str, Any]:
        with self._db(agent_id) as conn:
            row = conn.execute("SELECT * FROM plugins WHERE plugin_id = ?", (plugin_id,)).fetchone()
        if not row:
            raise PluginError("плъгинът не е намерен")
        data = dict(row)
        if agent_id and data.get("agent_id") and str(data["agent_id"]) != str(agent_id):
            raise PluginError("плъгинът не е намерен")
        return data

    def _public(self, row: dict[str, Any]) -> dict[str, Any]:
        tools = row.get("tools_json") or "[]"
        if isinstance(tools, str):
            try:
                tools = json.loads(tools)
            except json.JSONDecodeError:
                tools = []
        return {
            "id": row["plugin_id"],
            "plugin_id": row["plugin_id"],
            "agent_id": row.get("agent_id"),
            "name": row["name"],
            "kind": row["kind"],
            "enabled": bool(row["enabled"]),
            "tools": tools,
            "created_at": row.get("created_at"),
            "updated_at": row.get("updated_at"),
        }

    def _resolve_source(
        self,
        plugin_id: str | None,
        manifest: dict[str, Any] | None,
        source_dir: str | None,
    ) -> tuple[dict[str, Any], Path | None]:
        if source_dir:
            folder = Path(source_dir).resolve()
            allowed = builtin_plugins_dir().resolve()
            if allowed not in folder.parents and folder != allowed:
                raise PluginError("инсталация е позволена само от локалния каталог на Onyx")
            data = load_manifest(folder / "manifest.json")
            return data, folder
        if plugin_id:
            folder = builtin_plugins_dir() / plugin_id
            if (folder / "manifest.json").is_file():
                return load_manifest(folder / "manifest.json"), folder
        if isinstance(manifest, dict):
            data = dict(manifest)
            data["id"] = str(data.get("id") or plugin_id or "").strip()
            data["kind"] = str(data.get("kind") or "").strip()
            if data["kind"] not in KINDS or not data["id"]:
                raise PluginError("манифестът няма валидни id и kind")
            data["name"] = str(data.get("name") or data["id"])
            return data, None
        raise PluginError("липсва плъгин за инсталация")

    def _guard_manifest(self, manifest: dict[str, Any]) -> None:
        kind = manifest["kind"]
        if kind in {"http", "mcp-http"}:
            url = str(manifest.get("url") or "")
            try:
                assert_safe_url(url)
            except SSRFError as exc:
                raise PluginError(str(exc)) from exc
        if kind == "mcp-stdio":
            command = manifest.get("command") or []
            if not isinstance(command, list) or not command:
                raise PluginError("MCP stdio изисква command")
            binary = Path(str(command[0])).name
            if binary not in {"python", "python3", Path(sys.executable).name}:
                raise PluginError("MCP stdio пуска само локален Python")
            for part in command[1:]:
                text = str(part)
                if text.startswith("-"):
                    continue
                if ".." in text or text.startswith("/") or text.startswith("\\"):
                    raise PluginError("пътят към MCP сървъра трябва да е в папката на плъгина")

    def _copy_plugin(self, source: Path, target: Path) -> None:
        for item in source.iterdir():
            dest = target / item.name
            if item.is_file():
                dest.write_bytes(item.read_bytes())

    def _plugin_dir(self, agent_id: str | None, plugin_id: str) -> Path:
        folder = (self._root(agent_id) / "plugins" / plugin_id).resolve()
        root = (self._root(agent_id) / "plugins").resolve()
        if root not in folder.parents and folder != root:
            raise PluginError("невалидна папка на плъгин")
        return folder

    def _check_tool_permission(
        self,
        agent_id: str | None,
        plugin_id: str,
        tool_name: str,
        manifest: dict[str, Any],
    ) -> None:
        allowed = set(manifest.get("permissions") or [])
        declared = {str(item.get("name")) for item in (manifest.get("tools") or []) if isinstance(item, dict)}
        if allowed and tool_name not in allowed and tool_name not in declared:
            raise PluginError("инструментът не е в правата на плъгина")
        if self.permissions is None:
            return
        policy = self.permissions.get_policy("manage_plugins", agent_id)
        if policy == "blocked":
            raise PluginError("управлението на плъгини е блокирано")
        scoped = self.permissions.get_policy(f"plugin:{plugin_id}:{tool_name}", agent_id)
        if scoped == "blocked":
            raise PluginError("инструментът на плъгина е блокиран")

    def _python_list_tools(self, agent_id: str | None, manifest: dict[str, Any]) -> list[dict[str, Any]]:
        payload = self._run_python(agent_id, manifest, "list", "", {})
        tools = payload.get("tools") if isinstance(payload, dict) else None
        return list(tools or [])

    def _python_call(
        self,
        agent_id: str | None,
        manifest: dict[str, Any],
        tool_name: str,
        arguments: dict[str, Any],
    ) -> dict[str, Any]:
        return self._run_python(agent_id, manifest, "call", tool_name, arguments)

    def _run_python(
        self,
        agent_id: str | None,
        manifest: dict[str, Any],
        action: str,
        tool_name: str,
        arguments: dict[str, Any],
    ) -> dict[str, Any]:
        folder = self._plugin_dir(agent_id, manifest["id"])
        entry = folder / str(manifest.get("entry") or "plugin.py")
        if not entry.is_file():
            builtin = builtin_plugins_dir() / manifest["id"] / str(manifest.get("entry") or "plugin.py")
            if builtin.is_file():
                entry = builtin
                folder = builtin.parent
            else:
                raise PluginError("липсва Python вход на плъгина")
        runner = (
            "import json,sys,importlib.util;"
            "spec=importlib.util.spec_from_file_location('onyx_plugin', sys.argv[1]);"
            "mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod);"
            "action=sys.argv[2];"
            "print(json.dumps({'tools': mod.list_tools()} if action=='list' else "
            "mod.call_tool(sys.argv[3], json.loads(sys.argv[4])), ensure_ascii=False))"
        )
        try:
            completed = subprocess.run(
                [sys.executable, "-c", runner, str(entry), action, tool_name, json.dumps(arguments, ensure_ascii=False)],
                cwd=str(folder),
                capture_output=True,
                text=True,
                timeout=self.timeout,
                env={**os.environ, "PYTHONPATH": str(folder), "ONYX_PLUGIN_ID": manifest["id"]},
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise PluginError("плъгинът надхвърли времето") from exc
        if completed.returncode != 0:
            raise PluginError((completed.stderr or completed.stdout or "плъгинът върна грешка")[-400:])
        try:
            data = json.loads(completed.stdout.strip().splitlines()[-1])
        except (json.JSONDecodeError, IndexError) as exc:
            raise PluginError("плъгинът върна невалиден JSON") from exc
        return data if isinstance(data, dict) else {"result": data}

    def _http_call(self, manifest: dict[str, Any], tool_name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        url = str(manifest.get("url") or "")
        assert_safe_url(url)
        body = {"tool": tool_name, "arguments": arguments}
        response = self._http("POST", url, json_body=body)
        return response if isinstance(response, dict) else {"result": response}

    def _mcp_list_tools(self, agent_id: str | None, manifest: dict[str, Any]) -> list[dict[str, Any]]:
        client = McpClient(self, agent_id, manifest)
        try:
            client.initialize()
            return client.list_tools()
        finally:
            client.close()

    def _mcp_call(
        self,
        agent_id: str | None,
        manifest: dict[str, Any],
        tool_name: str,
        arguments: dict[str, Any],
    ) -> dict[str, Any]:
        client = McpClient(self, agent_id, manifest)
        try:
            client.initialize()
            return client.call_tool(tool_name, arguments)
        finally:
            client.close()

    def _http(self, method: str, url: str, json_body: dict[str, Any] | None = None) -> Any:
        if self.http_transport is not None:
            return self.http_transport(method, url, json_body)
        with httpx.Client(timeout=self.timeout, follow_redirects=False) as client:
            response = client.request(method, url, json=json_body, headers={"Accept": "application/json, text/event-stream"})
            response.raise_for_status()
            ctype = response.headers.get("content-type", "")
            if "text/event-stream" in ctype:
                return _parse_sse(response.text)
            if not response.content:
                return {}
            return response.json()


class McpClient:
    """JSON-RPC 2.0 MCP client for stdio and HTTP/SSE."""

    def __init__(self, store: PluginStore, agent_id: str | None, manifest: dict[str, Any]) -> None:
        self.store = store
        self.agent_id = agent_id
        self.manifest = manifest
        self._proc: subprocess.Popen[str] | None = None
        self._next_id = 1

    def initialize(self) -> dict[str, Any]:
        result = self.request(
            "initialize",
            {
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": {"name": "onyx-7.3", "version": "7.3"},
            },
        )
        self.notify("notifications/initialized", {})
        return result if isinstance(result, dict) else {}

    def list_tools(self) -> list[dict[str, Any]]:
        result = self.request("tools/list", {})
        tools = (result or {}).get("tools") if isinstance(result, dict) else []
        return list(tools or [])

    def call_tool(self, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        result = self.request("tools/call", {"name": name, "arguments": arguments})
        return result if isinstance(result, dict) else {"result": result}

    def request(self, method: str, params: dict[str, Any]) -> Any:
        msg_id = self._next_id
        self._next_id += 1
        payload = {"jsonrpc": "2.0", "id": msg_id, "method": method, "params": params}
        message = self._roundtrip(payload)
        if message.get("error"):
            raise PluginError(str(message["error"]))
        return message.get("result")

    def notify(self, method: str, params: dict[str, Any]) -> None:
        payload = {"jsonrpc": "2.0", "method": method, "params": params}
        if self.manifest["kind"] == "mcp-stdio":
            proc = self._ensure_proc()
            assert proc.stdin is not None
            proc.stdin.write(json.dumps(payload, ensure_ascii=False) + "\n")
            proc.stdin.flush()

    def close(self) -> None:
        if self._proc is None:
            return
        with_suppress_kill(self._proc)
        self._proc = None

    def _roundtrip(self, payload: dict[str, Any]) -> dict[str, Any]:
        if self.manifest["kind"] == "mcp-http":
            url = str(self.manifest.get("url") or "")
            assert_safe_url(url)
            data = self.store._http("POST", url, json_body=payload)
            if isinstance(data, dict) and data.get("jsonrpc") == "2.0":
                return data
            if isinstance(data, dict) and "result" in data:
                return {"jsonrpc": "2.0", "id": payload["id"], "result": data["result"]}
            raise PluginError("MCP HTTP върна неочакван отговор")
        proc = self._ensure_proc()
        assert proc.stdin is not None and proc.stdout is not None
        proc.stdin.write(json.dumps(payload, ensure_ascii=False) + "\n")
        proc.stdin.flush()
        line = proc.stdout.readline()
        if not line:
            err = proc.stderr.read() if proc.stderr else ""
            raise PluginError(f"MCP stdio спря: {err[-300:]}")
        try:
            message = json.loads(line)
        except json.JSONDecodeError as exc:
            raise PluginError("MCP stdio върна невалиден JSON") from exc
        if not isinstance(message, dict):
            raise PluginError("MCP stdio върна неочакван отговор")
        return message

    def _ensure_proc(self) -> subprocess.Popen[str]:
        if self._proc is not None:
            return self._proc
        folder = self.store._plugin_dir(self.agent_id, self.manifest["id"])
        command = [str(part) for part in (self.manifest.get("command") or ["python3", "server.py"])]
        resolved = []
        for index, part in enumerate(command):
            if index == 0:
                resolved.append(sys.executable if Path(part).name in {"python", "python3"} else part)
                continue
            candidate = (folder / part).resolve()
            if candidate.is_file() and folder in candidate.parents:
                resolved.append(str(candidate))
            else:
                resolved.append(part)
        self._proc = subprocess.Popen(
            resolved,
            cwd=str(folder),
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )
        return self._proc


def with_suppress_kill(proc: subprocess.Popen[str]) -> None:
    try:
        if proc.stdin:
            proc.stdin.close()
        proc.terminate()
        proc.wait(timeout=2)
    except Exception:
        proc.kill()


def _parse_sse(text: str) -> dict[str, Any]:
    last: dict[str, Any] = {}
    for line in text.splitlines():
        if not line.startswith("data:"):
            continue
        blob = line[5:].strip()
        if not blob or blob == "[DONE]":
            continue
        try:
            parsed = json.loads(blob)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict):
            last = parsed
    return last
