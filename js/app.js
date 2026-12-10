/* Godzilla TCG web game - UI + P2P (PeerJS, host-authoritative). Phase 1. */
(function () {
  "use strict";
  var CARDS = [], DECKS = [], byNum = {};
  var myDeckId = "SD01", aiDeckId = null;
  var game = null, myIdx = 0, mode = null; // mode: 'ai' | 'p2p-host' | 'p2p-guest'
  var snap = null, aiChooser = null;
  var pending = null; // {kind:'battle'|'advance'|'rage'|'evolve', uid}
  var peer = null, conn = null, roomCode = null, choiceSeq = 0, pendingChoices = {};
  var guestDeckId = null;
  var logEl = document.getElementById("log");

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); }
  function imgUrl(img) { return (img && img.drive_url) || (img && img.official_url) || ""; }
  function imgTag(img, alt) {
    var u = imgUrl(img), off = img && img.official_url ? " onerror=\"this.onerror=null;this.src='" + img.official_url + "'\"" : "";
    return "<img src=\"" + u + "\" alt=\"" + esc(alt || "") + "\"" + off + " loading=\"lazy\">";
  }
  function toast(msg) { var h = $("hint"); if (h) h.textContent = msg; }

  // ---------- navigation ----------
  document.querySelectorAll("[data-nav]").forEach(function (b) {
    b.addEventListener("click", function () { showScreen(b.getAttribute("data-nav")); });
  });
  function showScreen(name) {
    ["menu", "game", "cards", "decks", "help"].forEach(function (n) {
      $("screen-" + n).classList.toggle("active", n === name);
    });
    if (name === "cards") renderCardList();
    if (name === "decks") renderDeckLists();
  }

  // ---------- data ----------
  async function loadData() {
    var c = await fetch("data/phase1_cards.json").then(function (r) { return r.json(); });
    var d = await fetch("data/decks.json").then(function (r) { return r.json(); });
    CARDS = c; DECKS = d.decks;
    CARDS.forEach(function (x) { byNum[x.number] = x; });
  }

  // ---------- menu / deck pick ----------
  var COLOR_HEX = { "赤": "#c8102e", "青": "#3a6fd8", "緑": "#2e9e4f", "白": "#e8e8e8" };
  function renderDeckPick() {
    var el = $("deckPick"); el.innerHTML = "";
    DECKS.forEach(function (d) {
      var g1 = Object.keys(d.monster_deck).map(function (n) { return byNum[n]; })
        .sort(function (a, b) { return a.grade - b.grade; })[0];
      var div = document.createElement("div");
      div.className = "deckcard" + (d.id === myDeckId ? " sel" : "");
      div.innerHTML = "<h3>" + d.id + " " + esc(d.name_zh) + "</h3>" +
        "<div class=\"muted\">" + esc(d.name_jp) + "</div>" +
        "<div style=\"margin-top:6px\"><span class=\"colorchip\" style=\"background:" + (COLOR_HEX[g1.color] || "#888") + "\"></span>" + esc(g1.color_zh) + " · 怪獸 " +
        Object.keys(d.monster_deck).map(function (n) { return byNum[n].name_zh + "（" + byNum[n].grade + "）"; }).join("、") + "</div>" +
        "<div class=\"muted\" style=\"margin-top:6px\">主牌組 50 張 ＋ 怪獸牌組 4 張</div>";
      div.addEventListener("click", function () { myDeckId = d.id; renderDeckPick(); });
      el.appendChild(div);
    });
  }

  // ---------- card list ----------
  function renderCardList() {
    var fd = $("fDeck").value, fk = $("fKind").value, fc = $("fColor").value, ft = ($("fText").value || "").trim();
    var list = CARDS.filter(function (c) {
      if (fd && !c.number.startsWith(fd) && !(c.expansion === fd)) {
        // card belongs to deck fd if it appears in that deck's card pool
        var d = DECKS.filter(function (x) { return x.id === fd; })[0];
        if (!d || !(d.main_deck[c.number] || d.monster_deck[c.number])) return false;
      }
      if (fk && c.kind !== fk) return false;
      if (fc && c.color !== fc) return false;
      if (ft && (c.name_zh + c.name_jp + c.number).indexOf(ft) < 0) return false;
      return true;
    });
    $("cardCount").textContent = "共 " + list.length + " 張（點卡片查看詳情與異圖切換）";
    var grid = $("cardGrid"); grid.innerHTML = "";
    list.forEach(function (c) {
      var div = document.createElement("div");
      div.className = "cardmini";
      div.innerHTML = imgTag(c.image, c.name_zh) +
        "<div class=\"cap\"><b>" + esc(c.name_zh) + "</b><br>" + c.number + " · " + esc(c.kind_zh) +
        " · 等級 " + c.grade + (c.threat ? " · 威脅 " + c.threat : "") + (c.counter_power ? " · 擊退 " + c.counter_power : "") + "</div>";
      div.addEventListener("click", function () { showCardModal(c.number); });
      grid.appendChild(div);
    });
  }
  ["fDeck", "fKind", "fColor"].forEach(function (id) { $(id).addEventListener("change", renderCardList); });
  $("fText").addEventListener("input", renderCardList);

  // ---------- deck lists ----------
  function renderDeckLists() {
    var el = $("deckLists"); el.innerHTML = "";
    DECKS.forEach(function (d) {
      var div = document.createElement("div");
      div.className = "side"; div.style.marginBottom = "12px";
      var rows = "<div class='warn'>⚠ 暫定牌表——" + esc(d.provisional_note) + "</div><p class='muted'>" + esc(d.notes) + "</p>";
      rows += "<p><b>怪獸牌組（4 張）：</b>" + Object.keys(d.monster_deck).map(function (n) {
        var c = byNum[n]; return esc(c.name_zh) + "（" + n + "，等級 " + c.grade + "）× " + d.monster_deck[n];
      }).join("、") + "</p>";
      rows += "<p><b>主牌組（50 張）：</b></p><div class='kv'>";
      Object.keys(d.main_deck).sort().forEach(function (n) {
        var c = byNum[n];
        rows += esc(c.name_zh) + "（" + n + "）× " + d.main_deck[n] + "　";
      });
      rows += "</div><p class='muted'>驗證：主牌組 " + d.validation.main_total + " 張；怪獸等級 " +
        d.validation.monster_grades.join("、") + "；進攻圖示 2 合計 " + d.validation.advance_icon_2_in_main +
        " 張（≤10）；同卡號合計最多 " + d.validation.max_copies_combined + " 張（≤4）；顏色：" + esc(d.validation.grade1_color) + "／白。</p>";
      div.innerHTML = "<h3>" + d.id + " " + esc(d.name_zh) + "（" + esc(d.name_jp) + "）</h3>" + rows;
      el.appendChild(div);
    });
  }

  // ---------- card modal ----------
  var modalCard = null, modalVariant = 0;
  function showCardModal(num, variantIdx) {
    var c = byNum[num]; if (!c) return;
    modalCard = c; modalVariant = variantIdx || 0;
    var v = c.variants[modalVariant] || c.variants[0];
    var btns = c.variants.map(function (vv, i) {
      return "<button data-v=\"" + i + "\" class=\"" + (i === modalVariant ? "sel" : "") + "\">" + (i + 1) + "</button>";
    }).join("");
    $("cardModal").innerHTML =
      "<h2>" + esc(c.name_zh) + " <span class='muted'>" + esc(c.name_jp) + " · " + c.number + "</span></h2>" +
      "<div class='carddetail'><div>" + imgTag(v, c.name_zh) +
      "<div class='variant-btns'>" + btns + "</div>" +
      "<div class='muted'>異圖 " + (modalVariant + 1) + " / " + c.variants.length + "（" + esc(v.picture) + "）" +
      (v.drive_id ? " · Drive 圖片已驗證" : " · 官網圖片備援") + "</div></div>" +
      "<div><div class='kv'>種類：<b>" + esc(c.kind_zh) + "</b>　顏色：<b>" + esc(c.color_zh) + "</b>　等級：<b>" + c.grade + "</b>" +
      (c.threat ? "　威脅度：<b>" + c.threat + "</b>" : "") + (c.counter_power ? "　擊退力：<b>" + c.counter_power + "</b>" : "") +
      "　進攻圖示：<b>" + c.advance_icon + "</b><br>特徵：" + (c.traits.length ? c.traits.map(function (t) { return "《" + esc(t) + "》"; }).join(" ") : "—") +
      "<br>系列：" + esc(c.expansion) + "　稀有度：" + esc(c.rarity) +
      "</div><h3>效果（繁中翻譯）</h3><p>" + esc(c.text_zh || "（無效果）") + "</p>" +
      "<h3>日文原文</h3><p class='muted'>" + esc(c.text_jp || "—") + "</p>" +
      "<p class='muted'>" + esc(c.source) + "</p>" +
      "<div class='row'><button id='btnCloseCard'>關閉</button></div></div></div>";
    $("cardModalBg").classList.add("open");
    $("cardModal").querySelectorAll("[data-v]").forEach(function (b) {
      b.addEventListener("click", function () { showCardModal(num, parseInt(b.getAttribute("data-v"), 10)); });
    });
    $("btnCloseCard").addEventListener("click", function () { $("cardModalBg").classList.remove("open"); });
  }
  $("cardModalBg").addEventListener("click", function (e) { if (e.target === $("cardModalBg")) $("cardModalBg").classList.remove("open"); });

  // ---------- choice modal (engine chooser for humans) ----------
  function humanChoose(req) {
    return new Promise(function (resolve) {
      var m = $("choiceModal");
      var title = { "destroy-targets": "選擇破壞目標", "destroy-by-grade": "選擇破壞目標", "discard-to": "捨棄手牌",
        "discard-one-battle": "捨棄 1 張交戰卡", "discard-one-strategy": "捨棄 1 張戰略卡",
        "choose-area": "選擇區域", "choose-option": "選擇效果", "evolve": "進化",
        "yes-no": "是否發動？" }[req.kind] || "請選擇";
      var html = "<h2>" + esc(title) + "</h2><p>" + esc(req.prompt || "") + "</p><div class='opt-list'>";
      function optBtn(label, val) {
        return "<button data-val='" + esc(JSON.stringify(val)) + "'>" + esc(label) + "</button>";
      }
      if (req.kind === "destroy-targets") {
        req.options.forEach(function (o) { html += optBtn(o.label, { areas: [o.area] }); });
        if ((req.max || 1) > 1) html += optBtn("全選（最多 " + req.max + " 張）", { areas: req.options.slice(0, req.max).map(function (o) { return o.area; }) });
        html += optBtn("跳過（不破壞）", { areas: [] });
      } else if (req.kind === "destroy-by-grade") {
        req.options.forEach(function (o) { html += optBtn(o.label, { areas: [o.area] }); });
        html += optBtn("跳過", { areas: [] });
      } else if (req.kind === "discard-to" || req.kind === "discard-one-battle" || req.kind === "discard-one-strategy") {
        req.hand.forEach(function (c) { html += optBtn(c.name_zh + "（等級 " + c.grade + " · " + c.kind + "）", { uid: c.uid }); });
        if (req.skippable) html += optBtn("跳過", { skip: true });
      } else if (req.kind === "choose-area") {
        if (req.options) req.options.forEach(function (o) { html += optBtn(o.label, { area: o.area }); });
        else for (var a = 1; a <= 8; a++) html += optBtn("區域 " + a, { area: a });
      } else if (req.kind === "choose-option") {
        req.options.forEach(function (o) { html += optBtn(o.label, { id: o.id }); });
      } else if (req.kind === "evolve") {
        req.options.forEach(function (o) { html += optBtn(o.label, { area: o.area }); });
        html += optBtn("跳過", { skip: true });
      } else if (req.kind === "yes-no") {
        html += optBtn("是，發動", { yes: true }) + optBtn("否", { yes: false });
      }
      html += "</div>";
      m.innerHTML = html;
      $("choiceModalBg").classList.add("open");
      m.querySelectorAll("[data-val]").forEach(function (b) {
        b.addEventListener("click", function () {
          $("choiceModalBg").classList.remove("open");
          try { resolve(JSON.parse(b.getAttribute("data-val"))); } catch (e) { resolve({}); }
        });
      });
    });
  }

  // ---------- board rendering ----------
  function monsterHtml(p, who) {
    var m = p.monster;
    return "<div class='monster-row'><div style='width:84px'>" + imgTag(m.top.image, m.top.name_zh) + "</div>" +
      "<div><div style='font-weight:700'>" + esc(m.top.name_zh) + " <span class='muted'>（" + m.top.num + "）</span></div>" +
      "<div class='stat'>等級 <b>" + m.top.grade + "</b> · 區域 <b>" + m.area + "</b> · 怒氣 <b>" + m.rage + "</b>" +
      (m.under.length ? " · 下方疊了 " + m.under.length + " 張" : "") + "</div>" +
      "<div class='muted'>特徵：" + (byNum[m.top.num].traits.map(function (t) { return "《" + esc(t) + "》"; }).join(" ") || "—") + "</div>" +
      "<div class='muted'>點擊怪獸卡查看詳情</div></div></div>";
  }
  function renderSide(el, p, isMe) {
    var o = isMe ? snap.players[1 - myIdx] : snap.players[myIdx];
    var html = "<h2><span>" + (isMe ? "你" : "對手") + " · " + esc(p.name) + "（" + esc(p.deckId) + "）</span><span>" +
      "牌庫 " + p.deckCount + " · 手牌 " + p.handCount + " · 棄牌 " + p.discard.length + "</span></h2>";
    html += monsterHtml(p, isMe ? "me" : "opp");
    html += "<div class='areas'>";
    for (var a = 1; a <= 8; a++) {
      var cell = p.areas[a - 1];
      var cls = "area" + (a === 8 && !isMe ? " opp8" : "");
      if (isMe && pending && pending.kind === "battle") cls += " targetable";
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
      var legal = game && mode === "ai" ? game.legalActions(game.state.players[myIdx]) :
        (game ? { battles: [], strategies: [], monsters: [], rageSources: [] } : null);
      (p.hand || []).forEach(function (c) {
        var playable = false, why = "";
        if (game && mode !== "p2p-guest") {
          var gp = game.state.players[myIdx];
          if (c.kind === "交戰") playable = game.canPlayBattle(gp, { def: byNum[c.num], uid: c.uid });
          else if (c.kind === "戰略") playable = game.canPlayStrategy(gp, { def: byNum[c.num], uid: c.uid });
          else if (c.kind === "怪獸") playable = !gp.monsterPlayed && game.canPlayMonster(gp, { def: byNum[c.num], uid: c.uid });
        } else if (mode === "p2p-guest") {
          playable = true; // host validates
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
    // wire clicks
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
    var phaseName = { main: "主要階段", repel: "擊退階段", end: "結束階段" }[snap.phase] || snap.phase;
    $("phaseBadge").textContent = snap.over ? ("對戰結束：" + (snap.winner === myIdx ? "你獲勝！" : "你落敗") + "（" + snap.winReason + "）") : phaseName;
    renderSide($("oppSide"), opp, false);
    renderSide($("mySide"), me, true);
    renderLog();
    var myTurn = !snap.over && snap.current === myIdx && snap.phase === "main";
    ["btnAdvance", "btnRage", "btnEvolve", "btnEndMain"].forEach(function (id) { $(id).disabled = !myTurn; });
    $("btnSurrender").style.display = snap.over ? "none" : "";
    $("btnRematch").style.display = snap.over ? "" : "none";
    if (!myTurn && !snap.over) {
      if (pending) { pending = null; }
      toast(snap.current === myIdx ? "處理中…" : "對手回合中，請稍候。");
    } else if (myTurn) {
      toast("你的主要階段：出牌、進攻或結束階段。");
    }
  }

  // ---------- actions ----------
  function onHandCardClick(uid, kind) {
    if (!snap || snap.over || snap.current !== myIdx || snap.phase !== "main") return;
    if (pending && pending.kind === "advance") { doAction({ kind: "advance", uid: uid }); pending = null; render(); return; }
    if (pending && pending.kind === "rage") {
      if (kind !== "怪獸") { toast("請點一張怪獸卡捨棄得怒氣。"); return; }
      doAction({ kind: "rage", uid: uid }); pending = null; render(); return;
    }
    if (kind === "交戰") {
      if (pending && pending.uid === uid) { pending = null; render(); return; }
      pending = { kind: "battle", uid: uid };
      toast("選擇一個空格區域出這張交戰卡（再點一次取消）。");
      render();
    } else if (kind === "戰略") {
      doAction({ kind: "playStrategy", uid: uid });
    } else if (kind === "怪獸") {
      pending = { kind: "monster-menu", uid: uid };
      var m = $("choiceModal");
      m.innerHTML = "<h2>怪獸卡</h2><p>要如何使用這張怪獸卡？</p><div class='opt-list'>" +
        "<button data-a='play'>出現為新的進攻怪獸（每回合 1 次，需同等級＋同特徵／【強襲】）</button>" +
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
      if (conn && conn.open) conn.send({ type: "action", action: action });
      else toast("尚未連線到房主。");
      return;
    }
    applyLocalAction(action);
  }
  async function applyLocalAction(action) {
    if (!game) return;
    var p = game.state.players[myIdx];
    try {
      if (action.kind === "playBattle") await game.playBattle(p, action.uid, action.area);
      else if (action.kind === "playStrategy") await game.playStrategy(p, action.uid);
      else if (action.kind === "rage") await game.discardMonsterForRage(p, action.uid);
      else if (action.kind === "playMonster") await game.playMonster(p, action.uid);
      else if (action.kind === "advance") await game.doAdvance(p, action.uid);
      else if (action.kind === "evolve") await game.evolve(p, action.area);
      else if (action.kind === "endMain") { pending = null; await game.endMainPhase(); afterLocalTurn(); return; }
      else if (action.kind === "surrender") { game.surrender(myIdx); }
      else if (action.kind === "rematch") {
        if (mode === "p2p-host") { hostApplyAction({ kind: "rematch" }); return; }
        startLocalGame(true); return;
      }
    } catch (e) {
      toast("無法執行：" + e.message);
    }
    pending = null;
    snap = game.snapshotFor(myIdx);
    render();
    if (mode === "p2p-host") broadcastState();
    if (game.state.over) return;
    if (mode === "ai" && game.state.current !== myIdx && game.state.phase === "main") runAITurn();
  }
  async function afterLocalTurn() {
    pending = null;
    snap = game.snapshotFor(myIdx);
    render();
    if (mode === "p2p-host") broadcastState();
    if (game.state.over) return;
    if (mode === "ai" && game.state.current !== myIdx) {
      await runAITurn();
    }
  }
  async function runAITurn() {
    if (!game || game.state.over) return;
    var idx = game.state.current;
    if (idx === myIdx) return;
    toast("AI 思考中…");
    await new Promise(function (r) { setTimeout(r, 350); });
    await GodzillaAI.aiTakeTurn(game, idx);
    if (!game.state.over && game.state.phase === "main" && game.state.current === idx) {
      await game.endMainPhase();
    }
    snap = game.snapshotFor(myIdx);
    render();
  }

  $("btnAdvance").addEventListener("click", function () {
    if (pending && pending.kind === "advance") { pending = null; render(); return; }
    pending = { kind: "advance" };
    toast("點一張手牌捨棄以進攻（按該卡進攻圖示前進 1 或 2 區）。再點一次取消。");
    render();
  });
  $("btnRage").addEventListener("click", function () {
    if (pending && pending.kind === "rage") { pending = null; render(); return; }
    pending = { kind: "rage" };
    toast("點一張手牌怪獸卡捨棄，怒氣 +1。再點一次取消。");
    render();
  });
  $("btnEvolve").addEventListener("click", function () {
    if (mode === "p2p-guest") {
      var areas = [];
      var me = snap.players[myIdx];
      for (var a = 1; a <= 8; a++) { var cell = me.areas[a - 1]; if (cell) areas.push(a); }
      if (!areas.length) { toast("場上沒有交戰卡可進化。"); return; }
      var m0 = $("choiceModal");
      m0.innerHTML = "<h2>進化</h2><p>選擇要進化的區域（房主會驗證是否可進化）：</p><div class='opt-list'>" +
        areas.map(function (ar) { return "<button data-area='" + ar + "'>區域 " + ar + "</button>"; }).join("") +
        "<button data-area=''>取消</button></div>";
      $("choiceModalBg").classList.add("open");
      m0.querySelectorAll("[data-area]").forEach(function (b) {
        b.addEventListener("click", function () {
          $("choiceModalBg").classList.remove("open");
          var ar = b.getAttribute("data-area");
          if (ar !== "") doAction({ kind: "evolve", area: parseInt(ar, 10) });
        });
      });
      return;
    }
    if (!game) return;
    var p = game.state.players[myIdx];
    var opts = game.evolveOptions(p);
    if (!opts.length) { toast("目前沒有可進化的交戰卡。"); return; }
    var m = $("choiceModal");
    m.innerHTML = "<h2>進化</h2><p>選擇要進化的交戰卡：</p><div class='opt-list'>" +
      opts.map(function (o) { return "<button data-area='" + o.area + "'>區域 " + o.area + "「" + esc(o.base.name_zh) + "」→「" + esc(o.card.def.name_zh) + "」</button>"; }).join("") +
      "<button data-area=''>取消</button></div>";
    $("choiceModalBg").classList.add("open");
    m.querySelectorAll("[data-area]").forEach(function (b) {
      b.addEventListener("click", function () {
        $("choiceModalBg").classList.remove("open");
        var a = b.getAttribute("data-area");
        if (a !== "") doAction({ kind: "evolve", area: parseInt(a, 10) });
      });
    });
  });
  $("btnEndMain").addEventListener("click", function () { doAction({ kind: "endMain" }); });
  $("btnSurrender").addEventListener("click", function () {
    if (confirm("確定投降嗎？")) doAction({ kind: "surrender" });
  });
  $("btnRematch").addEventListener("click", function () { doAction({ kind: "rematch" }); });
  $("btnQuitGame").addEventListener("click", function () {
    if (peer) { try { peer.destroy(); } catch (e) {} peer = null; conn = null; }
    game = null; mode = null; snap = null;
    showScreen("menu");
  });

  // ---------- local AI game ----------
  function startLocalGame(rematch) {
    var ids = DECKS.map(function (d) { return d.id; });
    if (!rematch || !aiDeckId) aiDeckId = ids[Math.floor(Math.random() * ids.length)];
    game = new GodzillaEngine.Game(CARDS, { decks: DECKS });
    aiChooser = new GodzillaAI.AIChooser(game, 1);
    game.chooser = {
      choose: async function (req) {
        if (req.player === 0) return await humanChoose(req);
        return await aiChooser.choose(req);
      },
    };
    myIdx = 0; mode = "ai";
    var first = rematch ? 1 : 0;
    game.start(myDeckId, aiDeckId, first);
    snap = game.snapshotFor(0);
    showScreen("game");
    render();
    if (first === 1) runAITurn();
  }
  $("btnVsAI").addEventListener("click", function () { aiDeckId = null; startLocalGame(false); });

  // ---------- P2P (PeerJS, host-authoritative) ----------
  function broadcastState() {
    if (conn && conn.open && game) conn.send({ type: "state", snap: game.snapshotFor(1) });
  }
  function hostChooser() {
    return {
      choose: async function (req) {
        if (req.player === 0) return await humanChoose(req);
        // remote (guest) choice
        var id = ++choiceSeq;
        return await new Promise(function (resolve) {
          var done = false;
          pendingChoices[id] = function (sel) { if (!done) { done = true; resolve(sel); } };
          if (conn && conn.open) conn.send({ type: "choice", id: id, req: req });
          setTimeout(function () {
            if (!done) {
              done = true; delete pendingChoices[id];
              game.logMsg("對手選擇逾時，改以 AI 選擇。");
              new GodzillaAI.AIChooser(game, 1).choose(req).then(resolve);
            }
          }, 120000);
        });
      },
    };
  }
  function startHostGame(guestDeckId) {
    game = new GodzillaEngine.Game(CARDS, { decks: DECKS });
    game.chooser = hostChooser();
    myIdx = 0; mode = "p2p-host";
    game.start(myDeckId, guestDeckId, 0);
    snap = game.snapshotFor(0);
    showScreen("game");
    render();
    broadcastState();
  }
  async function hostApplyAction(action) {
    if (!game) return;
    var actorIdx = action.fromGuest ? 1 : 0;
    var p = game.state.players[actorIdx];
    try {
      if (action.kind === "playBattle") await game.playBattle(p, action.uid, action.area);
      else if (action.kind === "playStrategy") await game.playStrategy(p, action.uid);
      else if (action.kind === "rage") await game.discardMonsterForRage(p, action.uid);
      else if (action.kind === "playMonster") await game.playMonster(p, action.uid);
      else if (action.kind === "advance") await game.doAdvance(p, action.uid);
      else if (action.kind === "evolve") await game.evolve(p, action.area);
      else if (action.kind === "endMain") { await game.endMainPhase(); }
      else if (action.kind === "surrender") { game.surrender(actorIdx); }
      else if (action.kind === "rematch") {
        game = new GodzillaEngine.Game(CARDS, { decks: DECKS });
        game.chooser = hostChooser();
        game.start(myDeckId, guestDeckId || "SD01", 1);
      }
    } catch (e) {
      if (action.fromGuest && conn && conn.open) conn.send({ type: "error", message: e.message });
      else toast("無法執行：" + e.message);
    }
    snap = game.snapshotFor(0);
    render();
    broadcastState();
  }
  function setupHostConn(c) {
    conn = c;
    c.on("data", function (msg) {
      if (!msg) return;
      if (msg.type === "hello") {
        guestDeckId = msg.deckId;
        $("hostStatus").textContent = "對手已加入（使用 " + msg.deckId + "）！對戰開始。";
        startHostGame(msg.deckId);
      } else if (msg.type === "action") {
        msg.action.fromGuest = true;
        hostApplyAction(msg.action);
      } else if (msg.type === "choice-answer") {
        var fn = pendingChoices[msg.id];
        if (fn) { delete pendingChoices[msg.id]; fn(msg.sel); }
      }
    });
    c.on("close", function () { if (mode === "p2p-host") toast("對手已離線。"); });
    c.on("error", function (e) { toast("連線錯誤：" + (e && e.message ? e.message : e)); });
  }
  $("btnHost").addEventListener("click", function () {
    if (typeof Peer === "undefined") { alert("PeerJS 未載入（需連網）。請檢查網路後重試。"); return; }
    roomCode = String(Math.floor(1000 + Math.random() * 9000));
    $("roomCode").textContent = roomCode;
    $("hostBox").style.display = "";
    $("joinBox").style.display = "none";
    $("hostStatus").textContent = "正在建立房間…";
    peer = new Peer("gzltcg-" + roomCode);
    peer.on("open", function () { $("hostStatus").textContent = "等待對手加入…（把 4 位數房間碼告訴對手）"; });
    peer.on("connection", setupHostConn);
    peer.on("error", function (e) { $("hostStatus").textContent = "建立房間失敗：" + (e && e.type ? e.type : e); });
  });
  $("btnCancelHost").addEventListener("click", function () {
    if (peer) { try { peer.destroy(); } catch (e) {} peer = null; conn = null; }
    $("hostBox").style.display = "none";
  });
  $("btnJoinShow").addEventListener("click", function () {
    $("joinBox").style.display = "";
    $("hostBox").style.display = "none";
  });
  $("btnJoin").addEventListener("click", function () {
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
        conn.send({ type: "hello", deckId: myDeckId });
      });
      conn.on("data", function (msg) {
        if (!msg) return;
        if (msg.type === "state") { snap = msg.snap; showScreen("game"); render(); }
        else if (msg.type === "choice") {
          humanChoose(msg.req).then(function (sel) {
            if (conn && conn.open) conn.send({ type: "choice-answer", id: msg.id, sel: sel });
          });
        } else if (msg.type === "error") { toast("房主回覆：" + msg.message); }
      });
      conn.on("close", function () { toast("與房主的連線已中斷。"); });
      conn.on("error", function (e) { $("joinStatus").textContent = "連線錯誤：" + (e && e.message ? e.message : e); });
    });
    peer.on("error", function (e) { $("joinStatus").textContent = "連線失敗（房間碼錯誤或房主未開房）：" + (e && e.type ? e.type : e); });
  });

  // ---------- init ----------
  loadData().then(function () {
    renderDeckPick();
    renderCardList();
    renderDeckLists();
  }).catch(function (e) {
    document.body.insertAdjacentHTML("afterbegin", "<div style='background:#5a1010;color:#fff;padding:10px'>資料載入失敗：" + esc(e.message) + "（請確認以網頁伺服器開啟本站，而非直接用 file:// 開啟）</div>");
  });
})();
