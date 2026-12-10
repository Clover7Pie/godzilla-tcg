/* Godzilla TCG web game - deck builder + UI + P2P (PeerJS, host-authoritative). Phase 2. */
(function () {
  "use strict";
  var LB = "\u3010";
  var RB = "\u3011";
  var CARDS = [], DECKS = [], byId = {}, byNum = {};
  var game = null, myIdx = 0, mode = null; // mode: 'ai' | 'p2p-host' | 'p2p-guest'
  var snap = null, aiChooser = null;
  var pending = null, finishChoice = null, resolvingGame = null, remoteBusy = false;
  var peer = null, conn = null, roomCode = null, choiceSeq = 0, pendingChoices = {};
  var guestDeckId = null, guestDeckDef = null;
  var logEl = document.getElementById("log");
  var RESTRICTED_1 = { "BP01-077": true }; // 殿堂卡：最多 1 張
  var KEYWORD_ZH = {
    "破壊": "破壞", "出現時": "出現時", "怒り": "怒氣",
    "相手のターン中": "對手回合中", "あなたのターン中": "你的回合中", "進攻時": "進攻時",
    "覚醒４": "覺醒4", "覚醒６": "覺醒6", "覚醒８": "覺醒8",
    "逆襲": "逆襲", "進化": "進化", "拠点": "據點", "圧倒": "壓倒",
    "強襲": "強襲", "強襲Ⅰ": "強襲Ⅰ", "強襲Ⅱ": "強襲Ⅱ", "強襲Ⅲ": "強襲Ⅲ", "強襲Ⅳ": "強襲Ⅳ",
    "足１": "進攻圖示1", "足２": "進攻圖示2", "共鳴": "共鳴", "君臨": "君臨",
    "進化５": "進化5", "進化６": "進化6", "進化７": "進化7", "進化８": "進化8"
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function imgUrl(img) { return (img && img.drive_url) || (img && img.official_url) || ""; }
  function imgTag(img, alt) {
    var u = imgUrl(img), off = img && img.official_url ? " onerror=\"this.onerror=null;this.src='" + img.official_url + "'\"" : "";
    return "<img src=\"" + u + "\" alt=\"" + esc(alt || "") + "\"" + off + " loading=\"lazy\">";
  }
  function toast(msg, ms) {
    var t = $("toast");
    t.textContent = msg;
    t.style.display = "block";
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.style.display = "none"; }, ms || 2600);
  }
  function hint(msg) { var h = $("hint"); if (h) h.textContent = msg; }
  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      try {
        var ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        var ok = document.execCommand("copy");
        document.body.removeChild(ta);
        return !!ok;
      } catch (e2) { return false; }
    }
  }

  // ---------- navigation ----------
  document.querySelectorAll("[data-nav]").forEach(function (b) {
    b.addEventListener("click", function () { showScreen(b.getAttribute("data-nav")); });
  });
  function showScreen(name) {
    ["cards", "game", "help"].forEach(function (n) {
      $("screen-" + n).classList.toggle("active", n === name);
    });
    if (name === "cards") renderCardList();
  }

  // ---------- data ----------
  async function loadData() {
    var c = await fetch("data/cards.json").then(function (r) { return r.json(); });
    var d = await fetch("data/decks.json").then(function (r) { return r.json(); });
    CARDS = c; DECKS = d.decks;
    CARDS.forEach(function (x) { byId[x.id] = x; byNum[x.number] = x; });
  }
  function runtimeDecks() {
    var arr = DECKS.slice();
    arr.push(currentDeckDef());
    if (guestDeckDef) arr.push(guestDeckDef);
    return arr;
  }
  function currentDeckDef() {
    return { id: "CUSTOM", name_zh: current.name || "自訂牌組",
      main_deck: Object.assign({}, current.main),
      monster_deck: Object.assign({}, current.monster) };
  }

  // ---------- deck state ----------
  var LS_DECKS = "gzltcg_decks_v2";
  var LS_CURRENT = "gzltcg_current_v2";
  var current = { name: "我的牌組", main: {}, monster: {} };
  var targetSel = {}; // card id -> 'main' | 'monster'
  var cardVariant = {}; // card id -> variant index
  var shownCount = 0;

  function mainTotal() { return sumQty(current.main); }
  function monsterTotal() { return sumQty(current.monster); }
  function sumQty(map) {
    var n = 0;
    Object.keys(map).forEach(function (k) { n += map[k]; });
    return n;
  }
  function combinedCopies(number) {
    var n = 0;
    Object.keys(current.main).forEach(function (id) { if (byId[id] && byId[id].number === number) n += current.main[id]; });
    Object.keys(current.monster).forEach(function (id) { if (byId[id] && byId[id].number === number) n += current.monster[id]; });
    return n;
  }
  function maxCopies(card) { return RESTRICTED_1[card.number] ? 1 : 4; }
  function grade1Color() {
    var g1 = null;
    Object.keys(current.monster).forEach(function (id) {
      var c = byId[id];
      if (c && c.grade === 1) g1 = c;
    });
    return g1 ? g1.colors : null;
  }
  function advance2Count() {
    var n = 0;
    Object.keys(current.main).forEach(function (id) {
      var c = byId[id];
      if (c && c.advance_icon === 2) n += current.main[id];
    });
    return n;
  }
  function targetOf(card) {
    if (card.kind !== "怪獣") return "main";
    return targetSel[card.id] || "monster";
  }
  function qtyIn(card, target) {
    if (target === "monster") {
      var g = card.grade;
      var found = null;
      Object.keys(current.monster).forEach(function (id) {
        if (byId[id] && byId[id].grade === g) found = id;
      });
      return found === card.id ? 1 : 0;
    }
    return current.main[card.id] || 0;
  }
  function isFull(card, target) {
    if (target === "monster") {
      var g = card.grade;
      return Object.keys(current.monster).some(function (id) { return byId[id] && byId[id].grade === g; });
    }
    return combinedCopies(card.number) >= maxCopies(card);
  }
  function canAdd(card, target) {
    if (card.kind === "怒り") return { ok: false, why: "怒氣卡不能放入牌組" };
    if (target === "monster") {
      if (card.kind !== "怪獣") return { ok: false, why: "只有怪獸卡能放入怪獸牌組" };
      if (monsterTotal() >= 4) return { ok: false, why: "怪獸牌組已滿 4 張" };
      var g = card.grade;
      if (g == null) return { ok: false, why: "此卡沒有等級，不能放入怪獸牌組" };
      if (Object.keys(current.monster).some(function (id) { return byId[id] && byId[id].grade === g; }))
        return { ok: false, why: "怪獸牌組等級 " + g + " 已有卡" };
      if (combinedCopies(card.number) >= maxCopies(card)) return { ok: false, why: "同卡號合計已滿 " + maxCopies(card) + " 張" };
    } else {
      if (mainTotal() >= 50) return { ok: false, why: "主牌組已滿 50 張" };
      if (combinedCopies(card.number) >= maxCopies(card)) return { ok: false, why: "同卡號合計已滿 " + maxCopies(card) + " 張" };
      if (card.advance_icon === 2 && advance2Count() >= 10) return { ok: false, why: "進攻圖示 2 的卡已滿 10 張" };
    }
    var g1c = grade1Color();
    if (g1c && card.colors.length && card.colors.indexOf("白") < 0 && !card.colors.some(function (col) { return g1c.indexOf(col) >= 0; }))
      return { ok: false, why: "顏色不符：等級 I 怪獸為 " + g1c.join("/") + "，此卡為 " + card.colors.join("/") };
    return { ok: true };
  }
  function addCard(card, target) {
    var chk = canAdd(card, target);
    if (!chk.ok) { toast(chk.why); return false; }
    if (target === "monster") current.monster[card.id] = 1;
    else current.main[card.id] = (current.main[card.id] || 0) + 1;
    saveCurrent();
    renderDeckPanel();
    renderCardList();
    return true;
  }
  function removeCard(card, target) {
    if (target === "monster") delete current.monster[card.id];
    else {
      if (!current.main[card.id]) return;
      current.main[card.id] -= 1;
      if (current.main[card.id] <= 0) delete current.main[card.id];
    }
    saveCurrent();
    renderDeckPanel();
    renderCardList();
  }
  function validateDeck() {
    var problems = [];
    if (mainTotal() !== 50) problems.push("主牌組 " + mainTotal() + " / 50 張（需正好 50 張）");
    if (monsterTotal() !== 4) problems.push("怪獸牌組 " + monsterTotal() + " / 4 張（需正好 4 張）");
    var grades = {};
    Object.keys(current.monster).forEach(function (id) {
      var c = byId[id];
      if (!c) return;
      if (c.kind !== "怪獣") problems.push("怪獸牌組有非怪獸卡：" + c.name_zh);
      if (c.grade == null) problems.push("怪獸牌組有無等級卡：" + c.name_zh);
      else if (grades[c.grade]) problems.push("怪獸牌組等級 " + c.grade + " 有兩張以上");
      grades[c.grade] = true;
    });
    [1, 2, 3, 4].forEach(function (g) { if (!grades[g]) problems.push("怪獸牌組缺少等級 " + g + " 的怪獸"); });
    var comb = {};
    Object.keys(current.main).forEach(function (id) {
      var c = byId[id];
      if (!c) return;
      if (c.kind === "怒り") problems.push("主牌組有怒氣卡：" + c.name_zh);
      comb[c.number] = (comb[c.number] || 0) + current.main[id];
    });
    Object.keys(current.monster).forEach(function (id) {
      var c = byId[id];
      if (c) comb[c.number] = (comb[c.number] || 0) + current.monster[id];
    });
    Object.keys(comb).forEach(function (num) {
      var max = RESTRICTED_1[num] ? 1 : 4;
      if (comb[num] > max) problems.push("卡號 " + num + " 合計 " + comb[num] + " 張（最多 " + max + " 張）");
    });
    if (advance2Count() > 10) problems.push("進攻圖示 2 的卡 " + advance2Count() + " 張（最多 10 張）");
    var g1c = grade1Color();
    if (g1c) {
      Object.keys(current.main).concat(Object.keys(current.monster)).forEach(function (id) {
        var c = byId[id];
        if (c && c.colors.length && c.colors.indexOf("白") < 0 && !c.colors.some(function (col) { return g1c.indexOf(col) >= 0; }))
          problems.push("顏色不符：" + c.name_zh + "（" + c.colors.join("/") + "）與等級 I 怪獸（" + g1c.join("/") + "）不同色");
      });
    }
    return problems;
  }

  // ---------- deck panel ----------
  function saveCurrent() {
    try { localStorage.setItem(LS_CURRENT, JSON.stringify(current)); } catch (e) {}
  }
  function loadSavedDecks() {
    try { return JSON.parse(localStorage.getItem(LS_DECKS) || "{}"); } catch (e) { return {}; }
  }
  function refreshDeckSelect() {
    var sel = $("deckSelect");
    var saved = loadSavedDecks();
    var html = "<optgroup label=\"起始牌組（暫定）\">";
    DECKS.forEach(function (d) {
      html += "<option value=\"preset:" + d.id + "\">" + d.id + " " + esc(d.name_zh) + "</option>";
    });
    html += "</optgroup><optgroup label=\"我的牌組\">";
    Object.keys(saved).sort().forEach(function (name) {
      html += "<option value=\"saved:" + esc(name) + "\">" + esc(name) + "</option>";
    });
    html += "</optgroup>";
    sel.innerHTML = html;
  }
  function gradeCurve() {
    // One bar per grade present in the card data (currently 1-8 and 23), main deck only.
    var grades = [];
    CARDS.forEach(function (c) { if (c.grade != null && grades.indexOf(c.grade) < 0) grades.push(c.grade); });
    grades.sort(function (a, b) { return a - b; });
    var counts = {}, max = 0;
    grades.forEach(function (g) {
      var n = 0;
      Object.keys(current.main).forEach(function (id) { if (byId[id] && byId[id].grade === g) n += current.main[id]; });
      counts[g] = n;
      if (n > max) max = n;
    });
    var html = "<div class=\"curvechart\">";
    grades.forEach(function (g) {
      var n = counts[g];
      var h = max ? Math.round(n / max * 100) : 0;
      html += "<div class=\"curvebar\"><div class=\"curvecount\">" + n + "</div>" +
        "<div class=\"curvebarfill\" style=\"height:" + (n ? Math.max(h, 4) : 0) + "px\"></div>" +
        "<div class=\"curvelabel\">" + g + "</div></div>";
    });
    return html + "</div>";
  }
  function deckRowHtml(id, qty) {
    var c = byId[id];
    if (!c) return "";
    return "<div class=\"deckrow\" data-id=\"" + id + "\">" + imgTag(c.image, c.name_zh) +
      "<span><b>" + esc(c.name_zh || c.name_jp || c.number) + "</b><br><span class=\"muted\">" + c.number +
      " · " + esc(c.kind_zh) + " · 等級 " + (c.grade == null ? "無" : c.grade) + "</span></span>" +
      "<span class=\"n\">× " + qty + "</span></div>";
  }
  function renderDeckPanel() {
    $("deckName").value = current.name;
    var problems = validateDeck();
    var lb = $("legalBox");
    if (!problems.length) lb.innerHTML = "<span class=\"legal-ok\">牌組合法，可以對戰。</span>";
    else lb.innerHTML = "<span class=\"legal-bad\">牌組不合法：</span><br>" + problems.map(function (p) { return "· " + esc(p); }).join("<br>");
    $("curveTable").innerHTML = gradeCurve();
    $("mainDeckTitle").textContent = "主牌組 " + mainTotal() + " / 50";
    $("monsterDeckTitle").textContent = "怪獸牌組 " + monsterTotal() + " / 4";
    var ml = $("mainDeckList");
    var mainIds = Object.keys(current.main).sort(function (a, b) {
      var ca = byId[a], cb = byId[b];
      return ((ca.grade == null ? 99 : ca.grade) - (cb.grade == null ? 99 : cb.grade)) || (ca.number < cb.number ? -1 : 1);
    });
    ml.innerHTML = mainIds.length ? mainIds.map(function (id) { return deckRowHtml(id, current.main[id]); }).join("") :
      "<div class=\"deckrow empty\">（尚無卡片，點卡片下方的 + 加入）</div>";
    var ol = $("monsterDeckList");
    var html = "";
    [1, 2, 3, 4].forEach(function (g) {
      var found = null;
      Object.keys(current.monster).forEach(function (id) { if (byId[id] && byId[id].grade === g) found = id; });
      html += found ? deckRowHtml(found, 1) :
        "<div class=\"deckrow empty\">等級 " + g + "：（未選擇）</div>";
    });
    ol.innerHTML = html;
    ml.querySelectorAll("[data-id]").forEach(function (n) {
      n.addEventListener("click", function () { showCardModal(n.getAttribute("data-id")); });
    });
    ol.querySelectorAll("[data-id]").forEach(function (n) {
      n.addEventListener("click", function () { showCardModal(n.getAttribute("data-id")); });
    });
    // Hover preview on deck-panel thumbnails: same enlarged preview, placed left of the panel.
    [ml, ol].forEach(function (listEl) {
      listEl.querySelectorAll(".deckrow[data-id] img").forEach(function (img) {
        var row = img.closest(".deckrow");
        var id = row.getAttribute("data-id");
        img.addEventListener("mouseenter", function () { if (byId[id]) showHover(byId[id], img); });
        img.addEventListener("mouseleave", hideHover);
      });
    });
  }
  function setCurrent(name, main, monster) {
    current = { name: name, main: main || {}, monster: monster || {} };
    saveCurrent();
    renderDeckPanel();
    renderCardList();
  }
  $("btnSaveDeck").addEventListener("click", function () {
    var name = ($("deckName").value || "").trim();
    if (!name) { toast("請先輸入牌組名稱。"); return; }
    current.name = name;
    var saved = loadSavedDecks();
    saved[name] = { name: name, main: current.main, monster: current.monster, savedAt: new Date().toISOString() };
    try { localStorage.setItem(LS_DECKS, JSON.stringify(saved)); } catch (e) { toast("存檔失敗（瀏覽器儲存空間不足）。"); return; }
    saveCurrent();
    refreshDeckSelect();
    renderDeckPanel();
    toast("已儲存牌組「" + name + "」。");
  });
  $("btnLoadDeck").addEventListener("click", function () {
    var v = $("deckSelect").value;
    if (!v) { toast("沒有可載入的牌組。"); return; }
    if (v.indexOf("preset:") === 0) {
      var d = DECKS.filter(function (x) { return x.id === v.slice(7); })[0];
      if (!d) return;
      setCurrent(d.name_zh + "（起始牌組）", Object.assign({}, d.main_deck), Object.assign({}, d.monster_deck));
      toast("已載入起始牌組 " + d.id + " " + d.name_zh + "（暫定牌表）。");
    } else {
      var saved = loadSavedDecks()[v.slice(6)];
      if (!saved) { toast("找不到這副牌組。"); return; }
      setCurrent(saved.name, Object.assign({}, saved.main), Object.assign({}, saved.monster));
      toast("已載入牌組「" + saved.name + "」。");
    }
  });
  $("btnClearDeck").addEventListener("click", function () {
    if (!confirm("確定清空目前牌組嗎？")) return;
    setCurrent(current.name, {}, {});
  });
  $("btnExportDeck").addEventListener("click", function () {
    var data = { format: "gzltcg-deck-v1", name: current.name, main: current.main, monster: current.monster, exportedAt: new Date().toISOString() };
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = (current.name || "deck").replace(/[\\/:*?"<>|]/g, "_") + ".json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    toast("已匯出牌組 JSON。");
  });
  $("btnImportDeck").addEventListener("click", function () { $("importFile").click(); });
  $("importFile").addEventListener("change", function () {
    var f = $("importFile").files[0];
    if (!f) return;
    var rd = new FileReader();
    rd.onload = function () {
      try {
        var data = JSON.parse(rd.result);
        var main = data.main || {}, monster = data.monster || {};
        var bad = Object.keys(main).concat(Object.keys(monster)).filter(function (id) { return !byId[id]; });
        if (bad.length) { toast("匯入失敗：檔案中有未知卡片（" + bad.slice(0, 3).join("、") + "）。"); return; }
        setCurrent(data.name || f.name.replace(/\.json$/i, ""), main, monster);
        toast("已匯入牌組「" + current.name + "」。");
      } catch (e) { toast("匯入失敗：不是有效的牌組 JSON。"); }
    };
    rd.readAsText(f);
    $("importFile").value = "";
  });

  // ---------- filters + card list ----------
  var FIELD_KINDS = {
    fTrait: ["怪獣"],
    fThreatMin: ["怪獣"], fCpMin: ["交戦"],
  };
  function applyKindVisibility() {
    var kind = $("fKind").value;
    Object.keys(FIELD_KINDS).forEach(function (fid) {
      var wrap = $(fid).closest("label.fld");
      if (!wrap) return;
      var show = !kind || FIELD_KINDS[fid].indexOf(kind) >= 0;
      wrap.classList.toggle("hidden", !show);
      $(fid).disabled = !show;
      if (!show) $(fid).value = "";
    });
  }
  function filteredCards() {
    var name = ($("fName").value || "").trim().toLowerCase();
    var text = ($("fText").value || "").trim().toLowerCase();
    var trait = $("fTrait").value, kind = $("fKind").value, kw = $("fKeyword").value;
    var exp = $("fExpansion").value, col = $("fColor").value, cost = $("fCost").value;
    var tmin = $("fThreatMin").value === "" ? null : parseInt($("fThreatMin").value, 10);
    var cmin = $("fCpMin").value === "" ? null : parseInt($("fCpMin").value, 10);
    var adv = $("fAdv").value;
    var list = CARDS.filter(function (c) {
      if (name && (c.name_zh + " " + c.name_jp + " " + c.id + " " + c.number).toLowerCase().indexOf(name) < 0) return false;
      if (text && ((c.text_zh || "") + " " + (c.text_jp || "")).toLowerCase().indexOf(text) < 0) return false;
      if (trait && c.traits.indexOf(trait) < 0) return false;
      if (kind && c.kind !== kind) return false;
      if (kw && c.keywords.indexOf(kw) < 0) return false;
      if (exp && c.expansions.indexOf(exp) < 0) return false;
      if (col && c.colors.indexOf(col) < 0) return false;
      if (cost === "none") { if (c.grade != null) return false; }
      else if (cost !== "" && c.grade !== parseInt(cost, 10)) return false;
      if (tmin != null && (c.threat == null || c.threat < tmin)) return false;
      if (cmin != null && (c.counter_power == null || c.counter_power < cmin)) return false;
      if (adv !== "" && c.advance_icon !== parseInt(adv, 10)) return false;
      return true;
    });
    var sort = $("fSort").value;
    function numKey(c, f) { return c[f] == null ? -1 : c[f]; }
    if (sort === "grade") list.sort(function (a, b) { return numKey(b, "grade") - numKey(a, "grade") || (a.number < b.number ? -1 : 1); });
    else if (sort === "threat") list.sort(function (a, b) { return numKey(b, "threat") - numKey(a, "threat") || (a.number < b.number ? -1 : 1); });
    else if (sort === "cp") list.sort(function (a, b) { return numKey(b, "counter_power") - numKey(a, "counter_power") || (a.number < b.number ? -1 : 1); });
    return list;
  }
  function qtyClass(card, target) {
    var q = qtyIn(card, target);
    if (q === 0) return "q0";
    if (isFull(card, target)) return "qfull";
    return "qmid";
  }
  function renderCardList() {
    var list = filteredCards();
    $("cardCount").textContent = "共 " + list.length + " 組（顯示 " + Math.min(list.length, shownCount) + " 組）· 點圖片開大圖，滑鼠移上去放大預覽";
    var grid = $("cardGrid");
    var show = list.slice(0, shownCount);
    grid.innerHTML = "";
    show.forEach(function (c) {
      var div = document.createElement("div");
      div.className = "cardtile";
      div.setAttribute("data-id", c.id);
      var vi = cardVariant[c.id] || 0;
      var v = c.variants[vi] || c.variants[0];
      var target = targetOf(c);
      var q = qtyIn(c, target);
      var canM = c.kind === "怪獣";
      var chk = canAdd(c, target);
      var btns = c.variants.map(function (vv, i) {
        return "<button data-v=\"" + i + "\" class=\"" + (i === vi ? "sel" : "") + "\">" + (i + 1) + "</button>";
      }).join("");
      div.innerHTML =
        "<div class=\"thumb\">" + imgTag(v, c.name_zh || c.name_jp) + "</div>" +
        "<div class=\"cap\"><b>" + esc(c.name_zh || c.name_jp || "（怒氣卡）") + "</b><br>" +
        c.number + " · " + esc(c.kind_zh) + " · " + esc(c.color_zh) +
        (c.grade != null ? " · 等級 " + c.grade : "") +
        (c.threat ? " · 威脅 " + c.threat : "") + (c.counter_power ? " · 擊退 " + c.counter_power : "") +
        " · 進攻 " + (c.advance_icon == null ? "—" : c.advance_icon) + "</div>" +
        (c.variants.length > 1 ? "<div class=\"variant-btns\">" + btns + "</div>" : "") +
        "<div class=\"target-toggle\">" +
        "<button data-t=\"main\" class=\"" + (target === "main" ? "sel" : "") + "\">主牌組</button>" +
        "<button data-t=\"monster\" class=\"" + (target === "monster" ? "sel" : "") + "\"" + (canM ? "" : " disabled title=\"只有怪獸卡能放入怪獸牌組\"") + ">怪獸牌組</button>" +
        "</div>" +
        "<div class=\"qtyrow\"><button data-a=\"-\" " + (q === 0 ? "disabled" : "") + ">−</button>" +
        "<span class=\"qtyval " + qtyClass(c, target) + "\" title=\"" + (q === 0 ? "數量 0" : isFull(c, target) ? "已滿" : "數量 " + q) + "\">" + q + "</span>" +
        "<button data-a=\"+\" " + (chk.ok ? "" : "disabled title=\"" + esc(chk.why || "") + "\"") + ">+</button></div>" +
        (c.kind === "怒り" ? "<div class=\"muted\" style=\"text-align:center\">怒氣卡不放入牌組</div>" : "");
      div.querySelector(".thumb").addEventListener("click", function (e) {
        if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) { showCardModal(c.id); return; }
        showCardModal(c.id);
      });
      div.querySelectorAll("[data-v]").forEach(function (b) {
        b.addEventListener("click", function (e) {
          e.stopPropagation();
          cardVariant[c.id] = parseInt(b.getAttribute("data-v"), 10);
          renderCardList();
        });
      });
      div.querySelectorAll("[data-t]").forEach(function (b) {
        b.addEventListener("click", function () {
          targetSel[c.id] = b.getAttribute("data-t");
          renderCardList();
        });
      });
      div.querySelector("[data-a=\"-\"]").addEventListener("click", function () { removeCard(c, targetOf(c)); });
      div.querySelector("[data-a=\"+\"]").addEventListener("click", function () { addCard(c, targetOf(c)); });
      var thumb = div.querySelector(".thumb");
      thumb.addEventListener("mouseenter", function () { showHover(c, div); });
      thumb.addEventListener("mouseleave", hideHover);
      grid.appendChild(div);
    });
    $("btnMore").style.display = list.length > shownCount ? "" : "none";
  }
  $("btnMore").addEventListener("click", function () {
    shownCount += 60;
    renderCardList();
  });
  ["fName", "fText", "fThreatMin", "fCpMin"].forEach(function (id) {
    $(id).addEventListener("input", function () { shownCount = 60; renderCardList(); });
  });
  ["fTrait", "fKind", "fKeyword", "fExpansion", "fColor", "fCost", "fAdv", "fSort"].forEach(function (id) {
    $(id).addEventListener("change", function () {
      if (id === "fKind") applyKindVisibility();
      shownCount = 60;
      renderCardList();
    });
  });
  $("btnClearFilters").addEventListener("click", function () {
    ["fName", "fText", "fThreatMin", "fCpMin"].forEach(function (id) { $(id).value = ""; });
    ["fTrait", "fKind", "fKeyword", "fExpansion", "fColor", "fCost", "fAdv"].forEach(function (id) { $(id).value = ""; });
    $("fSort").value = "number";
    applyKindVisibility();
    shownCount = 60;
    renderCardList();
  });
  // ---------- hover zoom ----------
  var finePointer = window.matchMedia && window.matchMedia("(pointer: fine)").matches;
  function showHover(card, tile) {
    if (!finePointer) return;
    var v = card.variants[cardVariant[card.id] || 0] || card.variants[0];
    var hp = $("hoverPreview");
    hp.innerHTML = imgTag(v, card.name_zh || card.name_jp);
    hp.style.display = "block";
    var r = tile.getBoundingClientRect();
    // Largest size that fits the screen: width capped at 750px and at the
    // viewport width, height capped at 90vh, keeping the 63:88 card ratio.
    var vw = window.innerWidth, vh = window.innerHeight;
    var pad = 14; // hover box padding + border
    var aspect = 88 / 63; // card height / width
    var maxW = Math.min(750, vw - 16);
    var maxH = Math.floor(vh * 0.9);
    var w = Math.min(maxW, Math.floor((maxH - pad) / aspect) + pad);
    var h = Math.floor((w - pad) * aspect) + pad;
    hp.style.width = w + "px";
    var left;
    if (r.left > vw / 2) left = Math.max(8, r.left - w - 12);
    else left = Math.min(vw - w - 8, r.right + 12);
    var top = Math.max(8, Math.min(vh - h - 8, r.top - 40));
    hp.style.left = left + "px";
    hp.style.top = top + "px";
  }
  function hideHover() { $("hoverPreview").style.display = "none"; }

  // ---------- card modal ----------
  var modalCard = null, modalVariant = 0;
  function showCardModal(id, variantIdx) {
    var c = byId[id];
    if (!c) return;
    modalCard = c;
    modalVariant = variantIdx != null ? variantIdx : (cardVariant[c.id] || 0);
    var v = c.variants[modalVariant] || c.variants[0];
    var btns = c.variants.map(function (vv, i) {
      return "<button data-v=\"" + i + "\" class=\"" + (i === modalVariant ? "sel" : "") + "\">" + (i + 1) + "</button>";
    }).join("");
    var target = targetOf(c);
    var q = qtyIn(c, target);
    var chk = canAdd(c, target);
    var canM = c.kind === "怪獣";
    var kwText = c.keywords.length ? c.keywords.map(function (k) { return LB + esc(KEYWORD_ZH[k] || k) + RB; }).join(" ") : "—";
    $("cardModal").innerHTML =
      "<h2>" + esc(c.name_zh || c.name_jp || "（怒氣卡）") + " <span class='muted'>" + esc(c.name_jp) + " · " + c.number + "</span></h2>" +
      "<div class='carddetail'><div>" + imgTag(v, c.name_zh || c.name_jp) +
      "<div class='variant-btns'>" + btns + "</div>" +
      "<div class='muted'>異圖 " + (modalVariant + 1) + " / " + c.variants.length + "（" + esc(v.picture) + "）" +
      (v.drive_id ? " · Drive 圖片已驗證" : " · 官網圖片備援") + "</div>" +
      "<div class=\"target-toggle\">" +
      "<button data-t=\"main\" class=\"" + (target === "main" ? "sel" : "") + "\">主牌組</button>" +
      "<button data-t=\"monster\" class=\"" + (target === "monster" ? "sel" : "") + "\"" + (canM ? "" : " disabled") + ">怪獸牌組</button>" +
      "</div>" +
      "<div class=\"qtyrow\"><button data-a=\"-\" " + (q === 0 ? "disabled" : "") + ">−</button>" +
      "<span class=\"qtyval " + qtyClass(c, target) + "\">" + q + "</span>" +
      "<button data-a=\"+\" " + (chk.ok ? "" : "disabled title=\"" + esc(chk.why || "") + "\"") + ">+</button></div>" +
      (c.kind === "怒り" ? "<div class=\"muted\" style=\"text-align:center\">怒氣卡不放入牌組</div>" : "") +
      "</div>" +
      "<div><div class='kv'>種類：<b>" + esc(c.kind_zh) + "</b>　顏色：<b>" + esc(c.color_zh) + "</b>　等級：<b>" + (c.grade == null ? "無" : c.grade) + "</b>" +
      (c.threat != null ? "　威脅度：<b>" + c.threat + "</b>" : "") + (c.counter_power != null ? "　擊退力：<b>" + c.counter_power + "</b>" : "") +
      "　進攻圖示：<b>" + (c.advance_icon == null ? "—" : c.advance_icon) + "</b>" +
      "<br>特徵：" + (c.traits.length ? c.traits.map(function (t) { return "《" + esc(t) + "》"; }).join(" ") : "—") +
      "<br>關鍵字效果：" + kwText +
      "<br>系列：" + esc(c.expansions.join("、")) + "　稀有度：" + esc(c.rarity) +
      "<br>卡號：" + esc(c.id) + (c.id !== c.number ? "（同卡號異名卡，4 張上限與 " + esc(c.number) + " 共用）" : "") +
      "</div><h3>效果（繁中翻譯）</h3><p class='card-text'>" + esc(c.text_zh || "（無效果）") + "</p>" +
      "<h3>日文原文</h3><p class='card-text muted'>" + esc(c.text_jp || "—") + "</p>" +
      "<p class='muted'>" + esc(c.source) + "</p>" +
      "<div class='row'><button id='btnCloseCard'>關閉</button></div></div></div>";
    $("cardModalBg").classList.add("open");
    $("cardModal").querySelectorAll("[data-v]").forEach(function (b) {
      b.addEventListener("click", function () { showCardModal(id, parseInt(b.getAttribute("data-v"), 10)); });
    });
    $("cardModal").querySelectorAll("[data-t]").forEach(function (b) {
      b.addEventListener("click", function () {
        targetSel[c.id] = b.getAttribute("data-t");
        showCardModal(id, modalVariant);
        renderCardList();
      });
    });
    var minusBtn = $("cardModal").querySelector("[data-a=\"-\"]");
    if (minusBtn) minusBtn.addEventListener("click", function () { removeCard(c, targetOf(c)); showCardModal(id, modalVariant); });
    var plusBtn = $("cardModal").querySelector("[data-a=\"+\"]");
    if (plusBtn) plusBtn.addEventListener("click", function () { addCard(c, targetOf(c)); showCardModal(id, modalVariant); });
    $("btnCloseCard").addEventListener("click", closeCardModal);
  }
  function closeCardModal() { $("cardModalBg").classList.remove("open"); }
  $("cardModalBg").addEventListener("click", function (e) { if (e.target === $("cardModalBg")) closeCardModal(); });
  function dismissChoice() {
    if (finishChoice) {
      if ($("choiceModal").querySelector("[data-skip]")) finishChoice({ skip: true });
      return;
    }
    $("choiceModalBg").classList.remove("open");
  }
  $("choiceModalBg").addEventListener("click", function (e) {
    if (e.target === $("choiceModalBg")) dismissChoice();
  });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      closeCardModal();
      dismissChoice();
    }
  });

  // ---------- choice modal (engine chooser for humans) ----------
  function humanChoose(req) {
    return new Promise(function (resolve) {
      var modal = $("choiceModal");
      var bg = $("choiceModalBg");
      var title = { "destroy-targets": "選擇破壞目標", "destroy-by-grade": "選擇破壞目標",
        "choose-card": "選擇卡片", "choose-area": "選擇區域", "choose-option": "選擇效果",
        "yes-no": "是否發動？" }[req.kind];
      modal.innerHTML = "<h2>" + esc(title || "請選擇") + "</h2><p>" + esc(req.prompt || "") + "</p><div class='opt-list'></div>";
      var list = modal.querySelector(".opt-list");
      function finish(selection) {
        finishChoice = null;
        bg.classList.remove("open");
        resolve(selection);
      }
      function button(label, handler) {
        var el = document.createElement("button");
        el.type = "button";
        el.textContent = label;
        el.addEventListener("click", handler);
        list.appendChild(el);
        return el;
      }
      if (req.kind === "destroy-targets" || req.kind === "destroy-by-grade") {
        var selected = new Set();
        var budget = req.budget ?? Infinity;
        var min = req.min ?? 0;
        var max = req.max ?? req.options.length;
        var buttons = req.options.map(function (o) {
          var el = button(o.label, function () {
            if (selected.has(o)) selected.delete(o);
            else selected.add(o);
            update();
          });
          return { choice: o, element: el };
        });
        var confirmChoice = button("確認", function () {
          finish({ areas: Array.from(selected, function (o) { return o.area; }) });
        });
        function update() {
          var total = Array.from(selected).reduce(function (sum, o) { return sum + o.grade; }, 0);
          for (var item of buttons) {
            var checked = selected.has(item.choice);
            item.element.setAttribute("aria-pressed", String(checked));
            item.element.classList.toggle("sel", checked);
            item.element.disabled = !checked && (selected.size >= max || total + item.choice.grade > budget);
          }
          confirmChoice.textContent = Number.isFinite(budget) ?
            "確認（等級合計 " + total + "／" + budget + "）" :
            "確認（已選 " + selected.size + "／" + max + "）";
          confirmChoice.disabled = selected.size < min;
        }
        update();
      } else if (req.kind === "choose-card") {
        req.hand.forEach(function (c) {
          button(c.name_zh + "（" + c.num + " · 等級 " + c.grade + "）", function () { finish({ uid: c.uid }); });
        });
      } else if (req.kind === "choose-area") {
        var options = req.options || Array.from({ length: 8 }, function (_, i) { return { area: i + 1, label: "區域 " + (i + 1) }; });
        options.forEach(function (o) { button(o.label, function () { finish({ area: o.area }); }); });
      } else if (req.kind === "choose-option") {
        req.options.forEach(function (o) { button(o.label, function () { finish({ id: o.id }); }); });
      } else if (req.kind === "yes-no") {
        button("發動", function () { finish({ yes: true }); });
        button("略過", function () { finish({ yes: false }); });
      }
      if (req.skippable) {
        button("略過", function () { finish({ skip: true }); }).setAttribute("data-skip", "");
      }
      finishChoice = finish;
      bg.classList.add("open");
      list.querySelector("button:not([disabled])")?.focus();
    });
  }

  // ---------- board rendering ----------
  function monsterHtml(p) {
    var m = p.monster;
    var def = byId[m.top.num] || byNum[m.top.num];
    return "<div class='monster-row'><div style='width:84px'>" + imgTag(m.top.image, m.top.name_zh) + "</div>" +
      "<div><div style='font-weight:700'>" + esc(m.top.name_zh) + " <span class='muted'>（" + m.top.num + "）</span></div>" +
      "<div class='stat'>等級 <b>" + m.top.grade + "</b> · 區域 <b>" + m.area + "</b> · 怒氣 <b>" + m.rage + "</b>" +
      (m.under.length ? " · 下方疊了 " + m.under.length + " 張" : "") + "</div>" +
      "<div class='muted'>特徵：" + (def ? def.traits.map(function (t) { return "《" + esc(t) + "》"; }).join(" ") || "—" : "—") + "</div>" +
      "<div class='muted'>點擊怪獸卡查看詳情</div></div></div>";
  }
  function renderSide(el, p, isMe) {
    var html = "<h2><span>" + (isMe ? "你" : "對手") + " · " + esc(p.name) + "（" + esc(p.deckId) + "）</span><span>" +
      "牌庫 " + p.deckCount + " · 手牌 " + p.handCount + " · 棄牌 " + p.discard.length + "</span></h2>";
    html += monsterHtml(p);
    html += "<div class='areas'>";
    for (var a = 1; a <= 8; a++) {
      var cell = p.areas[a - 1];
      var cls = "area" + (a === 8 && !isMe ? " opp8" : "");
      if (isMe && pending && pending.kind === "battle" && a !== p.monster.area) cls += " targetable";
      html += "<div class='" + cls + "' data-area='" + a + "'><span class='num'>" + a + "</span>";
      if (cell) {
        html += "<div class='cardmini' data-num='" + cell.top.num + "'>" + imgTag(cell.top.image, cell.top.name_zh) +
          "<div class='cap'>" + esc(cell.top.name_zh) + "<br>等級 " + cell.top.grade + " · 擊退 " + (cell.top.counter_power || 0) +
          (cell.under ? " · 疊 " + cell.under + " 張" : "") + "</div></div>";
      }
      html += "</div>";
    }
    html += "</div>";
    html += "<div class='strat-slots'>" + p.strategies.map(function (s, i) {
      return "<div class='strat-slot'>" + (s ? "戰略 " + (i + 1) + "：<b>" + esc(s.name_zh) + "</b>（" + s.num + "）" : "戰略 " + (i + 1) + "：（空）") + "</div>";
    }).join("") + "</div>";
    if (isMe) {
      html += "<h2 style='margin-top:10px'><span>手牌（" + p.handCount + " 張）</span><span class='muted'>點卡片出牌</span></h2><div class='hand'>";
      (p.hand || []).forEach(function (c) {
        var playable = false;
        if (game && mode !== "p2p-guest") {
          var gp = game.state.players[myIdx];
          if (c.kind === "交戰") playable = game.canPlayBattle(gp, { def: byId[c.num], uid: c.uid });
          else if (c.kind === "戰略") playable = game.canPlayStrategy(gp, { def: byId[c.num], uid: c.uid });
          else if (c.kind === "怪獸") playable = !gp.monsterPlayed && game.canPlayMonster(gp, { def: byId[c.num], uid: c.uid });
        } else if (mode === "p2p-guest") {
          playable = true;
        }
        var sel = pending && pending.uid === c.uid ? " sel" : "";
        html += "<div class='cardmini " + (playable ? "playable" : "unplayable") + sel + "' data-uid='" + c.uid + "' data-kind='" + c.kind + "'>" +
          imgTag(c.image, c.name_zh) + "<div class='cap'><b>" + esc(c.name_zh) + "</b><br>" + c.num + " · 等級 " + c.grade +
          (c.kind === "怪獸" ? " · 威脅 " + (c.threat || 0) : c.kind === "交戰" ? " · 擊退 " + (c.counter_power || 0) : "") +
          " · 進攻 " + c.advance_icon + "</div></div>";
      });
      html += "</div>";
    } else {
      html += "<div class='muted' style='margin-top:8px'>對手手牌 " + p.handCount + " 張（不公開）</div>";
    }
    el.innerHTML = html;
    el.querySelectorAll("[data-num]").forEach(function (n) {
      n.addEventListener("click", function (e) { e.stopPropagation(); showCardModal(n.getAttribute("data-num")); });
    });
    if (isMe) {
      el.querySelectorAll(".hand .cardmini").forEach(function (n) {
        n.addEventListener("click", function () { onHandCardClick(n.getAttribute("data-uid"), n.getAttribute("data-kind")); });
      });
      el.querySelectorAll(".area.targetable").forEach(function (n) {
        n.addEventListener("click", function () {
          if (pending && pending.kind === "battle") doAction({ kind: "playBattle", uid: pending.uid, area: parseInt(n.getAttribute("data-area"), 10) });
        });
      });
    }
  }
  function renderLog() {
    if (!snap) return;
    logEl.innerHTML = snap.log.map(function (l) { return "<div>" + esc(l) + "</div>"; }).join("");
    logEl.scrollTop = logEl.scrollHeight;
  }
  function render() {
    if (!snap) return;
    var me = snap.players[myIdx], opp = snap.players[1 - myIdx];
    $("gameTitle").textContent = (mode === "ai" ? "單機對戰 AI" : mode === "p2p-host" ? "P2P 對戰（房主 · 房間 " + roomCode + "）" : "P2P 對戰（加入 · 房間 " + roomCode + "）") +
      " — 你：" + me.name + " vs " + opp.name;
    $("turnBadge").textContent = "第 " + snap.turn + " 回合 · " + (snap.current === myIdx ? "你的回合" : "對手回合");
    var phaseName = { main: "主要階段", "main-start": "主要階段開始", repel: "擊退階段", end: "結束階段" }[snap.phase] || snap.phase;
    $("phaseBadge").textContent = snap.over ? ("對戰結束：" + (snap.winner === myIdx ? "你獲勝！" : "你落敗") + "（" + snap.winReason + "）") : phaseName;
    renderSide($("oppSide"), opp, false);
    renderSide($("mySide"), me, true);
    renderLog();
    var busy = mode === "p2p-guest" ? remoteBusy : !!game && game === resolvingGame;
    var myTurn = !busy && !snap.over && snap.current === myIdx && snap.phase === "main";
    ["btnAdvance", "btnRage", "btnEndMain"].forEach(function (id) { $(id).disabled = !myTurn; });
    $("btnSurrender").disabled = busy;
    $("btnSurrender").style.display = snap.over ? "none" : "";
    $("btnRematch").style.display = snap.over ? "" : "none";
    if (!myTurn && !snap.over) {
      if (pending) { pending = null; }
      hint(busy || snap.current === myIdx ? "處理中…" : "對手回合中，請稍候。");
    } else if (myTurn) {
      hint("你的主要階段：出牌、進攻或結束階段。");
    }
  }

  // ---------- actions ----------
  function onHandCardClick(uid, kind) {
    if (!snap || snap.over || snap.current !== myIdx || snap.phase !== "main" ||
        (mode === "p2p-guest" ? remoteBusy : game === resolvingGame)) return;
    if (pending && pending.kind === "advance") { doAction({ kind: "advance", uid: uid }); pending = null; render(); return; }
    if (pending && pending.kind === "rage") {
      if (kind !== "怪獸") { hint("請點一張怪獸卡捨棄得怒氣。"); return; }
      doAction({ kind: "rage", uid: uid }); pending = null; render(); return;
    }
    if (kind === "交戰") {
      if (pending && pending.uid === uid) { pending = null; render(); return; }
      pending = { kind: "battle", uid: uid };
      render();
      hint("選擇自己的怪獸所在區域以外的區域。若已有交戰卡，會破壞原卡。");
    } else if (kind === "戰略") {
      doAction({ kind: "playStrategy", uid: uid });
    } else if (kind === "怪獸") {
      pending = { kind: "monster-menu", uid: uid };
      var m = $("choiceModal");
      m.innerHTML = "<h2>怪獸卡</h2><p>要如何使用這張怪獸卡？</p><div class='opt-list'>" +
        "<button data-a='play'>出現為新的進攻怪獸（每回合 1 次，需同等級＋同特徵／強襲）</button>" +
        "<button data-a='rage'>捨棄，得怒氣 +1</button>" +
        "<button data-a='cancel'>取消</button></div>";
      $("choiceModalBg").classList.add("open");
      m.querySelectorAll("[data-a]").forEach(function (b) {
        b.addEventListener("click", function () {
          $("choiceModalBg").classList.remove("open");
          var a = b.getAttribute("data-a");
          if (a === "play") doAction({ kind: "playMonster", uid: uid });
          else if (a === "rage") doAction({ kind: "rage", uid: uid });
          pending = null;
        });
      });
    }
  }
  function doAction(action) {
    if (mode === "p2p-guest") {
      if (remoteBusy) return;
      if (conn && conn.open) {
        conn.send({ type: "action", action: action });
        remoteBusy = true;
        render();
      }
      else hint("尚未連線到房主。");
      return;
    }
    if (mode === "p2p-host") { hostApplyAction(action); return; }
    applyLocalAction(action);
  }
  async function applyAction(activeGame, idx, action) {
    var p = activeGame.state.players[idx];
    if (action.kind === "playBattle") await activeGame.playBattle(p, action.uid, action.area);
    else if (action.kind === "playStrategy") await activeGame.playStrategy(p, action.uid);
    else if (action.kind === "rage") await activeGame.discardMonsterForRage(p, action.uid);
    else if (action.kind === "playMonster") await activeGame.playMonster(p, action.uid);
    else if (action.kind === "advance") await activeGame.doAdvance(p, action.uid);
    else if (action.kind === "endMain") {
      if (idx !== activeGame.state.current) throw new Error("不是你的回合");
      await activeGame.endMainPhase();
    } else if (action.kind === "surrender") activeGame.surrender(idx);
  }
  async function applyLocalAction(action) {
    var activeGame = game;
    if (!activeGame || resolvingGame === activeGame) return;
    if (action.kind === "rematch") { startLocalGame(true); return; }
    resolvingGame = activeGame;
    pending = null;
    render();
    var error = null;
    try {
      await applyAction(activeGame, myIdx, action);
    } catch (e) {
      error = e;
    } finally {
      if (resolvingGame === activeGame) resolvingGame = null;
    }
    if (game !== activeGame) return;
    snap = activeGame.snapshotFor(myIdx);
    render();
    if (error) hint("無法執行：" + error.message);
    else if (!activeGame.state.over && activeGame.state.current !== myIdx) await runAITurn();
  }
  async function runAITurn() {
    var activeGame = game;
    if (!activeGame || activeGame.state.over || resolvingGame === activeGame) return;
    var idx = activeGame.state.current;
    if (idx === myIdx) return;
    resolvingGame = activeGame;
    hint("AI 思考中…");
    var error = null;
    try {
      await new Promise(function (r) { setTimeout(r, 350); });
      if (game !== activeGame) return;
      await GodzillaAI.aiTakeTurn(activeGame, idx);
      if (game === activeGame && !activeGame.state.over && activeGame.state.phase === "main" && activeGame.state.current === idx) {
        await activeGame.endMainPhase();
      }
    } catch (e) {
      error = e;
    } finally {
      if (resolvingGame === activeGame) resolvingGame = null;
    }
    if (game !== activeGame) return;
    snap = activeGame.snapshotFor(myIdx);
    render();
    if (error) hint("無法完成 AI 回合：" + error.message);
  }
  $("btnAdvance").addEventListener("click", function () {
    if (pending && pending.kind === "advance") { pending = null; render(); return; }
    pending = { kind: "advance" };
    hint("點一張手牌捨棄以進攻（按該卡進攻圖示前進 1 或 2 區）。再點一次取消。");
    render();
  });
  $("btnRage").addEventListener("click", function () {
    if (pending && pending.kind === "rage") { pending = null; render(); return; }
    pending = { kind: "rage" };
    hint("點一張手牌怪獸卡捨棄，怒氣 +1。再點一次取消。");
    render();
  });
  $("btnEndMain").addEventListener("click", function () { doAction({ kind: "endMain" }); });
  $("btnSurrender").addEventListener("click", function () {
    if (confirm("確定投降嗎？")) doAction({ kind: "surrender" });
  });
  $("btnRematch").addEventListener("click", function () { doAction({ kind: "rematch" }); });
  $("btnQuitGame").addEventListener("click", function () {
    if (finishChoice) finishChoice({});
    if (peer) { try { peer.destroy(); } catch (e) {} peer = null; conn = null; }
    game = null; mode = null; snap = null;
    showScreen("cards");
  });

  // ---------- battle start (uses right-side current deck) ----------
  function deckProblemsMessage() {
    var problems = validateDeck();
    if (!problems.length) return null;
    return "目前牌組不合法，不能開始對戰：\n" + problems.map(function (p) { return "· " + p; }).join("\n");
  }
  function showBattleMsg(msg) {
    var el = $("battleMsg");
    if (!msg) { el.style.display = "none"; el.textContent = ""; return; }
    el.style.display = "";
    el.textContent = msg;
  }
  function startLocalGame(rematch) {
    var ids = DECKS.map(function (d) { return d.id; });
    var aiDeckId = ids[Math.floor(Math.random() * ids.length)];
    game = new GodzillaEngine.Game(CARDS, { decks: runtimeDecks() });
    var activeGame = game;
    aiChooser = new GodzillaAI.AIChooser(game, 1);
    game.chooser = {
      choose: async function (req) {
        if (game !== activeGame) return {};
        if (req.player === 0) {
          snap = activeGame.snapshotFor(0);
          render();
          return await humanChoose(req);
        }
        return await aiChooser.choose(req);
      },
    };
    myIdx = 0; mode = "ai";
    var first = rematch ? 1 : 0;
    game.start("CUSTOM", aiDeckId, first);
    snap = game.snapshotFor(0);
    showScreen("game");
    render();
    if (first === 1) runAITurn();
  }
  $("btnVsAI").addEventListener("click", function () {
    var msg = deckProblemsMessage();
    if (msg) { showBattleMsg(msg); alert(msg); return; }
    showBattleMsg(null);
    startLocalGame(false);
  });

  // ---------- P2P (PeerJS, host-authoritative) ----------
  function broadcastState() {
    if (conn && conn.open && game) conn.send({ type: "state", snap: game.snapshotFor(1), busy: game === resolvingGame });
  }
  function hostChooser(activeGame) {
    return {
      choose: async function (req) {
        if (game !== activeGame) return {};
        snap = activeGame.snapshotFor(0);
        render();
        broadcastState();
        if (req.player === 0) return await humanChoose(req);
        var ai = new GodzillaAI.AIChooser(activeGame, req.player);
        if (!conn || !conn.open) return await ai.choose(req);
        var id = ++choiceSeq;
        return await new Promise(function (resolve) {
          var timer = setTimeout(function () {
            delete pendingChoices[id];
            activeGame.logMsg("對手選擇逾時，改以 AI 選擇。");
            resolve(ai.choose(req));
          }, 120000);
          pendingChoices[id] = function (sel) { clearTimeout(timer); resolve(sel); };
          conn.send({ type: "choice", id: id, req: req });
        });
      },
    };
  }
  function startHostGame(gDeckId, first = 0) {
    game = new GodzillaEngine.Game(CARDS, { decks: runtimeDecks() });
    game.chooser = hostChooser(game);
    myIdx = 0; mode = "p2p-host";
    game.start("CUSTOM", gDeckId, first);
    snap = game.snapshotFor(0);
    showScreen("game");
    render();
    broadcastState();
  }
  async function hostApplyAction(action) {
    var activeGame = game;
    if (!activeGame || resolvingGame === activeGame) return;
    if (action.kind === "rematch") {
      if (activeGame.state.over) startHostGame(guestDeckId || "SD01", 1);
      else broadcastState();
      return;
    }
    var actorIdx = action.fromGuest ? 1 : 0;
    resolvingGame = activeGame;
    pending = null;
    render();
    var error = null;
    try {
      await applyAction(activeGame, actorIdx, action);
    } catch (e) {
      error = e;
    } finally {
      if (resolvingGame === activeGame) resolvingGame = null;
    }
    if (game !== activeGame) return;
    snap = activeGame.snapshotFor(0);
    render();
    broadcastState();
    if (error) {
      if (action.fromGuest && conn && conn.open) conn.send({ type: "error", message: error.message });
      else hint("無法執行：" + error.message);
    }
  }
  function setupHostConn(c) {
    conn = c;
    c.on("data", function (msg) {
      if (!msg) return;
      if (msg.type === "hello") {
        if (msg.deckDef) {
          guestDeckDef = { id: "GUEST", name_zh: msg.deckDef.name_zh || "對手牌組",
            main_deck: msg.deckDef.main_deck || {}, monster_deck: msg.deckDef.monster_deck || {} };
          guestDeckId = "GUEST";
        } else {
          guestDeckId = msg.deckId;
        }
        $("hostStatus").textContent = "對手已加入（使用 " + (guestDeckDef ? guestDeckDef.name_zh : guestDeckId) + "）！對戰開始。";
        startHostGame(guestDeckId);
      } else if (msg.type === "action" && msg.action) {
        hostApplyAction({ ...msg.action, fromGuest: true });
      } else if (msg.type === "choice-answer") {
        var fn = pendingChoices[msg.id];
        if (fn) { delete pendingChoices[msg.id]; fn(msg.sel); }
      }
    });
    c.on("close", function () { if (mode === "p2p-host") hint("對手已離線。"); });
    c.on("error", function (e) { hint("連線錯誤：" + (e && e.message ? e.message : e)); });
  }
  async function copyRoomCode() {
    if (!roomCode) return;
    var ok = await copyText(roomCode);
    toast(ok ? "[已複製]" : "複製失敗，請手動按複製");
  }
  $("btnHost").addEventListener("click", async function () {
    var msg = deckProblemsMessage();
    if (msg) { showBattleMsg(msg); alert(msg); return; }
    showBattleMsg(null);
    if (typeof Peer === "undefined") { alert("PeerJS 未載入（需連網）。請檢查網路後重試。"); return; }
    roomCode = String(Math.floor(1000 + Math.random() * 9000));
    $("roomCode").textContent = roomCode;
    $("hostBox").style.display = "";
    $("joinBox").style.display = "none";
    $("hostStatus").textContent = "正在建立房間…";
    await copyRoomCode();
    peer = new Peer("gzltcg-" + roomCode);
    peer.on("open", function () { $("hostStatus").textContent = "等待對手加入…（把 4 位數房間碼告訴對手）"; });
    peer.on("connection", setupHostConn);
    peer.on("error", function (e) { $("hostStatus").textContent = "建立房間失敗：" + (e && e.type ? e.type : e); });
  });
  $("btnCopyCode").addEventListener("click", copyRoomCode);
  $("btnCancelHost").addEventListener("click", function () {
    if (peer) { try { peer.destroy(); } catch (e) {} peer = null; conn = null; }
    $("hostBox").style.display = "none";
  });
  $("btnJoinShow").addEventListener("click", function () {
    $("joinBox").style.display = "";
    $("hostBox").style.display = "none";
  });
  $("btnJoin").addEventListener("click", function () {
    var msg = deckProblemsMessage();
    if (msg) { showBattleMsg(msg); alert(msg); return; }
    showBattleMsg(null);
    if (typeof Peer === "undefined") { alert("PeerJS 未載入（需連網）。請檢查網路後重試。"); return; }
    var code = ($("joinCode").value || "").trim();
    if (!/^\d{4}$/.test(code)) { $("joinStatus").textContent = "請輸入 4 位數房間碼。"; return; }
    roomCode = code;
    $("joinStatus").textContent = "連線中…";
    peer = new Peer();
    peer.on("open", function () {
      conn = peer.connect("gzltcg-" + code, { reliable: true });
      conn.on("open", function () {
        $("joinStatus").textContent = "已連線！等待房主開始…";
        myIdx = 1; mode = "p2p-guest";
        var def = currentDeckDef();
        conn.send({ type: "hello", deckId: "GUEST", deckDef: { name_zh: def.name_zh, main_deck: def.main_deck, monster_deck: def.monster_deck } });
      });
      conn.on("data", function (msg) {
        if (!msg) return;
        if (msg.type === "state") {
          snap = msg.snap;
          remoteBusy = !!msg.busy;
          if (!remoteBusy && finishChoice) finishChoice({});
          showScreen("game");
          render();
        }
        else if (msg.type === "choice") {
          if (finishChoice) finishChoice({});
          humanChoose(msg.req).then(function (sel) {
            if (conn && conn.open) conn.send({ type: "choice-answer", id: msg.id, sel: sel });
          });
        } else if (msg.type === "error") { hint("房主回覆：" + msg.message); }
      });
      conn.on("close", function () {
        if (finishChoice) finishChoice({});
        remoteBusy = false;
        hint("與房主的連線已中斷。");
      });
      conn.on("error", function (e) { $("joinStatus").textContent = "連線錯誤：" + (e && e.message ? e.message : e); });
    });
    peer.on("error", function (e) { $("joinStatus").textContent = "連線失敗（房間碼錯誤或房主未開房）：" + (e && e.type ? e.type : e); });
  });

  // ---------- init ----------
  function populateFilterOptions() {
    var traits = {};
    var kws = {};
    var exps = {};
    CARDS.forEach(function (c) {
      c.traits.forEach(function (t) { traits[t] = true; });
      c.keywords.forEach(function (k) { kws[k] = true; });
      c.expansions.forEach(function (e) { exps[e] = true; });
    });
    function fill(id, items, labels) {
      var sel = $(id);
      items.sort().forEach(function (v) {
        var o = document.createElement("option");
        o.value = v; o.textContent = (labels && labels[v]) || v;
        sel.appendChild(o);
      });
    }
    fill("fTrait", Object.keys(traits));
    fill("fKeyword", Object.keys(kws), KEYWORD_ZH);
    fill("fExpansion", Object.keys(exps));
  }
  function initDeck() {
    shownCount = 60;
    try {
      var saved = JSON.parse(localStorage.getItem(LS_CURRENT) || "null");
      if (saved && saved.main && saved.monster) {
        var bad = Object.keys(saved.main).concat(Object.keys(saved.monster)).some(function (id) { return !byId[id]; });
        if (!bad) { current = { name: saved.name || "我的牌組", main: saved.main, monster: saved.monster }; }
      }
    } catch (e) {}
    if (!Object.keys(current.main).length && !Object.keys(current.monster).length) {
      var d0 = DECKS[0];
      if (d0) current = { name: d0.name_zh + "（起始牌組）", main: Object.assign({}, d0.main_deck), monster: Object.assign({}, d0.monster_deck) };
    }
    populateFilterOptions();
    refreshDeckSelect();
    applyKindVisibility();
    renderDeckPanel();
    renderCardList();
  }
  loadData().then(function () {
    initDeck();
  }).catch(function (e) {
    document.body.insertAdjacentHTML("afterbegin", "<div style='background:#5a1010;color:#fff;padding:10px'>資料載入失敗：" + esc(e.message) + "（請確認以網頁伺服器開啟本站，而非直接用 file:// 開啟）</div>");
  });
})();
