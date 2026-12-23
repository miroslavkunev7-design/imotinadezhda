"""Background answers for the site chat: a number at once, the result later, the same queue as /chat/completions."""

from __future__ import annotations

import asyncio
from dataclasses import replace

import httpx
import pytest
from fastapi import FastAPI

from core import effort
from core.site_chat import JOB_KEEP_SECONDS, MAX_JOBS, MAX_WAITING, SiteChat, build_router
from tests.test_stage16_site_chat import Model

JOBS = "/api/v1/chat/jobs"
COMPLETIONS = "/api/v1/chat/completions"
HEAD = {"Authorization": "Bearer site-only"}
BODY = {"messages": [{"role": "user", "content": "Здравей"}], "effort": "basic", "deadline_ms": 1000}


@pytest.fixture
def site(settings):
    settings.onyx_site_token = "site-only"

    def make(model: Model) -> tuple[FastAPI, SiteChat]:
        chat = SiteChat(settings, model)
        app = FastAPI()
        app.include_router(build_router(settings, chat))
        return app, chat

    return make


def client_for(app: FastAPI) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")


async def wait_done(client: httpx.AsyncClient, job_id: str, timeout: float = 4) -> dict:
    deadline = asyncio.get_running_loop().time() + timeout
    last: dict = {}
    while asyncio.get_running_loop().time() < deadline:
        last = (await client.get(f"{JOBS}/{job_id}", headers=HEAD)).json()
        if last.get("status") in {"done", "error"}:
            return last
        await asyncio.sleep(0.02)
    raise AssertionError(last)


def test_submit_wait_and_read_the_finished_answer(site) -> None:
    async def run() -> None:
        app, _chat = site(Model({"content": "Готово."}))
        async with client_for(app) as client:
            submitted = await client.post(JOBS, headers=HEAD, json=BODY)
            assert submitted.status_code == 202
            job_id = submitted.json()["id"]
            assert len(job_id) == 36
            done = await wait_done(client, job_id)
            assert done["status"] == "done" and done["error"] is None
            assert done["result"]["object"] == "chat.completion"
            assert done["result"]["choices"][0]["message"]["content"] == "Готово."
            assert done["result"]["model"] == "Onyx 7.3"

    asyncio.run(run())


def test_site_deadline_does_not_cut_a_background_job(site) -> None:
    async def run() -> None:
        model = Model({"content": "Късно, но готово."})
        model.pause = 1.2
        app, _chat = site(model)
        async with client_for(app) as client:
            job_id = (await client.post(JOBS, headers=HEAD, json=BODY)).json()["id"]
            done = await wait_done(client, job_id, timeout=4)
            assert done["status"] == "done"
            assert done["result"]["choices"][0]["message"]["content"] == "Късно, но готово."

    asyncio.run(run())


def test_queue_wait_does_not_eat_the_level_timeout(site, monkeypatch) -> None:
    async def run() -> None:
        # Първата държи реда 2 s. Втората има 1 s за работа: ако чакането влизаше в срока, тя би изтекла.
        model = Model({"content": "първи"}, {"content": "втори"})
        model.pause = 2.0
        app, _chat = site(model)
        jobs = {"n": 0}
        real = effort.get_level

        def by_job(value):
            base = real(value)
            # prepare + run за първата задача; после prepare + run за втората
            jobs["n"] += 1
            return replace(base, total_seconds=10 if jobs["n"] <= 2 else 1)

        monkeypatch.setattr("core.site_chat.get_level", by_job)
        async with client_for(app) as client:
            first = (await client.post(JOBS, headers=HEAD, json={**BODY, "deadline_ms": 5000})).json()["id"]
            deadline = asyncio.get_running_loop().time() + 2
            while asyncio.get_running_loop().time() < deadline:
                if (await client.get(f"{JOBS}/{first}", headers=HEAD)).json()["status"] == "running":
                    break
                await asyncio.sleep(0.02)
            model.pause = 0.05
            second = (await client.post(JOBS, headers=HEAD, json={**BODY, "deadline_ms": 5000})).json()["id"]
            assert (await wait_done(client, first, timeout=5))["status"] == "done"
            done = await wait_done(client, second, timeout=5)
            assert done["status"] == "done"
            assert done["result"]["choices"][0]["message"]["content"] == "втори"

    asyncio.run(run())


def test_model_error_becomes_job_error(site) -> None:
    async def run() -> None:
        app, _chat = site(Model(httpx.ConnectError("няма връзка")))
        async with client_for(app) as client:
            job_id = (await client.post(JOBS, headers=HEAD, json=BODY)).json()["id"]
            done = await wait_done(client, job_id)
            assert done["status"] == "error" and done["result"] is None
            assert done["error"] == {"code": "offline", "message": "Локалният модел в момента не е достъпен."}

    asyncio.run(run())


def test_level_timeout_becomes_job_error(site, monkeypatch) -> None:
    async def run() -> None:
        model = Model({"content": "няма да стигне"})
        model.pause = 2
        app, _chat = site(model)
        real = effort.get_level

        def short(value):
            return replace(real(value), total_seconds=1)

        monkeypatch.setattr("core.site_chat.get_level", short)
        async with client_for(app) as client:
            job_id = (await client.post(JOBS, headers=HEAD, json={**BODY, "deadline_ms": 240_000})).json()["id"]
            done = await wait_done(client, job_id, timeout=4)
            assert done["status"] == "error" and done["error"]["code"] == "timeout"
            assert model.cancelled == 1

    asyncio.run(run())


def test_unknown_number_is_missing_and_key_is_required(site) -> None:
    async def run() -> None:
        app, _chat = site(Model())
        async with client_for(app) as client:
            assert (await client.post(JOBS, json=BODY)).status_code == 401
            assert (await client.get(f"{JOBS}/not-a-job")).status_code == 401
            missing = await client.get(f"{JOBS}/00000000-0000-4000-8000-000000000000", headers=HEAD)
            assert missing.status_code == 404 and missing.json()["error"]["code"] == "not_found"
            assert (await client.delete(f"{JOBS}/00000000-0000-4000-8000-000000000000", headers=HEAD)).status_code == 404

    asyncio.run(run())


def test_full_queue_is_refused_for_jobs_and_completions(site) -> None:
    async def run() -> None:
        model = Model()
        model.pause = 0.4
        app, _chat = site(model)
        async with client_for(app) as client:
            ids = []
            for _ in range(MAX_WAITING):
                ids.append((await client.post(JOBS, headers=HEAD, json=BODY)).json()["id"])
            busy = await client.post(JOBS, headers=HEAD, json=BODY)
            assert busy.status_code == 429 and busy.json()["error"]["code"] == "busy"
            blocked = await client.post(COMPLETIONS, headers=HEAD, json={**BODY, "deadline_ms": 5000})
            assert blocked.status_code == 429
            for job_id in ids:
                assert (await wait_done(client, job_id, timeout=4))["status"] == "done"

    asyncio.run(run())


def test_delete_frees_the_queue(site) -> None:
    async def run() -> None:
        model = Model({"content": "след спирането"})
        model.pause = 1.5
        app, chat = site(model)
        async with client_for(app) as client:
            job_id = (await client.post(JOBS, headers=HEAD, json={**BODY, "deadline_ms": 5000})).json()["id"]
            deadline = asyncio.get_running_loop().time() + 2
            status = ""
            while asyncio.get_running_loop().time() < deadline:
                status = (await client.get(f"{JOBS}/{job_id}", headers=HEAD)).json()["status"]
                if status == "running":
                    break
                await asyncio.sleep(0.02)
            assert status == "running"
            assert (await client.delete(f"{JOBS}/{job_id}", headers=HEAD)).status_code == 200
            assert (await client.get(f"{JOBS}/{job_id}", headers=HEAD)).status_code == 404
            assert chat._waiting == 0
            assert model.cancelled == 1
            model.pause = 0
            reply = await client.post(COMPLETIONS, headers=HEAD, json={**BODY, "deadline_ms": 5000})
            assert reply.status_code == 200
            assert reply.json()["choices"][0]["message"]["content"] == "след спирането"

    asyncio.run(run())


def test_finished_job_expires_after_an_hour(site) -> None:
    async def run() -> None:
        app, chat = site(Model({"content": "Готово."}))
        now = {"t": 1_000_000.0}
        chat.clock = lambda: now["t"]
        async with client_for(app) as client:
            job_id = (await client.post(JOBS, headers=HEAD, json={**BODY, "deadline_ms": 5000})).json()["id"]
            assert (await wait_done(client, job_id))["status"] == "done"
            now["t"] += JOB_KEEP_SECONDS - 1
            assert (await client.get(f"{JOBS}/{job_id}", headers=HEAD)).json()["status"] == "done"
            now["t"] += 2
            assert (await client.get(f"{JOBS}/{job_id}", headers=HEAD)).status_code == 404

    asyncio.run(run())


def test_oldest_finished_job_leaves_when_fifty_are_kept(site) -> None:
    async def run() -> None:
        app, chat = site(Model())
        ids = []
        async with client_for(app) as client:
            for _ in range(MAX_JOBS + 1):
                job_id = (await client.post(JOBS, headers=HEAD, json={**BODY, "deadline_ms": 5000})).json()["id"]
                assert (await wait_done(client, job_id))["status"] == "done"
                ids.append(job_id)
            assert (await client.get(f"{JOBS}/{ids[0]}", headers=HEAD)).status_code == 404
            assert (await client.get(f"{JOBS}/{ids[-1]}", headers=HEAD)).json()["status"] == "done"
            assert len(chat._jobs) == MAX_JOBS

    asyncio.run(run())


def test_plain_completions_still_answers(site) -> None:
    async def run() -> None:
        app, _chat = site(Model({"content": "Здравей!"}))
        async with client_for(app) as client:
            reply = await client.post(COMPLETIONS, headers=HEAD, json={"messages": [{"role": "user", "content": "Здравей"}]})
            assert reply.status_code == 200
            assert reply.json()["choices"][0]["message"]["content"] == "Здравей!"

    asyncio.run(run())
