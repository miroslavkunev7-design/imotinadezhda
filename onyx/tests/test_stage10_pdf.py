from pathlib import Path

from fastapi.testclient import TestClient
from pypdf import PdfReader

from core.tools.pdf_translate import detect_language, language_label


def _pdf_text(path: Path) -> tuple[str, list[str]]:
    reader = PdfReader(str(path))
    pages = [(page.extract_text() or "") for page in reader.pages]
    return "\n".join(pages), pages


def test_detect_dutch_label() -> None:
    assert detect_language("Dit is een contract van de huurder voor het huis.") == "nl"
    assert language_label("nl") == "Превод от нидерландски на български език"


def test_translate_pdf_and_letterhead(client: TestClient, auth_header: dict[str, str], settings) -> None:
    workspace = settings.onyx_workspace_dir
    workspace.mkdir(parents=True, exist_ok=True)
    source = workspace / "contract.txt"
    source.write_text(
        "Huurcontract\n\nDit is een contract van de huurder voor het huis.\n\f\n",
        encoding="utf-8",
    )
    created = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={
            "name": "translate_document_pdf",
            "arguments": {"path": "contract.txt", "output_name": "contract-bg.pdf"},
        },
    )
    assert created.status_code == 200
    body = created.json()
    assert body["ok"] is True
    pdf_path = workspace / body["result"]["pdf_path"]
    raw = pdf_path.read_bytes()
    assert raw.startswith(b"%PDF-")
    assert len(raw) > 100
    text, pages = _pdf_text(pdf_path)
    assert "Договор" in text or "Наемателят" in text
    assert "Huurcontract" not in text
    assert text.count("Превод от нидерландски") == 1
    assert "Превод от нидерландски" in pages[0]
    if len(pages) > 1:
        assert "Превод от нидерландски" not in "".join(pages[1:])
    assert '"Тина 96" ЕООД' not in text

    letter = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "apply_letterhead_pdf", "arguments": {"with_letterhead": True}},
    )
    assert letter.json()["ok"] is True
    headed, headed_pages = _pdf_text(workspace / letter.json()["result"]["pdf_path"])
    assert '"Тина 96" ЕООД' in headed_pages[0]
    assert "TINA 96 LTD" in headed_pages[0]
    assert headed.count("Превод от нидерландски") == 1

    preview = client.get("/api/files/outputs/contract-bg.pdf", headers=auth_header)
    assert preview.status_code == 200
    assert preview.content.startswith(b"%PDF-")
    traversal = client.get("/api/files/outputs/../contract.txt", headers=auth_header)
    assert traversal.status_code in {400, 404}


def test_new_tools_respect_permissions(client: TestClient, auth_header: dict[str, str], settings) -> None:
    settings.onyx_workspace_dir.mkdir(parents=True, exist_ok=True)
    (settings.onyx_workspace_dir / "note.txt").write_text("This is a short English note for translation.", encoding="utf-8")
    client.put(
        "/api/permissions/tools",
        headers=auth_header,
        json={"tool_name": "translate_document_pdf", "policy": "blocked"},
    )
    blocked = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "translate_document_pdf", "arguments": {"path": "note.txt"}},
    )
    assert blocked.json()["ok"] is False
    assert "блокиран" in blocked.json()["error"]

    client.put(
        "/api/permissions/tools",
        headers=auth_header,
        json={"tool_name": "apply_letterhead_pdf", "policy": "needs_approval"},
    )
    queued = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={"name": "apply_letterhead_pdf", "arguments": {"with_letterhead": True}},
    )
    assert queued.json()["queued"] is True
