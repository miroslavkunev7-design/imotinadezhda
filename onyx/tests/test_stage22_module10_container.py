"""#62 and #69 in the real container of the server. Where the image is not built, these say so and are skipped."""

from __future__ import annotations

import io
import json
import shutil
import subprocess
import time
import zipfile

import pytest

from core.integration_rows import IntegrationRows
from core.plugins import PluginError, PluginStore
from core.tools.code_sandbox import run_code_sandbox

ANA = "11111111-1111-4111-8111-111111111111"
IMAGE = "onyx-sandbox:latest"

PROBE = '''
import os, socket, time

def list_tools():
    return [{"name": name, "label": name, "description": "x", "parameters": {"properties": {}}} for name in ("look", "hang")]

def call_tool(name, arguments):
    if name == "hang":
        time.sleep(60)
    seen = {"uid": os.getuid(), "host": [path for path in ("/opt/onyx", "/home/user", "/var/run/docker.sock") if os.path.exists(path)], "env": str(dict(os.environ))}
    for key, work in (("net", lambda: socket.create_connection(("1.1.1.1", 80), 2)), ("write", lambda: open("/plugin/x", "w"))):
        try:
            work()
            seen[key] = True
        except OSError:
            seen[key] = False
    return seen
'''


def _ready() -> bool:
    if not shutil.which("docker"):
        return False
    try:
        return subprocess.run(["docker", "image", "inspect", IMAGE], capture_output=True, timeout=10, check=False).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


pytestmark = pytest.mark.skipif(not _ready(), reason="защитената среда не е построена на тази машина")


def _names() -> set[str]:
    return set(subprocess.run(["docker", "ps", "--format", "{{.Names}}"], capture_output=True, text=True, timeout=10, check=True).stdout.split())


def test_our_plugins_answer_from_inside_the_container(settings) -> None:
    store = PluginStore(settings, IntegrationRows(), lambda _agent: settings)
    store.install(ANA, "bg-checks")
    store.install(ANA, "property-costs")
    assert store.call(ANA, "bg-checks", "check_iban", {"iban": "BG80BNBG96611020345678"})["result"]["valid"] is True
    assert store.call(ANA, "property-costs", "purchase_costs", {"price_eur": 100_000, "local_tax_percent": 3})["result"]["total_eur"] == pytest.approx(3665.49)


def test_a_foreign_plugin_has_no_network_no_files_no_secrets_and_is_killed_when_it_hangs(settings, monkeypatch) -> None:
    monkeypatch.setenv("ONYX_API_TOKEN", "TOPSECRET")
    store = PluginStore(settings, IntegrationRows(), lambda _agent: settings)
    archive = io.BytesIO()
    with zipfile.ZipFile(archive, "w") as packed:
        packed.writestr("manifest.json", json.dumps({"id": "moe", "name": "Мое", "kind": "python", "entry": "plugin.py", "network": False}))
        packed.writestr("plugin.py", PROBE)
    store.install(ANA, upload_id=store.review_upload(ANA, {"p.zip": archive.getvalue()})["upload_id"])
    seen = store.call(ANA, "moe", "look")["result"]
    assert (seen["uid"], seen["host"], seen["net"], seen["write"]) == (10001, [], False, False) and "TOPSECRET" not in seen["env"]
    before = {name for name in _names() if name.startswith("onyx-plugin-")}
    store.timeout = 3
    started = time.monotonic()
    with pytest.raises(PluginError, match="не отговори навреме"):
        store.call(ANA, "moe", "hang")
    assert time.monotonic() - started < 12
    time.sleep(1)
    assert {name for name in _names() if name.startswith("onyx-plugin-")} <= before, "контейнерът не остава да работи"


def test_code_really_runs_and_has_no_network(settings) -> None:
    settings.onyx_workspace_dir.mkdir(parents=True, exist_ok=True)
    assert run_code_sandbox(settings, code="print(6 * 7)", language="python", timeout=30)["stdout"].strip() == "42"
    probe = "import socket\ntry:\n    socket.create_connection(('1.1.1.1', 80), 2); print('net')\nexcept OSError:\n    print('closed')"
    assert run_code_sandbox(settings, code=probe, language="python", timeout=30)["stdout"].strip() == "closed"
