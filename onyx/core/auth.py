"""Local studio auth: bcrypt password, JWT cookie, login rate limit."""

from __future__ import annotations

import time
from collections import defaultdict, deque
from typing import Any

import bcrypt
import jwt

COOKIE_NAME = "onyx_session"
MAX_FAILURES = 5
WINDOW_SECONDS = 15 * 60


class AuthService:
    def __init__(self, settings: Any) -> None:
        self.settings = settings
        self._failures: dict[str, deque[float]] = defaultdict(deque)

    def password_ok(self, password: str) -> bool:
        hashed = (self.settings.onyx_password_hash or "").encode("utf-8")
        if not hashed or not password:
            return False
        try:
            return bcrypt.checkpw(password.encode("utf-8"), hashed)
        except ValueError:
            return False

    def too_many_failures(self, key: str) -> bool:
        self._prune(key)
        return len(self._failures[key]) >= MAX_FAILURES

    def record_failure(self, key: str) -> None:
        self._prune(key)
        self._failures[key].append(time.time())

    def clear_failures(self, key: str) -> None:
        self._failures.pop(key, None)

    def issue_token(self) -> str:
        now = int(time.time())
        payload = {"sub": "miro", "iat": now, "exp": now + 60 * 60 * 12}
        return jwt.encode(payload, self.settings.onyx_jwt_secret, algorithm="HS256")

    def read_token(self, token: str | None) -> dict[str, Any] | None:
        if not token:
            return None
        try:
            return jwt.decode(token, self.settings.onyx_jwt_secret, algorithms=["HS256"])
        except jwt.PyJWTError:
            return None

    def _prune(self, key: str) -> None:
        cutoff = time.time() - WINDOW_SECONDS
        bucket = self._failures[key]
        while bucket and bucket[0] < cutoff:
            bucket.popleft()
