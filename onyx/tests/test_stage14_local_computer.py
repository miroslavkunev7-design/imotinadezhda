from fastapi.testclient import TestClient

from core.car_import import calculate_turnkey_import
from core.computer.session import ComputerError, ComputerRuntime, FakeDriver
from core.computer.ssrf import assert_computer_url
from core.tools.ssrf import SSRFError


def test_computer_ssrf_blocks_local_and_dangerous_schemes() -> None:
    for url in (
        "file:///etc/passwd",
        "javascript:alert(1)",
        "data:text/html,hi",
        "http://localhost/admin",
        "http://127.0.0.1/",
        "http://[::1]/",
        "http://192.168.1.10/",
        "http://10.0.0.5/",
        "http://169.254.169.254/",
    ):
        try:
            assert_computer_url(url)
        except SSRFError:
            continue
        raise AssertionError(url)


def test_mocked_browser_actions_and_session_cap(settings) -> None:
    runtime = ComputerRuntime(settings, driver_factory=FakeDriver)
    opened = runtime.navigate("https://1.1.1.1/car")
    assert opened["ok"] is True
    typed = runtime.action("type_text", {"selector": "input", "text": "BMW"})
    assert typed["typed"] == "BMW"
    extracted = runtime.action("extract_page")
    assert extracted["make"] == "BMW"
    shot = runtime.screenshot_path()
    assert shot.is_file()
    runtime.active_id = None
    runtime._session()
    runtime.active_id = None
    try:
        runtime._session()
        raise AssertionError("cap")
    except ComputerError:
        pass
    runtime.stop()


def test_turnkey_import_multiple_origins() -> None:
    usa = calculate_turnkey_import("usa", 8000)
    korea = calculate_turnkey_import("korea", 10000, fta=True)
    germany = calculate_turnkey_import("de", 9000)
    swiss = calculate_turnkey_import("ch", 7000, eur1=True)
    canada = calculate_turnkey_import("ca", 6000)
    uae = calculate_turnkey_import("uae", 5000)
    japan = calculate_turnkey_import("jp", 4000)
    for row in (usa, korea, germany, swiss, canada, uae, japan):
        assert row["turnkey_total"] > row["price"]
        # Официалните такси: Технотест 233,15 € + удостоверение 51,13 €; кола с регистрация в ЕС или Швейцария не минава там.
        assert row["technotest"] == (0 if row["origin"] in {"eu", "ch"} else 284.28)
        assert row["kat"] == 62.90
    assert germany["duty"] == 0
    assert usa["duty"] > 0
    assert canada["duty_rate"] == 0.10
    assert uae["origin"] == "uae"
    assert japan["origin"] == "japan"


def test_computer_api_routes(client: TestClient, auth_header: dict[str, str]) -> None:
    assert client.get("/api/computer/status").status_code == 401
    status = client.get("/api/computer/status", headers=auth_header)
    assert status.status_code == 200
    denied = client.post(
        "/api/computer/navigate",
        headers=auth_header,
        json={"url": "http://127.0.0.1/"},
    )
    assert denied.status_code == 400
    opened = client.post(
        "/api/computer/navigate",
        headers=auth_header,
        json={"url": "https://1.1.1.1/listing"},
    )
    assert opened.status_code == 200
    action = client.post(
        "/api/computer/action",
        headers=auth_header,
        json={"action": "extract_page"},
    )
    assert action.status_code == 200
    shot = client.get("/api/computer/screenshot", headers=auth_header)
    assert shot.status_code == 200
    history = client.get("/api/computer/history", headers=auth_header)
    assert history.status_code == 200
    assert history.json()["history"]
    stopped = client.post("/api/computer/stop", headers=auth_header)
    assert stopped.status_code == 200

    blocked = client.put(
        "/api/permissions/tools",
        headers=auth_header,
        json={"tool_name": "browse_platform", "policy": "blocked"},
    )
    assert blocked.status_code == 200
    refused = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "browse_platform", "arguments": {"url": "https://1.1.1.1"}},
    )
    assert refused.json()["ok"] is False
    assert "блокиран" in refused.json()["error"]
