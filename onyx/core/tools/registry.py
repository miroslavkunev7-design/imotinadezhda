"""Unified local tool registry with schemas, timeouts, and audit logs."""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timezone
from typing import Any

from core.config import Settings
from core.tools.code_sandbox import run_code_sandbox
from core.tools.documents import edit_document, read_document, write_report
from core.tools.images import edit_image, generate_image
from core.tools.pdf_translate import apply_letterhead_pdf, translate_document_pdf
from core.tools.translate_edit import edit_text, translate_document, translate_text
from core.tools.web_browse import web_browse
from core.tools.web_search import web_search

TOOL_SCHEMAS: dict[str, dict[str, Any]] = {
    "web_search": {
        "name": "web_search",
        "description": "Търсене през локален SearXNG. Връща title, url, snippet.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["query"],
            "properties": {
                "query": {"type": "string"},
                "limit": {"type": "integer", "minimum": 1, "maximum": 10},
            },
        },
    },
    "web_browse": {
        "name": "web_browse",
        "description": "Отваря публичен URL с локален Chromium и вади текст/таблици.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["url"],
            "properties": {"url": {"type": "string"}},
        },
    },
    "code_sandbox": {
        "name": "code_sandbox",
        "description": "Изпълнява Python или Bash в изолиран Docker без мрежа.",
        "timeout_seconds": 30,
        "parameters": {
            "type": "object",
            "required": ["code"],
            "properties": {
                "code": {"type": "string"},
                "language": {"type": "string", "enum": ["python", "bash"]},
            },
        },
    },
    "documents": {
        "name": "documents",
        "description": "Чете PDF/DOCX/XLSX/CSV или генерира отчет в workspace/outputs.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["read", "write"]},
                "path": {"type": "string"},
                "filename": {"type": "string"},
                "kind": {"type": "string"},
                "title": {"type": "string"},
                "rows": {"type": "array"},
                "paragraphs": {"type": "array"},
            },
        },
    },
    "edit_document": {
        "name": "edit_document",
        "description": "Редактира съществуващ CSV/XLSX/DOCX/PDF във workspace.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["path", "action"],
            "properties": {
                "path": {"type": "string"},
                "action": {"type": "string"},
                "find": {"type": "string"},
                "replace": {"type": "string"},
                "paragraph": {"type": "string"},
                "cell": {"type": "string"},
                "value": {},
                "row": {"type": "array"},
                "merge_path": {"type": "string"},
                "output_name": {"type": "string"},
            },
        },
    },
    "translate_text": {
        "name": "translate_text",
        "description": "Локален превод чрез Ollama между BG/EN/DE/FR/ES и други.",
        "timeout_seconds": 120,
        "parameters": {
            "type": "object",
            "required": ["text", "source_lang", "target_lang"],
            "properties": {
                "text": {"type": "string"},
                "source_lang": {"type": "string"},
                "target_lang": {"type": "string"},
                "document_path": {"type": "string"},
                "model": {"type": "string"},
            },
        },
    },
    "edit_text": {
        "name": "edit_text",
        "description": "Локална редакция: правопис, стил, тон, съкращаване, разширяване.",
        "timeout_seconds": 120,
        "parameters": {
            "type": "object",
            "required": ["text"],
            "properties": {
                "text": {"type": "string"},
                "instruction": {"type": "string"},
                "model": {"type": "string"},
            },
        },
    },
    "edit_image": {
        "name": "edit_image",
        "description": "Локална Pillow редакция: resize, crop, rotate, overlay, филтри, convert.",
        "timeout_seconds": 20,
        "parameters": {
            "type": "object",
            "required": ["path", "action"],
            "properties": {
                "path": {"type": "string"},
                "action": {"type": "string"},
                "output_name": {"type": "string"},
                "width": {"type": "integer"},
                "height": {"type": "integer"},
                "box": {"type": "array"},
                "angle": {"type": "number"},
                "text": {"type": "string"},
                "brightness": {"type": "number"},
                "contrast": {"type": "number"},
                "image_filter": {"type": "string"},
                "fmt": {"type": "string"},
            },
        },
    },
    "generate_image": {
        "name": "generate_image",
        "description": "Локално CPU генериране чрез stable-diffusion.cpp или diffusers.",
        "timeout_seconds": 180,
        "parameters": {
            "type": "object",
            "required": ["prompt"],
            "properties": {
                "prompt": {"type": "string"},
                "output_name": {"type": "string"},
            },
        },
    },
    "create_automation": {
        "name": "create_automation",
        "description": "Създава локална автоматизация от текст или готова рутина.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {
                "text": {"type": "string"},
                "routine": {"type": "object"},
            },
        },
    },
    "translate_document_pdf": {
        "name": "translate_document_pdf",
        "description": "Локален превод на PDF/DOCX/TXT към български A4 PDF. Ползвай при превод на документ.",
        "timeout_seconds": 180,
        "parameters": {
            "type": "object",
            "required": ["path"],
            "properties": {
                "path": {"type": "string"},
                "target_language": {"type": "string"},
                "with_letterhead": {"type": "boolean"},
                "output_name": {"type": "string"},
            },
        },
    },
    "apply_letterhead_pdf": {
        "name": "apply_letterhead_pdf",
        "description": "Слага или маха шапка Тина 96 върху последния преведен PDF без нов LLM превод.",
        "timeout_seconds": 30,
        "parameters": {
            "type": "object",
            "properties": {
                "with_letterhead": {"type": "boolean"},
                "artifact_stem": {"type": "string"},
            },
        },
    },
    "render_visual_card": {
        "name": "render_visual_card",
        "description": "Създава локална визуална карта или план за Studio.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "properties": {
                "topic": {"type": "string"},
                "card_type": {"type": "string"},
                "conversation_id": {"type": "string"},
                "payload": {"type": "object"},
            },
        },
    },
    "computer_navigate": {
        "name": "computer_navigate",
        "description": "Отваря публичен URL в локалния виртуален компютър.",
        "timeout_seconds": 30,
        "parameters": {
            "type": "object",
            "required": ["url"],
            "properties": {"url": {"type": "string"}},
        },
    },
    "browse_platform": {
        "name": "browse_platform",
        "description": "Автономно разглежда автомобилна или търгова платформа с лимит на стъпки.",
        "timeout_seconds": 45,
        "parameters": {
            "type": "object",
            "required": ["url"],
            "properties": {"url": {"type": "string"}, "steps": {"type": "integer"}},
        },
    },
    "manage_automation": {
        "name": "manage_automation",
        "description": "Пуска, паузира, обновява или трие автоматизация.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "required": ["action"],
            "properties": {
                "action": {"type": "string", "enum": ["list", "run", "pause", "resume", "delete"]},
                "id": {"type": "string"},
                "slug": {"type": "string"},
            },
        },
    },
    "propose_skill_or_tool": {
        "name": "propose_skill_or_tool",
        "description": "Предлага ново умение или локален инструмент, когато липсва нужно умение или инструментът е изключен.",
        "timeout_seconds": 10,
        "parameters": {
            "type": "object",
            "required": ["kind", "slug", "title", "description"],
            "properties": {
                "kind": {"type": "string", "enum": ["skill", "tool"]},
                "slug": {"type": "string"},
                "title": {"type": "string"},
                "description": {"type": "string"},
                "skill_markdown": {"type": "string"},
                "tool_name": {"type": "string"},
            },
        },
    },
}


class ToolRegistry:
    def __init__(
        self,
        settings: Settings,
        db: Any | None = None,
        llm: Any | None = None,
        sandbox_runner: Any | None = None,
        image_runner: Any | None = None,
        automation_store: Any | None = None,
        automation_runner: Any | None = None,
        automation_engine: Any | None = None,
        permissions: Any | None = None,
        proposals: Any | None = None,
        visual_cards: Any | None = None,
        computer: Any | None = None,
    ) -> None:
        self.settings = settings
        self.db = db
        self.llm = llm
        self.sandbox_runner = sandbox_runner
        self.image_runner = image_runner
        self.automation_store = automation_store
        self.automation_runner = automation_runner
        self.automation_engine = automation_engine
        self.permissions = permissions
        self.proposals = proposals
        self.visual_cards = visual_cards
        self.computer = computer
        self.current_agent_id: str | None = None
        self.current_conversation_id: str | None = None
        self.last_proposal: dict[str, Any] | None = None

    def ensure_workspace(self) -> None:
        self.settings.onyx_workspace_dir.mkdir(parents=True, exist_ok=True)
        (self.settings.onyx_workspace_dir / "outputs").mkdir(parents=True, exist_ok=True)
        (self.settings.onyx_workspace_dir / "runs").mkdir(parents=True, exist_ok=True)

    def list_tools(self) -> list[dict[str, Any]]:
        return [dict(schema) for schema in TOOL_SCHEMAS.values()]

    def tools_prompt(self, allowed: list[str] | None = None) -> str:
        lines = ["Налични локални инструменти:"]
        for schema in self.list_tools():
            if allowed and schema["name"] not in allowed:
                continue
            lines.append(f"- {schema['name']}: {schema['description']}")
        lines.append(
            "Превод на документ PDF/DOCX/TXT → translate_document_pdf. "
            "«сложи шапка» / «добави шапка» → apply_letterhead_pdf with_letterhead=true. "
            "«махни шапка» → apply_letterhead_pdf with_letterhead=false."
        )
        lines.append(
            'Ако трябва инструмент, върни в плана ред: TOOL_CALL {"name":"...","arguments":{...}}'
        )
        lines.append(
            "Ако липсва нужно умение или инструментът е изключен/блокиран, не казвай само че не можеш. "
            'Извикай TOOL_CALL {"name":"propose_skill_or_tool","arguments":{"kind":"skill|tool","slug":"...","title":"...","description":"...","skill_markdown":"...","tool_name":"..."}}.'
        )
        return "\n".join(lines)

    async def run(
        self,
        name: str,
        arguments: dict[str, Any] | None = None,
        agent_id: str | None = None,
        bypass_policy: bool = False,
    ) -> dict[str, Any]:
        tool = (name or "").strip()
        args = arguments or {}
        agent = agent_id or self.current_agent_id
        if tool not in TOOL_SCHEMAS:
            result = {"ok": False, "error": f"непознат инструмент: {tool}"}
            self._audit(tool or "unknown", args, result, decision="unknown")
            return result
        if not bypass_policy and self.permissions is not None:
            decision = self._authorize(tool, args, agent)
            if decision is not None:
                return decision
        timeout = int(TOOL_SCHEMAS[tool]["timeout_seconds"])
        try:
            self.ensure_workspace()
            payload = await asyncio.wait_for(self._dispatch(tool, args), timeout=timeout)
            result = {"ok": True, "tool": tool, "result": payload}
        except Exception as exc:
            result = {"ok": False, "tool": tool, "error": str(exc)}
        self._audit(tool, args, result, decision="allow")
        return result

    def _authorize(self, tool: str, args: dict[str, Any], agent_id: str | None) -> dict[str, Any] | None:
        from core.permissions import classify_risk

        policy = self.permissions.get_policy(tool, agent_id)
        if policy == "blocked":
            result = {
                "ok": False,
                "tool": tool,
                "error": f"инструментът {tool} е блокиран за този агент",
                "decision": "block",
            }
            self._audit(tool, args, result, decision="block")
            return result
        if policy == "needs_approval":
            approval = self.permissions.queue_approval(tool, args, policy, "изисква одобрение", agent_id)
            result = {
                "ok": False,
                "tool": tool,
                "queued": True,
                "approval_id": str(approval["id"]),
                "error": f"инструментът {tool} чака одобрение в Studio",
                "decision": "approval",
            }
            self._audit(tool, args, result, decision="approval")
            return result
        if policy == "auto_review":
            risky, reason = classify_risk(tool, args)
            if risky:
                approval = self.permissions.queue_approval(tool, args, policy, reason, agent_id)
                result = {
                    "ok": False,
                    "tool": tool,
                    "queued": True,
                    "approval_id": str(approval["id"]),
                    "error": f"автоматичният преглед спря {tool}: {reason}",
                    "decision": "approval",
                }
                self._audit(tool, args, result, decision="approval")
                return result
        return None

    async def run_from_text(
        self,
        text: str,
        allowed: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        results = []
        for call in parse_tool_calls(text):
            name = call["name"]
            if allowed and name not in allowed:
                results.append({"ok": False, "error": f"инструментът {name} не е разрешен за този агент"})
                continue
            results.append(await self.run(name, call.get("arguments") or {}, agent_id=self.current_agent_id))
        return results

    async def _dispatch(self, name: str, args: dict[str, Any]) -> dict[str, Any]:
        if name == "web_search":
            return await web_search(self.settings, str(args.get("query") or ""), int(args.get("limit") or 5))
        if name == "web_browse":
            return await web_browse(str(args.get("url") or ""))
        if name == "code_sandbox":
            return run_code_sandbox(
                self.settings,
                code=str(args.get("code") or ""),
                language=str(args.get("language") or "python"),
                timeout=30,
                runner=self.sandbox_runner,
            )
        if name == "documents":
            action = str(args.get("action") or "read")
            if action == "read":
                return read_document(self.settings, str(args.get("path") or ""))
            return write_report(
                self.settings,
                filename=str(args.get("filename") or "report.xlsx"),
                kind=str(args.get("kind") or "xlsx"),
                title=str(args.get("title") or "Onyx report"),
                rows=args.get("rows"),
                paragraphs=args.get("paragraphs"),
            )
        if name == "edit_document":
            return edit_document(
                self.settings,
                path=str(args.get("path") or ""),
                action=str(args.get("action") or ""),
                find=args.get("find"),
                replace=args.get("replace"),
                paragraph=args.get("paragraph"),
                cell=args.get("cell"),
                value=args.get("value"),
                row=args.get("row"),
                merge_path=args.get("merge_path"),
                output_name=args.get("output_name"),
            )
        if name == "translate_document_pdf":
            if self.llm is None:
                raise RuntimeError("липсва локален LLM за превод")
            return await translate_document_pdf(
                self.settings,
                self.llm,
                path=str(args.get("path") or ""),
                target_language=str(args.get("target_language") or "bg"),
                with_letterhead=bool(args.get("with_letterhead") or False),
                output_name=args.get("output_name"),
                model=str(args.get("model") or self.settings.onyx_core_model),
            )
        if name == "apply_letterhead_pdf":
            flag = args.get("with_letterhead")
            return apply_letterhead_pdf(
                self.settings,
                with_letterhead=True if flag is None else bool(flag),
                artifact_stem=args.get("artifact_stem"),
            )
        if name == "translate_text":
            if self.llm is None:
                raise RuntimeError("липсва локален LLM за превод")
            model = str(args.get("model") or self.settings.onyx_core_model)
            if args.get("document_path"):
                return await translate_document(
                    self.settings,
                    self.llm,
                    path=str(args.get("document_path")),
                    source_lang=str(args.get("source_lang") or "bg"),
                    target_lang=str(args.get("target_lang") or "en"),
                    model=model,
                    output_name=args.get("output_name"),
                )
            return await translate_text(
                self.llm,
                text=str(args.get("text") or ""),
                source_lang=str(args.get("source_lang") or "bg"),
                target_lang=str(args.get("target_lang") or "en"),
                model=model,
            )
        if name == "edit_text":
            if self.llm is None:
                raise RuntimeError("липсва локален LLM за редакция")
            return await edit_text(
                self.llm,
                text=str(args.get("text") or ""),
                instruction=str(args.get("instruction") or "proofread"),
                model=str(args.get("model") or self.settings.onyx_core_model),
            )
        if name == "edit_image":
            return edit_image(
                self.settings,
                path=str(args.get("path") or ""),
                action=str(args.get("action") or ""),
                output_name=args.get("output_name"),
                width=args.get("width"),
                height=args.get("height"),
                box=args.get("box"),
                angle=args.get("angle"),
                text=args.get("text"),
                brightness=args.get("brightness"),
                contrast=args.get("contrast"),
                image_filter=args.get("image_filter"),
                fmt=args.get("fmt"),
            )
        if name == "generate_image":
            return generate_image(
                self.settings,
                prompt=str(args.get("prompt") or ""),
                output_name=args.get("output_name"),
                runner=self.image_runner,
            )
        if name == "render_visual_card":
            return self._render_visual_card(args)
        if name == "create_automation":
            return self._create_automation(args)
        if name == "manage_automation":
            return await self._manage_automation(args)
        if name == "propose_skill_or_tool":
            return self._propose_skill_or_tool(args)
        if name == "computer_navigate":
            if self.computer is None:
                raise RuntimeError("липсва локален компютър")
            return self.computer.navigate(str(args.get("url") or ""))
        if name == "browse_platform":
            if self.computer is None:
                raise RuntimeError("липсва локален компютър")
            return self.computer.browse_platform(str(args.get("url") or ""), int(args.get("steps") or 3))
        raise RuntimeError(f"няма dispatcher за {name}")

    def _propose_skill_or_tool(self, args: dict[str, Any]) -> dict[str, Any]:
        if self.proposals is None:
            raise RuntimeError("липсва proposal store")
        created = self.proposals.create(
            {
                **args,
                "agent_id": args.get("agent_id") or self.current_agent_id,
                "conversation_id": self.current_conversation_id,
            }
        )
        self.last_proposal = created
        return {"skill_proposal": created}

    def _render_visual_card(self, args: dict[str, Any]) -> dict[str, Any]:
        from core.visual_cards import VisualCardError, build_card, validate_card

        if self.visual_cards is None:
            raise RuntimeError("липсва visual card store")
        try:
            payload = args.get("payload") or build_card(
                str(args.get("topic") or "Onyx план"),
                str(args.get("card_type") or "composite"),
            )
            card = validate_card(payload) if args.get("payload") else payload
        except VisualCardError as exc:
            raise RuntimeError(str(exc)) from exc
        stored = self.visual_cards.create(
            card,
            conversation_id=str(args["conversation_id"]) if args.get("conversation_id") else None,
            topic=str(args.get("topic") or card.get("title") or "карта"),
        )
        return {
            key: (value.isoformat() if hasattr(value, "isoformat") else str(value) if key in {"id", "conversation_id"} and value is not None else value)
            for key, value in stored.items()
        }

    def _create_automation(self, args: dict[str, Any]) -> dict[str, Any]:
        from core.automation.nl_compiler import compile_nl_routine

        if self.automation_store is None:
            raise RuntimeError("липсва automation store")
        routine = args.get("routine") or compile_nl_routine(str(args.get("text") or ""))
        created = self.automation_store.create_automation(routine)
        if self.automation_engine is not None:
            self.automation_engine.schedule(created)
        return created

    async def _manage_automation(self, args: dict[str, Any]) -> dict[str, Any]:
        if self.automation_store is None:
            raise RuntimeError("липсва automation store")
        action = str(args.get("action") or "list")
        if action == "list":
            return {"automations": self.automation_store.list_automations()}
        automation = None
        if args.get("id"):
            automation = self.automation_store.get_automation(str(args["id"]))
        elif args.get("slug"):
            automation = self.automation_store.get_by_slug(str(args["slug"]))
        if not automation:
            raise RuntimeError("автоматизацията не е намерена")
        automation_id = str(automation["id"])
        if action == "run":
            if self.automation_runner is None:
                raise RuntimeError("липсва automation runner")
            return await self.automation_runner.run(automation_id, trigger_source="tool")
        if action == "pause":
            updated = self.automation_store.update_automation(automation_id, {"enabled": False})
            if self.automation_engine is not None:
                self.automation_engine.unschedule(automation_id)
            return updated or automation
        if action == "resume":
            updated = self.automation_store.update_automation(automation_id, {"enabled": True})
            if self.automation_engine is not None and updated:
                self.automation_engine.schedule(updated)
            return updated or automation
        if action == "delete":
            if self.automation_engine is not None:
                self.automation_engine.unschedule(automation_id)
            return {"deleted": self.automation_store.delete_automation(automation_id)}
        raise RuntimeError(f"непознато действие: {action}")

    def _audit(
        self,
        name: str,
        arguments: dict[str, Any],
        result: dict[str, Any],
        decision: str = "allow",
    ) -> None:
        preview = json.dumps(result, ensure_ascii=False, default=str)[:1000]
        record = {
            "tool_name": name,
            "arguments": arguments,
            "ok": bool(result.get("ok")),
            "result_preview": preview,
            "error": result.get("error"),
            "decision": decision,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        self.ensure_workspace()
        log_path = self.settings.onyx_workspace_dir / "audit.jsonl"
        with log_path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(record, ensure_ascii=False, default=str) + "\n")
        if self.db is not None and hasattr(self.db, "add_tool_audit"):
            try:
                self.db.add_tool_audit(
                    tool_name=name,
                    arguments=arguments,
                    ok=record["ok"],
                    result_preview=preview,
                    error=record["error"],
                )
            except Exception:
                pass


def parse_tool_calls(text: str) -> list[dict[str, Any]]:
    calls: list[dict[str, Any]] = []
    for line in (text or "").splitlines():
        stripped = line.strip()
        if not stripped.startswith("TOOL_CALL"):
            continue
        raw = stripped[len("TOOL_CALL") :].strip()
        try:
            data = json.loads(raw)
        except json.JSONDecodeError:
            continue
        if isinstance(data, dict) and data.get("name"):
            calls.append(data)
    return calls
