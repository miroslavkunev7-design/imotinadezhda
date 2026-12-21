import hashlib
import hmac

from fastapi.testclient import TestClient

from core.automation.webhooks import verify_webhook


def test_verify_webhook_bearer_and_hmac() -> None:
    body = b'{"ping":true}'
    assert verify_webhook(
        expected_token="test-token",
        authorization="Bearer test-token",
        signature=None,
        body=body,
    )
    digest = hmac.new(b"hook-secret", body, hashlib.sha256).hexdigest()
    assert verify_webhook(
        expected_token="test-token",
        authorization=None,
        signature=f"sha256={digest}",
        body=body,
        webhook_secret="hook-secret",
    )
    assert not verify_webhook(
        expected_token="test-token",
        authorization="Bearer wrong",
        signature=None,
        body=body,
    )


def test_hook_endpoint_auth(client: TestClient, auth_header: dict[str, str]) -> None:
    created = client.post(
        "/api/automations",
        headers=auth_header,
        json={
            "name": "hook-test",
            "webhook_slug": "hook-test",
            "prompt_template": "кажи готово",
            "trigger_type": "webhook",
            "webhook_secret": "hook-secret",
        },
    )
    assert created.status_code == 200
    denied = client.post("/api/hooks/hook-test", json={"ping": True})
    assert denied.status_code == 401
    allowed = client.post("/api/hooks/hook-test", headers=auth_header, json={"ping": True})
    assert allowed.status_code == 200
    body = b'{"ping":true}'
    digest = hmac.new(b"hook-secret", body, hashlib.sha256).hexdigest()
    signed = client.post(
        "/api/hooks/hook-test",
        content=body,
        headers={"Content-Type": "application/json", "X-Onyx-Signature": f"sha256={digest}"},
    )
    assert signed.status_code == 200
