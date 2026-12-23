"""Notion, Slack and GitHub through their own REST addresses."""

from __future__ import annotations

import re
from typing import Any

from core.connector_base import SYNC_LIMIT, BaseAdapter, Changes, ConnectorError, item, limit_of, need, text_of, title_of

NOTION = "https://api.notion.com/v1"
SLACK = "https://slack.com/api"
GITHUB = "https://api.github.com"
_NOTION_ID = re.compile(r"([0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})(?:[?#].*)?$", re.IGNORECASE)
_PLAIN_BLOCKS = {"paragraph"}


class NotionAdapter(BaseAdapter):
    provider = "notion"
    name = "Notion"
    writes = ("create", "update")
    two_way = True
    rich = True

    def headers(self) -> dict[str, str]:
        return {**super().headers(), "Notion-Version": "2022-06-28"}

    def health(self) -> dict[str, Any]:
        data = self.request("GET", f"{NOTION}/users/me")
        return {"ok": True, "account": (data.get("bot") or {}).get("workspace_name") or data.get("name") or data.get("id")}

    @staticmethod
    def _id(value: Any) -> str:
        """An address copied from the browser is as good as the number."""
        found = _NOTION_ID.search(str(value or "").strip())
        if not found:
            raise ConnectorError("не разпознавам страницата в Notion; копирай адреса ѝ")
        return found[1].replace("-", "").lower()

    @staticmethod
    def _title(row: dict[str, Any]) -> str:
        for value in (row.get("properties") or {}).values():
            if isinstance(value, dict) and value.get("type") == "title":
                return "".join(str(bit.get("plain_text") or (bit.get("text") or {}).get("content") or "") for bit in value.get("title") or [])
        return ""

    def _item(self, row: dict[str, Any], body: str | None = None, rich: bool = False) -> dict[str, Any]:
        page_id = str(row.get("id") or "").replace("-", "")
        return item(page_id, self._title(row), body, row.get("last_edited_time"), kind="page", complete=body is not None, url=row.get("url"), rich=rich or None)

    def _pages(self, query: str, most: int) -> tuple[list[dict[str, Any]], bool]:
        rows: list[dict[str, Any]] = []
        token = None
        while len(rows) < most:
            body = {"page_size": min(100, most - len(rows)), "filter": {"property": "object", "value": "page"}, "sort": {"direction": "descending", "timestamp": "last_edited_time"}}
            data = self.request("POST", f"{NOTION}/search", json_body={**body, **({"query": query} if query else {}), **({"start_cursor": token} if token else {})})
            rows += data.get("results") or []
            token = data.get("next_cursor") if data.get("has_more") else None
            if not token:
                return rows, True
        return rows[:most], False

    def do_list(self, args: dict[str, Any]) -> dict[str, Any]:
        return {"items": [self._item(row) for row in self._pages("", limit_of(args))[0]]}

    def do_search(self, args: dict[str, Any]) -> dict[str, Any]:
        return {"items": [self._item(row) for row in self._pages(need(args, "query", "кажи какво да търся в Notion"), limit_of(args))[0]]}

    def _blocks(self, page_id: str) -> list[dict[str, Any]]:
        blocks: list[dict[str, Any]] = []
        token = None
        for _page in range(10):
            params = {"page_size": 100, **({"start_cursor": token} if token else {})}
            data = self.request("GET", f"{NOTION}/blocks/{page_id}/children", params=params)
            blocks += data.get("results") or []
            token = data.get("next_cursor") if data.get("has_more") else None
            if not token:
                break
        return blocks

    @staticmethod
    def _block_text(block: dict[str, Any]) -> str:
        content = block.get(str(block.get("type") or "")) or {}
        text = "".join(str(bit.get("plain_text") or (bit.get("text") or {}).get("content") or "") for bit in content.get("rich_text") or [])
        return f"{'[x]' if content.get('checked') else '[ ]'} {text}" if block.get("type") == "to_do" else text

    def _read(self, row: dict[str, Any]) -> dict[str, Any]:
        blocks = self._blocks(str(row["id"]).replace("-", ""))
        rich = any(block.get("type") not in _PLAIN_BLOCKS or block.get("has_children") for block in blocks)
        return self._item(row, "\n".join(self._block_text(block) for block in blocks), rich)

    def do_read(self, args: dict[str, Any]) -> dict[str, Any]:
        page_id = self._id(need(args, "id", "кажи коя страница: първо я потърси или изброй"))
        return {"item": self._read(self.request("GET", f"{NOTION}/pages/{page_id}"))}

    @staticmethod
    def _paragraphs(text: str) -> list[dict[str, Any]]:
        lines = [line[start : start + 1900] for line in text.splitlines() if line.strip() for start in range(0, len(line), 1900)]
        return [{"object": "block", "type": "paragraph", "paragraph": {"rich_text": [{"type": "text", "text": {"content": line}}]}} for line in lines]

    def _append(self, page_id: str, blocks: list[dict[str, Any]]) -> None:
        for start in range(0, len(blocks), 100):
            self.request("PATCH", f"{NOTION}/blocks/{page_id}/children", json_body={"children": blocks[start : start + 100]})

    def do_create(self, args: dict[str, Any]) -> dict[str, Any]:
        parent = args.get("parent") or self.credentials.get("parent_page")
        if not parent:
            raise ConnectorError("кажи под коя страница в Notion да я сложа: копирай адреса ѝ")
        if not title_of(args):
            raise ConnectorError("кажи заглавието на страницата")
        parent_id, place, field = self._id(parent), "page_id", "title"
        if self.call("GET", f"{NOTION}/pages/{parent_id}", missing_ok=True).get("status") == 404:
            # Не е страница, значи може да е база. Там полето за заглавие има свое име.
            columns = self.request("GET", f"{NOTION}/databases/{parent_id}").get("properties") or {}
            place, field = "database_id", next((name for name, column in columns.items() if column.get("type") == "title"), "Name")
        blocks = self._paragraphs(text_of(args))
        body = {"parent": {place: parent_id}, "properties": {field: {"title": [{"text": {"content": title_of(args)[:1900]}}]}}, "children": blocks[:100]}
        data = self.request("POST", f"{NOTION}/pages", json_body=body)
        page_id = str(data.get("id") or "").replace("-", "")
        self._append(page_id, blocks[100:])
        return {"ok": True, "id": page_id, "title": title_of(args), "url": data.get("url"), "done": "страницата е създадена"}

    def do_update(self, args: dict[str, Any]) -> dict[str, Any]:
        """The title is replaced, the text is added at the end. What is written there is never deleted from the chat."""
        page_id = self._id(need(args, "id", "кажи коя страница: първо я потърси или изброй"))
        if not title_of(args) and not text_of(args):
            raise ConnectorError("кажи какво да се промени в страницата")
        page = self.request("GET", f"{NOTION}/pages/{page_id}")
        if title_of(args):
            self._rename(page, title_of(args))
        self._append(page_id, self._paragraphs(text_of(args)))
        return {"ok": True, "id": page_id, "title": title_of(args) or self._title(page), "url": page.get("url"), "done": "страницата е допълнена"}

    def _rename(self, page: dict[str, Any], title: str) -> None:
        field = next((name for name, value in (page.get("properties") or {}).items() if value.get("type") == "title"), "title")
        body = {"properties": {field: {"title": [{"text": {"content": title[:1900]}}]}}}
        self.request("PATCH", f"{NOTION}/pages/{str(page['id']).replace('-', '')}", json_body=body)

    def changes(self, cursor: str | None, known: set[str]) -> Changes:
        rows, whole = self._pages("", SYNC_LIMIT)
        fresh = [row for row in rows if not cursor or str(row.get("last_edited_time") or "") >= cursor or str(row["id"]).replace("-", "") not in known]
        latest = max([str(row.get("last_edited_time") or "") for row in rows] + [cursor or ""]) or None
        return Changes([self._read(row) for row in fresh[:50]], [], latest if len(fresh) <= 50 else cursor, {str(row["id"]).replace("-", "") for row in rows} if whole else None)

    def gone(self, remote_id: str) -> bool:
        answer = self.call("GET", f"{NOTION}/pages/{self._id(remote_id)}", missing_ok=True)
        data = answer.get("data") or {}
        return answer.get("status") == 404 or bool(data.get("archived") or data.get("in_trash"))

    def create_item(self, item: dict[str, Any]) -> dict[str, Any]:
        return self.do_create({"title": item["title"], "text": item["body"]})

    def update_item(self, remote_id: str, item: dict[str, Any]) -> dict[str, Any]:
        """Replace the text of a plain page. The new text is put before the old one is taken away."""
        page_id = self._id(remote_id)
        old = self._blocks(page_id)
        if any(block.get("type") not in _PLAIN_BLOCKS or block.get("has_children") for block in old):
            raise ConnectorError("страницата в Notion има оформление, което щеше да се изгуби; промени я там")
        self._rename(self.request("GET", f"{NOTION}/pages/{page_id}"), item["title"])
        self._append(page_id, self._paragraphs(item["body"]))
        for block in old:
            self.request("DELETE", f"{NOTION}/blocks/{block['id']}")
        return {"id": page_id}


SLACK_ERRORS = {
    "not_in_channel": "добави приложението в канала (в Slack напиши /invite и името му)",
    "channel_not_found": "няма такъв канал или приложението не е в него",
    "missing_scope": "приложението няма нужното право; добави го и го инсталирай отново",
    "ratelimited": "Slack иска да изчакаме малко",
    "msg_too_long": "съобщението е твърде дълго",
    "is_archived": "каналът е архивиран",
}


class SlackAdapter(BaseAdapter):
    provider = "slack"
    name = "Slack"
    writes = ("send",)

    def request(self, method: str, url: str, **rest: Any) -> Any:
        """Slack says „no“ with a green answer: ok is false. That is an error here too."""
        data = super().request(method, url, **rest)
        if data.get("ok") is not True:
            code = str(data.get("error") or "")
            refused = code in {"invalid_auth", "not_authed", "token_revoked", "token_expired", "account_inactive"}
            raise ConnectorError(self.problem(401) if refused else f"Slack: {SLACK_ERRORS.get(code, 'заявката не беше приета')}")
        return data

    def health(self) -> dict[str, Any]:
        data = self.request("POST", f"{SLACK}/auth.test")
        return {"ok": True, "account": data.get("team") or data.get("user")}

    def _channel(self, args: dict[str, Any]) -> tuple[str, str]:
        """The number of the channel. People know only its name."""
        wanted = str(args.get("channel") or self.credentials.get("channel") or "").strip().lstrip("#")
        if not wanted:
            raise ConnectorError("кажи в кой канал в Slack")
        if re.fullmatch(r"[CDG][A-Z0-9]{7,}", wanted):
            return wanted, wanted
        token = None
        for _page in range(10):
            params = {"types": "public_channel,private_channel", "exclude_archived": "true", "limit": 200, **({"cursor": token} if token else {})}
            data = self.request("GET", f"{SLACK}/conversations.list", params=params)
            for row in data.get("channels") or []:
                if str(row.get("name") or "").lower() == wanted.lower():
                    return str(row["id"]), wanted
            token = (data.get("response_metadata") or {}).get("next_cursor")
            if not token:
                break
        raise ConnectorError(f"в Slack няма канал „{wanted}“, който приложението да вижда")

    def _history(self, channel: tuple[str, str], most: int, oldest: str | None = None) -> list[dict[str, Any]]:
        rows: list[dict[str, Any]] = []
        token = None
        while len(rows) < most:
            params = {"channel": channel[0], "limit": min(200, most - len(rows)), **({"oldest": oldest} if oldest else {}), **({"cursor": token} if token else {})}
            data = self.request("GET", f"{SLACK}/conversations.history", params=params)
            rows += data.get("messages") or []
            token = (data.get("response_metadata") or {}).get("next_cursor") if data.get("has_more") else None
            if not token:
                break
        people: dict[str, str] = {}
        return [self._item(row, channel, people) for row in rows[:most] if row.get("text")]

    def _item(self, row: dict[str, Any], channel: tuple[str, str], people: dict[str, str]) -> dict[str, Any]:
        text = str(row.get("text") or "").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
        return item(f"{channel[0]}:{row.get('ts')}", text[:80], text, row.get("ts"), kind="message", channel=channel[1], **{"from": self._person(row, people)})

    def _person(self, row: dict[str, Any], people: dict[str, str]) -> str:
        """The name of who wrote. Without the right to see names the message is shown without one."""
        user = str(row.get("user") or "")
        if not user or row.get("username"):
            return str(row.get("username") or "")
        if user not in people and len(people) < 10:
            try:
                profile = self.request("GET", f"{SLACK}/users.info", params={"user": user}).get("user") or {}
                people[user] = str(profile.get("real_name") or profile.get("name") or "")
            except ConnectorError:
                people[user] = ""
        return people.get(user, "")

    def do_list(self, args: dict[str, Any]) -> dict[str, Any]:
        return {"items": self._history(self._channel(args), limit_of(args))}

    def do_search(self, args: dict[str, Any]) -> dict[str, Any]:
        words = need(args, "query", "кажи какво да търся в канала").lower().split()
        found = [row for row in self._history(self._channel(args), SYNC_LIMIT) if all(word in row["body"].lower() for word in words)]
        return {"items": found[: limit_of(args)], "message": f"Търсено е в последните {SYNC_LIMIT} съобщения на канала."}

    def do_read(self, args: dict[str, Any]) -> dict[str, Any]:
        channel, _, stamp = need(args, "id", "кажи кое съобщение: първо ги изброй").partition(":")
        data = self.request("GET", f"{SLACK}/conversations.replies", params={"channel": channel, "ts": stamp, "limit": 50})
        rows = [self._item(row, (channel, channel), {}) for row in data.get("messages") or []]
        if not rows:
            raise ConnectorError("няма такова съобщение")
        return {"item": rows[0], "replies": rows[1:]}

    def do_send(self, args: dict[str, Any]) -> dict[str, Any]:
        channel, name = self._channel(args)
        if not text_of(args):
            raise ConnectorError("кажи какво да пише в съобщението")
        data = self.request("POST", f"{SLACK}/chat.postMessage", json_body={"channel": channel, "text": text_of(args)})
        result = {"ok": True, "id": f"{channel}:{data.get('ts')}", "to": f"#{name}", "title": text_of(args)[:80], "done": "съобщението е изпратено"}
        try:
            result["url"] = self.request("GET", f"{SLACK}/chat.getPermalink", params={"channel": channel, "message_ts": data.get("ts")}).get("permalink")
        except ConnectorError:
            pass
        return result

    def changes(self, cursor: str | None, known: set[str]) -> Changes:
        rows = self._history(self._channel({}), SYNC_LIMIT, oldest=cursor)
        latest = max([row["id"].partition(":")[2] for row in rows] + [cursor or "0"])
        return Changes(rows, [], latest)


class GitHubAdapter(BaseAdapter):
    provider = "github"
    name = "GitHub"
    writes = ("create", "update", "comment")
    two_way = True

    def headers(self) -> dict[str, str]:
        return {**super().headers(), "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}

    def health(self) -> dict[str, Any]:
        account = self.request("GET", f"{GITHUB}/user").get("login")
        if self.credentials.get("repo"):
            # Верен ключ без достъп до хранилището не върши работа, а грешката иначе идва чак по-късно.
            self.request("GET", self._repo({}))
        return {"ok": True, "account": account}

    def _repo(self, args: dict[str, Any]) -> str:
        repo = str(args.get("repo") or self.credentials.get("repo") or "").strip().removeprefix("https://github.com/").strip("/")
        if not re.fullmatch(r"[\w.-]+/[\w.-]+", repo) or ".." in repo:
            raise ConnectorError("кажи кое хранилище в GitHub, във вида собственик/име")
        return f"{GITHUB}/repos/{repo}"

    @staticmethod
    def _item(row: dict[str, Any]) -> dict[str, Any]:
        state = "затворена" if row.get("state") == "closed" else "отворена"
        return item(row.get("number"), row.get("title"), row.get("body"), row.get("updated_at"), kind="issue", url=row.get("html_url"), state=state)

    def do_list(self, args: dict[str, Any]) -> dict[str, Any]:
        rows = self._issues({"state": "open"}, limit_of(args), args)
        return {"items": [self._item(row) for row in rows]}

    def _issues(self, params: dict[str, Any], most: int, args: dict[str, Any] | None = None) -> list[dict[str, Any]]:
        """The list also has pull requests in it. They are not tasks."""
        rows: list[dict[str, Any]] = []
        for page in range(1, 11):
            data = self.request("GET", f"{self._repo(args or {})}/issues", params={**params, "per_page": 100, "page": page})
            data = data if isinstance(data, list) else []
            rows += [row for row in data if "pull_request" not in row]
            if len(data) < 100 or len(rows) >= most:
                break
        return rows[:most]

    def do_search(self, args: dict[str, Any]) -> dict[str, Any]:
        repo = self._repo(args).removeprefix(f"{GITHUB}/repos/")
        query = f"{need(args, 'query', 'кажи какво да търся в задачите')} repo:{repo} is:issue"
        data = self.request("GET", f"{GITHUB}/search/issues", params={"q": query, "per_page": limit_of(args)})
        return {"items": [self._item(row) for row in data.get("items") or []]}

    def _issue(self, args: dict[str, Any]) -> str:
        number = need(args, "id", "кажи номера на задачата").lstrip("#")
        if not number.isdigit():
            raise ConnectorError("номерът на задачата е число")
        return f"{self._repo(args)}/issues/{number}"

    def do_read(self, args: dict[str, Any]) -> dict[str, Any]:
        url = self._issue(args)
        comments = self.request("GET", f"{url}/comments", params={"per_page": 50})
        notes = [{"from": (row.get("user") or {}).get("login"), "body": row.get("body")} for row in comments] if isinstance(comments, list) else []
        return {"item": self._item(self.request("GET", url)), "comments": notes}

    def do_create(self, args: dict[str, Any]) -> dict[str, Any]:
        if not title_of(args):
            raise ConnectorError("кажи заглавието на задачата")
        data = self.request("POST", f"{self._repo(args)}/issues", json_body={"title": title_of(args), "body": text_of(args)})
        return self._done(data, "задачата е създадена")

    def do_update(self, args: dict[str, Any]) -> dict[str, Any]:
        body = {name: value for name, value in (("title", title_of(args)), ("body", text_of(args))) if value}
        state = {"closed": "closed", "затворена": "closed", "open": "open", "отворена": "open"}.get(str(args.get("state") or "").lower())
        body |= {"state": state} if state else {}
        if not body:
            raise ConnectorError("кажи какво да се промени в задачата")
        return self._done(self.request("PATCH", self._issue(args), json_body=body), "задачата е променена")

    def do_comment(self, args: dict[str, Any]) -> dict[str, Any]:
        if not text_of(args):
            raise ConnectorError("кажи какво да пише в коментара")
        data = self.request("POST", f"{self._issue(args)}/comments", json_body={"body": text_of(args)})
        return {"ok": True, "id": str(args["id"]).lstrip("#"), "url": data.get("html_url"), "done": "коментарът е добавен"}

    def _done(self, data: dict[str, Any], what: str) -> dict[str, Any]:
        return {"ok": True, "id": str(data.get("number") or ""), "title": data.get("title"), "url": data.get("html_url"), "done": what}

    def changes(self, cursor: str | None, known: set[str]) -> Changes:
        params = {"state": "all", "sort": "updated", "direction": "asc", "since": cursor} if cursor else {"state": "open", "sort": "updated", "direction": "asc"}
        rows = self._issues(params, SYNC_LIMIT)
        latest = max([str(row.get("updated_at") or "") for row in rows] + [cursor or ""]) or None
        return Changes([self._item(row) for row in rows], [], latest)

    def create_item(self, item: dict[str, Any]) -> dict[str, Any]:
        return self.do_create({"title": item["title"], "text": item["body"]})

    def update_item(self, remote_id: str, item: dict[str, Any]) -> dict[str, Any]:
        return self.request("PATCH", self._issue({"id": remote_id}), json_body={"title": item["title"], "body": item["body"]})

