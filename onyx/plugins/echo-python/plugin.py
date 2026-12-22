"""Built-in local Python plugin. No network."""

from __future__ import annotations

from typing import Any


def list_tools() -> list[dict[str, Any]]:
    return [
        {
            "name": "echo",
            "description": "Връща подадения текст без мрежа.",
            "inputSchema": {"type": "object", "properties": {"text": {"type": "string"}}},
        }
    ]


def call_tool(name: str, arguments: dict[str, Any] | None = None) -> dict[str, Any]:
    if name != "echo":
        raise ValueError(f"непознат инструмент: {name}")
    text = str((arguments or {}).get("text") or "")
    return {"ok": True, "text": text}
