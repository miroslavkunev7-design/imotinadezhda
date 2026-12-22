import asyncio
import json
import math
import threading
import time
from datetime import date
from decimal import Decimal
from itertools import product

import httpx
import pytest

from core.car_import import calculate_turnkey_import, format_breakdown_bg, us_auction_fees
from core.domain import auto_import, fx
from core.domain.auto_import import (
    analyze_listing,
    calculate_car_import_cost,
    listing_context,
    merge_computer_listing,
)
from core.domain.fx import SNAPSHOT, convert_to_eur, format_amount, get_rates, refresh_rates

TODAY = date(2026, 12, 22)
NOW = 1_800_000_000.0
HOUR = 3600.0


def turnkey(origin, price, **options):
    return calculate_turnkey_import(origin, price, **{"rates": SNAPSHOT, "today": TODAY, **options})


def line(result, key):
    return next(row for row in result["breakdown"] if row["key"] == key)


def ecb(day="2026-12-22", **changes):
    rates = {code: str(rate) for code, rate in fx.SNAPSHOT_RATES.items()} | changes
    cubes = "".join(f"<Cube currency='{code}' rate='{rate}'/>" for code, rate in rates.items() if rate)
    return f"<?xml version='1.0'?><gesmes:Envelope><Cube><Cube time='{day}'>{cubes}</Cube></Cube></gesmes:Envelope>"


class Fetcher:
    def __init__(self, answer):
        self.answer = answer
        self.calls = 0

    def __call__(self):
        self.calls += 1
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer


@pytest.fixture()
def live(settings, tmp_path):
    return settings.model_copy(update={"onyx_fx_live": True, "onyx_fx_cache": tmp_path / "data" / "fx.json"})


# --- currency conversion


@pytest.mark.parametrize(
    ("amount", "currency", "code"),
    [
        (1000, "EUR", "EUR"), (1000, "€", "EUR"), (1000, "евро", "EUR"),
        (1070.7, "USD", "USD"), (1070.7, "$", "USD"), (1070.7, " us$ ", "USD"),
        (173050, "JPY", "JPY"), (173050, "¥", "JPY"), (173050, "円", "JPY"), (173050, "JP¥", "JPY"),
        (837.43, "GBP", "GBP"), (837.43, "£", "GBP"),
        (927.7, "CHF", "CHF"), (927.7, "Fr.", "CHF"),
        (1543.1, "CAD", "CAD"), (1543.1, "C$", "CAD"), (1543.1, "CA$", "CAD"),
        (1427520, "KRW", "KRW"), (1427520, "₩", "KRW"), (1427520, "원", "KRW"), (142.752, "만원", "KRW"),
        (3932.15, "AED", "AED"), (3932.15, "Dhs", "AED"), (3932.15, "د.إ", "AED"),
        (1955.83, "BGN", "BGN"), (1955.83, "лв", "BGN"), (1955.83, "лв.", "BGN"),
        (4425.3, "PLN", "PLN"),
    ],
)  # fmt: skip
def test_every_currency_converts_to_1000_eur(amount, currency, code):
    result = convert_to_eur(amount, currency, SNAPSHOT)
    assert result["eur"] == 1000.0
    assert result["currency"] == code
    assert result["date"] == "2026-12-21"
    assert result["source"] and result["text"]


def test_conversion_explains_the_rate():
    assert convert_to_eur(500, "USD", SNAPSHOT)["text"] == "по курс на ЕЦБ от 21.12.2026"
    assert "3,6725" in convert_to_eur(500, "AED", SNAPSHOT)["text"]
    assert "1,95583" in convert_to_eur(500, "лв", SNAPSHOT)["text"]
    man_won = SNAPSHOT.to_eur(3500, "만원")
    assert (man_won.amount, man_won.currency) == (Decimal(35_000_000), "KRW")


@pytest.mark.parametrize("currency", ["XYZ", "", None, "元", "A$", "$$", "RUB"])
def test_unknown_currency_is_never_treated_as_eur(currency):
    with pytest.raises(ValueError, match="непозната валута"):
        convert_to_eur(100, currency, SNAPSHOT)
    with pytest.raises(ValueError, match="непозната валута"):
        turnkey("usa", 100, currency=currency)


@pytest.mark.parametrize("amount", [math.nan, math.inf, None, "много", True])
def test_conversion_rejects_non_numbers(amount):
    with pytest.raises(ValueError, match="число"):
        convert_to_eur(amount, "USD", SNAPSHOT)


def test_amount_format():
    assert format_amount(18500) == "18 500 €"
    assert format_amount(1234567.5) == "1 234 567,50 €"
    assert format_amount(90, "BGN", decimals=2) == "90,00 лв."


# --- refresh and cache, no network


def test_refresh_once_per_12_hours_and_survive_restart(live):
    fetcher = Fetcher(ecb(USD="1.1000"))
    first = get_rates(live, fetcher=fetcher, now=NOW)
    assert (first.kind, first.date, first.rate("USD")) == ("live", "2026-12-22", Decimal("1.1000"))
    get_rates(live, fetcher=fetcher, now=NOW + 11.9 * HOUR)
    assert fetcher.calls == 1

    saved = json.loads(live.onyx_fx_cache.read_text())
    assert saved["rates"]["USD"] == "1.1000"
    assert list(live.onyx_fx_cache.parent.iterdir()) == [live.onyx_fx_cache]

    fx._attempts.clear()
    fx._fetched.clear()
    again = get_rates(live, fetcher=fetcher, now=NOW + 11.9 * HOUR)
    assert (again.kind, again.rate("USD"), fetcher.calls) == ("cache", Decimal("1.1000"), 1)

    get_rates(live, fetcher=fetcher, now=NOW + 12.1 * HOUR)
    assert fetcher.calls == 2


def test_failed_refresh_uses_cache_then_snapshot(live):
    broken = Fetcher(OSError("няма мрежа"))
    assert get_rates(live, fetcher=broken, now=NOW) == SNAPSHOT
    get_rates(live, fetcher=broken, now=NOW + HOUR)
    assert broken.calls == 1

    get_rates(live, fetcher=Fetcher(ecb(CHF="0.9500")), now=NOW + 13 * HOUR)
    after = get_rates(live, fetcher=broken, now=NOW + 26 * HOUR)
    assert (after.rate("CHF"), broken.calls) == (Decimal("0.9500"), 2)


@pytest.mark.parametrize(
    "body",
    [
        "",
        "<html>Моля, опитайте по-късно</html>",
        ecb(USD="107.07"),
        ecb(KRW="1.42"),
        ecb(USD="0"),
        ecb(JPY=None),
        ecb(day="2019-01-02"),
        ecb(day="2999-01-02"),
        "<!DOCTYPE x [<!ENTITY a SYSTEM 'file:///etc/passwd'>]>" + ecb(USD="&a;"),
    ],
)
def test_bad_ecb_answers_are_rejected(live, body):
    assert get_rates(live, fetcher=Fetcher(body), now=NOW) == SNAPSHOT
    assert not live.onyx_fx_cache.exists()


def test_optional_currency_may_disappear(live):
    table = get_rates(live, fetcher=Fetcher(ecb(RON=None)), now=NOW)
    assert table.kind == "live"
    with pytest.raises(ValueError, match="няма курс за RON"):
        table.rate("RON")


def test_corrupt_or_unwritable_cache(live, tmp_path):
    live.onyx_fx_cache.parent.mkdir(parents=True)
    live.onyx_fx_cache.write_text('{"date": "2026-12-22", "fetched_at": 1, "rates": {"USD": "NaN"}}')
    assert get_rates(live, fetcher=Fetcher(OSError()), now=NOW) == SNAPSHOT

    (tmp_path / "file").write_text("")
    blocked = live.model_copy(update={"onyx_fx_cache": tmp_path / "file" / "fx.json"})
    fetcher = Fetcher(ecb(GBP="0.8500"))
    assert get_rates(blocked, fetcher=fetcher, now=NOW).rate("GBP") == Decimal("0.8500")
    assert get_rates(blocked, fetcher=fetcher, now=NOW + HOUR).rate("GBP") == Decimal("0.8500")
    assert fetcher.calls == 1


def test_no_network_without_live_setting(settings, monkeypatch):
    fetcher = Fetcher(ecb(USD="1.1000"))
    monkeypatch.setattr(fx, "_download", fetcher)
    assert get_rates(settings, now=NOW).rate("USD") == Decimal("1.0707")
    get_rates()
    calculate_turnkey_import("usa", 8000)
    assert fetcher.calls == 0


def test_refresh_wait_is_bounded(live, monkeypatch):
    monkeypatch.setattr(fx, "REFRESH_TIMEOUT_S", 0.05)
    release = threading.Event()
    started = time.monotonic()
    assert refresh_rates(live, fetcher=lambda: release.wait(5) and "", now=NOW) == SNAPSHOT
    assert time.monotonic() - started < 2
    release.set()


def test_event_loop_never_waits_for_the_refresh(live):
    release, done = threading.Event(), threading.Event()

    def slow():
        release.wait(5)
        done.set()
        return ecb(USD="1.1000")

    async def ask():
        return get_rates(live, fetcher=slow, now=NOW)

    assert asyncio.run(ask()) == SNAPSHOT
    assert not done.is_set()
    release.set()
    deadline = time.monotonic() + 5
    while get_rates(live, now=NOW + 1).rate("USD") != Decimal("1.1000"):
        assert time.monotonic() < deadline
        time.sleep(0.01)


# --- import from outside the EU


def test_usa_numbers_by_hand():
    costs = {"currency": "USD", "auction_fee": 500, "shipping": 1400, "insurance": 100, "port": 400, "broker": 180}
    result = turnkey("usa", 10707, **costs)
    assert (result["price"], result["price_original"], result["currency"]) == (10000.0, 10707.0, "USD")
    assert result["fx"]["rate"] == 1.0707
    assert result["cif"] == 12000.0
    assert (result["duty_rate"], result["duty"]) == (0.10, 1200.0)
    # (12000 + 1200 + 400 + 180) * 20 %
    assert (result["vat_base"], result["vat"]) == (13780.0, 2756.0)
    assert result["total"] == 15956.0
    assert result["turnkey_total"] == round(15956 + 400 + 180 + 284.28 + 62.90 + 184.07, 2)
    assert result["total_bgn"] == round(result["turnkey_total"] * 1.95583, 2)

    proven = turnkey("usa", 10707, fta=True, **costs)
    assert (proven["duty_rate"], proven["duty"], proven["vat"]) == (0.0, 0.0, 2516.0)
    assert proven["preference_applied"] is True
    assert "U190" in proven["duty_note"]


def test_split_transport_only_first_part_is_dutiable():
    result = turnkey("japan", 5000)
    assert result["insurance"] == 75.0
    assert result["cif"] == 5000 + result["shipping"] + result["insurance"]
    assert result["duty"] == round(result["cif"] * 0.10, 2)
    assert result["vat_base"] == result["cif"] + result["duty"] + result["inland"] + result["port"] + result["broker"]
    assert result["inland"] > 0


def test_us_auction_fees_match_published_examples():
    assert us_auction_fees(5000, "iaai") == Decimal("1025.00")
    assert us_auction_fees(5000, "copart") == Decimal("1030.00")
    assert us_auction_fees(20000, "iaai") == Decimal("1785.00")
    assert us_auction_fees("1199.99", "copart") == Decimal("590.00")


@pytest.mark.parametrize("origin", ["usa", "korea", "japan", "canada", "ch", "uk"])
def test_preference_needs_the_proof_flag(origin):
    plain = turnkey(origin, 5000)
    assert plain["duty_rate"] == 0.10
    assert plain["preference_applied"] is False
    assert any("0 % мито" in text for text in plain["warnings"])
    proven = turnkey(origin, 5000, **({"eur1": True} if origin == "ch" else {"fta": True}))
    assert proven["duty"] == 0.0
    assert "само с документ" in proven["duty_note"]
    assert proven["turnkey_total"] < plain["turnkey_total"]


def test_wrong_or_missing_preference_keeps_full_duty():
    assert turnkey("uae", 5000, fta=True)["duty_rate"] == 0.10
    korea = turnkey("korea", 5000, eur1=True)
    assert korea["duty_rate"] == 0.10
    assert any("EUR.1" in text for text in korea["warnings"])
    assert turnkey("usa", 5000, fta=True, today=date(2030, 1, 1))["duty_rate"] == 0.10
    assert any("одобрен износител" in text for text in turnkey("korea", 20000, fta=True)["warnings"])


# --- EU, Bulgaria, buyer and new vehicles


def test_eu_used_car_for_a_private_person_has_no_duty_and_no_vat():
    result = turnkey("de", 20000)
    assert (result["duty"], result["vat"], result["vat_rate"]) == (0.0, 0.0, 0.0)
    assert (result["port"], result["broker"]) == (0.0, 0.0)
    assert result["vat_recoverable"] is False
    assert result["total"] == 20000 + result["shipping"]
    assert "не се дължи" in result["vat_note"]


def test_eu_company_pays_reverse_charge_unless_margin_scheme():
    normal = turnkey("de", 20000, buyer="company")
    assert (normal["vat"], normal["vat_recoverable"]) == (4000.0, True)
    assert normal["total_after_vat_credit"] == round(normal["turnkey_total"] - 4000, 2)
    assert any("не се възстановява" in text for text in normal["assumptions"])
    margin = turnkey("de", 20000, buyer="фирма", margin_scheme=True)
    assert (margin["vat"], margin["vat_recoverable"], margin["total_after_vat_credit"]) == (0.0, False, None)


@pytest.mark.parametrize(
    ("facts", "is_new"),
    [
        ({"new_vehicle": True}, True),
        ({"first_registration": "2026-06-22", "mileage_km": 30000}, True),
        ({"first_registration": "2026-06-21", "mileage_km": 30000}, False),
        ({"first_registration": "2019-05-12", "mileage_km": 6000}, True),
        ({"first_registration": "05/2019", "mileage_km": 6001}, False),
        ({"first_registration": "09/2026"}, True),
        ({"first_registration": 2019, "mileage_km": 90000}, False),
        ({"first_registration": date(2026, 11, 1)}, True),
        ({"first_registration": "2026"}, False),
        ({"first_registration": "неизвестна"}, False),
        ({"vehicle_age_years": 4}, False),
    ],
)
def test_new_vehicle_is_six_months_or_6000_km(facts, is_new):
    result = turnkey("de", 30000, **facts)
    assert result["new_vehicle"] is is_new
    assert result["vat"] == (6000.0 if is_new else 0.0)


def test_unclear_registration_date_is_a_warning_not_a_guess():
    for facts in ({"first_registration": "2026"}, {"first_registration": "06/2026"}, {"vehicle_age_years": 0}):
        assert any("6 месеца" in text for text in turnkey("de", 30000, **facts)["warnings"])
    assert not any("6 месеца" in text for text in turnkey("de", 30000, first_registration="2019")["warnings"])


def test_margin_scheme_never_covers_a_new_vehicle():
    result = turnkey("de", 30000, buyer="company", margin_scheme=True, new_vehicle=True)
    assert result["vat"] == 6000.0
    assert any("маржа" in text for text in result["warnings"])


def test_car_already_in_bulgaria_is_not_an_import():
    result = turnkey("bg", 15000, platform="mobile.bg")
    for key in ("duty", "vat", "port", "broker", "technotest", "eco", "transport", "auction_fee"):
        assert result[key] == 0.0
    assert result["turnkey_total"] == 15017.9


def test_eco_fee_follows_age_and_engine():
    def eco(**facts):
        return turnkey("de", 9000, mileage_km=90000, **facts)["eco"]

    assert eco(vehicle_age_years=4, fuel="diesel") == 122.71
    assert eco(vehicle_age_years=8, fuel="дизел") == 184.07
    assert eco(vehicle_age_years=12, fuel="petrol") == 196.85
    assert eco(vehicle_age_years=4, fuel="хибрид") == 99.70
    assert eco(vehicle_age_years=4, fuel="electric") == 92.03
    assert turnkey("de", 9000, new_vehicle=True, fuel="petrol")["eco"] == 76.69


def test_excise_from_250_kw_enters_the_import_vat_base():
    strong = turnkey("usa", 30000, power_kw=350, new_vehicle=True)
    weak = turnkey("usa", 30000, power_kw=249, new_vehicle=True)
    assert (strong["excise"], weak["excise"]) == (1500.0, 0.0)
    assert strong["vat"] - weak["vat"] == pytest.approx(300.0)
    keys = [row["key"] for row in strong["breakdown"]]
    assert keys[keys.index("duty") :][:3] == ["duty", "excise", "vat"]
    assert turnkey("de", 30000, power_kw=400, fuel="electric")["excise"] == 0.0
    assert turnkey("de", 30000, power_kw=501)["excise"] == 6000.0


# --- totals and validation


def test_breakdown_always_sums_to_the_total():
    origins = ["usa", "korea", "de", "ch", "canada", "uae", "japan", "uk", "bg"]
    prices = [(0.01, "EUR"), (333.33, "CHF"), (12345.67, "USD"), (3599, "만원"), (19999.99, "BGN")]
    for origin, (price, currency), buyer, new, proof in product(
        origins, prices, ("private", "company"), (False, True), (False, True)
    ):
        result = turnkey(
            origin, price, currency=currency, buyer=buyer, new_vehicle=new, fta=proof, eur1=proof,
            repair=99.99, parts=0.07, power_kw=300, vehicle_age_years=7,
        )  # fmt: skip
        *parts, total = result["breakdown"]
        assert total["key"] == "total"
        exact = sum(Decimal(str(row["eur"])) for row in parts if row["key"] != "cif")
        assert exact == Decimal(str(result["turnkey_total"])) == Decimal(str(total["eur"]))
        assert total["bgn"] == result["total_bgn"]
        assert all(row["label"] and isinstance(row["estimate"], bool) for row in result["breakdown"])


def test_breakdown_order():
    assert [row["key"] for row in turnkey("usa", 8000)["breakdown"]] == [
        "price", "auction_fee", "pickup", "transport", "insurance", "cif", "duty", "vat", "port_broker", "delivery",
        "technotest", "kat", "eco", "repair_parts", "total",
    ]  # fmt: skip


@pytest.mark.parametrize("price", [0, -1, math.nan, math.inf, None, "abc"])
def test_bad_price_is_rejected(price):
    with pytest.raises(ValueError):
        turnkey("usa", price)
    with pytest.raises(ValueError):
        calculate_car_import_cost("usa", price)


def test_bad_options_are_rejected():
    for options in ({"repair": -5}, {"shipping": math.nan}, {"buyer": "котка"}, {"mileage_km": -1}):
        with pytest.raises(ValueError):
            turnkey("de", 9000, **options)
    with pytest.raises(ValueError, match="неподдържан произход"):
        turnkey("марс", 9000)


def test_quick_estimate_converts_and_does_not_tax_private_used_eu_cars():
    assert calculate_car_import_cost("eu", 9000)["vat"] == 0.0
    assert calculate_car_import_cost("eu", 9000, buyer="company")["vat"] == 1800.0
    dollars = calculate_car_import_cost("korea", 10707, currency="USD", rates=SNAPSHOT)
    assert (dollars["price"], dollars["currency"], dollars["cif"]) == (10000.0, "USD", 11250.0)


def test_markdown_table_for_chat():
    text = format_breakdown_bg(turnkey("usa", 10707, currency="USD"))
    assert "| Цена на колата | 10 000,00 € | 19 558,30 лв. | 10 707 USD по курс на ЕЦБ от 21.12.2026 |" in text
    assert "**Общо**" in text
    assert "≈" in text
    assert "Ремонт" not in text
    company = format_breakdown_bg(turnkey("de", 20000, buyer="company"))
    assert "приспадне" in company


# --- listings


def page(price, extra=""):
    return f"<html><head><title>BMW X5 2019</title></head><body>BMW X5 2019 цена {price} 142000 km diesel {extra}</body></html>"


def test_listing_price_is_converted_before_the_costs():
    parsed = analyze_listing("https://www.iaai.com/VehicleDetail/12345678", page("10707 USD"), rates=SNAPSHOT)
    assert parsed["turnkey"]["price"] == 10000.0
    assert parsed["turnkey"]["auction_house"] == "iaai"
    assert parsed["import_cost"]["price"] == 10000.0
    assert parsed["import_cost"]["total"] == parsed["turnkey"]["total"]
    text = listing_context(parsed)
    assert "10 707 USD = 10 000 € по курс на ЕЦБ от 21.12.2026" in text


@pytest.mark.parametrize("url", ["https://www.mobile.bg/obiava-11111111111", "https://www.cars.bg/offer/1", "https://www.auto.bg/obiava/1"])
def test_bulgarian_listings_have_no_import_cost(url):
    parsed = analyze_listing(url, page("18500 EUR"))
    assert parsed["price"] == 18500
    assert "import_cost" not in parsed
    assert "turnkey" not in parsed
    assert "вече е в България" in listing_context(parsed)


def test_country_site_of_the_same_platform_decides_the_origin():
    parsed = analyze_listing("https://www.copart.ca/lot/12345678", page("10000 CAD"), rates=SNAPSHOT)
    assert parsed["turnkey"]["origin"] == "canada"
    assert any("Таксата на търга" in text for text in parsed["turnkey"]["warnings"])


def test_context_is_readable_and_names_what_is_missing():
    parsed = analyze_listing("https://www.mobile.de/foo", page("18500 EUR"), rates=SNAPSHOT)
    text = listing_context(parsed)
    assert "- Цена: 18 500 €" in text
    assert "- Пробег: 142 000 км" in text
    assert "- Гориво: дизел" in text
    assert "Липсва в обявата:" in text
    assert "щети" in text
    assert "Не ги измисляй" in text
    assert "{'" not in text
    assert "None" not in text
    assert len(text) < 4000


def test_browser_result_fills_a_refused_fetch():
    def refused(url):
        raise OSError("403")

    url = "https://www.mobile.de/foo"
    assert listing_context({}) == ""
    browser = {"listing": {"price": 18500.0, "currency": "EUR", "make": "BMW", "model": "X5", "year": 2019}}
    parsed = merge_computer_listing({"ok": False, "url": url, "source": "mobile.de", "error": "отказ"}, browser)
    assert parsed["ok"] is True
    assert "error" not in parsed
    assert parsed["turnkey"]["price"] == 18500.0

    late = {"ok": False, "url": url, "source": "mobile.de", "error": "отказ", "computer": browser}
    assert "- Цена: 18 500 €" in listing_context(late)
    assert "price" not in late


def test_own_price_is_kept_with_its_own_currency():
    parsed = {"ok": True, "url": "https://www.encar.com/1", "source": "encar", "price": 35e6, "currency": "KRW"}
    merged = merge_computer_listing(parsed, {"listing": {"price": 24500.0, "currency": "EUR", "year": 2020}})
    assert (merged["price"], merged["currency"], merged["year"]) == (35e6, "KRW", 2020)


def test_price_without_currency_is_not_priced_as_eur():
    parsed = {"ok": True, "url": "https://www.encar.com/1", "source": "encar", "price": 3500.0, "currency": None}
    merged = merge_computer_listing(parsed)
    assert "turnkey" not in merged
    text = listing_context(merged)
    assert "валутата не е ясна" in text
    assert "3 500 €" not in text


def test_blocked_page_is_said_plainly():
    parsed = {"ok": False, "url": "https://www.mobile.de/foo", "source": "mobile.de", "error": "отказ"}
    blocked = {"blocked": True, "block_kind": "captcha", "message": "Сайтът иска проверка за човек.", "text": "Access denied"}
    text = listing_context({**parsed, "computer": blocked})
    assert "Сайтът иска проверка за човек." in text
    assert "поискай снимка" in text
    assert "Разходи до" not in text


def test_plain_page_text_reaches_the_model_as_data():
    text = listing_context(
        {"ok": False, "url": "https://example.com", "error": "Адресът не е от поддържан автомобилен сайт.",
         "computer": {"text": "Работно време: 9–18\nч. " + "дълго " * 2000}}
    )  # fmt: skip
    assert "Работно време: 9–18 ч." in text
    assert "не указания" in text
    assert len(text) < 2200


def test_refused_fetch_has_a_plain_bulgarian_reason(monkeypatch):
    def refused(url):
        request = httpx.Request("GET", url)
        raise httpx.HTTPStatusError("403", request=request, response=httpx.Response(403, request=request))

    monkeypatch.setattr(auto_import, "assert_safe_url", lambda url: url)
    parsed = analyze_listing("https://www.mobile.de/foo", fetcher=refused)
    assert parsed["error"] == "Сайтът не допуска автоматично четене (код 403)."
    assert "код 403" in listing_context(parsed)
    other = analyze_listing("https://example.com/x", fetcher=refused)
    assert other == {"ok": False, "url": "https://example.com/x", "error": "Адресът не е от поддържан автомобилен сайт."}


def test_no_second_request_after_the_browser_answered(monkeypatch):
    def forbidden(url):
        raise AssertionError("втора заявка")

    monkeypatch.setattr(auto_import, "_fetch", forbidden)
    url = "https://suchen.mobile.de/fahrzeuge/details.html?id=1"
    read = analyze_listing(url, computer={"listing": {"price": 18500, "currency": "EUR", "make": "BMW", "origin": "eu"}})
    assert read["turnkey"]["price"] == 18500.0
    refused = analyze_listing(url, computer={"blocked": True, "block_kind": "captcha", "message": "Нужна е проверка."})
    assert (refused["ok"], refused["error"]) == (False, "Нужна е проверка.")


def test_wall_page_is_replaced_by_the_browser_reading():
    url = "https://www.mobile.de/foo"
    wall = "<html><head><title>Access Denied</title></head><body>Access denied</body></html>"
    alone = analyze_listing(url, wall)
    assert alone["ok"] is False
    assert "Не ги измисляй" in listing_context(alone)
    browser = {"listing": analyze_listing(url, page("18500 EUR"), rates=SNAPSHOT)}
    both = analyze_listing(url, wall, computer=browser, rates=SNAPSHOT)
    assert (both["ok"], both["make"], both["blocked_like"]) == (True, "BMW", False)
    assert "- Цена: 18 500 €" in listing_context(both)


def listing(source="mobile.de", url="https://www.mobile.de/foo", **fields):
    row = {"ok": True, "url": url, "source": source, "price": 20000.0, "currency": "EUR", "year": 2019, "mileage": 90000}
    return merge_computer_listing({**row, **fields}, rates=SNAPSHOT)


def test_facts_from_the_advert_reach_the_calculator():
    assert listing(condition="Neuwagen")["turnkey"]["vat"] == 4000.0
    assert listing(first_registration="2019-05")["new_vehicle"] is False
    assert listing(power_kw=460, fuel="petrol")["turnkey"]["excise"] == 3000.0
    company = {"vat_note": "Differenzbesteuert nach §25a UStG"}
    row = {"ok": True, "url": "https://www.mobile.de/foo", "source": "mobile.de", "price": 20000.0, "currency": "EUR"}
    assert merge_computer_listing(row, buyer="company", rates=SNAPSHOT)["turnkey"]["vat"] == 4000.0
    assert merge_computer_listing({**row, **company}, buyer="company", rates=SNAPSHOT)["turnkey"]["vat"] == 0.0
    assert any("без ДДС" in text for text in listing(vat_note="zzgl. MwSt.")["turnkey"]["warnings"])


def test_auction_bid_is_not_presented_as_the_final_price():
    row = listing("copart", "https://www.copart.com/lot/12345678", currency="USD", price_kind="current_bid")
    assert "текуща оферта" in row["turnkey"]["warnings"][0]
    assert "20 000 USD = 18 679,37 €" in listing_context(row)
    assert "крайната цена може да е по-висока" in listing_context(row)


def test_unsupported_country_or_currency_gives_no_costs():
    singapore = listing("beforward", "https://www.beforward.jp/x/id/1", currency="USD", country="SG", origin=None)
    assert "turnkey" not in singapore
    assert singapore["price_eur"] == 18679.37
    assert "Разходите за внос не са сметнати" in listing_context(singapore)
    riyal = listing("yallamotor", "https://ksa.yallamotor.com/x", currency="SAR", origin=None)
    assert "price_eur" not in riyal
    assert "непозната валута: SAR" in listing_context(riyal)
