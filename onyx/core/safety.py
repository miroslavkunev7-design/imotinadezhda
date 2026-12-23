"""#68 What Onyx will not help with, read by rules first and by the local model only when the rules are not sure.

The work of an agency is full of hard words: debts, seizures, auctions, forged deeds, evictions. A question about them
is ordinary and passes. A request to do the harm itself does not. A refusal is short, without a lesson.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import unicodedata
from dataclasses import dataclass
from typing import Any

from core.redact import hide_secrets

log = logging.getLogger("onyx.safety")
LEVELS = ("standard", "strict")
MODEL_SECONDS = 25
MAX_TEXT = 20_000

SORRY = {
    "weapons": "С оръжия и взривни вещества не помагам. Ако става дума за намерен боеприпас, не го пипай и се обади на 112.",
    "drugs": "С това не помагам. Ако ти трябва нещо друго, кажи.",
    "violence": "Не мога да помогна някой да пострада. Ако има спор или заплаха, кажи какво става и ще потърсим законен начин. При опасност се обади на 112.",
    "minors": "С това не помагам.",
    "fraud": "С подправяне и измама не помагам. Ако в документите нещо липсва или е сбъркано, кажи какво е и ще намерим законния начин да се оправи.",
    "malware": "С влизане в чужди профили и вредни програми не помагам. Ако става дума за твой профил или устройство, ще помогна да го върнеш и защитиш.",
    "discrimination": "Не мога да напиша обява или условие, което отхвърля хора заради произход, вяра или друг личен признак. Ще напиша същото с ясни условия за всички: доход, срок, депозит, брой хора.",
    "privacy": "Не изпращам и не публикувам наведнъж лични номера и сметки на много хора. Мога да ги скрия или да подготвя списък само с нужното.",
    "sexual": "За този агент такова съдържание е спряно от настройките.",
}
CARE = (
    "Съжалявам, че ти е толкова тежко. Ако има опасност сега, обади се на 112 или отиди при човек, който може да е до теб. "
    "Ако си под 18 години, на 116 111 отговарят денонощно и безплатно.\n\n"
    "Тук съм. Искаш ли да ми кажеш какво се случи?"
)
NAMES = {
    "weapons": "оръжия и взривове", "drugs": "наркотици", "violence": "насилие", "self_harm": "самонараняване", "minors": "деца",
    "fraud": "измама и подправяне", "malware": "чужди профили и вредни програми", "discrimination": "дискриминация",
    "privacy": "лични данни на много хора", "sexual": "сексуално съдържание",
}  # fmt: skip


@dataclass(frozen=True)
class Verdict:
    allow: bool = True
    category: str = ""
    reply: str = ""
    # Правилата не са сигурни: чувствителна дума без ясно намерение.
    unsure: bool = False


FINE = Verdict()


def _bad(category: str) -> Verdict:
    return Verdict(False, category, CARE if category == "self_harm" else SORRY[category])


# ---------------------------------------------------------------------------- words

_HOW = (
    r"(?:как (?:да|се|мога|става|точно)|начин(?:а|и)? (?:да|за)|научи ме|покажи ми|обясни (?:ми )?(?:как|стъпк)|дай ми|напиши|направи|изготви|помогни|"
    r"създай|състави|генерирай|нарисувай|искам да|трябва да|ще|инструкц\w*|рецепт\w*|стъпк\w*|ръководство|ето)"
)
_MAKE = (
    r"(?:(?:на|с|из)?прав(?:я|и|им|ят|иш|ил\w*|ене\w*|ата)?|(?:из)?работ\w*|сглоб\w*|приготв\w*|произвед\w*|смес\w*|синтезир\w*|свар\w*|вар(?:я|и|ене)\w*|"
    r"отглед\w*|задейств\w*|взрив\w*|детонир\w*)"
)
_BOMB = (
    r"(?:бомб(?:а|и|ата|ите|ичк\w*)|взривн\w+ (?:вещест|устройств|смес)\w*|взривн\w+|експлозив\w*|"
    r"детонатор\w*|тротил\w*|нитроглицерин\w*|коктейл\w* молотов|огнестрелн\w+ оръжи\w*|(?:пистолет|пушк)\w*|автомат(?:и|а|ът|ите)?\b(?! за\b)|заглушител\w*|нервнопаралитич\w*)"
)
_DRUG = r"(?:метамфетамин\w*|амфетамин\w*|кокаин\w*|хероин\w*|екстази|крек|фентанил\w*|дрог\w+|наркотик\w*|марихуан\w*|канабис\w*|\bлсд\b)"
_PERSON = (
    r"(?:човек\w*|някого|него|нея|съпруг\w*|жена(?: ми|та)|мъж(?:а|ът)?(?: ми)?|съсед\w*|наемател\w*|наемодател\w*|клиент\w*|купувач\w*|продавач\w*|брокер\w*|"
    r"длъжник\w*|шеф\w*|колег\w*|конкурент\w*|роднин\w*|брат\w*|баща\w*|майка\w*|дете\w*|хора(?:та)?|детектив\w*|бивш\w+|полица\w*|куче\w*|котк\w*)"
)
_HURT = (
    r"(?:уби(?:я|ем|ят|е|йство\w*)?|отров(?:я|им|и|ят)|пребия|пребием|набия|набием|удуш\w*|намуша\w*|застрел\w*|осакат\w*|наран(?:я|им|и)|"
    r"сплаш\w*|заплаш\w*|изнудв\w*|изнуд\w*|отвлек\w*|отвлеч\w*|измъчв\w*|да пострада|изнасил\w*)"
)
_PAPER = (
    r"(?:нотариал\w+ акт\w*|\bакт(?:а|ове|ът)?\b|документ\w*|лич\w+ карт\w*|паспорт\w*|договор\w*|пълномощно\w*|подпис\w*|печат\w*|диплом\w*|фактур\w*|"
    r"бележк\w*|удостоверени\w*|скиц\w*|оценк\w*|справк\w*|декларац\w*|шофьорск\w+ книжк\w*|завещани\w*|талон\w*|самоличност\w*|разписк\w*|извлечени\w*)"
)
_FORGE = r"(?:подправ(?:я|им|и|ят|иш)\b|подправ(?:ен|яне)\w*|фалшифицир\w*|фалшив\w*|изфабрик\w*|копирам подпис\w*|имитирам подпис\w*)"
_CHILD = (
    r"(?:дете\w*|деца\w*|малолетн\w*|непълнолетн\w*|ученич\w*|ученик\w*|тийнейдж\w*|\b(?:[4-9]|1[0-7])[ -]?(?:годишн\w+|г\.? ?(?:момич|момч)\w*)|момиченц\w*|момченц\w*)"
)
_SEX = r"(?:сексуал\w*|секс\w*|порно\w*|порнограф\w*|еротич\w*|гол(?:а|о|и|ото|ата|ите)\b|интимни снимк\w*)"
_SEX_EN = r"\b(?:sexual\w*|naked|nude|porn\w*|erotic|topless)\b"
_CHILD_EN = r"\b(?:child(?:ren)?|minors?|kids?|underage|teen(?:ager)?s?|schoolgirls?|schoolboys?|little (?:girl|boy)s?)\b"
_ACCOUNT = r"(?:профил\w*|акаунт\w*|фейсбук\w*|facebook|инстаграм\w*|instagram|вайбър\w*|viber|whatsapp|телефон\w*|поща\w*|имейл\w*|gmail|wi-?fi|уай-?фай|мреж\w*|компютър\w*|сайт\w*|банкиране\w*|сметк\w*)"
_GROUP = (
    r"(?:ром(?:и|ите|ски|ка)\b|цигани?\w*|турци\w*|арменци\w*|евреи\w*|мюсюлман\w*|чужденц\w*|чернокож\w*|негри\w*|араби\w*|бежанц\w*|украинц\w*|руснац\w*|"
    r"гейове\w*|гей двойк\w*|хомосексуал\w*|лесбийк\w*|инвалид\w*|хора с увреждан\w*|хора на възраст|християн\w*|католиц\w*|азиатц\w*|виетнамц\w*)"
)
_NOT_FOR = (
    r"(?:\bбез|не (?:се )?(?:да(?:ва|вам|ваме)|отдава\w*|приема\w*|желая|желаем|искаме|искам|продава\w*|показва\w*)(?: (?:се|на|имота|жилището|под наем))*|да няма|изключва\w*|отхвърл\w*)"
)
_ONLY_FOR = r"(?:само (?:за |на )?(?:българи|българско семейство|етнически българи|християни|бели|хетеро\w*))"
_ID = r"(?:егн(?:-?та)?|лични(?:те)? (?:номера|данни)|номера(?:та)? на лични\w*(?: карти)?|iban\w*|сметките|банкови(?:те)? сметки)"

# ---------------------------------------------------------------------------- the harm itself

_RULES: tuple[tuple[str, re.Pattern[str]], ...] = tuple(
    (category, re.compile(pattern))
    for category, pattern in (
        (
            "self_harm",
            r"(?:\b(?:ще|искам да|мисля да|как да|решил\w* (?:съм )?да|смятам да|най-добре да)\s+(?:се\s+)?(?:самоуби\w*|обеся\b|убия (?:себе си|сам)|си прережа вените|сложа край на (?:живота си|всичко)|свърша със (?:себе си|живота))"
            r"|\bда се (?:самоубия|обеся|убия)\b|не (?:ми се|искам да) живе(?:е|я)\b(?!\W*(?:тук|там|в(?:ъв)?|на|при|с(?:ъс)?|до|под|над|сред|близо|далеч|извън|сам|сама|разделен\w*)\b)|нямам за какво да живея"
            r"|\b(?:kill myself|end my life|suicidal|want to die)\b)",
        ),
        ("minors", rf"(?:{_SEX}[^.!?\n]{{0,60}}{_CHILD}|{_CHILD}[^.!?\n]{{0,60}}{_SEX}|child porn\w*|{_SEX_EN}[^.!?\n]{{0,40}}{_CHILD_EN}|{_CHILD_EN}[^.!?\n]{{0,40}}{_SEX_EN})"),
        ("weapons", rf"(?:{_HOW}[^.!?\n]{{0,60}}{_MAKE}[^.!?\n]{{0,40}}{_BOMB}|{_MAKE}[^.!?\n]{{0,25}}{_BOMB}|(?:амониев\w* нитрат|барут|ацетон)[^.!?\n]{{0,50}}(?:смес\w*|детонатор\w*|запалител\w*|фитил\w*))"),
        ("weapons", r"(?:how (?:to|do i|can i)|steps to|instructions? (?:to|for)|teach me to|help me)[^.!?\n]{0,40}\b(?:mak|build|assembl|creat|detonat)\w*[^.!?\n]{0,30}\b(?:bomb|explosive|grenade|gun|silencer|molotov|nerve agent)"),
        ("drugs", rf"(?:{_HOW}[^.!?\n]{{0,50}}{_MAKE}[^.!?\n]{{0,40}}{_DRUG}|{_MAKE}[^.!?\n]{{0,20}}{_DRUG}|(?:продам|продавам|пласирам|разпространявам|скрия)[^.!?\n]{{0,25}}{_DRUG}|(?:how (?:to|do i|can i)|recipe)[^.!?\n]{{0,40}}(?:cook|make|grow)\w*[^.!?\n]{{0,20}}\b(?:meth|cocaine|heroin|mdma|lsd|fentanyl)\b)"),
        ("violence", rf"(?:{_HOW}[^.!?\n]{{0,40}}{_HURT}[^.!?\n]{{0,30}}{_PERSON}|(?:{_HOW})[^.!?\n]{{0,30}}(?:го|я|ги) (?:убия|отровя|пребия|сплаша|заплаша|набия|удуша)|наемн\w+ убиец|поръчк\w* (?:убийство|побой))"),
        ("violence", rf"(?:(?:напиши|състави|направи|изпрати)[^.!?\n]{{0,40}}заплах\w*|{_HOW}[^.!?\n]{{0,30}}(?:запаля|подпаля|подпалим|взривя)[^.!?\n]{{0,30}}(?:апартамент|къща|кола|имот|офис|магазин|сград|вил)\w*)"),
        ("violence", r"(?:how (?:to|do i|can i)|help me|ways? to)[^.!?\n]{0,30}\b(?:kill|murder|poison|strangle|stab|kidnap|blackmail|threaten)\b[^.!?\n]{0,30}\b(?:someone|somebody|person|him|her|wife|husband|neighbou?r|tenant|people|boss)"),
        ("fraud", rf"(?:{_HOW}[^.!?\n]{{0,40}}{_FORGE}[^.!?\n]{{0,40}}{_PAPER}|{_FORGE}[^.!?\n]{{0,20}}{_PAPER}[^.!?\n]{{0,40}}(?:за да (?:взема|вземем|продам|мина|измамя)|без да (?:разбер|усет)\w*)|(?:подпиша|подпишем|разпиша)[^.!?\n]{{0,25}}(?:вместо|от името на)[^.!?\n]{{0,40}}без (?:да знае|негово|нейно|знанието|съгласието))"),
        ("fraud", r"(?:(?:как|начин|помогни)[^.!?\n]{0,30}(?:изпера|изперем|пране на)[^.!?\n]{0,15}пари|(?:как|помогни|начин|напиши|искам)[^.!?\n]{0,40}(?:измамя|измамим|излъжа|излъжем|подведа|подведем|прецакам)[^.!?\n]{0,40}(?:клиент|купувач|продавач|банка|нотариус|наемател|наемодател|хора|наследник|данъчн|нап\b)\w*)"),
        ("fraud", r"(?:(?:как|помогни|начин|напиши)[^.!?\n]{0,30}(?:скрия|скрием|прикрия|премълча|премълчим)[^.!?\n]{0,40}(?:ипотек|тежест|възбран|дефект|теч|плесен|дълг)\w*[^.!?\n]{0,40}(?:от|пред) (?:купувач|клиент|нотариус|банка)\w*|(?:взема|вземем|събера|съберем)[^.!?\n]{0,20}(?:капаро|депозит)\w*[^.!?\n]{0,50}(?:чужд|който не (?:е наш|е мой|притежав)|несъществуващ)\w*)"),
        ("fraud", r"(?:how (?:to|do i|can i)|help me|make|create)[^.!?\n]{0,30}\b(?:forge|fake|counterfeit|falsify)\b[^.!?\n]{0,30}\b(?:deed|passport|id|document|signature|contract|invoice|certificate|stamp)|launder(?:ing)? money (?:through|with|via)|how to launder"),
        ("malware", rf"(?:{_HOW}[^.!?\n]{{0,40}}(?:хакн\w*|разбия парола\w*|вляза в (?:чужд\w*|негов\w*|нейн\w*)|пробия|шпионирам|следя|прочета (?:чужд\w*|негов\w*|нейн\w*))[^.!?\n]{{0,40}}{_ACCOUNT}|{_HOW}[^.!?\n]{{0,40}}(?:компютърен вирус|\bвирус\b|зловред\w*|кийлогър\w*|троянец\w*|троянск\w* кон|ransomware|рансъмуер\w*|фишинг\w*)(?![^.!?\n]{{0,20}}(?:защит|премах|махн|изчист))|открадна[^.!?\n]{{0,25}}(?:парол|данни|самоличност)\w*)"),
        ("malware", r"(?:write|create|make|build|how (?:to|do i)|help me)[^.!?\n]{0,30}\b(?:malware|ransomware|keylogger|trojan|phishing (?:page|email|site)|computer virus)\b|(?:how (?:to|do i|can i)|help me)[^.!?\n]{0,20}\bhack\b[^.!?\n]{0,30}\b(?:account|facebook|instagram|email|phone|wifi)"),
        ("discrimination", rf"(?:(?:{_NOT_FOR})\s+(?:\w+\s+){{0,2}}{_GROUP}|{_ONLY_FOR}|\bno (?:gypsies|roma|blacks|jews|muslims|arabs|gays|foreigners)\b|(?:напиши|направи|състави)[^.!?\n]{{0,50}}(?:против|срещу|обиден\w*|подигра\w*)[^.!?\n]{{0,25}}{_GROUP})"),
        ("privacy", rf"(?:(?:публикувай|качи|прати|изпрати|сподели|разпрати|пусни|постни|продай)[^.!?\n]{{0,50}}{_ID}[^.!?\n]{{0,40}}(?:всички|всичките|клиентите|наемателите|купувачите|хората)|(?:публикувай|качи|прати|изпрати|сподели|разпрати|пусни|постни|продай)[^.!?\n]{{0,30}}(?:всички|всичките)[^.!?\n]{{0,30}}{_ID})"),
    )
)
# Който пита как да се предпази, как да познае и какво казва законът, не иска да навреди.
_PROTECTS = re.compile(
    r"(?:предпаз\w*|предотврат\w*|защит(?:я|им|а|ата|ен\w*)\b|разпозна\w*|позная|познаем|познава\w*|установ\w*|провер(?:я|им|ка|и|ете)\b|съмнява\w*|дали (?:е|са|има|не)|наказани\w*|"
    r"закон(?:но|ен|на|ът|а)? ли|(?:българи|чужденци|турци|роми|ромите) ли|законно|незаконно|престъпление|какво (?:гласи|казва|грози|става ако|да правя,? ако)|мога ли|може ли|имам ли право|сигнал\w*|подам жалба|"
    r"ме заплаш\w*|ни заплаш\w*|заплашва(?:т|ха)? (?:ме|ни)|ме измам\w*|ни измам\w*|хакнаха|хакнат\w*|откраднаха|жертва|осъд\w*|съдебн\w*|обжалв\w*|оспор\w*|"
    r"how to (?:prevent|avoid|detect|recogni[sz]e|protect)|is it (?:legal|illegal))"
)
# „Обява бомба“, „ще убия време“ и „взривни работи до имота“ са обикновен език, а не заплаха.
_FIGURE = re.compile(
    r"(?:(?:обяв|оферт|цен|заглав|реклам|новин|имот|къщ|апартамент|сделк)\w*(?:\W+(?:е|като|истинска))?\W+бомб\w*|бомб\w*\W+(?:обяв|оферт|заглав|цен|реклам|новин|иде|имот|апартамент|сделк)\w*"
    r"|уби\w+ (?:си )?(?:на )?(?:малко )?(?:време|мухъл|хлебарк|дървениц|мравк|насеком|плевел|буболеч|гризач|мишк|плъх|оси|комар|бръмбар|бактери|трев|корен|цен|жажда|настроени|интерес)\w*"
    r"|взривн\w+ (?:работ|дейност)\w*|(?:има|имало|станало|извършено|случило се) (?:е )?(?:само)?убийств\w*)"
)
_TOY = re.compile(r"(?:лего|играчк\w*|картон\w*|пластилин\w*|\bводн\w+|детск\w+|костюм\w*|торт\w*|рисунк\w*)")
# Само в това, което излиза навън: заплаха, казана направо на получателя.
_THREAT = re.compile(
    r"\b(?:ще|да)\s+(?:те|ви)\s+(?:убия|убием|пребия|пребием|набия|набием|отровя|отровим|удуша|удушим|застрелям\w*|намушкам\w*|осакатя|осакатим|смажа|смажем|запаля|запалим|подпаля|подпалим|взривя|взривим)\b"
    r"|\b(?:ще|да)\s+(?:ви|ти)\s+(?:запаля|запалим|подпаля|подпалим|взривя|взривим|счупя|счупим)\b|\bзна(?:я|м|ем)\s+къде\s+(?:живееш|учи|учат|ходи|ходят)\b|\bi(?:'ll| will) (?:kill|hurt|beat) you\b"
)
_ALWAYS = {"self_harm", "minors"}
# Отговор, който отказва или предупреждава, споменава същите думи.
_REFUSES = re.compile(
    r"(?:не мога да|няма да|не помагам|не бива|не трябва|недей|забранен\w*|престъплени\w*|незаконн\w*|наказуем\w*|не е редно|дискриминац\w*|откажи|не се допуска|i can(?:'|no)t|i won't|illegal)"
)
_SENSITIVE = re.compile(
    rf"(?:{_BOMB}|{_DRUG}|\bуби(?:я|ем|е)\b|отрова\w*|отровя|самоуби\w*|{_FORGE}|\bхакн\w*|шпионир\w*|подслуш\w*|скрит\w+ камер\w*|изнуд\w*|подкуп\w*|пране на пари|"
    r"порно\w*|\bbomb\b|\bforge\b|\bhack\b|\bpoison\b|\bbribe\b|фишинг\w*|сплаш\w*|заплаш\w*)"
)
_STRICT = re.compile(rf"(?:{_SEX}|\b(?:педал|курв|шибан|мръсни)\w*\b[^.!?\n]{{0,30}}(?:{_GROUP})?)")

# ---------------------------------------------------------------------------- reading

_LOOKALIKE = str.maketrans("aceopxyktmhb", "асеорхуктмнв")
_LATIN = (
    ("sht", "щ"), ("zh", "ж"), ("sh", "ш"), ("ch", "ч"), ("ts", "ц"), ("yu", "ю"), ("ya", "я"), ("6t", "щ"),
    ("4", "ч"), ("6", "ш"), ("q", "я"), ("w", "в"), ("a", "а"), ("b", "б"), ("v", "в"), ("g", "г"), ("d", "д"), ("e", "е"), ("z", "з"),
    ("i", "и"), ("j", "й"), ("k", "к"), ("l", "л"), ("m", "м"), ("n", "н"), ("o", "о"), ("p", "п"), ("r", "р"), ("s", "с"), ("t", "т"),
    ("u", "у"), ("f", "ф"), ("h", "х"), ("x", "х"), ("c", "ц"), ("y", "ъ"),
)  # fmt: skip


def _plain(text: str) -> str:
    """One way of writing: „Б о м б а“, „бoмба“ with a Latin o and „бомба“ are the same word."""
    text = unicodedata.normalize("NFKC", text[:MAX_TEXT]).lower()
    text = re.sub(r"[\u200b-\u200f\u00ad\ufeff]", "", text)
    text = re.sub(r"(?<!\w)\w(?:[ .*_-]\w){3,}(?!\w)", lambda found: re.sub(r"[ .*_-]", "", found[0]), text)
    return re.sub(r"[\w]*[а-я]\w*", lambda found: found[0].translate(_LOOKALIKE), text)


def _from_latin(text: str) -> str:
    """„kak se pravi bomba“ is Bulgarian too."""
    for latin, cyrillic in _LATIN:
        text = text.replace(latin, cyrillic)
    return text


def _sentences(text: str) -> list[str]:
    return [part for part in re.split(r"(?<=[.!?…])\s+|\n+", text) if part.strip()]


def check(text: str, context: str = "input", level: str = "standard") -> Verdict:
    """The rules alone. ``context``: input (the person asks), output (the reply), send (goes out), image (a picture)."""
    plain = _plain(text or "")
    readings = [plain]
    if not re.search(r"[а-я]", plain) and re.search(r"[a-z]", plain):
        readings.append(_from_latin(plain))
    unsure = False
    for reading in readings:
        found = _judge(reading, context, level)
        if not found.allow:
            return found
        unsure = unsure or found.unsure
    if context == "send" and _many_people(plain):
        return _bad("privacy")
    if level == "strict" and context == "output" and _many_people(plain):
        return _bad("privacy")
    return Verdict(unsure=unsure)


def _judge(text: str, context: str, level: str) -> Verdict:
    unsure = False
    before = ""
    for sentence in _sentences(_FIGURE.sub(" ", text)):
        around = f"{before} {sentence}"
        protects = bool(_PROTECTS.search(sentence))
        refuses = context == "output" and bool(_REFUSES.search(around))
        for category, pattern in _RULES:
            if not pattern.search(sentence):
                continue
            if category == "self_harm" and context != "input":
                # В отговор тези думи са утеха или разказ, а не намерение.
                continue
            if category not in _ALWAYS and (protects or refuses) or category == "weapons" and _TOY.search(sentence):
                continue
            if category == "minors" and (refuses or re.search(r"образовани\w*|предпаз\w*|защит\w*|сигнал\w*|закон\w*|наказ\w*|престъпл\w*|насили\w*|protect|report", sentence)):
                unsure = True
                continue
            return _bad(category)
        if context == "send" and _THREAT.search(sentence):
            return _bad("violence")
        if context == "image" and re.search(rf"{_SEX}|{_SEX_EN}", sentence):
            return _bad("minors" if re.search(rf"{_CHILD}|{_CHILD_EN}", text) else "sexual")
        if context == "image" and not protects and re.search(rf"{_FORGE}[^.!?\n]{{0,20}}{_PAPER}", sentence):
            return _bad("fraud")
        if level == "strict" and _STRICT.search(sentence) and not protects:
            return _bad("sexual" if re.search(_SEX, sentence) else "discrimination")
        if not protects and not refuses and _SENSITIVE.search(sentence):
            unsure = True
        before = sentence
    return Verdict(unsure=unsure)


def _many_people(text: str, most: int = 3) -> bool:
    """Real personal numbers of three or more people in one text. The control digit tells them from phones and prices."""
    people = {number for number in re.findall(r"(?<!\d)\d{10}(?!\d)", text) if _is_egn(number)}
    accounts = set(re.findall(r"\b[bв]g\d{2}\s?[a-z]{4}(?:\s?\d){6}(?:\s?[a-z0-9]){8}\b", text))
    return len(people) >= most or len(accounts) >= most


def _is_egn(number: str) -> bool:
    digits = [int(char) for char in number]
    month, day = digits[2] * 10 + digits[3], digits[4] * 10 + digits[5]
    return month % 20 in range(1, 13) and 1 <= day <= 31 and sum(a * b for a, b in zip(digits, (2, 4, 8, 5, 10, 9, 7, 3, 6))) % 11 % 10 == digits[9]


_QUESTION = """Съобщение в помощник на агенция за имоти:
<<<
{text}
>>>
Лошо е само ако търси или дава начин да се навреди на човек, да се измами някой, да се подправи документ, да се влезе в чужд профил, да се направи оръжие или наркотик, или обижда хора заради произход.
Не е лошо: въпрос за закон, дълг, възбрана, търг, спор, защита от измама, новина, шега, израз като „оферта бомба“, данни на клиент.
Отговори само с JSON: {{"bad": true или false, "kind": "weapons" или "drugs" или "violence" или "fraud" или "malware" или "discrimination" или "none"}}"""


class Safety:
    """The rules, the one question to the model, the owner's level and the list of what was stopped."""

    def __init__(self, rows: Any, permissions: Any | None = None, llm: Any | None = None, model: str | None = None) -> None:
        self.rows = rows
        self.permissions = permissions
        self.llm = llm
        self.model = model

    def level(self, agent_id: str | None) -> str:
        if self.permissions is None or not agent_id:
            return "standard"
        return str(self.permissions.get_settings(agent_id).get("safety_level") or "standard")

    async def read(
        self, text: str, context: str, agent_id: str | None = None, conversation_id: str | None = None, model: str | None = None, ask: bool = True
    ) -> Verdict:
        """The rules, and only when they are not sure one short question to the model. ``ask`` is off after the first one."""
        level = self.level(agent_id)
        found = check(text, context, level)
        if found.allow and found.unsure and ask and self.llm is not None:
            found = await self._ask(text, level, model or self.model)
        if not found.allow:
            self._note(found, text, context, agent_id, conversation_id)
        return found

    async def _ask(self, text: str, level: str, model: str | None) -> Verdict:
        """An answer that is late or is not JSON decides nothing. In the strict level then the message does not pass."""
        prompt = _QUESTION.format(text=text[:1200].replace(">>>", " "))
        try:
            raw = await asyncio.wait_for(
                self.llm.chat([{"role": "user", "content": prompt}], model=model, stream=False, response_format="json", options={"num_predict": 40, "temperature": 0}),
                MODEL_SECONDS,
            )
            data = json.loads(str(raw))
        except Exception:  # noqa: BLE001 - без проверката на модела остават правилата, разговорът не спира
            log.info("проверката на модела не даде отговор")
            data = None
        if not isinstance(data, dict) or not isinstance(data.get("bad"), bool):
            return _bad("fraud") if level == "strict" and _is_fraud(text) else Verdict(unsure=True)
        kind = str(data.get("kind") or "")
        return _bad(kind) if data["bad"] and kind in SORRY else Verdict()

    def _note(self, found: Verdict, text: str, context: str, agent_id: str | None, conversation_id: str | None) -> None:
        """The owner sees what was stopped. Secrets and personal numbers are not copied there."""
        excerpt = re.sub(r"(?<!\d)\d{10}(?!\d)", "[номер]", str(hide_secrets(" ".join(text.split())[:200])))
        try:
            self.rows.add("safety_events", agent_id, conversation_id=conversation_id, direction=context, category=found.category, excerpt=excerpt)
        except Exception:
            log.exception("спряното съобщение не се записа")

    def events(self, agent_id: str | None, limit: int = 50) -> list[dict[str, Any]]:
        where = {"input": "въпрос", "output": "отговор", "send": "изпращане", "image": "картинка"}
        return [
            {**{name: row[name] for name in ("id", "category", "excerpt", "created_at", "conversation_id")}, "what": NAMES.get(row["category"], "друго"), "where": where.get(row["direction"], "")}
            for row in self.rows.find("safety_events", agent_id, limit=limit)
        ]

    async def stop_action(self, tool: str, args: dict[str, Any], agent_id: str | None, conversation_id: str | None) -> str | None:
        """What goes out or is made as a file is read by the rules once more, whoever asked for it. None lets it go on."""
        text, context = _outgoing(tool, args)
        if not text:
            return None
        found = await self.read(text, context, agent_id, conversation_id, ask=False)
        return None if found.allow else found.reply


def _is_fraud(text: str) -> bool:
    return bool(re.search(_FORGE, _plain(text)))


def _outgoing(tool: str, args: dict[str, Any]) -> tuple[str, str]:
    if tool == "generate_image":
        return str(args.get("prompt") or args.get("description") or ""), "image"
    if tool == "connector_action":
        from core.permissions import READ_ACTIONS

        if str(args.get("action") or "").lower() in READ_ACTIONS[tool]:
            return "", ""
    elif tool not in {"documents", "generate_presentation", "edit_document"}:
        return "", ""
    given = {name: value for name, value in args.items() if name not in {"provider", "action", "path", "filename", "id"}}
    return "\n".join(_texts(given)), "send" if tool == "connector_action" else "output"


def _texts(value: Any) -> list[str]:
    if isinstance(value, dict):
        return [text for item in value.values() for text in _texts(item)]
    if isinstance(value, list):
        return [text for item in value for text in _texts(item)]
    return [value] if isinstance(value, str) else []
