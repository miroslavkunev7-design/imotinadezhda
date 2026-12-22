"""Full cost of bringing a car to Bulgaria, from the listed price to registration."""

from __future__ import annotations

import calendar
import re
from dataclasses import dataclass
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from core.domain.fx import BGN_PER_EUR, FxTable, bg_date, cents, format_amount, get_rates, to_decimal
from core.domain.listings import PLATFORMS, platform_origin

# Tax rules, tariffs and price ranges below were last checked on this date.
CHECKED_ON = "2026-12-22"

ORIGIN_ALIASES = {
    **dict.fromkeys(("usa", "us", "сащ", "америка"), "usa"),
    **dict.fromkeys(("korea", "kr", "корея", "южна корея"), "korea"),
    **dict.fromkeys(
        (
            "eu", "de", "germany", "at", "be", "cz", "dk", "es", "fi", "fr", "gr", "hr", "hu", "ie", "it", "lt",
            "lu", "lv", "nl", "pl", "pt", "ro", "se", "si", "sk", "ee", "cy", "mt",
            "ес", "европа", "германия", "австрия", "белгия", "франция", "италия", "испания", "нидерландия",
            "холандия", "полша", "румъния", "гърция", "швеция", "чехия",
        ),
        "eu",
    ),
    **dict.fromkeys(("ch", "switzerland", "швейцария"), "ch"),
    **dict.fromkeys(("ca", "canada", "канада"), "canada"),
    **dict.fromkeys(("uae", "ae", "dubai", "оае", "дубай", "емирства"), "uae"),
    **dict.fromkeys(("jp", "japan", "япония"), "japan"),
    **dict.fromkeys(("uk", "gb", "великобритания", "англия"), "uk"),
    **dict.fromkeys(("bg", "bulgaria", "българия"), "bg"),
}

PLATFORM_ORIGIN = {source: platform_origin(source) for source in PLATFORMS}

AUCTIONS = {source for source, info in PLATFORMS.items() if info.auction}
AUCTION_FEE_MISSING = "Таксата на търга не е включена, защото не е известна. Добави я към сметката."

BUYER_ALIASES = {
    **dict.fromkeys(("private", "person", "частно лице"), "private"),
    **dict.fromkeys(("company", "business", "фирма"), "company"),
}

STANDARD_DUTY = Decimal("0.10")
VAT = Decimal("0.20")

BROKER = 180.0
# Технотест 233.15 + удостоверение от ИА „Автомобилна администрация“ 51.13.
TECHNOTEST = 284.28
KAT_FEE = Decimal("17.90")
# Държавната такса и обичаен годишен технически преглед.
KAT = 62.90
# All-risk cargo cover on a car by sea costs about 1 to 2.5 % of its value.
INSURANCE = Decimal("0.015")

# ДВ бр. 61/29.07.2025, in BGN: new, up to 5, 5 to 10, over 10 years.
ECO_BGN = {
    "ice": (150, 240, 360, 385),
    "hybrid": (105, 195, 290, 310),
    "electric": (102, 180, 270, 290),
}
# Middle of the range, used when the age is unknown.
ECO = float(cents(ECO_BGN["ice"][2] / BGN_PER_EUR))


@dataclass(frozen=True)
class Route:
    shipping: Decimal  # ship or car carrier up to the EU border, part of the customs value
    inland: Decimal  # from the port to the first place in Bulgaria
    port: Decimal
    note: str
    pickup: Decimal = Decimal(0)  # from the seller to the port abroad, part of the customs value
    pickup_note: str = ""
    inland_note: str = ""

    @property
    def by_sea(self) -> bool:
        return self.inland > 0


_HOME = "от Варна или Бургас до дома"
_CARRIER = "автовоз от Северна Европа до България"
ROUTES = {
    "usa": Route(
        Decimal(1850), Decimal(280), Decimal(400), "кораб до Варна или Бургас, обичайно 1 400–2 600 €",
        Decimal(700), "от търга до пристанището в САЩ, обичайно 230–1 400 €", _HOME,
    ),
    "canada": Route(
        Decimal(2400), Decimal(280), Decimal(400), "кораб до Варна заедно с превоза в Канада, обичайно 1 800–3 000 €",
        inland_note=_HOME,
    ),
    "uae": Route(
        Decimal(2700), Decimal(280), Decimal(400), "кораб до Варна заедно с превоза в ОАЕ, обичайно 2 150–3 300 €",
        inland_note=_HOME,
    ),
    "korea": Route(
        Decimal(1700), Decimal(1050), Decimal(700), "кораб до Северна Европа, обичайно 1 600–2 800 €",
        Decimal(500), "до пристанището в Корея, обичайно 370–650 €", f"{_CARRIER}, обичайно 900–1 200 €",
    ),
    "japan": Route(
        Decimal(1900), Decimal(1000), Decimal(700),
        "кораб до Северна Европа заедно с превоза в Япония, обичайно 800–3 000 €",
        inland_note=f"{_CARRIER}, обичайно 700–1 250 €",
    ),
    "ch": Route(
        Decimal(800), Decimal(0), Decimal(0), "автовоз; няма проверена цена, ползвана е тази за Германия (500–1 000 €)"
    ),
    "uk": Route(
        Decimal(1200), Decimal(0), Decimal(0), "груба оценка; само от Ротердам до България автовозът е 900–1 150 €"
    ),
    "eu": Route(Decimal(800), Decimal(0), Decimal(0), "автовоз, обичайно 500–1 000 € от Германия"),
    "bg": Route(Decimal(0), Decimal(0), Decimal(0), "колата вече е в България"),
}
PORT = float(ROUTES["usa"].port)
LAND = {origin: float(route.pickup + route.shipping + route.inland) for origin, route in ROUTES.items()}


@dataclass(frozen=True)
class Preference:
    proof: str
    hint: str
    until: date | None = None


# Origin means where the car was BUILT. Without proof the full 10 % is due.
PREFERENCES = {
    "usa": Preference(
        "доказан произход от САЩ (код U190) и пряк превоз от САЩ",
        "Кола, произведена в САЩ, може да влезе с 0 % мито, ако има доказателство за произхода (код U190) и за "
        "прекия превоз. За кола, сглобена в Германия, Мексико или Япония, това не важи.",
        date(2029, 12, 31),
    ),
    "korea": Preference(
        "декларация за корейски произход върху фактурата и пряк превоз",
        "Кола, произведена в Корея, може да влезе с 0 % мито, ако продавачът даде декларация за произход върху "
        "фактурата. Над 6 000 € я издава само одобрен износител.",
    ),
    "japan": Preference(
        "изявление за японски произход от износителя (код U110) или знание на вносителя (код U112)",
        "Кола, произведена в Япония, може да влезе с 0 % мито, ако има изявление за произход от износителя.",
    ),
    "canada": Preference(
        "декларация за канадски произход от износителя",
        "Кола, произведена в Канада, може да влезе с 0 % мито, ако износителят даде декларация за произход. Много "
        "коли в Канада са сглобени другаде и нямат право на това.",
    ),
    "ch": Preference(
        "сертификат EUR.1 или, до 6 000 €, декларация за произход върху фактурата",
        "Кола, произведена в ЕС или Швейцария, може да влезе с 0 % мито със сертификат EUR.1. Поискай го от продавача "
        "преди покупката.",
    ),
    "uk": Preference(
        "изявление за британски произход от износителя",
        "Само кола, произведена във Великобритания, може да влезе с 0 % мито, ако има изявление за произход. Немска "
        "или японска кола оттам плаща 10 %.",
    ),
}
RETURNED_GOODS = (
    "Кола, която е изнесена от ЕС преди по-малко от 3 години, може да се върне без мито, ако има документ за износа. "
    "ДДС се дължи и тогава."
)

# Buyer fee by sale price in USD: (upper bound, fee). IAAI's published table; Copart's
# secured-payment table for non-clean titles has the same bands.
_BUYER_FEE = tuple(
    (Decimal(limit), Decimal(str(fee)))
    for limit, fee in (
        (50, 25), (100, 45), (200, 80), (300, 130), (350, 137.5), (400, 145), (450, 175), (500, 185), (550, 205),
        (600, 210), (700, 240), (800, 270), (900, 295), (1000, 320), (1200, 375), (1300, 395), (1400, 410),
        (1500, 430), (1600, 445), (1700, 465), (1800, 485), (2000, 510), (2400, 535), (2500, 570), (3000, 610),
        (3500, 655), (4000, 705), (4500, 725), (5000, 750), (5500, 775), (6000, 800), (6500, 825), (7000, 845),
        (7500, 880), (8000, 900), (8500, 925), (10000, 945), (15000, 1000),
    )
)
_LIVE_BID_FEE = tuple(
    (Decimal(limit), Decimal(fee))
    for limit, fee in ((100, 0), (500, 50), (1000, 65), (1500, 85), (2000, 95), (4000, 110), (6000, 125), (8000, 145))
)
# IAAI: service 105 + title 20. Copart: gate 95 + environment 15 + title 20.
_FIXED_FEES = {"iaai": Decimal(125), "copart": Decimal(130)}

# From 1 January 2027 (ДВ бр. 110/08.12.2026): (upper bound in kW, EUR for a new car).
EXCISE_FROM_KW = 250
_EXCISE = ((Decimal(300), Decimal(500)), (Decimal(350), Decimal(1500)), (Decimal(500), Decimal(3000)))
_EXCISE_TOP = Decimal(6000)


def normalize_origin(origin: str) -> str:
    key = (origin or "").strip().lower()
    if key not in ORIGIN_ALIASES:
        raise ValueError("неподдържан произход")
    return ORIGIN_ALIASES[key]


def us_auction_fees(price_usd: Any, house: str = "copart") -> Decimal:
    """All fees of a US salvage auction in USD for a live online win paid by wire."""
    price = to_decimal(price_usd, "цената")
    buyer = next((fee for limit, fee in _BUYER_FEE if price < limit), price * Decimal("0.075"))
    bid = next((fee for limit, fee in _LIVE_BID_FEE if price < limit), Decimal(160))
    return cents(buyer + bid + _FIXED_FEES.get(house, _FIXED_FEES["copart"]))


def calculate_turnkey_import(
    origin: str,
    price: float,
    *,
    repair: float = 0.0,
    fta: bool = False,
    eur1: bool = False,
    margin_scheme: bool = False,
    platform: str | None = None,
    currency: str = "EUR",
    buyer: str = "private",
    new_vehicle: bool = False,
    parts: float = 0.0,
    shipping: float | None = None,
    auction_fee: float | None = None,
    technotest: float | None = None,
    first_registration: Any | None = None,
    mileage_km: float | None = None,
    vehicle_age_years: float | None = None,
    rates: FxTable | None = None,
    settings: Any | None = None,
    port: float | None = None,
    broker: float | None = None,
    kat: float | None = None,
    eco: float | None = None,
    fuel: str | None = None,
    power_kw: float | None = None,
    insurance: float | None = None,
    pickup: float | None = None,
    delivery: float | None = None,
    today: date | None = None,
) -> dict[str, Any]:
    """Price a car import; every amount in the result is EUR unless the key says otherwise.

    ``price`` is in ``currency``; the optional cost overrides are in EUR. ``fta`` and
    ``eur1`` mean that the buyer really holds the proof of origin. ``power_kw`` is the
    power of the combustion engine and matters only for the excise duty from 250 kW up.
    ``shipping`` alone means one total for the whole way; with ``pickup`` or ``delivery``
    beside it the three legs are counted separately.
    """
    resolved = PLATFORM_ORIGIN.get(platform or "") or normalize_origin(origin)
    who = BUYER_ALIASES.get((buyer or "").strip().lower())
    if who is None:
        raise ValueError("купувачът трябва да е частно лице или фирма")
    day = today or date.today()
    table = rates or get_rates(settings)

    paid = to_decimal(price, "цената")
    if paid <= 0:
        raise ValueError("цената трябва да е по-голяма от нула")
    converted = table.to_eur(paid, currency)
    amount = converted.eur
    if amount <= 0:
        raise ValueError("цената е твърде малка")
    car = _car_facts(new_vehicle, first_registration, mileage_km, vehicle_age_years, fuel, power_kw, day)
    route = ROUTES[resolved]
    third_country = resolved not in {"eu", "bg"}
    company = who == "company"

    assumptions = [f"Данъците, таксите и цените за превоз са проверени на {bg_date(CHECKED_ON)} г."]
    warnings: list[str] = list(car.doubts) if resolved == "eu" else []
    if converted.currency not in {"EUR", "BGN"} and (day - date.fromisoformat(converted.date)).days > 7:
        warnings.append(f"Курсът е от {bg_date(converted.date)} г. Провери днешния преди плащане.")

    auction, auction_note, auction_estimate = _auction(resolved, platform, amount, auction_fee, table)
    if resolved == "usa" and platform is None and auction_fee is None:
        assumptions.append("Приемам, че колата се купува от търг (Copart или IAAI).")
    if resolved not in {"usa", "bg"} and platform in AUCTIONS and auction_fee is None:
        warnings.append(AUCTION_FEE_MISSING)

    sea = _non_negative(shipping, "транспортът", route.shipping)
    # One total for the whole transport cannot be split, so all of it enters the customs value.
    whole = shipping is not None
    pick = _non_negative(pickup, "превозът в страната на колата", Decimal(0) if whole else route.pickup)
    inland = _non_negative(delivery, "превозът до дома", Decimal(0) if whole else route.inland)
    ship = pick + sea
    transport = ship + inland
    transport_note = "по твоя цена" if whole else route.note
    cover = _non_negative(insurance, "застраховката", cents(amount * INSURANCE) if route.by_sea else Decimal(0))
    port_fee = _non_negative(port, "таксата на пристанището", route.port)
    broker_fee = _non_negative(broker, "таксата на митническия брокер", Decimal(str(BROKER)) if third_country else Decimal(0))

    customs_value = amount + auction + ship + cover
    duty_rate, duty_note, preference = _duty_rate(resolved, fta, eur1, amount, day, warnings)
    duty = cents(customs_value * duty_rate)
    excise, excise_note = _excise(car, resolved, assumptions)

    if third_country:
        # VAT base, чл. 55, ал. 1 ЗДДС: customs value + duty + excise + costs to the first destination in Bulgaria.
        vat_base = customs_value + duty + excise + inland + port_fee + broker_fee
        vat_note = "20 % върху цената, превоза, митото и разходите до България; събира се от митницата"
    else:
        taxed, vat_note = _vat_inside_eu(resolved, car, company, margin_scheme, warnings)
        vat_base = amount + auction if taxed else Decimal(0)
    vat_rate = VAT if vat_base else Decimal(0)
    vat = cents(vat_base * vat_rate)
    recoverable = company and vat > 0
    if recoverable:
        vat_note += "; фирмата може да го приспадне само при условията на чл. 70 от ЗДДС"
        assumptions.append(
            "Приемам, че фирмата е регистрирана по ДДС и купува колата за препродажба, отдаване под наем, такси, "
            "куриерска дейност или учебни курсове. За обикновен служебен лек автомобил ДДС не се възстановява."
        )

    if third_country and car.new and car.fuel == "electric":
        warnings.append(
            "За нов електромобил, произведен в Китай, има и изравнително мито от 7,8 до 35,3 %. То не е включено."
        )
    if third_country and car.new and car.fuel == "hybrid":
        warnings.append(
            "До 18.06.2027 г. за нови хибриди от страни извън ЕС има квоти. Ако квотата е изчерпана, вносът е спрян."
        )

    test_fee, test_note = _technotest(resolved, technotest, car)
    kat_fee, kat_note = _kat(resolved, kat)
    if resolved == "bg":
        warnings.append(
            "Не са включени местният данък при покупка на кола (определя го общината) и нотариалната такса."
        )
    eco_fee, eco_note, eco_estimate = _eco(resolved, eco, car)
    repair_cost = _non_negative(repair, "ремонтът")
    parts_cost = _non_negative(parts, "частите")

    assumptions.append(f"Купувачът е {'фирма' if company else 'частно лице'}.")
    if resolved != "bg" and not car.new:
        assumptions.append(
            "Колата е употребявана: над 6 месеца от първата регистрация и над 6 000 км."
            if car.known_used
            else "Приемам, че колата е употребявана: над 6 месеца от първата регистрация и над 6 000 км."
        )

    # Every guessed amount inside the customs value makes the duty and the VAT a guess too.
    taxed_estimate = (
        auction_estimate or not whole and sea > 0 or pickup is None and pick > 0 or insurance is None and cover > 0
    )
    lines = [
        _line("price", "Цена на колата", amount, _price_note(converted), False),
        _line("auction_fee", "Търгова такса", auction, auction_note, auction_estimate),
        _line(
            "pickup", "Превоз в страната на колата", pick,
            "по твоя цена" if pickup is not None else route.pickup_note, pickup is None and pick > 0,
        ),
        _line("transport", "Кораб" if route.by_sea and not whole else "Транспорт", sea, transport_note, not whole and sea > 0),
        _line(
            "insurance", "Застраховка на превоза", cover,
            "по твоя цена" if insurance is not None else "1,5 % от цената, обичайно 1–2,5 %", insurance is None and cover > 0,
        ),
        *([_line("cif", "Митническа стойност (CIF)", customs_value, "база за митото; не се добавя втори път", taxed_estimate)]
          if third_country else []),
        _line("duty", "Мито", duty, duty_note, duty > 0 and taxed_estimate),
        _line(
            "vat", "ДДС", vat, vat_note,
            third_country and (taxed_estimate or port is None or broker is None or delivery is None and inland > 0),
        ),
        _line(
            "port_broker",
            "Пристанище и митнически брокер",
            port_fee + broker_fee,
            _port_note(resolved, port, broker),
            third_country and (port is None or broker is None),
        ),
        _line(
            "delivery", "Превоз до дома", inland,
            "по твоя цена" if delivery is not None else route.inland_note, delivery is None and inland > 0,
        ),
        _line("technotest", "Технотест", test_fee, test_note, False),
        _line("kat", "КАТ и технически преглед" if kat is None and resolved != "bg" else "Регистрация в КАТ", kat_fee, kat_note, kat is None and resolved != "bg"),
        _line("eco", "Екотакса (продуктова такса)", eco_fee, eco_note, eco_estimate),
        _line("repair_parts", "Ремонт и части", repair_cost + parts_cost, "", False),
    ]
    if excise:
        at = next(index for index, line in enumerate(lines) if line["key"] == "vat")
        lines.insert(at, _line("excise", "Акциз", excise, excise_note, not car.new))
    import_total = amount + auction + transport + cover + duty + excise + vat
    turnkey = import_total + port_fee + broker_fee + test_fee + kat_fee + eco_fee + repair_cost + parts_cost
    lines.append(_line("total", "Общо", turnkey, "", any(line["estimate"] for line in lines)))

    result: dict[str, Any] = {
        "origin": resolved,
        "platform": platform,
        "price": float(amount),
        "price_original": float(converted.amount),
        "currency": converted.currency,
        "fx": table.info(converted.currency),
        "buyer": who,
        "new_vehicle": car.new,
        "auction_fee": float(auction),
        "shipping": float(ship),
        "pickup": float(pick),
        "insurance": float(cover),
        "inland": float(inland),
        "transport": float(transport),
        "cif": float(customs_value),
        "fta": bool(fta),
        "eur1": bool(eur1),
        "preference_applied": preference,
        "duty_rate": float(duty_rate),
        "duty": float(duty),
        "duty_note": duty_note,
        "excise": float(excise),
        "margin_scheme": bool(margin_scheme),
        "vat_rate": float(vat_rate),
        "vat_base": float(vat_base),
        "vat": float(vat),
        "vat_recoverable": recoverable,
        "vat_note": vat_note,
        "note": vat_note,
        "total": float(import_total),
        "port": float(port_fee),
        "broker": float(broker_fee),
        "technotest": float(test_fee),
        "kat": float(kat_fee),
        "eco": float(eco_fee),
        "repair": float(repair_cost),
        "parts": float(parts_cost),
        "turnkey_total": float(turnkey),
        "total_bgn": float(cents(turnkey * BGN_PER_EUR)),
        "total_after_vat_credit": float(turnkey - vat) if recoverable else None,
        "breakdown": lines,
        "assumptions": assumptions,
        "warnings": warnings,
        "checked_on": CHECKED_ON,
    }
    if resolved == "usa":
        result["auction_house"] = "iaai" if platform == "iaai" else "copart"
    if resolved == "eu":
        result.update(sale_price=float(amount), margin=0.0)
    return result


def format_breakdown_bg(result: dict[str, Any]) -> str:
    """Markdown table in EUR with a BGN reference column, then the assumptions and warnings."""
    rows = ["| Разход | Евро | Лева (за справка) | Пояснение |", "| --- | ---: | ---: | --- |"]
    for line in result["breakdown"]:
        # Zero lines stay only where the zero itself is the answer.
        if not line["eur"] and line["key"] not in {"duty", "vat"}:
            continue
        if line["key"] == "cif":
            rows.append(f"| *{line['label']}* | *{format_amount(line['eur'], decimals=2)}* | | *{line['note']}* |")
            continue
        about = "≈ " if line["estimate"] else ""
        eur = f"{about}{format_amount(line['eur'], decimals=2)}"
        bgn = format_amount(line["bgn"], "BGN", decimals=2)
        label = line["label"]
        if line["key"] == "total":
            label, eur, bgn = f"**{label}**", f"**{eur}**", f"**{bgn}**"
        rows.append(f"| {label} | {eur} | {bgn} | {line['note']} |")
    parts = ["\n".join(rows)]
    if any(line["estimate"] for line in result["breakdown"]):
        parts.append("≈ означава ориентировъчна сума.")
    shown = [line["bgn"] for line in result["breakdown"] if line["key"] not in {"cif", "total"}]
    if abs(sum(shown) - result["total_bgn"]) >= 0.005:
        parts.append("Левовете са превалутирани ред по ред, затова сборът им може да се различава с няколко стотинки от общата сума.")
    if result.get("total_after_vat_credit") is not None:
        after = format_amount(result["total_after_vat_credit"], decimals=2)
        parts.append(f"Ако фирмата има право да приспадне ДДС, крайният разход е {after}.")
    for title, key in (("Важно", "warnings"), ("Приети условия", "assumptions")):
        if result.get(key):
            parts.append(f"**{title}**\n" + "\n".join(f"- {text}" for text in result[key]))
    return "\n\n".join(parts)


@dataclass(frozen=True)
class _Car:
    new: bool
    new_reason: str
    known_used: bool
    age_years: float | None
    fuel: str | None
    power_kw: Decimal | None
    doubts: tuple[str, ...]  # matter only where new and used cars are taxed differently


_CHECK_AGE = (
    "Провери точната дата на първа регистрация. Ако не са минали 6 месеца, колата се смята за нова и при покупка от "
    "ЕС се дължи 20 % ДДС и от частно лице."
)


def _car_facts(
    flagged_new: bool,
    first_registration: Any,
    mileage_km: Any,
    age_years: Any,
    fuel: str | None,
    power_kw: Any,
    day: date,
) -> _Car:
    """New for tax means up to 6 months OR up to 6 000 km; one of the two is enough."""
    doubts: list[str] = []
    mileage = None if mileage_km is None else _non_negative(mileage_km, "пробегът")
    power = None if power_kw is None else _non_negative(power_kw, "мощността")
    age = None if age_years is None else float(_non_negative(age_years, "възрастта"))
    span = _registration_span(first_registration)
    older: bool | None = None
    if span:
        fresh = [day <= _add_months(point, 6) for point in span]
        older = not any(fresh) if fresh[0] == fresh[1] else None
        if older is None:
            doubts.append(_CHECK_AGE)
        if age is None:
            whole_year = span[0].year == span[1].year and span[0].month != span[1].month
            age = float(day.year - span[0].year) if whole_year else max(0, (day - span[0]).days) / 365.25
    elif age is not None:
        older = True if age >= 1 else None
        if older is None:
            doubts.append(_CHECK_AGE)

    reason = ""
    if mileage is not None and mileage <= 6000:
        reason = "пробегът е до 6 000 км"
    if older is False:
        reason = "до 6 месеца от първата регистрация"
    if flagged_new and not reason:
        reason = "отбелязана е като нова"
        if older and mileage is not None:
            doubts.append("Колата е отбелязана като нова, но по дата и пробег изглежда употребявана. Провери.")
    known_used = bool(older) and mileage is not None and not reason
    return _Car(bool(reason), reason, known_used, age, _fuel_kind(fuel), power, tuple(doubts))


def _registration_span(value: Any) -> tuple[date, date] | None:
    """Earliest and latest day the given text can mean ("05/2019", "2019-05-12", "2019")."""
    if isinstance(value, datetime):
        value = value.date()
    if isinstance(value, date):
        return value, value
    text = str(value or "").strip()
    full = re.match(r"(\d{4})-(\d{1,2})-(\d{1,2})", text)
    numbers = full.groups() if full else None
    if numbers is None and (full := re.match(r"(\d{1,2})[./](\d{1,2})[./](\d{4})", text)):
        numbers = tuple(reversed(full.groups()))
    if numbers is None and (month := re.fullmatch(r"(\d{4})[-./](\d{1,2})", text)):
        numbers = month.groups()
    if numbers is None and (month := re.match(r"(\d{1,2})[-./](\d{4})", text)):
        numbers = tuple(reversed(month.groups()))
    if numbers is None and re.fullmatch(r"\d{4}", text):
        numbers = (text,)
    if numbers is None:
        return None
    values = [int(number) for number in numbers]
    try:
        first = date(values[0], values[1] if len(values) > 1 else 1, values[2] if len(values) > 2 else 1)
    except ValueError:
        return None
    if len(values) == 3:
        return first, first
    if len(values) == 2:
        return first, first.replace(day=calendar.monthrange(first.year, first.month)[1])
    return first, date(first.year, 12, 31)


def _add_months(day: date, months: int) -> date:
    index = day.month - 1 + months
    year, month = day.year + index // 12, index % 12 + 1
    return date(year, month, min(day.day, calendar.monthrange(year, month)[1]))


def _fuel_kind(fuel: str | None) -> str | None:
    text = (fuel or "").strip().lower()
    if not text:
        return None
    if any(word in text for word in ("hybrid", "хибрид", "plug")):
        return "hybrid"
    if any(word in text for word in ("electric", "електр", "elektro")):
        return "electric"
    return "ice"


def _non_negative(value: Any, name: str, default: Decimal = Decimal(0)) -> Decimal:
    if value is None:
        return default
    number = to_decimal(value, name)
    if number < 0:
        raise ValueError(f"{name} не може да е отрицателно число")
    return cents(number)


def _auction(
    origin: str, platform: str | None, amount: Decimal, given: Any, table: FxTable
) -> tuple[Decimal, str, bool]:
    if given is not None:
        return _non_negative(given, "търговата такса"), "по твоя цена", False
    if origin != "usa":
        return Decimal(0), "", False
    fee_usd = us_auction_fees(table.from_eur(amount, "USD"), platform or "copart")
    names = {"iaai": "по тарифата на IAAI", "manheim": "няма проверена тарифа за Manheim, ползвана е тази на Copart"}
    note = names.get(platform or "", "по тарифата на Copart")
    note += f", {format_amount(fee_usd, 'USD')}; посредник за достъп до търга обичайно струва още 200–350 USD"
    return table.to_eur(fee_usd, "USD").eur, note, True


def _duty_rate(
    origin: str, fta: bool, eur1: bool, amount: Decimal, day: date, warnings: list[str]
) -> tuple[Decimal, str, bool]:
    if origin == "eu":
        return Decimal(0), "няма мито при покупка от ЕС", False
    if origin == "bg":
        return Decimal(0), "няма мито, колата вече е в България", False
    if origin in {"usa", "canada"}:
        warnings.append("Пикап може да се води товарен автомобил. Тогава пълното мито е до 22 %.")
    rule = PREFERENCES.get(origin)
    if rule and rule.until and day > rule.until:
        rule = None
    claimed = fta or (eur1 and origin == "ch")
    if rule and claimed:
        if amount > 6000 and (origin == "korea" or (origin == "ch" and not eur1)):
            who = "одобрен износител" if origin == "korea" else "одобрен износител, иначе трябва сертификат EUR.1"
            warnings.append(f"Над 6 000 € декларацията за произход я издава само {who}.")
        return Decimal(0), f"0 % само с документ: {rule.proof}; без него е 10 %", True
    if rule:
        if eur1:
            warnings.append("Сертификат EUR.1 не намалява митото за тази държава. Нужен е друг документ за произход.")
        warnings.append(rule.hint)
        if origin in {"ch", "uk"}:
            warnings.append(RETURNED_GOODS)
        return STANDARD_DUTY, "10 % върху цената с превоза до ЕС; без документ за произход", False
    if claimed or eur1:
        warnings.append("За тази държава няма намалено мито, затова е сметнато пълното.")
    warnings.append(RETURNED_GOODS)
    return STANDARD_DUTY, "10 % върху цената с превоза до ЕС", False


def _vat_inside_eu(
    origin: str, car: _Car, company: bool, margin_scheme: bool, warnings: list[str]
) -> tuple[bool, str]:
    """Is Bulgarian VAT due on a car that does not pass customs, and why."""
    if origin == "bg":
        return False, "няма нов ДДС, колата вече е в България"
    if car.new:
        warnings.append("Цената на нова кола трябва да е без чуждия ДДС. Ако в обявата е с него, първо го извади.")
        if not company:
            warnings.append("ДДС за новата кола се декларира и плаща в НАП до 14 дни след края на месеца на фактурата.")
        if margin_scheme:
            warnings.append("Режимът на маржа не важи за нови коли, затова е сметнат пълен ДДС.")
        return True, f"20 % върху цената, защото колата се смята за нова ({car.new_reason}); дължи се в България"
    if margin_scheme:
        return False, "колата се продава по режим на маржа и в България не се дължи ДДС"
    if company:
        warnings.append(
            "Сметката приема, че цената е без чуждия ДДС. Ако продавачът е частно лице или продава по режим на маржа, "
            "ДДС не се начислява."
        )
        return True, "20 % самоначисляване с протокол по чл. 117 от ЗДДС, върху цената без чуждия ДДС"
    return False, "не се дължи в България: колата е употребявана, а данъкът на продавача, ако има, вече е в цената"


def _excise(car: _Car, origin: str, assumptions: list[str]) -> tuple[Decimal, str]:
    if car.fuel == "electric":
        return Decimal(0), ""
    if car.power_kw is None:
        assumptions.append(
            f"Акциз не е включен, защото мощността не е посочена. От 01.01.2027 г. той се дължи за двигател с "
            f"вътрешно горене от {EXCISE_FROM_KW} kW (340 к.с.) нагоре: от 500 до 6 000 €."
        )
        return Decimal(0), ""
    if car.power_kw < EXCISE_FROM_KW:
        return Decimal(0), ""
    amount = next((fee for limit, fee in _EXCISE if car.power_kw <= limit), _EXCISE_TOP)
    note = "за мощен двигател, в сила от 01.01.2027 г."
    if not car.new:
        note += "; това е най-много, за употребявана кола се намалява според пазарната ѝ цена"
    if origin == "bg":
        note += "; само ако още не е плащан за тази кола"
    if car.fuel == "hybrid":
        note += "; при хибрид се гледа само мощността на бензиновия или дизеловия двигател"
    return amount, note


def _technotest(origin: str, given: Any, car: _Car) -> tuple[Decimal, str]:
    if given is not None:
        return _non_negative(given, "таксата за Технотест"), "по твоя цена"
    if origin == "bg":
        return Decimal(0), "не е нужен"
    if origin == "eu":
        return Decimal(0), (
            "не е нужен, ако има европейски сертификат за съответствие от производителя"
            if car.new
            else "не е нужен за кола, вече регистрирана в ЕС"
        )
    if origin == "ch" and not car.new:
        return Decimal(0), "не е нужен за кола, вече регистрирана в Швейцария"
    return Decimal(str(TECHNOTEST)), "изпитване 233,15 € и удостоверение 51,13 €; отпада, ако колата има европейско одобрение"


def _kat(origin: str, given: Any) -> tuple[Decimal, str]:
    if given is not None:
        return _non_negative(given, "таксата в КАТ"), "по твоя цена"
    if origin == "bg":
        return KAT_FEE, "държавна такса при смяна на собственика с нови табели; без нови табели е 10,23 €"
    return (
        Decimal(str(KAT)),
        f"държавната такса е {format_amount(KAT_FEE)}; останалото е за технически преглед (обичайно 30–60 €)",
    )


def _eco(origin: str, given: Any, car: _Car) -> tuple[Decimal, str, bool]:
    if given is not None:
        return _non_negative(given, "екотаксата"), "по твоя цена", False
    if origin == "bg":
        return Decimal(0), "платена е при първата регистрация", False
    kind = car.fuel or "ice"
    if car.new:
        band = 0
    elif car.age_years is None:
        band = 2
    else:
        band = 1 if car.age_years <= 5 else 2 if car.age_years <= 10 else 3
    fee = cents(ECO_BGN[kind][band] / BGN_PER_EUR)
    known_age = car.new or car.age_years is not None
    if known_age and car.fuel:
        note = "според възрастта и двигателя"
    elif known_age:
        note = "според възрастта, за бензин или дизел"
    else:
        note = "за кола на 5–10 години; според възрастта и двигателя е от 52 до 197 €"
    return fee, note + "; обсъжда се единна такса от 48 €", not (known_age and car.fuel)


def _price_note(converted: Any) -> str:
    if converted.currency == "EUR":
        return ""
    return f"{format_amount(converted.amount, converted.currency)} {converted.text}"


def _port_note(origin: str, port: Any, broker: Any) -> str:
    if origin in {"eu", "bg"}:
        return "не се плащат, няма внос през митница"
    if port is not None and broker is not None:
        return "по твоя цена"
    ranges = {"korea": "пристанище 600–900 €, ", "japan": "пристанище 600–900 €, ", "ch": "без пристанище, ", "uk": "без пристанище, "}
    return ranges.get(origin, "пристанище 200–600 € (груба оценка), ") + "брокер 100–300 €"


def _line(key: str, label: str, amount: Decimal, note: str, estimate: bool) -> dict[str, Any]:
    return {
        "key": key,
        "label": label,
        "eur": float(amount),
        "bgn": float(cents(amount * BGN_PER_EUR)),
        "note": note,
        "estimate": bool(estimate),
    }
