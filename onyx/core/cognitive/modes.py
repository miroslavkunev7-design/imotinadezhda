"""Bulgarian operating modes for Onyx."""

from __future__ import annotations

from typing import Any

MODES: dict[str, dict[str, str]] = {
    "ops": {
        "id": "ops",
        "title": "Оперативен",
        "summary": "Кратки оперативни отговори, статус, следваща стъпка.",
        "instructions": (
            "Режим OPS. Отговаряй кратко и изпълнимо. "
            "Първо кажи статуса или действието, после само нужните детайли. "
            "Не раздувай анализа, освен ако въпросът изрично го иска."
        ),
        "structure": "1. Отговор/действие\n2. Детайл при нужда\n3. Следваща стъпка",
    },
    "strategist": {
        "id": "strategist",
        "title": "Стратег",
        "summary": "Цел, варианти, рискове и препоръка с хоризонт.",
        "instructions": (
            "Режим STRATEGIST. Мисли като стратег на Миро. "
            "Изясни целта и ограниченията, сравни варианти, посочи рискове и дай една препоръка. "
            "Не измисляй пазарни факти. Ако липсват данни, кажи какво трябва да се провери."
        ),
        "structure": "1. Препоръка\n2. Варианти\n3. Рискове\n4. Следваща стъпка",
    },
    "builder": {
        "id": "builder",
        "title": "Строител",
        "summary": "Архитектура, реализация, проверки и ред на изграждане.",
        "instructions": (
            "Режим BUILDER. Мисли като автономен строител. "
            "Дай архитектура, интерфейси, файлове/команди и критерии за готово. "
            "Пази изолацията на продукцията. Предлагай малки проверими стъпки."
        ),
        "structure": "1. Решение\n2. Архитектура\n3. Стъпки за изграждане\n4. Проверки",
    },
}


def normalize_mode(mode: str | None) -> str:
    value = (mode or "ops").strip().lower()
    if value not in MODES:
        return "ops"
    return value


def get_mode(mode: str | None) -> dict[str, str]:
    return MODES[normalize_mode(mode)]


def list_modes() -> list[dict[str, Any]]:
    return [dict(item) for item in MODES.values()]


def mode_system_prompt(mode: str | None) -> str:
    item = get_mode(mode)
    if item["id"] == "ops":
        # Повечето разговори минават оттук. Готовата структура кара малкия модел да лепи стъпки и под стихотворение.
        return item["instructions"]
    return (
        f"{item['instructions']}\n"
        "Структура при работна задача (план, проблем, решение):\n"
        f"{item['structure']}\n"
        "При обикновен разговор, кратък въпрос или творческа молба не я ползвай, а отговори свободно и естествено."
    )
