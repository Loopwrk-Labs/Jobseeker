/* Jobseeker: kalkulator bruto/neto (Srbija 2026) + contractor/paušal + godišnje/satnica → mesečno.
   Čista logika je u CALC (testabilna), UI vezivanje je na dnu. */
(function (root) {
  "use strict";

  // Parametri za zarade isplaćene u 2026. (izvori u README / commit poruci)
  var P = {
    year: 2026,
    nonTaxable: 34221,      // neoporezivi iznos zarade, RSD mesečno (2027: 37.369)
    taxRate: 0.10,          // porez na zarade
    empContrib: 0.199,      // zaposleni: PIO 14% + zdravstvo 5,15% + nezaposlenost 0,75%
    erContrib: 0.1515,      // poslodavac: PIO 10% + zdravstvo 5,15%
    minBase: 51297,         // najniža mesečna osnovica doprinosa 2026
    maxBase: 732820,        // najviša mesečna osnovica doprinosa 2026
    pausalLimit: 6000000,   // godišnji limit prometa za paušalce, RSD
    // Godišnji porez na dohodak: prag = 3 prosečne godišnje zarade. Poslednji objavljeni (za 2025): 5.439.096 RSD.
    annualThreshold: 5439096,
    avgAnnual: 1813032,
    soleProfitTax: 0.10,    // preduzetnik knjigaš: porez na dobit (prihodi od samostalne delatnosti)
    corpTax: 0.15,          // DOO: porez na dobit pravnih lica
    dividendTax: 0.15,      // porez na dividendu za fizičko lice rezidenta
    minWageGross: 88265     // minimalna bruto zarada 2026 za mesec od 176 sati
  };

  // Gruba procena godišnjeg poreza na dohodak za zaposlene (ZPDG čl. 87–88):
  // osnovica = godišnji neto − prag; lični odbitak 40% prosečne godišnje zarade (najviše 50% osnovice);
  // 10% do 6 prosečnih godišnjih zarada, 15% iznad. Mlađima od 40 (na dan 31.12.) osnovica se dodatno
  // umanjuje za još tri prosečne godišnje zarade. Bez odbitka za izdržavane članove.
  function annualTax(monthlyNet, under40) {
    var base = monthlyNet * 12 - P.annualThreshold * (under40 ? 2 : 1);
    if (base <= 0) return 0;
    var taxable = base - Math.min(0.4 * P.avgAnnual, 0.5 * base);
    var band = 6 * P.avgAnnual; // 10% na oporezivi dohodak do 6 prosečnih godišnjih zarada, 15% iznad (ZPDG čl. 88)
    return Math.min(taxable, band) * 0.10 + Math.max(0, taxable - band) * 0.15;
  }

  function clampBase(g) { return Math.min(Math.max(g, P.minBase), P.maxBase); }

  // Bruto 1 → sve stavke
  function fromGross1(g1) {
    g1 = Math.max(0, g1);
    var base = g1 > 0 ? clampBase(g1) : 0;
    var empC = base * P.empContrib;
    var tax = Math.max(0, g1 - P.nonTaxable) * P.taxRate;
    var net = g1 - empC - tax;
    var erC = base * P.erContrib;
    return { gross1: g1, gross2: g1 + erC, net: net, tax: tax, empContrib: empC, erContrib: erC, minBaseApplied: g1 > 0 && g1 < P.minBase, maxBaseApplied: g1 > P.maxBase };
  }

  // Inverzija bisekcijom (funkcije su monotone)
  function solve(target, key) {
    if (target <= 0) return fromGross1(0);
    var lo = 0, hi = target * 3 + 100000;
    for (var i = 0; i < 100; i++) {
      var mid = (lo + hi) / 2;
      if (fromGross1(mid)[key] < target) lo = mid; else hi = mid;
    }
    return fromGross1((lo + hi) / 2);
  }
  function fromNet(n) { return solve(n, "net"); }
  function fromGross2(g2) { return solve(g2, "gross2"); }

  // Godišnje / satnica → mesečno
  function toMonthly(amount, period, hoursPerWeek) {
    if (period === "year") return amount / 12;
    if (period === "hour") return amount * (hoursPerWeek || 40) * 52 / 12;
    return amount;
  }

  // ---- Contractor oblici: mesečni prihod u RSD → šta ostaje ----
  function base(monthlyRsd, o) {
    var fees = monthlyRsd * ((o.feePct || 0) / 100);
    return { gross: monthlyRsd, fees: fees, annualTurnover: monthlyRsd * 12 };
  }

  // Paušal: fiksni porez i doprinosi po rešenju Poreske uprave; limit 6 mil. godišnje.
  function pausal(monthlyRsd, o) {
    var b = base(monthlyRsd, o);
    var pausal = o.pausalMonthly || 0, acct = o.accountantPausal || 0;
    var net = monthlyRsd - b.fees - pausal - acct;
    return { form: "pausal", gross: monthlyRsd, net: net, annualTurnover: b.annualTurnover, overLimit: b.annualTurnover > P.pausalLimit, limitUsage: b.annualTurnover / P.pausalLimit,
      rows: [["Prihod (fakturisano)", monthlyRsd], ["Provizije: platforma, isplata, konverzija", b.fees], ["Paušal: porez + doprinosi", pausal], ["Knjigovođa", acct]] };
  }

  // Preduzetnik knjigaš sa ličnom zaradom: lična zarada se oporezuje kao plata, a ostatak dobiti 10% i dalje je slobodan.
  function knjige(monthlyRsd, o) {
    var b = base(monthlyRsd, o);
    var acct = (o.accountantKnjige || 0) + (o.vatKnjige ? (o.vatExtra || 0) : 0);
    var other = o.otherKnjige || 0;
    var lz = fromGross1(o.lzGross || 0);
    var lzCost = lz.gross2 - lz.net;
    var profit = monthlyRsd - b.fees - acct - other - lz.gross2;
    var tax = Math.max(0, profit) * P.soleProfitTax;
    var net = lz.net + profit - tax;
    return { form: "knjige", gross: monthlyRsd, net: net, profit: profit, annualTurnover: b.annualTurnover, vat: !!o.vatKnjige,
      rows: [["Prihod (fakturisano)", monthlyRsd], ["Provizije: platforma, isplata, konverzija", b.fees], ["Knjigovođa" + (o.vatKnjige ? " (sa PDV evidencijom)" : ""), acct], ["Ostali troškovi firme", other],
        ["Lična zarada: porez + doprinosi", lzCost], ["Porez na dobit 10%", tax]] };
  }

  // DOO: plata direktora, porez na dobit 15%, ostatak kao dividenda uz porez 15%.
  function doo(monthlyRsd, o) {
    var b = base(monthlyRsd, o);
    var acct = (o.accountantDoo || 0) + (o.vatDoo ? (o.vatExtra || 0) : 0);
    var other = o.otherDoo || 0;
    var dir = fromGross1(o.dirGross || 0);
    var dirCost = dir.gross2 - dir.net;
    var profit = monthlyRsd - b.fees - acct - other - dir.gross2;
    var corp = Math.max(0, profit) * P.corpTax;
    var div = profit - corp;
    var divTax = Math.max(0, div) * P.dividendTax;
    var net = dir.net + div - divTax;
    return { form: "doo", gross: monthlyRsd, net: net, profit: profit, annualTurnover: b.annualTurnover, vat: !!o.vatDoo,
      rows: [["Prihod (fakturisano)", monthlyRsd], ["Provizije: platforma, isplata, konverzija", b.fees], ["Knjigovođa" + (o.vatDoo ? " (sa PDV evidencijom)" : ""), acct], ["Ostali troškovi firme", other],
        ["Plata direktora: porez + doprinosi", dirCost], ["Porez na dobit 15%", corp], ["Porez na dividendu 15%", divTax]] };
  }

  // Frilenser bez firme (fizičko lice, samooporezivanje kvartalno). Bira povoljniji model A/B.
  // A: normirani 110.647/kvartal, porez 20%; B: 66.733 + 34% prihoda, porez 10%. PIO 24% (B: min 36.934/kv.), zdravstvo 10,3% (min 7.003/kv.) ako nisi osiguran po drugom osnovu.
  var FR = { aFixed: 110647, bFixed: 66733, bPct: 0.34, aTax: 0.20, bTax: 0.10, pio: 0.24, health: 0.103, bPioMinQ: 36934, healthMinQ: 7003 };
  function frilenser(monthlyRsd, o) {
    var b = base(monthlyRsd, o);
    var q = (monthlyRsd - b.fees) * 3; // prihod u kvartalu, posle provizija
    function model(m) {
      var norm = m === "A" ? FR.aFixed : FR.bFixed + FR.bPct * q;
      var osn = Math.max(0, q - norm);
      var tax = osn * (m === "A" ? FR.aTax : FR.bTax);
      var pio = osn * FR.pio; if (m === "B") pio = Math.max(pio, FR.bPioMinQ);
      var health = o.insuredElsewhere ? 0 : Math.max(osn * FR.health, FR.healthMinQ);
      return { m: m, tax: tax / 3, pio: pio / 3, health: health / 3, total: (tax + pio + health) / 3 };
    }
    var A = model("A"), B = model("B"), best = A.total <= B.total ? A : B;
    var net = monthlyRsd - b.fees - best.total;
    return { form: "frilenser", gross: monthlyRsd, net: net, model: best.m, annualTurnover: b.annualTurnover,
      rows: [["Prihod (fakturisano)", monthlyRsd], ["Provizije: platforma, isplata, konverzija", b.fees], ["Porez (model " + best.m + ")", best.tax], ["PIO doprinos 24%", best.pio], ["Zdravstveno 10,3%", best.health]] };
  }

  // Načini isplate: procena ukupnih provizija u % (prijem + konverzija + isplata). Uvek se može prepraviti ručno.
  var CHANNELS = {
    bank:     { label: "Direktno na banku (SWIFT)", pct: 1.0, note: "Banka obično uzima naknadu za priliv i razliku u kursu pri konverziji." },
    wise:     { label: "Wise", pct: 1.0, note: "Wise konvertuje po srednjem kursu uz proviziju od oko 0,6–0,8% i malu fiksnu naknadu." },
    payoneer: { label: "Payoneer → banka", pct: 3.0, note: "Payoneer: prijem na račun u stranoj valuti do 1%, isplata na banku uz konverziju 1,2–4%." },
    payoneerAtm: { label: "Payoneer kartica / bankomat", pct: 2.8, atm: true, note: "Payoneer kartica: 2,50 EUR po podizanju + do 1,8% (bez konverzije), do 3,5% uz konverziju; godišnja članarina 29,95 USD." },
    paypal:   { label: "PayPal", pct: 8.0, note: "PayPal: komercijalna uplata oko 3,49% + fiksno + dodatak za inostranstvo, plus 3–4% na konverziju valute." }
  };

  var FORMS = { pausal: pausal, knjige: knjige, doo: doo, frilenser: frilenser };
  var FORM_LABEL = { pausal: "Paušal", knjige: "Preduzetnik (knjige)", doo: "DOO", frilenser: "Frilenser, bez firme" };
  // stara imena (contractor) i dalje rade
  function contractor(monthlyRsd, o) { return pausal(monthlyRsd, o); }

  var CALC = { P: P, FR: FR, CHANNELS: CHANNELS, pausal: pausal, knjige: knjige, doo: doo, frilenser: frilenser, annualTax: annualTax, parseNum: parseNum, fromGross1: fromGross1, fromNet: fromNet, fromGross2: fromGross2, toMonthly: toMonthly, contractor: contractor };
  if (typeof module !== "undefined" && module.exports) { module.exports = CALC; return; }
  root.JobseekerCalc = CALC;


  // ---------------- UI ----------------
  // Prihvata "4000", "4.000", "4 000", "4,000", "3.500,50", "1,5": tačka/zarez ispred tačno 3 cifre je hiljadarka.
  function parseNum(raw) {
    var t = String(raw || "").replace(/[\s ']/g, "");
    if (!t) return 0;
    var lastDot = t.lastIndexOf("."), lastComma = t.lastIndexOf(",");
    if (lastDot >= 0 && lastComma >= 0) {
      var dec = lastDot > lastComma ? "." : ",";
      t = t.split(dec === "." ? "," : ".").join("").replace(dec, ".");
    } else {
      var sep = lastDot >= 0 ? "." : lastComma >= 0 ? "," : "";
      if (sep) {
        var parts = t.split(sep);
        var thousands = parts.length > 2 || (parts[1].length === 3 && parts[0].length <= 3 && parts[0] !== "0");
        t = thousands ? parts.join("") : parts.join(".");
      }
    }
    var v = parseFloat(t);
    return isFinite(v) ? v : 0;
  }

  function fromMonthly(monthly, period, hoursPerWeek) {
    if (period === "year") return monthly * 12;
    if (period === "hour") return monthly * 12 / 52 / (hoursPerWeek || 40);
    return monthly;
  }

  var LS_KEY = "jobseeker.calc.v3";
  var DEFAULTS = {
    platformPct: 0, channelPct: 1, atmPerMonth: 2, hours: 40, markup: 15,
    pausalMonthly: 60000,
    accountantPausal: 6000,
    lzGross: 51297, accountantKnjige: 15000, otherKnjige: 3000,
    dirGross: 88265, accountantDoo: 25000, otherDoo: 5000,
    vatExtra: 8000
  };
  var KEYS = Object.keys(DEFAULTS);
  var CHECKS = ["vatKnjige", "vatDoo", "insuredElsewhere", "under40"];
  var FALLBACK_RATES = { EUR: 117.2, USD: 101, GBP: 134 };
  var CONTR = ["pausal", "knjige", "doo", "frilenser"];

  function load() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(LS_KEY) || "{}"); } catch (e) { s = {}; }
    if (!s || typeof s !== "object") s = {};
    // prenesi stara podešavanja (v2)
    try { var old = JSON.parse(localStorage.getItem("jobseeker.calc.v2") || "{}"); if (s.pausalMonthly == null && old.pausalMonthly != null) { s.pausalMonthly = old.pausalMonthly; s.markup = old.markup; s.hours = old.hours; } } catch (e) { /* ignore */ }
    // Ranije je knjigovođa za paušal bio 0; zameni tu staru podrazumevanu vrednost procenom.
    if (s.acctV !== 2 && s.accountantPausal === 0) delete s.accountantPausal;
    var out = Object.assign({}, DEFAULTS);
    KEYS.forEach(function (k) { if (typeof s[k] === "number" && isFinite(s[k])) out[k] = s[k]; });
    CHECKS.forEach(function (k) { out[k] = !!s[k]; });
    out.channel = CHANNELS[s.channel] ? s.channel : "bank";
    out.acctV = 2;
    return out;
  }
  function save(st) { try { localStorage.setItem(LS_KEY, JSON.stringify(st)); } catch (e) { /* radi i bez storage-a */ } }

  function num(el) { return parseNum(el && el.value); }
  function fmt(v, cur) {
    var digits = Math.abs(v) < 100 && cur !== "RSD" ? 2 : 0;
    return new Intl.NumberFormat("sr-RS", { maximumFractionDigits: digits, minimumFractionDigits: 0 }).format(v) + " " + cur;
  }
  function niceRound(v) { return v >= 1000 ? Math.round(v / 50) * 50 : v >= 100 ? Math.round(v) : Math.round(v * 2) / 2; }
  function esc(t) { return String(t).replace(/[&<>"]/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]; }); }

  // Kratko objašnjenje za svaki red tabele (umesto dugog pasusa ispod kalkulatora).
  var TIPS = [
    ["Neto", "Ono što dobiješ na račun posle poreza i doprinosa."],
    ["Ostaje ti", "Ono što ti ostaje posle svih poreza, doprinosa, provizija i troškova firme."],
    ["Bruto 1", "Bruto plata iz ugovora: neto + porez + doprinosi zaposlenog."],
    ["Bruto 2", "Ukupan trošak firme: bruto plata + doprinosi poslodavca 15,15%."],
    ["Porez 10%", "10% na bruto umanjen za neoporezivi iznos 34.221 RSD (od 1.1.2027: 37.369 RSD)."],
    ["Doprinosi zaposlenog", "PIO 14% + zdravstvo 5,15% + nezaposlenost 0,75%, na osnovicu od 51.297 do 732.820 RSD."],
    ["Doprinosi poslodavca", "PIO 10% + zdravstvo 5,15%. Plaća ih firma, iznad bruto plate."],
    ["Prihod", "Iznos fakture, pre svih troškova."],
    ["Provizije", "Platforma + isplata i konverzija. Procene; tačne upiši u „Troškovi i isplata“."],
    ["Paušal", "Fiksni porez i doprinosi po rešenju Poreske uprave. Limit prometa: 6 mil. RSD godišnje."],
    ["Knjigovođa", "Procena; svoju cenu upiši u „Troškovi i isplata“."],
    ["Ostali troškovi", "Banka, softver, APR. Procena."],
    ["Lična zarada", "Lična zarada preduzetnika se oporezuje kao plata."],
    ["Plata direktora", "Plata direktora se oporezuje kao plata."],
    ["Porez na dobit 10%", "Preduzetnik na knjigama: 10% na dobit posle lične zarade i troškova; ostatak podižeš bez dodatnog poreza."],
    ["Porez na dobit 15%", "DOO: porez na dobit pravnih lica."],
    ["Porez na dividendu", "15% kad dobit isplatiš sebi kao dividendu."],
    ["Porez (model", "Frilenser: model A (normirani 110.647 RSD kvartalno, porez 20%) ili B (66.733 RSD + 34%, porez 10%). Bira se povoljniji."],
    ["PIO", "Penzijsko, 24% na oporezivu osnovicu."],
    ["Zdravstveno", "10,3%, najmanje 7.003 RSD kvartalno; 0 ako si osiguran po drugom osnovu."]
  ];
  function tipFor(label) { for (var i = 0; i < TIPS.length; i++) if (label.indexOf(TIPS[i][0]) === 0) return TIPS[i][1]; return ""; }
  function labelCell(label) {
    var t = tipFor(label);
    return "<td>" + esc(label) + (t ? ' <span class="calc-i" data-tip="' + esc(t) + '">i</span>' : "") + "</td>";
  }

  var MODE_LABEL = { emp: "Plata (zaposlen)", pausal: "Paušal", knjige: "Preduzetnik (knjige)", doo: "DOO", frilenser: "Frilenser, bez firme" };
  var MODES = ["emp", "pausal", "frilenser", "knjige", "doo"];

  function init() {
    var form = document.getElementById("calc");
    if (!form) return;
    var $ = function (id) { return document.getElementById(id); };
    var fx = {}; var offer = null;
    try { fx = JSON.parse(form.getAttribute("data-fx") || "{}"); } catch (e) { fx = {}; }
    try { offer = form.getAttribute("data-offer") ? JSON.parse(form.getAttribute("data-offer")) : null; } catch (e) { offer = null; }
    var offerKind = form.getAttribute("data-offer-kind") || "gross1";
    var nbs = Object.assign({}, FALLBACK_RATES, (fx && fx.rates) || {});
    var st = load();
    var manualAmount = false;
    var OFFER_WORD = offer && offer.estimate ? "Tržište" : "Oglas";

    KEYS.forEach(function (k) { if ($(k)) $(k).value = st[k]; });
    CHECKS.forEach(function (k) { if ($(k)) $(k).checked = st[k]; });
    if ($("channel")) $("channel").value = st.channel;
    function setRates() { ["EUR", "USD", "GBP"].forEach(function (c) { $("rate" + c).value = Math.round(nbs[c] * 10000) / 10000; }); }
    setRates();

    function rate(cur) { return cur === "RSD" ? 1 : num($("rate" + cur)) || nbs[cur] || FALLBACK_RATES[cur]; }

    function opts() {
      var ch = CHANNELS[$("channel").value] || CHANNELS.bank;
      var atmFee = ch.atm ? (num($("atmPerMonth")) || 0) * 2.5 * rate("EUR") : 0; // 2,50 EUR po podizanju
      return {
        feePct: (num($("platformPct")) || 0) + (num($("channelPct")) || 0),
        atmFee: atmFee,
        pausalMonthly: num($("pausalMonthly")), accountantPausal: num($("accountantPausal")),
        lzGross: num($("lzGross")), accountantKnjige: num($("accountantKnjige")), otherKnjige: num($("otherKnjige")), vatKnjige: $("vatKnjige").checked,
        dirGross: num($("dirGross")), accountantDoo: num($("accountantDoo")), otherDoo: num($("otherDoo")), vatDoo: $("vatDoo").checked,
        vatExtra: num($("vatExtra")), insuredElsewhere: $("insuredElsewhere").checked
      };
    }

    // Fiksna ATM naknada ide u provizije: preračunata kao dodatni % na iznos.
    function runForm(f, monthlyRsd, o) {
      var oo = Object.assign({}, o);
      if (o.atmFee && monthlyRsd > 0) oo.feePct = o.feePct + o.atmFee / monthlyRsd * 100;
      return FORMS[f](monthlyRsd, oo);
    }

    // Sve se svodi na isto: koliko firmu košta mesečno (RSD). Za fakturu je to sam iznos fakture.
    function costOf(monthlyRsd, kind) {
      if (kind === "invoice" || kind === "gross2") return monthlyRsd;
      return (kind === "net" ? fromNet(monthlyRsd) : fromGross1(monthlyRsd)).gross2;
    }
    function fromCost(cost, kind) {
      if (kind === "invoice" || kind === "gross2") return cost;
      var r = fromGross2(cost);
      return kind === "net" ? r.net : r.gross1;
    }

    function calcMode(mode, cost, o) {
      if (mode === "emp") {
        var r = fromGross2(cost);
        return { form: "emp", net: r.net, emp: r, rows: [
          ["Neto (na ruke)", r.net, true],
          ["Bruto 1 (bruto plata)", r.gross1],
          ["Bruto 2 (trošak firme)", r.gross2],
          ["Porez 10%", r.tax],
          ["Doprinosi zaposlenog 19,9%", r.empContrib],
          ["Doprinosi poslodavca 15,15%", r.erContrib]
        ] };
      }
      var c = runForm(mode, cost, o);
      c.rows = [["Ostaje ti (neto)", c.net, true]].concat(c.rows);
      return c;
    }
    function allModes(cost, o) {
      var out = {};
      MODES.forEach(function (m) { out[m] = calcMode(m, cost, o); });
      return out;
    }
    function bestOf(res, onlyContract) {
      var best = null;
      MODES.forEach(function (m) {
        if (onlyContract && m === "emp") return;
        var r = res[m];
        if (m === "pausal" && r.overLimit) return;
        if (!best || r.net > res[best].net) best = m;
      });
      return best;
    }

    function cardsHtml(res, sel, best, other, ro, pickable) {
      return MODES.map(function (m) {
        var r = res[m];
        var over = m === "pausal" && r.overLimit;
        var tag = over ? "preko limita" : m === best ? "najviše ostaje" : m === "frilenser" ? "model " + r.model : m === "doo" ? "dividenda godišnje" : "";
        var cls = "calc-card" + (m === sel ? " on" : "") + (m === best ? " best" : "") + (over ? " void" : "");
        var inner = '<span class="cc-l">' + MODE_LABEL[m] + '</span><b class="cc-v">' + fmt(r.net / ro, other) + '</b><span class="cc-s">' + fmt(r.net, "RSD") + "</span>" + (tag ? '<span class="cc-t">' + tag + "</span>" : "");
        return pickable ? '<button type="button" class="' + cls + '" data-mode="' + m + '">' + inner + "</button>" : '<div class="' + cls + '">' + inner + "</div>";
      }).join("");
    }

    var lastKind = $("kind").value;

    function render() {
      KEYS.forEach(function (k) { if ($(k)) st[k] = num($(k)); });
      CHECKS.forEach(function (k) { if ($(k)) st[k] = $(k).checked; });
      st.channel = $("channel").value;
      save(st);

      var cur = $("currency").value;
      var period = $("period").value;
      var kind = $("kind").value;
      var hours = num($("hours")) || 40;
      var o = opts();

      $("hoursWrap").hidden = period !== "hour" && !(offer && offer.period === "hour");
      var ch = CHANNELS[st.channel] || CHANNELS.bank;
      $("atmWrap").hidden = !ch.atm;
      $("channelNote").textContent = ch.note;
      $("vatExtraWrap").hidden = !($("vatKnjige").checked || $("vatDoo").checked);

      // Oglas → cilj sa procentom iznad oglasa, preveden u vrstu iznosa koja je izabrana.
      var offerCost = 0, offerMinCost = 0;
      if (offer) {
        var basis = offer.max || offer.min;
        offerCost = costOf(toMonthly(basis, offer.period, hours) * rate(offer.currency), offerKind);
        if (offer.min && offer.min !== basis) offerMinCost = costOf(toMonthly(offer.min, offer.period, hours) * rate(offer.currency), offerKind);
        if (offer.target && !offer._used) {
          // Procena tržišta: počni od predložene mete umesto od procenta iznad oglasa.
          offer._used = true; manualAmount = true;
          $("amount").value = niceRound(fromMonthly(fromCost(costOf(toMonthly(offer.target, offer.period, hours) * rate(offer.currency), offerKind), kind) / rate(cur), period, hours));
        }
        if (!manualAmount) {
          var target = fromCost(offerCost * (1 + (num($("markup")) || 0) / 100), kind);
          $("amount").value = niceRound(fromMonthly(target / rate(cur), period, hours));
        }
      }

      var amount = num($("amount"));
      var monthly = toMonthly(amount, period, hours) * rate(cur);
      var cost = costOf(monthly, kind);
      var other = offer ? (offer.currency === "RSD" ? "EUR" : offer.currency) : (cur === "RSD" ? "EUR" : cur);
      var ro = rate(other);
      var res = allModes(cost, o);

      // Izabrani oblik: kad se iznos prebaci na fakturu, plata nema smisla i obrnuto.
      var sel = $("mode").value;
      if (kind !== lastKind) {
        if (kind === "invoice" && sel === "emp") sel = bestOf(res, true);
        if (kind !== "invoice" && lastKind === "invoice" && sel !== "emp") sel = "emp";
        lastKind = kind;
      }
      if (!res[sel]) sel = "emp";
      $("mode").value = sel;
      var best = bestOf(res, false);
      var mine = res[sel];

      // 1) Veliki odgovor
      var ans = '<div class="ca-k">' + (offer ? "Tvoja ponuda, na ruke" : "Na ruke") + ", " + MODE_LABEL[sel].toLowerCase() + "</div>" +
        '<div class="ca-v">' + fmt(mine.net / ro, other) + ' <span>mesečno</span></div>' +
        '<div class="ca-s">' + fmt(mine.net, "RSD") + " mesečno, " + fmt(mine.net * 12 / ro, other) + " godišnje</div>";
      if (offer && offerCost > 0) {
        var theirNet = calcMode(sel, offerCost, o).net;
        var d = mine.net - theirNet;
        ans += '<div class="ca-cmp">' + (offer.estimate ? "Gornja granica tržišta" : "Oglas") + ': <b>' + fmt(theirNet / ro, other) + "</b> na ruke, tvoja ponuda " + (d >= 0 ? "+" : "") + fmt(d / ro, other) + " (" + (d >= 0 ? "+" : "") + (theirNet > 0 ? Math.round((mine.net / theirNet - 1) * 100) : 0) + "%)</div>";
      }
      if (sel === "pausal" && mine.overLimit) ans += '<div class="ca-warn">Iznad limita za paušal (' + fmt(P.pausalLimit, "RSD") + " godišnje). Paušal radi do ≈ " + fmt(P.pausalLimit / 12 / ro, other) + " mesečno.</div>";
      $("calcAnswer").innerHTML = ans;

      // 2) Kartice: isti trošak firme u svih pet oblika
      $("cardsHead").innerHTML = "Isti trošak firme (" + fmt(cost / ro, other) + " mesečno) u svakom obliku: koliko ti ostaje <span class=\"faint\">klik bira oblik</span>";
      $("calcCards").innerHTML = cardsHtml(res, sel, best, other, ro, true);

      // 3) Kako je izračunato
      var html = [], notes = [];
      var skip = function (r, t) { return !r[2] && !r[1] && (!t || !t[1]); };
      if (offer) {
        var theirs = calcMode(sel, offerCost, o);
        $("calcHead").innerHTML = "<tr><th>Mesečno</th><th>" + OFFER_WORD + " " + other + "</th><th>Tvoja ponuda " + other + "</th><th>Tvoja ponuda RSD</th><th>Razlika</th></tr>";
        mine.rows.forEach(function (r, i) {
          var t = theirs.rows[i];
          if (skip(r, t)) return;
          var diff = r[1] - t[1];
          html.push("<tr" + (r[2] ? ' class="calc-strong"' : "") + ">" + labelCell(r[0]) +
            '<td class="mono salary-offer">' + fmt(t[1] / ro, other) + '</td><td class="mono">' + fmt(r[1] / ro, other) + '</td><td class="mono">' + fmt(r[1], "RSD") + "</td>" +
            '<td class="mono faint">' + (diff >= 0 ? "+" : "") + fmt(diff / ro, other) + "</td></tr>");
        });
        if (offerMinCost) notes.push((offer.estimate ? "Tržište" : "Oglas") + " je raspon; računato na gornju granicu. Donja granica daje " + fmt(calcMode(sel, offerMinCost, o).net / ro, other) + " na ruke mesečno.");
      } else {
        $("calcHead").innerHTML = "<tr><th>Mesečno</th><th>" + other + "</th><th>RSD</th><th>Godišnje " + other + "</th></tr>";
        mine.rows.forEach(function (r) {
          if (skip(r)) return;
          html.push("<tr" + (r[2] ? ' class="calc-strong"' : "") + ">" + labelCell(r[0]) + '<td class="mono">' + fmt(r[1] / ro, other) + '</td><td class="mono">' + fmt(r[1], "RSD") + '</td><td class="mono faint">' + fmt(r[1] * 12 / ro, other) + "</td></tr>");
        });
      }
      if (period !== "month") notes.push("Mesečni iznos: " + fmt(monthly / rate(cur), cur) + (period === "hour" ? " (" + hours + " h nedeljno × 52 / 12)" : " (godišnje / 12)") + ".");
      if (kind !== "invoice" && kind !== "gross2") notes.push("Ugovorni oblici su računati na isti ukupni trošak firme (bruto 2), da poređenje bude pošteno.");
      if (sel === "emp") {
        if (mine.emp.minBaseApplied) notes.push("Bruto je ispod najniže osnovice (" + fmt(P.minBase, "RSD") + "), pa se doprinosi računaju na najnižu osnovicu.");
        if (mine.emp.maxBaseApplied) notes.push("Bruto je iznad najviše osnovice (" + fmt(P.maxBase, "RSD") + "), pa doprinosi dalje ne rastu.");
      }
      if (sel === "pausal") notes.push("Godišnji promet: " + fmt(mine.annualTurnover, "RSD") + " (" + Math.round(mine.limitUsage * 100) + "% limita od " + fmt(P.pausalLimit, "RSD") + ").");
      if (sel === "doo") notes.push("Dividenda se isplaćuje iz utvrđene dobiti, najčešće posle godišnjeg obračuna, pa ovaj iznos nije svakog meseca na računu.");
      if (sel === "frilenser") notes.push("Prijava i plaćanje kvartalno preko portala Frilenseri. Isplata preko Payoneera, PayPala ili Wise-a ne menja poresku obavezu.");
      if ((sel === "knjige" && $("vatKnjige").checked) || (sel === "doo" && $("vatDoo").checked)) notes.push("PDV: za usluge stranoj firmi mesto prometa je u inostranstvu, pa na fakturu ne ide PDV. Ulazak u PDV donosi uglavnom skuplju knjigovodstvenu uslugu.");
      if (mine.profit != null && mine.profit < 0) notes.unshift("!Troškovi firme i plata su veći od prihoda: gubitak od " + fmt(-mine.profit, "RSD") + " mesečno.");
      var at = sel === "emp" || sel === "knjige" || sel === "frilenser" ? annualTax(mine.net, $("under40") && $("under40").checked) : 0;
      if (at > 0) notes.push("Godišnji porez na dohodak (plaćaš sam, do 15. maja): ≈ " + fmt(at / 12 / ro, other) + " mesečno manje od iznosa iznad" + ($("under40") && $("under40").checked ? ", sa olakšicom za mlađe od 40" : "; ako imaš manje od 40 godina, štikliraj to gore") + ". Prag i odbici su za 2025.");
      else if ((sel === "emp" || sel === "knjige" || sel === "frilenser") && mine.net * 12 > P.annualThreshold) notes.push("Godišnji porez na dohodak: ne plaćaš ga, jer si ispod praga" + ($("under40") && $("under40").checked ? " za mlađe od 40" : "") + ".");
      $("calcOut").innerHTML = html.join("");
      $("calcNotes").innerHTML = notes.map(function (n) { return n.charAt(0) === "!" ? '<li class="calc-warn">' + esc(n.slice(1)) + "</li>" : "<li>" + esc(n) + "</li>"; }).join("");

      renderOffers();
    }

    // ---- Uporedi ponude (samo na velikom kalkulatoru) ----
    var box = $("offers");
    var OKEY = "jobseeker.calc.offers.v1";
    var offers = [];
    var jobs = [];
    if (box) {
      try { jobs = JSON.parse(box.getAttribute("data-jobs") || "[]"); } catch (e) { jobs = []; }
      try { offers = JSON.parse(localStorage.getItem(OKEY) || "[]"); } catch (e) { offers = []; }
      if (!Array.isArray(offers) || !offers.length) offers = [{ name: "", amount: "", currency: "EUR", period: "month", kind: "gross1" }, { name: "", amount: "", currency: "EUR", period: "month", kind: "invoice" }];
      offers = offers.slice(0, 3);
    }
    function saveOffers() { try { localStorage.setItem(OKEY, JSON.stringify(offers)); } catch (e) { /* ignore */ } }
    function sel_(name, val, list) { return '<select data-f="' + name + '">' + list.map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === val ? " selected" : "") + ">" + x[1] + "</option>"; }).join("") + "</select>"; }
    function drawOfferRows() {
      $("offerRows").innerHTML = offers.map(function (of, i) {
        var jobOpts = '<option value="">iz oglasa…</option>' + jobs.map(function (j, k) { return '<option value="' + k + '">' + esc(j.label) + "</option>"; }).join("");
        return '<div class="offer-row" data-i="' + i + '"><span class="offer-n">' + String.fromCharCode(65 + i) + "</span>" +
          '<input data-f="name" placeholder="Firma ili naziv" value="' + esc(of.name || "") + '">' +
          (jobs.length ? '<select data-f="job" aria-label="Iz oglasa">' + jobOpts + "</select>" : "") +
          '<input data-f="amount" class="calc-amt" inputmode="decimal" placeholder="iznos" value="' + esc(of.amount || "") + '">' +
          sel_("currency", of.currency, [["EUR", "EUR"], ["USD", "USD"], ["GBP", "GBP"], ["RSD", "RSD"]]) +
          sel_("period", of.period, [["month", "mesečno"], ["year", "godišnje"], ["hour", "po satu"]]) +
          sel_("kind", of.kind, [["gross1", "bruto plata"], ["net", "neto"], ["gross2", "trošak firme"], ["invoice", "faktura"]]) +
          (offers.length > 1 ? '<button type="button" class="offer-x" data-del="' + i + '" aria-label="Ukloni">×</button>' : "") + "</div>";
      }).join("");
      $("offerAdd").hidden = offers.length >= 3;
    }
    function renderOffers() {
      if (!box) return;
      var o = opts(), hours = num($("hours")) || 40, other = "EUR", ro = rate("EUR");
      var res = offers.map(function (of) {
        var a = parseNum(of.amount);
        if (!a) return null;
        var cost = costOf(toMonthly(a, of.period, hours) * rate(of.currency), of.kind);
        var all = allModes(cost, o);
        var m = of.kind === "invoice" ? bestOf(all, true) : "emp";
        return { net: all[m].net, mode: m };
      });
      var top = res.reduce(function (b, r) { return r && (!b || r.net > b.net) ? r : b; }, null);
      $("offerCards").innerHTML = res.map(function (r, i) {
        var nm = offers[i].name || "Ponuda " + String.fromCharCode(65 + i);
        if (!r) return '<div class="calc-card void"><span class="cc-l">' + esc(nm) + '</span><b class="cc-v">—</b><span class="cc-s">upiši iznos</span></div>';
        var isTop = top && r === top && res.filter(Boolean).length > 1;
        var diff = res.filter(Boolean).length < 2 ? "" : top && !isTop ? '<span class="cc-t neg">' + fmt((r.net - top.net) / ro, other) + "</span>" : isTop ? '<span class="cc-t">najviše ostaje</span>' : "";
        return '<div class="calc-card' + (isTop ? " best" : "") + '"><span class="cc-l">' + esc(nm) + '</span><b class="cc-v">' + fmt(r.net / ro, other) + '</b><span class="cc-s">' + fmt(r.net, "RSD") + " · " + MODE_LABEL[r.mode] + "</span>" + diff + "</div>";
      }).join("");
    }
    if (box) {
      drawOfferRows();
      box.addEventListener("input", function (e) {
        var row = e.target.closest(".offer-row"); if (!row) return;
        var i = +row.getAttribute("data-i"), f = e.target.getAttribute("data-f");
        if (f === "job") {
          var j = jobs[+e.target.value]; if (!j) return;
          offers[i] = { name: j.label, amount: String(j.amount), currency: j.currency, period: j.period, kind: j.kind };
          drawOfferRows();
        } else if (f) offers[i][f] = e.target.value;
        saveOffers(); renderOffers();
      });
      box.addEventListener("click", function (e) {
        var del = e.target.closest("[data-del]");
        if (del) { offers.splice(+del.getAttribute("data-del"), 1); saveOffers(); drawOfferRows(); renderOffers(); }
        if (e.target.id === "offerAdd" && offers.length < 3) { offers.push({ name: "", amount: "", currency: "EUR", period: "month", kind: "gross1" }); saveOffers(); drawOfferRows(); renderOffers(); }
      });
    }

    $("amount").addEventListener("input", function () { manualAmount = true; });
    if ($("markup")) $("markup").addEventListener("input", function () { manualAmount = false; });
    $("channel").addEventListener("change", function () { var c = CHANNELS[$("channel").value]; if (c) $("channelPct").value = c.pct; });
    form.addEventListener("input", render);
    form.addEventListener("change", function (e) {
      if (e.target && (e.target.id === "currency" || e.target.id === "period" || e.target.id === "kind")) manualAmount = false;
      render();
    });
    $("calcCards").addEventListener("click", function (e) {
      var b = e.target.closest("[data-mode]");
      if (!b) return;
      $("mode").value = b.getAttribute("data-mode");
      render();
    });
    $("resetRates").addEventListener("click", function () { setRates(); manualAmount = false; render(); });
    render();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})(typeof window !== "undefined" ? window : this);
