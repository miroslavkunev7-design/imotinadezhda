"""The long tools are described in one line in the fixed part of the prompt. Their details come only with a message about them.

The model reads the fixed part once and keeps it. Every letter there makes the first answer after a start slower, while
the details of, say, a presentation help only when somebody asks for one.
"""

from __future__ import annotations

import re

BRIEF = {
    "documents": "Чете файл на човека или прави нов PDF, Word, Excel, CSV или текст; попълва шаблони. action: read, write, templates, fill.",
    "edit_document": "Променя съществуващ Word, Excel, PDF или PowerPoint; предишният вид се пази и action=restore го връща.",
    "generate_presentation": "Прави PowerPoint презентация от slides или от готов файл в path.",
    "convert_file": "Превръща файл в друг вид. target=pdf|docx|xlsx|csv|png|jpg|webp|txt|md|html.",
    "edit_image": "Променя копие на снимка: размер, изрязване, завъртане, надпис, воден знак, яркост, контраст, филтър, вид, махане на фона.",
    "render_dynamic_ui": "Изглед от карти, показатели и раздели в чата.",
    "render_calculator": "Калкулатор в чата, който се преизчислява при всяка промяна.",
    "render_interactive_card": "Една карта с факти и бутони в чата.",
    "render_visual_card": "План със стъпки за отмятане в чата.",
    "render_map": "Карта в чата по имена на места, координати не се измислят.",
    "render_chart": "Графика в чата от известни числа.",
    "render_form": "Форма в чата, попълненото се записва.",
    "codex": "Работи по софтуерен проект: чете, търси, променя, пуска тестове. Промените искат одобрение от човека.",
}
_FILE = r"файл|документ|договор|протокол|оферт|справк|отчет|шаблон|бланк|писмо|\bpdf|\bword|\bexcel|ексел|уърд|\bcsv|\.(?:pdf|docx?|xlsx?|csv|pptx?|txt|md)\b"
_ABOUT = {
    "documents": _FILE,
    "edit_document": rf"{_FILE}|таблиц|презентаци|слайд",
    "generate_presentation": r"презентаци|слайд|powerpoint|pptx|пауърпойнт",
    "convert_file": rf"{_FILE}|превърни|конвертир|\b(?:png|jpe?g|webp)\b",
    "edit_image": r"снимк|картин|изображени|надпис|воден знак|\bфон|\.(?:png|jpe?g|webp|heic)\b",
    "render_dynamic_ui": r"изглед|табло|преглед|показател|раздели",
    "render_calculator": r"калкулатор",
    "render_interactive_card": r"\bкарт[аи]\b|картичк",
    "render_visual_card": r"\bплан|стъпк|списък за отмятане|чеклист",
    "render_map": r"\bкарта|маршрут|\bпът\b|разстояни",
    "render_chart": r"график|диаграм|\bchart",
    "render_form": r"\bформа|анкета|въпросник|запитване",
    "codex": r"\bкод|\brepo|репозитор|\bgit|проект|тестове|\bбранч|\bcommit|програм",
}
_WHEN = {name: re.compile(pattern, re.IGNORECASE) for name, pattern in _ABOUT.items()}


def about(message: str, names: set[str]) -> list[str]:
    """The long tools the message may need, in the order of the list."""
    return [name for name in BRIEF if name in names and _WHEN[name].search(message)]
