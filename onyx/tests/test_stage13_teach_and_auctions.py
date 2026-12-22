from fastapi.testclient import TestClient

from core.app import _build_messages
from core.domain.auto_import import calculate_car_import_cost, parse_listing_html
from core.domain.property_auctions import parse_auction_html
from core.teachings import parse_teach_command, teachings_prompt


AUCTION_HTML = """
<html><body>
ЧСИ продажба гр. София апартамент
начална цена 120000 лв
начало 12.03.2027 край 20.03.2027
изп. дело 12345/2026
ипотека и възбрана
</body></html>
"""

LISTING_HTML = """
<html><head><title>BMW X5 2019</title></head>
<body>BMW X5 2019 цена 18500 EUR 142000 km diesel</body></html>
"""


def _agent(client: TestClient, auth_header: dict[str, str], name: str) -> str:
    created = client.post(
        "/api/agents",
        headers=auth_header,
        json={"name": name, "system_prompt": f"Ти си {name}."},
    )
    assert created.status_code == 200
    return created.json()["agent"]["id"]


def test_teach_parser_slash_and_bulgarian() -> None:
    slash = parse_teach_command("/teach клиенти :: Винаги питай за бюджет.")
    assert slash == {"action": "teach", "topic": "клиенти", "lesson": "Винаги питай за бюджет."}
    listed = parse_teach_command("/teach list")
    assert listed == {"action": "list"}
    bg = parse_teach_command("Искам да те науча на това: пиши кратко.")
    assert bg and bg["lesson"] == "пиши кратко."
    bg2 = parse_teach_command("искам да те науча на това - без англицизми")
    assert bg2 and "англицизми" in bg2["lesson"]


def test_teach_isolation_upgrade_and_injection(client: TestClient, auth_header: dict[str, str]) -> None:
    agent_a = _agent(client, auth_header, "Алфа")
    agent_b = _agent(client, auth_header, "Бета")
    first = client.post(
        "/api/chat",
        headers=auth_header,
        json={"message": "/teach оглед :: Питай за нотариус.", "agent_id": agent_a, "stream": False},
    )
    assert first.status_code == 200
    assert "v1" in first.json()["badge"]
    second = client.post(
        f"/api/agents/{agent_a}/teachings",
        headers=auth_header,
        json={"topic": "оглед", "content": "Питай за нотариус и данъчна оценка."},
    )
    assert second.status_code == 200
    teaching = second.json()["teaching"]
    assert teaching["version"] == 2
    assert teaching["history"]
    listed_b = client.get(f"/api/agents/{agent_b}/teachings", headers=auth_header)
    assert listed_b.json()["teachings"] == []
    listed_a = client.get(f"/api/agents/{agent_a}/teachings", headers=auth_header).json()["teachings"]
    assert len(listed_a) == 1
    prompt = teachings_prompt(listed_a)
    messages = _build_messages("няма", [], teachings_block=prompt)
    system = messages[0]["content"]
    assert "данъчна оценка" in system
    assert "Никога не ги споменавай като функции" in system
    chat = client.post(
        "/api/chat",
        headers=auth_header,
        json={"message": "Как да подходя към огледа?", "agent_id": agent_a, "stream": False},
    )
    assert chat.status_code == 200
    injected = client.app.state.llm.last_messages[0]["content"]
    assert "данъчна оценка" in injected
    other = client.post(
        "/api/chat",
        headers=auth_header,
        json={"message": "Как да подходя към огледа?", "agent_id": agent_b, "stream": False},
    )
    assert other.status_code == 200
    assert "данъчна оценка" not in client.app.state.llm.last_messages[0]["content"]


def test_car_import_cost_math() -> None:
    usa = calculate_car_import_cost("usa", 8000, auction_house="copart")
    assert usa["auction_fee"] == 400.0
    assert usa["cif"] == 8000 + 400 + 1450
    assert usa["duty"] == round(usa["cif"] * 0.10, 2)
    assert usa["vat"] == round((usa["cif"] + usa["duty"] + 280 + 180) * 0.20, 2)

    korea_fta = calculate_car_import_cost("korea", 10000, fta=True)
    korea_full = calculate_car_import_cost("korea", 10000, fta=False)
    assert korea_fta["duty_rate"] == 0.0
    assert korea_full["duty_rate"] == 0.10
    assert korea_full["duty"] > korea_fta["duty"]

    eu = calculate_car_import_cost("eu", 9000, margin_scheme=True, purchase_price=9000, sale_price=11000)
    assert eu["duty"] == 0.0
    assert eu["margin"] == 2000
    assert eu["vat"] == 400.0

    swiss = calculate_car_import_cost("ch", 7000, eur1=True)
    swiss_full = calculate_car_import_cost("ch", 7000, eur1=False)
    assert swiss["duty"] == 0.0
    assert swiss_full["duty"] > 0

    listing = parse_listing_html("https://www.mobile.de/foo", LISTING_HTML)
    assert listing["make"] == "BMW"
    assert listing["year"] == 2019
    assert listing["price"] == 18500
    assert listing["currency"] == "EUR"


def test_auction_watch_extract_isolation_retrieve(client: TestClient, auth_header: dict[str, str]) -> None:
    agent_a = _agent(client, auth_header, "Имоти А")
    agent_b = _agent(client, auth_header, "Имоти Б")
    parsed = parse_auction_html("https://sales.bcpea.org/lot/1", AUCTION_HTML)
    assert parsed["city"] == "София"
    assert parsed["property_type"] == "апартамент"
    assert parsed["start_price"] == 120000
    assert parsed["deposit"] == 12000
    assert parsed["case_number"]
    assert parsed["encumbrances"]

    created = client.post(
        f"/api/agents/{agent_a}/auctions",
        headers=auth_header,
        json={"url": "https://sales.bcpea.org/lot/1", "html": AUCTION_HTML},
    )
    assert created.status_code == 200
    watch_id = created.json()["auction"]["id"]
    listed_a = client.get(f"/api/agents/{agent_a}/auctions", headers=auth_header)
    listed_b = client.get(f"/api/agents/{agent_b}/auctions", headers=auth_header)
    assert any(item["id"] == watch_id for item in listed_a.json()["auctions"])
    assert listed_b.json()["auctions"] == []
    deleted = client.delete(f"/api/agents/{agent_a}/auctions/{watch_id}", headers=auth_header)
    assert deleted.status_code == 200
    empty = client.get(f"/api/agents/{agent_a}/auctions", headers=auth_header)
    assert empty.json()["auctions"] == []
