/* Godzilla TCG web game - deck builder + UI + P2P (PeerJS, host-authoritative). */
(function () {
  "use strict";
  var LB = "\u3010";
  var RB = "\u3011";
  var AUTO_PHASE_PAUSE_MS = 500;
  var MONSTER_GRADES = [null, "I", "II", "III", "IV"];
  var CARDS = [], DECKS = [], byId = {}, byNum = {};
  var game = null, myIdx = 0, mode = null; // mode: 'ai' | 'p2p-host' | 'p2p-guest'
  var snap = null;
  var pending = null, finishChoice = null, choiceMinimized = false, resolvingGame = null, remoteBusy = false;
  var peer = null, conn = null, roomCode = null, choiceSeq = 0, pendingChoices = {};
  var guestDeckId = null, guestDeckDef = null;
  var logEl = document.getElementById("log");
  var phaseSteps = document.querySelectorAll(".phase-list [data-phase]");
  var monsterMarkColors = new Map([["紅", "#bd1930"], ["藍", "#195c9c"], ["綠", "#137145"], ["白", "#d8d8d8"]]);
  var rules = GodzillaCardRules;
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
  var siteTitle = $("siteTitle");
  if (siteTitle) document.title = siteTitle.textContent.trim();
  function esc(s) {
    return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  // Card data uses Japanese kinds and battle snapshots use Chinese.
  function isMonsterKind(kind) { return kind === "怪獣" || kind === "怪獸"; }
  // Compare raw numbers before formatting thousands separators or Roman
  // numerals. Only the text gets the gradient, leaving the badge intact.
  function valueTextHtml(value, printed, display = value, normalClass = "") {
    var cls = normalClass;
    if (Number.isFinite(value) && Number.isFinite(printed) && value !== printed) {
      cls = value > printed ? "value-up" : "value-down";
    }
    return cls ? "<span class='" + cls + "'>" + esc(display) + "</span>" : esc(display);
  }
  // A printed "+" belongs to this card's threat or counter power only.
  // Battle snapshots carry the card ID, so older peers need no new fields.
  function hasStatPlus(card, value) {
    var def = card.num ? byId[card.num] : card;
    return !!def?.stat_plus && value === (card.threat ?? card.counter_power);
  }
  function statText(card, value) {
    return String(value) + (hasStatPlus(card, value) ? "+" : "");
  }
  function statHtml(card, value, grouped = false) {
    var display = grouped ? value.toLocaleString("en-US") : value;
    if (hasStatPlus(card, value)) return "<span class='stat-with-plus'>" + esc(display) + "+</span>";
    return valueTextHtml(value, card.threat ?? card.counter_power, display);
  }
  // Only a detail opened from the field follows a specific copy. Deck
  // and catalog views (or a copy that has left play) use printed values.
  function detailStatHtml(card, fieldUid) {
    var value = card.threat ?? card.counter_power;
    if (value == null) return "";
    if (fieldUid && snap) {
      for (var p of snap.players) {
        var cell = [p.monster, ...p.areas].find(slot => slot?.top.uid === fieldUid && slot.top.num === card.id);
        if (cell) {
          value = cell.threat ?? cell.counterPower ?? value;
          break;
        }
      }
    }
    return statHtml(card, value);
  }
  function monsterGradeTextHtml(grade, printed) {
    var roman = typeof grade === "string" ? grade : MONSTER_GRADES[grade];
    return valueTextHtml(grade, printed, roman || grade, roman ? "monster-grade-text" : "");
  }
  function gradeTextHtml(kind, grade, printed) {
    if (grade == null) return "無";
    return isMonsterKind(kind) && MONSTER_GRADES[grade] ?
      monsterGradeTextHtml(grade, printed) : valueTextHtml(grade, printed);
  }
  function cardGradeTextHtml(card, grade = card?.grade) {
    return gradeTextHtml(card?.kind || card?.kind_zh, grade, card?.grade);
  }
  // Plain-text prose (log, prompts, labels, card text): highlight only
  // unambiguous monster grades - full-width roman numerals after
  // 等級, or a numeral explicitly tied to 怪獸 - so battle/strategy
  // grade numerals in the same sentences stay plain.
  function highlightMonsterGrades(text) {
    var full = { "Ⅰ": "I", "Ⅱ": "II", "Ⅲ": "III", "Ⅳ": "IV" };
    return esc(text)
      .replace(/等級([ⅠⅡⅢⅣ])/g, function (m, r) {
        return "等級" + monsterGradeTextHtml(full[r]);
      })
      .replace(/怪獸等級 ([1-4])(?![0-9])/g, function (m, g) {
        return "怪獸等級 " + monsterGradeTextHtml(Number(g));
      })
      .replace(/等級 ([1-4]) 的怪獸/g, function (m, g) {
        return "等級 " + monsterGradeTextHtml(Number(g)) + " 的怪獸";
      })
      .replace(/怪獸牌組的等級 ([1-4])(?![0-9])/g, function (m, g) {
        return "怪獸牌組的等級 " + monsterGradeTextHtml(Number(g));
      });
  }
  function imgUrl(img) { return (img && img.drive_url) || (img && img.official_url) || ""; }
  function imgTag(img, alt) {
    var u = imgUrl(img), off = img && img.official_url ? " onerror=\"this.onerror=null;this.src='" + img.official_url + "'\"" : "";
    return "<img src=\"" + u + "\" alt=\"" + esc(alt || "") + "\"" + off + " loading=\"lazy\">";
  }
  function toast(msg, ms) {
    var t = $("toast");
    t.innerHTML = highlightMonsterGrades(msg);
    t.style.display = "block";
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.style.display = "none"; }, ms || 2600);
  }
  function hint(msg) { var h = $("hint"); if (h) h.innerHTML = highlightMonsterGrades(msg); }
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
  var battleMenu = $("battleMenu");
  function closeBattleMenu(restoreFocus) {
    if (!battleMenu.open) return;
    battleMenu.open = false;
    if (restoreFocus) battleMenu.querySelector("summary").focus({ preventScroll: true });
  }
  document.addEventListener("click", function (e) {
    if (!battleMenu.contains(e.target)) closeBattleMenu();
  });
  document.querySelectorAll("[data-nav]").forEach(function (b) {
    b.addEventListener("click", function () { showScreen(b.getAttribute("data-nav")); });
  });
  function showScreen(name) {
    var enteringBattle = name === "game" && !$("screen-game").classList.contains("active");
    ["cards", "game", "help"].forEach(function (n) {
      $("screen-" + n).classList.toggle("active", n === name);
    });
    if (name !== "game") { closeBattleMenu(); hideHover(); }
    if (name === "cards") renderCardList();
    if (enteringBattle) window.scrollTo(0, 0);
  }

  // ---------- data ----------
  async function loadData() {
    var c = await fetch("data/cards.json?v=0.9.22").then(function (r) { return r.json(); });
    var d = await fetch("data/decks.json").then(function (r) { return r.json(); });
    CARDS = c; DECKS = d.decks;
    CARDS.forEach(function (x) { byId[x.id] = x; byNum[x.number] = x; });
  }
  function runtimeDecks(localDeck = currentDeckDef()) {
    var arr = DECKS.slice();
    arr.push(localDeck);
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
    return combinedCopies(card.number) >= rules.maxCopies(card);
  }
  function canAdd(card, target) {
    var placementProblem = rules.deckPlacementProblem(card, target === "monster");
    if (placementProblem) return { ok: false, why: placementProblem };
    var deck = currentDeckDef();
    var before = rules.validateDeck(deck, byId, true);
    var zone = target === "monster" ? deck.monster_deck : deck.main_deck;
    zone[card.id] = (zone[card.id] || 0) + 1;
    var why = rules.validateDeck(deck, byId, true).find(function (issue) { return !before.includes(issue); });
    return why ? { ok: false, why: why } : { ok: true };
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
  function validateDeck() { return rules.validateDeck(currentDeckDef(), byId); }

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
  function deckRowHtml(id, target) {
    var c = byId[id];
    if (!c) return "";
    var name = esc(c.name_zh || c.name_jp || c.number);
    var label = esc(c.number) + " " + name;
    var zone = target === "main" ? "主牌組" : "怪獸牌組";
    var controls = "<button data-a=\"-\" aria-label=\"" + zone + "減少一張 " + label + "\">−</button>" +
      "<span class=\"n\">" + esc(current[target][id]) + "</span>";
    if (target === "main") {
      var check = canAdd(c, target);
      controls += "<button data-a=\"+\" aria-label=\"主牌組增加一張 " + label + "\"" +
        (check.ok ? "" : " disabled title=\"" + esc(check.why) + "\"") + ">+</button>";
    }
    return "<div class=\"deckrow\" data-id=\"" + id + "\">" +
      "<button class=\"deck-info\">" + imgTag(c.image, "") +
      "<span><b>" + name + "</b><br><span class=\"muted\">" + c.number +
      " · " + esc(c.kind_zh) + " · 等級 " + cardGradeTextHtml(c) + "</span></span></button>" +
      "<div class=\"deck-qty\">" + controls + "</div></div>";
  }
  function renderDeckPanel() {
    showBattleMsg(null);
    $("deckName").value = current.name;
    var problems = validateDeck();
    var lb = $("legalBox");
    if (!problems.length) {
      var unavailable = rules.battleDeckProblems(currentDeckDef(), byId);
      lb.innerHTML = unavailable.length ? "<span class='legal-bad'>構築合法，其中 " + unavailable.length + " 組卡的效果尚未支援對戰。</span>" :
        "<span class='legal-ok'>牌組合法，可以對戰。</span>";
    }
    else lb.innerHTML = "<span class=\"legal-bad\">牌組不合法：</span><br>" + problems.map(function (p) { return "· " + highlightMonsterGrades(p); }).join("<br>");
    $("curveTable").innerHTML = gradeCurve();
    $("mainDeckTitle").textContent = "主牌組 " + mainTotal() + " / 50";
    $("monsterDeckTitle").textContent = "怪獸牌組 " + monsterTotal() + " / 4";
    var ml = $("mainDeckList");
    var mainIds = Object.keys(current.main).sort(function (a, b) {
      var ca = byId[a], cb = byId[b];
      return ((ca.grade == null ? 99 : ca.grade) - (cb.grade == null ? 99 : cb.grade)) || (ca.number < cb.number ? -1 : 1);
    });
    ml.innerHTML = mainIds.length ? mainIds.map(function (id) { return deckRowHtml(id, "main"); }).join("") :
      "<div class=\"deckrow empty\">（尚無卡片，點卡片下方的 + 加入）</div>";
    var ol = $("monsterDeckList");
    var html = "";
    [1, 2, 3, 4].forEach(function (g) {
      var found = null;
      Object.keys(current.monster).forEach(function (id) { if (byId[id] && byId[id].grade === g) found = id; });
      html += found ? deckRowHtml(found, "monster") :
        "<div class=\"deckrow empty\">等級 " + monsterGradeTextHtml(g) + "：（未選擇）</div>";
    });
    ol.innerHTML = html;
    $("deckPanel").querySelectorAll(".deck-info").forEach(function (info) {
      bindCardHover(info, info.closest(".deckrow").getAttribute("data-id"));
    });
    validateHoverAnchor();
  }
  function bindDeckActions(list, target) {
    list.addEventListener("click", function (event) {
      var button = event.target.closest("button");
      if (!button) return;
      var id = button.closest(".deckrow").dataset.id;
      var action = button.dataset.a;
      if (!action) { showCardModal(id); return; }
      var focused = document.activeElement === button;
      if (action === "+") addCard(byId[id], target);
      else removeCard(byId[id], target);
      // Re-rendering replaces the button, so keep keyboard focus on the same action.
      if (focused) {
        var next = list.querySelector('[data-id="' + id + '"] [data-a="' + action + '"]');
        if (next) next.focus({ preventScroll: true });
      }
    });
  }
  bindDeckActions($("mainDeckList"), "main");
  bindDeckActions($("monsterDeckList"), "monster");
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
  function fillFilter(id, items, labels) {
    var select = /** @type {HTMLSelectElement} */ ($(id));
    var previous = select.value;
    select.length = 1; // Keep the "all" option.
    items.sort().forEach(function (value) {
      select.add(new Option((labels && labels[value]) || value, value));
    });
    select.value = items.includes(previous) ? previous : "";
  }
  function applyKindVisibility() {
    var kind = $("fKind").value;
    var traits = new Set();
    CARDS.forEach(function (card) {
      if (!kind || card.kind === kind) card.traits.forEach(function (t) { traits.add(t); });
    });
    fillFilter("fTrait", Array.from(traits));
    document.querySelectorAll("label.fld[data-kinds]").forEach(function (wrap) {
      var field = wrap.querySelector("select") || wrap.querySelector("input");
      var show = !kind || wrap.getAttribute("data-kinds").split(" ").includes(kind);
      wrap.classList.toggle("hidden", !show);
      field.disabled = !show;
      if (!show) field.value = "";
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
      var stat = c.threat ?? c.counter_power;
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
        (c.grade != null ? " · 等級 " + cardGradeTextHtml(c) : "") +
        (stat || c.stat_plus ? (c.threat != null ? " · 威脅 " : " · 擊退 ") + statHtml(c, stat) : "") +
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
      div.addEventListener("mouseenter", function () { showHover(c, div); });
      div.addEventListener("mouseleave", hideHover);
      grid.appendChild(div);
    });
    $("btnMore").style.display = list.length > shownCount ? "" : "none";
    validateHoverAnchor();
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
  // ---------- hover preview (card list, deck panel, battle) ----------
  var hoverAnchor = null, hoverFollow = false, hoverPoint = null, hoverSide = null, hoverHiddenAt = 0;
  // Pure placement geometry (extracted by test/ui-choice-options.test.js).
  // The popup must never cover the element under the mouse; inside a
  // modal (choice window, discard / monster-deck / stack viewers) it
  // must not cover the modal at all, so the option rows stay visible
  // and clickable. Sizing therefore caps the popup to the free space
  // beside the modal (or beside the anchor on a normal page), shrinking
  // the image instead of clamping a too-wide popup back over the rows
  // (the v0.9.11 bug: a 40vw landscape popup beside a centred 820px
  // modal fits on neither side, so clamping pulled it over the list).
  // hover-placement:start
  function hoverRectOverlap(a, b) {
    var w = Math.max(0, Math.min(a.left + a.width, b.right) - Math.max(a.left, b.left));
    var h = Math.max(0, Math.min(a.top + a.height, b.bottom) - Math.max(a.top, b.top));
    return w * h;
  }
  // Size caps from the free space around the rect to avoid. Prefer a
  // side placement (full height available); if neither side is wide
  // enough, place above/below with a height cap; if that is too short
  // too, shrink to the wider side anyway (still non-occluding) down to
  // a floor, below which a readable minimum width wins and placement
  // merely minimises the overlap.
  function hoverAvoidCaps(vw, vh, avoid, prevSide) {
    var gap = 12, edge = 8;
    var leftAvail = avoid.left - gap - edge;
    var rightAvail = vw - edge - (avoid.right + gap);
    var topAvail = avoid.top - gap - edge;
    var bottomAvail = vh - edge - (avoid.bottom + gap);
    var sideAvail = Math.max(leftAvail, rightAvail);
    // Keep the previous side when moving to an adjacent row/tile:
    // cap to that side's space (shrinking a little) rather than
    // flipping the popup across the screen.
    var prevAvail = prevSide === "left" ? leftAvail :
      prevSide === "right" ? rightAvail : 0;
    if (prevAvail >= 170) return { maxW: prevAvail, maxH: vh - 16, mode: "side" };
    var vertAvail = Math.max(topAvail, bottomAvail);
    if (sideAvail >= 170) return { maxW: sideAvail, maxH: vh - 16, mode: "side" };
    if (vertAvail >= 170) return { maxW: vw - 16, maxH: vertAvail, mode: "vertical" };
    if (sideAvail >= 90) return { maxW: sideAvail, maxH: vh - 16, mode: "side" };
    return { maxW: Math.max(sideAvail, Math.min(240, vw - 16)), maxH: vh - 16, mode: "fallback" };
  }
  // Pick the popup position. Candidates are clamped into the viewport
  // first and scored on the clamped rect, so the score reflects what
  // is actually shown: overlap with the avoid rect (modal / anchor)
  // dominates, then overlap with the anchor itself, then a small
  // preference for keeping the previous side (moving to an adjacent
  // row must not flip the popup to the other side) and for the
  // candidate order. Modal placements align with the modal top, so
  // the popup does not move at all between rows of the same modal.
  function hoverPlacement(vw, vh, anchor, avoid, w, h, opts) {
    opts = opts || {};
    var gap = 12, edge = 8;
    var rightAvail = vw - edge - (avoid.right + gap);
    var leftAvail = avoid.left - gap - edge;
    var sides = rightAvail >= leftAvail ? ["right", "left"] : ["left", "right"];
    function sideLeft(side) { return side === "right" ? avoid.right + gap : avoid.left - w - gap; }
    var candidates = [];
    function add(side, left, top) { candidates.push({ side: side, left: left, top: top }); }
    if (opts.modal) {
      sides.forEach(function (s) { add(s, sideLeft(s), avoid.top); });
      sides.forEach(function (s) { add(s, sideLeft(s), (anchor.top + anchor.bottom - h) / 2); });
    } else if (opts.follow && opts.point) {
      sides.forEach(function (s) { add(s, sideLeft(s), opts.point.y - h / 2); });
      sides.forEach(function (s) { add(s, sideLeft(s), anchor.top); });
    } else {
      sides.forEach(function (s) { add(s, sideLeft(s), anchor.top); });
      sides.forEach(function (s) { add(s, sideLeft(s), anchor.bottom - h); });
    }
    add("below", anchor.left, avoid.bottom + gap);
    add("above", anchor.left, avoid.top - h - gap);
    add("below", (anchor.left + anchor.right - w) / 2, avoid.bottom + gap);
    add("above", (anchor.left + anchor.right - w) / 2, avoid.top - h - gap);
    // Viewport corners: last resort when no non-occluding space exists;
    // scoring then picks the corner with the least overlap.
    add("corner", edge, edge);
    add("corner", vw - w - edge, edge);
    add("corner", edge, vh - h - edge);
    add("corner", vw - w - edge, vh - h - edge);
    var best = null, bestScore = Infinity;
    candidates.forEach(function (c, i) {
      var left = Math.max(edge, Math.min(Math.max(edge, vw - w - edge), c.left));
      var top = Math.max(edge, Math.min(Math.max(edge, vh - h - edge), c.top));
      var rect = { left: left, top: top, width: w, height: h };
      var score = hoverRectOverlap(rect, avoid) * 100 +
        hoverRectOverlap(rect, anchor) * 1000 + i * 10 +
        (opts.prevSide && c.side !== opts.prevSide ? 2000 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = { left: left, top: top, side: c.side,
          overlapAvoid: hoverRectOverlap(rect, avoid),
          overlapAnchor: hoverRectOverlap(rect, anchor) };
      }
    });
    return best;
  }
  // hover-placement:end
  // Rect the popup must not cover: the whole modal when the anchor is
  // a row/tile inside one (choice, discard, monster-deck, stack
  // viewers), otherwise the anchor element itself. The card-detail
  // modal is exempt (it already shows the large image + full text and
  // has no hover rows), so its anchors avoid only themselves.
  function hoverAvoid() {
    var modal = hoverAnchor && hoverAnchor.closest ? hoverAnchor.closest(".modal") : null;
    if (modal && !modal.querySelector(".carddetail")) {
      var mr = modal.getBoundingClientRect();
      if (mr.width > 0) return { rect: mr, modal: true };
    }
    return { rect: hoverAnchor.getBoundingClientRect(), modal: false };
  }
  function hasFinePointer() {
    return !window.matchMedia || window.matchMedia("(pointer: fine)").matches;
  }
  function showHover(card, anchor, image, point, follow) {
    if (!card || !anchor || !hasFinePointer()) return;
    var v = image || card.variants[cardVariant[card.id] || 0] || card.variants[0] || card.image;
    var hp = $("hoverPreview");
    var text = (card.text_zh || "").trim();
    hp.innerHTML = imgTag(v, card.name_zh || card.name_jp) +
      (text ? "<div class=\"hover-effect\">" + highlightMonsterGrades(text) + "</div>" : "");
    hp.classList.toggle("hover-landscape", card.kind === "戦略" || card.kind === "戰略");
    hp.style.display = "flex";
    if (hoverSide && Date.now() - hoverHiddenAt > 1000) hoverSide = null;
    hoverAnchor = anchor;
    hoverFollow = !!follow;
    hoverPoint = point || null;
    fitHover();
    positionHover(point);
  }
  // Auto-fit: image as large as possible while image + full effect text
  // fit the viewport (16px margin), with no scrollbar. Long text shrinks
  // the image (font size unchanged); the width may go below 240px only
  // when that is required for the full text to fit. Strategy (landscape)
  // images are additionally capped at 40% of the viewport width. Sizing
  // is measured from the rendered popup, whose image height is reserved
  // by the CSS aspect-ratio, so it is correct before the image loads.
  // Measurement must run with the CSS max-height disabled: otherwise
  // offsetHeight is clamped to the viewport height, the fit check always
  // passes at maximum width, and the effect text is clipped below the
  // image (v0.9.3 bug). The max-height is restored afterwards as a
  // safety net; the fitted width already keeps the total within bounds.
  function fitHover() {
    var hp = $("hoverPreview");
    if (!hp || hp.style.display === "none") return;
    var availW = window.innerWidth - 16, availH = window.innerHeight - 16;
    // Cap to the free space beside the modal / anchor so the fitted
    // popup can sit there without covering the rows (see
    // hoverAvoidCaps); the image shrinks, the font does not.
    if (hoverAnchor) {
      var caps = hoverAvoidCaps(window.innerWidth, window.innerHeight, hoverAvoid().rect, hoverSide);
      availW = Math.min(availW, caps.maxW);
      availH = Math.min(availH, caps.maxH);
    }
    var landscape = hp.classList.contains("hover-landscape");
    var ratio = landscape ? 63 / 88 : 88 / 63; // image height per width
    var chrome = 14; // popup padding (6+6) + border (1+1)
    var hi = Math.max(40, Math.min(availW - chrome, (availH - chrome) / ratio));
    hi = Math.min(hi, Math.max(40, availW - chrome));
    if (landscape) hi = Math.min(hi, Math.floor(window.innerWidth * 0.40));
    hp.style.maxHeight = "none";
    function totalAt(imgW) {
      hp.style.width = (imgW + chrome) + "px";
      return hp.offsetHeight;
    }
    var w;
    if (totalAt(hi) <= availH) {
      w = hi;
    } else {
      // Scan down for the largest fitting width. Total height is not
      // monotonic in width (a narrower image wraps the text into more
      // lines), so a binary search could miss the fitting region or
      // shrink past the optimum. Widths below 240px are reached only
      // when no larger width fits. If nothing fits (viewport too short
      // for the text at any width), use the width with the smallest
      // total height as a best effort.
      var best = null, minTotal = Infinity, minW = hi;
      for (var cand = hi - 8; cand >= 60; cand -= 8) {
        var t = totalAt(cand);
        if (t < minTotal) { minTotal = t; minW = cand; }
        if (t <= availH) { best = cand; break; }
      }
      if (best === null) {
        w = minW;
      } else {
        w = best;
        while (w + 1 <= hi && totalAt(w + 1) <= availH) w++;
      }
    }
    hp.style.width = (Math.floor(w) + chrome) + "px";
    hp.style.maxHeight = "";
  }
  function hideHover() {
    var hp = $("hoverPreview");
    if (hp && hp.style.display !== "none") hoverHiddenAt = Date.now();
    if (hp) hp.style.display = "none";
    hoverAnchor = null;
    hoverFollow = false;
    hoverPoint = null;
  }
  function validateHoverAnchor() {
    if (hoverAnchor && !hoverAnchor.isConnected) hideHover();
  }
  // Hover preview for any element showing a card (row, tile, grid cell):
  // enlarged image + Chinese effect text, auto-fit, never intercepts clicks.
  function bindCardHover(el, num, image) {
    if (!el || !num) return;
    el.addEventListener("mouseenter", function () {
      var def = byId[num] || byNum[num];
      if (def) showHover(def, el, image);
    });
    el.addEventListener("mouseleave", hideHover);
  }
  // "回到效果選擇" shows only while a human effect choice is unfinished
  // and its window is minimized. AI/opponent choices never set
  // finishChoice locally, so the button cannot appear for them.
  function updateChoiceReturnButton() {
    var row = $("choiceReturnRow");
    if (row) row.hidden = !(finishChoice && choiceMinimized);
  }
  function positionHover(point) {
    var hp = $("hoverPreview");
    if (!hoverAnchor || hp.style.display === "none") return;
    if (point) hoverPoint = point;
    var avoid = hoverAvoid();
    var placed = hoverPlacement(window.innerWidth, window.innerHeight,
      hoverAnchor.getBoundingClientRect(), avoid.rect,
      hp.offsetWidth, hp.offsetHeight,
      { modal: avoid.modal, follow: hoverFollow, point: hoverPoint, prevSide: hoverSide });
    hoverSide = placed.side;
    hp.style.left = placed.left + "px";
    hp.style.top = placed.top + "px";
  }
  window.addEventListener("resize", function () { fitHover(); positionHover(hoverPoint); });
  window.addEventListener("blur", hideHover);
  document.addEventListener("scroll", function () {
    validateHoverAnchor();
    positionHover(hoverPoint);
  }, true);

  // Battle hover uses delegation on the stable screen element because the
  // playmats and hand are re-rendered after every action.
  function battleSnapshotImage(num) {
    if (!snap) return null;
    for (var i = 0; i < snap.players.length; i++) {
      var p = snap.players[i];
      if (p.monster.top.num === num) return p.monster.top.image;
      for (var a = 0; a < p.areas.length; a++) {
        if (p.areas[a] && p.areas[a].top.num === num) return p.areas[a].top.image;
      }
      for (var s = 0; s < p.strategies.length; s++) {
        if (p.strategies[s] && p.strategies[s].num === num) return p.strategies[s].image;
      }
    }
    return null;
  }
  function battleHoverCard(target) {
    if (!target || !target.closest) return null;
    var handCard = target.closest("#myHand .cardmini[data-uid]");
    if (handCard) {
      var hand = snap && snap.players[myIdx] ? snap.players[myIdx].hand || [] : [];
      var inst = hand.filter(function (c) { return String(c.uid) === handCard.dataset.uid; })[0];
      var handDef = inst && (byId[inst.num] || byNum[inst.num]);
      return handDef ? { card: handDef, image: inst.image, anchor: handCard } : null;
    }
    var rageCard = target.closest(".rage-card[data-rage-i]");
    if (rageCard && snap) {
      var owner = snap.players[rageCard.dataset.rageSide === "me" ? myIdx : 1 - myIdx];
      var rageImage = owner && owner.monster.rageImages[Number(rageCard.dataset.rageI)];
      if (rageImage) return { card: { name_zh: "怒氣卡", text_zh: "", kind: "怒り", variants: [rageImage] },
        image: rageImage, anchor: rageCard };
    }
    var monsterName = target.closest(".monster-name[data-num]");
    if (monsterName) {
      var mDef = byId[monsterName.dataset.num] || byNum[monsterName.dataset.num];
      return mDef ? { card: mDef, image: battleSnapshotImage(monsterName.dataset.num) || mDef.image, anchor: monsterName } : null;
    }
    var fieldCard = target.closest(".mat-card[data-num]");
    if (!fieldCard) {
      var areaTarget = target.closest(".area-target");
      if (areaTarget && areaTarget.parentElement) {
        fieldCard = areaTarget.parentElement.querySelector(".mat-card[data-num]");
      }
    }
    if (!fieldCard) return null;
    var num = fieldCard.dataset.num;
    var def = byId[num] || byNum[num];
    return def ? { card: def, image: battleSnapshotImage(num) || def.image, anchor: fieldCard } : null;
  }
  function onBattlePointerMove(e) {
    if (e.pointerType !== "mouse" || !hasFinePointer()) return;
    var resolved = battleHoverCard(e.target);
    if (!resolved) {
      if (hoverFollow) hideHover();
      return;
    }
    var point = { x: e.clientX, y: e.clientY };
    if (hoverAnchor !== resolved.anchor || $("hoverPreview").style.display === "none") {
      showHover(resolved.card, resolved.anchor, resolved.image, point, true);
    } else {
      positionHover(point);
    }
  }
  $("screen-game").addEventListener("pointerover", onBattlePointerMove);
  $("screen-game").addEventListener("pointermove", onBattlePointerMove);
  $("screen-game").addEventListener("pointerout", function (e) {
    if (e.pointerType !== "mouse" || !hoverFollow || !hoverAnchor) return;
    var next = e.relatedTarget ? battleHoverCard(e.relatedTarget) : null;
    if (!next || next.anchor !== hoverAnchor) hideHover();
  });
  $("screen-game").addEventListener("pointerleave", function (e) {
    if (e.pointerType === "mouse" && hoverFollow) hideHover();
  });

  // ---------- card modal ----------
  var modalCard = null, modalVariant = 0;
  function showCardModal(id, variantIdx, fieldUid) {
    hideHover();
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
      (c.kind === "怒り" ? "<div class='muted'>怒氣卡不放入牌組</div>" : "") +
      (rules.isToken(c) ? "<div class='muted'>衍生物由卡片效果召出</div>" :
        !rules.isBattleReady(c) ? "<div class='legal-bad'>卡效尚未完整支援對戰</div>" : "") +
      "</div>" +
      "<div><div class='kv'>種類：<b>" + esc(c.kind_zh) + "</b>　顏色：<b>" + esc(c.color_zh) + "</b>　等級：<b>" + cardGradeTextHtml(c) + "</b>" +
      (c.threat != null || c.counter_power != null ?
        (c.threat != null ? "　威脅度：" : "　擊退力：") + "<b id='modalStat' data-field-uid='" + esc(fieldUid) + "'>" +
        detailStatHtml(c, fieldUid) + "</b>" : "") +
      "　進攻圖示：<b>" + (c.advance_icon == null ? "—" : c.advance_icon) + "</b>" +
      "<br>特徵：" + (c.traits.length ? c.traits.map(function (t) { return "《" + esc(t) + "》"; }).join(" ") : "—") +
      "<br>關鍵字效果：" + kwText +
      "<br>系列：" + esc(c.expansions.join("、")) + "　稀有度：" + esc(c.rarity) +
      "<br>卡號：" + esc(c.id) + (c.id !== c.number ? "（同卡號異名卡，4 張上限與 " + esc(c.number) + " 共用）" : "") +
      "</div><h3>效果（繁中翻譯）</h3><p class='card-text'>" + highlightMonsterGrades(c.text_zh || "（無效果）") + "</p>" +
      "<h3>日文原文</h3><p class='card-text muted'>" + esc(c.text_jp || "—") + "</p>" +
      "<p class='muted'>" + esc(c.source) + "</p>" +
      "<div class='row'><button id='btnCloseCard'>關閉</button></div></div></div>";
    $("cardModalBg").classList.add("open");
    $("cardModal").querySelectorAll("[data-v]").forEach(function (b) {
      b.addEventListener("click", function () { showCardModal(id, parseInt(b.getAttribute("data-v"), 10), fieldUid); });
    });
    $("cardModal").querySelectorAll("[data-t]").forEach(function (b) {
      b.addEventListener("click", function () {
        targetSel[c.id] = b.getAttribute("data-t");
        showCardModal(id, modalVariant, fieldUid);
        renderCardList();
      });
    });
    var minusBtn = $("cardModal").querySelector("[data-a=\"-\"]");
    if (minusBtn) minusBtn.addEventListener("click", function () { removeCard(c, targetOf(c)); showCardModal(id, modalVariant, fieldUid); });
    var plusBtn = $("cardModal").querySelector("[data-a=\"+\"]");
    if (plusBtn) plusBtn.addEventListener("click", function () { addCard(c, targetOf(c)); showCardModal(id, modalVariant, fieldUid); });
    $("btnCloseCard").addEventListener("click", closeCardModal);
  }
  function closeCardModal() { $("cardModalBg").classList.remove("open"); }
  $("cardModalBg").addEventListener("click", function (e) { if (e.target === $("cardModalBg")) closeCardModal(); });
  function dismissChoice() {
    if (choiceMinimized) return; // minimized: only 回到效果選擇 reopens it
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
      if (battleMenu.open && !$("choiceModalBg").classList.contains("open") && !$("cardModalBg").classList.contains("open")) {
        closeBattleMenu(true);
        return;
      }
      if ($("cardModalBg").classList.contains("open")) { closeCardModal(); return; }
      dismissChoice();
    }
  });

  // ---------- choice modal (engine chooser for humans) ----------
  // Card rows in the choice window look like deck-builder rows: thumbnail
  // + name + number/grade, with the usual hover preview (large image +
  // Chinese effect text). Options without a specific card (empty area,
  // plain effect text, confirm/skip) stay text-only.
  function choiceCardInfo(o) {
    if (!o || !o.num) return null;
    var def = byId[o.num] || byNum[o.num];
    // A choose-card request may also refer to a deck or discard. Only
    // the same physical card in the current hand has its play modifier.
    var inHand = o.uid != null && snap?.players[myIdx]?.hand?.find(c => c.uid === o.uid);
    return {
      def: def,
      num: o.num,
      name: o.name_zh || (def && def.name_zh) || o.num,
      grade: o.effectiveGrade ?? inHand?.effectiveGrade ?? o.grade ?? def?.grade,
      printedGrade: def?.grade ?? o.grade,
      kind: o.kind || (def && def.kind_zh),
      image: o.image || (def && def.image),
      landscape: !!def && (def.kind === "戦略" || def.kind === "戰略"),
      isMonster: isMonsterKind(o.kind) || !!(def && (isMonsterKind(def.kind) || isMonsterKind(def.kind_zh))),
    };
  }
  function fillChoiceButton(el, label, info, subExtra) {
    if (!info) { el.innerHTML = highlightMonsterGrades(label); return; }
    var sub = esc(info.num + (info.kind ? " · " + info.kind : "")) +
      " · 等級 " + gradeTextHtml(info.isMonster ? "怪獸" : info.kind, info.grade, info.printedGrade) +
      esc(subExtra || "");
    el.innerHTML = "<span class='choice-thumb" + (info.landscape ? " landscape" : "") + "'>" +
      imgTag(info.image, info.name) + "</span><span class='choice-text'><b>" +
      highlightMonsterGrades(label) +
      "</b><br><span class='muted'>" + sub + "</span></span>";
    bindCardHover(el, info.num, info.image);
  }
  function humanChoose(req) {
    hideHover();
    return new Promise(function (resolve) {
      var modal = $("choiceModal");
      var bg = $("choiceModalBg");
      var title = { "destroy-targets": "選擇破壞目標", "destroy-by-grade": "選擇破壞目標",
        "choose-card": "選擇卡片", "choose-area": "選擇區域", "choose-option": "選擇效果",
        "yes-no": "是否發動？" }[req.kind];
      // v0.9.16: when the request carries its source card
      // (num/name_zh/image), show its thumbnail before the prompt text
      // with the usual hover preview (large image + Chinese effect
      // text, modal-outside placement). Requests without one (older
      // peers, resolution order) keep the plain-text prompt.
      var promptInfo = choiceCardInfo(req);
      modal.innerHTML = "<div class='choice-head'><h2>" + esc(title || "請選擇") + "</h2>" +
        "<button type='button' id='btnMinimizeChoice'>縮小</button></div>" +
        (promptInfo ?
          "<div class='choice-prompt'><span class='choice-thumb" +
            (promptInfo.landscape ? " landscape" : "") + "' title='" + esc(promptInfo.name) + "'>" +
            imgTag(promptInfo.image, promptInfo.name) + "</span><p>" + highlightMonsterGrades(req.prompt || "") + "</p></div>" :
          "<p>" + highlightMonsterGrades(req.prompt || "") + "</p>") +
        "<div class='opt-list'></div>";
      if (promptInfo) bindCardHover(modal.querySelector(".choice-prompt .choice-thumb"),
        promptInfo.num, promptInfo.image);
      var list = modal.querySelector(".opt-list");
      function finish(selection) {
        finishChoice = null;
        choiceMinimized = false;
        bg.classList.remove("open");
        hideHover();
        updateChoiceReturnButton();
        resolve(selection);
      }
      // Minimize only hides the window so the player can inspect the
      // field/hand/discard; the choice stays unfinished and unresolved.
      modal.querySelector("#btnMinimizeChoice").addEventListener("click", function () {
        choiceMinimized = true;
        bg.classList.remove("open");
        hideHover();
        updateChoiceReturnButton();
        hint("效果選擇已縮小，可查看場上（含疊卡）、手牌與棄牌；點「回到效果選擇」繼續選擇。");
      });
      function button(label, handler, info, subExtra) {
        var el = document.createElement("button");
        el.type = "button";
        fillChoiceButton(el, label, info, subExtra);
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
          var info = choiceCardInfo(o);
          var el = button(info ? info.name : o.label, function () {
            // aria-disabled (not disabled) so hover preview still works
            // on rows that cannot be selected right now.
            if (el.getAttribute("aria-disabled") === "true") return;
            if (selected.has(o)) selected.delete(o);
            else selected.add(o);
            update();
          }, info, " · 區域 " + o.area);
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
            item.element.setAttribute("aria-disabled",
              String(!checked && (selected.size >= max || total + item.choice.grade > budget)));
          }
          confirmChoice.textContent = Number.isFinite(budget) ?
            "確認（等級合計 " + total + "／" + budget + "）" :
            "確認（已選 " + selected.size + "／" + max + "）";
          confirmChoice.disabled = selected.size < min;
        }
        update();
      } else if (req.kind === "choose-card") {
        req.hand.forEach(function (c) {
          var info = choiceCardInfo(c);
          button(info ? info.name : c.name_zh + "（" + c.num + " · " +
            (c.kind === "怪獸" && MONSTER_GRADES[c.grade] ?
              "等級" + ["", "Ⅰ", "Ⅱ", "Ⅲ", "Ⅳ"][c.grade] : "等級 " + c.grade) + "）",
            function () { finish({ uid: c.uid }); }, info);
        });
      } else if (req.kind === "choose-area") {
        var options = req.options || Array.from({ length: 8 }, function (_, i) {
          // destroyAdjacent sends no options; resolve the opponent's area
          // card from the snapshot for the thumbnail (UI only).
          var cell = snap && snap.players[1 - myIdx] ? snap.players[1 - myIdx].areas[i] : null;
          var top = cell && cell.top;
          return { area: i + 1, grade: cell ? cell.grade : null,
            num: top ? top.num : null, name_zh: top ? top.name_zh : null,
            image: top ? top.image : null,
            label: "區域 " + (i + 1) + (top ? "「" + top.name_zh + "」" : "（空）") };
        });
        options.forEach(function (o) {
          var info = choiceCardInfo(o);
          button(info ? info.name : o.label, function () { finish({ area: o.area }); },
            info, " · 區域 " + o.area);
        });
      } else if (req.kind === "choose-option") {
        req.options.forEach(function (o) {
          button(o.label, function () { finish({ id: o.id }); }, choiceCardInfo(o));
        });
      } else if (req.kind === "yes-no") {
        button("發動", function () { finish({ yes: true }); });
        button("略過", function () { finish({ yes: false }); });
      }
      if (req.skippable) {
        button("略過", function () { finish({ skip: true }); }).setAttribute("data-skip", "");
      }
      finishChoice = finish;
      choiceMinimized = false;
      updateChoiceReturnButton();
      bg.classList.add("open");
      list.querySelector("button:not([disabled]):not([aria-disabled='true'])")?.focus();
    });
  }
  $("btnReturnChoice").addEventListener("click", function () {
    if (!finishChoice || !choiceMinimized) return;
    choiceMinimized = false;
    $("choiceModalBg").classList.add("open");
    updateChoiceReturnButton();
    $("choiceModal").querySelector(
      ".opt-list button:not([disabled]):not([aria-disabled='true'])")?.focus();
  });

  // ---------- board rendering ----------
  function monsterMarkBackground(monster) {
    var colors = (monster.color_zh || "").split("/").map(function (color) {
      return monsterMarkColors.get(color);
    }).filter(Boolean);
    if (colors.length < 2) return colors[0] || "#595959";
    var stops = colors.map(function (color, i) {
      return color + " " + (i * 100 / colors.length) + "% " + ((i + 1) * 100 / colors.length) + "%";
    });
    return "linear-gradient(90deg, " + stops.join(", ") + ")";
  }
  function sideMarkClass(isMe) { return isMe ? "ally-mark" : "enemy-mark"; }
  function numberMark(value, classes, background, printed) {
    return "<span class='number-mark " + classes + "'" +
      (background ? " style='background:" + background + "'" : "") +
      " aria-hidden='true'>" + valueTextHtml(value, printed) + "</span>";
  }
  function fieldGradeMark(card, effectiveGrade) {
    if (card.grade == null) return "";
    return numberMark(effectiveGrade, "field-grade-mark", monsterMarkBackground(card), card.grade);
  }
  function monsterGradeMark(card, position = "field-grade-mark") {
    if (!MONSTER_GRADES[card.grade]) return "";
    return "<span class='number-mark " + position + " monster-grade-mark' style='background:" +
      monsterMarkBackground(card) + "' aria-hidden='true'>" +
      monsterGradeTextHtml(card.effectiveGrade ?? card.grade, card.grade) + "</span>";
  }
  function monsterAreaMark(area, isMe) {
    return numberMark(area, "monster-area-mark " + sideMarkClass(isMe));
  }
  function statBar(value, isMe, card, extraClass) {
    return "<span class='mat-card-meta stat-bar " + (isMe ? "ally" : "enemy") +
      (extraClass ? " " + extraClass : "") + "'" +
      (isMe ? " style='background:" + monsterMarkBackground(card) + "'" : "") + ">" +
      statHtml(card, value) + "</span>";
  }
  function matCardHtml(card, details, captionHtml, extraClass, gradeMarkHtml) {
    var description = esc(card.name_zh + (details ? " · " + details : ""));
    return "<button type='button' class='mat-card" + (extraClass ? " " + extraClass : "") + "' data-num='" + esc(card.num) +
      "' data-field-uid='" + esc(card.uid) + "' title='" + description + "' aria-label='" + description + "'>" + imgTag(card.image, card.name_zh) +
      (gradeMarkHtml || "") + (captionHtml || "") + "</button>";
  }
  function matCounterHtml(slot, label, count, content = "") {
    return "<div class='mat-slot " + slot + "'><div class='mat-slot-content'>" + content + "<span class='mat-label'>" +
      label + " <b>" + count + "</b></span></div></div>";
  }
  function rageSlotHtml(monster, isMe) {
    var images = monster.rageImages || [];
    var gaps = images.length - 1;
    var step = Math.min(3, 10 / Math.max(1, gaps));
    var cards = images.map(function (image, i) {
      var offset = (i - gaps / 2) * step;
      return "<span class='rage-card' data-rage-side='" + (isMe ? "me" : "opp") + "' data-rage-i='" + i +
        "' style='--rage-offset:" + offset + "%'>" + imgTag(image, "") + "</span>";
    }).join("");
    var stack = cards ? "<div class='rage-card-stack' aria-hidden='true'>" + cards + "</div>" : "";
    return matCounterHtml("rage-slot", "怒氣", monster.rage, stack);
  }
  function showDiscardModal(isMe) {
    if (!snap) return;
    hideHover();
    var p = snap.players[isMe ? myIdx : 1 - myIdx];
    var cards = p.discard.slice().reverse();
    $("cardModal").innerHTML = "<h2>" + (isMe ? "你的" : "對手的") + "棄牌區（" + cards.length + " 張）</h2>" +
      (cards.length ? "<div class='discard-grid'>" + cards.map(function (c) {
        return "<button type='button' class='discard-card' data-num='" + esc(c.num) + "'>" +
          imgTag(c.image, c.name_zh) + "<span>" + esc(c.name_zh) + "<br><span class='muted'>" +
          esc(c.num) + (c.grade == null ? "" : " · 等級 " + cardGradeTextHtml(c)) + "</span></span></button>";
      }).join("") + "</div>" : "<p class='muted'>棄牌區是空的。</p>") +
      "<div class='row'><button id='btnCloseCard'>關閉</button></div>";
    $("cardModalBg").classList.add("open");
    $("cardModal").querySelectorAll(".discard-card").forEach(function (b, i) {
      bindCardHover(b, b.dataset.num, cards[i] && cards[i].image);
      b.addEventListener("click", function () { showCardModal(b.dataset.num); });
    });
    $("btnCloseCard").addEventListener("click", closeCardModal);
  }
  // Rule 4.6.2: the monster deck area is not public to the opponent, so
  // only your own monster deck can be opened; the opponent's shows just
  // its card count. The snapshot likewise only carries the viewer's own
  // monster deck contents (opponent's is null).
  function showMonsterDeckModal(isMe) {
    if (!snap) return;
    if (!isMe) { toast("對手的怪獸牌組非公開（規則 4.6.2），只能看到張數。"); return; }
    hideHover();
    var p = snap.players[myIdx];
    var cards = (p.monsterDeck || []).slice().sort(function (a, b) {
      return (a.grade ?? 99) - (b.grade ?? 99) || a.num.localeCompare(b.num);
    });
    $("cardModal").innerHTML = "<h2>你的怪獸牌組（" + cards.length + " 張）</h2>" +
      (cards.length ? "<div class='discard-grid'>" + cards.map(function (c) {
        return "<button type='button' class='discard-card' data-num='" + esc(c.num) + "'>" +
          imgTag(c.image, c.name_zh) + "<span>" + esc(c.name_zh) + "<br><span class='muted'>" +
          esc(c.num) + (c.grade == null ? "" : " · 等級 " + cardGradeTextHtml(c)) + "</span></span></button>";
      }).join("") + "</div>" : "<p class='muted'>怪獸牌組是空的。</p>") +
      "<div class='row'><button id='btnCloseCard'>關閉</button></div>";
    $("cardModalBg").classList.add("open");
    $("cardModal").querySelectorAll(".discard-card").forEach(function (b, i) {
      bindCardHover(b, b.dataset.num, cards[i] && cards[i].image);
      b.addEventListener("click", function () { showCardModal(b.dataset.num); });
    });
    $("btnCloseCard").addEventListener("click", closeCardModal);
  }
  // ---------- stack viewer (v0.9.11) ----------
  // Field stacks are public information: both players' battle-card and
  // monster stacks, and battle stacks stored under a placed strategy
  // (e.g. BP05-058), can be inspected. Rows are top-first (top card in
  // the first row, under-cards in order below it); hovering a row shows
  // the usual large image + Chinese effect text (auto-fit, no scroll,
  // 40vw landscape cap, never intercepts clicks) and clicking a row
  // opens that card's detail modal, including the top card. Clicking
  // the field card itself keeps its original behaviour (top-card
  // detail); the vertical "疊X" chip (v0.9.13) / summary link opens it.
  // Like the discard viewer this only opens the card modal: it never
  // resolves or skips a pending effect choice, and Escape closes this
  // viewer first, so a minimized choice cannot be bypassed.
  function stackRowHtml(c, role) {
    var landscape = c.kind === "戰略";
    return "<button type='button' class='stack-row' data-num='" + esc(c.num) + "'>" +
      "<span class='choice-thumb" + (landscape ? " landscape" : "") + "'>" + imgTag(c.image, c.name_zh) + "</span>" +
      "<span class='choice-text'><b>" + esc(c.name_zh) + "</b> <span class='stack-role'>" + esc(role) + "</span><br>" +
      "<span class='muted'>" + esc(c.num) + (c.kind ? " · " + esc(c.kind) : "") +
      " · 等級 " + cardGradeTextHtml(c) + "</span></span></button>";
  }
  // cards are top-first; snapshot under-cards arrive bottom-first and
  // are reversed by the caller.
  function stackRowsHtml(cards, topRole) {
    return cards.map(function (c, i) {
      var role = i === 0 ? topRole :
        i === cards.length - 1 && cards.length > 2 ? "最底層（下方第 " + i + " 張）" :
        "下方第 " + i + " 張";
      return stackRowHtml(c, role);
    }).join("");
  }
  function showStackModal(title, bodyHtml, flatCards) {
    if (!snap) return;
    hideHover();
    $("cardModal").innerHTML = "<h2>" + esc(title) + "</h2>" +
      "<p class='muted'>由上而下：頂層在最上，下方卡依序排列。懸停看大圖與效果，點一列開卡片詳情。</p>" +
      bodyHtml +
      "<div class='row'><button id='btnCloseCard'>關閉</button></div>";
    $("cardModalBg").classList.add("open");
    $("cardModal").querySelectorAll(".stack-row").forEach(function (b, i) {
      bindCardHover(b, b.dataset.num, flatCards[i] && flatCards[i].image);
      b.addEventListener("click", function () { showCardModal(b.dataset.num); });
    });
    $("btnCloseCard").addEventListener("click", closeCardModal);
  }
  function showFieldStackModal(kind, isMe, index) {
    if (!snap) return;
    var p = snap.players[isMe ? myIdx : 1 - myIdx];
    var who = isMe ? "你的" : "對手的";
    if (kind === "monster") {
      var cards = [p.monster.top].concat((p.monster.under || []).slice().reverse());
      showStackModal(who + "怪獸疊卡（區域 " + p.monster.area + "，共 " + cards.length + " 張）",
        "<div class='stack-list'>" + stackRowsHtml(cards, "頂層（目前怪獸）") + "</div>", cards);
    } else if (kind === "battle") {
      var cell = p.areas[index - 1];
      if (!cell) return;
      var bcards = [cell.top].concat((cell.underCards || []).slice().reverse());
      showStackModal(who + "區域 " + index + " 交戰卡疊卡（共 " + bcards.length + " 張）",
        "<div class='stack-list'>" + stackRowsHtml(bcards, "頂層") + "</div>", bcards);
    } else if (kind === "strategy") {
      var card = p.strategies[index];
      if (!card) return;
      var stacks = card.underStacks || [];
      var flat = [card];
      var html = "<div class='stack-list'>" + stackRowHtml(card, "戰略卡（頂層）") + "</div>";
      stacks.forEach(function (st, i) {
        var rows = st.slice().reverse(); // stored bottom-first; show top-first
        flat = flat.concat(rows);
        html += "<h3 class='stack-group'>下方存入第 " + (i + 1) + " 疊（" + st.length + " 張）</h3>" +
          "<div class='stack-list'>" + stackRowsHtml(rows, "該疊頂層") + "</div>";
      });
      var total = stacks.reduce(function (n, st) { return n + st.length; }, 0);
      showStackModal(who + "戰略卡「" + card.name_zh + "」下方存入卡（" + stacks.length + " 疊，共 " + total + " 張）",
        html, flat);
    }
  }
  // v0.9.13: the chip shows a vertical "疊X" (X = under-card count;
  // for strategy cards the stored total across stacks). The descriptive
  // label stays in aria-label so screen readers keep the full meaning.
  function stackChipHtml(kind, isMe, index, count, label, extraClass) {
    return "<button type='button' class='stack-chip " + extraClass +
      "' data-stack='" + kind + ":" + (isMe ? "me" : "opp") + ":" + index +
      "' aria-label='查看整疊卡片（" + esc(label) + "）'>疊" + count + "</button>";
  }
  function renderSide(summary, mat, p, isMe) {
    var m = p.monster;
    var def = byId[m.top.num] || byNum[m.top.num];
    var threat = m.threat ?? m.top.threat ?? 0;
    var monsterGrade = m.top.effectiveGrade ?? m.top.grade;
    // Keep the labels upright outside the rotated mats. The ally label
    // uses the grade-I colour, while both marks follow the current monster.
    var threatLabel = $(isMe ? "myThreatLabel" : "oppThreatLabel");
    threatLabel.innerHTML = "威脅度：" + statHtml(m.top, threat, true) +
      "<span class='threat-marks' role='img' aria-label='怪獸等級 " + esc(monsterGrade) + "，區域 " + esc(m.area) + "'>" +
      monsterGradeMark(m.top) + monsterAreaMark(m.area, isMe) + "</span>";
    if (isMe) threatLabel.style.background = monsterMarkBackground({ color_zh: p.grade1Color_zh });

    var heading = isMe ? "你 · " + esc(p.name) + "（" + esc(p.deckId) + "）" :
      "對手<span class='muted'>手牌 " + p.handCount + " 張</span>";
    summary.innerHTML = "<h2>" + heading + "</h2>" +
      "<div class='monster-summary stat'><button type='button' class='monster-name' data-num='" + esc(m.top.num) +
      "' data-field-uid='" + esc(m.top.uid) + "'>" + esc(m.top.name_zh) + "</button>" +
      "<span>等級 <b>" + monsterGradeTextHtml(monsterGrade, m.top.grade) + "</b> · 區域 <b>" + m.area +
      "</b> · 威脅 <b>" + statHtml(m.top, threat) + "</b>" +
      (m.under.length ? " · <button type='button' class='stack-link' data-stack='monster:" +
        (isMe ? "me" : "opp") + ":0'>下方 " + m.under.length + " 張</button>" : "") + "</span>" +
      (def?.traits.length ? "<span class='muted'>" + def.traits.map(function (t) { return "《" + esc(t) + "》"; }).join(" ") + "</span>" : "") + "</div>";

    var placements = isMe && pending?.kind === "battle" ? p.battlePlacements?.[pending.uid] : null;
    var areaHtml = p.areas.map(function (cell, i) {
      var area = i + 1;
      var targetable = placements?.includes(area);
      var hasMonster = m.area === area;
      var cards = "";
      if (cell) {
        var grade = cell.grade ?? cell.top.grade;
        var power = cell.counterPower ?? cell.top.counter_power ?? 0;
        var stacked = cell.under ? " · 下方 " + cell.under + " 張" : "";
        cards += matCardHtml(cell.top, "等級 " + grade + " · 擊退 " + statText(cell.top, power) + stacked,
          statBar(power, isMe, cell.top), "",
          fieldGradeMark(cell.top, grade));
        // Stack chip at the card's top-right; when the monster shares
        // the area it takes that corner, so the battle chip shifts
        // left of the monster / below the grade circle (shared-area
        // class) and both chips stay visible. While placing a battle
        // card the slot is inert and the area-target overlay covers
        // the chip, so placement clicks are unaffected.
        if (cell.underCards && cell.underCards.length) {
          cards += stackChipHtml("battle", isMe, area, cell.underCards.length,
            "下方 " + cell.underCards.length + " 張",
            "battle-stack-chip" + (hasMonster ? " shared-area" : ""));
        }
      }
      if (hasMonster) {
        var confirmMonster = isMe && pending?.kind === "monster";
        var monsterClass = "mat-monster" + (cell ? " shared-area" : "") + (confirmMonster ? " monster-target" : "");
        cards += matCardHtml(m.top, (confirmMonster ? "確認手牌怪獸出現 · " : "") + "進攻怪獸 · 區域 " + area + " · 威脅 " + statText(m.top, threat) +
          (m.under.length ? " · 下方 " + m.under.length + " 張" : ""),
          statBar(threat, isMe, m.top, "monster-stat"),
          monsterClass, monsterGradeMark(m.top));
        if (m.under.length) {
          cards += stackChipHtml("monster", isMe, 0, m.under.length,
            "下方 " + m.under.length + " 張", "monster-stack-chip");
        }
      }
      var marker = hasMonster ? monsterAreaMark(area, isMe) :
        "<span class='mat-label area-number" + (cell ? " battle-area-mark" : "") + "' aria-hidden='true'>" + area + "</span>";
      return "<div class='mat-slot battle-area' data-area='" + area + "'><div class='mat-slot-content'" + (targetable ? " inert" : "") + ">" +
        cards + marker + "</div>" +
        (targetable ? "<button type='button' class='area-target' aria-label='出牌到區域 " + area + "'></button>" : "") + "</div>";
    }).join("");
    var strategyHtml = p.strategies.map(function (card, i) {
      var label = "戰略 " + (i + 1);
      var stored = card?.rageStored ? "累積怒氣 " + card.rageStored : "";
      var storedStacks = card?.underStacks || [];
      var storedCount = storedStacks.reduce(function (n, st) { return n + st.length; }, 0);
      var storedLabel = storedStacks.length ?
        "下方存入 " + storedStacks.length + " 疊 · " + storedCount + " 張" : "";
      var caption = stored ? "<span class='mat-card-meta'>" + esc(stored) + "</span>" : "";
      var details = [label, stored, storedLabel].filter(Boolean).join(" · ");
      return "<div class='mat-slot strategy-slot' data-strategy='" + (i + 1) + "'><div class='mat-slot-content'>" +
        (card ? matCardHtml(card, details, caption, "",
          fieldGradeMark(card, card.effectiveGrade ?? card.grade)) +
          (storedStacks.length ? stackChipHtml("strategy", isMe, i, storedCount,
            "下方 " + storedStacks.length + " 疊 · " + storedCount + " 張",
            "strategy-stack-chip") : "") :
          "<span class='mat-label'>" + label + "</span>") + "</div></div>";
    }).join("");
    var discardHtml = "<div class='mat-slot mat-pile discard-pile'><div class='mat-slot-content'>" +
      "<button type='button' class='discard-pile-btn' data-discard='" + (isMe ? "me" : "opp") +
      "' aria-label='查看" + (isMe ? "你的" : "對手的") + "棄牌區（" + p.discard.length + " 張）'>" +
      "<span class='mat-label'>棄牌 <b>" + p.discard.length + "</b></span></button></div></div>";
    var total = p.repelTotal ?? 0;
    var totalHtml = "<div class='repel-total " + (isMe ? "ally" : "enemy") + "'" +
      (isMe ? " style='background:" + monsterMarkBackground({ color_zh: p.grade1Color_zh }) + "'" : "") +
      ">合計擊退力：" + total.toLocaleString("en-US") + "</div>";
    var monsterDeckHtml = "<div class='mat-slot mat-pile'><div class='mat-slot-content'>" +
      "<button type='button' class='discard-pile-btn' data-monster-deck='" + (isMe ? "me" : "opp") +
      "' aria-label='" + (isMe ? "查看你的怪獸牌組（" + p.monsterDeckCount + " 張）" :
        "對手的怪獸牌組（" + p.monsterDeckCount + " 張，非公開）") + "'>" +
      "<span class='mat-label'>怪獸牌組 <b>" + p.monsterDeckCount + "</b></span></button></div></div>";
    mat.innerHTML = "<div class='mat-layout'>" + areaHtml + strategyHtml +
      rageSlotHtml(m, isMe) + monsterDeckHtml +
      matCounterHtml("mat-pile main-pile", "牌庫", p.deckCount) + discardHtml + totalHtml + "</div>";

    summary.onclick = mat.onclick = function (e) {
      var discardBtn = e.target.closest("[data-discard]");
      if (discardBtn) { showDiscardModal(discardBtn.dataset.discard === "me"); return; }
      var monsterDeckBtn = e.target.closest("[data-monster-deck]");
      if (monsterDeckBtn) { showMonsterDeckModal(monsterDeckBtn.dataset.monsterDeck === "me"); return; }
      var stackBtn = e.target.closest("[data-stack]");
      if (stackBtn) {
        var parts = stackBtn.dataset.stack.split(":");
        showFieldStackModal(parts[0], parts[1] === "me", Number(parts[2]));
        return;
      }
      var card = e.target.closest("[data-num]");
      if (isMe && pending?.kind === "monster" && card?.classList.contains("mat-monster")) {
        doAction({ kind: "playMonster", uid: pending.uid });
        return;
      }
      if (card) showCardModal(card.dataset.num, undefined, card.dataset.fieldUid);
    };
    mat.querySelectorAll(".area-target").forEach(function (target) {
      target.addEventListener("click", function () {
        if (pending?.kind === "battle") doAction({ kind: "playBattle", uid: pending.uid, area: Number(target.parentElement.dataset.area) });
      });
    });
  }
  function canSelectHandCard(legal, uid) {
    if (!legal) return false;
    if (pending?.kind === "rage") return legal.rageSources.includes(uid);
    if (pending?.kind === "advance") return legal.invasionCosts.includes(uid);
    return legal.battles.includes(uid) || legal.strategies.includes(uid) || legal.monsters.includes(uid);
  }
  function renderHand(p, enabled = true) {
    $("handTitle").textContent = "手牌（" + p.handCount + " 張）";
    var hand = $("myHand");
    hand.innerHTML = (p.hand || []).map(function (c) {
      var playable = enabled && canSelectHandCard(p.legal, c.uid);
      var selected = pending?.uid != null && pending.uid === c.uid;
      var gradeMark = "";
      var effectiveGrade = c.effectiveGrade ?? c.grade;
      var monster = isMonsterKind(c.kind);
      if (monster) {
        gradeMark = monsterGradeMark(c, "hand-grade-mark");
      } else if (c.grade != null && (c.kind === "交戰" || c.kind === "戰略")) {
        gradeMark = numberMark(effectiveGrade, "hand-grade-mark " + sideMarkClass(c.kind === "戰略"),
          null, c.grade);
      }
      // The hand shows printed stats and the printed advance icon. Keep
      // the full description available when the caption is just the name.
      var stat = monster ? c.threat : c.kind === "交戰" ? c.counter_power : null;
      var advance = c.advance_icon;
      var badges = advance == null ? "" :
        "<span class='hand-advance' data-advance='" + esc(advance) + "'>" + esc(advance) + "</span>";
      if (stat != null) badges += statBar(stat, true, c, monster ? "monster-stat" : "");
      var label = [c.name_zh, c.num, c.kind];
      if (effectiveGrade != null) label.push("等級 " + effectiveGrade);
      if (stat != null) label.push((monster ? "威脅度 " : "擊退力 ") + statText(c, stat));
      if (advance != null) label.push("進攻圖示 " + advance);
      var toggle = (monster || c.kind === "交戰") && pending?.kind !== "advance" && pending?.kind !== "rage";
      return "<button type='button' class='cardmini " + (playable ? "playable" : "unplayable") + (selected ? " sel" : "") +
        "' data-uid='" + esc(c.uid) + "' data-num='" + esc(c.num) + "' data-kind='" + esc(c.kind) + "'" +
        (toggle ? " aria-pressed='" + selected + "'" : "") +
        " aria-disabled='" + !playable + "' aria-label='" + esc(label.join(" · ")) + "'>" +
        "<span class='hand-card-art'>" + imgTag(c.image, c.name_zh) + gradeMark +
        "<span class='hand-badges' aria-hidden='true'>" + badges + "</span></span>" +
        "<span class='cap'><b>" + esc(c.name_zh) + "</b></span></button>";
    }).join("");
    hand.onclick = function (e) {
      var card = e.target.closest("[data-uid]");
      if (card) onHandCardClick(card.dataset.uid, card.dataset.kind);
    };
  }
  function renderLog() {
    if (!snap) return;
    var entries = snap.logEntries || snap.log.map(function (line) { return [line]; });
    logEl.innerHTML = entries.map(function (entry) {
      var line = entry.map(function (part) {
        if (part !== 0 && part !== 1) return highlightMonsterGrades(part);
        var isMe = part === myIdx;
        return "<span class='log-player " + sideMarkClass(isMe) + "'>" + (isMe ? "我方" : "敵方") + "</span>";
      }).join("");
      return "<div>" + line + "</div>";
    }).join("");
    logEl.scrollTop = logEl.scrollHeight;
  }
  function render() {
    if (!snap) return;
    var me = snap.players[myIdx], opp = snap.players[1 - myIdx];
    $("screen-game").style.setProperty("--ally-mark", monsterMarkBackground(me.monster.top));
    $("gameTitle").textContent = mode === "ai" ? "單機對戰 AI" : mode === "p2p-host" ? "P2P 對戰（房主 · 房間 " + roomCode + "）" : "P2P 對戰（加入 · 房間 " + roomCode + "）";
    $("turnBadge").textContent = "第 " + snap.turn + " 回合 · " + (snap.current === myIdx ? "你的回合" : "對手回合");
    var phase = snap.phase === "main-start" ? "main" : snap.phase;
    phaseSteps.forEach(function (step) {
      if (!snap.over && step.dataset.phase === phase) step.setAttribute("aria-current", "step");
      else step.removeAttribute("aria-current");
    });
    var result = $("battleResult");
    result.hidden = !snap.over;
    result.textContent = snap.over ? ("對戰結束：" + (snap.winner === myIdx ? "你獲勝！" : "你落敗") + "（" + snap.winReason + "）") : "";
    var myTurn = renderActions(me);
    renderSide($("oppSide"), $("oppPlaymat"), opp, false);
    $("oppHand").innerHTML = "<span class='card-back'></span>".repeat(opp.handCount);
    renderSide($("mySide"), $("myPlaymat"), me, true);
    var modalStat = $("modalStat");
    if (modalStat?.dataset.fieldUid && $("cardModalBg").classList.contains("open")) {
      modalStat.innerHTML = detailStatHtml(modalCard, modalStat.dataset.fieldUid);
    }
    renderHand(me, myTurn);
    renderLog();
    validateHoverAnchor();
  }
  function renderActions(me) {
    var busy = mode === "p2p-guest" ? remoteBusy : !!game && game === resolvingGame;
    var myTurn = !busy && !finishChoice && !snap.over && snap.current === myIdx && snap.phase === "main";
    updateChoiceReturnButton();
    var canAdvance = myTurn && me.legal?.canAdvance;
    // Rage pauses during resolution and other turns, when legal can be null.
    if (pending?.kind === "rage") {
      if (snap.over || !me.hand.some(c => isMonsterKind(c.kind))) pending = null;
    } else if (!myTurn || (pending?.kind === "advance" && !canAdvance) ||
        (pending?.uid && !canSelectHandCard(me.legal, pending.uid))) {
      pending = null;
    }
    var advancing = pending?.kind === "advance";
    var raging = myTurn && pending?.kind === "rage";
    $("btnAdvance").disabled = !canAdvance;
    $("btnAdvance").setAttribute("aria-pressed", String(advancing));
    $("btnAdvanceFromDeck").hidden = !myTurn || !me.legal?.advanceFromDeck;
    $("btnRage").disabled = !myTurn || !me.legal?.rageSources.length;
    $("btnRage").setAttribute("aria-pressed", String(raging));
    $("btnEndMain").disabled = !myTurn;
    $("btnSurrender").disabled = busy;
    $("btnSurrender").hidden = snap.over;
    $("btnRematch").hidden = !snap.over;
    if (snap.over) {
      hint("");
    } else if (!myTurn) {
      hint(finishChoice && choiceMinimized ? "效果選擇已縮小，可查看場上（含疊卡）、手牌與棄牌；點「回到效果選擇」繼續選擇。" :
        busy || snap.current === myIdx ? "處理中…" : "對手回合中，請稍候。");
    } else if (advancing) {
      hint("已選擇進攻。點選手牌捨棄，或再點「進攻」取消。");
    } else if (raging) {
      hint("可連續點選怪獸卡捨棄，再點「怒氣+1」取消。");
    } else if (pending?.kind === "monster") {
      hint("點我方場上的金框怪獸確認出現，再點原手牌取消。");
    } else if (pending?.kind === "battle") {
      hint("選擇亮起的其中一個區域。若已有交戰卡，通常會替換原卡；特殊疊放效果除外。");
    } else {
      hint("你的主要階段：出牌、進攻或結束階段。");
    }
    return myTurn;
  }

  function refreshBattle(activeGame) {
    snap = activeGame.snapshotFor(myIdx);
    render();
    if (mode === "p2p-host") broadcastState();
  }

  function presentAutoPhase(activeGame) {
    if (game !== activeGame) return;
    refreshBattle(activeGame);
    return new Promise(function (resolve) { setTimeout(resolve, AUTO_PHASE_PAUSE_MS); });
  }

  // ---------- actions ----------
  function onHandCardClick(uid, kind) {
    if (finishChoice) { hint("請先完成效果選擇（點「回到效果選擇」）。"); return; }
    if (!snap || snap.over || snap.current !== myIdx || snap.phase !== "main" ||
        (mode === "p2p-guest" ? remoteBusy : game === resolvingGame)) return;
    if (!canSelectHandCard(snap.players[myIdx].legal, uid)) {
      if (pending?.kind === "rage") hint("請點選怪獸卡捨棄，或再點「怒氣+1」取消。");
      else if (pending?.kind === "advance") hint("這張手牌不能用來進攻，請選擇亮框的手牌。");
      else hint("這張卡目前無法使用，請選擇亮框的手牌。");
      return;
    }
    if (pending?.kind === "advance") { doAction({ kind: "advance", uid: uid }); pending = null; render(); return; }
    if (pending?.kind === "rage") { doAction({ kind: "rage", uid: uid }); return; }
    if (kind === "戰略") {
      doAction({ kind: "playStrategy", uid: uid });
      return;
    }
    if (pending?.uid === uid) { pending = null; render(); return; }
    if (kind === "交戰" && !snap.players[myIdx].battlePlacements?.[uid]?.length) {
      hint("此卡目前不符合出現條件。");
      return;
    }
    pending = { kind: kind === "怪獸" ? "monster" : "battle", uid: uid };
    render();
    var firstTarget = $("myPlaymat").querySelector(".monster-target, .area-target");
    firstTarget?.focus({ preventScroll: true });
    firstTarget?.scrollIntoView({ block: "nearest" });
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
    refreshBattle(activeGame);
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
    refreshBattle(activeGame);
    if (error) hint("無法完成 AI 回合：" + error.message);
  }
  $("btnAdvance").addEventListener("click", function () {
    if (finishChoice) return;
    pending = pending?.kind === "advance" ? null : { kind: "advance" };
    render();
  });
  $("btnAdvanceFromDeck").addEventListener("click", function () {
    if (finishChoice) return;
    pending = null;
    doAction({ kind: "advance", uid: null });
  });
  $("btnRage").addEventListener("click", function () {
    if (finishChoice) return;
    pending = pending?.kind === "rage" ? null : { kind: "rage" };
    render();
  });
  $("btnEndMain").addEventListener("click", function () { if (!finishChoice) doAction({ kind: "endMain" }); });
  $("btnSurrender").addEventListener("click", function () {
    if (!confirm("確定投降嗎？")) return;
    closeBattleMenu(true);
    doAction({ kind: "surrender" });
  });
  $("btnRematch").addEventListener("click", function () {
    closeBattleMenu(true);
    doAction({ kind: "rematch" });
  });
  function returnToCards() {
    game = null; mode = null; snap = null;
    pending = null; resolvingGame = null; remoteBusy = false;
    if (finishChoice) finishChoice({});
    choiceMinimized = false;
    $("choiceModalBg").classList.remove("open");
    updateChoiceReturnButton();
    closeCardModal();
    showScreen("cards");
  }
  $("btnQuitGame").addEventListener("click", function () {
    if (roomState === "hosting" || roomState === "joined") leaveRoom();
    else returnToCards();
  });

  // ---------- battle start (uses right-side current deck) ----------
  function deckProblemsMessage() {
    var problems = rules.battleDeckProblems(currentDeckDef(), byId);
    if (!problems.length) return null;
    return "目前牌組無法開始對戰\n" + problems.map(function (p) { return "· " + p; }).join("\n");
  }
  function showBattleMsg(msg) {
    var el = $("battleMsg");
    if (!msg) { el.style.display = "none"; el.textContent = ""; return; }
    el.style.display = "";
    el.textContent = msg;
  }
  async function startBattle(activeGame, opponentDeckId, first) {
    resolvingGame = activeGame;
    pending = null;
    showScreen("game");
    try {
      activeGame.start("CUSTOM", opponentDeckId, first);
      await activeGame.openingTurn;
    } catch (e) {
      if (game !== activeGame) return;
      if (mode === "p2p-host") closeRoom(e.message);
      else {
        returnToCards();
        showBattleMsg(e.message);
      }
      return;
    } finally {
      if (resolvingGame === activeGame) resolvingGame = null;
    }
    if (game !== activeGame) return;
    refreshBattle(activeGame);
    if (mode === "ai" && first !== myIdx) await runAITurn();
  }
  function startLocalGame(rematch) {
    var ids = DECKS.map(function (d) { return d.id; });
    var aiDeckId = ids[Math.floor(Math.random() * ids.length)];
    game = new GodzillaEngine.Game(CARDS, { decks: runtimeDecks() }, { onAutoPhase: presentAutoPhase });
    var activeGame = game;
    var aiChooser = new GodzillaAI.AIChooser(activeGame, 1);
    activeGame.chooser = {
      choose: async function (req) {
        if (game !== activeGame) return {};
        if (req.player === 0) {
          refreshBattle(activeGame);
          return await humanChoose(req);
        }
        return await aiChooser.choose(req);
      },
    };
    myIdx = 0; mode = "ai";
    return startBattle(activeGame, aiDeckId, rematch ? 1 : 0);
  }
  $("btnVsAI").addEventListener("click", function () {
    if (roomState !== "idle") return;
    var msg = deckProblemsMessage();
    if (msg) { showBattleMsg(msg); alert(msg); return; }
    showBattleMsg(null);
    startLocalGame(false);
  });

  // ---------- P2P (PeerJS, host-authoritative) ----------
  var roomState = "idle", roomConnectTimer = null;
  var hostDeckDef = null;
  var legacyJoinButton = $("btnJoinShow");
  function setRoomState(state) {
    clearTimeout(roomConnectTimer);
    roomState = state;
    var inRoom = state === "hosting" || state === "joined";
    var connecting = state === "opening" || state === "joining";
    $("btnHost").textContent = inRoom ? "離開" : state === "opening" ? "開房中…" : "開房間";
    $("btnHost").disabled = connecting;
    $("hostBox").hidden = state !== "hosting";
    $("roomCode").textContent = state === "hosting" ? roomCode : "";
    $("joinBox").hidden = inRoom;
    $("joinCode").disabled = connecting;
    $("btnJoin").disabled = connecting;
    $("btnJoin").textContent = state === "joining" ? "連線中…" : "連線加入";
    $("btnVsAI").disabled = state !== "idle";
    $("btnCopyCodeInGame").hidden = state !== "hosting";
    if (legacyJoinButton) {
      $("hostBox").style.display = state === "hosting" ? "" : "none";
      if (inRoom) $("joinBox").style.display = "none";
      legacyJoinButton.hidden = inRoom;
      legacyJoinButton.disabled = connecting;
    }
  }
  function closeRoom(message) {
    var closingPeer = peer;
    var wasInRoom = roomState === "hosting" || roomState === "joined";
    peer = null; conn = null; roomCode = null;
    hostDeckDef = null; guestDeckDef = null; guestDeckId = null;
    if (wasInRoom) {
      returnToCards();
      Object.values(pendingChoices).forEach(function (finish) { finish({}); });
      pendingChoices = {};
    }
    setRoomState("idle");
    if (closingPeer) closingPeer.destroy();
    showBattleMsg(message);
    if (wasInRoom && message) toast(message);
  }
  function roomDeck() {
    var msg = deckProblemsMessage();
    if (msg) { showBattleMsg(msg); alert(msg); return null; }
    if (typeof Peer === "undefined") { showBattleMsg("連線元件尚未就緒，請稍候再試。"); return null; }
    return currentDeckDef();
  }
  function connectRoom(state, code) {
    roomCode = code;
    showBattleMsg(null);
    setRoomState(state);
    var opening = state === "opening";
    var errorMessage = opening ? "建立房間失敗，請重試。" : "連線失敗，請確認房間碼後重試。";
    var activePeer;
    try {
      activePeer = opening ? new Peer("gzltcg-" + code) : new Peer();
    } catch (e) {
      closeRoom(errorMessage);
      return null;
    }
    peer = activePeer;
    activePeer.on("error", function (error) {
      if (peer !== activePeer) return;
      if (error && error.type === "peer-unavailable") closeRoom("找不到房間，請確認房間碼後重試。");
      else closeRoom(roomState === state ? errorMessage : "房間連線已中斷。");
    });
    activePeer.on("disconnected", function () {
      if (peer === activePeer && !conn?.open) closeRoom("房間連線已中斷。");
    });
    activePeer.on("close", function () {
      if (peer === activePeer) closeRoom("房間連線已中斷。");
    });
    roomConnectTimer = setTimeout(function () {
      if (peer === activePeer && roomState === state) closeRoom(errorMessage);
    }, 20000);
    return activePeer;
  }
  function broadcastState() {
    if (conn && conn.open && game) conn.send({ type: "state", snap: game.snapshotFor(1), busy: game === resolvingGame });
  }
  function hostChooser(activeGame) {
    return {
      choose: async function (req) {
        if (game !== activeGame) return {};
        refreshBattle(activeGame);
        if (req.player === 0) return await humanChoose(req);
        var ai = new GodzillaAI.AIChooser(activeGame, req.player);
        if (!conn || !conn.open) return await ai.choose(req);
        var id = ++choiceSeq;
        return await new Promise(function (resolve) {
          var timer = setTimeout(function () {
            delete pendingChoices[id];
            activeGame.logMsg(req.player, "選擇逾時，改以 AI 選擇。");
            resolve(ai.choose(req));
          }, 120000);
          pendingChoices[id] = function (sel) { clearTimeout(timer); resolve(sel); };
          conn.send({ type: "choice", id: id, req: req });
        });
      },
    };
  }
  function startHostGame(gDeckId, first = 0) {
    game = new GodzillaEngine.Game(CARDS, { decks: runtimeDecks(hostDeckDef) }, { onAutoPhase: presentAutoPhase });
    game.chooser = hostChooser(game);
    myIdx = 0; mode = "p2p-host";
    return startBattle(game, gDeckId, first);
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
    refreshBattle(activeGame);
    if (error) {
      if (action.fromGuest && conn && conn.open) conn.send({ type: "error", message: error.message });
      else hint("無法執行：" + error.message);
    }
  }
  function setupHostConn(c) {
    if (roomState !== "hosting" || conn?.open) { c.close(); return; }
    if (conn) conn.close();
    conn = c;
    var joined = false;
    c.on("data", function (msg) {
      if (!msg || conn !== c) return;
      if (msg.type === "hello") {
        if (joined) return;
        var deck = msg.deckDef ? {
          id: "GUEST", name_zh: typeof msg.deckDef.name_zh === "string" && msg.deckDef.name_zh || "對手牌組",
          main_deck: msg.deckDef.main_deck, monster_deck: msg.deckDef.monster_deck,
        } : DECKS.find(function (d) { return d.id === msg.deckId; });
        var problems = deck ? rules.battleDeckProblems(deck, byId) : ["找不到對手的牌組"];
        if (problems.length) {
          showBattleMsg("對手牌組無法開戰，房間仍可加入。");
          c.send({ type: "deck-rejected", message: problems.join("\n") });
          conn = null;
          setTimeout(function () { if (c.open) c.close(); }, 500);
          return;
        }
        guestDeckDef = deck.id === "GUEST" ? deck : null;
        guestDeckId = deck.id;
        joined = true;
        showBattleMsg(null);
        startHostGame(guestDeckId);
      } else if (joined && msg.type === "action" && msg.action) {
        hostApplyAction({ ...msg.action, fromGuest: true });
      } else if (joined && msg.type === "choice-answer") {
        var fn = pendingChoices[msg.id];
        if (fn) { delete pendingChoices[msg.id]; fn(msg.sel); }
      }
    });
    c.on("close", function () {
      if (conn !== c) return;
      if (joined) closeRoom("對手已離線，房間已關閉。");
      else conn = null;
    });
    c.on("error", function () {
      if (conn !== c) return;
      if (joined) closeRoom("與對手的連線已中斷，房間已關閉。");
      else {
        conn = null;
        c.close();
        showBattleMsg("對手連線失敗，房間仍可加入。");
      }
    });
  }
  async function copyRoomCode() {
    if (roomState !== "hosting") return;
    var activePeer = peer;
    var ok = await copyText(roomCode);
    if (peer === activePeer) toast(ok ? "[已複製]" : "複製失敗，請手動選取房間碼");
  }
  function leaveRoom() {
    if (snap && !snap.over && !confirm("確定離開對戰？房間將會關閉。")) return;
    closeRoom();
  }
  $("btnHost").addEventListener("click", function () {
    if (roomState === "hosting" || roomState === "joined") {
      leaveRoom();
      return;
    }
    if (roomState !== "idle") return;
    var deck = roomDeck();
    if (!deck) return;
    var code = String(Math.floor(1000 + Math.random() * 9000));
    var activePeer = connectRoom("opening", code);
    if (!activePeer) return;
    hostDeckDef = deck;
    activePeer.on("open", function () {
      if (peer !== activePeer) return;
      if (mode === "ai") returnToCards();
      setRoomState("hosting");
      copyRoomCode();
    });
    activePeer.on("connection", function (c) {
      if (peer === activePeer) setupHostConn(c);
      else c.close();
    });
  });
  $("btnCopyCode").addEventListener("click", copyRoomCode);
  $("btnCopyCodeInGame").addEventListener("click", copyRoomCode);
  function joinRoom(event) {
    event.preventDefault();
    if (roomState !== "idle") return;
    var code = ($("joinCode").value || "").trim();
    if (!/^\d{4}$/.test(code)) { showBattleMsg("請輸入 4 位數房間碼。"); return; }
    var def = roomDeck();
    if (!def) return;
    var activePeer = connectRoom("joining", code);
    if (!activePeer) return;
    activePeer.on("open", function () {
      if (peer !== activePeer) return;
      var c = activePeer.connect("gzltcg-" + code, { reliable: true });
      if (peer !== activePeer) return;
      if (!c) { closeRoom("連線失敗，請確認房間碼後重試。"); return; }
      conn = c;
      c.on("open", function () {
        if (conn !== c) return;
        c.send({ type: "hello", deckId: "GUEST", deckDef: { name_zh: def.name_zh, main_deck: def.main_deck, monster_deck: def.monster_deck } });
      });
      c.on("data", function (msg) {
        if (!msg || conn !== c) return;
        if (msg.type === "deck-rejected") {
          closeRoom("房主拒絕牌組\n" + msg.message);
        } else if (msg.type === "state") {
          if (roomState === "joining") {
            if (mode === "ai") returnToCards();
            myIdx = 1; mode = "p2p-guest";
            setRoomState("joined");
          }
          snap = msg.snap;
          remoteBusy = !!msg.busy;
          if (!remoteBusy && finishChoice) finishChoice({});
          showScreen("game");
          render();
        }
        else if (msg.type === "choice") {
          if (finishChoice) finishChoice({});
          humanChoose(msg.req).then(function (sel) {
            if (conn === c && c.open) c.send({ type: "choice-answer", id: msg.id, sel: sel });
          });
        } else if (msg.type === "error") { hint("房主回覆：" + msg.message); }
      });
      function connectionLost() {
        if (conn === c) closeRoom("與房主的連線已中斷。");
      }
      c.on("close", connectionLost);
      c.on("error", connectionLost);
    });
  }
  if (legacyJoinButton) {
    // An older cached page exposes the join controls in a separate row.
    $("hostStatus").hidden = true;
    $("btnCancelHost").hidden = true;
    legacyJoinButton.addEventListener("click", function () { $("joinBox").style.display = ""; });
    $("btnJoin").addEventListener("click", joinRoom);
  } else $("joinBox").addEventListener("submit", joinRoom);

  // ---------- init ----------
  function populateFilterOptions() {
    var kws = {};
    var exps = {};
    CARDS.forEach(function (c) {
      c.keywords.forEach(function (k) { kws[k] = true; });
      c.expansions.forEach(function (e) { exps[e] = true; });
    });
    fillFilter("fKeyword", Object.keys(kws), KEYWORD_ZH);
    fillFilter("fExpansion", Object.keys(exps));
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
