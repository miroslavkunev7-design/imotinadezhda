"""Local Ollama chat client. Talks only to the configured localhost URL."""

from __future__ import annotations

import inspect
import json
import logging
import re
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from core import effort
from core.config import Settings

log = logging.getLogger("onyx.llm")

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
# Списъкът с моделите се пита най-много веднъж в минута.
INSTALLED_SECONDS = 60
CUT_NOTE = "\n\n(Отговорът стигна най-голямата си дължина. Напиши „продължи“ и ще го довърша.)"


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
    def __init__(self, settings: Settings, timeout: float | None = None) -> None:
        self.settings = settings
        self.timeout = timeout
        self.base_url = settings.ollama_url.rstrip("/")
        self._installed: tuple[float, frozenset[str] | None] | None = None

    async def installed(self) -> frozenset[str] | None:
        """The models on the server, or None when it does not say."""
        if self._installed is None or time.monotonic() - self._installed[0] > INSTALLED_SECONDS:
            known = self._installed[1] if self._installed else None
            try:
                async with httpx.AsyncClient(timeout=5.0) as client:
                    response = await client.get(f"{self.base_url}/api/tags")
                    response.raise_for_status()
                    known = frozenset(str(row.get("name") or "") for row in response.json().get("models") or [])
            except (httpx.HTTPError, ValueError):
                log.warning("списъкът с модели не се прочете")
            self._installed = (time.monotonic(), known)
        return self._installed[1]

    async def resolve_model(self, model: str | None = None) -> str:
        """The model that will answer: the asked one when it is here, otherwise the best for the level of this answer."""
        return effort.resolve_model(self.settings, model, await self.installed())

    async def choose(self, level: effort.EffortLevel) -> effort.Choice:
        return effort.choose(self.settings, level, await self.installed())

    async def _payload(
        self, messages: list[dict[str, Any]], model: str | None, options: dict[str, Any], stream: bool
    ) -> dict[str, Any]:
        """One shape for every call. The options that load a model never differ, or it would be loaded again."""
        level = effort.current()
        name = await self.resolve_model(model)
        main = await self.resolve_model(effort.model_of(self.settings, level))
        return {
            "model": name,
            "messages": messages,
            "stream": stream,
            "think": name == main and effort.thinks(self.settings, level),
            "keep_alive": effort.keep_alive(self.settings, name, main),
            "options": {"num_predict": level.num_predict, **effort.model_options(self.settings, name), **options},
        }

    def _limits(self) -> tuple[float, float]:
        """Seconds to the first word and for the whole answer."""
        level = effort.current()
        first = self.timeout or self.settings.onyx_first_token_timeout or level.first_token_seconds
        total = self.timeout or self.settings.onyx_answer_timeout or level.total_seconds
        return float(min(first, total)), float(total)

    async def _post(self, payload: dict[str, Any]) -> dict[str, Any]:
        async with httpx.AsyncClient(timeout=httpx.Timeout(self._limits()[1], connect=10.0)) as client:
            response = await client.post(f"{self.base_url}/api/chat", json=payload)
            if response.status_code == 400 and payload["think"]:
                # Моделът не може да мисли на глас: отговаря направо.
                response = await client.post(f"{self.base_url}/api/chat", json={**payload, "think": False})
            self._checked(response)
            return response.json()

    def _checked(self, response: httpx.Response) -> None:
        if response.status_code == 404:
            # Моделът е махнат след последната проверка. Следващият въпрос пита наново какво има.
            self._installed = None
        response.raise_for_status()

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
            return self.chat_stream(messages, model=model, options=options)
        asked = {"stop": STOP, **(options or {})}
        payload = await self._payload(messages, model, asked, stream=False)
        if response_format:
            payload |= {"format": response_format, "think": False}
        data = await self._post(payload)
        content = str(((data.get("message") or {}).get("content")) or data.get("response") or "")
        if not content.strip():
            raise OllamaError("празен отговор от локалния модел")
        if data.get("done_reason") == "length" and "num_predict" not in (options or {}):
            # Дълъг текст, например превод: довършва се веднъж, вместо да се върне отрязан.
            content += "".join([part async for part in self._write(messages, model, start=content)])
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
        options: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        """One raw reply: text and token counts, exactly as the local model gave them."""
        payload = await self._payload(messages, model, options or {}, stream=False)
        # Разговорът на сайта също си пази прочетеното между два въпроса.
        return await self._post(payload | {"think": False, "keep_alive": self.settings.onyx_keep_alive})

    def continue_from(self, messages: list[dict[str, Any]], model: str | None, start: str) -> AsyncIterator[str]:
        """The rest of an answer that slipped into Chinese after `start`."""
        return self._write(messages, model, start=start)

    def turn_stream(
        self, messages: list[dict[str, Any]], model: str | None, options: dict[str, Any], end: dict[str, Any]
    ) -> AsyncIterator[str]:
        """The words of one turn of an assistant with tools. ``end`` receives why the model stopped; nothing is added to its text."""
        if cjk_wanted(messages):
            return self._tokens(messages, model, options, end)
        return self._write(messages, model, options=options, end=end)

    async def chat_stream(
        self,
        messages: list[dict[str, str]],
        model: str | None = None,
        options: dict[str, Any] | None = None,
    ) -> AsyncIterator[str]:
        end: dict[str, Any] = {}
        asked = options or {}
        answer = self._tokens(messages, model, asked, end) if cjk_wanted(messages) else self._write(messages, model, options=asked, end=end)
        async for chunk in answer:
            yield chunk
        if end.get("done_reason") == "length" and "num_predict" not in asked:
            yield CUT_NOTE

    async def _write(
        self,
        messages: list[dict[str, str]],
        model: str | None,
        start: str = "",
        options: dict[str, Any] | None = None,
        end: dict[str, Any] | None = None,
    ) -> AsyncIterator[str]:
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
            freer = {"temperature": 0.7 + 0.1 * attempt} if again else {}
            async for chunk in self._tokens(prompt, model, {**(options or {}), **freer}, end):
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
        self, messages: list[dict[str, str]], model: str | None, options: dict[str, Any], end: dict[str, Any] | None = None
    ) -> AsyncIterator[str]:
        """The words as they come. ``end`` receives the last line of the server: why it stopped and how long it took."""
        payload = await self._payload(messages, model, {"stop": STOP, **options}, stream=True)
        first, total = self._limits()
        until = time.monotonic() + total
        # Чака се първата дума (а после всяка следваща) и отделно целият отговор.
        async with httpx.AsyncClient(timeout=httpx.Timeout(first, connect=10.0)) as client:
            for ask in (payload, {**payload, "think": False}):
                async with client.stream("POST", f"{self.base_url}/api/chat", json=ask) as response:
                    if response.status_code == 400 and ask["think"]:
                        continue
                    self._checked(response)
                    async for line in response.aiter_lines():
                        if time.monotonic() > until:
                            raise httpx.ReadTimeout("отговорът надхвърли времето си")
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
                            if end is not None:
                                end.update(data)
                            break
                    return
