/* Имоти Надежда — образци на документи за кандидатстване за ипотечен кредит (08.12.2026).
   Зарежда се само при натискане на „Образец“ (не тежи на страницата).
   ВАЖНО: всичко тук е НАРИСУВАНО от нас по реалната подредба на документите в съответната държава –
   с измислени имена и суми и с воден знак „ОБРАЗЕЦ“. Не са копия на истински документи.
   window.NDSamples.open('payslip','NL') · window.NDSamples.open('id') */
(function () {
  "use strict";
  if (window.NDSamples) return;

  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  /* {1}…{5} в текста → номерче (виж легендата) */
  var T = function (s) { return esc(s).replace(/\{(\d)\}/g, '<i class="nds-mk">$1</i>'); };
  var LEG = ["Работодател", "Вашето име", "Месец, за който е фишът", "Брутна заплата (преди удръжки)", "Сума за получаване – нето"];

  /* ---------- градивни блокове на „листа“ ---------- */
  function blk(b) {
    var k = b[0];
    if (k === "h") return '<div class="nds-h"><div>' + b[1].map(function (l, i) { return (i ? "<span>" : "<b>") + T(l) + (i ? "</span>" : "</b>"); }).join("") + '</div><div class="r">' + b[2].map(function (l, i) { return (i ? "<span>" : "<b>") + T(l) + (i ? "</span>" : "</b>"); }).join("") + "</div></div>";
    if (k === "ttl") return '<div class="nds-ttl">' + T(b[1]) + (b[2] ? "<small>" + T(b[2]) + "</small>" : "") + "</div>";
    if (k === "kv") return '<div class="nds-kv" style="grid-template-columns:repeat(' + (b[2] || 4) + ',1fr)">' + b[1].map(function (p) { return "<div><small>" + T(p[0]) + "</small><b>" + T(p[1]) + "</b></div>"; }).join("") + "</div>";
    if (k === "tb") {
      var al = (b[3] && b[3].al) || "";
      return '<table class="nds-tb"><thead><tr>' + b[1].map(function (h, i) { return '<th class="' + (al[i] === "r" ? "r" : "") + '">' + T(h) + "</th>"; }).join("") + "</tr></thead><tbody>" +
        b[2].map(function (r) {
          var c = "", f = String(r[0]);
          if (f.charAt(0) === "*") { c = "tot"; r = [f.slice(1)].concat(r.slice(1)); }
          else if (f.charAt(0) === "=") { c = "net"; r = [f.slice(1)].concat(r.slice(1)); }
          else if (f.charAt(0) === "#") { c = "sec"; r = [f.slice(1)].concat(r.slice(1)); }
          return '<tr class="' + c + '">' + r.map(function (v, i) { return '<td class="' + (al[i] === "r" ? "r" : "") + '"' + (c === "sec" && r.length === 1 ? ' colspan="' + b[1].length + '"' : "") + ">" + T(v) + "</td>"; }).join("") + "</tr>";
        }).join("") + "</tbody></table>";
    }
    if (k === "2c") return '<div class="nds-2c"><div>' + blk(b[1]) + "</div><div>" + blk(b[2]) + "</div></div>";
    if (k === "net") return '<div class="nds-net"><span>' + T(b[1]) + "</span><b>" + T(b[2]) + "</b></div>";
    if (k === "ft") return '<div class="nds-ft">' + T(b[1]) + "</div>";
    return "";
  }
  function paper(v) {
    return '<figure class="nds-v"><figcaption><b>' + esc(v.t) + "</b><span>" + esc(v.d) + '</span></figcaption><div class="nds-pw" tabindex="0" role="button" aria-label="Увеличи образеца"><div class="nds-p ' + (v.s || "") + '"><div class="nds-pi">' +
      v.b.map(blk).join("") + '<div class="nds-wm" aria-hidden="true"><span>ОБРАЗЕЦ</span><span>ОБРАЗЕЦ</span><span>ОБРАЗЕЦ</span></div></div></div></div></figure>';
  }

  /* ---------- държави: как се казва фишът + 2–3 начина, по които изглежда ---------- */
  var C = {
    NL: {
      n: "Холандия", f: "🇳🇱", name: "loonstrook (още: salarisstrook, salarisspecificatie)",
      how: "В Холандия (Нидерландия) няма един задължителен вид – всеки работодател и всяка програма за заплати го подреждат по свой начин. Данните обаче са едни и същи. Фишът може да изглежда така, така или така:",
      tip: "При работа през агенция (uitzendbureau) фишовете често са седмични или на 4 седмици – тогава качете всички фишове, които покриват месеца.",
      v: [
        { t: "Вариант 1 – редове отгоре надолу", d: "Най-честият вид при фирми с месечна заплата.", s: "a", b: [
          ["h", ["Voorbeeld B.V. {1}", "Dorpsstraat 1, 1234 AB Amsterdam", "Loonheffingennr. 000000000L01"], ["LOONSTROOK", "Periode: november 2026 {3}", "Verwerkingsdatum: 24-11-2026"]],
          ["kv", [["Werknemer {2}", "J. Jansen"], ["Personeelsnr.", "00123"], ["BSN", "000000000"], ["In dienst", "01-03-2023"], ["Functie", "Magazijnmedewerker"], ["Uren per week", "40,00"], ["Loonheffingskorting", "Ja"], ["Tabel", "Wit / maand"]], 4],
          ["tb", ["Omschrijving", "Aantal", "Tarief", "Bedrag"], [["Salaris {4}", "", "", "3.500,00"], ["Pensioenpremie werknemer", "", "", "-150,00"], ["*Loon voor loonheffing", "", "", "3.350,00"], ["Loonheffing", "", "", "-620,00"], ["Reiskostenvergoeding (onbelast)", "", "", "75,00"], ["=Netto te betalen {5}", "", "", "2.805,00"]], { al: "lrrr" }],
          ["kv", [["Cumulatief fiscaal loon", "36.850,00"], ["Cumulatief loonheffing", "6.820,00"], ["Reservering vakantiegeld 8%", "280,00"], ["Uitbetaald op IBAN", "NL00 BANK 0000 0000 00"]], 4],
          ["ft", "Voorbeeld – geen echt document"]] },
        { t: "Вариант 2 – две колони (бруто | удръжки)", d: "Често при големи работодатели и държавни служби.", s: "b", b: [
          ["ttl", "Salarisstrook", "november 2026 {3}"],
          ["h", ["Voorbeeld B.V. {1}", "Postbus 1, 3500 AA Utrecht"], ["De heer J. Jansen {2}", "Fictiestraat 1, 1234 AB Utrecht"]],
          ["2c", ["tb", ["Bruto", "Bedrag"], [["Salaris", "3.200,00"], ["*Bruto salaris {4}", "3.200,00"]], { al: "lr" }], ["tb", ["Inhoudingen", "Bedrag"], [["Pensioenpremie", "140,00"], ["WGA-premie", "12,00"], ["Loonheffing tabel", "560,00"], ["*Totaal inhoudingen", "712,00"]], { al: "lr" }]],
          ["net", "Netto maandelijks salaris {5}", "€ 2.488,00"],
          ["kv", [["Personeelsnummer", "01234567"], ["Arbeidsduur", "36,00"], ["Bruto uurloon", "20,51"], ["Fiscaal loon", "3.048,00"], ["Ingehouden loonheffing", "560,00"], ["Arbeidskorting", "412,00"]], 3],
          ["ft", "Voorbeeld – geen echt document"]] },
        { t: "Вариант 3 – седмичен фиш от агенция", d: "С часове и ставка; типичен за uitzendbureau.", s: "c", b: [
          ["h", ["Uitzendbureau Voorbeeld {1}", "Loonspecificatie"], ["Week 45 – 2026 {3}", "Periode 11"]],
          ["kv", [["Werknemer {2}", "J. Jansen"], ["Inlener", "Voorbeeld Logistiek"], ["Fase", "A"], ["Uurloon", "15,50"]], 4],
          ["tb", ["Omschrijving", "Uren", "Tarief", "Bedrag"], [["Normale uren", "40,00", "15,50", "620,00"], ["Toeslag onregelmatig", "4,00", "3,10", "12,40"], ["*Bruto loon {4}", "", "", "632,40"], ["Loonheffing", "", "", "-58,90"], ["Pensioenpremie", "", "", "-6,30"], ["=Netto uitbetaling {5}", "", "", "567,20"]], { al: "lrrr" }],
          ["kv", [["Reservering vakantiegeld", "52,68"], ["Reservering vakantiedagen", "66,40"], ["Saldo reserveringen", "1.184,20"]], 3],
          ["ft", "Voorbeeld – geen echt document"]] }
      ]
    },
    DE: {
      n: "Германия", f: "🇩🇪", name: "Entgeltabrechnung (още: Lohnabrechnung, Gehaltsabrechnung, Verdienstabrechnung)",
      how: "В Германия задължителните данни са определени със закон, но подредбата зависи от програмата на работодателя. Фишът може да изглежда така, така или така:",
      tip: "Банката гледа „Gesamtbrutto“ (бруто) и „Auszahlungsbetrag“ (преведената сума). Ако имате удръжки след нетото (аванс, VWL), и двете суми трябва да се виждат.",
      v: [
        { t: "Вариант 1 – с кутийки отгоре", d: "Най-разпространеният вид (счетоводни кантори).", s: "b", b: [
          ["h", ["Muster GmbH {1}", "Musterstraße 1, 10115 Berlin"], ["Abrechnung der Brutto/Netto-Bezüge", "für November 2026 {3}"]],
          ["kv", [["Pers.-Nr.", "00123"], ["Geburtsdatum", "01.01.1990"], ["StKl", "1"], ["Ki.Frbtr.", "0,0"], ["Konfession", "--"], ["SV-Nummer", "00 000000 M 000"], ["Krankenkasse", "Muster-Kasse"], ["Eintritt", "01.03.2023"]], 4],
          ["h", ["Herrn Max Mustermann {2}", "Beispielweg 2, 10115 Berlin"], ["Steuer-ID", "00 000 000 000"]],
          ["tb", ["Lohnart", "Bezeichnung", "Menge", "Betrag"], [["1000", "Gehalt", "", "3.500,00"], ["*", "Gesamtbrutto {4}", "", "3.500,00"]], { al: "llrr" }],
          ["2c", ["tb", ["Steuer", "Betrag"], [["Lohnsteuer", "480,00"], ["Solidaritätszuschlag", "0,00"], ["Kirchensteuer", "0,00"], ["*Steuerrechtl. Abzüge", "480,00"]], { al: "lr" }], ["tb", ["Sozialversicherung", "Betrag"], [["KV-Beitrag", "285,00"], ["RV-Beitrag", "325,50"], ["AV-Beitrag", "45,50"], ["PV-Beitrag", "84,00"], ["*SV-rechtl. Abzüge", "740,00"]], { al: "lr" }]],
          ["tb", ["", "Betrag"], [["*Netto-Verdienst", "2.280,00"], ["=Auszahlungsbetrag {5}", "2.280,00"]], { al: "lr" }],
          ["ft", "Muster – kein echtes Dokument"]] },
        { t: "Вариант 2 – проста таблица", d: "При малки фирми; всичко е в един списък.", s: "a", b: [
          ["ttl", "Lohn- und Gehaltsabrechnung", "November 2026 {3}"],
          ["h", ["Muster Handwerk e.K. {1}", "Hauptstraße 5, 80331 München"], ["Max Mustermann {2}", "Personal-Nr. 17 · Steuerklasse 1"]],
          ["tb", ["Bezeichnung", "Betrag €"], [["Bruttogehalt", "2.800,00"], ["Zuschuss VWL (Arbeitgeber)", "40,00"], ["*Gesamtbrutto {4}", "2.840,00"], ["Lohnsteuer", "-310,00"], ["Krankenversicherung", "-231,46"], ["Rentenversicherung", "-264,12"], ["Arbeitslosenversicherung", "-36,92"], ["Pflegeversicherung", "-68,16"], ["*Nettoverdienst", "1.929,34"], ["Überweisung VWL", "-40,00"], ["=Auszahlungsbetrag {5}", "1.889,34"]], { al: "lr" }],
          ["kv", [["Urlaub Anspruch", "28"], ["Urlaub genommen", "21"], ["Resturlaub", "7"], ["Bank", "DE00 0000 0000 0000 0000 00"]], 4],
          ["ft", "Muster – kein echtes Dokument"]] },
        { t: "Вариант 3 – почасово заплащане", d: "С часове и надбавки (смени, Zeitarbeit).", s: "c", b: [
          ["h", ["Muster Personal GmbH {1}", "Verdienstabrechnung"], ["Monat 11/2026 {3}", "Blatt 1"]],
          ["kv", [["Name {2}", "Max Mustermann"], ["Pers.-Nr.", "4711"], ["Steuerklasse", "1"], ["Stundenlohn", "15,00"]], 4],
          ["tb", ["Bezeichnung", "Std.", "Satz", "Betrag"], [["Stundenlohn", "168,00", "15,00", "2.520,00"], ["Nachtzuschlag 25 % (steuerfrei)", "16,00", "3,75", "60,00"], ["*Gesamtbrutto {4}", "", "", "2.580,00"], ["Lohnsteuer", "", "", "-235,00"], ["KV / RV / AV / PV", "", "", "-532,98"], ["=Auszahlungsbetrag {5}", "", "", "1.812,02"]], { al: "lrrr" }],
          ["kv", [["Steuer-Brutto", "2.520,00"], ["SV-Brutto", "2.520,00"], ["Gesamtbrutto lfd. Jahr", "28.380,00"]], 3],
          ["ft", "Muster – kein echtes Dokument"]] }
      ]
    },
    BG: {
      n: "България", f: "🇧🇬", name: "фиш за заплата (извадка от разчетно-платежната ведомост)",
      how: "В България няма задължителна бланка – всяка ТРЗ програма печата фиша по свой начин. Той може да изглежда така, така или така:",
      tip: "От 1.01.2026 г. сумите са в евро; фишовете за месеците до декември 2025 г. са в лева – това е нормално. Банките обикновено искат фишът да е заверен с подпис и печат от работодателя или да е изтеглен от служебния портал.",
      v: [
        { t: "Вариант 1 – две колони (начисления | удръжки)", d: "Най-честият вид от ТРЗ програмите.", s: "b", b: [
          ["h", ["„Образец“ ООД {1}", "ЕИК 000000000 · гр. Шумен"], ["ФИШ ЗА ЗАПЛАТА", "месец ноември 2026 г. {3}"]],
          ["kv", [["Служител {2}", "Иван Иванов Иванов"], ["ЕГН", "0000000000"], ["Длъжност", "Техник"], ["Отдел", "Производство"], ["Работни дни", "21"], ["Отработени дни", "21"], ["Стаж", "10 г. 2 м."], ["Договор", "Трудов, безсрочен"]], 4],
          ["2c", ["tb", ["Начисления", "Сума €"], [["Основна заплата", "1 500,00"], ["Клас прослужено време 6 %", "90,00"], ["*Брутно възнаграждение {4}", "1 590,00"]], { al: "lr" }], ["tb", ["Удръжки", "Сума €"], [["ДОО 8,38 %", "133,24"], ["ДЗПО (УПФ) 2,2 %", "34,98"], ["Здравно осигуряване 3,2 %", "50,88"], ["ДОД 10 %", "137,09"], ["*Общо удръжки", "356,19"]], { al: "lr" }]],
          ["net", "Сума за получаване {5}", "€ 1 233,81"],
          ["kv", [["Осигурителен доход", "1 590,00"], ["Облагаем доход", "1 370,90"], ["Изплатено по", "банков път"]], 3],
          ["ft", "Образец – не е истински документ"]] },
        { t: "Вариант 2 – списък с кодове", d: "Едно пера под друго, с код на всяко; често има аванс.", s: "a", b: [
          ["ttl", "Фиш – работна заплата", "11.2026 {3}"],
          ["h", ["„Образец Търговия“ ЕООД {1}", "ЕИК 000000000"], ["Иван Иванов {2}", "Таб. № 0042 · Продавач-консултант"]],
          ["tb", ["Код", "Наименование", "Дни/ч.", "Сума €"], [["101", "Основна заплата", "21 дни", "1 200,00"], ["105", "Доп. възнагр. за стаж 3 %", "", "36,00"], ["*", "Всичко начислено {4}", "", "1 236,00"], ["501", "Осигуровки за сметка на лицето 13,78 %", "", "-170,32"], ["520", "Данък по ЗДДФЛ 10 %", "", "-106,57"], ["601", "Аванс", "", "-300,00"], ["=", "Чиста сума за получаване {5}", "", "659,11"]], { al: "llrr" }],
          ["ft", "Образец – не е истински документ. При фиш с аванс банката гледа и аванса, и чистата сума."]] },
        { t: "Вариант 3 – електронен фиш", d: "От портал или по имейл – кратък, с едри суми.", s: "c", b: [
          ["h", ["Образец Груп АД {1}", "Електронен фиш"], ["Ноември 2026 {3}", "Иван Иванов {2}"]],
          ["tb", ["", "€"], [["Брутно трудово възнаграждение {4}", "2 400,00"], ["Лични осигуровки", "-330,72"], ["Данък върху доходите", "-206,93"], ["=Нето за получаване {5}", "1 862,35"]], { al: "lr" }],
          ["kv", [["Платен отпуск – остатък", "12 дни"], ["Преведено на", "27.11.2026"], ["IBAN", "BG00 XXXX 0000 0000 0000 00"]], 3],
          ["ft", "Образец – не е истински документ"]] }
      ]
    },
    UK: {
      n: "Англия", f: "🇬🇧", name: "payslip (още: pay advice, wage slip)",
      how: "Във Великобритания всеки работодател ползва собствен вид, но всеки payslip показва бруто, удръжки и нето. Може да изглежда така, така или така:",
      tip: "Данъчната година е от 6 април до 5 април – затова „Month 8“ е ноември. Ако сте на седмично заплащане, качете всички седмични фишове за месеца.",
      v: [
        { t: "Вариант 1 – две колони + суми от началото на годината", d: "Класическият вид при месечна заплата.", s: "b", b: [
          ["h", ["Example Ltd {1}", "PAYE ref. 000/A00000"], ["PAYSLIP", "Pay date 30/11/2026 · Month 8 {3}"]],
          ["kv", [["Employee {2}", "Mr J Smith"], ["Employee No", "000123"], ["Tax code", "1257L"], ["NI number", "QQ 12 34 56 C"], ["NI table", "A"], ["Pay method", "BACS"]], 3],
          ["2c", ["tb", ["Payments", "Amount £"], [["Basic Pay", "2,500.00"], ["*Total Gross Pay {4}", "2,500.00"]], { al: "lr" }], ["tb", ["Deductions", "Amount £"], [["PAYE Tax", "290.50"], ["National Insurance", "116.16"], ["Pension", "99.00"], ["*Total Deductions", "505.66"]], { al: "lr" }]],
          ["net", "NET PAY {5}", "£ 1,994.34"],
          ["kv", [["Gross pay to date", "20,000.00"], ["Tax paid to date", "2,324.00"], ["NI to date", "929.28"], ["Pension to date", "792.00"]], 4],
          ["ft", "Example – not a real document"]] },
        { t: "Вариант 2 – седмичен, с часове", d: "При почасова работа или агенция (umbrella).", s: "a", b: [
          ["ttl", "Pay Advice", "Week 34 · 27 Nov 2026 {3}"],
          ["h", ["Example Staffing Ltd {1}", "Tax ref 000/B00000"], ["J Smith {2}", "Tax code 1257L · NI QQ123456C"]],
          ["tb", ["Description", "Rate", "Units", "Amount £"], [["Basic Pay", "14.00", "37.00", "518.00"], ["Holiday Pay", "", "", "62.52"], ["*Gross Income {4}", "", "", "580.52"], ["PAYE (Tax)", "", "", "-67.76"], ["National Insurance", "", "", "-27.08"], ["=Net Pay {5}", "", "", "485.68"]], { al: "lrrr" }],
          ["ft", "Example – not a real document"]] },
        { t: "Вариант 3 – онлайн payslip", d: "От портал за заплати – нетото е най-отгоре.", s: "c", b: [
          ["h", ["Example Group plc {1}", "Online payslip"], ["30 November 2026 {3}", "John Smith {2}"]],
          ["net", "Net pay {5}", "£ 2,463.34"],
          ["tb", ["Earnings & deductions", "£"], [["Salary", "3,200.00"], ["*Gross pay {4}", "3,200.00"], ["Income tax (PAYE)", "-430.50"], ["National Insurance", "-172.16"], ["Workplace pension", "-134.00"]], { al: "lr" }],
          ["kv", [["Tax code", "1257L"], ["NI number", "QQ 12 34 56 C"], ["Tax period", "Month 8"]], 3],
          ["ft", "Example – not a real document"]] }
      ]
    },
    BE: {
      n: "Белгия", f: "🇧🇪", name: "loonfiche / loonbrief (на нидерландски) · fiche de paie (на френски)",
      how: "В Белгия фишът идва от „социалния секретариат“ на работодателя и всеки секретариат има свой вид. Езикът е нидерландски или френски според региона. Може да изглежда така или така:",
      tip: "Нетото в Белгия често е без ваучерите за храна (maaltijdcheques / chèques-repas) – те се виждат на отделен ред.",
      v: [
        { t: "Вариант 1 – на нидерландски (Фландрия)", d: "Loonafrekening от социален секретариат.", s: "b", b: [
          ["h", ["De Onderneming NV {1}", "Ondernemingsstraat 45, 1000 Brussel", "RSZ-nr. 000-0000000-00"], ["LOONAFREKENING", "Periode 11/2026 {3}", "Paritair comité 200"]],
          ["kv", [["Werknemer {2}", "Jan Peeters"], ["Rijksregisternr.", "00.00.00-000.00"], ["Statuut", "Bediende"], ["In dienst", "01-03-2023"], ["Burgerlijke staat", "Ongehuwd"], ["Personen ten laste", "0"]], 3],
          ["tb", ["Omschrijving", "Aantal", "Basis", "Bedrag"], [["Basisloon", "21 d", "", "3.200,00"], ["*Brutoloon {4}", "", "", "3.200,00"], ["RSZ-bijdrage 13,07 %", "", "3.200,00", "-418,24"], ["*Belastbaar loon", "", "", "2.781,76"], ["Bedrijfsvoorheffing", "", "", "-620,00"], ["Bijzondere bijdrage sociale zekerheid", "", "", "-25,00"], ["Maaltijdcheques – werknemersbijdrage", "20", "1,09", "-21,80"], ["=Netto te betalen {5}", "", "", "2.114,96"]], { al: "lrrr" }],
          ["ft", "Voorbeeld – geen echt document"]] },
        { t: "Вариант 2 – на френски (Валония, Брюксел)", d: "Décompte de rémunération – същите данни, други думи.", s: "a", b: [
          ["ttl", "Fiche de paie", "Novembre 2026 {3}"],
          ["h", ["L'Entreprise SA {1}", "Rue de l'Exemple 10, 4000 Liège", "N° ONSS 000-0000000-00"], ["Jean Dupont {2}", "Employé · CP 200", "N° national 00.00.00-000.00"]],
          ["tb", ["Libellé", "Base", "Montant €"], [["Salaire mensuel", "", "2.900,00"], ["*Salaire brut {4}", "", "2.900,00"], ["Cotisation ONSS 13,07 %", "2.900,00", "-379,03"], ["*Imposable", "", "2.520,97"], ["Précompte professionnel", "", "-510,00"], ["Cotisation spéciale sécurité sociale", "", "-20,00"], ["=Net à payer {5}", "", "1.990,97"]], { al: "lrr" }],
          ["kv", [["Chèques-repas", "20 × 8,00"], ["Compte", "BE00 0000 0000 0000"], ["Payé le", "27/11/2026"]], 3],
          ["ft", "Exemple – pas un vrai document"]] }
      ]
    },
    IT: {
      n: "Италия", f: "🇮🇹", name: "busta paga (още: cedolino, cedolino paga)",
      how: "В Италия фишът винаги има три части – глава (данни), тяло (начисления и удръжки) и долна част (данъци и нето) – но видът зависи от програмата. Може да изглежда така или така:",
      tip: "Нетото е долу вдясно – „Netto in busta“ / „Netto a pagare“. През декември има и 13-а заплата (tredicesima) – това е нормално.",
      v: [
        { t: "Вариант 1 – класически cedolino", d: "Гъста таблица: testa – corpo – piede.", s: "b", b: [
          ["h", ["Esempio S.r.l. {1}", "Via Roma 1, 20100 Milano", "Pos. INPS 0000000000 · INAIL 00000000"], ["CEDOLINO PAGA", "Novembre 2026 {3}", "CCNL Commercio"]],
          ["kv", [["Dipendente {2}", "Rossi Mario"], ["Codice fiscale", "XXXXXX00X00X000X"], ["Qualifica", "Impiegato"], ["Livello", "3"], ["Data assunzione", "01/03/2023"], ["Paga base", "1.650,00"], ["Contingenza", "220,00"], ["Scatti anzianità", "30,00"]], 4],
          ["tb", ["Voce", "Descrizione", "Ore/GG", "Competenze", "Trattenute"], [["0001", "Retribuzione ordinaria", "26", "1.900,00", ""], ["0900", "Contributo IVS 9,19 %", "", "", "174,61"], ["*", "Totali {4}", "", "1.900,00", "174,61"]], { al: "llrrr" }],
          ["kv", [["Imponibile previd.", "1.900,00"], ["Imponibile fiscale", "1.725,39"], ["IRPEF lorda", "396,84"], ["Detrazioni", "160,00"], ["IRPEF netta", "236,84"], ["Add. regionale", "20,00"], ["Add. comunale", "8,00"], ["TFR mese", "131,29"]], 4],
          ["net", "NETTO IN BUSTA {5}", "€ 1.460,55"],
          ["ft", "Esempio – non è un documento reale"]] },
        { t: "Вариант 2 – опростен (две колони)", d: "Competenze | Ritenute – при по-нови програми и портали.", s: "c", b: [
          ["h", ["Esempio Servizi S.p.A. {1}", "Busta paga"], ["Mese: novembre 2026 {3}", "Mario Rossi {2}"]],
          ["2c", ["tb", ["Competenze", "€"], [["Stipendio", "2.300,00"], ["*Totale lordo {4}", "2.300,00"]], { al: "lr" }], ["tb", ["Ritenute", "€"], [["Contributi INPS 9,19 %", "211,37"], ["IRPEF netta", "340,38"], ["Addizionali IRPEF", "32,00"], ["*Totale ritenute", "583,75"]], { al: "lr" }]],
          ["net", "Netto a pagare {5}", "€ 1.716,25"],
          ["kv", [["Ferie residue", "9,5 gg"], ["Permessi residui", "12 ore"], ["Accredito", "IT00 X000 0000 0000 0000 0000 000"]], 3],
          ["ft", "Esempio – non è un documento reale"]] }
      ]
    },
    FR: {
      n: "Франция", f: "🇫🇷", name: "bulletin de paie (още: fiche de paie, bulletin de salaire)",
      how: "Във Франция от 2018 г. има „изчистен“ модел с групирани осигуровки, но много фирми още печатат подробния стар вид. Може да изглежда така или така:",
      tip: "Банката гледа „Net à payer avant impôt“ и най-долу „Net payé“ (след данъка при източника). Във фишовете след юли 2023 г. има и ред „Montant net social“.",
      v: [
        { t: "Вариант 1 – изчистен модел", d: "Осигуровките са групирани: santé, retraite, famille, chômage.", s: "b", b: [
          ["h", ["Exemple SAS {1}", "1 rue de l'Exemple, 75001 Paris", "SIRET 000 000 000 00000 · APE 0000Z"], ["BULLETIN DE PAIE", "Période : novembre 2026 {3}", "Paiement le 30/11/2026"]],
          ["kv", [["Salarié {2}", "Jean Dupont"], ["N° SS", "0 00 00 00 000 000 00"], ["Emploi", "Technicien"], ["Entrée", "01/03/2023"]], 4],
          ["tb", ["Rubrique", "Base", "Taux", "Part salarié"], [["Salaire de base (151,67 h)", "", "", "2 500,00"], ["*Salaire brut {4}", "", "", "2 500,00"], ["Santé – complémentaire", "", "", "-30,00"], ["Retraite – Sécurité sociale plafonnée", "2 500,00", "6,90", "-172,50"], ["Retraite – Sécurité sociale déplafonnée", "2 500,00", "0,40", "-10,00"], ["Retraite – complémentaire T1", "2 500,00", "4,01", "-100,25"], ["CSG déductible", "2 456,25", "6,80", "-167,03"], ["CSG/CRDS non déductible", "2 456,25", "2,90", "-71,23"], ["*Total cotisations et contributions", "", "", "-551,01"], ["Montant net social", "", "", "1 963,99"], ["*Net à payer avant impôt sur le revenu", "", "", "1 948,99"], ["Impôt prélevé à la source", "2 035,22", "3,50", "-71,23"], ["=Net payé en euros {5}", "", "", "1 877,76"]], { al: "lrrr" }],
          ["ft", "Exemple – pas un vrai document"]] },
        { t: "Вариант 2 – стар подробен вид", d: "Всяка осигуровка е на отделен ред.", s: "a", b: [
          ["ttl", "Bulletin de salaire", "Novembre 2026 {3}"],
          ["h", ["Exemple Bâtiment SARL {1}", "SIRET 000 000 000 00000", "Convention collective : Bâtiment"], ["M. Jean Dupont {2}", "Ouvrier qualifié · Coef. 185", "N° SS 0 00 00 00 000 000 00"]],
          ["tb", ["Désignation", "Base", "Taux", "Retenue"], [["Salaire mensuel", "", "", "2 100,00"], ["*SALAIRE BRUT {4}", "", "", "2 100,00"], ["Vieillesse plafonnée", "2 100,00", "6,90", "144,90"], ["Vieillesse déplafonnée", "2 100,00", "0,40", "8,40"], ["Retraite complémentaire T1", "2 100,00", "3,15", "66,15"], ["CEG T1", "2 100,00", "0,86", "18,06"], ["CSG déductible", "2 063,25", "6,80", "140,30"], ["CSG non déductible", "2 063,25", "2,40", "49,52"], ["CRDS", "2 063,25", "0,50", "10,32"], ["Mutuelle", "", "", "25,00"], ["*Total des retenues", "", "", "462,65"], ["*Net à payer avant impôt", "", "", "1 637,35"], ["Prélèvement à la source (taux 0,0 %)", "", "", "0,00"], ["=NET PAYÉ {5}", "", "", "1 637,35"]], { al: "lrrr" }],
          ["ft", "Exemple – pas un vrai document"]] }
      ]
    }
  };
  var ORDER = ["NL", "DE", "BG", "UK", "BE", "IT", "FR"];

  /* ---------- лична карта: схема (не е копие на документа) ---------- */
  function idHtml() {
    var per = '<svg viewBox="0 0 60 72" aria-hidden="true"><rect width="60" height="72" rx="4" fill="#e9dccb"/><circle cx="30" cy="26" r="13" fill="#b89b84"/><path d="M6 72c2-20 12-28 24-28s22 8 24 28Z" fill="#b89b84"/></svg>';
    var f = function (l, v, m) { return '<div class="f"><small>' + l + "</small><b>" + v + (m ? '<i class="nds-mk">' + m + "</i>" : "") + "</b></div>"; };
    return '<div class="nds-intro"><p><b>Как да снимате личната карта.</b> Качват се две снимки – <b>лице</b> и <b>гръб</b>. Долу е показано кое къде се намира. Рисунката е схема с измислени данни, а не истинска карта.</p></div>' +
      '<div class="nds-ids">' +
      '<figure class="nds-v"><figcaption><b>Лице</b><span>страната със снимката</span></figcaption><div class="nds-id"><div class="top">РЕПУБЛИКА БЪЛГАРИЯ · ЛИЧНА КАРТА<small>REPUBLIC OF BULGARIA · IDENTITY CARD</small></div><div class="body"><div class="ph">' + per + '</div><div class="fs">' +
      f("Фамилия / Surname", "ИВАНОВ", 1) + f("Име / Name", "ИВАН") + f("Презиме / Father's name", "ИВАНОВ") + f("ЕГН / Personal No", "0000000000", 2) + f("Дата на раждане / Date of birth", "01.01.1990") + f("Валидност / Date of expiry", "01.01.2034", 3) + f("№ на документа / Document number", "000000000", 4) +
      '</div></div><div class="sig">подпис</div><div class="nds-wm" aria-hidden="true"><span>ОБРАЗЕЦ</span><span>ОБРАЗЕЦ</span></div></div></figure>' +
      '<figure class="nds-v"><figcaption><b>Гръб</b><span>страната с адреса</span></figcaption><div class="nds-id back"><div class="body"><div class="fs">' +
      f("Място на раждане / Place of birth", "ШУМЕН") + f("Постоянен адрес / Residence", "обл. ШУМЕН, общ. ШУМЕН, гр. ШУМЕН, ул. ПРИМЕРНА 1", 5) + f("Ръст / Height", "180") + f("Цвят на очите / Color of eyes", "КАФЯВИ") + f("Издаден от / Authority", "МВР ШУМЕН") + f("Дата на издаване / Date of issue", "01.01.2024") +
      '</div></div><div class="mrz">IDBGR000000000&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;<br>0000000M0000000BGR&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;0<br>IVANOV&lt;&lt;IVAN&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</div><div class="nds-wm" aria-hidden="true"><span>ОБРАЗЕЦ</span><span>ОБРАЗЕЦ</span></div></div></figure></div>' +
      '<ol class="nds-leg">' + ["Трите имена – да съвпадат с имената в кандидатурата", "ЕГН", "Валидност – картата да не е изтекла", "Номер на документа", "Постоянен адрес (на гърба)"].map(function (t, i) { return '<li><i class="nds-mk">' + (i + 1) + "</i>" + t + "</li>"; }).join("") + "</ol>" +
      '<ul class="nds-tips"><li>Снимайте цялата карта – да се виждат и четирите ъгъла.</li><li>Без отблясък от лампа или светкавица; текстът да се чете.</li><li>Без пръсти върху надписите; върху тъмна, равна повърхност.</li><li>Може снимка от телефона или PDF от скенер.</li></ul>';
  }

  function payslipHtml(cc) {
    var c = C[cc] || C.BG;
    return '<div class="nds-tabs" role="tablist" aria-label="Държава">' + ORDER.map(function (k) { return '<button type="button" role="tab" data-cc="' + k + '" aria-selected="' + (k === cc) + '" class="' + (k === cc ? "on" : "") + '"><span class="fl" aria-hidden="true">' + C[k].f + "</span>" + C[k].n + "</button>"; }).join("") + "</div>" +
      '<div class="nds-intro"><p><b>' + c.n + ":</b> фишът се казва <b>" + esc(c.name) + "</b>.</p><p>" + esc(c.how) + '</p></div><p class="nds-hint">Докоснете образец, за да го увеличите.</p>' +
      '<div class="nds-vs n' + c.v.length + '">' + c.v.map(paper).join("") + "</div>" +
      '<h4 class="nds-lh">Какво трябва да се вижда на фиша</h4><ol class="nds-leg">' + LEG.map(function (t, i) { return '<li><i class="nds-mk">' + (i + 1) + "</i>" + t + "</li>"; }).join("") + "</ol>" +
      '<ul class="nds-tips"><li>' + esc(c.tip) + "</li><li>Един файл = един месец. Качете целия фиш – без отрязани краища.</li><li>Образците са нарисувани от нас по реалната подредба и са с измислени данни. Вашият фиш може да е с други цветове и лого – важни са петте неща по-горе.</li></ul>";
  }

  var CSS =
    ".nds-ov{position:fixed;inset:0;z-index:1400;display:flex;align-items:stretch;justify-content:center;background:rgba(24,3,8,.78);padding:max(10px,env(safe-area-inset-top)) 10px max(10px,env(safe-area-inset-bottom));font-family:'Roboto Condensed',Roboto,Arial,sans-serif;color:#fff3dc;animation:ndsIn .18s ease-out}" +
    "@keyframes ndsIn{from{opacity:0}to{opacity:1}}" +
    ".nds-box{position:relative;display:flex;flex-direction:column;width:min(1180px,100%);max-height:100%;border-radius:22px;border:1.5px solid #e2b765;background:linear-gradient(165deg,#6d0f24,#3a0611 70%);box-shadow:0 20px 60px rgba(0,0,0,.55);overflow:hidden}" +
    ".nds-hd{display:flex;align-items:center;gap:12px;padding:14px 16px;border-bottom:1px solid rgba(237,196,122,.35);flex:none}" +
    ".nds-hd h3{margin:0;font:700 21px/1.2 'PT Serif',Georgia,serif;color:#f6d58e;flex:1;min-width:0}" +
    ".nds-x{flex:none;width:44px;height:44px;border-radius:50%;border:1.5px solid #e2b765;background:rgba(255,240,210,.1);color:#fff3dc;font-size:24px;line-height:1;cursor:pointer}" +
    ".nds-bd{overflow:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:14px 16px 22px}" +
    ".nds-tabs{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:2px 0 12px;position:sticky;top:-14px;z-index:3;background:linear-gradient(180deg,#650e21 78%,transparent)}.nds-tabs::-webkit-scrollbar{display:none}" +
    ".nds-tabs button{flex:none;display:flex;align-items:center;gap:8px;min-height:44px;padding:0 15px;border-radius:22px;border:1.5px solid rgba(237,196,122,.55);background:rgba(255,240,210,.08);color:#fff3dc;font:700 16px/1 inherit;font-family:inherit;cursor:pointer;white-space:nowrap}" +
    ".nds-tabs button.on{background:linear-gradient(180deg,#f3d58f,#d6a447);color:#3a0a12;border-color:#fff0c2}" +
    ".nds-tabs .fl{font-size:20px;font-family:'Apple Color Emoji','Segoe UI Emoji','Noto Color Emoji',sans-serif}" +
    ".nds-intro p{margin:0 0 8px;font-size:16.5px;line-height:1.45;color:#fbe9c8}.nds-intro b{color:#f6d58e}" +
    ".nds-hint{margin:2px 0 10px;font-size:13.5px;color:#d9bf94}" +
    ".nds-vs{display:grid;gap:16px;grid-template-columns:repeat(3,minmax(0,1fr));align-items:start}.nds-vs.n2{grid-template-columns:repeat(2,minmax(0,1fr))}" +
    "@media (max-width:900px){.nds-vs,.nds-vs.n2{grid-template-columns:1fr}}" +
    ".nds-v{margin:0;min-width:0}.nds-v figcaption{display:flex;flex-direction:column;gap:2px;margin:0 0 7px}.nds-v figcaption b{font-size:16.5px;color:#f6d58e}.nds-v figcaption span{font-size:14px;color:#e6d0a8}" +
    ".nds-pw{border-radius:10px;overflow:hidden;cursor:zoom-in;outline-offset:3px;box-shadow:0 8px 22px rgba(0,0,0,.45)}" +
    ".nds-pw.zoom{overflow:auto;cursor:zoom-out;-webkit-overflow-scrolling:touch}.nds-pw.zoom .nds-p{width:860px}" +
    ".nds-vs .nds-v.big{grid-column:1/-1}" +
    ".nds-p{position:relative;container-type:inline-size;background:#fff;color:#1b1b1b;font-family:Arial,'Helvetica Neue',sans-serif}" +
    ".nds-pi{position:relative;font-size:9px;font-size:1.86cqw;line-height:1.32;padding:3.4em 3.2em 3em;overflow:hidden}" +
    ".nds-p.b{background:#fbfbf6}.nds-p.b .nds-pi{font-family:'Courier New',Courier,monospace;letter-spacing:-.02em}" +
    ".nds-p.c{background:#f6f8fb}.nds-p.c .nds-pi{font-family:Roboto,'Segoe UI',Arial,sans-serif}" +
    ".nds-h{display:flex;justify-content:space-between;gap:2em;margin:0 0 1.2em}.nds-h>div{display:flex;flex-direction:column;min-width:0}.nds-h .r{text-align:right;align-items:flex-end}.nds-h b{font-size:1.25em}.nds-h span{color:#444}" +
    ".nds-ttl{font-size:1.7em;font-weight:700;margin:0 0 .7em;padding-bottom:.35em;border-bottom:.14em solid #1b1b1b;display:flex;justify-content:space-between;align-items:baseline;gap:1em}.nds-ttl small{font-size:.62em;font-weight:400}" +
    ".nds-kv{display:grid;gap:0;margin:0 0 1.1em;border:.08em solid #777;border-right:0;border-bottom:0}.nds-kv>div{padding:.35em .5em;border-right:.08em solid #777;border-bottom:.08em solid #777;min-width:0}.nds-kv small{display:block;font-size:.78em;color:#555}.nds-kv b{display:block;font-weight:700;overflow-wrap:anywhere}" +
    ".nds-p.c .nds-kv{border:0;gap:.6em}.nds-p.c .nds-kv>div{border:0;border-radius:.6em;background:#e7ecf3}" +
    ".nds-tb{width:100%;border-collapse:collapse;margin:0 0 1.1em}.nds-tb th{text-align:left;font-size:.85em;padding:.35em .45em;background:#e4e4e4;border-bottom:.1em solid #555}.nds-tb td{padding:.32em .45em;border-bottom:.06em solid #cfcfcf;vertical-align:top}.nds-tb .r{text-align:right;white-space:nowrap}" +
    ".nds-tb tr.tot td{font-weight:700;border-top:.1em solid #333;background:#f1f1f1}.nds-tb tr.net td{font-weight:700;font-size:1.12em;background:#dff0d8;border-top:.14em solid #2c6b1f;border-bottom:.14em solid #2c6b1f}" +
    ".nds-p.b .nds-tb th{background:#e9e9dd}.nds-p.c .nds-tb th{background:#22406b;color:#fff;border:0}.nds-p.c .nds-tb tr.net td{background:#d9ecff;border-color:#22406b}" +
    ".nds-2c{display:grid;grid-template-columns:1fr 1fr;gap:1.4em}" +
    ".nds-net{display:flex;justify-content:space-between;align-items:center;gap:1em;margin:0 0 1.1em;padding:.7em .9em;border:.14em solid #2c6b1f;background:#dff0d8;font-weight:700}.nds-net b{font-size:1.5em;white-space:nowrap}.nds-p.c .nds-net{border:0;border-radius:.8em;background:#22406b;color:#fff}" +
    ".nds-ft{margin-top:.6em;font-size:.82em;color:#666;text-align:center}" +
    ".nds-mk{display:inline-grid;place-items:center;width:1.5em;height:1.5em;margin:0 0 0 .35em;border-radius:50%;background:#b3122d;color:#fff;font:700 .82em/1 Arial,sans-serif;font-style:normal;vertical-align:.1em;flex:none}" +
    ".nds-wm{position:absolute;inset:0;display:flex;flex-direction:column;justify-content:space-around;align-items:center;pointer-events:none;overflow:hidden}.nds-wm span{transform:rotate(-24deg);font:700 7.2em/1 Arial,sans-serif;letter-spacing:.12em;color:rgba(179,18,45,.13);white-space:nowrap}" +
    ".nds-lh{margin:18px 0 8px;font:700 18px/1.2 'PT Serif',Georgia,serif;color:#f6d58e}" +
    ".nds-leg{list-style:none;margin:0 0 12px;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:8px}.nds-leg li{display:flex;align-items:center;gap:9px;padding:9px 12px;border-radius:12px;background:rgba(255,240,210,.09);border:1px solid rgba(237,196,122,.3);font-size:15.5px}.nds-leg .nds-mk{margin:0;font-size:14px;width:26px;height:26px}" +
    ".nds-tips{list-style:disc;margin:0;padding:0 0 0 20px;font-size:15px;line-height:1.5;color:#f0dcb8}.nds-tips li{margin:0 0 5px}" +
    ".nds-ids{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px;margin:6px 0 14px}@media (max-width:760px){.nds-ids{grid-template-columns:1fr}}" +
    ".nds-id{position:relative;container-type:inline-size;aspect-ratio:1.585;border-radius:4.2% / 6.6%;border:2px dashed #b98a3c;background:linear-gradient(135deg,#fdf6e9,#f1e2c9);color:#3a1a14;overflow:hidden;box-shadow:0 8px 22px rgba(0,0,0,.4);font-family:Arial,sans-serif}" +
    ".nds-id>*{font-size:10px;font-size:2.5cqw}.nds-id .top{padding:1em 1.4em .6em;font-weight:700;font-size:2.7cqw;color:#7a0f22;border-bottom:.1em solid #d8bd8d}.nds-id .top small{display:block;font-weight:400;font-size:.78em;color:#8a6a4a}" +
    ".nds-id .body{display:flex;gap:1.4em;padding:1em 1.4em}.nds-id.back .body{padding-top:1.6em}.nds-id .ph{flex:none;width:24%}.nds-id .ph svg{display:block;width:100%;height:auto;border-radius:.4em}" +
    ".nds-id .fs{flex:1;min-width:0;display:grid;grid-template-columns:1fr 1fr;gap:.55em 1.2em;align-content:start}.nds-id .f{min-width:0}.nds-id .f small{display:block;font-size:.72em;color:#8a6a4a;line-height:1.15}.nds-id .f b{display:flex;align-items:center;font-size:1.02em;line-height:1.2;overflow-wrap:anywhere}" +
    ".nds-id.back .fs .f:nth-child(2){grid-column:1/-1}.nds-id .sig{position:absolute;left:1.4em;bottom:1em;width:24%;padding-top:.3em;border-top:.1em solid #8a6a4a;font-size:1.9cqw;color:#8a6a4a;text-align:center;font-style:italic}" +
    ".nds-id .mrz{position:absolute;left:0;right:0;bottom:0;padding:.7em 1.4em;background:rgba(255,255,255,.55);font:700 2.35cqw/1.35 'Courier New',monospace;letter-spacing:.06em;color:#5b4636;white-space:nowrap;overflow:hidden}" +
    ".nds-id .nds-wm span{font-size:13cqw}" +
    "@media (max-width:600px){.nds-hd h3{font-size:18px}.nds-bd{padding:12px 12px 20px}.nds-intro p{font-size:15.5px}.nds-ov{padding-left:6px;padding-right:6px}}";

  var ov = null, lastFocus = null;
  function close() { if (!ov) return; ov.remove(); ov = null; document.removeEventListener("keydown", onKey, true); if (lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch (e) {} }
  function onKey(e) { if (e.key === "Escape") { e.stopPropagation(); close(); } }
  function render(kind, cc) {
    var bd = ov.querySelector(".nds-bd"), h = ov.querySelector(".nds-hd h3");
    if (kind === "id") { h.textContent = "Образец – лична карта"; bd.innerHTML = idHtml(); }
    else { h.textContent = "Образец – фиш за заплата"; bd.innerHTML = payslipHtml(cc); var on = bd.querySelector(".nds-tabs .on"); if (on && on.scrollIntoView) try { on.scrollIntoView({ inline: "center", block: "nearest" }); } catch (e) {} }
    bd.scrollTop = 0;
  }
  function open(kind, cc) {
    if (!document.getElementById("nds-css")) { var st = document.createElement("style"); st.id = "nds-css"; st.textContent = CSS; document.head.appendChild(st); }
    lastFocus = document.activeElement;
    if (!ov) {
      ov = document.createElement("div"); ov.className = "nds-ov"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true"); ov.setAttribute("aria-label", "Образец на документ");
      ov.innerHTML = '<div class="nds-box"><div class="nds-hd"><h3></h3><button type="button" class="nds-x" aria-label="Затвори">×</button></div><div class="nds-bd"></div></div>';
      document.body.appendChild(ov);
      ov.addEventListener("click", function (e) {
        if (e.target === ov || e.target.closest(".nds-x")) return close();
        var t = e.target.closest(".nds-tabs button"); if (t) return render("payslip", t.getAttribute("data-cc"));
        var p = e.target.closest(".nds-pw"); if (p) { var z = p.classList.toggle("zoom"); p.closest(".nds-v").classList.toggle("big", z); if (z) { p.scrollLeft = 0; try { p.scrollIntoView({ block: "nearest" }); } catch (x) {} } }
      });
      ov.addEventListener("keydown", function (e) { if ((e.key === "Enter" || e.key === " ") && e.target.classList && e.target.classList.contains("nds-pw")) { e.preventDefault(); e.target.click(); } });
      document.addEventListener("keydown", onKey, true);
    }
    render(kind, cc || "BG");
    try { ov.querySelector(".nds-x").focus(); } catch (e) {}
  }
  window.NDSamples = { open: open, close: close, countries: ORDER.map(function (k) { return [k, C[k].n, C[k].f]; }) };
})();
