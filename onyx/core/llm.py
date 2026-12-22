"""Local Ollama chat client. Talks only to the configured localhost URL."""

from __future__ import annotations

import inspect
import json
import re
from collections.abc import AsyncIterator
from typing import Any

import httpx

from core.config import Settings


# Съобщение, подготвено от Onyx, а не написано от човека: спомени, страници, резултати.
MATERIAL = "[Материал]"
# Моделът понякога продължава, като преписва служебния блок. Там отговорът свършва.
STOP = [MATERIAL]
# Някои модели вмъкват китайски, японски или корейски знаци в български отговор.
CJK_RETRIES = 3
CJK = re.compile(
    "[\u1100-\u11ff\u2e80-\u2fdf\u3000-\u303f\u3040-\u30ff\u3100-\u31bf\u31f0-\u31ff"
    "\u3400-\u4dbf\u4e00-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\uff00-\uffef"
    "\U00020000-\U0003134f]+"
)
_CJK_WANTED = re.compile(
    r"\bна\s+(?:китайски|японски|корейски)\b|йероглиф|\bin(?:to)?\s+(?:chinese|japanese|korean|mandarin)\b",
    re.IGNORECASE,
)


class OllamaError(RuntimeError):
    pass


def strip_cjk(text: str) -> str:
    """Remove stray East Asian characters and the gaps they leave, line breaks stay as they are."""
    if not text or not CJK.search(text):
        return text
    cleaned = CJK.sub("\x00", text)
    cleaned = re.sub(r"[ \t]*\x00[ \t]*(?=[.,;:!?)\n]|$)", "", cleaned)
    cleaned = re.sub(r"[ \t]*\x00[ \t]*", " ", cleaned)
    return cleaned


def _split_held(text: str) -> tuple[str, str]:
    """What may be shown now, and the last two words that wait."""
    match = re.search(r"\S+\s+\S+\s*$", text)
    return (text[: match.start()], text[match.start() :]) if match else ("", text)


def _join(before: str, after: str) -> str:
    """The second part, without a doubled gap where the model was asked to go on."""
    return after.lstrip(" ") if before[-1:].isspace() else after


def before_cjk(text: str) -> str:
    """The text up to the first East Asian character, without the two words before it."""
    found = CJK.search(text)
    return _split_held(text[: found.start()].rstrip())[0] if found else text


def cjk_wanted(messages: list[dict[str, str]]) -> bool:
    """East Asian text stays when the user writes it or asks for it, for example in a translation."""
    users = [str(item.get("content") or "") for item in messages if item.get("role") == "user"]
    users = [text for text in users if not text.startswith(MATERIAL)]
    return any(CJK.search(text) or _CJK_WANTED.search(text) for text in users[-3:])


def parse_json_object(text: str) -> dict[str, Any] | None:
    if not text or not str(text).strip():
        return None
    raw = str(text).strip()
    candidates = [raw]
    fenced = re.findall(r"```(?:json)?\s*(\{.*?\})\s*```", raw, flags=re.DOTALL)
    candidates.extend(fenced)
    start = raw.find("{")
    end = raw.rfind("}")
    if start != -1 and end > start:
        candidates.append(raw[start : end + 1])
    for candidate in candidates:
        try:
            data = json.loads(candidate)
        except json.JSONDecodeError:
            continue
        if isinstance(data, dict):
            return data
    return None


async def ask_json(
    llm: Any,
    messages: list[dict[str, str]],
    model: str | None = None,
    schema: dict[str, Any] | str = "json",
    num_predict: int = 1400,
) -> dict[str, Any] | None:
    """Structured answer where the client supports it, tolerant JSON reading everywhere."""
    extra: dict[str, Any] = {}
    parameters = inspect.signature(llm.chat).parameters
    if "response_format" in parameters:
        extra["response_format"] = schema
    if "options" in parameters:
        extra["options"] = {"temperature": 0, "num_predict": num_predict}
    return parse_json_object(str(await llm.chat(messages, model=model, stream=False, **extra)))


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
        response_format: dict[str, Any] | str | None = None,
        options: dict[str, Any] | None = None,
    ) -> str | AsyncIterator[str]:
        if stream:
            return self.chat_stream(messages, model=model)
        payload: dict[str, Any] = {
            "model": self.resolve_model(model),
            "messages": messages,
            "stream": False,
            "think": False,
            "options": {"stop": STOP, **(options or {})},
        }
        if response_format:
            payload["format"] = response_format
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.post(f"{self.base_url}/api/chat", json=payload)
            response.raise_for_status()
            data = response.json()
        content = str(((data.get("message") or {}).get("content")) or data.get("response") or "")
        if not content.strip():
            raise OllamaError("празен отговор от локалния модел")
        if not CJK.search(content) or cjk_wanted(messages):
            return content
        if response_format:
            return strip_cjk(content)
        kept = before_cjk(content)
        return kept + "".join([part async for part in self._write(messages, model, start=kept)])

    async def complete(
        self,
        messages: list[dict[str, Any]],
        model: str | None = None,
        tools: list[dict[str, Any]] | None = None,
        options: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """One raw reply: text, tool calls and token counts, exactly as the local model gave them."""
        payload: dict[str, Any] = {
            "model": self.resolve_model(model),
            "messages": messages,
            "stream": False,
            "options": options or {},
        }
        if tools:
            payload["tools"] = tools
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.post(f"{self.base_url}/api/chat", json=payload)
            response.raise_for_status()
            return response.json()

    def continue_from(self, messages: list[dict[str, Any]], model: str | None, start: str) -> AsyncIterator[str]:
        """The rest of an answer that slipped into Chinese after `start`."""
        return self._write(messages, model, start=start)

    async def chat_stream(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
    ) -> AsyncIterator[str]:
        if cjk_wanted(messages):
            async for chunk in self._tokens(messages, model, {}):
                yield chunk
            return
        async for chunk in self._write(messages, model):
            yield chunk

    async def _write(self, messages: list[dict[str, str]], model: str | None, start: str = "") -> AsyncIterator[str]:
        """The answer without stray East Asian characters.

        Deleting them leaves half a sentence. So the last two words are held back, and when such a
        character comes, the model goes on from the words already shown, a little more freely.
        """
        written = start
        for attempt in range(CJK_RETRIES + 1):
            last_try = attempt == CJK_RETRIES
            again = attempt > 0 or bool(start)
            prompt = [*messages, {"role": "assistant", "content": written.rstrip()}] if written.strip() else messages
            held, met = "", False
            async for chunk in self._tokens(prompt, model, {"temperature": 0.7 + 0.1 * attempt} if again else {}):
                if CJK.search(chunk):
                    if not last_try:
                        met = True
                        break
                    chunk = CJK.sub("", chunk)
                held += chunk
                ready, held = _split_held(held)
                if ready:
                    ready = _join(written, ready)
                    written += ready
                    yield ready
            if not met:
                if held:
                    yield _join(written, held)
                return

    async def _tokens(
        self, messages: list[dict[str, str]], model: str | None, options: dict[str, Any]
    ) -> AsyncIterator[str]:
        payload = {
            "model": self.resolve_model(model),
            "messages": messages,
            "stream": True,
            "think": False,
            "options": {"stop": STOP, **options},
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
                    chunk = str(((data.get("message") or {}).get("content")) or "")
                    if chunk:
                        yield chunk
                    if data.get("done"):
                        break
