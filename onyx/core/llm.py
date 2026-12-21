"""Local Ollama chat client. Talks only to the configured localhost URL."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from typing import Any

import httpx

from core.config import Settings


class OllamaError(RuntimeError):
    pass


class OllamaClient:
    def __init__(self, settings: Settings, timeout: float = 900.0) -> None:
        self.settings = settings
        self.timeout = timeout
        self.base_url = settings.ollama_url.rstrip("/")

    def resolve_model(self, model: str | None = None) -> str:
        return model or self.settings.onyx_core_model

    async def ping(self) -> bool:
        try:
            async with httpx.AsyncClient(timeout=5.0) as client:
                response = await client.get(f"{self.base_url}/api/tags")
                response.raise_for_status()
            return True
        except httpx.HTTPError:
            return False

    async def chat(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        stream: bool = False,
    ) -> str | AsyncIterator[str]:
        if stream:
            return self.chat_stream(messages, model=model)
        payload = {
            "model": self.resolve_model(model),
            "messages": messages,
            "stream": False,
        }
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.post(f"{self.base_url}/api/chat", json=payload)
            response.raise_for_status()
            data = response.json()
        content = ((data.get("message") or {}).get("content")) or data.get("response") or ""
        if not str(content).strip():
            raise OllamaError("празен отговор от локалния модел")
        return str(content)

    async def chat_stream(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
    ) -> AsyncIterator[str]:
        payload = {
            "model": self.resolve_model(model),
            "messages": messages,
            "stream": True,
        }
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            async with client.stream("POST", f"{self.base_url}/api/chat", json=payload) as response:
                response.raise_for_status()
                async for line in response.aiter_lines():
                    if not line:
                        continue
                    try:
                        data: dict[str, Any] = json.loads(line)
                    except json.JSONDecodeError:
                        continue
                    chunk = ((data.get("message") or {}).get("content")) or ""
                    if chunk:
                        yield str(chunk)
                    if data.get("done"):
                        break
