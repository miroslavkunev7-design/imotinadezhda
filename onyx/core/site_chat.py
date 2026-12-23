"""The local model for the chat of the agency site.

The site keeps its own tools, employee rights, confirmations, history and files. Onyx only decides what to say or which
of the site's tools to ask for. Nothing is remembered, learned or logged here, so employees and the owner never mix.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import secrets
import time
from contextlib import suppress
from dataclasses import dataclass, field
from typing import Any
from uuid import uuid4

import httpx
from fastapi import APIRouter, Header, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field, ValidationError

from core.cognitive.strengthen import check_code, second_look, worth_second_look
from core.effort import EffortId, EffortLevel, context_of, get_level, model_of, working_at
from core.file_text import MAX_BYTES, FileTextError, read_file_text
from core.llm import CJK, before_cjk, cjk_wanted, strip_cjk
from core.naming import PUBLIC_MODEL, about_models, own_name

log = logging.getLogger("onyx.site")

# Сайтът може да праща и „onyx-7.3“. Каквото и да пише там, отговаря Onyx 7.3 на избраното ниво.
# Предпазлива мярка: с токенизатора на Qwen2.5 един токен е 2,6 знака на български, а с този на Gemma 4 около 3.
CHARS_PER_TOKEN = 2.6
MAX_WAITING = 4
MAX_BODY = 2_000_000
# Готовият отговор стои в паметта един час. На диска не се пише нищо: след рестарт номерът е непознат.
JOB_KEEP_SECONDS = 60 * 60
MAX_JOBS = 50
_TAGGED = re.compile(r"<tool_call>(.*?)(?:</tool_call>|(?=<tool_call>)|$)", re.DOTALL)
_FENCED = re.compile(r"```(?:json)?\s*(\{.*?\})\s*```", re.DOTALL)
# Познат запис за действия. Проверен с истински отговори на Gemma 4, BgGPT и Qwen2.5.
_TOOLS_HEAD = """# Tools

You may call one or more functions to assist with the user query.

You are provided with function signatures within <tools></tools> XML tags:
<tools>
"""
_TOOLS_TAIL = """
</tools>

For each function call, return a json object with function name and arguments within <tool_call></tool_call> XML tags:
<tool_call>
{"name": <function-name>, "arguments": <args-json-object>}
</tool_call>"""


class SiteChatRequest(BaseModel):
    model: str = PUBLIC_MODEL
    effort: EffortId | None = None
    messages: list[dict[str, Any]] = Field(min_length=1, max_length=200)
    tools: list[dict[str, Any]] = Field(default_factory=list, max_length=64)
    tool_choice: Any = "auto"
    temperature: float = Field(default=0.3, ge=0, le=2)
    max_tokens: int = Field(default=1200, ge=1, le=8192)
    deadline_ms: int = Field(default=240_000, ge=1_000, le=290_000)


class SiteChatError(RuntimeError):
    def __init__(self, status: int, code: str, message: str, retry_after: int | None = None) -> None:
        super().__init__(message)
        self.status, self.code, self.retry_after = status, code, retry_after

    def response(self) -> JSONResponse:
        headers = {"Retry-After": str(self.retry_after)} if self.retry_after else None
        return JSONResponse({"error": {"message": str(self), "code": self.code}}, status_code=self.status, headers=headers)


# --------------------------------------------------------------------------- what goes to the model


def _text(content: Any) -> str:
    if isinstance(content, list):
        return "\n".join(str(part.get("text") or "") for part in content if isinstance(part, dict)).strip()
    return "" if content is None else str(content)


def _arguments(value: Any) -> dict[str, Any]:
    if isinstance(value, str):
        with suppress(ValueError):
            value = json.loads(value)
    return value if isinstance(value, dict) else {}


def model_messages(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The messages of the site in the shape the local model reads."""
    names: dict[str, str] = {}
    out: list[dict[str, Any]] = []
    for item in messages:
        role = item.get("role")
        if role not in {"system", "user", "assistant", "tool"}:
            raise SiteChatError(422, "bad_request", "Непозната роля на съобщение.")
        row: dict[str, Any] = {"role": role, "content": _text(item.get("content"))}
        calls = item.get("tool_calls")
        if role == "assistant" and isinstance(calls, list):
            row["tool_calls"] = []
            for call in calls:
                function = call.get("function") if isinstance(call, dict) else None
                if isinstance(function, dict) and function.get("name"):
                    names[str(call.get("id") or "")] = str(function["name"])
                    row["tool_calls"].append(
                        {"function": {"name": str(function["name"]), "arguments": _arguments(function.get("arguments"))}}
                    )
        if role == "tool":
            row["tool_name"] = names.get(str(item.get("tool_call_id") or ""), "")
        out.append(row)
    return out


def with_tools(messages: list[dict[str, Any]], tools: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """The tools go in as text. Given to Ollama as `tools`, a call with a slightly wrong name disappears without a trace."""
    if not tools:
        return messages
    signatures = "\n".join(json.dumps(item, ensure_ascii=False) for item in tools)
    text = f"{_TOOLS_HEAD}{signatures}{_TOOLS_TAIL}"
    if messages[0]["role"] == "system":
        return [{**messages[0], "content": f"{messages[0]['content']}\n\n{text}"}, *messages[1:]]
    return [{"role": "system", "content": text}, *messages]


def estimated_tokens(messages: list[dict[str, Any]], tools: list[dict[str, Any]]) -> int:
    size = sum(len(str(item.get("content") or "")) + 12 for item in messages)
    size += sum(len(json.dumps(item["tool_calls"], ensure_ascii=False)) for item in messages if item.get("tool_calls"))
    return int((size + len(json.dumps(tools, ensure_ascii=False))) / CHARS_PER_TOKEN)


# --------------------------------------------------------------------------- what the model asked for


def _tools_by_name(tools: list[dict[str, Any]]) -> dict[str, dict[str, Any]]:
    functions = [item["function"] for item in tools if isinstance(item.get("function"), dict)]
    return {str(item["name"]): item.get("parameters") or {} for item in functions if item.get("name")}


def _properties(parameters: dict[str, Any]) -> dict[str, Any]:
    found = parameters.get("properties")
    return found if isinstance(found, dict) else {}


def _fit(parameters: dict[str, Any], arguments: dict[str, Any]) -> dict[str, Any]:
    """A text field that got an object receives its JSON, as the site expects."""
    fitted = dict(arguments)
    for name, spec in _properties(parameters).items():
        if isinstance(spec, dict) and str(spec.get("type")).lower() == "string" and isinstance(fitted.get(name), (dict, list)):
            fitted[name] = json.dumps(fitted[name], ensure_ascii=False)
    return fitted


def repair_call(name: str, arguments: Any, tools: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    """A call the site can run, or None. Small models often name the inner function instead of its wrapper."""
    given = _arguments(arguments)
    if name in tools:
        return {"name": name, "arguments": _fit(tools[name], given)}
    for wrapper, parameters in tools.items():
        properties = _properties(parameters)
        chooser = next((key for key, spec in properties.items() if isinstance(spec, dict) and name in (spec.get("enum") or [])), None)
        if chooser is None:
            continue
        rest = next((key for key in properties if key != chooser), None)
        if rest is None:
            return {"name": wrapper, "arguments": {chooser: name}}
        inner = given[rest] if set(given) <= {chooser, rest} and rest in given else given
        return {"name": wrapper, "arguments": _fit(parameters, {chooser: name, rest: inner})}
    return None


def calls_in_text(content: str) -> tuple[str, list[dict[str, Any]]]:
    """Tool calls the model wrote as text, and the text without them."""
    found: list[dict[str, Any]] = []

    def take(match: re.Match[str]) -> str:
        calls = _calls(match.group(1))
        found.extend(calls)
        # A broken call between the tags is never shown to the person.
        return "" if calls or match.re is _TAGGED else match.group(0)

    rest = _FENCED.sub(take, _TAGGED.sub(take, content)).strip()
    if not found and rest.startswith("{") and rest.endswith("}"):
        found = _calls(rest)
        rest = "" if found else rest
    return rest, found


def _calls(text: str) -> list[dict[str, Any]]:
    """Every {"name", "arguments"} object in the text; also when JSON inside JSON came without escaping."""
    for version in (text, re.sub(r'\}"(?=\s*[,}])', "}", re.sub(r'(:\s*)"\{(?=\s*["}])', r"\1{", text))):
        rows, at = [], version.find("{")
        while at != -1:
            try:
                row, end = json.JSONDecoder().raw_decode(version, at)
            except ValueError:
                break
            rows.append(row)
            at = version.find("{", end)
        calls = [
            {"name": str(row["name"]), "arguments": row.get("arguments", row.get("parameters"))}
            for row in rows
            if isinstance(row, dict) and row.get("name") and ("arguments" in row or "parameters" in row)
        ]
        if calls:
            return calls
    return []


# --------------------------------------------------------------------------- one answer


@dataclass
class _Prepared:
    messages: list[dict[str, Any]]
    tools: list[dict[str, Any]]
    level: EffortLevel
    model: str


@dataclass
class _Job:
    id: str
    body: SiteChatRequest
    status: str = "queued"
    result: dict[str, Any] | None = None
    error: dict[str, str] | None = None
    finished_at: float | None = None
    task: asyncio.Task[None] | None = field(default=None, repr=False)
    started: bool = False
    released: bool = False


class SiteChat:
    def __init__(self, settings: Any, llm: Any) -> None:
        self.settings = settings
        self.llm = llm
        self._turn = asyncio.Semaphore(1)
        self._waiting = 0
        self._jobs: dict[str, _Job] = {}
        self.clock = time.time

    async def answer(self, body: SiteChatRequest, *, site_deadline: bool = True) -> dict[str, Any]:
        prepared = await self._prepare(body)
        self._admit()
        try:
            return await self._produce(body, prepared, self._limit(body, prepared.level, site_deadline))
        finally:
            self._waiting -= 1

    async def submit(self, body: SiteChatRequest) -> str:
        """Accept the question, return its number, and answer in the same queue as /chat/completions."""
        await self._prepare(body)
        self._admit()
        self._purge()
        if len(self._jobs) >= MAX_JOBS and not self._drop_oldest_finished():
            self._waiting -= 1
            raise SiteChatError(429, "busy", "Onyx 7.3 обработва други задачи. Опитай след минута.", retry_after=60)
        job = _Job(id=str(uuid4()), body=body)
        self._jobs[job.id] = job
        job.task = asyncio.create_task(self._run_job(job))
        return job.id

    def job(self, job_id: str) -> dict[str, Any]:
        found = self._known(job_id)
        return {"status": found.status, "result": found.result, "error": found.error}

    async def cancel(self, job_id: str) -> None:
        """Stop a queued or running job and free its place in the queue. The number then answers 404."""
        found = self._known(job_id)
        task = found.task
        if task is not None and not task.done():
            task.cancel()
            with suppress(asyncio.CancelledError, SiteChatError):
                await task
        if not found.started:
            self._release(found)
        self._jobs.pop(found.id, None)

    async def _prepare(self, body: SiteChatRequest) -> _Prepared:
        messages = model_messages(body.messages)
        tools = [] if body.tool_choice == "none" else body.tools
        level = get_level(body.effort or self.settings.onyx_site_effort)
        model = await self._model(level, chosen=bool(body.effort))
        # По-дълго от това процесорът не успява да прочете в срока на сайта, и моделът да може.
        room = min(int(self.settings.onyx_site_context), context_of(self.settings, model)) - body.max_tokens
        needed = estimated_tokens(messages, tools)
        if needed > room:
            # Ollama би отрязал началото мълчаливо, а там са правилата.
            raise SiteChatError(413, "too_long", f"Разговорът е твърде дълъг за модела: около {needed} токена при място за {room}.")
        return _Prepared(messages, tools, level, model)

    def _admit(self) -> None:
        if self._waiting >= MAX_WAITING:
            raise SiteChatError(429, "busy", "Onyx 7.3 обработва други задачи. Опитай след минута.", retry_after=60)
        self._waiting += 1

    def _limit(self, body: SiteChatRequest, level: EffortLevel, site_deadline: bool) -> float:
        # Фоновата задача не носи срока на сайта: Vercel спира на 300 s, а нивото има собствен срок.
        return body.deadline_ms / 1000 if site_deadline else float(level.total_seconds)

    async def _produce(self, body: SiteChatRequest, prepared: _Prepared, limit: float) -> dict[str, Any]:
        try:
            async with asyncio.timeout(limit):
                async with self._turn:
                    with working_at(prepared.level):
                        started = time.monotonic()
                        message, usage = await self._ask(prepared.messages, prepared.tools, body, prepared.model)
                        if body.effort and message["content"] and not message.get("tool_calls"):
                            spent = time.monotonic() - started
                            left = limit - spent
                            await self._strengthen(
                                message,
                                with_tools(prepared.messages, prepared.tools),
                                prepared.level,
                                prepared.model,
                                left,
                                spent,
                            )
        except TimeoutError:
            raise SiteChatError(504, "timeout", "Onyx 7.3 не отговори навреме.") from None
        except httpx.HTTPError as exc:
            raise SiteChatError(503, "offline", "Локалният модел в момента не е достъпен.", retry_after=30) from exc
        calls = message.get("tool_calls")
        return {
            "id": f"onyx-{uuid4().hex}",
            "object": "chat.completion",
            "created": int(time.time()),
            "model": PUBLIC_MODEL,
            "choices": [{"index": 0, "finish_reason": "tool_calls" if calls else usage.pop("reason"), "message": message}],
            "usage": {key: value for key, value in usage.items() if key != "reason"},
        }

    async def _run_job(self, job: _Job) -> None:
        job.started = True
        try:
            prepared = await self._prepare(job.body)
            limit = self._limit(job.body, prepared.level, site_deadline=False)
            # Чакането на реда не влиза в срока на нивото: фоновата задача трябва да мисли до края.
            async with self._turn:
                job.status = "running"
                async with asyncio.timeout(limit):
                    with working_at(prepared.level):
                        started = time.monotonic()
                        message, usage = await self._ask(prepared.messages, prepared.tools, job.body, prepared.model)
                        if job.body.effort and message["content"] and not message.get("tool_calls"):
                            spent = time.monotonic() - started
                            await self._strengthen(
                                message,
                                with_tools(prepared.messages, prepared.tools),
                                prepared.level,
                                prepared.model,
                                limit - spent,
                                spent,
                            )
            calls = message.get("tool_calls")
            job.result = {
                "id": f"onyx-{uuid4().hex}",
                "object": "chat.completion",
                "created": int(time.time()),
                "model": PUBLIC_MODEL,
                "choices": [{"index": 0, "finish_reason": "tool_calls" if calls else usage.pop("reason"), "message": message}],
                "usage": {key: value for key, value in usage.items() if key != "reason"},
            }
            job.status = "done"
        except asyncio.CancelledError:
            raise
        except TimeoutError:
            job.status = "error"
            job.error = {"code": "timeout", "message": "Onyx 7.3 не отговори навреме."}
        except httpx.HTTPError:
            job.status = "error"
            job.error = {"code": "offline", "message": "Локалният модел в момента не е достъпен."}
        except SiteChatError as exc:
            job.status = "error"
            job.error = {"code": exc.code, "message": str(exc)}
        except Exception:
            log.exception("фоновата задача на сайта не успя")
            job.status = "error"
            job.error = {"code": "offline", "message": "Локалният модел в момента не е достъпен."}
        finally:
            if job.status in {"done", "error"}:
                job.finished_at = self.clock()
            self._release(job)
            self._purge()

    def _release(self, job: _Job) -> None:
        if not job.released:
            job.released = True
            self._waiting -= 1

    def _known(self, job_id: str) -> _Job:
        self._purge()
        found = self._jobs.get(job_id)
        if found is None:
            raise SiteChatError(404, "not_found", "Няма такава задача.")
        return found

    def _purge(self) -> None:
        now = self.clock()
        stale = [
            job_id
            for job_id, job in self._jobs.items()
            if job.finished_at is not None and now - job.finished_at >= JOB_KEEP_SECONDS
        ]
        for job_id in stale:
            self._jobs.pop(job_id, None)
        while len(self._jobs) > MAX_JOBS:
            if not self._drop_oldest_finished():
                break

    def _drop_oldest_finished(self) -> bool:
        finished = [job for job in self._jobs.values() if job.finished_at is not None]
        if not finished:
            return False
        oldest = min(finished, key=lambda job: job.finished_at or 0)
        self._jobs.pop(oldest.id, None)
        return True

    async def _model(self, level: EffortLevel, chosen: bool) -> str:
        """The site's own model from the settings, unless the site asked for a level."""
        if self.settings.onyx_site_model and not chosen:
            return str(self.settings.onyx_site_model)
        choose = getattr(self.llm, "choose", None)
        return (await choose(level)).model if choose else model_of(self.settings, level)

    async def _strengthen(
        self, message: dict[str, Any], messages: list[dict[str, Any]], level: EffortLevel, model: str, left: float, spent: float
    ) -> None:
        """A second look and a reading of the code, when the site asked for such a level and there is time for it.

        The key of the site never runs code: here it is only read for mistakes.
        """

        async def ask(rows: list[dict[str, str]], name: str = model) -> str:
            data = await self.llm.complete(rows, model=name, options={"temperature": 0.2, "num_predict": level.num_predict})
            return str((data.get("message") or {}).get("content") or "")

        async def fix(rows: list[dict[str, str]]) -> str:
            return await ask(rows, self.settings.onyx_coder_model)

        first = str(message["content"])
        # Преработеният отговор се пише толкова дълго, колкото първия. Без време за това остава първият.
        if level.second_pass != "always" or left < 1.5 * spent + 5:
            return
        try:
            async with asyncio.timeout(left - 3):
                if worth_second_look(first):
                    said = await second_look(ask, messages, first)
                    if said and not calls_in_text(said)[1]:
                        message["content"] = self._own(messages, strip_cjk(said) if not cjk_wanted(messages) else said)
                if level.code_check:
                    task = next((str(row["content"]) for row in reversed(messages) if row["role"] == "user"), "")
                    message["content"] = await check_code(str(message["content"]), task, fix, None)
        except TimeoutError:
            log.info("нямаше време за преглед на отговора")
        except Exception:  # noqa: BLE001 - първият отговор остава
            log.exception("прегледът на отговора не успя")

    def _own(self, messages: list[dict[str, Any]], text: str) -> str:
        return own_name(text, subject=about_models([str(row["content"]) for row in messages if row["role"] == "user"]))

    async def _ask(
        self, messages: list[dict[str, Any]], tools: list[dict[str, Any]], body: SiteChatRequest, model: str
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        options = {"temperature": body.temperature, "num_predict": body.max_tokens}
        data = await self.llm.complete(with_tools(messages, tools), model=model, options=options)
        raw = data.get("message") or {}
        known = _tools_by_name(tools)
        written = str(raw.get("content") or "")
        content, asked = calls_in_text(written) if known else (written, [])
        repaired = [repair_call(str(call.get("name") or ""), call.get("arguments"), known) for call in asked]
        calls = [call for call in repaired if call]
        if known and written.strip() and not calls and not content:
            content = "Не успях да избера правилното действие. Кажи ми го с малко повече подробности."
        if CJK.search(content) and not cjk_wanted(messages):
            content = strip_cjk(content) if calls else await self._finish(messages, model, content)
        message: dict[str, Any] = {"role": "assistant", "content": self._own(messages, content).strip() or None}
        if calls:
            message["tool_calls"] = [
                {
                    "id": f"call_{uuid4().hex[:16]}",
                    "type": "function",
                    "function": {"name": call["name"], "arguments": json.dumps(call["arguments"], ensure_ascii=False)},
                }
                for call in calls
            ]
        elif not message["content"]:
            raise SiteChatError(502, "empty", "Локалният модел върна празен отговор. Опитай пак.")
        prompt, answer = int(data.get("prompt_eval_count") or 0), int(data.get("eval_count") or 0)
        usage = {"prompt_tokens": prompt, "completion_tokens": answer, "total_tokens": prompt + answer}
        return message, {**usage, "reason": "length" if data.get("done_reason") == "length" else "stop"}

    async def _finish(self, messages: list[dict[str, Any]], model: str, content: str) -> str:
        kept = before_cjk(content)
        return kept + "".join([part async for part in self.llm.continue_from(messages, model, kept)])


# --------------------------------------------------------------------------- the route


def build_router(settings: Any, chat: SiteChat) -> APIRouter:
    router = APIRouter()
    reading = asyncio.Semaphore(1)

    def allowed(authorization: str | None) -> bool:
        given = (authorization or "").removeprefix("Bearer ").strip()
        # Токенът за сайта отваря само този адрес. Главният също работи, но на сайта му мястото не е.
        tokens = [settings.onyx_site_token, settings.onyx_api_token]
        return any(token and token != "CHANGE_ME" and secrets.compare_digest(given.encode(), token.encode()) for token in tokens)

    async def read(request: Request, authorization: str | None, limit: int) -> bytes:
        if not allowed(authorization):
            raise SiteChatError(401, "auth", "Невалиден ключ за Onyx.")
        raw = bytearray()
        async for chunk in request.stream():
            raw += chunk
            if len(raw) > limit:
                raise SiteChatError(413, "too_long", "Заявката е твърде голяма.")
        return bytes(raw)

    @router.post("/api/v1/files/text")
    async def file_text(request: Request, authorization: str | None = Header(default=None)) -> JSONResponse:
        """The body is the file itself. The text comes back, the file is not kept."""
        try:
            data = await read(request, authorization, MAX_BYTES)
            async with reading:
                return JSONResponse({"ok": True, **await asyncio.to_thread(read_file_text, data)})
        except FileTextError as exc:
            return SiteChatError(422, "unreadable", str(exc)).response()
        except SiteChatError as exc:
            return exc.response()

    @router.post("/api/v1/chat/completions")
    async def completions(request: Request, authorization: str | None = Header(default=None)) -> JSONResponse:
        try:
            raw = await read(request, authorization, MAX_BODY)
            try:
                body = SiteChatRequest.model_validate_json(raw)
            except ValidationError as exc:
                raise SiteChatError(422, "bad_request", f"Невалидна заявка: {exc.error_count()} грешки.") from exc
            return JSONResponse(await _while_connected(request, chat.answer(body)))
        except SiteChatError as exc:
            return exc.response()

    @router.post("/api/v1/chat/jobs")
    async def submit_job(request: Request, authorization: str | None = Header(default=None)) -> JSONResponse:
        """Same question as /chat/completions, but the site gets a number at once and reads the answer later."""
        try:
            raw = await read(request, authorization, MAX_BODY)
            try:
                body = SiteChatRequest.model_validate_json(raw)
            except ValidationError as exc:
                raise SiteChatError(422, "bad_request", f"Невалидна заявка: {exc.error_count()} грешки.") from exc
            return JSONResponse({"id": await chat.submit(body)}, status_code=202)
        except SiteChatError as exc:
            return exc.response()

    @router.get("/api/v1/chat/jobs/{job_id}")
    async def job_status(job_id: str, authorization: str | None = Header(default=None)) -> JSONResponse:
        try:
            if not allowed(authorization):
                raise SiteChatError(401, "auth", "Невалиден ключ за Onyx.")
            return JSONResponse(chat.job(job_id))
        except SiteChatError as exc:
            return exc.response()

    @router.delete("/api/v1/chat/jobs/{job_id}")
    async def job_cancel(job_id: str, authorization: str | None = Header(default=None)) -> JSONResponse:
        try:
            if not allowed(authorization):
                raise SiteChatError(401, "auth", "Невалиден ключ за Onyx.")
            await chat.cancel(job_id)
            return JSONResponse({"ok": True})
        except SiteChatError as exc:
            return exc.response()

    return router


async def _while_connected(request: Request, work: Any) -> Any:
    """When the site stops waiting, the model stops working."""
    task = asyncio.ensure_future(work)
    try:
        while not (await asyncio.wait({task}, timeout=1.0))[0]:
            if await request.is_disconnected():
                raise SiteChatError(499, "closed", "Връзката беше прекъсната.")
        return await task
    finally:
        if not task.done():
            task.cancel()
            with suppress(asyncio.CancelledError, SiteChatError):
                await task
