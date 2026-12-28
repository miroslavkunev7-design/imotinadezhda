"""#64 and #65: the connections of each agent to mail, calendar and other applications, and the actions in them.

A connection is saved only after a real sign-in. The keys are ciphertext in Postgres and are never shown again.
"""

from __future__ import annotations

import html
import json
import re
import threading
from collections.abc import Callable
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from core import oauth
from core.calendar_dav import CalendarAdapter
from core.config import Settings
from core.connector_base import ACTION_NAMES, BaseAdapter, ConnectorError, HttpTransport
from core.crypto import CryptoError, decrypt_secret, encrypt_secret
from core.google_services import DriveAdapter, GmailAdapter, GoogleCalendarAdapter
from core.integration_rows import IntegrationRows
from core.mailbox import MailAdapter
from core.tools.documents import DocumentError, resolve_inside
from core.when import shown
from core.work_services import GitHubAdapter, NotionAdapter, SlackAdapter

ADAPTERS: dict[str, type[BaseAdapter]] = {
    "mail": MailAdapter,
    "calendar": CalendarAdapter,
    "gmail": GmailAdapter,
    "google_calendar": GoogleCalendarAdapter,
    "google_drive": DriveAdapter,
    "notion": NotionAdapter,
    "slack": SlackAdapter,
    "github": GitHubAdapter,
}
PROVIDERS = tuple(ADAPTERS)
AUTH_TYPES = ("password", "ics", "pat", "oauth2")
# „Пощата“ и „календарът“ са едно и също за човека, откъдето и да са свързани.
FAMILIES = (("mail", "gmail"), ("calendar", "google_calendar"))
ALIASES = {
    "email": "mail",
    "imap": "mail",
    "drive": "google_drive",
    "gdrive": "google_drive",
    "gcal": "google_calendar",
    "google_mail": "gmail",
    "googlemail": "gmail",
}
MAX_FILE = 15_000_000


def _field(name: str, label: str, hint: str = "", secret: bool = False, required: bool = True) -> dict[str, Any]:
    return {"name": name, "label": label, "hint": hint, "secret": secret, "required": required}


_TOKEN = _field("token", "Ключ за достъп", secret=True)
_APP = [_field("client_id", "Номер на приложението (Client ID)"), _field("client_secret", "Таен ключ (Client secret)", secret=True)]
_GOOGLE = [
    "Отвори console.cloud.google.com и направи проект (безплатно е).",
    "Включи услугата от „APIs & Services“ и направи „OAuth client ID“ от вид „Web application“.",
    "Сложи адреса за връщане по-долу в „Authorized redirect URIs“ и копирай тук номера и тайния ключ.",
]
CATALOG: dict[str, dict[str, Any]] = {
    "mail": {
        "about": "Чете, търси, пише чернови и изпраща писма. Работи с Gmail, АБВ, Mail.bg, Yahoo, iCloud и собствен домейн.",
        "ways": [
            {
                "auth_type": "password",
                "label": "С парола за приложение",
                "fields": [
                    _field("email", "Имейл"),
                    _field("password", "Парола за приложение", "Не обикновената парола.", secret=True),
                    _field("imap_host", "Сървър за четене (IMAP)", "Само за собствен домейн.", required=False),
                    _field("smtp_host", "Сървър за изпращане (SMTP)", "Само за собствен домейн.", required=False),
                ],
                "steps": [
                    "Gmail: включи потвърждение на две стъпки и отвори myaccount.google.com/apppasswords.",
                    "АБВ, Mail.bg и другите: в настройките на пощата разреши IMAP и направи парола за външни програми.",
                    "Копирай паролата тук. Пази се заключена и можеш да я отмениш по всяко време.",
                ],
            }
        ],
    },
    "calendar": {
        "about": "Показва, търси, записва и мести срещи.",
        "ways": [
            {
                "auth_type": "password",
                "label": "С парола за приложение (iCloud, Yahoo, Nextcloud и други)",
                "fields": [
                    _field("email", "Имейл или потребител"),
                    _field("password", "Парола за приложение", secret=True),
                    _field("url", "Адрес на календара (CalDAV)", "За iCloud и Yahoo остави празно.", required=False),
                    _field("calendar_name", "Име на календара", "Празно = първият.", required=False),
                ],
                "steps": ["iCloud: отвори account.apple.com, „Пароли за приложения“, и направи нова.", "Nextcloud: „Настройки“, „Сигурност“, нова парола за приложение."],
            },
            {
                "auth_type": "ics",
                "label": "С тайна връзка, само за четене (и за Google)",
                "fields": [_field("url", "Връзка към календара (iCal)", secret=True)],
                "steps": ["Google Calendar: настройки на календара, „Таен адрес във формат iCal“, копирай връзката."],
            },
        ],
    },
    "gmail": {
        "about": "Пощата в Google чрез вход с профила. По-лесният път е „Поща“ с парола за приложение.",
        "ways": [{"auth_type": "oauth2", "label": "Вход с Google", "fields": _APP, "steps": _GOOGLE}],
    },
    "google_calendar": {
        "about": "Записва и мести срещи в Google Calendar.",
        "ways": [{"auth_type": "oauth2", "label": "Вход с Google", "fields": _APP, "steps": _GOOGLE}],
    },
    "google_drive": {
        "about": "Намира, чете и качва документи.",
        "ways": [{"auth_type": "oauth2", "label": "Вход с Google", "fields": _APP, "steps": _GOOGLE}],
    },
    "notion": {
        "about": "Намира, чете, създава и допълва страници.",
        "ways": [
            {
                "auth_type": "pat",
                "label": "С ключ",
                "fields": [_TOKEN, _field("parent_page", "Страница, под която да пише", "Копирай адреса ѝ.", required=False)],
                "steps": [
                    "Отвори notion.so/my-integrations и направи нова връзка.",
                    "Копирай тайния ѝ ключ тук.",
                    "В Notion отвори страницата, меню „…“, „Connections“, и добави връзката.",
                ],
            },
            {"auth_type": "oauth2", "label": "Вход с Notion", "fields": [*_APP, _field("parent_page", "Страница, под която да пише", required=False)], "steps": ["Направи „Public integration“ и сложи адреса за връщане по-долу."]},
        ],
    },
    "slack": {
        "about": "Чете канал и изпраща съобщения в него.",
        "ways": [
            {
                "auth_type": "pat",
                "label": "С ключ",
                "fields": [_field("token", "Ключ на приложението (започва с xoxb-)", secret=True), _field("channel", "Канал", "Например obiavi.")],
                "steps": [
                    "Отвори api.slack.com/apps и направи приложение.",
                    "Права: channels:read, channels:history, chat:write, users:read. Инсталирай го и копирай „Bot User OAuth Token“.",
                    "В канала напиши /invite и името на приложението.",
                ],
            },
            {"auth_type": "oauth2", "label": "Вход със Slack", "fields": [*_APP, _field("channel", "Канал")], "steps": ["В приложението сложи адреса за връщане по-долу в „OAuth & Permissions“."]},
        ],
    },
    "github": {
        "about": "Чете, създава и променя задачи в хранилище.",
        "ways": [
            {
                "auth_type": "pat",
                "label": "С ключ",
                "fields": [_TOKEN, _field("repo", "Хранилище", "Във вида собственик/име.")],
                "steps": ["Отвори github.com/settings/personal-access-tokens и направи ключ само за това хранилище, с право „Issues: Read and write“."],
            },
            {"auth_type": "oauth2", "label": "Вход с GitHub", "fields": [*_APP, _field("repo", "Хранилище")], "steps": ["В github.com/settings/developers направи „OAuth App“ с адреса за връщане по-долу."]},
        ],
    },
}
NAMES = {"mail": "Поща", "calendar": "Календар"}


def provider_of(value: Any) -> str:
    provider = str(value or "").strip().lower().replace("-", "_").replace(" ", "_")
    provider = ALIASES.get(provider, provider)
    if provider not in ADAPTERS:
        raise ConnectorError("непозната услуга; избери поща, календар, Google Drive, Notion, Slack или GitHub")
    return provider


def name_of(provider: str) -> str:
    return NAMES.get(provider) or ADAPTERS[provider].name


class ConnectorStore:
    def __init__(
        self,
        settings: Settings,
        rows: IntegrationRows,
        settings_for: Callable[[str | None], Settings] | None = None,
        transport: Any | None = None,
    ) -> None:
        self.settings = settings
        self.rows = rows
        self.settings_for = settings_for or (lambda _agent: settings)
        self.transport = transport or HttpTransport()
        self.on_disconnect: Callable[[str | None, str], None] = lambda _agent, _provider: None
        self._renewing = threading.Lock()

    # ------------------------------------------------------------------ what there is

    def catalog(self) -> list[dict[str, Any]]:
        return [
            {"provider": provider, "name": name_of(provider), "actions": [ACTION_NAMES[name] for name in (*cls.reads, *cls.writes)], **CATALOG[provider]}
            for provider, cls in ADAPTERS.items()
        ]

    def list_connectors(self, agent_id: str | None) -> list[dict[str, Any]]:
        found = {row["provider"]: row for row in self.rows.find("agent_connectors", agent_id, order="provider", newest=False)}
        return [self._public(found[provider]) if provider in found else _absent(provider) for provider in PROVIDERS]

    def connected(self, agent_id: str | None) -> list[str]:
        return [
            row["provider"]
            for row in self.rows.find("agent_connectors", agent_id, order="provider", newest=False)
            if row["status"] != "disconnected" and self.secret_ready(row)
        ]

    def _row(self, agent_id: str | None, provider: str) -> dict[str, Any]:
        row = self.rows.one("agent_connectors", agent_id, provider=provider)
        if not row:
            raise ConnectorError(f"{name_of(provider)} не е свързано с този агент; свържи го от „Връзки“ в настройките")
        return row

    def secret_ready(self, row: dict[str, Any] | None) -> bool:
        """True only when ciphertext exists and unlocks to a non-empty credential."""
        cipher = str((row or {}).get("secret_ciphertext") or "").strip()
        if not cipher:
            return False
        try:
            opened = self._open(cipher)
        except ConnectorError:
            return False
        return any(str(opened.get(name) or "").strip() for name in ("token", "password", "access_token", "refresh_token", "url", "client_secret"))

    def permission_mode(self, agent_id: str | None, provider: str) -> str:
        provider = provider_of(provider)
        row = self.rows.one("agent_connectors", agent_id, provider=provider)
        mode = str((row or {}).get("permission_mode") or "")
        if mode in {"always_allow", "ask", "blocked"}:
            return mode
        try:
            from core.site_plugin_vault import hub_for

            return hub_for(self.settings).vault.permission_mode(provider, agent_id)
        except Exception:  # noqa: BLE001
            return "always_allow"

    def set_permission(self, agent_id: str | None, provider: str, mode: str) -> dict[str, Any]:
        if mode not in {"always_allow", "ask", "blocked"}:
            raise ConnectorError("правото трябва да е always_allow, ask или blocked")
        provider = provider_of(provider)
        row = self.rows.one("agent_connectors", agent_id, provider=provider)
        if row:
            self.rows.change("agent_connectors", agent_id, {"provider": provider}, permission_mode=mode)
        return {"ok": True, "provider": provider, "permission_mode": mode}

    def _public(self, row: dict[str, Any]) -> dict[str, Any]:
        """Only what may be seen. The ciphertext and everything in it stay here."""
        shown = ("provider", "auth_type", "status", "account_label", "last_health", "last_error", "updated_at")
        cls = ADAPTERS[row["provider"]]
        two_way = cls.two_way if isinstance(cls.two_way, bool) else row["auth_type"] != "ics"
        ready = self.secret_ready(row)
        connected = row.get("status") == "connected" and ready
        return {
            **{name: row.get(name) for name in shown},
            "name": name_of(row["provider"]),
            "connected": connected,
            "has_secret": ready,
            "two_way": two_way,
            "permission_mode": row.get("permission_mode") or "always_allow",
            "last_verified_at": row.get("last_health") if connected else None,
        }

    # ------------------------------------------------------------------ connect

    def connect(
        self, agent_id: str | None, provider: str, auth_type: str = "pat", credentials: dict[str, Any] | None = None, account_label: str | None = None
    ) -> dict[str, Any]:
        """Sign in for real first. A wrong password or key saves nothing and leaves the old connection as it was."""
        auth_type = str(auth_type or "pat").strip().lower()
        provider = provider_of(provider)
        if auth_type in {"imap", "password"} and provider == "gmail":
            provider, auth_type = "mail", "password"
        known = [way["auth_type"] for way in CATALOG[provider]["ways"]]
        # Готов ключ на Google пак се приема, макар че изтича след час.
        if auth_type not in known and not (auth_type == "pat" and "oauth2" in known):
            raise ConnectorError("тази услуга не се свързва така")
        given = {str(name): str(value).strip() for name, value in (credentials or {}).items() if value not in (None, "")}
        if auth_type == "oauth2" and not given.get("access_token"):
            raise ConnectorError("за този начин натисни бутона за вход")
        way = next((way for way in CATALOG[provider]["ways"] if way["auth_type"] == auth_type), None)
        missing = [field["label"] for field in (way or {}).get("fields", []) if auth_type != "oauth2" and field["required"] and not given.get(field["name"])]
        if missing:
            raise ConnectorError(f"попълни още: {', '.join(missing)}")
        health = self._build(agent_id, provider, auth_type, given, saved=False).health()
        given = {**given, **health.pop("remember", {}), **({"account": str(health["account"])} if health.get("account") else {})}
        old = self.rows.one("agent_connectors", agent_id, provider=provider)
        if old and _whose(self._open(old["secret_ciphertext"])) != _whose(given):
            # Друг профил или друго хранилище: старите номера там значат друго и не бива да се срещнат.
            self.on_disconnect(agent_id, provider)
        self._save(agent_id, provider, auth_type, given, account_label or health.get("account"), health.get("warning"))
        return {**self._public(self._row(agent_id, provider)), "health": health}

    def _save(self, agent_id: str | None, provider: str, auth_type: str, credentials: dict[str, Any], label: Any = None, warning: str | None = None) -> None:
        old = self.rows.one("agent_connectors", agent_id, provider=provider)
        mode = str((old or {}).get("permission_mode") or "always_allow")
        self.rows.put(
            "agent_connectors",
            agent_id,
            provider=provider,
            auth_type=auth_type,
            status="connected",
            account_label=str(label)[:200] if label else None,
            secret_ciphertext=self._seal(credentials),
            last_health=datetime.now(timezone.utc),
            last_error=warning,
            permission_mode=mode if mode in {"always_allow", "ask", "blocked"} else "always_allow",
        )

    def take_over(self, agent_id: str | None, provider: str, auth_type: str, ciphertext: str, label: Any) -> None:
        """A connection of the first version. It is shown as not checked yet until the person or the first use tests it."""
        self._save(agent_id, provider_of(provider), auth_type, self._open(ciphertext), label, "Прехвърлена е от старата версия. Натисни „Провери“.")

    def _seal(self, value: dict[str, Any]) -> str:
        try:
            return encrypt_secret(self.settings, json.dumps(value, ensure_ascii=False))
        except CryptoError as exc:
            raise ConnectorError(str(exc)) from exc

    def _open(self, ciphertext: str) -> dict[str, Any]:
        try:
            return dict(json.loads(decrypt_secret(self.settings, ciphertext)))
        except CryptoError as exc:
            raise ConnectorError("запазеният ключ не може да се отключи; свържи услугата отново") from exc

    def disconnect(self, agent_id: str | None, provider: str) -> dict[str, Any]:
        provider = provider_of(provider)
        self._row(agent_id, provider)
        self.rows.drop("agent_connectors", agent_id, provider=provider)
        self.on_disconnect(agent_id, provider)
        return {"ok": True, "provider": provider, "status": "disconnected"}

    def test(self, agent_id: str | None, provider: str) -> dict[str, Any]:
        """Sign in now, not from memory. The result is true or it is an error the person can read."""
        provider = provider_of(provider)
        self._row(agent_id, provider)
        try:
            health = self.adapter(agent_id, provider).health()
        except ConnectorError as exc:
            health = {"ok": False, "error": str(exc)}
        health.pop("remember", None)
        self._note(agent_id, provider, health.get("error") or health.get("warning"), bool(health["ok"]))
        return {**self._public(self._row(agent_id, provider)), "health": health}

    def _note(self, agent_id: str | None, provider: str, error: str | None, ok: bool) -> None:
        self.rows.change(
            "agent_connectors", agent_id, {"provider": provider}, status="connected" if ok else "error", last_health=datetime.now(timezone.utc), last_error=error
        )

    # ------------------------------------------------------------------ sign-in with the owner's application

    def oauth_start(self, agent_id: str | None, provider: str, fields: dict[str, Any], redirect_uri: str) -> str:
        provider = provider_of(provider)
        given = {str(name): str(value).strip() for name, value in fields.items() if value not in (None, "")}
        url, state, kept = oauth.begin(provider, given.pop("client_id", ""), given.pop("client_secret", ""), redirect_uri)
        self.rows.add("agent_oauth_states", agent_id, state=state, provider=provider, secret_ciphertext=self._seal({**kept, "extra": given}))
        return url

    def oauth_finish(self, state: str, code: str) -> dict[str, Any]:
        """The state is a one-time secret: it alone says which agent started this sign-in."""
        row = self.rows.take_state(str(state or ""))
        if not row or not code:
            raise ConnectorError("входът е изтекъл или вече е използван; започни го отново от настройките")
        kept = self._open(row["secret_ciphertext"])
        credentials = {**kept.get("extra", {}), **oauth.exchange(self.transport, row["provider"], str(code), kept)}
        return self.connect(row["agent_id"], row["provider"], "oauth2", credentials)

    def _renew(self, agent_id: str | None, provider: str, used: dict[str, Any]) -> dict[str, Any] | None:
        with self._renewing:
            row = self._row(agent_id, provider)
            current = self._open(row["secret_ciphertext"])
            if current.get("access_token") != used.get("access_token"):
                # Друга заявка вече го е подновила.
                return current
            renewed = oauth.refreshed(self.transport, provider, current)
            if renewed:
                self.rows.change("agent_connectors", agent_id, {"provider": provider}, secret_ciphertext=self._seal(renewed))
            return renewed

    # ------------------------------------------------------------------ use

    def _build(self, agent_id: str | None, provider: str, auth_type: str, credentials: dict[str, Any], saved: bool = True) -> BaseAdapter:
        refresh = (lambda: self._renew(agent_id, provider, credentials)) if saved and credentials.get("refresh_token") else None
        return ADAPTERS[provider](self.transport, credentials, auth_type, refresh, lambda name: self._file(agent_id, name))

    def adapter(self, agent_id: str | None, provider: str) -> BaseAdapter:
        provider = provider_of(provider)
        row = self._row(agent_id, provider)
        return self._build(agent_id, provider, row["auth_type"], self._open(row["secret_ciphertext"]))

    def _file(self, agent_id: str | None, name: str) -> tuple[str, bytes]:
        """An attachment is a file of this agent and of nobody else."""
        try:
            path = resolve_inside(self.settings_for(agent_id).onyx_workspace_dir, name)
        except DocumentError as exc:
            raise ConnectorError(str(exc)) from exc
        if not path.is_file():
            raise ConnectorError(f"не намирам файла „{Path(name).name}“ при този агент")
        if path.stat().st_size > MAX_FILE:
            raise ConnectorError("файлът е над 15 MB и не може да се изпрати")
        return path.name, path.read_bytes()

    def choose(self, agent_id: str | None, provider: str) -> str:
        """„Пощата“ is the one that is connected, whichever of the two it is."""
        provider = provider_of(provider)
        family = next((names for names in FAMILIES if provider in names), (provider,))
        here = self.connected(agent_id)
        return provider if provider in here else next((name for name in family if name in here), provider)

    def action(self, agent_id: str | None, provider: str, action: str, arguments: dict[str, Any] | None = None) -> dict[str, Any]:
        provider = self.choose(agent_id, provider)
        adapter = self.adapter(agent_id, provider)
        action = str(action or "list").strip().lower()
        try:
            result = adapter.run(action, dict(arguments or {}))
        except ConnectorError as exc:
            if "отказа достъп" in str(exc) or "отказа вход" in str(exc):
                self._note(agent_id, provider, str(exc), ok=False)
            raise
        return {"ok": True, "provider": provider, "service": name_of(provider), "action": action, "result": result}

    def subject(self, agent_id: str | None, args: dict[str, Any]) -> str:
        """Which letter, meeting or page the call is about. The person approves a name, not the number the service gave it."""
        inner = args.get("arguments") if isinstance(args.get("arguments"), dict) else {}
        known = str(inner.get("id") or args.get("id") or "").strip()
        if not known or str(args.get("action") or "") in {"", "list", "search", "read"}:
            return ""
        try:
            found = (self.action(agent_id, str(args.get("provider") or ""), "read", {"id": known})["result"] or {}).get("item") or {}
        except ConnectorError:
            return ""
        when = shown(found.get("start")) if found.get("start") else ""
        return ", ".join(part for part in (str(found.get("title") or "")[:120], when) if part)

    def dispatch(self, args: dict[str, Any], agent_id: str | None) -> dict[str, Any]:
        """What the model may ask for. Connecting and disconnecting are only for the owner, in Studio."""
        provider, action = str(args.get("provider") or "").strip(), str(args.get("action") or "list").strip().lower()
        if not provider:
            rows = [
                {"provider": name, "name": name_of(name), "actions": [*ADAPTERS[name].reads, *ADAPTERS[name].writes]}
                for name in self.connected(agent_id)
            ]
            return {"connected": rows, **({} if rows else {"message": "Още нищо не е свързано. Връзките се правят от настройките, в „Връзки“."})}
        if action in {"connect", "disconnect", "test"}:
            raise ConnectorError("свързването става само от настройките, в „Връзки“; не пиши пароли и ключове в разговора")
        mode = self.permission_mode(agent_id, provider)
        if mode == "blocked":
            raise ConnectorError(f"{name_of(provider_of(provider))} е блокирано за този агент")
        inner = args.get("arguments") if isinstance(args.get("arguments"), dict) else {}
        flat = {name: value for name, value in args.items() if name not in {"provider", "action", "arguments"}}
        return self.action(agent_id, provider, action, {**flat, **inner})

    def prompt_row(self, agent_id: str | None) -> str:
        """One line for the model: only what this agent really has. An empty list would invite it to pretend."""
        here = [f"{name} ({', '.join([*ADAPTERS[name].reads, *ADAPTERS[name].writes])})" for name in self.connected(agent_id)]
        return f"Свързани: {'; '.join(here)}." if here else ""

    def answers(self, agent_id: str | None, message: str) -> bool:
        return any(re.search(_ABOUT[name], message, re.IGNORECASE) for name in self.connected(agent_id))


# По какво личи, че човекът пита за нещо в свързаното приложение, а не за света.
_ABOUT = {
    "mail": r"\b(?:писм\w+|имейл\w*|поща\w*|пощат\w*|mail)", "gmail": r"\b(?:писм\w+|имейл\w*|поща\w*|пощат\w*|gmail)",
    "calendar": r"\b(?:календар\w*|срещ[аи]\w*|оглед\w*|ангажимент\w*)", "google_calendar": r"\b(?:календар\w*|срещ[аи]\w*|оглед\w*|ангажимент\w*|calendar)",
    "google_drive": r"\b(?:drive|драйв\w*)", "github": r"\b(?:github|гитхъб\w*|задач\w*)", "slack": r"\b(?:slack|слак\w*|канал\w*)", "notion": r"\b(?:notion|ноушън\w*|страниц\w*)",
}  # fmt: skip


def _whose(credentials: dict[str, Any]) -> list[Any]:
    return [credentials.get(name) for name in ("account", "email", "repo", "channel", "url", "calendar_url")]


def _absent(provider: str) -> dict[str, Any]:
    return {
        "provider": provider, "name": name_of(provider), "status": "disconnected", "auth_type": None,
        "account_label": None, "connected": False, "has_secret": False, "last_error": None,
        "permission_mode": "always_allow", "last_verified_at": None,
    }  # fmt: skip


def oauth_page(title: str, text: str) -> str:
    """The small page the person sees after a sign-in. It has no script and no keys."""
    return (
        '<!doctype html><html lang="bg"><meta charset="utf-8"><meta name="viewport" content="width=device-width">'
        f"<title>{html.escape(title)}</title><body style=\"font:16px system-ui;max-width:32rem;margin:15vh auto;padding:0 1rem\">"
        f"<h1 style=\"font-size:1.4rem\">{html.escape(title)}</h1><p>{html.escape(text)}</p></body></html>"
    )
