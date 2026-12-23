import asyncio
from pathlib import Path

from core.config import Settings
from core.tools.documents import write_report
from core.tools.translate_edit import edit_text, translate_document, translate_text


class FakeLLM:
    async def chat(self, messages, model=None, stream=False):
        content = messages[-1]["content"]
        if "Преведи текста" in content:
            return "Hello Miro"
        return "Proofread text"


def test_translate_and_edit_text() -> None:
    llm = FakeLLM()
    translated = asyncio.run(translate_text(llm, "Здравей Миро", "bg", "en", model="onyx:core"))
    edited = asyncio.run(edit_text(llm, "tekst", instruction="proofread", model="onyx:core"))
    assert translated["text"] == "Hello Miro"
    assert translated["target_lang"] == "en"
    assert edited["text"] == "Proofread text"


def test_translate_document_writes_new_file(tmp_path: Path) -> None:
    settings = Settings(
        postgres_password="p",
        onyx_api_token="t",
        onyx_workspace_dir=tmp_path / "workspace",
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
    )
    written = write_report(
        settings,
        filename="src.docx",
        kind="docx",
        title="Src",
        paragraphs=["Здравей"],
    )
    (settings.onyx_workspace_dir / written["path"]).replace(settings.onyx_workspace_dir / "src.docx")
    result = asyncio.run(
        translate_document(settings, FakeLLM(), "src.docx", "bg", "en", output_name="src.en.docx")
    )
    assert (settings.onyx_workspace_dir / result["path"]).is_file()
    assert {line.strip() for line in result["text"].splitlines() if line.strip()} == {"Hello Miro"}
