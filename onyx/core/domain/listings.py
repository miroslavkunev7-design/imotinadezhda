"""Offline parser for vehicle listings: platforms, numbers, money and page fields.

No network access. Page content is untrusted data: it is only read, never executed or followed.
"""

from __future__ import annotations

import codecs
import html as html_lib
import json
import logging
import math
import re
from bisect import bisect_left, bisect_right
from collections import deque
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any
from urllib.parse import parse_qsl, unquote, urlencode, urljoin, urlsplit, urlunsplit

from lxml import etree
from lxml import html as lxml_html

logger = logging.getLogger(__name__)

EUR_BGN = 1.95583
MILE_KM = 1.609344

MAX_HTML_CHARS = 6_000_000
MAX_SEGMENTS = 30_000
MAX_ADVERT_SEGMENTS = 6_000
MAX_SEGMENT_CHARS = 20_000
MAX_TEXT_CHARS = 500_000
MAX_JSON_NODES = 60_000
MAX_JSON_DEPTH = 24


# --------------------------------------------------------------------------- platforms


@dataclass(frozen=True)
class Platform:
    label: str
    origin: str | None
    country: str | None
    currency: str | None
    domains: tuple[str, ...]
    detail: str | None = None
    unit: str = "km"
    auction: bool = False


_UUID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
_AS24_DOMAINS = tuple(
    f"autoscout24.{tld}"
    for tld in (
        "com", "de", "at", "it", "fr", "nl", "be", "es", "lu", "bg", "cz", "hr", "pl", "ro", "ru", "se", "hu",
        "com.tr", "com.ua",
    )
)

# `detail` is matched against path + query of one advert. None: the pattern is not known, so nothing is guessed.
PLATFORMS: dict[str, Platform] = {
    "mobile.bg": Platform("mobile.bg", "bg", "BG", "EUR", ("mobile.bg",), r"/obiava-\d{10,}"),
    "cars.bg": Platform("cars.bg", "bg", "BG", "EUR", ("cars.bg",), r"/offer/[0-9a-f]{24}\b"),
    "auto.bg": Platform("auto.bg", "bg", "BG", "EUR", ("auto.bg",), r"/obiava/\d{6,}"),
    "mobile.de": Platform(
        "mobile.de", "eu", "DE", "EUR", ("mobile.de",),
        r"/fahrzeuge/details\.html\?(?:.*&)?id=\d+|/auto-inserat/[^/?#]+/\d+\.html",
    ),
    "autoscout24": Platform(
        "AutoScout24", "eu", "EU", "EUR", _AS24_DOMAINS, rf"^/(?!priceevaluation)[^?#]*{_UUID}/?(?:\?|$)"
    ),
    "autoscout24.ch": Platform(
        "AutoScout24.ch", "ch", "CH", "CHF", ("autoscout24.ch",), r"/d/[^/?#]*-?\d{5,}(?:[/?]|$)|[?&]vehid=\d+"
    ),
    "tutti.ch": Platform("tutti.ch", "ch", "CH", "CHF", ("tutti.ch",), r"/(?:de|fr|it)/vi/[^?#]*/\d{6,}/?(?:\?|$)"),
    "ricardo.ch": Platform(
        "Ricardo.ch", "ch", "CH", "CHF", ("ricardo.ch",), r"/(?:de|fr|it|en)/a/[^/?#]*?\d{8,}/?(?:\?|$)", auction=True
    ),
    "bca": Platform("BCA", "eu", "EU", None, ("bca.com", "bca-europe.com", "bca.co.uk"), auction=True),
    "openlane": Platform("OPENLANE", "eu", "EU", "EUR", ("openlane.eu",), auction=True),
    "copart": Platform(
        "Copart", "usa", "US", "USD",
        (
            "copart.com", "copart.ca", "copart.co.uk", "copart.ie", "copart.de", "copart.es", "copart.fi",
            "copartmea.com",
        ),
        r"/lot/\d{6,}", unit="mi", auction=True,
    ),
    "iaai": Platform("IAAI", "usa", "US", "USD", ("iaai.com",), r"/vehicledetails?/\d{5,}", unit="mi", auction=True),
    "manheim": Platform("Manheim", "usa", "US", "USD", ("manheim.com",), unit="mi", auction=True),
    "encar": Platform("Encar", "korea", "KR", "KRW", ("encar.com",), r"/cars/detail/\d+|[?&]carid=\d+"),
    "autowini": Platform("Autowini", "korea", "KR", "USD", ("autowini.com",), r"\bIC\d{6,}"),
    "autotrader.ca": Platform(
        "AutoTrader.ca", "canada", "CA", "CAD", ("autotrader.ca",), rf"/(?:offers|a)/[^?#]*{_UUID}/?(?:\?|$)"
    ),
    "autotrader.co.uk": Platform(
        "Auto Trader UK", "uk", "GB", "GBP", ("autotrader.co.uk",), r"/car-details/\d{10,}", unit="mi"
    ),
    "goo-net": Platform(
        "Goo-net Exchange", "japan", "JP", "JPY", ("goo-net-exchange.com", "goo-net.com"),
        r"/usedcars/[^/?#]+/[^/?#]+/\d{12,}",
    ),
    "beforward": Platform("BE FORWARD", "japan", "JP", "USD", ("beforward.jp",), r"/id/\d{5,}"),
    "sbtjapan": Platform(
        "SBT Japan", "japan", "JP", "USD", ("sbtjapan.com",), r"/used-cars/[^/?#]+/[^/?#]+/[a-z]{1,3}\d{3,}"
    ),
    "tcv": Platform(
        "TCV", "japan", "JP", "USD", ("tc-v.com", "tradecarview.com"), r"/used_car/[^/?#]+/[^/?#]+/\d{5,}"
    ),
    "dubizzle": Platform("dubizzle", "uae", "AE", "AED", ("dubizzle.com",), r"---[0-9a-f]{32}"),
    "dubicars": Platform("DubiCars", "uae", "AE", "AED", ("dubicars.com",), r"/[^/?#]+-\d{5,}\.html"),
    "yallamotor": Platform(
        "YallaMotor", "uae", "AE", "AED", ("yallamotor.com",), r"/used-cars/[^?#]*-\d{5,}/?(?:\?|$)"
    ),
    "emiratesauction": Platform(
        "Emirates Auction", "uae", "AE", "AED", ("emiratesauction.com",), r"/(?:motors|plates|lots?)/[^?#]*\d{4,}",
        auction=True,
    ),
}

_DOMAIN_SOURCE = {domain: source for source, info in PLATFORMS.items() for domain in info.domains}

# Kept for old imports; detect_listing_source() also covers every other subdomain.
LISTING_HOSTS: dict[str, str] = {
    **_DOMAIN_SOURCE,
    **{f"www.{domain}": source for domain, source in _DOMAIN_SOURCE.items()},
    "suchen.mobile.de": "mobile.de",
    "m.mobile.de": "mobile.de",
    "fem.encar.com": "encar",
    "m.cars.bg": "cars.bg",
    "m.autowini.com": "autowini",
}

# A platform can sell in several countries; the host decides then: (origin, country, currency, distance unit).
_HOST_MARKETS: dict[str, tuple[str | None, str, str, str]] = {
    "copart.ca": ("canada", "CA", "CAD", "km"),
    "copart.co.uk": ("uk", "GB", "GBP", "mi"),
    "copart.ie": ("eu", "IE", "EUR", "km"),
    "copart.de": ("eu", "DE", "EUR", "km"),
    "copart.es": ("eu", "ES", "EUR", "km"),
    "copart.fi": ("eu", "FI", "EUR", "km"),
    "copartmea.com": ("uae", "AE", "AED", "km"),
    "bca.co.uk": ("uk", "GB", "GBP", "mi"),
    "ksa.yallamotor.com": (None, "SA", "SAR", "km"),
    "oman.yallamotor.com": (None, "OM", "OMR", "km"),
    "kuwait.yallamotor.com": (None, "KW", "KWD", "km"),
    "qatar.yallamotor.com": (None, "QA", "QAR", "km"),
    "bahrain.yallamotor.com": (None, "BH", "BHD", "km"),
}
_COUNTRY_ORIGIN = {
    "US": "usa", "KR": "korea", "CH": "ch", "CA": "canada", "JP": "japan", "AE": "uae", "GB": "uk", "BG": "bg",
    **{code: "eu" for code in "AT BE CY CZ DE DK EE ES FI FR GR HR HU IE IT LT LU LV MT NL PL PT RO SE SI SK".split()},
}
_COUNTRY_NAMES = {
    "japan": "JP", "korea": "KR", "south korea": "KR", "singapore": "SG", "united kingdom": "GB", "uk": "GB",
    "uae": "AE", "united arab emirates": "AE", "thailand": "TH", "china": "CN", "belgium": "BE", "germany": "DE",
    "deutschland": "DE", "australia": "AU", "philippines": "PH", "taiwan": "TW", "usa": "US", "united states": "US",
    "canada": "CA",
}


def _host(url: str) -> str:
    """Host of an http(s) URL, or "" for anything a browser could read differently than urlsplit does."""
    text = str(url or "").strip()
    if not text:
        return ""
    if "://" not in text[:12]:
        text = "https://" + text.lstrip("/")
    authority = re.match(r"(?i)https?://([^/?#]*)", text)
    if not authority or re.search(r"[\\\s\x00-\x1f\x7f]", authority.group(1)):
        return ""
    try:
        return (urlsplit(text).hostname or "").rstrip(".").lower()
    except ValueError:
        return ""


def _match_domain(host: str, table: dict[str, Any]) -> str | None:
    labels = host.split(".")
    for index in range(len(labels) - 1):
        candidate = ".".join(labels[index:])
        if candidate in table:
            return candidate
    return None


def detect_listing_source(url: str) -> str | None:
    """Platform name for a listing URL, including subdomains; None for unknown and look-alike hosts."""
    domain = _match_domain(_host(url), _DOMAIN_SOURCE)
    return _DOMAIN_SOURCE[domain] if domain else None


def platform_origin(source: str | None) -> str | None:
    info = PLATFORMS.get(source or "")
    return info.origin if info else None


def platform_label(source: str | None) -> str | None:
    info = PLATFORMS.get(source or "")
    return info.label if info else None


def listing_origin(url: str) -> str | None:
    """Like platform_origin, but a country site of the same platform wins (copart.ca is Canada)."""
    market = _match_domain(_host(url), _HOST_MARKETS)
    if market:
        return _HOST_MARKETS[market][0]
    return platform_origin(detect_listing_source(url))


def is_listing_url(url: str) -> bool:
    """True when the URL looks like one advert of a known car or property site, not a search or home page."""
    source = detect_listing_source(url)
    if source:
        pattern = PLATFORMS[source].detail
    else:
        property_source = detect_property_source(url)
        pattern = PROPERTY_SITES[property_source][1] if property_source else None
    return bool(pattern and re.search(pattern, _path_query(url), re.IGNORECASE))


def _path_query(url: str) -> str:
    try:
        parts = urlsplit(url if "://" in url[:12] else "https://" + url)
    except ValueError:
        return ""
    return parts.path + (f"?{parts.query}" if parts.query else "")


# --------------------------------------------------------------------------- text and numbers

_SPACES = {code: " " for code in (0x00A0, 0x1680, *range(0x2000, 0x200B), 0x202F, 0x205F, 0x3000)}
_INVISIBLE = {code: None for code in (0x00AD, *range(0x200B, 0x2010), *range(0x202A, 0x202F), 0x2060, 0xFEFF, 0x0000)}
_APOSTROPHES = {code: "'" for code in (0x2019, 0x2018, 0x02BC, 0x00B4, 0x0060, 0x2032)}
_FULLWIDTH = {code: chr(code - 0xFEE0) for code in range(0xFF01, 0xFF5F)}
_TRANSLATE = {**_FULLWIDTH, **_SPACES, **_INVISIBLE, **_APOSTROPHES, 0xFFE5: "¥", 0xFFE6: "₩", 0x338E: "km", 0x33A1: "m2"}


def clean_text(value: Any) -> str:
    """One-line text: special spaces, apostrophes and full-width characters unified, whitespace collapsed."""
    if value is None:
        return ""
    return " ".join(str(value).translate(_TRANSLATE).split())


# Grouped thousands need the same separator throughout and exactly three digits after each one.
_NUMBER = re.compile(
    r"(?<![0-9])(?:"
    r"(?P<group>[0-9]{1,3}(?P<sep>[ .,'])[0-9]{3}(?![0-9])(?:(?P=sep)[0-9]{3}(?![0-9])){0,4})"
    r"(?P<cents>[.,][0-9]{1,2}(?![0-9]))?"
    r"|(?P<whole>[0-9]{1,15})(?:[.,](?P<frac>[0-9]{1,6})(?![0-9]))?)(?![0-9])"
)
_MULTIPLIER = re.compile(
    r"\s?(?:(?P<k>тис(?:\.|\b)|хил(?:\.|\b|яд[аи]\b)|tsd\b\.?|tausend\b|[kк](?![A-Za-zА-Яа-я.]))"
    r"|(?P<m>млн\b\.?|милион[а]?\b|mio\b\.?|million(?:s|en)?\b)"
    r"|(?P<eok>억)|(?P<man>[만万](?!\s?(?:km|㎞|킬로))))",
    re.IGNORECASE,
)


def _token_value(match: re.Match[str], *, scaled: bool = False) -> float | None:
    group = match.group("group")
    if group:
        sep = match.group("sep")
        cents = (match.group("cents") or "").replace(",", ".")
        single = group.count(sep) == 1
        # "0.125" is a fraction, and in "18.500 тис." the dot can only be a decimal sign.
        if sep in ".," and single and not cents and (group.startswith("0") or scaled):
            return float(group.replace(sep, "."))
        return float(group.replace(sep, "") + cents)
    whole = match.group("whole")
    return float(f"{whole}.{match.group('frac') or 0}")


def parse_number(text: Any) -> float | None:
    """First number in the text. "18.500", "18,500", "18 500" and "18'500" are 18500; "18.5 тис." too."""
    if isinstance(text, bool) or text is None:
        return None
    if isinstance(text, (int, float)):
        try:
            number = float(text)
        except OverflowError:
            return None
        return number if math.isfinite(number) else None
    cleaned = clean_text(str(text)[:2000])
    match = _NUMBER.search(cleaned)
    if not match:
        return None
    scale = _MULTIPLIER.match(cleaned, match.end())
    value = _token_value(match, scaled=bool(scale and scale.group("k")))
    if value is None or not scale:
        return value
    factor = 1e3 if scale.group("k") else 1e6 if scale.group("m") else 1e8 if scale.group("eok") else 1e4
    return round(value * factor, 2)


# --------------------------------------------------------------------------- money

_L = r"(?<![A-Za-z])"
_R = r"(?![A-Za-z])"
_CYR_R = r"(?![А-Яа-я])"
_CURRENCY = re.compile(
    "|".join(
        (
            r"(?P<KRW_MAN>만\s?원)",
            r"(?P<JPY_MAN>万円)",
            rf"(?P<EUR>€|{_L}EUR{_R}|{_L}euros?{_R}|(?<![А-Яа-я])евро{_CYR_R})",
            rf"(?P<BGN>(?<![А-Яа-я])(?:лв\.?|лева|лев){_CYR_R}|{_L}(?:BGN|lv){_R})",
            rf"(?P<CAD>{_L}(?:CAD\s?\$?|CA\$|C\$){_R}|\$\s?CAD{_R})",
            rf"(?P<AUD>{_L}(?:AUD\s?\$?|AU?\$){_R})",
            rf"(?P<NZD>{_L}(?:NZD|NZ\$){_R})",
            rf"(?P<SGD>{_L}(?:SGD|SG?\$){_R})",
            rf"(?P<HKD>{_L}(?:HKD|HK\$){_R})",
            rf"(?P<USD>{_L}(?:US\s?\$|USD\s?\$?){_R}|\$\s?USD{_R}|(?<![А-Яа-я])(?:щатски )?долар[аи]?{_CYR_R})",
            rf"(?P<GBP>£|{_L}GBP{_R})",
            rf"(?P<CHF>{_L}(?:CHF|SFr\.?|Fr\.(?=\s?[0-9])){_R})",
            rf"(?P<JPY>¥|円|{_L}JPY{_R})",
            rf"(?P<KRW>₩|{_L}KRW{_R}|원(?![가-힣]))",
            rf"(?P<AED>{_L}(?:AED|Dhs?\.?){_R}|د\.إ|درهم)",
            rf"(?P<SAR>{_L}SAR{_R})|(?P<QAR>{_L}QAR{_R})|(?P<OMR>{_L}OMR{_R})|(?P<KWD>{_L}KWD{_R})",
            rf"(?P<BHD>{_L}BHD{_R})|(?P<CNY>{_L}(?:CNY|RMB){_R})|(?P<PLN>zł|{_L}PLN{_R})|(?P<CZK>Kč|{_L}CZK{_R})",
            rf"(?P<HUF>{_L}HUF{_R})|(?P<RON>{_L}(?:RON|lei){_R})|(?P<SEK>{_L}SEK{_R})|(?P<NOK>{_L}NOK{_R})",
            rf"(?P<DKK>{_L}DKK{_R})|(?P<TRY>₺|{_L}TRY{_R})|(?P<UAH>₴|{_L}UAH{_R})|(?P<GEL>₾|{_L}GEL{_R})",
            r"(?P<DOLLAR>\$)",
        )
    ),
    re.IGNORECASE,
)
_EOK_WON = re.compile(r"([0-9]{1,4})\s?억\s?(?:([0-9][0-9,]{0,6})\s?만?)?\s?원")
_DOLLAR_SUFFIX = re.compile(r"\s?(CAD|USD|AUD|NZD|SGD|HKD)(?![A-Za-z])")

_GAP_LEFT = re.compile(r"\s?(?:[.,]?[-–—]{1,2})?\s?")
_GAP_RIGHT = re.compile(r"[\s.:]{0,2}")
_YEAR_LIKE = re.compile(r"(?:19[5-9]\d|20[0-4]\d)")
_NOT_MONEY_UNIT = re.compile(
    r"\s?(?:km|км|mi\b|miles?\b|кв|m2|m²|м2|kW|к\.?\s?с|PS\b|hp\b|cc\b|ccm|cm3|cm³|г\.|%|[lл]\b|тис\.?\s?км|kg|кг)",
    re.IGNORECASE,
)
_EMISSION_CLASS = re.compile(r"\s?[1-7][a-dа-г]?(?![0-9]|[.,'][0-9])", re.IGNORECASE)
_POSTFIX_ONLY = {"원", "円", "lv", "лв", "лв.", "лев", "лева", "lei"}
_PREFIX_SIGNS = {"DOLLAR", "GBP", "JPY", "KRW", "CHF", "USD", "CAD", "AED", "SAR", "QAR", "OMR", "KWD", "BHD", "AUD"}

_RANGE_GAP = re.compile(r"\s*(?:[-–—]|до|to|bis|tot|à)\s*", re.IGNORECASE)

_KIND_WORDS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "current_bid",
        re.compile(
            r"(?:current|high(?:est)?|winning|latest)\s+(?:bid|offer)|aktuelles gebot|h[öo]chstgebot|\bgebote?\b"
            r"|ench[èe]re actuelle|offre actuelle|offerta attuale|текущ[аои]\s+(?:оферта|наддаване|залог|ставка)"
            r"|(?:най-)?висока\s+оферта|현재\s?입찰가",
            re.IGNORECASE,
        ),
    ),
    (
        "buy_now",
        re.compile(
            r"buy(?:\s+it)?\s+now|sofort[\s-]?kauf(?:en)?|achat imm[ée]diat|acquisto immediato|compralo ya"
            r"|купи\s+(?:сега|веднага)|즉시\s?구매",
            re.IGNORECASE,
        ),
    ),
    (
        "start_price",
        re.compile(
            r"start(?:ing)?[\s-]?(?:price|bid|preis|gebot)|opening bid|minimum bid|mise [àa] prix|prezzo base"
            r"|(?:начална|първоначална|стартова|тръжна)\s+(?:продажна\s+|тръжна\s+)?цена|цена\s+за\s+начало",
            re.IGNORECASE,
        ),
    ),
    (
        "price",
        re.compile(
            r"\bprices?\b|\b\w*preis\b|\bprix\b|\bprezzo\b|\bprijs\b|\bprecio\b|\bцена(?:та)?\b|가격|판매가|価格"
            r"|\bpay in full\b|\bfob\b|\basking\b",
            re.IGNORECASE,
        ),
    ),
)
_KIND_AFTER = tuple(
    (name, re.compile(r"[\s(]{0,2}(?:\d{1,3}\s)?(?:" + pattern.pattern + ")", re.IGNORECASE))
    for name, pattern in _KIND_WORDS[:3]
)
_CONTEXT_AFTER = (
    (
        "instalment",
        re.compile(
            r"^[\s.,*)–-]{0,4}(?:/|per|pro|a|al|par|на|na|x)?\s?(?:month|mth\b|mo\b\.?|monat|mtl\b|monatlich|mese\b|mois\b"
            r"|mensual|mes\b|maand|p/?m\b|pcm\b|pw\b|месец|месечно|мес\b|week|월\b|mesets|vnosk)",
            re.IGNORECASE,
        ),
    ),
    ("net", re.compile(r"^\s?\(?(?:netto|net\b|нето\b)", re.IGNORECASE)),
    ("per_unit", re.compile(r"^\s?(?:/|на|за|per|pro)\s?(?:кв|m2|m²|м2|м²|sq|qm|km\b|км\b|mile)", re.IGNORECASE)),
)
_CONTEXT_BEFORE = (
    (
        "instalment",
        re.compile(
            r"лизинг|вноск|месечн\w*(?:\s+цена)?|monthly(?:\s+price)?|per month|finanz|monatsrate|\brate[ns]?\b|instal?lment|leasing|\bemi\b"
            r"|down\s?payment|първоначална вноска|월\s?납입|렌트",
            re.IGNORECASE,
        ),
    ),
    (
        "estimate",
        re.compile(
            r"retail(?:\s+(?:price|value))?|actual cash value|\bacv\b|repair cost|cost to repair|valuation|\bmmr\b"
            r"|\best(?:imated|\.)(?:(?:\s+\w+){0,2}\s+(?:price|value|cost))?"
            r"|market (?:value|average|price)|marktwert|neupreis|new price|\buvp\b|msrp|\brrp\b|prix neuf|catalog"
            r"|като нов(?:а)? цена|цена\s+(?:на\s+)?нов[аоу]?\b|средна\s+цена|пазарна\s+(?:цена|стойност)|신차|出荷時",
            re.IGNORECASE,
        ),
    ),
    (
        "old_price",
        re.compile(
            r"\bwas\b|old price|previous(?:ly)?|reduced|\bstatt\b|\bbisher|instead of|стара\s+цена|вместо|намален[аи]\s+от"
            r"|you save|\bsave\b|discount|отстъпка|спестяв|rabat",
            re.IGNORECASE,
        ),
    ),
    (
        "total",
        re.compile(r"total price|total cost|estimated total|\bc&f\b|\bcif\b|with shipping|обща\s+(?:цена|сума)|支払総額", re.IGNORECASE),
    ),
    (
        "fee",
        re.compile(
            r"(?:задатък|депозит|deposit)[^:,;]{0,60}[:\s]*$|\bfees?\b|такс[аи]|комисион|shipping|transport|доставка|reserv|refundable|insurance"
            r"|застраховк|acconto|anzahlung|increment|стъпка|warranty|гаранци|ремонт|delivery|voucher|coupon|\btax\b",
            re.IGNORECASE,
        ),
    ),
    ("range", re.compile(r"(?:\bunder|\bover|\bup to|\bbis(?: zu)?|\bдо|\bнад|\bfrom|\bmax\.?|\bmin\.?|\bfino a)\s*$", re.IGNORECASE)),
    ("per_unit", re.compile(r"(?:на|/|за|per|pro)\s?(?:кв\.?\s?м|m2|m²|м2|м²|sq|qm)\b[^0-9]{0,12}$", re.IGNORECASE)),
)


def parse_money(text: Any, *, dollar: str = "USD") -> list[dict[str, Any]]:
    """Every amount with a currency, in text order: {amount, currency, kind, raw, context}.

    kind is price, current_bid, buy_now, start_price or unknown. context is None for a usable amount, or says why it is
    not the price: instalment, estimate, old_price, total, fee, range, per_unit, converted (lev value of a euro price).
    `dollar` is what a bare "$" means on the page.
    """
    if text is None:
        return []
    items: list[dict[str, Any]] = []
    previous = ""
    for raw_line in str(text)[:MAX_TEXT_CHARS].splitlines():
        line = clean_text(raw_line)
        if not line:
            continue
        found = _line_money(line, previous, dollar)
        items.extend(found)
        # Only a short line without an amount of its own can be the label of the next one.
        previous = "" if found or len(line) > 60 else line
        if len(items) >= 2000:
            break
    _mark_converted(items)
    return items


def _line_money(line: str, previous: str, dollar: str) -> list[dict[str, Any]]:
    if not any(char.isdigit() for char in line):
        return []
    spans: list[tuple[int, int, float, str]] = []
    for match in _EOK_WON.finditer(line):
        rest = float((match.group(2) or "0").replace(",", "") or 0)
        spans.append((match.start(), match.end(), int(match.group(1)) * 1e8 + rest * 1e4, "KRW"))
    if spans:
        line_for_scan = _EOK_WON.sub(lambda m: "#" * len(m.group(0)), line)
    else:
        line_for_scan = line
    currencies = list(_CURRENCY.finditer(line_for_scan))
    if currencies:
        numbers = list(_NUMBER.finditer(line_for_scan))
        spans.extend(_pair_amounts(line_for_scan, currencies, numbers, dollar))
    spans.sort()
    items: list[dict[str, Any]] = []
    last_end = 0
    for start, end, amount, currency in spans:
        before = line[max(last_end, start - 70):start]
        # A sentence or a table divider ends the reach of a label.
        before = re.split(r"[|;•·]|\.\s(?=[A-ZА-Я])", before)[-1]
        after = line[end:end + 30]
        label = before if re.search(r"[^\W\d_]", before) else (previous[-60:] if last_end == 0 else "")
        kind, context = _classify_amount(label, after)
        if items and items[-1]["currency"] == currency and _RANGE_GAP.fullmatch(line, last_end, start):
            items[-1]["context"] = context = "range"
        items.append(
            {
                "amount": round(amount, 2),
                "currency": currency,
                "kind": kind,
                "raw": line[start:end].strip(),
                "context": context,
            }
        )
        last_end = end
    return items


def _pair_amounts(
    line: str, currencies: list[re.Match[str]], numbers: list[re.Match[str]], dollar: str
) -> list[tuple[int, int, float, str]]:
    starts = [number.start() for number in numbers]
    ends = [number.end() for number in numbers]
    scales = [_MULTIPLIER.match(line, end) for end in ends]
    used: set[int] = set()
    result = []
    for match in currencies:
        name = match.lastgroup or ""
        # "Евро 6" / "Euro 5" is an emission class.
        if name == "EUR" and match.group(0).lower() not in {"€", "eur"} and _EMISSION_CLASS.match(line, match.end()):
            continue
        left = bisect_right(ends, match.start()) - 1
        if left >= 0:
            number_end = ends[left]
            scale = scales[left]
            if scale and (scale.group("k") or scale.group("m")) and scale.end() <= match.start():
                number_end = scale.end()
            if left in used or not _GAP_LEFT.fullmatch(line[number_end:match.start()]):
                left = -1
        right = bisect_left(starts, match.end())
        if right >= len(numbers) or right in used or not _GAP_RIGHT.fullmatch(line[match.end():starts[right]]):
            right = -1
        elif _NOT_MONEY_UNIT.match(line, ends[right]):
            right = -1
        if name in {"KRW_MAN", "JPY_MAN"} or match.group(0).lower() in _POSTFIX_ONLY:
            right = -1
        if left >= 0 and right >= 0:
            left, right = _choose_side(match, numbers[left], numbers[right], name, left, right)
        index = left if left >= 0 else right
        if index < 0:
            continue
        used.add(index)
        number = numbers[index]
        scale = scales[index]
        value = _token_value(number, scaled=bool(scale and scale.group("k")))
        if not value:
            continue
        if scale and (scale.group("k") or scale.group("m")):
            value *= 1e3 if scale.group("k") else 1e6
        if name in {"KRW_MAN", "JPY_MAN"}:
            value *= 1e4
        currency = dollar if name == "DOLLAR" else name.split("_")[0]
        end = max(match.end(), number.end())
        suffix = _DOLLAR_SUFFIX.match(line, end) if name == "DOLLAR" else None
        if suffix:
            currency, end = suffix.group(1).upper(), suffix.end()
        result.append((min(match.start(), number.start()), end, value, currency))
    return result


def _choose_side(
    match: re.Match[str],
    left_number: re.Match[str],
    right_number: re.Match[str],
    name: str,
    left: int,
    right: int,
) -> tuple[int, int]:
    """A currency with a number on both sides: "2013 £1,790", "BMW 320 € 17.731", "18 500 € 2019"."""
    left_text, right_text = left_number.group(0), right_number.group(0)
    left_plain, right_plain = not left_number.group("group"), not right_number.group("group")
    if _YEAR_LIKE.fullmatch(left_text) and not _YEAR_LIKE.fullmatch(right_text):
        return -1, right
    if _YEAR_LIKE.fullmatch(right_text) and not _YEAR_LIKE.fullmatch(left_text):
        return left, -1
    if left_plain != right_plain:
        return (-1, right) if left_plain and len(left_text) <= 4 else (left, -1)
    glued_right = match.end() == right_number.start()
    glued_left = left_number.end() == match.start()
    if glued_right != glued_left:
        return (-1, right) if glued_right else (left, -1)
    return (-1, right) if name in _PREFIX_SIGNS else (left, -1)


def _classify_amount(before: str, after: str) -> tuple[str, str | None]:
    kind, kind_start, kind_end = "unknown", -1, -1
    for name, pattern in _KIND_WORDS:
        for match in pattern.finditer(before):
            # "начална цена" also contains "цена": the wider phrase keeps the kind.
            if match.start() >= kind_end:
                kind, kind_start, kind_end = name, match.start(), match.end()
    context = next((name for name, pattern in _CONTEXT_AFTER if pattern.search(after)), None)
    if context is None:
        # The word nearest to the amount decides: in "Лизинг! Цена 18 500 €" the amount is the price.
        for name, pattern in _CONTEXT_BEFORE:
            if any(match.end() > kind_start for match in pattern.finditer(before)):
                context = name
                break
    if kind == "unknown":
        kind = next((name for name, pattern in _KIND_AFTER if pattern.match(after)), "unknown")
    return kind, context


def _mark_converted(items: list[dict[str, Any]]) -> None:
    """Bulgarian pages show the lev value of a euro price next to it: keep it, but never as a second price."""
    for index, item in enumerate(items):
        if item["currency"] != "BGN" or item["context"] is not None:
            continue
        near = items[max(0, index - 3):index + 4]
        slack = max(1.5, item["amount"] * 0.004)
        twin = next(
            (
                euro
                for euro in near
                if euro["currency"] == "EUR"
                and euro["context"] is None
                and abs(euro["amount"] * EUR_BGN - item["amount"]) <= slack
            ),
            None,
        )
        if twin:
            item["context"] = "converted"
            if twin["kind"] == "unknown":
                twin["kind"] = item["kind"]
            elif item["kind"] == "unknown":
                item["kind"] = twin["kind"]


def choose_money(items: Iterable[dict[str, Any]], *, kinds: tuple[str, ...] | None = None) -> dict[str, Any] | None:
    """The amount to use as the price: usable ones only, the best kind first, euro before the other currencies."""
    order = kinds or ("price", "buy_now", "current_bid", "start_price", "unknown")
    usable = [item for item in items if item.get("context") is None and item.get("amount") and item.get("kind") in order]
    if not usable:
        return None
    best = min(order.index(item["kind"]) for item in usable)
    same = [item for item in usable if order.index(item["kind"]) == best]
    return next((item for item in same if item["currency"] == "EUR"), same[0])


# --------------------------------------------------------------------------- makes and models

_MAKES: dict[str, str] = {
    "Abarth": "", "Acura": "", "Aixam": "", "Alfa Romeo": "alfa-romeo|alfaromeo|алфа ромео|알파로메오",
    "Alpina": "", "Aston Martin": "aston-martin|астън мартин|애스턴마틴", "Audi": "ауди|아우디|アウディ",
    "Austin": "", "Bentley": "бентли|벤틀리|ベントレー", "BMW": "б\\.?м\\.?в|бмв|비엠더블유", "Bugatti": "бугати", "Buick": "бюик",
    "BYD": "", "Cadillac": "кадилак|캐딜락", "Chery": "", "Chevrolet": "chevy|шевролет|쉐보레|シボレー",
    "Chrysler": "крайслер|크라이슬러", "Citroën": "citroen|ситроен|시트로엥|シトロエン", "Cupra": "купра", "Dacia": "дачия",
    "Daewoo": "деу|дайу|대우", "DAF": "", "Daihatsu": "дайхатсу|다이하츠|ダイハツ", "Dodge": "додж|닷지",
    "DS Automobiles": "ds automobiles", "Ferrari": "ферари|페라리|フェラーリ", "Fiat": "фиат|피아트|フィアット", "Fisker": "",
    "Ford": "форд|포드", "Foton": "", "GAZ": "", "Geely": "", "Genesis": "дженезис|제네시스", "GMC": "",
    "Great Wall": "great-wall|грейт уол", "Haval": "", "Hino": "", "Holden": "", "Honda": "хонда|혼다|ホンダ", "Hongqi": "",
    "Hummer": "хамър|хъмър|허머", "Hyundai": "хюндай|хюндаи|хундай|현대", "Ineos": "", "Infiniti": "инфинити|인피니티",
    "Isuzu": "исузу|이스즈|いすゞ", "Iveco": "ивеко", "JAC": "", "Jaecoo": "", "Jaguar": "ягуар|재규어|ジャガー", "Jeep": "джип|지프",
    "Kia": "киа|기아", "Koenigsegg": "", "SsangYong": "ssang yong|ssang-yong|kg mobility|kgm|санг ?йонг|ссангйонг|쌍용|kg모빌리티",
    "Lada": "лада|ваз", "Lamborghini": "ламборгини|ламборджини|람보르기니|ランボルギーニ", "Lancia": "ланча",
    "Land Rover": "land-rover|landrover|ланд ?ровър|ленд ?ровър|лендровер|랜드로버|ランドローバー", "Leapmotor": "",
    "Lexus": "лексус|렉서스|レクサス", "Lincoln": "линкълн|링컨", "Lotus": "лотус|로터스", "Lucid": "", "Lynk & Co": "lynk&co|lynk and co",
    "Mahindra": "", "Maserati": "мазерати|마세라티|マセラティ", "Maybach": "майбах|마이바흐", "Mazda": "мазда|마쯔다|마즈다|マツダ",
    "McLaren": "макларън|맥라렌", "Mercedes-Benz": "mercedes[ -]?benz|mercedes|мерцедес(?:[ -]бенц)?|메르세데스[ -]?벤츠|벤츠|メルセデス・?ベンツ",
    "Mercury": "", "MG": "", "MINI": "мини|미니|ミニ", "Mitsubishi": "мицубиши|мицубиси|미쓰비시|미쯔비시|三菱",
    "Morgan": "", "Moskvich": "москвич", "Nio": "", "Nissan": "нисан|닛산|日産", "Oldsmobile": "", "Omoda": "", "Opel": "опел|오펠",
    "Peugeot": "пежо|푸조|プジョー", "Piaggio": "", "Plymouth": "", "Polestar": "폴스타", "Pontiac": "понтиак",
    "Porsche": "порше|포르쉐|ポルシェ", "Proton": "", "RAM": "", "Renault": "рено|르노(?:삼성|코리아)?|ルノー",
    "Renault Samsung": "renault samsung|삼성르노", "Rivian": "",
    "Rolls-Royce": "rolls[ -]royce|ролс[ -]ройс|롤스로이스|ロールスロイス", "Rover": "ровър", "Saab": "сааб|사브",
    "Saturn": "", "Scion": "", "SEAT": "сеат|세아트", "Škoda": "skoda|шкода|스코다", "Smart": "смарт|스마트", "Subaru": "субару|스바루|スバル",
    "Suzuki": "сузуки|스즈키|スズキ", "Tata": "", "Tesla": "тесла|테슬라|テスラ", "Toyota": "тойота|토요타|도요타|トヨタ",
    "Trabant": "трабант", "UAZ": "уаз", "Vauxhall": "", "Volkswagen": "vw|фолксваген|фолцваген|폭스바겐|フォルクスワーゲン",
    "Volvo": "волво|볼보|ボルボ", "Wartburg": "вартбург", "Wiesmann": "", "XPeng": "", "Xiaomi": "", "Zeekr": "",
}
# These are also everyday words or short codes, so they count only when capitalised and nothing clearer is there.
_WEAK_MAKES = {"SEAT", "MINI", "Smart", "RAM", "Genesis", "Lotus", "Rover", "Mercury", "Saturn", "Lucid", "Morgan", "MG", "Tata",
               "GAZ", "Proton", "JAC", "Austin", "Plymouth", "Holden", "Maybach", "Lada", "Lincoln", "Alpina", "Xiaomi"}


def _build_make_patterns() -> tuple[re.Pattern[str], dict[str, str]]:
    names: list[str] = []
    groups: dict[str, str] = {}
    for index, (make, aliases) in enumerate(_MAKES.items()):
        group = f"m{index}"
        groups[group] = make
        options = [re.escape(make).replace("\\ ", "[ -]"), *(alias for alias in aliases.split("|") if aliases)]
        names.append((group, sorted(options, key=len, reverse=True)))
    names.sort(key=lambda item: -len(item[1][0]))
    parts = [f"(?P<{group}>{'|'.join(options)})" for group, options in names]
    # Hangul and kana are written without spaces, so only the left edge is checked for them.
    pattern = r"(?<![\w-])(?:" + "|".join(parts) + r")(?:(?<=[가-힣぀-ヿ一-鿿])|(?![\w]))"
    return re.compile(pattern, re.IGNORECASE), groups


_MAKE_RE, _MAKE_GROUPS = _build_make_patterns()
_MAKE_EXACT = {make.casefold(): make for make in _MAKES}

_MODEL_STOP = re.compile(
    r"(?i)^(?:used|new|neu|for|sale|in|with|from|by|and|the|a|gebraucht\w*|kaufen|für|fuer|von|mit|цена|продава\w*|обява|година|"
    r"г|г\.|от|за|на|в|употребяван\w*|price|prix|prezzo|auction|salvage|details|cars?|auto|automobile|occasion|usata?|"
    r"€|\$|eur|usd|bgn|лв\.?|id:?.*|vin:?.*|дизел\w*|бензин\w*|diesel|petrol|gasoline|benzin|combi|kombi)$"
)
_MODEL_JOIN_FIRST = {
    "grand", "santa", "land", "range", "model", "great", "monte", "town", "la", "le", "el", "серия", "serie", "series",
    "id.", "crown", "e-tron", "ioniq", "urban", "wagon", "transit", "tourneo", "mustang", "clio", "corolla", "yaris", "eclipse",
    "space", "discovery", "golf", "cooper", "one", "ds",
}
_MODEL_JOIN_SECOND = {
    "series", "serie", "class", "klasse", "-klasse", "reihe", "cruiser", "cherokee", "vitara", "scenic", "scénic", "c4", "picasso",
    "fe", "cruz", "rover", "carlo", "country", "axio", "cross", "verso", "altis", "fielder", "touring", "rumion", "plus", "variant",
    "sportsvan", "custom", "connect", "courier", "star", "runner", "sport", "evoque", "velar", "3", "5", "6", "7", "9", "s", "x", "y",
    "mach-e", "gt", "countryman", "clubman", "coupe", "voyager", "caravan", "espace", "punto", "santander", "c-max", "victoria",
    "athlete", "royal", "r", "серия", "prado", "tourneo", "sierra", "wagoneer", "picanto", "4", "2", "1", "8", "i10", "i20", "wagon",
}


def match_make(text: str) -> tuple[str, int, int] | None:
    """First known make in the text: (canonical name, start, end)."""
    weak: tuple[str, int, int] | None = None
    for count, match in enumerate(_MAKE_RE.finditer(text[:4000])):
        make = _MAKE_GROUPS[match.lastgroup or ""]
        if make not in _WEAK_MAKES:
            return make, match.start(), match.end()
        word = match.group(0)
        around = text[max(0, match.start() - 14):match.start()]
        plain_word = word.isascii() and (word.islower() or re.search(r"(?i)(?:\d|car|child|heated|leather)[\s-]*$", around))
        if weak is None and not plain_word:
            weak = make, match.start(), match.end()
        if count > 50:
            break
    return weak


def canonical_make(value: Any) -> str | None:
    text = clean_text(value)[:60]
    if not re.search(r"\w", text):
        return None
    exact = _MAKE_EXACT.get(text.casefold())
    if exact:
        return exact
    found = _MAKE_RE.match(text)
    if found and found.end() == len(text):
        return _MAKE_GROUPS[found.lastgroup or ""]
    return text


def _tidy_model(value: str) -> str | None:
    text = clean_text(value).strip(" -–:,.;|/*\"'")
    if not text or not re.search(r"\w", text) or len(text) > 60:
        return None
    return " ".join(word.capitalize() if len(word) >= 4 and word.isalpha() and word.isupper() else word for word in text.split())


def _model_after(rest: str, make: str) -> tuple[str | None, int]:
    """Model right after the make in a title, and how many characters it took. Trim levels are left out."""
    head = re.split(r"[|•·≫»,;()\[\]\n]|\s[-–—]\s|\s(?=[€$£¥])", rest[:90], maxsplit=1)[0]
    tokens = [(match.group(0), match.start(), match.end()) for match in re.finditer(r"[^\s/]+", head)]
    while tokens and re.fullmatch(r"(?i)[-–:.]+|new|all|all-new|the|used|нов[а-я]?|" + _YEAR_LIKE.pattern + r"г?\.?", tokens[0][0]):
        if make == "Peugeot" and tokens[0][0] == "2008":
            break
        tokens.pop(0)
    if not tokens:
        return None, 0
    first, _, end = tokens[0]
    if _MODEL_STOP.match(first) or not re.match(r"\w", first):
        return None, 0
    second = tokens[1][0] if len(tokens) > 1 else ""
    parts = [first]
    low = first.casefold()
    if make == "Mercedes-Benz" and re.fullmatch(r"(?i)[a-z]{1,3}", first) and re.fullmatch(r"\d{2,3}[a-z]{0,2}", second, re.IGNORECASE):
        parts.append(second)
    elif second.casefold() in {"series", "serie", "class", "klasse", "reihe", "серия"} and len(first) <= 3:
        parts.append(second)
    elif low in _MODEL_JOIN_FIRST and (second.casefold() in _MODEL_JOIN_SECOND or low in {"model", "серия", "serie"} and len(second) <= 3 and second):
        parts.append(second)
        third = tokens[2][0] if len(tokens) > 2 else ""
        if low == "range" and third.casefold() in {"sport", "evoque", "velar"}:
            parts.append(third)
    end = tokens[len(parts) - 1][2]
    return _tidy_model(" ".join(parts)), end


def split_make_model(text: str) -> tuple[str | None, str | None, tuple[int, int]]:
    """(make, model, span) from a title such as "2013 Red BMW 3 Series for sale"."""
    text = clean_text(text)[:400]
    found = match_make(text)
    if not found:
        ranger = re.search(r"(?i)\brange rover\b(?:\s+(sport|evoque|velar)\b)?", text)
        if ranger:
            return "Land Rover", _tidy_model(ranger.group(0)), ranger.span()
        return None, None, (0, 0)
    make, start, end = found
    if make == "Land Rover" or make == "Rover" and re.search(r"(?i)range\s$", text[:start]):
        ranger = re.search(r"(?i)\brange rover\b(?:\s+(sport|evoque|velar)\b)?", text)
        if ranger:
            return "Land Rover", _tidy_model(ranger.group(0)), (min(start, ranger.start()), ranger.end())
    # "Mercedes-Benz Mercedes C 220" and "Hyundai / Hyundai i30"
    again = _MAKE_RE.match(text, end + 1) if end < len(text) else None
    if again and _MAKE_GROUPS[again.lastgroup or ""] == make:
        end = again.end()
    model, used = _model_after(text[end:], make)
    return make, model, (start, end + used)


# --------------------------------------------------------------------------- field values

_MONTHS: dict[str, int] = {}
for _number, _names in enumerate(
    (
        "януари jan january januar jänner janvier janv gennaio gen januari enero",
        "февруари feb february februar février fevrier févr febbraio februari febrero",
        "март mar march märz maerz mars marzo maart",
        "април apr april avril aprile abril",
        "май may mai maggio mei mayo",
        "юни jun june juni juin giugno junio",
        "юли jul july juli juillet luglio julio",
        "август aug august août aout agosto augustus",
        "септември sep sept september septembre settembre septiembre",
        "октомври oct okt october oktober octobre ottobre octubre",
        "ноември nov november novembre noviembre",
        "декември dec dez december dezember décembre dicembre diciembre",
    ),
    start=1,
):
    for _name in _names.split():
        _MONTHS[_name] = _number

_DATE_PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("ymd", re.compile(r"(?<!\d)((?:19|20)\d{2})\s?[-/.]\s?(\d{1,2})(?!\d)(?:\s?[-/.]\s?\d{1,2}(?!\d))?")),
    ("dmy", re.compile(r"(?<![\d.])\d{1,2}[./-](\d{1,2})[./-]((?:19|20)\d{2})(?!\d)")),
    ("my", re.compile(r"(?<![\d.])(\d{1,2})\s?[./-]\s?((?:19|20)\d{2})(?!\d)")),
    ("ymd", re.compile(r"(?<!\d)((?:19|20)\d{2})\s?[년年]\s?(\d{1,2})\s?[월月]")),
    ("korean", re.compile(r"(?<!\d)(\d{2})\s?[년年]\s?(?:(\d{1,2})\s?[월月]|식)")),
    ("era", re.compile(r"(平成|令和|昭和|(?<![A-Z])[HRS](?=\d))\s?(\d{1,2})\s?(?:年|(?=[./]))\s?[./]?\s?(\d{1,2})?")),
    ("compact", re.compile(r"(?<!\d)((?:19|20)\d{2})(0[1-9]|1[0-2])(?!\d)")),
    ("name", re.compile(r"([^\W\d_]{3,10})\.?,?\s+((?:19|20)\d{2})(?!\d)")),
)
_YEAR_WORD = re.compile(r"(?<![\w.,'/-])((?:19[3-9]|20[0-4])\d)(?![\d'%]|[.,-]\d|\s?(?:km|км|cc|ccm|cm|куб|kg|кг|лв|bgn|eur|€|mi\b|miles|rpm|w\b))", re.IGNORECASE)


def _max_year() -> int:
    return datetime.now(timezone.utc).year + 1


def _valid_year(year: int) -> bool:
    return 1930 <= year <= _max_year()


def parse_month_year(value: Any) -> tuple[int, int | None] | None:
    """(year, month) from a labelled date: 09/2020, 2016/12, 12.2010, октомври 2010, 19년 12월, 平成28年."""
    text = clean_text(value)[:80]
    for kind, pattern in _DATE_PATTERNS:
        for match in pattern.finditer(text):
            if kind in {"ymd", "compact"}:
                year, month = int(match.group(1)), int(match.group(2))
            elif kind in {"dmy", "my"}:
                year, month = int(match.group(2)), int(match.group(1))
            elif kind == "korean":
                short = int(match.group(1))
                year = 2000 + short if 2000 + short <= _max_year() else 1900 + short
                month = int(match.group(2) or 0)
            elif kind == "era":
                base = {"平": 1988, "H": 1988, "令": 2018, "R": 2018, "昭": 1925, "S": 1925}[match.group(1)[0]]
                year, month = base + int(match.group(2)), int(match.group(3) or 0)
            else:
                month = _MONTHS.get(match.group(1).casefold(), 0)
                year = int(match.group(2))
                if not month:
                    continue
            if _valid_year(year) and month <= 12:
                return year, month or None
    match = _YEAR_WORD.search(text)
    if match and _valid_year(int(match.group(1))):
        return int(match.group(1)), None
    return None


_DISTANCE_UNIT = re.compile(
    r"\s?(?P<k>тис\.?\s?|хил\.?\s?|т\.\s?|[tk]\s?(?=km|miles?\b)|[만万]\s?)?"
    r"(?P<unit>km|км|kilomet(?:er|re)s?\b|километ[ър]\w*|킬로|公里|キロ|miles?\b|mls?\b|mi\b|мил[ия]\b)"
    r"(?!\s?/\s?[hчl]|[hч]\b)",
    re.IGNORECASE,
)
_DISTANCE_NOISE_BEFORE = re.compile(
    r"(?:/|\bper|within|radius|umkreis|range|reichweite|warranty|garantie|гаранц\w*|пробег до|обслуж\w*|service|on|auf|на всеки|every"
    r"|left|remaining|пакет|kwh)\s?[^\w]?\s?$",
    re.IGNORECASE,
)
_DISTANCE_NOISE_AFTER = re.compile(
    r"\s?(?:more|less|fewer|below|above|from|away|of|per|warranty|powertrain|radius|garant\w*|гаранц\w*|entfernt|от\b|far|range|reichweite)",
    re.IGNORECASE,
)
_ODOMETER_INVALID = re.compile(
    r"not actual|exempt|\btmu\b|true mileage unknown|mileage unknown|inoperable|недействителен|неизвестен пробег", re.IGNORECASE
)


@dataclass(frozen=True)
class Distance:
    km: int
    original: int
    unit: str
    start: int
    end: int


def find_distances(text: str, *, limit: int = 40) -> list[Distance]:
    """Every distance with a written unit; miles are converted to km. Speeds, warranties and search radii are left out."""
    found: list[Distance] = []
    for match in _NUMBER.finditer(text):
        unit = _DISTANCE_UNIT.match(text, match.end())
        if not unit:
            continue
        if _DISTANCE_NOISE_BEFORE.search(text[max(0, match.start() - 24):match.start()]) or _DISTANCE_NOISE_AFTER.match(text, unit.end()):
            continue
        factor = (unit.group("k") or "").strip().casefold()
        value = _token_value(match, scaled=bool(factor and factor[0] not in "만万"))
        if value is None:
            continue
        if factor:
            value *= 1e4 if factor[0] in "만万" else 1e3
        name = unit.group("unit").casefold()
        miles = name.startswith(("mi", "ml", "мил"))
        km = value * MILE_KM if miles else value
        if 0 <= km <= 2_500_000:
            found.append(Distance(round(km), round(value), "mi" if miles else "km", match.start(), unit.end()))
        if len(found) >= limit:
            break
    return found


_FUEL_WORDS: tuple[tuple[str, re.Pattern[str]], ...] = (
    (
        "plugin_hybrid",
        re.compile(r"plug[\s-]?in|\bphev\b|плъг[\s-]?ин|플러그인|プラグイン|rechargeable|ricaricabile|aufladbar", re.IGNORECASE),
    ),
    ("hybrid", re.compile(r"h[yí]brid|ibrid[ao]|хибрид|하이브리드|ハイブリッド|\bmhev\b|\bhev\b", re.IGNORECASE)),
    (
        "electric",
        re.compile(r"\bele[ck]tr(?:ic|o|isch|ique|ico|ica)?\b|\b[еeЕE]л(?:ектр\w*)?(?=\s?/|\b)|전기|電気|\bbev\b|\bélectrique|elettric", re.IGNORECASE),
    ),
    ("hydrogen", re.compile(r"hydrogen|wasserstoff|водород|수소|idrogeno", re.IGNORECASE)),
    ("lpg", re.compile(r"\blpg\b|autogas|\bgpl\b|пропан|газ[\s/-]+бензин|бензин[\s/-]+газ|\bгаз(?:ова уредба)?\b|엘피지", re.IGNORECASE)),
    ("cng", re.compile(r"\bcng\b|erdgas|метан|natural gas|metano|\bgnv\b", re.IGNORECASE)),
    (
        "diesel",
        re.compile(r"diesel|дизел|디젤|경유|ディーゼル|軽油|\bgas[oó]leo\b|\bgazole\b|\bgasolio\b", re.IGNORECASE),
    ),
    (
        "petrol",
        re.compile(
            r"petrol\b|gasoline|benzin[ae]?\b|\bbenzine\b|бензин|가솔린|휘발유|ガソリン|\bessence\b|\bgasolina\b|\bsuper(?:benzin)?\b"
            r"|\bflex(?:ible)? fuel|\be85\b|\bunleaded\b",
            re.IGNORECASE,
        ),
    ),
)
FUEL_LABELS_BG = {
    "diesel": "дизел", "petrol": "бензин", "hybrid": "хибрид", "plugin_hybrid": "плъг-ин хибрид", "electric": "електрически",
    "lpg": "газ (пропан-бутан)", "cng": "метан", "hydrogen": "водород",
}


def parse_fuel(value: Any) -> str | None:
    """Canonical fuel: diesel, petrol, hybrid, plugin_hybrid, electric, lpg, cng, hydrogen."""
    text = clean_text(value)[:120]
    if re.fullmatch(r"(?i)gas", text):
        return "petrol"
    hits = {name for name, pattern in _FUEL_WORDS if pattern.search(text)}
    if not hits:
        return None
    if "plugin_hybrid" in hits:
        return "plugin_hybrid"
    if "hybrid" in hits or "electric" in hits and hits & {"diesel", "petrol", "lpg", "cng"}:
        return "hybrid"
    for name in ("electric", "hydrogen", "lpg", "cng", "diesel", "petrol"):
        if name in hits:
            return name
    return None


_AUTO = re.compile(
    r"automat|автомат|\bauto\b|\bat\b|\bcvt\b|\bdct\b|\bdsg\b|s[\s-]?tronic|tiptronic|steptronic|오토|자동|オートマ|\ba/t\b|\bпдк\b|\bpdk\b",
    re.IGNORECASE,
)
_SEMI = re.compile(r"semi[\s-]?auto|halbautomat|полуавтомат|semiautomat|세미오토", re.IGNORECASE)
_MANUAL = re.compile(r"manu[ae]l|manuell|schaltgetriebe|ръчн|\bmt\b|\bm/t\b|수동|マニュアル|handgeschakeld|\bmanuale\b", re.IGNORECASE)


def parse_transmission(value: Any) -> str | None:
    text = clean_text(value)[:60]
    if _SEMI.search(text):
        return "semi_automatic"
    auto, manual = _AUTO.search(text), _MANUAL.search(text)
    if bool(auto) == bool(manual):
        return None
    return "automatic" if auto else "manual"


_POWER_UNIT = re.compile(
    r"\s?(?:(?P<kw>kW\b|kwt\b|квт)|(?P<bhp>bhp\b)|(?P<ps>PS\b|к\.?\s?с\b\.?|л\.?\s?с\b\.?|cv\b|ch\b|pk\b|마력|馬力)|(?P<hp>hp\b))(?!h)", re.IGNORECASE
)


def parse_power_kw(value: Any, *, us: bool = False) -> int | None:
    """Engine power in kW; kW wins over PS/hp when both are written."""
    text = clean_text(value)[:120]
    fallback = None
    for match in _NUMBER.finditer(text):
        unit = _POWER_UNIT.match(text, match.end())
        number = _token_value(match) if unit else None
        if not unit or not number:
            continue
        if unit.group("kw"):
            kilowatts = number
        elif unit.group("ps") or unit.group("hp") and not us:
            kilowatts = number * 0.73549875
        else:
            kilowatts = number * 0.74569987
        if not 3 <= kilowatts <= 1600:
            continue
        if unit.group("kw"):
            return round(kilowatts)
        fallback = fallback or round(kilowatts)
    return fallback


_ENGINE_UNIT = re.compile(
    r"\s?(?:(?P<cc>cm\s?[3³]|см\s?[3³]|ccm|cc\b|куб\.?\s?(?:см|cm)?|кубик\w*)|(?P<litre>l\b|л\b|litres?\b|liters?\b|литр\w*)(?!\s?/))", re.IGNORECASE
)


def parse_engine_cc(value: Any, *, bare: bool = False) -> int | None:
    """Displacement in cm³ from "1.595 cm³", "1,496cc", "1.8 L"; `bare` also accepts a number without a unit."""
    text = clean_text(value)[:80]
    for match in _NUMBER.finditer(text):
        unit = _ENGINE_UNIT.match(text, match.end())
        number = _token_value(match)
        if number is None or not unit and not bare:
            continue
        litres = bool(unit and unit.group("litre")) or not unit and number < 10 and bool(match.group("frac"))
        volume = number * 1000 if litres else number
        if 45 <= volume <= 12_000:
            return round(volume)
    return None


_VIN = re.compile(r"(?<![A-Z0-9])[A-HJ-NPR-Z0-9]{17}(?![A-Z0-9*])")


def parse_vin(value: Any) -> str | None:
    """A full 17-character VIN without I, O and Q. Masked ones are not completed."""
    text = clean_text(value)[:400].upper()
    for match in _VIN.finditer(text):
        vin = match.group(0)
        if re.search(r"[A-Z]", vin) and re.search(r"\d", vin) and len(set(vin)) > 4 and re.search(r"\d{3}$", vin):
            return vin
    return None


_NO_DAMAGE = re.compile(
    r"(?i)^(?:none|no|no\s+repair(?:\s+history)?|no\s+damage|not repaired|n/?a|-+|—|не|няма|без щети|без повреди|unfallfrei|無し?|なし|修復歴なし|무사고|없음"
    r"|unknown|неизвестно|no accidents?|clean|keine?|aucun\w*|nessun\w*)\.?$"
)
_DAMAGED_WORDS = re.compile(
    r"(?i)(?<![А-Яа-я])(?:катастрофирал\w*|ударен[аио]?)\b|повреден[аио]?\b|за части|\bна части\b|unfallwagen|unfallfahrzeug|unfallschaden|bastlerfahrzeug"
    r"|incidentat[ao]|accident[ée]e?\b|\bsalvage\b|\bdamaged\b|\btotal(?:ed| loss)\b|havarie\w*|schadeauto|사고차"
)
_NOT_DAMAGED = re.compile(r"(?i)(?<![А-Яа-яA-Za-z])(?:не|без|няма|никога|нито|kein\w*|nicht|no|not|never|non|jamais|mai|магазин|авточасти)(?![А-Яа-яA-Za-z])[^.;]*$")
_VAT_NOTES = re.compile(
    r"(?i)(?:mwst\.?|ust\.?)\s*(?:ist\s+)?(?:nicht\s+)?ausweisbar|(?:inkl|zzgl|exkl)\.?\s*(?:\d{1,2}\s?%\s*)?(?:gesetzl\.?\s*)?mwst\.?"
    r"|differenzbesteuer\w*(?:\s+nach\s+§\s?25\s?a(?:\s+ustg)?)?|§\s?25\s?a(?:\s+ustg)?"
    r"|(?:цената\s+е\s+)?\b(?:без|с|със)\s+(?:включено?\s+|начислено\s+)?ддс(?:\s+включено)?|не\s+се\s+начислява\s+ддс|възстановим[о]?\s+ддс"
    r"|данъчен\s+кредит|освободена?\s+от\s+ддс"
    r"|vat\s+(?:deductible|reclaimable|qualifying|included|excluded|not reclaimable)|(?:plus|\+|excl\.?|incl\.?|no|ex)\s*vat\b"
    r"|tva\s+(?:r[ée]cup[ée]rable|d[ée]ductible|apparente|comprise|incluse|non\s+r[ée]cup[ée]rable)|iva\s+(?:deducibile|esposta|inclusa|esclusa)"
    r"|btw\s+(?:verrekenbaar|aftrekbaar|inbegrepen)|(?:incl|excl)\.?\s*btw|\+\s?taxes(?:\s*(?:&|and)\s*licen[cs]ing)?|plus\s+(?:hst|gst|taxes)[^.|]{0,25}"
    r"|부가세\s?(?:포함|별도)|税込|税抜"
)
_SELLER_DEALER = re.compile(
    r"(?i)\bdealer\w*|\btrader\b|h[äa]ndler|автокъща|дилър|търговец|\bфирма\b|concessionnaire|professionnel|rivenditore|concession\w*|딜러|autohaus|company|garage\b"
)
_SELLER_PRIVATE = re.compile(r"(?i)\bprivat\w*|частно\s+лице|частен|particul\w+|\bowner\b|개인|собственик")


def parse_seller_type(value: Any) -> str | None:
    text = clean_text(value)[:60]
    dealer, private = bool(_SELLER_DEALER.search(text)), bool(_SELLER_PRIVATE.search(text))
    return None if dealer == private else "dealer" if dealer else "private"


_PHONE = re.compile(r"\+?\(?\d[\d\s()/.-]{6,}\d")


def _clean_place(value: Any) -> str | None:
    """A town or region. Phones, e-mails and street addresses are not wanted here."""
    text = clean_text(value)[:160]
    text = _PHONE.sub("", re.sub(r"\S+@\S+", "", text))
    text = re.split(r"[|•;]", text)[0].strip(" ,.-–:")
    if not 2 <= len(text) <= 90 or not re.search(r"[^\W\d_]{2,}", text) or re.search(r"https?:|www\.", text):
        return None
    return text


# --------------------------------------------------------------------------- page model

_META_CHARSET = re.compile(rb"""(?i)<meta[^>]{0,200}?charset\s*=\s*["']?\s*([a-z0-9_-]{3,20})""")
_CHARSET_ALIASES = {"euc-kr": "cp949", "ks_c_5601-1987": "cp949", "shift_jis": "cp932", "sjis": "cp932", "x-sjis": "cp932", "iso-8859-1": "cp1252"}
_TLD_CHARSET = {"bg": "cp1251", "kr": "cp949", "jp": "cp932"}


def decode_html(data: str | bytes | bytearray | None, url: str = "") -> str:
    """Text of a page: BOM, declared charset, UTF-8, then the usual legacy charset of the country."""
    if data is None:
        return ""
    if isinstance(data, str):
        return data
    raw = bytes(data)
    for bom, name in ((codecs.BOM_UTF8, "utf-8"), (codecs.BOM_UTF16_LE, "utf-16-le"), (codecs.BOM_UTF16_BE, "utf-16-be")):
        if raw.startswith(bom):
            return raw[len(bom):].decode(name, "replace")
    declared = _META_CHARSET.search(raw[:8192])
    name = declared.group(1).decode("ascii").lower() if declared else ""
    name = _CHARSET_ALIASES.get(name, name)
    legacy = _TLD_CHARSET.get(_host(url).rsplit(".", 1)[-1], "cp1252")
    for candidate in dict.fromkeys(filter(None, (name if name not in {"utf-8", "utf8"} else "", "utf-8", legacy))):
        try:
            return raw.decode(candidate)
        except (UnicodeDecodeError, LookupError):
            continue
    return raw.decode(legacy if name not in {"utf-8", "utf8"} else "utf-8", "replace")


_DROP_TAGS = (
    "script", "style", "noscript", "template", "svg", "select", "option", "datalist", "nav", "footer", "iframe", "textarea",
    "del", "s", "strike",
)
_LONELY_NUMBER = re.compile(r"[0-9][0-9 .,']{0,14}(?:[.,]?[-–—]{1,2})?")
_LONELY_UNIT = re.compile(r"(?i)(?:€|eur|евро|\$|usd|£|chf|лв\.?|bgn|aed|만원|원|円|₩|km|км|miles|mi|kw|к\.с\.|ps|hp|cc|ccm|cm³|кв\.?\s?м\.?|m²)")
_SIGN_BEFORE = re.compile(r"(?i)(?:€|eur|\$|us\$|usd|£|chf|aed|¥|₩)")


_OTHER_ADVERTS = re.compile(
    r"(?i)(?:подобни|сходни|други|още)\s+(?:обяви|автомобили|коли|имоти|предложения|оферти)|similar\b|(?:recommended|related)\s+(?:cars|vehicles|for you|ads|listings)"
    r"|you (?:may|might) also like|more (?:cars|vehicles) (?:from|like)|[äa]hnliche\b|weitere (?:fahrzeuge|angebote|inserate)"
    r"|(?:v[ée]hicules|annonces|voitures) similaires|(?:auto|veicoli|annunci) simili|추천\s?차|関連"
)


@dataclass
class Page:
    """What the extractors need from one HTML document, bounded in size."""

    url: str
    source: str | None
    raw: str
    title: str = ""
    metas: dict[str, str] = field(default_factory=dict)
    headings: list[str] = field(default_factory=list)
    segments: list[str] = field(default_factory=list)
    heading_index: int = 0
    advert_end: int = 0
    json_ld: list[Any] = field(default_factory=list)
    scripts: list[tuple[str, str]] = field(default_factory=list)
    itemprops: list[tuple[str, str]] = field(default_factory=list)
    price_blocks: list[str] = field(default_factory=list)
    hrefs: list[str] = field(default_factory=list)
    base: str = ""

    @property
    def advert(self) -> list[str]:
        """Text from the heading to the block with other adverts."""
        return self.segments[self.heading_index:min(self.advert_end, self.heading_index + MAX_ADVERT_SEGMENTS)]


def read_page(url: str, data: str | bytes | None, source: str | None = None) -> Page:
    raw = decode_html(data, url)[:MAX_HTML_CHARS]
    page = Page(url=str(url or ""), source=source, raw=raw)
    root = _parse_root(raw)
    if root is None:
        page.segments = _segments([re.sub(r"<[^<>]{0,2000}>", "\n", raw[:MAX_TEXT_CHARS])])
        page.advert_end = len(page.segments)
        return page
    title = root.find(".//title")
    page.title = clean_text(title.text_content() if title is not None else "")[:400]
    for meta in root.iter("meta"):
        name = meta.get("property") or meta.get("name") or meta.get("itemprop")
        if name and meta.get("content") and len(page.metas) < 200:
            page.metas.setdefault(name.strip().lower(), meta.get("content", "")[:2000])
    base = root.find(".//base")
    page.base = (base.get("href") or "") if base is not None else ""
    for script in root.iter("script"):
        body = script.text or ""
        if not body.strip():
            continue
        if "ld+json" in (script.get("type") or "").lower():
            page.json_ld.extend(_load_ld(body))
        elif len(page.scripts) < 400:
            page.scripts.append(((script.get("id") or "") + "|" + (script.get("type") or ""), body))
    for link in root.iter("a"):
        href = link.get("href")
        if href and len(page.hrefs) < 5000:
            page.hrefs.append(href)
    for node in root.xpath("//*[@itemprop]")[:400]:
        value = node.get("content") or node.get("datetime") or (node.text_content()[:300] if len(node) < 20 else "")
        if clean_text(value):
            page.itemprops.append((node.get("itemprop", "").strip().lower(), clean_text(value)[:300]))
    etree.strip_elements(root, *_DROP_TAGS, with_tail=False)
    body = root.find("body")
    body = root if body is None else body
    for heading in body.iter("h1"):
        text = clean_text(heading.text_content())[:300]
        if text and len(page.headings) < 5:
            page.headings.append(text)
    page.price_blocks = _price_blocks(body)
    page.segments = _segments(body.itertext())
    if page.headings:
        first = page.headings[0]
        page.heading_index = next((i for i, seg in enumerate(page.segments) if len(seg) > 2 and first.startswith(seg)), 0)
    page.advert_end = next(
        (i for i, seg in enumerate(page.segments) if i > page.heading_index + 3 and len(seg) <= 60 and _OTHER_ADVERTS.match(seg)),
        len(page.segments),
    )
    if page.advert_end < len(page.segments):
        own = set(page.segments[:page.advert_end])
        page.price_blocks = [block for block in page.price_blocks if block.split("\n")[0] in own]
    return page


def _parse_root(raw: str) -> Any | None:
    if "<" not in raw:
        return None
    parser = lxml_html.HTMLParser(encoding="utf-8", remove_comments=True, remove_pis=True)
    try:
        return lxml_html.document_fromstring(raw.encode("utf-8", "replace"), parser=parser)
    except (etree.LxmlError, ValueError, AssertionError):
        return None


def _segments(texts: Iterable[str]) -> list[str]:
    result: list[str] = []
    total = 0
    for text in texts:
        for part in str(text).split("\n") if "\n" in str(text).strip() and len(str(text)) > 400 else (text,):
            value = clean_text(part[:MAX_SEGMENT_CHARS])
            if not value:
                continue
            # "18 500" and "€" are often two elements; the amount is only readable when they are together.
            if result and (
                _LONELY_NUMBER.fullmatch(result[-1]) and _LONELY_UNIT.fullmatch(value)
                or _SIGN_BEFORE.fullmatch(result[-1]) and _LONELY_NUMBER.fullmatch(value)
            ):
                result[-1] = f"{result[-1]} {value}"
            else:
                result.append(value)
            total += len(value)
        if len(result) >= MAX_SEGMENTS or total >= MAX_TEXT_CHARS:
            break
    return result


_PRICE_CLASS = re.compile(r"(?i)price|cena|preis|prix|prezzo")
_PRICE_CLASS_SKIP = re.compile(
    r"(?i)old|was|cross|strike|prev|month|rate|leas|financ|alternative|per[-_]?(?:m|sq|unit)|sqm|small|similar|relat|recom|range|filter"
    r"|search|history|drop|eval|rating|compare|total|ship|estimat|title|insur"
)


def _price_blocks(body: Any) -> list[str]:
    blocks: list[str] = []
    for node in body.xpath("//*[@class or @id or @data-testid]")[:20_000]:
        marker = f"{node.get('class') or ''} {node.get('id') or ''} {node.get('data-testid') or ''}"
        if not _PRICE_CLASS.search(marker) or _PRICE_CLASS_SKIP.search(marker) or len(node) > 12:
            continue
        text = "\n".join(_segments([part for part in node.itertext()][:30]))
        if text and len(text) <= 160:
            blocks.append(text)
        if len(blocks) >= 40:
            break
    return blocks


# --------------------------------------------------------------------------- JSON sources


def _load_ld(body: str) -> list[Any]:
    text = body.strip()
    text = re.sub(r"^\s*(?://)?\s*<!\[CDATA\[|(?://)?\s*\]\]>\s*$|^\s*<!--|-->\s*$", "", text).strip().rstrip(";")
    for candidate in (text, re.sub(r",\s*(?=[}\]])", "", text) if len(text) < 300_000 else "", html_lib.unescape(text)):
        if not candidate:
            continue
        try:
            return [json.loads(candidate, strict=False)]
        except (ValueError, RecursionError):
            continue
    return []


_STATE_ASSIGN = re.compile(
    r"(?:\bwindow\s*(?:\.\s*|\[\s*[\"'])|\b(?:var|let|const)\s+|(?<![\w.$]))"
    r"(__[A-Za-z][A-Za-z0-9_]{2,50}|[A-Za-z]{0,30}(?:[Ss]tate|[Ll]isting|[Vv]ehicle|[Dd]etails?|[Aa]dvert|INITIAL|DATA|[Mm]odel|VM)[A-Za-z_]{0,20})"
    r"(?:[\"']\s*\])?\s*=\s*(?=(JSON\s*\.\s*parse\s*\(\s*)?[{\[\"'])"
)


def _embedded_states(page: Page) -> list[tuple[str, Any]]:
    """Decoded JSON that the site embeds for its own scripts: (name, data). Nothing is executed."""
    states: list[tuple[str, Any]] = []
    budget = MAX_HTML_CHARS
    decoder = json.JSONDecoder(strict=False)
    for kind, body in page.scripts:
        if budget <= 0 or len(states) >= 12:
            break
        budget -= len(body)
        stripped = body.strip()
        identifier, _, mime = kind.partition("|")
        if "json" in mime.lower() and stripped[:1] in "{[":
            try:
                states.append((identifier or "json", json.loads(stripped, strict=False)))
            except (ValueError, RecursionError):
                pass
            continue
        for count, match in enumerate(_STATE_ASSIGN.finditer(body)):
            if count >= 15 or len(states) >= 12:
                break
            start = match.end() + len(match.group(2) or "")
            try:
                data, _ = decoder.raw_decode(body, start)
                # OLX and Auto Trader store the JSON as text inside a JavaScript string.
                if isinstance(data, str) and data.lstrip()[:1] in {"{", "["}:
                    data = json.loads(data, strict=False)
            except (ValueError, RecursionError):
                continue
            if isinstance(data, (dict, list)) and data:
                states.append((match.group(1), data))
    return states


def _walk_json(root: Any, *, skip: re.Pattern[str] | None = None) -> Iterator[tuple[str, dict[str, Any], tuple[dict[str, Any], ...]]]:
    """Breadth-first walk over the dicts of a JSON value: (path, dict, parents). Bounded in nodes and depth."""
    queue: deque[tuple[str, Any, tuple[dict[str, Any], ...], int]] = deque([("", root, (), 0)])
    seen = 0
    while queue and seen < MAX_JSON_NODES:
        path, node, parents, depth = queue.popleft()
        seen += 1
        if isinstance(node, dict):
            yield path, node, parents
            children: Iterable[tuple[str, Any]] = ((f"{path}.{key}" if path else str(key), value) for key, value in node.items())
            chain = (node, *parents[:3])
        elif isinstance(node, list):
            children = ((f"{path}[{index}]", value) for index, value in enumerate(node[:400]))
            chain = parents
        else:
            continue
        if depth >= MAX_JSON_DEPTH:
            continue
        for child_path, value in children:
            if isinstance(value, (dict, list)) and value and not (skip and skip.search(child_path[-60:])):
                queue.append((child_path, value, chain, depth + 1))


def _plain(value: Any, *keys: str) -> Any:
    """Scalar out of the usual wrappers: {"value": ..}, {"raw": ..}, {"name": ..}, ["x"]."""
    for _ in range(4):
        if isinstance(value, list):
            value = value[0] if value else None
        elif isinstance(value, dict):
            order = (*keys, "value", "raw", "amount", "name", "formatted", "label", "displayName", "text", "@value")
            value = next((value[key] for key in order if value.get(key) not in (None, "", [], {})), None)
        else:
            break
    return value if isinstance(value, (str, int, float)) and not isinstance(value, bool) else None


def _types(node: dict[str, Any]) -> set[str]:
    raw = node.get("@type")
    values = raw if isinstance(raw, list) else [raw]
    return {str(value).rsplit("/", 1)[-1].lower() for value in values if value}


# --------------------------------------------------------------------------- collected fields

CAR_FIELDS = (
    "make", "model", "year", "price", "currency", "mileage", "fuel", "damage", "first_registration", "power_kw", "transmission",
    "vin", "engine_cc", "seller_type", "vat_note", "location",
)
_WEIGHTS = {"make": 2.0, "model": 1.5, "year": 2.0, "price": 3.0, "currency": 1.0, "mileage": 1.5, "fuel": 1.0}


class Facts:
    """First trustworthy value wins; every value keeps where it came from."""

    def __init__(self) -> None:
        self.values: dict[str, Any] = {}
        self.evidence: dict[str, str] = {}
        self.trust: dict[str, float] = {}
        self.prices: list[dict[str, Any]] = []
        self.nets: list[tuple[float, str | None]] = []
        self.notes: list[str] = []
        self.vat_text_unreliable = False
        self.price_withheld = False
        self.pending_mileage: tuple[str, str] | None = None
        self.pending_damage: tuple[str, str] | None = None

    def put(self, name: str, value: Any, evidence: str, trust: float) -> bool:
        if value in (None, "", []) or name in self.values:
            return False
        self.values[name] = value
        self.evidence[name] = clean_text(evidence)[:160]
        self.trust[name] = trust
        return True

    def note(self, text: str) -> None:
        if text not in self.notes and len(self.notes) < 8:
            self.notes.append(text)

    def add_price(self, amount: Any, currency: str | None, kind: str, evidence: str, trust: float) -> None:
        number = parse_number(amount)
        if number is None or number <= 0 or number > 1e12 or len(self.prices) >= 40:
            return
        code = (currency or "").strip().upper() or None
        if code and not re.fullmatch(r"[A-Z]{3}", code):
            code = None
        entry = {"amount": round(number, 2), "currency": code, "kind": kind, "evidence": clean_text(evidence)[:160], "trust": trust}
        for known in self.prices:
            if known["amount"] == entry["amount"] and (known["currency"] == code or not code or not known["currency"]):
                known["currency"] = known["currency"] or code
                if known["kind"] == "unknown" or known["kind"] == "price" and kind != "unknown":
                    known["kind"] = kind
                return
        self.prices.append(entry)

    def add_money(self, items: Iterable[dict[str, Any]], evidence: str, trust: float, *, only_known: bool = False) -> None:
        for item in items:
            if item["context"] is None and not (only_known and item["kind"] == "unknown"):
                self.add_price(item["amount"], item["currency"], item["kind"], f"{evidence}: {item['raw']}", trust)


@dataclass(frozen=True)
class Market:
    dollar: str
    currency: str | None
    unit: str
    country: str | None
    us: bool


def _market(url: str, source: str | None) -> Market:
    info = PLATFORMS.get(source or "")
    override = _match_domain(_host(url), _HOST_MARKETS)
    if override:
        _, country, currency, unit = _HOST_MARKETS[override]
    else:
        country = info.country if info else None
        currency = info.currency if info else None
        unit = info.unit if info else "km"
    dollar = "CAD" if country == "CA" else "USD"
    return Market(dollar, currency, unit, country, country == "US")


# --------------------------------------------------------------------------- JSON-LD

_VEHICLE_TYPES = {"car", "vehicle", "motorvehicle", "motorcycle", "motorizedbicycle", "busorcoach", "usedcar", "truck"}
_PRODUCT_TYPES = {"product", "individualproduct", "productmodel"}
_LD_SKIP = re.compile(r"(?i)isrelatedto|issimilarto|itemlistelement|recommend|review|hasvariant|breadcrumb")


def _ld_group(page: Page) -> tuple[list[dict[str, Any]], str]:
    """The advert's own nodes (Product and the Car inside it), or nothing when the page lists several vehicles."""
    groups: list[tuple[int, str, list[dict[str, Any]]]] = []
    taken: set[int] = set()
    for index, block in enumerate(page.json_ld):
        for path, node, _ in _walk_json(block, skip=_LD_SKIP):
            types = _types(node)
            if id(node) in taken or not types & (_VEHICLE_TYPES | _PRODUCT_TYPES | {"offer", "aggregateoffer"}):
                continue
            if types & {"offer", "aggregateoffer"} and not isinstance(node.get("itemOffered"), (dict, list)):
                continue
            members = [node]
            for _, inner, _ in _walk_json(node, skip=_LD_SKIP):
                taken.add(id(inner))
                if inner is not node and _types(inner) & (_VEHICLE_TYPES | _PRODUCT_TYPES):
                    members.append(inner)
            vehicles = any(_types(member) & _VEHICLE_TYPES for member in members)
            score = 3 * vehicles + 2 * any("offers" in member for member in members)
            url = str(node.get("url") or node.get("@id") or "")
            if url and _same_advert(url, page.url):
                score += 4
            members.sort(key=lambda member: not _types(member) & _VEHICLE_TYPES)
            groups.append((score, f"json-ld[{index}]{'.' + path if path else ''}", members))
            if len(groups) >= 200:
                break
    if not groups:
        return [], ""
    groups.sort(key=lambda item: -item[0])
    best = groups[0]
    rivals = [group for group in groups if group[0] == best[0]]
    if len(rivals) > 2:
        return [], ""
    return best[2], best[1]


def _same_advert(first: str, second: str) -> bool:
    ids_first, ids_second = (set(re.findall(rf"{_UUID}|\d{{6,}}|[0-9a-f]{{24,32}}", text.lower())) for text in (first, second))
    if ids_first and ids_second:
        return bool(ids_first & ids_second)
    return first.split("?")[0].rstrip("/") == second.split("?")[0].rstrip("/")


def _from_json_ld(page: Page, facts: Facts, market: Market) -> None:
    nodes, where = _ld_group(page)
    if not nodes:
        return
    trust = 0.97

    def put(name: str, value: Any, key: str) -> None:
        facts.put(name, value, f"{where}.{key} = {value}", trust)

    for node in nodes:
        for key in ("manufacturer", "brand"):
            put("make", canonical_make(_plain(node.get(key), "name")), key)
        put("model", _tidy_model(str(_plain(node.get("model"), "name") or "")), "model")
        for key in ("vehicleModelDate", "modelDate", "productionDate", "releaseDate"):
            date = parse_month_year(_plain(node.get(key)))
            put("year", date[0] if date else None, key)
        registered = parse_month_year(_plain(node.get("dateVehicleFirstRegistered")))
        put("first_registration", _iso_month(registered), "dateVehicleFirstRegistered")
        _put_quantity_mileage(facts, node.get("mileageFromOdometer"), f"{where}.mileageFromOdometer", market, trust)
        engines = node.get("vehicleEngine")
        for engine in [node, *(engines if isinstance(engines, list) else [engines])][:4]:
            if not isinstance(engine, dict):
                continue
            put("fuel", parse_fuel(_plain(engine.get("fuelType"), "name")), "fuelType")
            put("power_kw", _ld_power(engine.get("enginePower")), "enginePower")
            volume = engine.get("engineDisplacement")
            unit = str(volume.get("unitCode") or volume.get("unitText") or "") if isinstance(volume, dict) else ""
            put("engine_cc", parse_engine_cc(f"{_plain(volume) or ''} {'l' if unit.upper() in {'LTR', 'L'} else ''}", bare=True), "engineDisplacement")
        put("transmission", parse_transmission(_plain(node.get("vehicleTransmission"), "name")), "vehicleTransmission")
        put("vin", parse_vin(_plain(node.get("vehicleIdentificationNumber"))), "vehicleIdentificationNumber")
        damage = clean_text(_plain(node.get("knownVehicleDamages")))[:120]
        if damage and not _NO_DAMAGE.match(damage):
            put("damage", damage, "knownVehicleDamages")
        for extra in (node.get("additionalProperty") or [])[:60] if isinstance(node.get("additionalProperty"), list) else []:
            if isinstance(extra, dict) and extra.get("name"):
                _apply_label(facts, str(extra["name"]), str(_plain(extra.get("value")) or ""), market, f"{where}.additionalProperty", 0.9)
    for node in nodes:
        _ld_offers(facts, node, where, market, auction=bool(PLATFORMS.get(page.source or "") and PLATFORMS[page.source or ""].auction))
        name = clean_text(_plain(node.get("name")))
        make, model, _ = split_make_model(name)
        if facts.values.get("make") in (None, make):
            put("make", make, "name")
            put("model", model, "name")
        put("year", year_from_title(name), "name")


def _ld_power(value: Any) -> int | None:
    entries = value if isinstance(value, list) else [value]
    units = {"KWT": "kW", "BHP": "PS", "HJ": "PS", "N12": "PS"}
    parts = []
    for entry in entries[:6]:
        if isinstance(entry, dict):
            code = str(entry.get("unitCode") or entry.get("unitText") or "")
            parts.append(f"{_plain(entry) or ''} {units.get(code.upper(), code)}")
        elif entry:
            parts.append(str(entry))
    return parse_power_kw(" ".join(parts))


def _ld_offers(facts: Facts, node: dict[str, Any], where: str, market: Market, *, auction: bool) -> None:
    offers = node.get("offers")
    if "offer" in _types(node) or "aggregateoffer" in _types(node):
        offers = node
    for offer in (offers if isinstance(offers, list) else [offers])[:10]:
        if not isinstance(offer, dict):
            continue
        spec = offer.get("priceSpecification")
        spec = spec[0] if isinstance(spec, list) and spec else spec
        spec = spec if isinstance(spec, dict) else {}
        currency = _plain(offer.get("priceCurrency")) or _plain(spec.get("priceCurrency"))
        low, high = parse_number(_plain(offer.get("lowPrice"))), parse_number(_plain(offer.get("highPrice")))
        amount = _plain(offer.get("price")) or _plain(spec.get("price")) or (low if low and low == (high or low) else None)
        if amount is not None:
            text = str(amount)
            money = parse_money(text, dollar=market.dollar) if re.search(r"[^\d.,' ]", text) else []
            if money:
                facts.add_money(money, f"{where}.offers.price", 0.95)
            else:
                # A dot in machine-readable prices is a decimal sign, except for "18.500"-style mistakes.
                facts.add_price(amount, str(currency or "") or None, "unknown" if auction else "price", f"{where}.offers.price = {text[:30]}", 0.97)
        availability = str(offer.get("availability") or "").lower()
        if any(word in availability for word in ("soldout", "outofstock", "discontinued")):
            facts.put("availability", "sold", f"{where}.offers.availability", 0.95)
        elif "instock" in availability:
            facts.put("availability", "available", f"{where}.offers.availability", 0.9)
        seller = offer.get("offeredBy") or offer.get("seller") or node.get("seller")
        if isinstance(seller, dict):
            kinds = _types(seller)
            if kinds & {"autodealer", "autobodyshop", "automotivebusiness", "localbusiness"}:
                facts.put("seller_type", "dealer", f"{where}.offers.seller.@type", 0.95)
            elif "person" in kinds:
                facts.put("seller_type", "private", f"{where}.offers.seller.@type", 0.9)
            _put_address(facts, seller.get("address"), f"{where}.offers.seller.address")
        place = offer.get("availableAtOrFrom")
        if isinstance(place, dict):
            _put_address(facts, place.get("address") or place, f"{where}.offers.availableAtOrFrom")


def _put_address(facts: Facts, address: Any, where: str) -> None:
    if not isinstance(address, dict):
        return
    country = _plain(address.get("addressCountry"), "name")
    code = str(country or "").strip()
    if re.fullmatch(r"[A-Za-z]{2}", code):
        facts.put("country", code.upper(), f"{where}.addressCountry", 0.9)
    town = _clean_place(_plain(address.get("addressLocality")) or _plain(address.get("addressRegion")))
    if town:
        facts.put("location", town, f"{where} = {town}", 0.9)


def _put_quantity_mileage(facts: Facts, value: Any, where: str, market: Market, trust: float) -> None:
    if value is None:
        return
    unit = ""
    if isinstance(value, dict):
        unit = str(value.get("unitCode") or value.get("unitText") or "").strip().upper()
    raw = _plain(value)
    if raw is None:
        return
    unit = {"KMT": "km", "KM": "km", "SMI": "mi", "MI": "mi", "MILES": "mi", "MILE": "mi"}.get(unit, "")
    _put_mileage(facts, f"{raw} {unit}" if unit and not re.search(r"[A-Za-zА-Яа-я]", str(raw)) else str(raw), where, market, trust)


def _put_mileage(facts: Facts, value: str, where: str, market: Market, trust: float, *, bare: bool = True) -> bool:
    text = clean_text(value)[:120]
    if _ODOMETER_INVALID.search(text):
        facts.note("Пробегът е отбелязан като недействителен или неизвестен, затова не е записан.")
        facts.put("mileage_invalid", True, f"{where}: {text}", trust)
        return False
    if "mileage" in facts.values or facts.values.get("mileage_invalid"):
        return False
    distances = find_distances(text)
    if distances:
        found = distances[0]
        km, original, unit = found.km, found.original, found.unit
    else:
        number = parse_number(text) if bare and re.fullmatch(r"[^\d]{0,12}[\d.,' ]+[^\d]{0,12}", text) else None
        if number is None or number > 2_500_000 or re.search(r"[/:]", text):
            return False
        unit = market.unit
        original = round(number)
        km = round(number * MILE_KM) if unit == "mi" else original
        facts.note(f"Мерната единица на пробега не е написана; приета е „{'мили' if unit == 'mi' else 'км'}“ като за този сайт.")
    # A zero on an auction means that nobody could read the odometer.
    if km == 0 and market.us:
        return False
    if facts.put("mileage", km, f"{where}: {text[:80]}", trust):
        facts.put("mileage_original", original, where, trust)
        facts.put("mileage_unit_original", unit, where, trust)
        return True
    return False


def _iso_month(date: tuple[int, int | None] | None) -> str | None:
    if not date:
        return None
    return f"{date[0]}-{date[1]:02d}" if date[1] else str(date[0])


# --------------------------------------------------------------------------- embedded state

_STATE_SKIP = re.compile(
    r"(?i)similar|recommend|related|suggest|taxonom|facet|filter|translation|dictionar|i18n|locale|option|equipment|breadcrumb|recently"
    r"|favou?rite|banner|advertis(?:ing|ementslot)|photo|image|gallery|equal|others?$|searchform|finance|leasing|insurance|cookie"
)
_STATE_KEYS: dict[str, tuple[str, ...]] = {
    "make": ("make", "makename", "manufacturerenglishname", "manufacturername", "manufacturer", "brandname", "brand", "mkn", "marke", "marka", "standardmake"),
    "model": ("model", "modelname", "modelgroupenglishname", "modelgroupname", "modelgroup", "modell", "modelo", "standardmodel"),
    "year": ("modelyear", "year", "productionyear", "constructionyear", "yearofmanufacture", "manufactureyear", "vehicleyear", "lcy"),
    "first_registration": (
        "firstregistrationdateraw", "firstregistrationdate", "firstregistration", "dateoffirstregistration", "registrationdate", "yearmonth",
    ),
    "mileage": ("mileageinkmraw", "mileageinkm", "mileagekm", "kilometers", "kilometres", "kilometerstand", "mileage", "odometerreading", "odometer", "orr"),
    "fuel": ("fueltype", "fuelname", "fuelcategory", "primaryfuel", "fuel", "fueltypename"),
    "transmission": ("transmissiontype", "transmissionname", "transmission", "gearbox", "gearboxtype"),
    "vin": ("vin", "vinnumber", "vehicleidentificationnumber", "chassisnumber", "fullvin"),
    "power_kw": ("rawpowerinkw", "powerinkw", "powerkw", "power", "enginepower", "powerhp", "rawpowerinhp", "powerinhp", "horsepower"),
    "engine_cc": (
        "rawdisplacementinccm", "displacementinccm", "enginedisplacementinccm", "displacement", "cubiccapacity", "enginecapacity",
        "standardenginesizecc", "enginesize",
    ),
    "damage": ("primarydamage", "damage", "damagetype", "dd"),
}
_STATE_PRICE_KEYS = {
    "price": "price", "priceraw": "price", "askingprice": "price", "cashprice": "price", "consumerprice": "price", "grossprice": "price",
    "saleprice": "price", "sellingprice": "price", "displayprice": "price", "regularprice": "price", "priceformatted": "price",
    "buynowprice": "buy_now", "buyitnowprice": "buy_now", "buynow": "buy_now", "bnp": "buy_now",
    "currentbid": "current_bid", "highbid": "current_bid", "currentprice": "current_bid", "currentbidamount": "current_bid",
    "startingbid": "start_price", "startprice": "start_price", "openingbid": "start_price",
}
_STATE_NET_KEYS = {"netprice", "netpriceraw", "pricenet", "netamount", "nettoprice", "pricenetto"}
_STATE_PRICE_NESTS = {"price", "prices", "pricing", "public", "gross", "consumer", "offer", "offers", "cashprice", "regularprice", "dynamiclotdetails", "bidinfo"}


def _flat_key(key: Any) -> str:
    return re.sub(r"[^a-z0-9]", "", str(key).lower())


def _from_states(page: Page, facts: Facts, market: Market, states: list[tuple[str, Any]]) -> None:
    for name, data in states:
        if page.source == "encar" and isinstance(data, dict) and isinstance(data.get("cars"), dict):
            _from_encar(data["cars"], facts, name)
            continue
        found = _best_vehicle(data)
        if found:
            _from_vehicle_state(found, facts, market, name)
        _from_attribute_lists(data, facts, market, name)


def _best_vehicle(data: Any) -> tuple[str, dict[str, Any], tuple[dict[str, Any], ...]] | None:
    """The dict that describes one vehicle. Two equally good dicts of different vehicles mean a results list: none is used."""
    best: list[tuple[int, str, dict[str, Any], tuple[dict[str, Any], ...]]] = []
    for path, node, parents in _walk_json(data, skip=_STATE_SKIP):
        if len(node) < 3:
            continue
        keys = {_flat_key(key) for key, value in node.items() if value not in (None, "", [], {}, 0)}
        hits = {name for name, aliases in _STATE_KEYS.items() if keys & set(aliases)}
        if not ("make" in hits and "model" in hits or "vin" in hits) or len(hits) < 3:
            continue
        best.append((len(hits), path, node, parents))
        if len(best) > 400:
            break
    if not best:
        return None
    in_list = [item for item in best if re.search(r"\[\d+\]", item[1])]
    single = [item for item in best if not re.search(r"\[\d+\]", item[1])]
    if single:
        _, path, node, parents = max(single, key=lambda item: item[0])
        return path, node, parents
    if len(in_list) == 1:
        return in_list[0][1:]
    return None


def _from_vehicle_state(
    found: tuple[str, dict[str, Any], tuple[dict[str, Any], ...]], facts: Facts, market: Market, state: str
) -> None:
    path, node, parents = found
    flat = {_flat_key(key): value for key, value in node.items()}
    where = f"{state}.{path}" if path else state
    trust = 0.93

    def candidates(name: str) -> Iterator[tuple[str, Any]]:
        for alias in _STATE_KEYS[name]:
            value = _plain(flat.get(alias), "formatted") if alias in {"fuelcategory", "primaryfuel"} else _plain(flat.get(alias))
            if value not in (None, "", 0):
                yield alias, value

    for alias, value in candidates("make"):
        if facts.put("make", canonical_make(value) if isinstance(value, str) else None, f"{where}.{alias} = {value}", trust):
            break
    for alias, value in candidates("model"):
        if facts.put("model", _tidy_model(str(value)), f"{where}.{alias} = {value}", trust):
            break
    for name, parser in (
        ("year", lambda text, _key: (parse_month_year(text) or (None,))[0]),
        ("first_registration", lambda text, _key: _iso_month(parse_month_year(text))),
        ("fuel", lambda text, _key: parse_fuel(text)),
        ("transmission", lambda text, _key: parse_transmission(text)),
        ("vin", lambda text, _key: parse_vin(text)),
        ("engine_cc", lambda text, _key: parse_engine_cc(text, bare=True)),
        ("power_kw", _state_power(market)),
    ):
        for alias, value in candidates(name):
            if facts.put(name, parser(str(value), alias), f"{where}.{alias} = {value}", trust):
                break
    odometer = str(_plain(flat.get("ord")) or "")
    for alias, value in candidates("mileage"):
        text = str(value)
        if isinstance(value, (int, float)):
            if "km" not in alias and not alias.startswith("kilomet"):
                # The visible text usually names the unit; this value is used only when it does not.
                facts.pending_mileage = facts.pending_mileage or (f"{text} {odometer}".strip(), f"{where}.{alias}")
                continue
            text += " km"
        if _put_mileage(facts, f"{text} {odometer}".strip(), f"{where}.{alias}", market, trust):
            break
    for alias, value in candidates("damage"):
        text = clean_text(value)[:80]
        if text and not _NO_DAMAGE.match(text):
            facts.put("damage", text, f"{where}.{alias}", trust)
    if flat.get("hadaccident") is True:
        facts.put("damage", "отбелязана катастрофа", f"{where}.hadAccident = true", trust)
    for owner, label in ((node, where), *((parent, f"{state} (родител)") for parent in parents[:2])):
        _state_prices(owner, facts, market, label)
        for key, value in owner.items():
            low = _flat_key(key)
            if low == "seller" and isinstance(value, dict):
                facts.put("seller_type", parse_seller_type(value.get("type") or value.get("sellerType")), f"{label}.seller.type", trust)
            elif low == "location" and isinstance(value, dict):
                code = str(value.get("countryCode") or "").upper()
                town = _clean_place(value.get("city") or value.get("cityName") or value.get("town"))
                if re.fullmatch(r"[A-Z]{2}", code):
                    facts.put("country", code, f"{label}.location.countryCode", trust)
                facts.put("location", town, f"{label}.location = {town}", trust)


def _state_power(market: Market) -> Any:
    def parse(text: str, key: str) -> int | None:
        if re.search(r"[A-Za-zА-Яа-я]", text):
            return parse_power_kw(text, us=market.us)
        unit = "kW" if "kw" in key else "PS" if re.search(r"hp|horse", key) else ""
        return parse_power_kw(f"{text} {unit}", us=market.us) if unit else None

    return parse


def _state_prices(owner: dict[str, Any], facts: Facts, market: Market, where: str, depth: int = 0) -> None:
    flat = [(key, _flat_key(key), value) for key, value in owner.items()]
    currency = next(
        (str(_plain(value)) for _, low, value in flat if low in {"currency", "pricecurrency", "currencycode", "currencyiso", "currencyisocode"} and _plain(value)),
        None,
    )
    texts = [value for _, low, value in flat if isinstance(value, str) and "price" in low]
    if not currency:
        written = [item for text in texts[:6] for item in parse_money(text[:80], dollar=market.dollar)]
        currency = written[0]["currency"] if written else None
    deductible = next((value for _, low, value in flat if low in {"taxdeductible", "vatdeductible", "vatreclaimable"} and isinstance(value, bool)), None)
    if deductible:
        facts.put("vat_note", "ДДС може да се приспадне (MwSt. ausweisbar)", f"{where}.taxDeductible = true", 0.93)
    elif deductible is False:
        # AutoScout24 prints "MwSt. ausweisbar" as a footnote on every page.
        facts.vat_text_unreliable = True
    for key, low, value in flat:
        net = parse_number(value) if low in _STATE_NET_KEYS and isinstance(value, (str, int, float)) else None
        if net:
            facts.nets.append((net, (currency or "").upper() or None))
        kind = _STATE_PRICE_KEYS.get(low)
        if kind is None and depth and low in {"amount", "value", "raw", "grossamount"}:
            kind = "price"
        if kind and not isinstance(value, (dict, list, bool)) and value not in (None, ""):
            money = parse_money(value, dollar=market.dollar) if isinstance(value, str) else []
            if money:
                facts.add_price(money[0]["amount"], money[0]["currency"], kind, f"{where}.{key} = {value}", 0.93)
            elif parse_number(value) and (currency or low != "price"):
                facts.add_price(value, currency, kind, f"{where}.{key} = {value}", 0.93)
        elif isinstance(value, dict) and low in _STATE_PRICE_NESTS and depth < 3:
            _state_prices(value, facts, market, f"{where}.{key}", depth + 1)


def _from_attribute_lists(data: Any, facts: Facts, market: Market, state: str) -> None:
    """mobile.de and OLX style [{"label"/"name": .., "value": ..}] lists. A single list with several car labels is needed."""
    checked = 0
    for path, node, _ in _walk_json(data, skip=_STATE_SKIP):
        for key, value in node.items():
            if _flat_key(key) not in {"attributes", "params", "properties", "specs", "specifications"} or not isinstance(value, list):
                continue
            pairs = [
                (str(item.get("label") or item.get("name") or ""), str(_plain(item.get("value")) or ""))
                for item in value[:120]
                if isinstance(item, dict)
            ]
            known = [(label, text) for label, text in pairs if text and _LABELS.get(_norm_label(label))]
            checked += 1
            if len({_norm_label(label) for label, _ in known}) >= 3:
                for label, text in known:
                    _apply_label(facts, label, text, market, f"{state}.{path}.{key}", 0.92)
                return
        if checked > 40:
            return


_KOREAN_REGIONS = {
    "서울": "Seoul", "경기": "Gyeonggi", "인천": "Incheon", "부산": "Busan", "대구": "Daegu", "대전": "Daejeon", "광주": "Gwangju",
    "울산": "Ulsan", "세종": "Sejong", "강원": "Gangwon", "충북": "Chungbuk", "충남": "Chungnam", "전북": "Jeonbuk", "전남": "Jeonnam",
    "경북": "Gyeongbuk", "경남": "Gyeongnam", "제주": "Jeju",
}


def _from_encar(cars: dict[str, Any], facts: Facts, state: str) -> None:
    """Encar: the price is in units of 10 000 won, and originPrice is the price of the new car."""
    base = cars.get("base")
    if not isinstance(base, dict):
        return

    def part(name: str) -> dict[str, Any]:
        value = base.get(name)
        return value if isinstance(value, dict) else {}

    category, advert, spec, contact = part("category"), part("advertisement"), part("spec"), part("contact")
    where = f"{state}.cars.base"
    trust = 0.97
    make = category.get("manufacturerEnglishName") or category.get("manufacturerName")
    facts.put("make", canonical_make(make), f"{where}.category.manufacturerEnglishName = {make}", trust)
    model = category.get("modelGroupEnglishName") or category.get("modelName") or category.get("modelGroupName")
    facts.put("model", _tidy_model(str(model or "")), f"{where}.category.modelGroupEnglishName = {model}", trust)
    registered = parse_month_year(category.get("yearMonth"))
    if registered:
        facts.put("year", registered[0], f"{where}.category.yearMonth = {category.get('yearMonth')}", trust)
        facts.put("first_registration", _iso_month(registered), f"{where}.category.yearMonth = {category.get('yearMonth')}", trust)
    form_year = parse_month_year(category.get("formYear"))
    if form_year:
        facts.put("year", form_year[0], f"{where}.category.formYear", trust)
        facts.put("model_year", form_year[0], f"{where}.category.formYear", trust)
    if parse_number(spec.get("mileage")) is not None:
        _put_mileage(facts, f"{spec['mileage']} km", f"{where}.spec.mileage", _market("https://encar.com", "encar"), trust)
    facts.put("fuel", parse_fuel(spec.get("fuelName")), f"{where}.spec.fuelName = {spec.get('fuelName')}", trust)
    facts.put("engine_cc", parse_engine_cc(spec.get("displacement"), bare=True), f"{where}.spec.displacement", trust)
    facts.put("transmission", parse_transmission(spec.get("transmissionName")), f"{where}.spec.transmissionName", trust)
    seller = str(contact.get("userType") or "").upper()
    facts.put("seller_type", {"DEALER": "dealer", "CLIENT": "private", "PERSONAL": "private"}.get(seller), f"{where}.contact.userType = {seller}", trust)
    region = clean_text(contact.get("address")).split(" ")[0]
    facts.put("location", _KOREAN_REGIONS.get(region[:2]), f"{where}.contact.address", 0.8)
    if str(advert.get("status") or "").upper() in {"SOLD", "DELETED", "END"}:
        facts.put("availability", "sold", f"{where}.advertisement.status = {advert.get('status')}", trust)
        facts.note("Обявата е отбелязана като продадена или свалена.")
    elif advert.get("status"):
        facts.put("availability", "available", f"{where}.advertisement.status = {advert.get('status')}", 0.8)
    flags = cars.get("detailFlags") if isinstance(cars.get("detailFlags"), dict) else {}
    if advert.get("leaseRentInfo") or str(flags.get("leaseRentType") or "NO_TYPE") != "NO_TYPE":
        facts.put("lease", True, f"{where}.advertisement.leaseRentInfo", trust)
        facts.note("Обявата е за поемане на лизинг или наем; посочената сума не е цената на автомобила.")
        return
    amount = parse_number(advert.get("price"))
    # 9999 is Encar's placeholder for "price on request".
    if amount and amount not in {9999.0, 99999.0}:
        facts.add_price(amount * 10_000, "KRW", "price", f"{where}.advertisement.price = {advert.get('price')} (по 10 000 KRW)", trust)


# --------------------------------------------------------------------------- labels

_LABEL_WORDS: dict[str, str] = {
    "price": "цена|продажна цена|крайна цена|цена с ддс|price|asking price|sale price|cash price|selling price|vehicle price|car price|fob price|"
    "current vehicle price|pay in full|our price|internet price|list price|preis|kaufpreis|verkaufspreis|barpreis|prix|prix de vente|prezzo|"
    "prezzo di vendita|prijs|vraagprijs|precio|가격|판매가|판매가격|차량가격|価格|車両価格|車両本体価格|本体価格",
    "current_bid": "current bid|high bid|highest bid|winning bid|текуща оферта|текущо наддаване|най-висока оферта|aktuelles gebot|höchstgebot|"
    "enchère actuelle|offerta attuale",
    "buy_now": "buy it now|buy it now price|buy now|buy now price|sofort kaufen|sofortkauf|sofort-kaufen-preis|sofortkaufpreis|купи сега|"
    "цена купи сега|achat immédiat|acquisto immediato",
    "start_price": "starting bid|start price|starting price|opening bid|minimum bid|startpreis|mindestgebot|начална цена|начална тръжна цена|mise à prix",
    "make": "марка|make|manufacturer|marke|hersteller|marque|marca|brand|merk|제조사|メーカー",
    "model": "модел|model|modell|modèle|modello|modelo|모델|車種|車名",
    "make_model": "марка и модел|марка/модел|make and model|make/model|make & model|marke und modell|marke, modell|marke/modell",
    "year": "година|година на производство|дата на производство|производство|модел година|year|model year|year of manufacture|manufacture year|"
    "manufacture year/month|year/month|month/year|baujahr|modelljahr|année|année modèle|anno|jaar|bouwjaar|año|연식|年式|vehicle year|registration",
    "first_registration": "първа регистрация|дата на първа регистрация|дата на регистрация|erstzulassung|datum der erstzulassung|inverkehrsetzung|"
    "1. inverkehrsetzung|ez|first registration|first reg|registration|registration date|registration year/month|date of first registration|"
    "mise en circulation|première immatriculation|première mise en circulation|date de première mise en circulation|1ère mise en circulation|"
    "immatricolazione|prima immatricolazione|anno di immatricolazione|eerste registratie|eerste inschrijving|최초등록일|초도등록일|初度登録|初度登録年月",
    "mileage": "пробег|изминати километри|километри|километраж|mileage|current mileage|odometer|odometer reading|kilometers|kilometres|kilometer|"
    "kilometerstand|km-stand|km stand|laufleistung|kilométrage|chilometraggio|kilometraje|tellerstand|주행거리|走行距離|走行",
    "fuel": "гориво|вид гориво|тип гориво|двигател|тип двигател|fuel|fuel type|kraftstoff|kraftstoffart|treibstoff|carburant|énergie|carburante|"
    "alimentazione|brandstof|combustible|연료|燃料|engine|engine type|motor",
    "transmission": "скоростна кутия|скорости|трансмисия|предавателна кутия|transmission|trans|transmission type|gearbox|getriebe|getriebeart|"
    "boîte|boîte de vitesse|boîte de vitesses|cambio|tipo di cambio|transmissie|변속기|미션|ミッション|シフト",
    "power_kw": "мощност|power|engine power|leistung|puissance|potenza|vermogen|potencia|horsepower|마력|최고출력",
    "engine_cc": "кубатура|работен обем|обем на двигателя|engine size|engine capacity|engine|engine type|displacement|hubraum|cylindrée|cilindrata|"
    "cilinderinhoud|cilindrada|배기량|排気量|двигател",
    "vin": "vin|vin номер|vin number|vin код|vin code|номер на рама|рама|шаси|fin|fahrgestellnummer|fahrzeug-identnr|fahrzeug-identifizierungsnummer|"
    "chassis no|chassis number|chassis|numéro de série|telaio|차대번호|車台番号",
    "loss": "loss|loss type|type of loss",
    "damage": "primary damage|damage|damage type|щети|щета|повреди|повреда|unfallschaden|schäden|schaden|dommages|danni|repaired|"
    "repair history|accident history|accidents|修復歴|사고유무|사고이력",
    "damage_extra": "secondary damage|вторична щета|втора щета",
    "location": "location|местоположение|регион|област|населено място|град|намира се в|локация|standort|fahrzeugstandort|lieu|luogo|località|"
    "locatie|ubicación|지역|所在地|sale location|selling branch|yard|yard name|vehicle location|stock location|item location",
    "seller_type": "seller|seller type|продавач|вид продавач|тип продавач|предлагана от|anbieter|verkäufer|vendeur|venditore|verkoper|판매자",
    "condition": "fahrzeugzustand|condition|vehicle condition|състояние|zustand|état|condizioni del veicolo|title code|title/sale doc|title type|"
    "title/state|sale document|highlights",
}


def _norm_label(value: str) -> str:
    text = re.sub(r"\s*[(\[][^)\]]{0,24}[)\]]\s*$", "", clean_text(value).casefold())
    return re.sub(r"\s*/\s*", "/", text).strip(" :.*•-–—#№\t")


_LABELS: dict[str, tuple[str, ...]] = {}
for _field, _words in _LABEL_WORDS.items():
    for _word in _words.split("|"):
        _key = _norm_label(_word)
        _LABELS[_key] = (*_LABELS.get(_key, ()), _field)

_PRICE_FIELDS = {"price", "current_bid", "buy_now", "start_price"}
_PREFIX_FIELDS = {*_PRICE_FIELDS, "mileage", "year", "first_registration", "fuel", "transmission", "power_kw", "engine_cc", "vin"}
# The first entry of a search form list, not a value.
_PLACEHOLDER = re.compile(r"(?i)(?:select|choose|избери\w*|без значение|beliebig|전체|선택)\b|(?:any|all|всички|alle|tous|toutes|tutt[ei])(?:\s+\S+)?$")
_NO_PRICE = re.compile(r"(?i)по договаряне|не е обявена|при запитване|\bask\b|on request|call for|auf anfrage|sur demande|su richiesta|상담|応談")


def _apply_label(facts: Facts, label: str, value: str, market: Market, where: str, trust: float, *, only: set[str] | None = None) -> bool:
    """Put a labelled value into the matching field, when it really reads as such a value."""
    text = clean_text(value)[:200]
    if not text or text in {"-", "–", "—"} or _PLACEHOLDER.match(text):
        return False
    evidence = f"{where}: {clean_text(label)[:40]} → {text[:80]}"
    done = False
    for name in _LABELS.get(_norm_label(label), ()):
        if only is not None and name not in only:
            continue
        if name in _PRICE_FIELDS:
            done |= _labelled_price(facts, name, text, market, evidence, trust)
        elif name == "mileage":
            done |= _put_mileage(facts, text, f"{where}: {clean_text(label)[:40]}", market, trust)
        elif name in {"year", "first_registration"}:
            date = parse_month_year(text[:40])
            if date and name == "year":
                done |= facts.put("year", date[0], evidence, trust)
            elif date:
                done |= facts.put("first_registration", _iso_month(date), evidence, trust)
        elif name == "fuel":
            done |= facts.put("fuel", parse_fuel(text[:60]), evidence, trust)
        elif name == "transmission":
            done |= facts.put("transmission", parse_transmission(text[:50]), evidence, trust)
        elif name == "power_kw":
            done |= facts.put("power_kw", parse_power_kw(text, us=market.us), evidence, trust)
        elif name == "engine_cc":
            specific = _norm_label(label) not in {"engine", "engine type", "двигател", "motor"}
            done |= facts.put("engine_cc", parse_engine_cc(text[:50], bare=specific), evidence, trust)
        elif name == "vin":
            vin = parse_vin(text)
            if vin is None and re.search(r"[A-Z0-9]{4,}[*•xX]{3,}", text):
                facts.note("Номерът на рамата (VIN) е скрит на страницата.")
            done |= facts.put("vin", vin, evidence, trust)
        elif name in {"make", "make_model"}:
            make, model, _ = split_make_model(text[:80])
            if make is None and name == "make" and len(text) <= 30 and re.fullmatch(r"[^\W\d_][\w .&-]*", text) and _norm_label(text) not in _LABELS:
                make = text
            done |= facts.put("make", make, evidence, trust)
            if name == "make_model":
                done |= facts.put("model", model, evidence, trust)
        elif name == "model":
            if len(text) <= 50 and _norm_label(text) not in _LABELS and not re.search(r"[:€$]", text):
                make, model, _ = split_make_model(text)
                done |= facts.put("model", model if make else _tidy_model(text), evidence, trust)
        elif name == "loss":
            if not _NO_DAMAGE.match(text) and _norm_label(text) not in _LABELS:
                facts.pending_damage = facts.pending_damage or (text[:80], evidence)
        elif name in {"damage", "damage_extra"}:
            done |= _labelled_damage(facts, name, text, evidence, trust)
        elif name == "condition":
            if len(text) <= 80 and _norm_label(text) not in _LABELS:
                done |= facts.put("condition", text, evidence, trust)
                damaged = _DAMAGED_WORDS.search(text)
                if damaged and not re.search(r"(?i)unfallfrei|\bнеударен", text):
                    facts.pending_damage = facts.pending_damage or (text, evidence)
        elif name == "seller_type":
            done |= facts.put("seller_type", parse_seller_type(text), evidence, trust)
        elif name == "location":
            place = _clean_place(text)
            place = _KOREAN_REGIONS.get(place[:2], place) if place else None
            if place and _norm_label(place) not in _LABELS and not _NUMBER.fullmatch(place):
                done |= facts.put("location", place, evidence, trust)
    return done


def _labelled_price(facts: Facts, kind: str, text: str, market: Market, evidence: str, trust: float) -> bool:
    money = [item for item in parse_money(text[:80], dollar=market.dollar) if item["context"] is None]
    if money:
        item = choose_money(money) or money[0]
        before = len(facts.prices)
        facts.add_price(item["amount"], item["currency"], kind if item["kind"] in {"unknown", "price"} else item["kind"], evidence, trust)
        return len(facts.prices) > before
    if _NO_PRICE.search(text):
        facts.price_withheld = True
        facts.note("Цената не е обявена на страницата.")
        return False
    if re.fullmatch(r"[\d.,' ]{3,16}(?:[.,]?[-–—]{1,2})?", text):
        number = parse_number(text)
        if number and number >= 100:
            before = len(facts.prices)
            facts.add_price(number, None, kind, evidence, trust - 0.2)
            return len(facts.prices) > before
    return False


def _labelled_damage(facts: Facts, name: str, text: str, evidence: str, trust: float) -> bool:
    value = text[:80].strip(" .,")
    if _norm_label(value) in _LABELS or not re.search(r"[^\W\d_]{2,}", value):
        return False
    if _NO_DAMAGE.match(value):
        facts.put("condition", value, evidence, trust)
        return False
    if name == "damage_extra":
        known = facts.values.get("damage")
        if known and value.casefold() not in str(known).casefold():
            facts.values["damage"] = f"{known}; {value}"
        return False
    return facts.put("damage", value, evidence, trust)


def _from_labels(segments: list[str], facts: Facts, market: Market, where: str, trust: float) -> None:
    colons = 0
    for index, segment in enumerate(segments):
        length = len(segment)
        if length <= 60:
            key = _norm_label(segment)
            if key in _LABELS:
                value = _next_value(segments, index, key)
                if not value and index + 2 < len(segments):
                    # BE FORWARD: "Registration" + "Year/month" + "2016/12".
                    joined = f"{segment} {segments[index + 1]}"
                    if _norm_label(joined) in _LABELS:
                        _apply_label(facts, joined, segments[index + 2], market, where, trust)
                        continue
                if value:
                    following = segments[index + 2] if index + 2 < len(segments) else ""
                    if "mileage" in _LABELS[key] and _ODOMETER_INVALID.search(following[:40]):
                        value = f"{value} {following[:40]}"
                    _apply_label(facts, segment, value, market, where, trust)
                continue
        if (":" in segment or "：" in segment) and colons < 5000:
            colons += _colon_pairs(segments, index, segment, facts, market, where, trust - 0.03)
        if length <= 90:
            words = segment.split(" ")
            for count in range(min(4, len(words) - 1), 0, -1):
                label = " ".join(words[:count])
                if _norm_label(label) in _LABELS:
                    _apply_label(facts, label, " ".join(words[count:]), market, where, trust - 0.08, only=_PREFIX_FIELDS)
                    break


def _next_value(segments: list[str], index: int, key: str) -> str:
    for offset in range(1, 4):
        if index + offset >= len(segments):
            return ""
        value = segments[index + offset]
        low = _norm_label(value)
        # Auto Trader repeats the label for screen readers; icons come as single characters.
        if low == key or len(value) <= 1 and not value.isdigit():
            continue
        return "" if low in _LABELS and not re.search(r"\d", value) else value
    return ""


def _colon_pairs(segments: list[str], index: int, segment: str, facts: Facts, market: Market, where: str, trust: float) -> int:
    marks: list[tuple[int, int, str]] = []
    count = 0
    for match in re.finditer(r"\s?[:：]\s*", segment[:20_000]):
        count += 1
        words = re.split(r"[\s,;|(•]+", segment[max(0, match.start() - 48):match.start()].strip())
        for size in range(min(5, len(words)), 0, -1):
            label = " ".join(words[-size:])
            if _norm_label(label) in _LABELS:
                marks.append((match.start() - len(label), match.end(), label))
                break
        if len(marks) >= 200:
            break
    for position, (_, end, label) in enumerate(marks):
        stop = marks[position + 1][0] if position + 1 < len(marks) else end + 90
        value = segment[end:max(end, min(stop, end + 90))].strip(" ,;")
        value = re.split(r"\s[|•]\s|;\s", value)[0]
        if not value and end >= len(segment) - 1:
            value = _next_value(segments, index, _norm_label(label))
        elif _LABELS[_norm_label(label)][0] in {"location", "make", "model", "damage", "condition", "seller_type"}:
            value = re.split(r",\s|\s-\s", value)[0]
        _apply_label(facts, label, value, market, where, trust)
    return count


# --------------------------------------------------------------------------- titles, meta tags and loose text


def year_from_title(text: str) -> int | None:
    """Year next to the vehicle name in a title. Copyright lines, model names such as Peugeot 2008 and dates do not count."""
    text = clean_text(text)[:300]
    make, _, span = split_make_model(text)
    found: list[tuple[int, int, bool]] = []
    for match in _YEAR_WORD.finditer(text):
        year = int(match.group(1))
        before = text[max(0, match.start() - 14):match.start()]
        if not _valid_year(year) or re.search(r"(?i)(?:©|copyright|\bid:?|№|since|from|до|над|от)\s*$|[€$£¥]\s?$", before):
            continue
        in_name = make is not None and span[0] < match.start() < span[1]
        if in_name and make in {"Peugeot", "BMW", "Mazda"} and re.search(rf"(?i)(?:{re.escape(make)}|пежо)\s$", before):
            continue
        marked = bool(re.match(r"\s?(?:г\.|г\b|год|година|vnt)", text[match.end():match.end() + 8]))
        distance = 0 if in_name else min(abs(match.start() - span[1]), abs(span[0] - match.end())) if make else 50
        found.append((year, distance, marked))
    if not found:
        return None
    if len({year for year, _, _ in found}) > 1:
        found.sort(key=lambda item: (not item[2], item[1]))
        if found[0][1:] == found[1][1:]:
            return None
    return found[0][0]


def _titles(page: Page) -> list[tuple[str, str]]:
    values = [
        ("og:title", clean_text(page.metas.get("og:title"))),
        ("title", page.title),
        *(("h1", heading) for heading in page.headings[:2]),
        ("twitter:title", clean_text(page.metas.get("twitter:title"))),
    ]
    return [(name, value[:300]) for name, value in values if value]


def _from_titles(page: Page, facts: Facts, market: Market) -> None:
    best: tuple[str, str, str | None] | None = None
    for name, value in _titles(page):
        make, model, _ = split_make_model(value)
        if make and (best is None or model and not best[2]):
            best = (f"{name}: {value[:80]}", make, model)
    if best and facts.values.get("make") in (None, best[1]):
        facts.put("make", best[1], best[0], 0.85)
        facts.put("model", best[2], best[0], 0.75)
    for name, value in _titles(page):
        evidence = f"{name}: {value[:80]}"
        facts.put("year", year_from_title(value), evidence, 0.8)
        distances = find_distances(value)
        if len({item.km for item in distances}) == 1:
            _put_mileage(facts, value[distances[0].start:distances[0].end], evidence, market, 0.8)
        facts.put("fuel", parse_fuel(value), evidence, 0.7)
        facts.put("power_kw", parse_power_kw(value, us=market.us), evidence, 0.7)
        damaged = _DAMAGED_WORDS.search(value)
        if damaged and not re.search(r"(?i)unfallfrei|\bнеударен", value):
            facts.put("damage", damaged.group(0), evidence, 0.7)


def _title_money(page: Page, facts: Facts, market: Market, *, auction: bool) -> None:
    for name, value in _titles(page):
        for item in parse_money(value, dollar=market.dollar):
            if item["context"] is None and item["amount"] >= 100:
                kind = item["kind"] if item["kind"] != "unknown" or auction else "price"
                facts.add_price(item["amount"], item["currency"], kind, f"{name}: {item['raw']}", 0.78)


def _from_meta(page: Page, facts: Facts, market: Market, *, auction: bool) -> None:
    metas = page.metas
    kind = "unknown" if auction else "price"
    for prefix in ("product:price", "og:price", "product:sale_price"):
        amount = metas.get(f"{prefix}:amount")
        if amount:
            facts.add_price(amount, metas.get(f"{prefix}:currency"), kind, f"meta {prefix}:amount = {amount}", 0.9)
    props: dict[str, str] = {}
    for name, value in page.itemprops:
        props.setdefault(name, value)
    repeated = sum(1 for name, _ in page.itemprops if name == "price")
    if props.get("price") and repeated <= 2:
        facts.add_price(props["price"], props.get("pricecurrency"), kind, f"itemprop price = {props['price']}", 0.88)
    if repeated <= 2:
        make = canonical_make(props.get("manufacturer") or props.get("brand"))
        facts.put("make", make, "itemprop brand", 0.85)
        facts.put("model", _tidy_model(props.get("model", "")), "itemprop model", 0.85)
        date = parse_month_year(props.get("productiondate") or props.get("vehiclemodeldate") or props.get("releasedate"))
        facts.put("year", date[0] if date else None, "itemprop productionDate", 0.85)
        if props.get("mileagefromodometer"):
            _put_mileage(facts, props["mileagefromodometer"], "itemprop mileageFromOdometer", market, 0.85)
        facts.put("fuel", parse_fuel(props.get("fueltype")), "itemprop fuelType", 0.85)
        facts.put("vin", parse_vin(props.get("vehicleidentificationnumber")), "itemprop vehicleIdentificationNumber", 0.85)
    for name in ("og:description", "description"):
        value = metas.get(name)
        if not value:
            continue
        lines = [clean_text(line) for line in value.splitlines() if line.strip()][:40]
        _from_labels(lines, facts, market, f"meta {name}", 0.8)
        facts.add_money(parse_money("\n".join(lines), dollar=market.dollar), f"meta {name}", 0.65, only_known=True)
        distances = find_distances(" | ".join(lines))
        if len({item.km for item in distances}) == 1:
            _put_mileage(facts, clean_text(" | ".join(lines))[distances[0].start:distances[0].end], f"meta {name}", market, 0.65)


def _from_url(page: Page, facts: Facts) -> None:
    """Copart and DubiCars put "2022-ram-1500-classic" in the address; used only when the page itself is silent."""
    path = unquote(_path_query(page.url).split("?")[0]).lower()
    match = re.search(r"(?:/|\b(?:used|salvage|clean-title)-)((?:19|20)\d{2})-([a-z][a-z0-9-]{3,80})", path)
    if not match or not _valid_year(int(match.group(1))):
        return
    words = match.group(2).replace("-", " ")
    make, model, _ = split_make_model(words.title())
    if make and facts.values.get("make") in (None, make):
        facts.put("year", int(match.group(1)), f"адрес на страницата: {match.group(0)}", 0.6)
        facts.put("make", make, f"адрес на страницата: {match.group(0)}", 0.6)
        facts.put("model", model, f"адрес на страницата: {match.group(0)}", 0.5)


def _from_loose_text(page: Page, facts: Facts, market: Market) -> None:
    """Last resort: unlabelled text near the heading, and only when it is unambiguous."""
    windows = [page.advert[:40], page.advert[:140]]
    for window in windows:
        text = "\n".join(window)
        distances = [item for item in find_distances(text) if item.km >= 100]
        if len({item.km for item in distances}) == 1:
            first = distances[0]
            _put_mileage(facts, text[first.start:first.end], "свободен текст", market, 0.5)
        # "Газ/Бензин" or "Дизел" as an element of its own says more than a word inside a sentence.
        fuels = {parse_fuel(segment) for segment in window if len(segment) <= 25 and not re.search(r"\d{3}", segment)} - {None}
        fuels = fuels or {name for name, pattern in _FUEL_WORDS if pattern.search(text)}
        if len(fuels) == 1 and "electric" not in fuels:
            facts.put("fuel", next(iter(fuels)), "свободен текст", 0.45)
        powers = {parse_power_kw(segment, us=market.us) for segment in window if len(segment) <= 60} - {None}
        if len(powers) == 1:
            facts.put("power_kw", next(iter(powers)), "свободен текст", 0.5)
        if "make" not in facts.values:
            makes = {}
            for segment in window:
                make, model, span = split_make_model(segment) if len(segment) <= 160 else (None, None, (0, 0))
                if make and make not in _WEAK_MAKES:
                    makes.setdefault(make, (model, segment, span))
            if len(makes) == 1:
                make, (model, segment, _) = next(iter(makes.items()))
                facts.put("make", make, f"свободен текст: {segment[:80]}", 0.5)
                facts.put("model", model, f"свободен текст: {segment[:80]}", 0.45)
                facts.put("year", year_from_title(segment), f"свободен текст: {segment[:80]}", 0.5)
    for segment in page.advert[:300]:
        hit = _DAMAGED_WORDS.search(segment[:4000])
        if hit and not _NOT_DAMAGED.search(segment[max(0, hit.start() - 30):hit.start()]):
            facts.put("damage", clean_text(hit.group(0)), f"текст: {segment[max(0, hit.start() - 40):hit.end() + 40]}", 0.5)
            break
    vins = {vin for vin in (parse_vin(segment) for segment in page.segments[:min(6000, page.advert_end)] if len(segment) >= 17) if vin}
    if len(vins) == 1:
        facts.put("vin", next(iter(vins)), "свободен текст", 0.6)
    near = page.advert[:200]
    for segment in [*near, clean_text(page.metas.get("description"))]:
        note = _VAT_NOTES.search(segment[:2000])
        if note and not (facts.vat_text_unreliable and re.search(r"(?i)ausweisbar|d[ée]ductible|deducibile|r[ée]cup|verrekenbaar|esposta", note.group(0))):
            facts.put("vat_note", clean_text(note.group(0)), f"текст: {segment[max(0, note.start() - 20):note.end() + 20]}", 0.8)
            break
    if "seller_type" not in facts.values:
        for segment in near:
            if re.fullmatch(r"(?i)privatanbieter|von privat|частно лице|private seller|particulier|privato", segment):
                facts.put("seller_type", "private", f"текст: {segment}", 0.7)
                break


def _loose_prices(page: Page, facts: Facts, market: Market, *, auction: bool) -> None:
    for block in page.price_blocks if not any(price["trust"] >= 0.78 for price in facts.prices) else ():
        items = parse_money(block, dollar=market.dollar)
        usable = [item for item in items if item["context"] is None]
        if usable:
            item = choose_money(usable) or usable[0]
            kind = "price" if item["kind"] == "unknown" and not auction else item["kind"]
            facts.add_price(item["amount"], item["currency"], kind, f"поле за цена: {block[:60]}", 0.7)
    if any(price["trust"] >= 0.6 for price in facts.prices):
        return
    segments = page.advert[:140]
    items = [item for item in parse_money("\n".join(segments), dollar=market.dollar) if item["context"] is None and item["amount"] >= 50]
    known = [item for item in items if item["kind"] != "unknown"]
    chosen = known or items
    if not chosen:
        return
    if len({(item["amount"], item["currency"]) for item in chosen}) > 1:
        facts.note("На страницата има няколко суми без ясен етикет; проверете коя е цената.")
        chosen = chosen[:1]
    for item in chosen[:1]:
        facts.add_price(item["amount"], item["currency"], item["kind"], f"свободен текст: {item['raw']}", 0.5 if known else 0.4)


def _ricardo_amounts(page: Page, facts: Facts) -> None:
    """Ricardo writes "10'500.00 (0 Gebote)" and "11'000.00 Sofort kaufen" without the currency."""
    for segment, following in zip(page.advert, [*page.advert[1:], ""], strict=True):
        match = re.search(r"(?<!\d)(\d{1,3}(?:'\d{3})*\.\d{2})(?!\d)\s*(.{0,40})", segment)
        if not match:
            continue
        tail = f"{match.group(2)} {following[:30]}"
        kind = "current_bid" if re.match(r"\W*\d*\s*(?:gebot|offre|offert)", tail, re.IGNORECASE) else "buy_now" if re.match(r"(?i)\W*(?:sofort|achat|acquist)", tail) else None
        if kind:
            facts.add_price(match.group(1), "CHF", kind, f"текст: {segment[:40]} {following[:30]}", 0.8)


def _choose_price(facts: Facts, market: Market) -> dict[str, Any] | None:
    pool = [price for price in facts.prices if price["amount"] >= 1]
    if not pool:
        return None
    top = max(price["trust"] for price in pool)
    tier = [price for price in pool if price["trust"] >= (0.9 if top >= 0.9 else 0.6 if top >= 0.6 else 0)]
    order = ("price", "buy_now", "current_bid", "start_price", "unknown")
    tier.sort(key=lambda price: (order.index(price["kind"]), price["currency"] is None, price["currency"] == "BGN" and any(p["currency"] == "EUR" for p in tier)))
    chosen = dict(tier[0])
    if chosen["currency"] is None and market.currency:
        chosen["currency"] = market.currency
        chosen["trust"] -= 0.15
        facts.note(f"Валутата не е написана до цената; приета е {market.currency} като за този сайт.")
    return chosen


def _net_price(page: Page, facts: Facts, price: dict[str, Any] | None, market: Market) -> float | None:
    """The price without the seller's VAT, when the page shows both and they fit a real VAT rate."""
    if not price:
        return None
    texts = "\n".join([*page.price_blocks[:20], *page.advert[:140]])
    facts.nets += [(item["amount"], item["currency"]) for item in parse_money(texts, dollar=market.dollar) if item["context"] == "net"]
    return next(
        (net for net, code in facts.nets if net > 0 and code in {None, price["currency"]} and 1.05 <= price["amount"] / net <= 1.28),
        None,
    )


# --------------------------------------------------------------------------- walls and result pages

_WALL_TITLES = re.compile(
    r"(?i)^just a moment|attention required|access denied|zugriff verweigert|security check|captcha|are you (?:a )?(?:human|robot)"
    r"|robot check|pardon our interruption|403 forbidden|request blocked|проверка дали сте човек|момент(?:,| )\s?моля"
)
_WALL_TEXT = re.compile(
    r"(?i)request unsuccessful\. incapsula|sorry, you have been blocked|enable javascript and cookies to continue|checking your browser"
    r"|you are not a robot|you are human|verify(?:ing)? you are|completing the captcha|access denied|zugriff verweigert"
    r"|unusual traffic|press & hold|потвърдете, че сте човек|не сте робот|bitte bestätigen sie, dass sie|достъпът е отказан"
)
_WALL_SOURCE = ("_cf_chl_opt", "captcha-delivery.com", "px-captcha", "_Incapsula_Resource", "cf-error-details")


def _looks_blocked(page: Page, *, has_vehicle: bool) -> str | None:
    """Reason when the page is a bot wall or carries nothing to read. Normal pages also load captcha scripts, so one word is not enough."""
    size = sum(len(segment) for segment in page.segments)
    if has_vehicle:
        return None
    if "_cf_chl_opt" in page.raw:
        return "проверка на Cloudflare"
    if size < 6000 and _WALL_TITLES.search(page.title):
        return f"заглавие: {page.title[:80]}"
    if size < 3000:
        phrase = _WALL_TEXT.search(" ".join(page.segments))
        if phrase:
            return f"текст: {phrase.group(0)}"
        if size < 400 and any(marker in page.raw for marker in _WALL_SOURCE):
            return "страница за защита без съдържание"
    if size < 10 and not page.title and not page.json_ld and not page.metas.get("og:title"):
        return "празна страница"
    return None


# --------------------------------------------------------------------------- public parser


def parse_listing_html(url: str, html: str | bytes) -> dict[str, Any]:
    """Fields of one vehicle advert. A field that is not on the page is None and is named in `missing`."""
    source = detect_listing_source(url)
    page = read_page(url, html, source)
    market = _market(url, source)
    auction = bool(source and PLATFORMS[source].auction)
    facts = Facts()
    _guarded(_from_json_ld, page, facts, market)
    blocked = _looks_blocked(page, has_vehicle=bool(facts.values.get("make") or facts.prices))
    if blocked:
        return _result(url, page, Facts(), market, "blocked", {"blocked": blocked})
    if not facts.prices and not is_listing_url(url) and len(_listing_links(page, 6)) >= 5:
        empty = Facts()
        empty.note("Страницата е списък с обяви, а не една обява; отворете конкретна обява.")
        return _result(url, page, empty, market, "results", {})
    _guarded(_from_states, page, facts, market, _embedded_states(page))
    _from_meta(page, facts, market, auction=auction)
    _from_titles(page, facts, market)
    advert, before = page.advert, len(facts.values)
    _from_labels(advert, facts, market, "етикет", 0.82)
    if len(facts.values) - before < 2:
        # Some layouts keep the data table above the heading. Cards of other cars stay out of it.
        _from_labels(page.segments[:min(page.heading_index, MAX_ADVERT_SEGMENTS)], facts, market, "етикет", 0.7)
    if facts.pending_mileage:
        _put_mileage(facts, facts.pending_mileage[0], facts.pending_mileage[1], market, 0.8)
    if facts.pending_damage:
        # A salvage title or "Loss: Collision" is used only when the damage itself is not named.
        facts.put("damage", facts.pending_damage[0], facts.pending_damage[1], 0.75)
    if source == "ricardo.ch":
        _ricardo_amounts(page, facts)
    if not facts.values.get("lease") and not facts.price_withheld:
        if not any(price["trust"] >= 0.8 for price in facts.prices):
            _title_money(page, facts, market, auction=auction)
        _loose_prices(page, facts, market, auction=auction)
    _from_loose_text(page, facts, market)
    _from_url(page, facts)
    values = facts.values
    # On an unknown site a price and a year alone do not make a car.
    is_car = "make" in values or bool(source and facts.prices) or "mileage" in values and bool(facts.prices or "year" in values)
    if not is_car:
        empty = Facts()
        empty.notes = facts.notes
        empty.note("На страницата не е открита автомобилна обява.")
        return _result(url, page, empty, market, "unknown", {})
    return _result(url, page, facts, market, "listing", {})


def _guarded(step: Any, *args: Any) -> None:
    """Embedded JSON has any shape its author wanted; a surprise there must not lose the rest of the page."""
    try:
        step(*args)
    except (TypeError, ValueError, KeyError, AttributeError, IndexError, RecursionError, OverflowError):
        logger.debug("unreadable structured data on %s", _host(args[0].url), exc_info=True)


def _result(url: str, page: Page, facts: Facts, market: Market, page_type: str, extra: dict[str, str]) -> dict[str, Any]:
    values = facts.values
    price = _choose_price(facts, market) if not values.get("lease") else None
    if price:
        facts.put("price", price["amount"], price["evidence"], price["trust"])
        facts.put("currency", price["currency"], price["evidence"], price["trust"])
    if values.get("first_registration") and "year" not in values:
        facts.put("year", int(values["first_registration"][:4]), facts.evidence["first_registration"], facts.trust["first_registration"])
    country, origin = _country_and_origin(url, facts, market)
    auction = bool(page.source and PLATFORMS[page.source].auction)
    kept = [item for item in facts.prices if price and (item["trust"] >= min(0.9, price["trust"]) or auction and item["kind"] not in {"price", "unknown"})]
    found = [name for name in CAR_FIELDS if values.get(name) is not None]
    confidence = sum(_WEIGHTS[name] * facts.trust[name] for name in _WEIGHTS if name in values) / sum(_WEIGHTS.values())
    blocked = page_type == "blocked"
    return {
        "ok": True,
        "url": url,
        "source": page.source or "unknown",
        "make": values.get("make"),
        "model": values.get("model"),
        "year": values.get("year"),
        "price": values.get("price"),
        "currency": values.get("currency"),
        "country": country,
        "mileage": values.get("mileage"),
        "fuel": values.get("fuel"),
        "damage": values.get("damage"),
        "title": None if blocked else page.title or (page.headings[0] if page.headings else ""),
        "price_kind": price["kind"] if price else None,
        "price_net": _net_price(page, facts, price, market),
        "prices": [{"amount": item["amount"], "currency": item["currency"], "kind": item["kind"]} for item in kept[:8]],
        "first_registration": values.get("first_registration"),
        "mileage_original": values.get("mileage_original"),
        "mileage_unit_original": values.get("mileage_unit_original"),
        "power_kw": values.get("power_kw"),
        "transmission": values.get("transmission"),
        "vin": values.get("vin"),
        "engine_cc": values.get("engine_cc"),
        "seller_type": values.get("seller_type"),
        "vat_note": values.get("vat_note"),
        "location": values.get("location"),
        "condition": values.get("condition"),
        "availability": values.get("availability"),
        "origin": origin,
        "page_type": page_type,
        "blocked_like": blocked,
        "fields_found": found,
        "missing": [name for name in CAR_FIELDS if name not in found],
        "evidence": {**{name: facts.evidence[name] for name in found}, **extra},
        "notes": list(facts.notes),
        "confidence": round(min(1.0, max(0.0, confidence)), 2),
    }


def _country_and_origin(url: str, facts: Facts, market: Market) -> tuple[str | None, str | None]:
    origin = listing_origin(url)
    country = facts.values.get("country")
    if country is None:
        place = str(facts.values.get("location") or "").casefold()
        country = _COUNTRY_NAMES.get(place) or _COUNTRY_NAMES.get(place.split(",")[-1].strip())
    if country is None or country == market.country:
        return market.country, origin
    if country in _COUNTRY_ORIGIN:
        return country, _COUNTRY_ORIGIN[country]
    facts.note(f"Автомобилът е в друга държава ({country}), не в тази на сайта.")
    return country, None


# --------------------------------------------------------------------------- links on result pages

PROPERTY_SITES: dict[str, tuple[tuple[str, ...], str]] = {
    "imot.bg": (("imot.bg",), r"/obiava-\d[a-z]\d{8,}|/details/\d[a-z]\d{8,}|[?&]adv=\w{8,}"),
    "imoti.net": (("imoti.net",), r"/obiava/[^?#]*/\d{5,}/?(?:\?|$)"),
    "alo.bg": (("alo.bg",), r"^/(?:[^/?#]*-)?\d{6,}/?(?:\?|$)"),
    "olx.bg": (("olx.bg",), r"/d/ad/[^/?#]*-ID[0-9A-Za-z]+\.html"),
    "chsi": (("bcpea.org",), r"^/(?:properties|vehicles|asset)/\d+/?(?:\?|$)"),
    "nap": (("nra.bg", "nap.bg"), r"^/(?:realestate|vehicle|movable|archive)s?/\d+"),
}
_PROPERTY_DOMAINS = {domain: source for source, (domains, _) in PROPERTY_SITES.items() for domain in domains}
_KEEP_PARAMS = {"id", "carid", "vehid", "act", "adv"}
_QUOTED_PATH = re.compile(r"[\"']((?:https?:)?(?:\\?/|\\u002[fF]){1,2}(?:[^\"'\\\s<>]|\\/|\\u002[fF]){5,300})[\"']")


def detect_property_source(url: str) -> str | None:
    """imot.bg, imoti.net, alo.bg, olx.bg, chsi (sales.bcpea.org), nap (sales.nra.bg) or None."""
    domain = _match_domain(_host(url), _PROPERTY_DOMAINS)
    return _PROPERTY_DOMAINS[domain] if domain else None


def extract_listing_links(url: str, html: str | bytes, limit: int = 30) -> list[str]:
    """Absolute links to single adverts of the same site, in page order, without tracking parameters."""
    return _listing_links(read_page(url, html, detect_listing_source(url)), max(0, int(limit)))


def _listing_links(page: Page, limit: int) -> list[str]:
    source = page.source or detect_property_source(page.url)
    if source in PLATFORMS:
        pattern, detect = PLATFORMS[source].detail, detect_listing_source
    elif source in PROPERTY_SITES:
        pattern, detect = PROPERTY_SITES[source][1], detect_property_source
    else:
        return []
    if not pattern or limit <= 0:
        return []
    detail = re.compile(pattern, re.IGNORECASE)
    base = page.url if "://" in page.url[:12] else "https://" + page.url
    if page.base:
        try:
            base = urljoin(base, page.base)
        except ValueError:
            pass
    own = _advert_key(_advert_link(base, page.url, detail, detect, source) or "", detail)
    found: dict[str, str] = {}

    def collect(candidates: Iterable[str]) -> None:
        for href in candidates:
            link = _advert_link(base, href, detail, detect, source)
            key = _advert_key(link, detail) if link else ""
            if link and key != own:
                # The same advert is often linked in several languages.
                found.setdefault(key, link)
                if len(found) >= limit:
                    return

    collect(page.hrefs)
    if len(found) < min(3, limit):
        # Some result lists exist only as data for the site's own scripts.
        collect(_ld_item_urls(page.json_ld))
        for _, body in page.scripts[:200]:
            if len(found) >= limit:
                break
            collect(re.sub(r"\\u002[fF]|\\/", "/", match.group(1)) for match in _QUOTED_PATH.finditer(body))
    return list(found.values())[:limit]


def _advert_key(link: str, detail: re.Pattern[str]) -> str:
    match = detail.search(_path_query(link)) if link else None
    numbers = re.findall(rf"{_UUID}|[0-9a-f]{{24,32}}|\d{{5,}}", match.group(0).lower()) if match else []
    return numbers[-1] if numbers else link


def _ld_item_urls(blocks: list[Any]) -> Iterator[str]:
    for block in blocks:
        for _, node, _ in _walk_json(block):
            for key in ("url", "@id", "item"):
                if isinstance(node.get(key), str):
                    yield node[key]


def _advert_link(base: str, href: str, detail: re.Pattern[str], detect: Any, source: str) -> str | None:
    href = str(href or "").strip()
    if not href or len(href) > 1500 or href[0] == "#" or re.match(r"(?i)(?:javascript|mailto|tel|data|whatsapp|viber):", href):
        return None
    try:
        absolute = urljoin(base, href)
        parts = urlsplit(absolute)
    except ValueError:
        return None
    if parts.scheme not in {"http", "https"} or detect(absolute) != source:
        return None
    path_query = parts.path + (f"?{parts.query}" if parts.query else "")
    if not detail.search(path_query):
        return None
    query = urlencode([(key, value) for key, value in parse_qsl(parts.query)[:20] if key.lower() in _KEEP_PARAMS])
    return urlunsplit((parts.scheme, parts.netloc, parts.path, query, ""))
