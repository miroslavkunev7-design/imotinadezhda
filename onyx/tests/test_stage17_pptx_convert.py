from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pptx import Presentation
from pypdf import PdfReader

from core.config import Settings
from core.tools.file_convert import ConvertError, convert_file
from core.tools.presentations import PresentationError, generate_presentation


def _settings(tmp_path: Path, max_mb: int = 100) -> Settings:
    workspace = tmp_path / "workspace"
    workspace.mkdir()
    return Settings(
        postgres_password="p",
        onyx_api_token="t",
        onyx_workspace_dir=workspace,
        onyx_memory_dir=tmp_path / "memory",
        onyx_skills_dir=tmp_path / "skills",
        onyx_upload_max_mb=max_mb,
    )


def _png(path: Path, color: str = "navy") -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (64, 48), color).save(path)
    return path


def _slide_text(path: Path) -> str:
    deck = Presentation(str(path))
    chunks: list[str] = []
    for slide in deck.slides:
        for shape in slide.shapes:
            if shape.has_text_frame:
                chunks.append(shape.text_frame.text)
            if shape.has_table:
                for row in shape.table.rows:
                    chunks.append(" ".join(cell.text for cell in row.cells))
        if slide.has_notes_slide:
            chunks.append(slide.notes_slide.notes_text_frame.text)
    return "\n".join(chunks)


def test_presentation_cyrillic_theme_notes_and_slide_types(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    image = _png(settings.onyx_workspace_dir / "uploads" / "имот.png")
    result = generate_presentation(
        settings,
        title="Пазарен отчет Бургас",
        subtitle="Кирилица и корпоративна тема",
        theme="corporate-blue",
        filename="burgas.pptx",
        slides=[
            {"type": "title", "title": "Пазарен отчет Бургас", "subtitle": "Декември 2026", "notes": "Отвори с пазара"},
            {"type": "section", "title": "Търсене", "subtitle": "Център и крайбрежие"},
            {"type": "bullets", "title": "Акценти", "bullets": ["Цените са стабилни", "Има интерес към двустайни"], "notes": "Кажи двете точки"},
            {
                "type": "comparison",
                "title": "Център срещу край",
                "left_title": "Център",
                "left_bullets": ["По-висока цена"],
                "right_title": "Крайбрежие",
                "right_bullets": ["Повече туристи"],
            },
            {"type": "kpi", "title": "Показатели", "metrics": [{"label": "Сделки", "value": "128", "hint": "Q4"}]},
            {"type": "table", "title": "Цени", "headers": ["Район", "Евро/м²"], "rows": [["Център", "1450"]]},
            {"type": "image", "title": "Снимка", "image_path": "uploads/имот.png", "caption": "Примерен имот"},
        ],
    )
    path = settings.onyx_workspace_dir / result["path"]
    assert path.is_file()
    assert result["kind"] == "pptx"
    assert result["slide_count"] == 7
    assert result["download_url"].startswith("/api/files/download?path=outputs/")
    assert result["preview"]["theme"] == "corporate-blue"
    text = _slide_text(path)
    assert "Пазарен отчет Бургас" in text
    assert "Цените са стабилни" in text
    assert "Повече туристи" in text
    assert "128" in text
    assert "1450" in text
    assert "Кажи двете точки" in text
    assert image.is_file()


def test_presentation_dark_theme_and_default_title_slide(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    result = generate_presentation(settings, title="Само заглавие", theme="dark")
    assert result["theme"] == "dark"
    assert result["slide_count"] == 1
    assert "Само заглавие" in _slide_text(settings.onyx_workspace_dir / result["pptx_path"])


def test_presentation_blocks_path_traversal(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    with pytest.raises(PresentationError):
        generate_presentation(settings, title="X", filename="../escape.pptx")
    _png(tmp_path / "secret.png")
    with pytest.raises(PresentationError):
        generate_presentation(
            settings,
            title="X",
            slides=[{"type": "image", "title": "Чужда", "image_path": "../secret.png"}],
        )


def test_convert_office_markup_images_and_pdf_pages(tmp_path: Path) -> None:
    settings = _settings(tmp_path)
    root = settings.onyx_workspace_dir
    (root / "бележка.md").write_text("# Здравей\n\nКирилица в Markdown.\n", encoding="utf-8")
    (root / "бележка.txt").write_text("Обикновен текст на български.", encoding="utf-8")
    (root / "страница.html").write_text("<html><body><h1>Обява</h1><p>Тристаен в Бургас</p></body></html>", encoding="utf-8")
    (root / "таблица.csv").write_text("град,цена\nБургас,1200\n", encoding="utf-8")
    _png(root / "снимка.png")
    Image.new("RGB", (40, 30), "white").save(root / "снимка.webp")

    pdf = convert_file(settings, "бележка.md", "pdf")
    assert (root / pdf["path"]).read_bytes().startswith(b"%PDF-")
    text = "\n".join((page.extract_text() or "") for page in PdfReader(str(root / pdf["path"])).pages)
    assert "Здравей" in text or "Кирилица" in text

    docx = convert_file(settings, "бележка.md", "docx")
    html_pdf = convert_file(settings, "страница.html", "pdf")
    html_docx = convert_file(settings, "страница.html", "docx")
    txt_pdf = convert_file(settings, "бележка.txt", "pdf")
    xlsx = convert_file(settings, "таблица.csv", "xlsx")
    csv_back = convert_file(settings, xlsx["path"], "csv")
    jpg = convert_file(settings, "снимка.png", "jpg")
    webp = convert_file(settings, "снимка.png", "webp")
    png = convert_file(settings, "снимка.webp", "png")
    image_pdf = convert_file(settings, "снимка.png", "pdf")
    png_from_pdf = convert_file(settings, pdf["path"], "png")
    jpg_from_pdf = convert_file(settings, pdf["path"], "jpg")
    docx_from_pdf = convert_file(settings, pdf["path"], "docx")
    pdf_from_docx = convert_file(settings, docx["path"], "pdf")

    assert (root / docx["path"]).is_file()
    assert (root / html_pdf["path"]).read_bytes().startswith(b"%PDF-")
    assert (root / html_docx["path"]).is_file()
    assert (root / txt_pdf["path"]).read_bytes().startswith(b"%PDF-")
    assert "Бургас" in (root / csv_back["path"]).read_text(encoding="utf-8")
    assert (root / jpg["path"]).read_bytes()[:3] == b"\xff\xd8\xff"
    assert (root / webp["path"]).is_file()
    assert (root / png["path"]).read_bytes().startswith(b"\x89PNG")
    assert (root / image_pdf["path"]).read_bytes().startswith(b"%PDF-")
    assert (root / png_from_pdf["path"]).read_bytes().startswith(b"\x89PNG")
    assert (root / jpg_from_pdf["path"]).read_bytes()[:3] == b"\xff\xd8\xff"
    assert (root / docx_from_pdf["path"]).is_file()
    assert (root / pdf_from_docx["path"]).read_bytes().startswith(b"%PDF-")
    xlsx_csv = convert_file(settings, xlsx["path"], "csv", output_name="обратно.csv")
    assert "Бургас" in (root / xlsx_csv["path"]).read_text(encoding="utf-8")


def test_convert_security_size_and_unknown_pair(tmp_path: Path) -> None:
    settings = _settings(tmp_path, max_mb=1)
    root = settings.onyx_workspace_dir
    (root / "ok.txt").write_text("малък", encoding="utf-8")
    huge = root / "huge.txt"
    huge.write_bytes(b"a" * (1024 * 1024 + 10))
    with pytest.raises(ConvertError):
        convert_file(settings, "../secret.txt", "pdf")
    with pytest.raises(ConvertError):
        convert_file(settings, "ok.txt", "pdf", output_name="../escape.pdf")
    with pytest.raises(ConvertError):
        convert_file(settings, "huge.txt", "pdf")
    with pytest.raises(ConvertError):
        convert_file(settings, "ok.txt", "xlsx")


def test_convert_api_auth_tools_and_isolation(client: TestClient, auth_header: dict[str, str], settings: Settings) -> None:
    assert client.post("/api/files/convert", json={"path": "a.md", "target": "pdf"}).status_code == 401
    names = {item["name"] for item in client.get("/api/tools", headers=auth_header).json()["tools"]}
    assert {"generate_presentation", "convert_file"} <= names

    workspace = settings.onyx_workspace_dir
    workspace.mkdir(parents=True, exist_ok=True)
    (workspace / "studio.md").write_text("# Студио\n\nФайл за конверсия.\n", encoding="utf-8")
    converted = client.post(
        "/api/files/convert",
        headers=auth_header,
        json={"path": "studio.md", "target": "pdf", "output_name": "studio.pdf"},
    )
    assert converted.status_code == 200
    body = converted.json()
    assert body["ok"] is True
    assert body["kind"] == "pdf"
    download = client.get("/api/files/download", headers=auth_header, params={"path": body["path"]})
    assert download.status_code == 200
    assert download.content.startswith(b"%PDF-")

    traversal = client.post(
        "/api/files/convert",
        headers=auth_header,
        json={"path": "../studio.md", "target": "pdf"},
    )
    assert traversal.status_code == 400

    deck = client.post(
        "/api/tools/run",
        headers=auth_header,
        json={
            "name": "generate_presentation",
            "arguments": {
                "title": "Среща с клиенти",
                "theme": "dark",
                "filename": "sreshta.pptx",
                "slides": [{"type": "bullets", "title": "Дневен ред", "bullets": ["Оглед", "Оферта"]}],
            },
        },
    )
    assert deck.status_code == 200
    payload = deck.json()
    assert payload["ok"] is True
    assert payload["result"]["kind"] == "pptx"
    pptx = client.get("/api/files/download", headers=auth_header, params={"path": payload["result"]["path"]})
    assert pptx.status_code == 200
    assert pptx.content[:2] == b"PK"

    anna = client.post(
        "/api/agents",
        headers=auth_header,
        json={"name": "Анна файлове", "memory_scope": "isolated"},
    ).json()["agent"]["id"]
    boris = client.post(
        "/api/agents",
        headers=auth_header,
        json={"name": "Борис файлове", "memory_scope": "isolated"},
    ).json()["agent"]["id"]
    made = client.post(
        f"/api/tools/run",
        headers=auth_header,
        json={
            "name": "generate_presentation",
            "agent_id": anna,
            "arguments": {"title": "Само Анна", "filename": "anna.pptx"},
        },
    )
    assert made.json()["ok"] is True
    stolen = client.get(
        "/api/files/download",
        headers=auth_header,
        params={"path": "outputs/anna.pptx", "agent_id": boris},
    )
    assert stolen.status_code == 400
    own = client.get(
        "/api/files/download",
        headers=auth_header,
        params={"path": "outputs/anna.pptx", "agent_id": anna},
    )
    assert own.status_code == 200
