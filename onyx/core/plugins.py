"""#62 Plugins: small specialised functions, each run in a sandbox or at a public address, never on the server itself."""

from __future__ import annotations

import csv
import io
import json
import re
import shutil
import threading
import time
import zipfile
from collections.abc import Callable
from contextlib import suppress
from pathlib import Path, PurePosixPath
from typing import Any
from uuid import uuid4

import httpx

from core.config import Settings
from core.integration_rows import IntegrationRows
from core.permissions import POLICIES, risky_arguments
from core.plugin_sandbox import NOT_READY, SandboxError, runner_for
from core.textmatch import stems, without_orders
from core.tools.documents import DocumentError, read_document, resolve_inside
from core.tools.ssrf import SSRFError, assert_safe_url

KINDS = ("python", "http", "mcp-stdio", "mcp-http")
CODE_KINDS = {"python", "mcp-stdio"}
DEFAULT_TIMEOUT = 12
PLUGIN_ID = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
_SCRIPT = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_-]{0,60}\.py")
_TOOL = re.compile(r"[A-Za-z0-9_-]{1,64}")
# Думи от всеки разговор за имоти: по тях не личи, че въпросът е за точно това разширение.
_COMMON = stems("имот апартамент къща цена евро лева сума номер файл проверка казва питай човека измисляй")
_PART = re.compile(r"[\w.() -]{1,80}")
UPLOAD_TYPES = {".py", ".json", ".txt", ".md", ".csv"}
MAX_FILES, MAX_FILE, MAX_TOTAL = 100, 1_000_000, 5_000_000
MAX_TOOLS, PROMPT_TOOLS = 20, 12

# Нашият код, който зарежда разширението вътре в контейнера. Заявката идва на един ред, отговорът също е един ред.
HARNESS = (
    "import sys,json,os,importlib.util,traceback\n"
    "out=os.fdopen(os.dup(1),'w',encoding='utf-8');os.dup2(2,1)\n"
    "job=json.loads(sys.stdin.readline());sys.path.insert(0,os.getcwd())\n"
    "spec=importlib.util.spec_from_file_location('onyx_plugin',job['entry']);mod=importlib.util.module_from_spec(spec)\n"
    "try:\n"
    "    spec.loader.exec_module(mod)\n"
    "    tools=getattr(mod,'list_tools',None)\n"
    "    result=(tools() if tools else None) if job['action']=='list' else mod.call_tool(job['tool'],job['arguments'])\n"
    "    answer={'result':result}\n"
    "except Exception as error:\n"
    "    line=error.lineno if isinstance(error,SyntaxError) else traceback.extract_tb(error.__traceback__)[-1].lineno\n"
    "    answer={'error':str(error) if type(error) is ValueError else '','line':line}\n"
    "out.write(json.dumps(answer,ensure_ascii=False,default=str)+chr(10));out.flush()\n"
)
# Сървър на разширение: пуска се като програма, а съседните му файлове могат да се внасят.
SERVER = "import sys,os,runpy;sys.path.insert(0,os.getcwd());runpy.run_path('{entry}',run_name='__main__')"


class PluginError(ValueError):
    pass


def builtin_plugins_dir() -> Path:
    return Path(__file__).resolve().parents[1] / "plugins"


def plugin_id_of(value: Any) -> str:
    plugin_id = str(value or "").strip()
    if not PLUGIN_ID.fullmatch(plugin_id):
        raise PluginError("името на разширението може да има само малки латински букви, цифри и тире")
    return plugin_id


def read_manifest(data: Any, folder: Path | None = None) -> dict[str, Any]:
    """The manifest with only the fields we know, checked. Code must be one script that is really in the folder."""
    if not isinstance(data, dict):
        raise PluginError("описанието на разширението не може да се прочете")
    kind = str(data.get("kind") or "").strip()
    if kind not in KINDS:
        raise PluginError("разширението е от непознат вид")
    plugin_id = plugin_id_of(data.get("id"))
    manifest: dict[str, Any] = {
        "id": plugin_id,
        "kind": kind,
        "name": _line(data.get("name"), 80) or plugin_id,
        "description": _line(data.get("description"), 300),
        "version": _line(data.get("version"), 20) or "1.0.0",
        "tools": read_tools(data.get("tools")),
    }
    if kind in CODE_KINDS:
        manifest["entry"] = _script(data, folder)
        manifest["network"] = bool(data.get("network"))
    else:
        url = str(data.get("url") or "").strip()
        try:
            assert_safe_url(url)
        except SSRFError as exc:
            raise PluginError(f"адресът на разширението не е позволен: {exc}") from exc
        manifest.update(url=url, network=True)
    return manifest


def _script(data: dict[str, Any], folder: Path | None) -> str:
    command = data.get("command")
    if command is not None:
        # Старият запис ["python3", "server.py"]. Ключове на интерпретатора като -c пускат какъв да е код.
        if not isinstance(command, list) or len(command) != 2 or str(command[0]) not in {"python", "python3"}:
            raise PluginError("разширението може да пуска само един свой файл, без допълнителни ключове")
        entry = str(command[1])
    else:
        entry = str(data.get("entry") or ("plugin.py" if data["kind"] == "python" else "server.py"))
    if not _SCRIPT.fullmatch(entry):
        raise PluginError("файлът, който разширението пуска, трябва да е в собствената му папка")
    if folder is None or not (folder / entry).is_file() or (folder / entry).is_symlink():
        raise PluginError("разширение с код се добавя само от каталога или като качен архив, а не с описание")
    return entry


def read_tools(rows: Any) -> list[dict[str, Any]]:
    """The functions of a plugin. Their texts go to the model, so orders in them are taken out."""
    tools = []
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict) or not _TOOL.fullmatch(str(row.get("name") or "")):
            continue
        schema = row.get("parameters") or row.get("inputSchema") or {}
        properties = schema.get("properties") if isinstance(schema, dict) else {}
        required = schema.get("required") if isinstance(schema, dict) else []
        names = [name for name in (properties or {}) if _TOOL.fullmatch(str(name))][:12]
        tools.append(
            {
                "name": str(row["name"]),
                "label": _line(row.get("label"), 80),
                "description": _line(row.get("description"), 300),
                "parameters": {
                    name: {
                        key: _line(value, 200)
                        for key, value in (properties[name] if isinstance(properties[name], dict) else {}).items()
                        if key in {"type", "description", "format", "label"} and isinstance(value, str)
                    }
                    for name in names
                },
                "required": [name for name in (required if isinstance(required, list) else []) if name in names],
            }
        )
    return tools[:MAX_TOOLS]


def _line(value: Any, limit: int) -> str:
    return without_orders(" ".join(str(value or "").split()))[:limit].strip()


class PluginStore:
    """Which agent has which plugin. The rows are in Postgres, uploaded files in a folder no agent can open."""

    def __init__(
        self,
        settings: Settings,
        rows: IntegrationRows,
        settings_for: Callable[[str | None], Settings],
        permissions: Any | None = None,
        runner: Any | None = None,
        http_transport: Any | None = None,
        timeout: float = DEFAULT_TIMEOUT,
    ) -> None:
        self.settings = settings
        self.rows = rows
        self.settings_for = settings_for
        self.permissions = permissions
        self.runner = runner or runner_for(settings)
        self.http_transport = http_transport
        self.timeout = timeout
        # Машината е малка: най-много две разширения едновременно.
        self._turns = threading.Semaphore(2)

    # ------------------------------------------------------------------ what there is

    def catalog(self) -> list[dict[str, Any]]:
        found = []
        for path in sorted(builtin_plugins_dir().glob("*/manifest.json")):
            with suppress(OSError, ValueError):
                manifest = read_manifest(json.loads(path.read_text(encoding="utf-8")), path.parent)
                found.append({**_card(manifest), "builtin": True})
        return found

    def list_plugins(self, agent_id: str | None) -> list[dict[str, Any]]:
        return [self._public(row) for row in self.rows.find("agent_plugins", agent_id, order="name", newest=False)]

    def get(self, agent_id: str | None, plugin_id: str) -> dict[str, Any] | None:
        row = self.rows.one("agent_plugins", agent_id, plugin_id=str(plugin_id))
        return self._public(row) if row else None

    def _require(self, agent_id: str | None, plugin_id: str) -> dict[str, Any]:
        row = self.rows.one("agent_plugins", agent_id, plugin_id=str(plugin_id))
        if not row:
            raise PluginError("няма такова разширение при този агент")
        return row

    def _public(self, row: dict[str, Any]) -> dict[str, Any]:
        manifest = {**row["manifest_json"], "tools": row.get("tools_json") or []}
        tools = [
            {**tool, "policy": self.policy(row["agent_id"], row["plugin_id"], tool["name"], row), "policy_name": policy_name(row["plugin_id"], tool["name"])}
            for tool in manifest["tools"]
        ]
        return {
            **_card(manifest),
            "plugin_id": row["plugin_id"],
            "tools": tools,
            "enabled": bool(row["enabled"]),
            "source": row.get("source") or "catalog",
            "updated_at": row.get("updated_at"),
        }

    # ------------------------------------------------------------------ files

    def _uploads(self, agent_id: str | None) -> Path:
        """Beside the workspace, not in it: no tool of any agent can read or change the code of a plugin."""
        owner = re.sub(r"[^A-Za-z0-9_-]", "", self.rows.owner(agent_id) or "main")
        return Path(f"{self.settings.onyx_workspace_dir}-agents") / ".plugins" / owner

    def _plugin_dir(self, agent_id: str | None, plugin_id: str, source: str) -> Path:
        root = (builtin_plugins_dir() if source == "catalog" else self._uploads(agent_id)).resolve()
        folder = (root / plugin_id_of(plugin_id)).resolve()
        if folder.parent != root:
            raise PluginError("папката на разширението не е на мястото си")
        return folder

    def review_upload(self, agent_id: str | None, files: dict[str, bytes]) -> dict[str, Any]:
        """Put the uploaded files aside and say what they are and what they ask for. Nothing runs yet."""
        clean = _checked_files(_unpacked(files))
        incoming = self._uploads(agent_id) / ".incoming"
        shutil.rmtree(incoming, ignore_errors=True)
        token = uuid4().hex
        folder = incoming / token
        for name, content in clean.items():
            target = folder / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
        try:
            manifest = read_manifest(_json(clean.get("manifest.json")), folder)
            if (builtin_plugins_dir() / manifest["id"]).is_dir():
                raise PluginError("вече има наше разширение с това име; смени името в описанието")
        except PluginError:
            shutil.rmtree(incoming, ignore_errors=True)
            raise
        for path in [folder, *folder.rglob("*")]:
            path.chmod(0o755 if path.is_dir() else 0o644)
        return {
            **_card(manifest),
            "upload_id": token,
            "replaces": self.get(agent_id, manifest["id"]) is not None,
            "files": [{"name": name, "size": len(content)} for name, content in sorted(clean.items())],
        }

    # ------------------------------------------------------------------ install

    def install(
        self,
        agent_id: str | None,
        plugin_id: str | None = None,
        manifest: dict[str, Any] | None = None,
        upload_id: str | None = None,
    ) -> dict[str, Any]:
        """From our catalogue, from an upload the owner has reviewed, or a public address. Never code sent as text."""
        if upload_id:
            data, source = self._take_upload(agent_id, upload_id), "upload"
        elif plugin_id:
            folder = builtin_plugins_dir() / plugin_id_of(plugin_id)
            if not (folder / "manifest.json").is_file():
                raise PluginError("в каталога няма такова разширение")
            data, source = read_manifest(_json((folder / "manifest.json").read_bytes()), folder), "catalog"
        elif isinstance(manifest, dict):
            data, source = read_manifest(manifest), "address"
        else:
            raise PluginError("избери разширение от каталога или качи архив")
        self.rows.put(
            "agent_plugins",
            agent_id,
            plugin_id=data["id"],
            name=data["name"],
            kind=data["kind"],
            enabled=True,
            source=source,
            manifest_json=data,
            tools_json=data["tools"],
        )
        try:
            return self.discover(agent_id, data["id"])
        except (PluginError, SandboxError) as exc:
            if data["tools"] and str(exc) == NOT_READY:
                return {**(self.get(agent_id, data["id"]) or {}), "warning": NOT_READY}
            self.uninstall(agent_id, data["id"])
            raise PluginError(str(exc)) from exc

    def _take_upload(self, agent_id: str | None, upload_id: str) -> dict[str, Any]:
        folder = self._uploads(agent_id) / ".incoming" / re.sub(r"[^0-9a-f]", "", str(upload_id))
        if not re.fullmatch(r"[0-9a-f]{32}", str(upload_id)) or not folder.is_dir():
            raise PluginError("каченото вече го няма; качи архива отново")
        data = read_manifest(_json((folder / "manifest.json").read_bytes()), folder)
        target = self._plugin_dir(agent_id, data["id"], "upload")
        shutil.rmtree(target, ignore_errors=True)
        folder.rename(target)
        return data

    def set_enabled(self, agent_id: str | None, plugin_id: str, enabled: bool) -> dict[str, Any]:
        self._require(agent_id, plugin_id)
        return self._public(self.rows.change("agent_plugins", agent_id, {"plugin_id": plugin_id}, enabled=bool(enabled))[0])

    def uninstall(self, agent_id: str | None, plugin_id: str) -> dict[str, Any]:
        row = self._require(agent_id, plugin_id)
        if row.get("source") == "upload":
            shutil.rmtree(self._plugin_dir(agent_id, plugin_id, "upload"), ignore_errors=True)
        self.rows.drop("agent_plugins", agent_id, plugin_id=plugin_id)
        return {"ok": True, "uninstalled": plugin_id}

    def forget_agent(self, agent_id: str) -> None:
        shutil.rmtree(self._uploads(agent_id), ignore_errors=True)

    def discover(self, agent_id: str | None, plugin_id: str) -> dict[str, Any]:
        """Ask the plugin itself what it can do."""
        row = self._require(agent_id, plugin_id)
        manifest = row["manifest_json"]
        if manifest["kind"] == "http":
            tools = manifest["tools"]
        elif manifest["kind"] == "python":
            # Разширение само с описание в manifest.json и без своя list_tools() също е редовно.
            said = self._run_python(row, "list")
            tools = manifest["tools"] if said is None else read_tools(said)
        else:
            with self._client(row) as client:
                tools = read_tools(client.list_tools())
        declared = {tool["name"]: tool for tool in manifest["tools"]}
        tools = [{**tool, **{key: declared[tool["name"]][key] for key in ("label",) if tool["name"] in declared and not tool[key]}} for tool in tools]
        if not tools:
            raise PluginError("разширението не предлага нито една функция")
        return self._public(self.rows.change("agent_plugins", agent_id, {"plugin_id": plugin_id}, tools_json=tools)[0])

    # ------------------------------------------------------------------ rights

    def policy(self, agent_id: str | None, plugin_id: str, tool: str, row: dict[str, Any] | None = None) -> str:
        """The owner's choice for this function. Without one, work inside the sandbox runs and anything with a network asks."""
        row = row or self.rows.one("agent_plugins", agent_id, plugin_id=str(plugin_id))
        usual = "needs_approval" if not row or row["manifest_json"].get("network") else "always_allow"
        if self.permissions is None:
            return usual
        own = self.permissions.choice(policy_name(plugin_id, tool), agent_id) or usual
        whole = self.permissions.choice("manage_plugins", agent_id)
        return "blocked" if whole == "blocked" else own

    def judge(self, agent_id: str | None, args: dict[str, Any]) -> str:
        """The policy for one call, with a look at what is in it."""
        policy = self.policy(agent_id, str(args.get("plugin_id") or ""), str(args.get("tool") or ""))
        risky = risky_arguments("manage_plugins", args.get("arguments"))
        return max(policy, "needs_approval", key=POLICIES.index) if risky else policy

    def why(self, agent_id: str | None, args: dict[str, Any]) -> str:
        """Why this call waits: the choice of the owner, or that something leaves the server."""
        plugin_id = str(args.get("plugin_id") or "")
        if self.permissions is not None and self.permissions.choice(policy_name(plugin_id, str(args.get("tool") or "")), agent_id):
            return "настроено е да пита всеки път"
        row = self.rows.one("agent_plugins", agent_id, plugin_id=plugin_id)
        return "разширението ползва интернет" if row and row["manifest_json"].get("network") else "действието е по-рисково"

    # ------------------------------------------------------------------ calls

    def tool_of(self, agent_id: str | None, plugin_id: str, tool_name: str) -> dict[str, Any]:
        """Is there such a function at all. Asked before the person is made to approve something that does not exist."""
        row = self._require(agent_id, plugin_id)
        if not row["enabled"]:
            raise PluginError("разширението е изключено")
        tool = next((item for item in row["tools_json"] if item["name"] == tool_name), None)
        if tool is None:
            raise PluginError("разширението няма такава функция")
        return tool

    def call(self, agent_id: str | None, plugin_id: str, tool_name: str, arguments: dict[str, Any] | None = None) -> dict[str, Any]:
        row = self._require(agent_id, plugin_id)
        tool = self.tool_of(agent_id, plugin_id, tool_name)
        if self.policy(agent_id, plugin_id, tool_name, row) == "blocked":
            raise PluginError("тази функция е спряна от теб в правата на агента")
        args = self._arguments(agent_id, tool, arguments if isinstance(arguments, dict) else {})
        ok = False
        try:
            result = self._call(row, tool_name, args)
            ok = True
        except SandboxError as exc:
            raise PluginError(str(exc)) from exc
        finally:
            self.rows.add("agent_plugin_calls", agent_id, plugin_id=plugin_id, tool_name=tool_name, ok=ok)
        return {"ok": True, "plugin": row["name"], "tool": tool.get("label") or tool_name, "result": result}

    def _call(self, row: dict[str, Any], tool_name: str, args: dict[str, Any]) -> dict[str, Any]:
        manifest = row["manifest_json"]
        if manifest["kind"] == "python":
            result = self._run_python(row, "call", tool_name, args)
        elif manifest["kind"] == "http":
            result, _headers = self._http("POST", manifest["url"], {"tool": tool_name, "arguments": args})
        else:
            with self._client(row) as client:
                result = _mcp_result(client.call_tool(tool_name, args))
        return result if isinstance(result, dict) else {"result": result}

    def _arguments(self, agent_id: str | None, tool: dict[str, Any], given: dict[str, Any]) -> dict[str, Any]:
        """Only known arguments, all required ones, and the content of a file in place of its name."""
        known = tool["parameters"]
        missing = [known[name].get("label") or known[name].get("description") or name for name in tool["required"] if given.get(name) in (None, "")]
        if missing:
            raise PluginError(f"за това ми трябва още: {', '.join(missing)}")
        args = {name: value for name, value in given.items() if name in known}
        for name, value in args.items():
            if known[name].get("format") == "file":
                args[name] = self._file(agent_id, str(value))
        return args

    def _file(self, agent_id: str | None, name: str) -> dict[str, Any]:
        """The plugin has no access to files. Onyx reads the one that was named, from the agent's own folder."""
        settings = self.settings_for(agent_id)
        try:
            if name.lower().endswith(".csv"):
                path = resolve_inside(settings.onyx_workspace_dir, name)
                if not path.is_file():
                    raise PluginError(f"не намирам файла „{path.name}“ при този агент")
                return {"name": path.name, "rows": _csv_rows(path.read_bytes()[:MAX_TOTAL])}
            found = read_document(settings, name)
        except DocumentError as exc:
            raise PluginError(str(exc)) from exc
        rows = found.get("rows") or next(iter((found.get("sheets") or {}).values()), None)
        if not rows:
            return {"name": Path(name).name, "text": found.get("text") or ""}
        return {"name": Path(name).name, "rows": [["" if cell is None else str(cell) for cell in row] for row in rows[:5000]]}

    # ------------------------------------------------------------------ kinds

    def _run_python(self, row: dict[str, Any], action: str, tool: str = "", args: dict[str, Any] | None = None) -> Any:
        manifest = row["manifest_json"]
        folder = self._plugin_dir(row["agent_id"], manifest["id"], row.get("source") or "catalog")
        with self._turns:
            deadline = time.monotonic() + self.timeout
            job = self.runner.start(folder, manifest["id"], ["-c", HARNESS], bool(manifest.get("network")))
            try:
                job.send(json.dumps({"entry": manifest["entry"], "action": action, "tool": tool, "arguments": args or {}}, ensure_ascii=False))
                answer = _json(job.read_line(deadline).encode())
            finally:
                job.close()
        if not isinstance(answer, dict) or "result" not in answer:
            raise PluginError(_why(answer))
        return answer["result"]

    def _client(self, row: dict[str, Any]) -> "McpClient":
        return McpClient(self, row)

    def _http(self, method: str, url: str, body: dict[str, Any], headers: dict[str, str] | None = None) -> tuple[Any, dict[str, str]]:
        try:
            assert_safe_url(url)
            if self.http_transport is not None:
                return self.http_transport(method, url, body), {}
            with httpx.Client(timeout=self.timeout, follow_redirects=False) as client:
                response = client.request(method, url, json=body, headers={"Accept": "application/json, text/event-stream", **(headers or {})})
        except SSRFError as exc:
            raise PluginError(f"адресът на разширението не е позволен: {exc}") from exc
        except httpx.HTTPError as exc:
            raise PluginError("разширението не отговаря на адреса си") from exc
        if response.status_code >= 400:
            raise PluginError(f"адресът на разширението върна грешка {response.status_code}")
        if not response.content:
            return {}, dict(response.headers)
        if "text/event-stream" in response.headers.get("content-type", ""):
            return _parse_sse(response.text, body.get("id")), dict(response.headers)
        return _json(response.content), dict(response.headers)

    # ------------------------------------------------------------------ the model

    def prompt_rows(self, agent_id: str | None) -> list[str]:
        """The switched-on functions of this agent, as the model calls them: „разширение.функция“."""
        rows = []
        for plugin in self.list_plugins(agent_id):
            for tool in plugin["tools"] if plugin["enabled"] else []:
                if tool["policy"] == "blocked":
                    continue
                names = [f"{name}{'*' if name in tool['required'] else ''}" for name in tool["parameters"]]
                about = ". ".join(text.rstrip(".") for text in (tool["label"], tool["description"]) if text)
                rows.append(f"- {plugin['id']}.{tool['name']}({', '.join(names)}): {about}")
        return rows[:PROMPT_TOOLS]

    def answers(self, agent_id: str | None, message: str) -> bool:
        """The message is about something a plugin that is on works out, and it brings what the plugin needs."""
        said = stems(message)
        for plugin in self.list_plugins(agent_id):
            for tool in plugin["tools"] if plugin["enabled"] else []:
                needs_file = any(about.get("format") == "file" for about in tool["parameters"].values())
                about = stems(f"{plugin['name']} {tool['label']} {tool['description']}") - _COMMON
                # Въпрос без число („колко е данъкът в София“) не е сметка и остава за проучване.
                if tool["policy"] != "blocked" and (needs_file or re.search(r"\d", message)) and len(said & about) >= 2:
                    return True
        return False

    def resolve(self, agent_id: str | None, name: str) -> tuple[str, str] | None:
        """„bg-checks.check_iban“ is a function of a plugin of this agent."""
        plugin_id, dot, tool = str(name or "").partition(".")
        if not dot or not PLUGIN_ID.fullmatch(plugin_id) or not self.rows.one("agent_plugins", agent_id, plugin_id=plugin_id):
            return None
        return plugin_id, tool

    def dispatch(self, args: dict[str, Any], agent_id: str | None) -> dict[str, Any]:
        """What the model may ask for. Files and addresses come only from the owner in Studio."""
        action = str(args.get("action") or "list")
        plugin_id = str(args.get("plugin_id") or "")
        if action == "list":
            return {"plugins": self.list_plugins(agent_id), "catalog": self.catalog()}
        if action == "install":
            return self.install(agent_id, plugin_id)
        if action in {"enable", "disable"}:
            return self.set_enabled(agent_id, plugin_id, action == "enable")
        if action == "uninstall":
            return self.uninstall(agent_id, plugin_id)
        if action == "call":
            return self.call(agent_id, plugin_id, str(args.get("tool") or ""), args.get("arguments") or {})
        raise PluginError("това действие с разширенията се прави само от настройките")


def policy_name(plugin_id: str, tool: str) -> str:
    return f"plugin:{plugin_id}:{tool}"


def _card(manifest: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": manifest["id"],
        "name": manifest["name"],
        "description": manifest.get("description") or "",
        "version": manifest.get("version") or "1.0.0",
        "kind": manifest["kind"],
        "network": bool(manifest.get("network")),
        "address": manifest.get("url"),
        "tools": manifest["tools"],
    }


def _json(content: bytes | None) -> Any:
    try:
        return json.loads((content or b"").decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise PluginError("описанието или отговорът на разширението не може да се прочете") from exc


def _unpacked(files: dict[str, bytes]) -> dict[str, bytes]:
    """One zip archive becomes its files. The sizes are checked before anything is unpacked."""
    if len(files) != 1 or not next(iter(files)).lower().endswith(".zip"):
        return files
    try:
        with zipfile.ZipFile(io.BytesIO(next(iter(files.values())))) as archive:
            entries = [entry for entry in archive.infolist() if not entry.is_dir() and "__MACOSX" not in entry.filename]
            if len(entries) > MAX_FILES or sum(entry.file_size for entry in entries) > MAX_TOTAL:
                raise PluginError("архивът е твърде голям за разширение")
            if any((entry.external_attr >> 16) & 0o170000 == 0o120000 for entry in entries):
                raise PluginError("в архива има връзка към друг файл, а това не е позволено")
            unpacked = {}
            for entry in entries:
                with archive.open(entry) as handle:
                    unpacked[entry.filename] = handle.read(MAX_FILE + 1)
            return unpacked
    except (zipfile.BadZipFile, RuntimeError, OSError, NotImplementedError) as exc:
        raise PluginError("архивът не може да се отвори") from exc


def _checked_files(files: dict[str, bytes]) -> dict[str, bytes]:
    paths = {PurePosixPath(name.replace("\\", "/")): content for name, content in files.items()}
    if not paths or len(paths) > MAX_FILES or sum(map(len, paths.values())) > MAX_TOTAL:
        raise PluginError("разширението е празно или твърде голямо")
    # Качена папка: всички файлове започват с нейното име.
    tops = {path.parts[0] for path in paths}
    if len(tops) == 1 and all(len(path.parts) > 1 for path in paths):
        paths = {PurePosixPath(*path.parts[1:]): content for path, content in paths.items()}
    clean = {}
    for path, content in paths.items():
        if path.is_absolute() or len(path.parts) > 5 or any(not _PART.fullmatch(part) or part.startswith(".") for part in path.parts):
            raise PluginError("в разширението има файл с непозволено име")
        if path.suffix.lower() not in UPLOAD_TYPES or len(content) > MAX_FILE:
            raise PluginError(f"файлът „{path.name}“ не е позволен: приемам само код на Python, JSON, CSV и текст до 1 MB")
        clean[str(path)] = content
    if "manifest.json" not in clean:
        raise PluginError("в разширението липсва описанието му (manifest.json)")
    return clean


def _csv_rows(content: bytes) -> list[list[str]]:
    """Excel in Bulgarian saves with a semicolon and often in the old encoding."""
    try:
        text = content.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = content.decode("cp1251", errors="replace")
    head = text.partition("\n")[0]
    delimiter = max(";,\t|", key=head.count)
    return [row for row in csv.reader(io.StringIO(text), delimiter=delimiter) if any(cell.strip() for cell in row)][:5000]


def _why(answer: Any) -> str:
    """The plugin's own words when it has them. A fault in its code is told with the line, for whoever wrote it."""
    if not isinstance(answer, dict):
        return "разширението не отговори разбираемо"
    line, said = answer.get("line"), str(answer.get("error") or "")
    return said if re.search("[а-яА-Я]", said) else ("в кода на разширението има грешка" + (f" около ред {line}" if isinstance(line, int) else ""))


def _mcp_result(result: dict[str, Any]) -> dict[str, Any]:
    texts = [str(part.get("text") or "") for part in result.get("content") or [] if isinstance(part, dict) and part.get("type") == "text"]
    if result.get("isError"):
        raise PluginError(" ".join(texts)[:300] or "разширението върна грешка")
    if isinstance(result.get("structuredContent"), dict):
        return result["structuredContent"]
    return {"text": "\n".join(texts)} if texts else result


class McpClient:
    """JSON-RPC 2.0 client of the Model Context Protocol, over the sandbox pipe or over HTTP."""

    def __init__(self, store: PluginStore, row: dict[str, Any]) -> None:
        self.store = store
        self.row = row
        self.manifest = row["manifest_json"]
        self._job: Any = None
        self._next_id = 0
        self._session: dict[str, str] = {}

    def __enter__(self) -> "McpClient":
        self.store._turns.acquire()
        try:
            self._deadline = time.monotonic() + self.store.timeout
            if self.manifest["kind"] == "mcp-stdio":
                folder = self.store._plugin_dir(self.row["agent_id"], self.manifest["id"], self.row.get("source") or "catalog")
                self._job = self.store.runner.start(folder, self.manifest["id"], ["-c", SERVER.format(entry=self.manifest["entry"])], bool(self.manifest.get("network")))
            self.request(
                "initialize",
                {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "onyx", "version": "7.3"}},
            )
            self._send({"jsonrpc": "2.0", "method": "notifications/initialized"})
        except BaseException:
            self.__exit__()
            raise
        return self

    def __exit__(self, *_exc: object) -> None:
        if self._job is not None:
            self._job.close()
        self.store._turns.release()

    def list_tools(self) -> list[dict[str, Any]]:
        result = self.request("tools/list", {})
        return list(result.get("tools") or [])

    def call_tool(self, name: str, arguments: dict[str, Any]) -> dict[str, Any]:
        return self.request("tools/call", {"name": name, "arguments": arguments})

    def request(self, method: str, params: dict[str, Any]) -> dict[str, Any]:
        self._next_id += 1
        message = self._send({"jsonrpc": "2.0", "id": self._next_id, "method": method, "params": params})
        while self._job is not None and message.get("id") != self._next_id:
            # Известията на сървъра идват между отговорите и се прескачат.
            message = self._read()
        if message.get("error"):
            raise PluginError("разширението отказа заявката")
        if not isinstance(message.get("result"), dict):
            raise PluginError("разширението върна неочакван отговор")
        return message["result"]

    def _send(self, payload: dict[str, Any]) -> dict[str, Any]:
        if self._job is not None:
            self._job.send(json.dumps(payload, ensure_ascii=False))
            return {}
        data, headers = self.store._http("POST", self.manifest["url"], payload, self._session)
        if session := {name.lower(): value for name, value in headers.items()}.get("mcp-session-id"):
            self._session = {"Mcp-Session-Id": session}
        return data if isinstance(data, dict) else {}

    def _read(self) -> dict[str, Any]:
        try:
            message = json.loads(self._job.read_line(self._deadline))
        except json.JSONDecodeError:
            return {}
        return message if isinstance(message, dict) else {}


def _parse_sse(text: str, wanted: Any) -> dict[str, Any]:
    """The answer with our number in a stream of events, not simply the last event."""
    for line in text.splitlines():
        if line.startswith("data:"):
            with suppress(json.JSONDecodeError):
                message = json.loads(line[5:].strip())
                if isinstance(message, dict) and (wanted is None or message.get("id") == wanted):
                    return message
    return {}
