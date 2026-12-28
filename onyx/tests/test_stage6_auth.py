from fastapi.testclient import TestClient

TEST_PASSWORD = "studio-secret"


def test_login_sets_httponly_samesite_cookie(client: TestClient) -> None:
    response = client.post("/api/auth/login", json={"password": TEST_PASSWORD})
    assert response.status_code == 200
    cookie = response.headers.get("set-cookie", "")
    assert "onyx_session=" in cookie
    assert "HttpOnly" in cookie
    assert "samesite=lax" in cookie.lower()
    me = client.get("/api/auth/me")
    assert me.status_code == 200
    assert me.json()["user"] == "miro"


def test_login_rejects_wrong_password(client: TestClient) -> None:
    response = client.post("/api/auth/login", json={"password": "nope"})
    assert response.status_code == 401
    assert client.get("/api/auth/me").status_code == 401


def test_login_rate_limit_after_five_failures(client: TestClient) -> None:
    for _ in range(5):
        failed = client.post("/api/auth/login", json={"password": "wrong"})
        assert failed.status_code == 401
    blocked = client.post("/api/auth/login", json={"password": "wrong"})
    assert blocked.status_code == 429
    still_blocked = client.post("/api/auth/login", json={"password": TEST_PASSWORD})
    assert still_blocked.status_code == 429


def test_cookie_session_unlocks_protected_api(client: TestClient) -> None:
    assert client.get("/api/agents").status_code == 401
    assert client.post("/api/auth/login", json={"password": TEST_PASSWORD}).status_code == 200
    listed = client.get("/api/agents")
    assert listed.status_code == 200
    assert any(item["is_default"] for item in listed.json()["agents"])


def test_bearer_still_works(client: TestClient, auth_header: dict[str, str]) -> None:
    response = client.get("/api/modes", headers=auth_header)
    assert response.status_code == 200


def test_logout_clears_session(client: TestClient) -> None:
    assert client.post("/api/auth/login", json={"password": TEST_PASSWORD}).status_code == 200
    assert client.post("/api/auth/logout").status_code == 200
    assert client.get("/api/auth/me").status_code == 401
