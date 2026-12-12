/* Godzilla Card Game engine (Comprehensive Rules ver. 1.07, 2026-12-10).
 * Pure logic, no DOM. Works in browser (window.GodzillaEngine) and Node (module.exports).
 */
(function (root) {
  "use strict";
  var rules = typeof module !== "undefined" && module.exports ? require("./card-rules.js") : root.GodzillaCardRules;
  var uidc = 1;
  function uid() { return "c" + (uidc++); }
  function shuffle(a, rnd) {
    rnd = rnd || Math.random;
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function artworkRandom() {
    if (!globalThis.crypto) return Math.random();
    return globalThis.crypto.getRandomValues(new Uint32Array(1))[0] / 0x100000000;
  }
  // same-column map: my area -> opponent areas in the same column (4.4.5.4)
  var COL = { 1: [5, 6], 2: [4, 7], 3: [3, 8], 8: [3, 8], 4: [2, 7], 5: [1, 6], 6: [1, 5], 7: [2, 4] };
  var FRONT_BACK = { 8: 3, 7: 4, 6: 5, 3: 8, 4: 7, 5: 6 }; // area -> area behind it (4.4.5.1)
  function sameColumn(myArea, oppArea) { return (COL[myArea] || []).indexOf(oppArea) >= 0; }
  function adjacent(a, b) {
    if (a === b) return false;
    if (Math.abs(a - b) === 1) return true;
    return FRONT_BACK[a] === b;
  }
  // Playmat coordinates (index.html) for "nearest" comparisons across mats;
  // the opponent mat is rotated 180 degrees.
  var AREA_X = { 1: 14.55, 2: 29.45, 3: 44.24, 8: 44.24, 4: 59.10, 7: 59.10, 5: 73.99, 6: 73.99 };
  var AREA_Y = { 1: 59.17, 2: 59.17, 3: 59.17, 4: 59.17, 5: 59.17, 6: 18.33, 7: 18.33, 8: 6.57 };
  function areaDistance(myArea, oppArea) {
    var dx = (AREA_X[myArea] + 5.76) - (100 - AREA_X[oppArea] - 5.76);
    var dy = (100 + AREA_Y[myArea] + 14.73) - (100 - AREA_Y[oppArea] - 14.73);
    return Math.hypot(dx, dy);
  }
  function hasFx(def, tag) { return def.effects && def.effects.indexOf(tag) >= 0; }
  function hasTrait(def, trait) { return def.traits && def.traits.indexOf(trait) >= 0; }
  function nameAliasJp(def) {
    var match = /ルール上「(.+?)」として扱う/u.exec(def.text_jp || "");
    return match ? match[1] : null;
  }
  function namesJp(def) {
    var alias = nameAliasJp(def);
    return alias ? [def.name_jp, alias] : [def.name_jp];
  }
  function hasNameJp(def, name) { return namesJp(def).indexOf(name) >= 0; }
  function sameNameJp(a, b) { return namesJp(a).some(function (n) { return hasNameJp(b, n); }); }
  function top(stack) { return stack[stack.length - 1]; }
  function battleCards(p) { return Object.values(p.areas).filter(Boolean).map(top); }
  function battleColors(cards) {
    return new Set(cards.filter(c => c.def.kind === "交戦").flatMap(c => rules.colorsOf(c.def)));
  }
  function hasBase(p) { return p.strategies.some(slot => slot && hasFx(slot.card.def, "base")); }
  function crystalCount(p) { return battleCards(p).filter(c => c.num === "BP02-T03").length; }
  function compatibleMonster(incoming, existing) {
    return !rules.hasReign(existing) &&
      (incoming.traits.some(t => hasTrait(existing, t)) ||
        (hasFx(incoming, "over_monster_x") && hasTrait(existing, "怪獸X")));
  }
  var AREAS = [1, 2, 3, 4, 5, 6, 7, 8];
  var VS_DESTOROYAH = "ゴジラVSデストロイア";
  var GODZILLA_2023 = "ゴジラ(2023)";
  var EVOLUTIONS = {
    evolve_mothra5: ["摩斯拉", 5],
    evolve_battra6: ["巴特拉", 6],
    evolve_destroya6: ["戴斯特洛伊亞", 6],
    evolve_destroya8: ["戴斯特洛伊亞", 8],
    evolve_little5: ["小哥吉拉", 5],
    evolve_mothra7: ["摩斯拉", 7],
    evolve_mothra8: ["摩斯拉", 8],
    evolve_biollante7: ["碧奧蘭蒂", 7],
    evolve_godzilla_jr7: ["哥吉拉二世", 7],
    evolve_kaiser8: ["凱撒基多拉", 8],
  };
  function evolution(def) {
    var tag = (def.effects || []).find(function (fx) { return EVOLUTIONS[fx]; });
    return EVOLUTIONS[tag];
  }

  function Game(cards, decks, opts) {
    this.cards = {}; // number -> card def
    var rageImages = new Map();
    cards.forEach(function (c) {
      this.cards[c.id || c.number] = c;
      if (c.kind !== "怒り") return;
      for (var image of [c.image, ...(c.variants || [])]) {
        var url = image?.official_url || image?.drive_url;
        if (url) rageImages.set(url, image);
      }
    }, this);
    this.rageArtPool = Array.from(rageImages.values());
    this.decks = decks; // {decks:[...]}
    this.opts = opts || {};
    var definitions = this.opts.effectRules ?? {};
    if (typeof definitions !== "object" || Array.isArray(definitions)) throw new TypeError("Invalid effect rules");
    this.effectRules = new Map(Object.entries(definitions));
    for (var [id, effects] of this.effectRules) {
      if (!Object.hasOwn(this.cards, id) || !Array.isArray(effects) || Array.from(effects).some(effect =>
        !rules.effectTriggers?.has(effect?.trigger) || typeof effect.resolve !== "function" ||
        [effect.when, effect.canResolve, effect.choose].some(handler => handler !== undefined && typeof handler !== "function"))) {
        throw new TypeError("Invalid effect rules for " + id);
      }
    }
    for (var card of cards) {
      var compiled = rules.cardEffectRules?.(card);
      if (!compiled?.rules) continue;
      var id = card.id || card.number;
      this.effectRules.set(id, [...(this.effectRules.get(id) ?? []), ...compiled.rules]);
    }
    this.logEntries = [];
    this.abilities = [];
    this.choiceSources = []; // stack of {num,name_zh,image} for prompt thumbnails (v0.9.16)
    this.resolving = false;
    this.chooser = null; // {choose(req)->Promise<selection>}
    this.state = null;
  }

  function logText(entry, viewerIdx) {
    return entry.map(part => typeof part === "number" ? (part === viewerIdx ? "我方" : "敵方") : part).join("");
  }

  Object.defineProperty(Game.prototype, "log", {
    get: function () { return this.logEntries.map(entry => logText(entry, 0)); },
  });

  // A numeric part identifies a player seat independently of card and deck names.
  Game.prototype.logMsg = function (...entry) {
    this.logEntries.push(entry);
    if (this.opts.onLog) this.opts.onLog(logText(entry, 0));
  };

  Game.prototype.buildDeckInstances = function (deckDef) {
    var list = [];
    var self = this;
    Object.keys(deckDef.main_deck).forEach(function (num) {
      for (var i = 0; i < deckDef.main_deck[num]; i++)
        list.push({ uid: uid(), num: num, def: self.cards[num] });
    });
    var monster = [];
    Object.keys(deckDef.monster_deck).forEach(function (num) {
      for (var j = 0; j < deckDef.monster_deck[num]; j++)
        monster.push({ uid: uid(), num: num, def: self.cards[num] });
    });
    return { main: shuffle(list), monster: monster };
  };

  Game.prototype.newPlayer = function (idx, deckDef) {
    var built = this.buildDeckInstances(deckDef);
    return {
      idx: idx, deckId: deckDef.id, name: deckDef.name_zh,
      deck: built.main, monsterDeck: built.monster, hand: [], discard: [],
      areas: { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null },
      monster: { stack: [], area: 1, rage: 0, rageImages: [] },
      strategies: [null, null], // {card, placedTurn}
      monsterPlayed: false, advanced: false, invadedSteps: 0,
    };
  };

  Game.prototype.start = function (deckIdA, deckIdB, firstIdx) {
    var dA = null, dB = null;
    this.decks.decks.forEach(function (d) {
      if (d.id === deckIdA) dA = d;
      if (d.id === deckIdB) dB = d;
    });
    if (!dA || !dB) throw new Error("unknown deck id");
    for (var deck of [dA, dB]) {
      var problems = rules.battleDeckProblems(deck, this.cards);
      if (problems.length) throw new Error(deck.name_zh + "無法開始對戰\n" + problems.join("\n"));
    }
    this.abilities = [];
    var p0 = this.newPlayer(0, dA), p1 = this.newPlayer(1, dB);
    this.state = {
      players: [p0, p1], turn: 1, current: (firstIdx == null ? (Math.random() < 0.5 ? 0 : 1) : firstIdx),
      phase: "main", winner: null, winReason: null, over: false, surrendered: null, destroyedThisTurn: [0, 0],
    };
    var self = this;
    [p0, p1].forEach(function (p) {
      self.drawCards(p, 5);
      var g1 = p.monsterDeck.filter(function (c) { return c.def.grade === 1; })[0];
      p.monsterDeck.splice(p.monsterDeck.indexOf(g1), 1);
      p.monster.stack = [g1];
      p.monster.area = hasFx(g1.def, "start_area5") ? 5 : 1;
    });
    this.logMsg("對戰開始！先攻：", this.state.current, "。");
    this.logMsg("雙方各抽 5 張手牌，等級Ⅰ怪獸分別在區域 " + p0.monster.area + "、" + p1.monster.area + " 登場。");
    this.openingTurn = this.beginTurn();
    return this.state;
  };

  Game.prototype.opp = function (p) { return this.state.players[p.idx === 0 ? 1 : 0]; };
  Game.prototype.me = function (idx) { return this.state.players[idx]; };

  Game.prototype.drawCards = function (p, n, sourceCard) {
    if (this.state?.phase === "end" && hasFx(this.monsterDef(this.opp(p)), "block_opp_end_draw")) return 0;
    var drawn = 0;
    for (; drawn < n; drawn++) {
      if (!p.deck.length) {
        if (!p.discard.length) break;
        p.deck = shuffle(p.discard.splice(0));
        this.logMsg(p.idx, "將棄牌重洗為牌庫。");
      }
      p.hand.push(p.deck.shift());
    }
    // Batch 3: BP05-046 watches opponent drawing by a battle card effect.
    if (drawn > 0 && sourceCard && sourceCard.def.kind === "交戦" && this.state) {
      var watcher = this.opp(p);
      for (let battle of battleCards(watcher)) {
        if (!hasFx(battle.def, "rage_on_opp_battle_effect_draw") || this.battleAreaOf(watcher, battle) !== 8) continue;
        let count = drawn;
        this.queueAbility(watcher, "「" + battle.def.name_zh + "」對手抽牌", () => this.gainRage(watcher, count), battle);
      }
    }
    return drawn;
  };

  Game.prototype.beginTurn = function () {
    var s = this.state, p = s.players[s.current];
    s.destroyedThisTurn = [0, 0];
    for (var pl of s.players) pl.invadedSteps = 0;
    s.phase = "start";
    this.logMsg("— 第 " + s.turn + " 回合：", p.idx, "的回合 —");
    if (this.opts.onAutoPhase) {
      return Promise.resolve(this.opts.onAutoPhase(this)).then(() => this.resolveStartPhase(p));
    }
    return this.resolveStartPhase(p);
  };

  Game.prototype.resolveStartPhase = function (p) {
    var s = this.state;
    if (s.over) return;
    // 7.2.2 draw = opponent monster grade
    var n = this.monsterGrade(this.opp(p));
    var drawn = this.drawCards(p, n);
    if (s.over) return;
    this.logMsg(p.idx, "抽 " + drawn + " 張牌（", this.opp(p).idx, "怪獸等級 " + n + "）。");
    // 7.2.3 discard strategies placed before this turn
    for (var i = 0; i < p.strategies.length; i++) {
      var slot = p.strategies[i];
      if (slot && slot.placedTurn < s.turn && !hasFx(slot.card.def, "base") && !hasFx(slot.card.def, "persistent_strategy")) {
        this.logMsg(p.idx, "捨棄上回合的戰略卡「" + p.strategies[i].card.def.name_zh + "」。");
        var leavingSlot = p.strategies[i];
        p.strategies[i] = null;
        this.sendStrategyToDiscard(p, leavingSlot);
      }
    }
    // 7.2.4 rage -> 0 (Batch 3: BP04-010 may discard 2 to set rage to 2 instead)
    // Review ruling (batch 3, Q508 + rule 5.19): setting rage to 2 is a
    // direct change by the difference (4->2 is a decrease of 2 and triggers
    // rage-decrease watchers; 2->2 is no change; it never passes through 0
    // and is not an increase). So when the option is available, defer the
    // reset into the queued choice instead of resetting first.
    if (hasFx(this.monsterDef(p), "start_rage_keep2_discard2") && p.monster.rage >= 2 && p.hand.length >= 2) {
      this.queueAbility(p, "「" + this.monsterDef(p).name_zh + "」怒氣保留", async () => {
        var keep = hasFx(this.monsterDef(p), "start_rage_keep2_discard2") && p.hand.length >= 2 &&
          (await this.chooseOrDefault(
            { kind: "yes-no", player: p.idx, prompt: "要捨棄 2 張手牌，使怒氣改為 2（不歸零）嗎？" },
            { yes: false }))?.yes;
        if (keep) {
          await this.discardTo(p, p.hand.length - 2, p);
          if (p.monster.rage > 2) this.lowerRage(p, p.monster.rage - 2, p);
          this.logMsg(p.idx, "捨棄 2 張手牌，怒氣改為 2。");
        } else {
          this.lowerRage(p, Infinity, p);
        }
      }, top(p.monster.stack));
    } else {
      this.lowerRage(p, Infinity, p);
    }
    p.monsterPlayed = false; p.advanced = false;
    if (!this.abilities.length) return this.beginMainPhase(p);
    return this.resolveAbilities().then(() => {
      if (!s.over) return this.beginMainPhase(p);
    });
  };

  Game.prototype.beginMainPhase = function (p) {
    var s = this.state, o = this.opp(p);
    s.phase = "main-start";
    this.logMsg("主要階段開始。");
    for (let area of this.evolveOptions(p)) {
      this.queueAbility(p, "區域 " + area + "【進化】", () => this.doEvolve(p, area, true), top(p.areas[area]));
    }
    for (let card of battleCards(p)) {
      if (!hasFx(card.def, "main_mill2_replace_chibi")) continue;
      this.queueAbility(p, "「" + card.def.name_zh + "」置入棄牌區", async () => {
        if (!this.mill(p, 2).some(c => hasTrait(c.def, "哥吉拉"))) return;
        var area = this.battleAreaOf(p, card);
        if (area) this.destroyBattle(p, area);
        await this.summonTokens(p, "BP02-T04", 1);
      }, card);
    }
    for (let slot of o.strategies) {
      if (!slot || !hasFx(slot.card.def, "opp_main_discard_to_unlock") || p.hand.length <= 5) continue;
      this.queueAbility(o, "「" + slot.card.def.name_zh + "」解除戰略限制", async () => {
        if (p.hand.length <= 5) return;
        var req = { kind: "yes-no", player: p.idx, prompt: "要捨棄手牌至 5 張，以破壞「" + slot.card.def.name_zh + "」嗎？" };
        if ((await this.chooseOrDefault(req, { yes: false }))?.yes) {
          await this.discardTo(p, 5, o);
          this.destroyStrategy(o, slot.card);
        }
      }, slot.card);
    }
    // Batch 4 BP04-027: at either player's main phase start, the turn player
    // may discard an advance-icon-2 hand card to repel this monster.
    for (let owner of [p, o]) {
      if (!hasFx(this.monsterDef(owner), "main_start_discard_icon2_repel_self")) continue;
      let monsterCard = top(owner.monster.stack);
      this.queueAbility(owner, "「" + monsterCard.def.name_zh + "」主要階段開始", async () => {
        if (top(owner.monster.stack) !== monsterCard) return;
        var candidates = p.hand.filter(c => c.def.advance_icon === 2);
        if (!candidates.length) return;
        var paid = await this.chooseCard(p, candidates,
          "捨棄 1 張進攻圖示 2 的手牌，使「" + monsterCard.def.name_zh + "」被擊退（可跳過）", true, true);
        if (paid && this.discardHandCard(p, paid, p) &&
            top(owner.monster.stack) === monsterCard) this.repelMonster(owner, p);
      }, monsterCard);
    }
    this.queueFieldEffects("main-start", p);
    if (!this.abilities.length) { s.phase = "main"; return; }
    return this.resolveAbilities().then(function () { if (!s.over) s.phase = "main"; });
  };

  // ---- stats ----
  Game.prototype.monsterGrade = function (p) { return top(p.monster.stack).def.grade; };
  // Batch 4: BP05-060 makes a Godzilla-trait monster lose its abilities
  // during the opponent's turn. monsterDef returns a tagless copy then, so
  // every hasFx(monsterDef) check (threat, grades, advance, watchers) is off.
  Game.prototype.monsterAbilitiesLost = function (p) {
    if (!this.state || this.state.current === p.idx) return false;
    var def = top(p.monster.stack)?.def;
    return !!def && hasTrait(def, "哥吉拉") &&
      p.strategies.some(slot => slot && hasFx(slot.card.def, "opp_turn_godzilla_monster_loses_abilities"));
  };
  Game.prototype.monsterDef = function (p) {
    var def = top(p.monster.stack).def;
    return this.monsterAbilitiesLost(p) ? Object.assign({}, def, { effects: [] }) : def;
  };
  // Batch 6 BP03-071: while in your discard, it also counts as a monster
  // card when YOU count monster cards in your discard. Selection/search for
  // an actual monster card is unaffected.
  Game.prototype.discardMonsterCount = function (p) {
    return p.discard.filter(c => c.def.kind === "怪獣" ||
      hasFx(c.def, "counts_as_monster_in_discard")).length;
  };
  Game.prototype.monsterThreat = function (p) {
    var m = p.monster, def = this.monsterDef(p);
    var t = def.threat || 0;
    if (hasFx(def, "threat_per_battle_color")) t = 3000 * battleColors(battleCards(p)).size;
    if (hasFx(def, "threat_per_battle_color_10000")) t = 10000 * battleColors(battleCards(p)).size;
    if (hasFx(def, "threat_per_discard_battle_color")) t += 5000 * battleColors(p.discard).size;
    if (hasFx(def, "threat_with_base_10000") && hasBase(p)) t += 10000;
    if (hasTrait(def, "太空哥吉拉")) {
      var crystals = crystalCount(p);
      t += 1000 * battleCards(p).filter(c => hasFx(c.def, "threat_aura_crystal")).length;
      if (hasFx(def, "threat_crystal_5000") && crystals > 0) t += 5000;
      if (hasFx(def, "threat_three_crystals_20000") && crystals >= 3) t += 20000;
    }
    t += 5000 * m.rage; // 3.4.5
    var o = this.opp(p);
    if (hasFx(def, "threat_rage2_5000") && m.rage >= 2) t += 5000;
    if (hasFx(def, "threat_per_opp_strategy")) t += 5000 * o.strategies.filter(Boolean).length;
    if (hasFx(def, "threat_per_strategy_if_under_fourth_form") &&
        m.stack.slice(0, -1).some(c => hasTrait(c.def, "第四形態")))
      t += 10000 * p.strategies.filter(Boolean).length;
    if (hasFx(def, "threat_under4_15000")) {
      var under = m.stack.slice(0, -1);
      if (under.some(function (c) { return c.def.grade === 4; })) t += 15000;
    }
    if (hasFx(def, "threat_area8_15000") && m.area === 8) t += 15000;
    if (hasFx(def, "threat_per_same_under")) {
      var n = m.stack.slice(0, -1).filter(function (c) { return sameNameJp(c.def, def); }).length;
      t += 3000 * n;
    }
    if (hasFx(def, "threat_per_opp_grade")) t += 3000 * this.monsterGrade(o);
    if (hasFx(def, "threat_discard_monsters5_10000") && this.discardMonsterCount(p) >= 5) t += 10000;
    if (hasFx(def, "threat_discard_monsters10_10000") && this.discardMonsterCount(p) >= 10) t += 10000;
    // Batch 6 monster threat statics.
    if (hasFx(def, "threat_if_strategy_placed_5000") && p.strategies.some(Boolean)) t += 5000;
    if (hasFx(def, "threat_under5_per_opp_empty_area_3000") && m.stack.length - 1 >= 5)
      t += 3000 * AREAS.filter(a => a !== o.monster.area && !o.areas[a]).length; // rule 4.4.7: monster area is not empty
    if (hasFx(def, "threat_area_ge_opp_10000") && m.area >= o.monster.area) t += 10000;
    if (hasFx(def, "threat_per_discard_green_battle_1000")) t += 1000 * p.discard.filter(c => c.def.kind === "交戦" && c.def.colors.includes("緑")).length;
    if (hasFx(def, "threat_awaken6_5000") && m.area >= 6) t += 5000;
    if (hasFx(def, "threat_odd_area_5000") && m.area % 2 === 1) t += 5000;
    if (hasFx(def, "threat_area68_minus30000") && m.area >= 6) t -= 30000;
    // Batch 7 monster threat statics.
    if (hasFx(def, "threat_if_red_blue_battles_10000") &&
        battleCards(p).some(c => rules.colorsOf(c.def).includes("赤")) &&
        battleCards(p).some(c => rules.colorsOf(c.def).includes("青"))) t += 10000;
    if (hasFx(def, "threat_area_ge_opp_3000") && m.area >= o.monster.area) t += 3000;
    if (hasFx(def, "threat_area_ge_opp_discard_monsters5_10000") &&
        m.area >= o.monster.area && this.discardMonsterCount(p) >= 5) t += 10000;
    if (hasFx(def, "threat_per_opp_battle_same_col_10000"))
      t += 10000 * (COL[m.area] || []).filter(a => o.areas[a]).length;
    if (hasFx(def, "threat_per_strategy_5000")) t += 5000 * p.strategies.filter(Boolean).length;
    // SD04-006: opponent's turn, +5000 per Destoroyah battle in your areas
    if (this.state.current !== p.idx) {
      p.strategies.forEach(function (slot) {
        if (slot && hasFx(slot.card.def, "threat_base_area158")) {
          t += 5000 * [1, 5, 8].filter(a => m.area === a || p.areas[a]).length;
        }
        if (slot && hasFx(slot.card.def, "threat_per_destroya")) {
          var cnt = 0;
          for (var a = 1; a <= 8; a++) {
            var st = p.areas[a];
            if (st && hasTrait(top(st).def, "戴斯特洛伊亞")) cnt++;
          }
          t += 5000 * cnt;
        }
      });
    }
    return t;
  };

  Game.prototype.battleCP = function (p, area) {
    var stack = p.areas[area];
    if (!stack) return 0;
    var def = top(stack).def, cp = def.counter_power || 0;
    var o = this.opp(p), m = p.monster;
    if (hasFx(def, "cp_per_other_battle_color")) cp = 3000 * battleColors(battleCards(p).filter(c => c !== top(stack))).size;
    if (hasFx(def, "cp_awaken6_5000") && m.area >= 6) cp += 5000;
    if (hasFx(def, "cp_vulture_city") && p.strategies.some(slot => slot && hasNameJp(slot.card.def, "メカゴジラシティ"))) cp += 3000;
    if (hasFx(def, "cp_other_two_le5") && AREAS.filter(a => a !== area && p.areas[a] && this.battleGrade(p, a) <= 5).length >= 2) cp += 3000;
    if (this.state.current === p.idx && adjacent(area, m.area) && !rules.colorsOf(def).includes("青")) {
      cp += 3000 * p.strategies.filter(slot => slot && hasFx(slot.card.def, "cp_base_adjacent_non_blue")).length;
    }
    if (hasFx(def, "cp_awaken4") && m.area >= 4) cp += 3000;
    if (hasFx(def, "cp_awaken6") && m.area >= 6) cp += 3000;
    if (hasFx(def, "cp_area8_3000") && area === 8) cp += 3000;
    if (hasFx(def, "cp_per_rage_3000")) cp += 3000 * m.rage;
    if (hasFx(def, "cp_grade4_same_col")) {
      if (this.monsterGrade(o) >= 4) cp += 5000;
      if (sameColumn(area, o.monster.area)) cp += 3000;
    }
    if (hasFx(def, "cp_overwhelm_3000") && m.area >= o.monster.area) cp += 3000;
    if (hasFx(def, "cp_overwhelm_5000") && m.area >= o.monster.area) cp += 5000;
    if (hasFx(def, "cp_empty_hand_10000") && p.hand.length === 0) cp += 10000;
    if (hasFx(def, "cp_rage3_5000") && m.rage >= 3) cp += 5000;
    if (hasFx(def, "cp_rage2_3000") && m.rage >= 2) cp += 3000;
    if (hasFx(def, "cp_per_opp_rage_same_col_3000") && sameColumn(area, o.monster.area)) cp += 3000 * o.monster.rage;
    if (hasFx(def, "cp_same_col_opp_monster_5000") && sameColumn(area, o.monster.area)) cp += 5000;
    if (hasFx(def, "cp_if_under_5000") && stack.length > 1) cp += 5000;
    if (hasFx(def, "cp_under_monster") && m.stack.length > 1) cp += 3000;
    if (hasFx(def, "cp_awaken6_under") && m.area >= 6) {
      var under = m.stack.length - 1;
      if (under >= 5) cp += 10000; else if (under >= 3) cp += 5000;
    }
    if (area === 8) {
      var bonus = (m.rage >= 2 ? 5000 : 0) + (m.area >= 6 ? 5000 : 0);
      for (var other of AREAS) {
        var otherStack = p.areas[other];
        if (other !== area && otherStack && hasFx(top(otherStack).def, "cp_area8_aura")) cp += bonus;
      }
    }
    if (hasFx(def, "block_advance_same_col") && sameColumn(area, o.monster.area)) cp += 3000;
    if (hasFx(def, "cp_awaken8_5000") && m.area >= 8) cp += 5000;
    if (hasFx(def, "cp_no_opp_strategy_3000") && !o.strategies.some(Boolean)) cp += 3000;
    if (hasFx(def, "cp_no_opp_strategy_5000") && !o.strategies.some(Boolean)) cp += 5000;
    if (stack.length > 1 && hasFx(def, "cp_awaken4_under_3000") && m.area >= 4) cp += 3000;
    if (stack.length > 1 && hasFx(def, "cp_awaken6_under_extra3000") && m.area >= 6) cp += 3000;
    for (var adj of [area - 1, area + 1]) {
      var otherDef = p.areas[adj] ? top(p.areas[adj]).def : null;
      if (otherDef && hasFx(otherDef, "cp_adjacent_le5_aura_3000") && this.battleGrade(p, area) <= 5) cp += 3000; // review ruling: effective grade
    }
    if (area === 8 && hasTrait(def, "機械哥吉拉")) {
      for (var a3 = 1; a3 <= 8; a3++) {
        if (a3 !== area && p.areas[a3] && hasFx(top(p.areas[a3]).def, "cp_area8_mechagodzilla_aura_3000")) cp += 3000;
      }
    }
    var mdef2 = this.monsterDef(p);
    if (hasFx(mdef2, "cp_adjacent_trait_aura_5000") && m.area % 2 === 1 &&
        Math.abs(area - m.area) === 1 &&
        ["哥吉拉寶寶", "小哥吉拉", "哥吉拉二世"].some(t => hasTrait(def, t))) cp += 5000;
    // Batch 4: BP02-029 doubles same-column opponent CP for the turn; the
    // bonus snapshot is stored on the card at repel-start resolution.
    var selfCard = top(stack);
    if (selfCard.cpDoubleBonus && selfCard.cpDoubleTurn === this.state.turn) cp += selfCard.cpDoubleBonus;
    // Batch 4: Godzilla Tower (BP05-044) and Gigan 1972 (BP05-045).
    if (hasFx(def, "cp_same_col_opp_monster_3000") && sameColumn(area, o.monster.area)) cp += 3000;
    if (hasFx(def, "cp_plus3000_if_godzilla_tower") &&
        battleCards(p).some(c => hasNameJp(c.def, "ゴジラタワー"))) cp += 3000;
    if (hasFx(def, "cp_nearest_same_col_opp_battle_own_turn") && this.state.current === p.idx) {
      var nearest = null, nearestDist = Infinity;
      for (var oa of COL[area] || []) {
        if (!o.areas[oa]) continue;
        var dist = areaDistance(area, oa);
        if (dist < nearestDist) { nearestDist = dist; nearest = oa; }
      }
      if (nearest !== null) cp += this.battleCP(o, nearest);
    }
    // Batch 5 statics: awakening adjacency / same-column colour, trait
    // presence, under-card and placed-strategy auras.
    if (hasFx(def, "cp_awaken4_adjacent_own_monster_3000") && m.area >= 4 && adjacent(area, m.area)) cp += 3000;
    if (m.area >= 4 && sameColumn(area, o.monster.area)) {
      if (hasFx(def, "cp_awaken4_same_col_blue_monster_5000") && rules.colorsOf(this.monsterDef(o)).includes("青")) cp += 5000;
      if (hasFx(def, "cp_awaken4_same_col_green_monster_5000") && rules.colorsOf(this.monsterDef(o)).includes("緑")) cp += 5000;
      if (hasFx(def, "cp_awaken4_same_col_red_monster_5000") && rules.colorsOf(this.monsterDef(o)).includes("赤")) cp += 5000;
    }
    if (hasFx(def, "cp_if_kg_or_megalon_3000") &&
        battleCards(p).some(c => hasTrait(c.def, "王者基多拉") || hasTrait(c.def, "美加洛"))) cp += 3000;
    if (hasFx(def, "cp_if_under_10000") && stack.length > 1) cp += 10000;
    if (hasFx(def, "cp_per_placed_heat_ray_5000"))
      cp += 5000 * p.strategies.filter(slot => slot && hasNameJp(slot.card.def, "放射熱線")).length;
    if (rules.colorsOf(def).includes("緑")) {
      for (var a5 = 1; a5 <= 8; a5++) {
        if (a5 !== area && p.areas[a5] && adjacent(area, a5) && m.area >= 4 &&
            hasFx(top(p.areas[a5]).def, "cp_awaken4_adjacent_green_aura_3000")) cp += 3000;
      }
    }
    // Batch 6 statics: adjacency / position / discard / under-card auras.
    if (hasFx(def, "cp_adjacent_own_monster_3000") && adjacent(area, m.area)) cp += 3000;
    if (hasFx(def, "cp_same_area_number_opp_monster_3000") && area === o.monster.area) cp += 3000;
    if (hasFx(def, "cp_discard_monsters5_3000") && this.discardMonsterCount(p) >= 5) cp += 3000;
    if (hasFx(def, "cp_discard_strategies5_5000") &&
        p.discard.filter(c => c.def.kind === "戦略").length >= 5) cp += 5000;
    if (hasFx(def, "cp_if_gravity_beam_placed_20000") &&
        p.strategies.some(slot => slot && hasNameJp(slot.card.def, "引力光線"))) cp += 20000;
    if (hasFx(def, "cp_if_opp_area_godzilla_trait_5000") &&
        (battleCards(o).some(c => hasTrait(c.def, "哥吉拉")) ||
         hasTrait(this.monsterDef(o), "哥吉拉"))) cp += 5000; // review ruling: opponent monster counts as a card
    if (hasFx(def, "cp_if_own_monster_under5_3000") && m.stack.length - 1 >= 5) cp += 3000;
    if (hasFx(def, "cp_per_under_5000")) cp += 5000 * (stack.length - 1);
    if (selfCard.cpDiscardBonus && selfCard.cpDiscardTurn === this.state.turn) cp += selfCard.cpDiscardBonus;
    if (adjacent(area, m.area)) {
      var mdef6 = this.monsterDef(p);
      if (hasFx(mdef6, "cp_adjacent_le5_monster_aura_3000") && this.battleGrade(p, area) <= 5) cp += 3000; // review ruling: effective grade
      if (hasFx(mdef6, "cp_adjacent_monster_aura_1000")) cp += 1000;
      if (hasFx(mdef6, "cp_adjacent_monster_aura_per_under_1000")) cp += 1000 * (m.stack.length - 1);
    }
    // Batch 7 battle CP statics.
    if (hasFx(def, "cp_if_grade1_strategy_3000") &&
        p.strategies.some(slot => slot && slot.card.def.grade === 1)) cp += 3000;
    if (hasFx(def, "cp_if_other_battles2_3000") &&
        battleCards(p).filter(c => c !== top(stack)).length >= 2) cp += 3000;
    if (hasFx(def, "cp_per_own_strategy_minus_opp_strategy_5000"))
      cp += 5000 * (p.strategies.filter(Boolean).length - o.strategies.filter(Boolean).length);
    if (hasFx(def, "cp_if_non_green_battle_3000") &&
        battleCards(p).some(c => !rules.colorsOf(c.def).includes("緑"))) cp += 3000;
    if (hasFx(def, "cp_if_other_destoroyah_battle_3000") &&
        battleCards(p).some(c => c !== top(stack) && hasTrait(c.def, "戴斯特洛伊亞"))) cp += 3000;
    if (hasFx(def, "cp_if_discard_baby_little_jr_5000") &&
        p.discard.some(c => c.def.kind === "交戦" &&
          ["哥吉拉寶寶", "小哥吉拉", "哥吉拉二世"].some(t => hasTrait(c.def, t)))) cp += 5000;
    if (hasFx(def, "cp_if_monster_under7_10000") && m.stack.length - 1 >= 7) cp += 10000;
    if (hasFx(def, "cp_if_under_godzilla_battle_5000") &&
        stack.slice(0, -1).some(c => c.def.kind === "交戦" && hasTrait(c.def, "哥吉拉"))) cp += 5000;
    if (hasFx(def, "cp_if_discard_ride_trait_5000") &&
        p.discard.some(c => hasTrait(c.def, "哥吉拉·極限之乘"))) cp += 5000;
    return Math.max(0, cp);
  };

  Game.prototype.battleGrade = function (p, area) {
    var stack = p.areas[area];
    if (!stack) return null;
    var grade = top(stack).def.grade;
    var o = this.opp(p), def = this.monsterDef(o);
    if (this.state.current === o.idx) {
      if (hasFx(def, "reduce_opp_battle_grade1")) grade--;
      if (hasFx(def, "reduce_opp_battle_grade2_under3") && o.monster.stack.length >= 4) grade -= 2;
      if (hasFx(def, "reduce_opp_battle_grade3_under5") && o.monster.stack.length >= 6) grade -= 3;
    }
    return Math.max(0, grade);
  };

  // Batch 4: battle cards that "cannot battle" the defender monster do not
  // add their CP to the repel total (rule 5.16.1).
  Game.prototype.battleCannotFight = function (p, area) {
    var o = this.opp(p), grade = this.battleGrade(p, area), odef = this.monsterDef(o);
    if (hasFx(odef, "opp_turn_cannot_battle_le5_if_2_battles_awaken4") &&
        o.monster.area >= 4 && battleCards(o).length >= 2 && grade <= 5) return true;
    if (hasFx(odef, "opp_turn_cannot_battle_le5_if_discard_grade1_strategies3") &&
        o.discard.filter(c => c.def.kind === "戦略" && c.def.grade === 1).length >= 3 &&
        grade <= 5) return true;
    return o.strategies.some(slot => slot &&
      ((hasFx(slot.card.def, "cannot_battle_le3_opp_turn") && grade <= 3) ||
       (hasFx(slot.card.def, "cannot_battle_le6_if_2_battles_opp_turn") &&
        battleCards(o).length >= 2 && grade <= 6)));
  };

  Game.prototype.repelTotal = function (p) {
    var o = this.opp(p);
    var def = this.monsterDef(p);
    var hasMothra = battleCards(p).some(c => hasTrait(c.def, "摩斯拉"));
    var total = AREAS.reduce((sum, area) => {
      var stack = p.areas[area];
      return !stack || this.battleCannotFight(p, area) ||
        (hasFx(top(stack).def, "cp_requires_mothra") && !hasMothra) ? sum : sum + this.battleCP(p, area);
    }, 0);
    if (hasFx(def, "repel_bonus_fest_neighbors") && AREAS.filter(a => adjacent(a, p.monster.area))
      .every(a => p.areas[a] && hasTrait(top(p.areas[a]).def, "祭典哥吉拉"))) total += 10000;
    if (hasFx(def, "repel_bonus_crystals_awaken6") && p.monster.area >= 6 && crystalCount(p) >= 3) total += 10000;
    if (hasFx(def, "repel_even_area_5000") && p.monster.area % 2 === 0) total += 5000;
    // SD04-004 overwhelm: +10000 if a Godzilla VS Destoroyah strategy is placed
    // and this monster is in same-or-further area than opponent monster
    if (hasFx(this.monsterDef(p), "repel_bonus_vs_strategy") &&
        p.monster.area >= o.monster.area) {
      var hasVS = p.strategies.some(function (s) {
        return s && hasNameJp(s.card.def, VS_DESTOROYAH);
      });
      if (hasVS) total += 10000;
    }
    // Batch 4: BP05-060 repel bonus has no turn restriction in its text.
    p.strategies.forEach(function (s) {
      if (s && hasFx(s.card.def, "strat_repel_bonus_10000_if_baby_little_jr") &&
          battleCards(p).some(c => ["哥吉拉寶寶", "小哥吉拉", "哥吉拉二世"]
            .some(t => hasTrait(c.def, t)))) total += 10000;
    });
    // Batch 7 repel-total bonuses (no turn restriction in the text).
    if (hasFx(def, "repel_bonus_area_ge_opp_5000") && p.monster.area >= o.monster.area) total += 5000;
    if (hasFx(def, "repel_bonus_area_ge_opp_discard_monsters5_10000") &&
        p.monster.area >= o.monster.area && this.discardMonsterCount(p) >= 5) total += 10000;
    // Review ruling: BP05-022 is conditional (いるなら), +4000 once total
    // regardless of how many copies are on the field.
    if (battleCards(p).some(c => hasFx(c.def, "repel_bonus_if_trait_strategy_4000")) &&
        p.strategies.some(slot => slot && (slot.card.def.traits || []).length)) total += 4000;
    if (this.state.current !== p.idx) return total;
    p.strategies.forEach(function (s) {
      if (s && hasFx(s.card.def, "strat_repel_bonus_5000_if_4_battles_own_turn") &&
          battleCards(p).length >= 4) total += 5000;
      if (s && hasFx(s.card.def, "strat_repel_bonus_crystals") && crystalCount(p) >= 3) total += 20000;
      if (s && hasFx(s.card.def, "strat_repel_bonus_5000_ghidorah_own_turn") &&
          (hasTrait(def, "基多拉") || hasTrait(def, "王者基多拉"))) total += 5000;
      if (s && hasFx(s.card.def, "strat_repel_bonus_10000")) {
        var hasD = false;
        for (var a2 = 1; a2 <= 8; a2++) {
          var st3 = p.areas[a2];
          if (st3 && hasTrait(top(st3).def, "戴斯特洛伊亞")) { hasD = true; break; }
        }
        if (hasD) total += 10000;
      }
    });
    return total;
  };

  // Batch 7 discard-cost grade reductions: candidates exclude the card itself.
  Game.prototype.playDiscardCostSpec = function (card, p) {
    var def = card.def;
    if (hasFx(def, "play_discard_nonblue_battle_grade_minus2")) {
      return { amount: 2, prompt: "可捨棄 1 張非藍色交戰卡，使「" + def.name_zh + "」等級 -2 出現",
        candidates: p.hand.filter(c => c !== card && c.def.kind === "交戦" &&
          !rules.colorsOf(c.def).includes("青")) };
    }
    if (hasFx(def, "play_discard_godzilla_card_grade_minus4")) {
      return { amount: 4, prompt: "可捨棄 1 張《哥吉拉》卡，使「" + def.name_zh + "」等級 -4 出現",
        candidates: p.hand.filter(c => c !== card && hasTrait(c.def, "哥吉拉")) };
    }
    return null;
  };

  // effective grade when playing a battle card from hand
  Game.prototype.effectiveBattleGrade = function (card, p, opts) {
    opts = opts || {};
    var def = card.def, g = def.grade;
    if (hasFx(def, "rank23_reduction")) {
      var n = p.discard.filter(function (c) {
        return c.def.grade !== 23 && hasTrait(c.def, "王者基多拉");
      }).length;
      g = 23 - 2 * n;
    }
    if (hasFx(def, "play_grade_minus1_if_advancing") && p.advanced &&
        this.state.current === p.idx && p.monster.area >= this.opp(p).monster.area) g -= 1;
    if (hasFx(def, "play_grade_minus4_if_area8") && p.monster.area === 8) g -= 4;
    if (hasFx(def, "play_grade_minus1_overwhelm") && p.monster.area >= this.opp(p).monster.area) g -= 1;
    if (hasFx(def, "play_grade_minus2_if_discard_evolution_biollante") &&
        p.discard.some(c => (c.def.keywords || []).some(k => k.startsWith("進化")) && hasTrait(c.def, "碧奧蘭蒂"))) g -= 2;
    if (hasFx(def, "play_grade_minus2_if_opp_strategies2") && this.opp(p).strategies.filter(Boolean).length >= 2) g -= 2;
    // Batch 4 hand battle grade modifiers (field grade stays original).
    if (this.state.current === p.idx && hasTrait(def, "碧奧蘭蒂") &&
        p.strategies.some(slot => slot && hasFx(slot.card.def, "hand_biollante_battle_grade_minus3_own_turn"))) g -= 3;
    if (this.state.current === p.idx &&
        this.opp(p).strategies.some(slot => slot && hasFx(slot.card.def, "hand_battle_grade_plus1_opp_turn"))) g += 1;
    // Batch 5 hand grade reductions (field grade stays original, per text).
    if (hasFx(def, "play_grade_minus2_per_nonred_battle_awaken4") && p.monster.area >= 4)
      g -= 2 * battleCards(p).filter(c => !rules.colorsOf(c.def).includes("赤")).length;
    if (hasFx(def, "play_grade_minus2_overwhelm_discard_minus00_5") &&
        p.monster.area >= this.opp(p).monster.area &&
        p.discard.filter(c => hasTrait(c.def, "-0.0")).length >= 5) g -= 2;
    // Batch 6 hand grade reductions (field grade stays original).
    if (hasFx(def, "play_grade_minus_per_own_battle")) g -= battleCards(p).length;
    if (hasFx(def, "stack_on_little_grade_minus2") &&
        battleCards(p).some(c => hasTrait(c.def, "小哥吉拉"))) g -= 2;
    // Batch 7 hand grade reductions / auras (field grade stays original).
    if (hasFx(def, "play_grade_minus_per_opp_battle"))
      g -= battleCards(this.opp(p)).length;
    if (def.kind === "交戦" && rules.colorsOf(def).includes("赤") &&
        (hasTrait(def, "哥吉拉") || hasTrait(def, "拉頓"))) {
      g -= battleCards(p).filter(c => hasFx(c.def, "hand_red_godzilla_rodan_battle_grade_minus1_aura")).length;
    }
    if (!opts.ignoreStackGrade && hasFx(def, "stack_on_godzilla_or_minus00_grade_minus2") &&
        battleCards(p).some(c => hasTrait(c.def, "哥吉拉") || hasTrait(c.def, "-0.0"))) g -= 2;
    if (!opts.ignoreStackGrade && hasTrait(def, "小哥吉拉") &&
        battleCards(p).some(c => hasFx(c.def, "hand_little_stack_ignore_grade_on_this"))) g = 0;
    if (!opts.ignoreDiscardCost) {
      var costSpec = this.playDiscardCostSpec(card, p);
      if (costSpec && costSpec.candidates.length) g -= costSpec.amount;
    }
    return Math.max(0, g);
  };

  Game.prototype.canPlayBattle = function (p, card) {
    var o = this.opp(p);
    return this.effectiveBattleGrade(card, p) <= o.monster.area && this.battleAreas(p, card).length > 0;
  };
  Game.prototype.canPlaceStrategy = function (p) {
    return p.strategies.some(slot => !slot) && !(this.state.current === p.idx &&
      this.opp(p).strategies.some(slot => slot && hasFx(slot.card.def, "block_opp_strategy")));
  };
  // Effective grade of a strategy card in hand (Batch 4 modifiers included).
  Game.prototype.effectiveStrategyGrade = function (card, p) {
    var grade = card.def.grade, o = this.opp(p);
    if (hasFx(card.def, "strategy_grade_minus2_overwhelm") && p.monster.area >= o.monster.area) grade -= 2;
    if (hasFx(card.def, "strategy_grade_minus2_if_opp_strategy") && o.strategies.some(Boolean)) grade -= 2;
    if (hasFx(card.def, "strategy_grade_minus1_per_invaded_step")) grade -= (p.invadedSteps || 0);
    if (hasFx(card.def, "strategy_grade_minus3_if_fes_kg_battle") &&
        battleCards(p).some(c => hasTrait(c.def, "祭典哥吉拉") && hasTrait(c.def, "王者基多拉"))) grade -= 3;
    if (this.state.current === p.idx) {
      // Opponent's monster / field battle raising your hand strategy grades.
      if (hasFx(this.monsterDef(o), "opp_turn_hand_strategy_grade_plus3")) grade += 3;
      if (battleCards(o).some(c => hasFx(c.def, "opp_turn_hand_strategy_grade_plus2_if_non_green_battle")) &&
          battleCards(o).some(c => !rules.colorsOf(c.def).includes("緑"))) grade += 2;
      // BP04-068 on your field: -1 per color among discard battle cards.
      if (!p.strategies.some(Boolean) &&
          battleCards(p).some(c => hasFx(c.def, "own_turn_hand_strategy_grade_minus_discard_battle_colors_if_no_strategy"))) {
        var discardColors = new Set();
        for (var c of p.discard) {
          if (c.def.kind === "交戦") for (var color of rules.colorsOf(c.def)) discardColors.add(color);
        }
        grade -= discardColors.size;
      }
      // BP05-060 may be activated ignoring grade beside a grade IV Godzilla.
      if (hasFx(card.def, "ignore_grade_if_godzilla_iv") && this.monsterGrade(p) === 4 &&
          hasTrait(top(p.monster.stack).def, "哥吉拉")) grade = 0;
    }
    return Math.max(0, grade);
  };
  Game.prototype.canPlayStrategy = function (p, card) {
    // Batch 4 BP05-045: with no strategy placed, the opponent cannot place a
    // hand strategy whose original grade equals this card's area number.
    if (this.state.current === p.idx && !p.strategies.some(Boolean)) {
      var o = this.opp(p);
      for (var area of AREAS) {
        var stack = o.areas[area];
        if (stack && hasFx(top(stack).def, "opp_turn_block_strategy_grade_equals_area_if_no_strategy") &&
            card.def.grade === area) return false;
      }
    }
    return this.effectiveStrategyGrade(card, p) <= p.monster.area && this.canPlaceStrategy(p);
  };
  Game.prototype.monsterPlayMode = function (p, card) {
    var cur = this.monsterDef(p);
    if (rules.hasReign(card.def) || !compatibleMonster(card.def, cur)) return null;
    var grade = this.monsterGrade(p);
    if (card.def.grade === grade) return "normal";
    if (hasFx(card.def, "burst" + grade)) return "burst";
    if (hasFx(card.def, "biollante_alternate_play") && grade === 2 && hasTrait(cur, "碧奧蘭蒂") &&
        p.monsterDeck.some(c => c.def.grade === 3)) return "biollante";
    return null;
  };

  Game.prototype.canPlayMonster = function (p, card) {
    return this.monsterPlayMode(p, card) !== null;
  };
  Game.prototype.canAdvance = function (p) {
    if (hasFx(this.monsterDef(p), "no_forward")) return false;
    // Batch 4: BP03-068 / BP04-081 forbid invasion on your own turn.
    if (this.state.current === p.idx && p.strategies.some(slot => slot &&
        (hasFx(slot.card.def, "no_invade_own_turn") ||
         hasFx(slot.card.def, "no_forward_or_invade_own_turn")))) return false;
    var o = this.opp(p);
    // BP02-068: opponent battle in same column as your monster blocks advance
    for (var a = 1; a <= 8; a++) {
      var st = o.areas[a];
      if (!st || !sameColumn(a, p.monster.area)) continue;
      var def = top(st).def;
      if (hasFx(def, "block_advance_same_col") || (hasFx(def, "block_advance_same_col_rage0") && p.monster.rage === 0)) return false;
    }
    return true;
  };
  Game.prototype.canAdvanceFromDeck = function (p) {
    return p.deck.length > 0 && hasFx(this.monsterDef(p), "invasion_cost_deck_top");
  };
  Game.prototype.evolutionSpec = function (def) { return evolution(def); };
  Game.prototype.evolveOptions = function (p, maxGrade = Infinity) {
    return AREAS.filter(function (area) {
      var card = p.areas[area] && top(p.areas[area]);
      return card && card.def.grade <= maxGrade && evolution(card.def);
    });
  };

  // ---- choice helper ----
  // v0.9.16: every choice request carries its source card at the top
  // level (num/name_zh/image, same field names as v0.9.15 option rows)
  // so the frontend can show a thumbnail + hover preview before the
  // prompt text. Requests created while an ability resolves inherit
  // that ability's queued source card (see resolveAbilities); callers
  // outside the queue wrap with withChoiceSource, and a request that
  // presets num (including null, e.g. the resolution-order prompt
  // which has no single source) is left untouched. Old frontends
  // ignore the extra fields; answers are unchanged.
  Game.prototype.sourceInfo = function (source) {
    var num = null, name_zh = null, image = null;
    if (typeof source === "string") {
      num = source;
    } else if (source && source.def) {
      num = source.num || null;
      name_zh = source.def.name_zh || null;
      image = source.def.image || null;
    } else if (source && (source.id || source.number)) {
      num = source.id || source.number;
      name_zh = source.name_zh || null;
      image = source.image || null;
    } else if (source && source.num) {
      num = source.num;
      name_zh = source.name_zh || null;
      image = source.image || null;
    }
    if (num && (!name_zh || !image)) {
      var def = this.cards[num];
      if (def) { name_zh = name_zh || def.name_zh || null; image = image || def.image || null; }
    }
    return { num: num, name_zh: name_zh, image: image };
  };
  Game.prototype.withChoiceSource = async function (source, fn) {
    this.choiceSources.push(this.sourceInfo(source));
    try { return await fn(); } finally { this.choiceSources.pop(); }
  };
  Game.prototype.choose = async function (req) {
    if (!this.chooser) throw new Error("no chooser for " + req.kind);
    if (req.num === undefined) {
      var current = this.choiceSources[this.choiceSources.length - 1];
      if (current && current.num) {
        req.num = current.num;
        req.name_zh = current.name_zh;
        req.image = current.image;
      }
    } else if (req.num && (!req.name_zh || !req.image)) {
      var info = this.sourceInfo(req.num);
      req.name_zh = req.name_zh || info.name_zh;
      req.image = req.image || info.image;
    }
    return await this.chooser.choose(req);
  };
  Game.prototype.chooseOrDefault = async function (req, def) {
    try { return await this.choose(req); } catch (e) { return def; }
  };

  Game.prototype.chooseYesNo = async function (p, prompt) {
    var req = { kind: "yes-no", player: p.idx, prompt: prompt };
    return !!(await this.chooseOrDefault(req, { yes: false }))?.yes;
  };

  // v0.9.15: every queued ability carries its source card so the
  // resolution-order choice can render a thumbnail row + hover preview
  // (large image + Chinese effect text) like other choice windows.
  // `source` may be a card instance ({num, def}), a card def
  // ({id/number, name_zh, image}), or a bare card number string
  // (older callers); anything else leaves the row text-only.
  Game.prototype.queueAbility = function (p, label, resolve, source) {
    var info = this.sourceInfo(source);
    this.abilities.push({ player: p.idx, label: label, resolve: resolve,
      num: info.num, name_zh: info.name_zh, image: info.image });
  };

  Game.prototype.queueCardEffects = function (trigger, owner, card, event) {
    var effects = this.effectRules.get(card.num);
    if (!effects || this.state.over) return;
    // Batch 4: a monster that lost its abilities (BP05-060) triggers nothing.
    if (top(owner.monster.stack) === card && this.monsterAbilitiesLost(owner)) return;
    var state = this.state;
    var context = { game: this, owner: owner, card: card, event: event };
    for (let effect of effects) {
      if (effect.trigger !== trigger || (effect.when && !effect.when(context))) continue;
      this.queueAbility(owner, effect.label || card.def.name_zh || card.num, async () => {
        if (this.state !== state || state.over || (effect.canResolve && !effect.canResolve(context))) return;
        if (!effect.choose) return effect.resolve(context);
        var selection = await effect.choose(context);
        if (selection == null || this.state !== state || state.over ||
            (effect.canResolve && !effect.canResolve(context))) return;
        return effect.resolve(context, selection);
      }, card);
    }
  };

  Game.prototype.queueFieldEffects = function (trigger, player) {
    if (!this.effectRules.size) return;
    var event = { player: player };
    for (let owner of this.state.players) {
      var sources = [top(owner.monster.stack), ...battleCards(owner), ...owner.strategies.filter(Boolean).map(slot => slot.card)];
      for (let card of sources) this.queueCardEffects(trigger, owner, card, event);
    }
  };

  Game.prototype.resolveAbilities = async function () {
    this.resolving = true;
    try {
      while (this.abilities.length && !this.state.over) {
        var active = this.state.current;
        var player = this.abilities.some(function (a) { return a.player === active; }) ? active : 1 - active;
        var cards = this.cards;
        var options = this.abilities.flatMap(function (a, id) {
          if (a.player !== player) return [];
          // Backfill name/image from the card table when only a number
          // was queued, so older queued entries still get a thumbnail.
          var def = a.num ? cards[a.num] : null;
          return [{ id: id, label: a.label, num: a.num || null,
            name_zh: a.name_zh || (def && def.name_zh) || null,
            image: a.image || (def && def.image) || null }];
        });
        var first = options[0];
        var selected = first;
        if (options.some(function (o) { return o.label !== first.label; })) {
          var req = { kind: "choose-option", player: player, options: options, prompt: "選擇先結算的卡片效果", num: null, name_zh: null, image: null };
          var answer = await this.chooseOrDefault(req, first);
          selected = options.find(function (o) { return o.id === answer?.id; }) || first;
        }
        if (this.state.over) break;
        var ability = this.abilities.splice(selected.id, 1)[0];
        // Choices made while this ability resolves (choose-card / area /
        // option / yes-no / destroy targets, engine or DSL) inherit its
        // source card for the prompt thumbnail.
        await this.withChoiceSource(ability, () => ability.resolve());
      }
    } finally {
      this.resolving = false;
      if (this.state.over) this.abilities.length = 0;
    }
  };

  Game.prototype.chooseCard = async function (p, cards, prompt, optional = false, lowestFirst = false) {
    if (!cards.length) return null;
    var req = { kind: "choose-card", player: p.idx, hand: cards.map(handView), prompt: prompt, skippable: optional, lowestFirst: lowestFirst };
    var answer = await this.chooseOrDefault(req, optional ? { skip: true } : { uid: cards[0]?.uid });
    if (optional && answer?.skip) return null;
    return cards.find(function (c) { return c.uid === answer?.uid; }) || (optional ? null : cards[0]);
  };

  Game.prototype.chooseArea = async function (p, areas, prompt, optional = false, placement = false, owner = p) {
    if (!areas.length) return null;
    var options = areas.map(area => {
      var card = owner.areas[area] && top(owner.areas[area]);
      return { area: area, grade: this.battleGrade(owner, area) || 0,
        num: card ? card.num : null, name_zh: card ? card.def.name_zh : null,
        image: card ? card.def.image : null,
        label: "區域 " + area + (card ? "「" + card.def.name_zh + "」" : "（空）") };
    });
    var req = { kind: "choose-area", player: p.idx, options: options, prompt: prompt, skippable: optional, placement: placement };
    var answer = await this.chooseOrDefault(req, optional ? { skip: true } : options[0]);
    return areas.includes(answer?.area) ? answer.area : optional ? null : areas[0];
  };

  // ---- core actions ----
  Game.prototype.findInHand = function (p, uid) {
    for (var i = 0; i < p.hand.length; i++) if (p.hand[i].uid === uid) return i;
    return -1;
  };
  Game.prototype.removeFromHand = function (p, uid) {
    var i = this.findInHand(p, uid);
    if (i < 0) return null;
    return p.hand.splice(i, 1)[0];
  };

  Game.prototype.takeCard = function (from, to, card) {
    var index = from.indexOf(card);
    if (index < 0) return false;
    from.splice(index, 1);
    to.push(card);
    return true;
  };

  Game.prototype.stackFromDiscard = async function (p, target, count, matches) {
    var cards = p.discard.filter(matches);
    if (cards.length < count) return false;
    var selected = [];
    for (var i = 0; i < count; i++) {
      var card = await this.chooseCard(p, cards, "選擇 " + count + " 張棄牌疊在「" + target.def.name_zh + "」下方", i === 0);
      if (!card) return false;
      selected.push(card);
      cards.splice(cards.indexOf(card), 1);
    }
    var stack = p.monster.stack.includes(target) ? p.monster.stack : p.areas[this.battleAreaOf(p, target)];
    if (!stack) return false;
    for (var selectedCard of selected) p.discard.splice(p.discard.indexOf(selectedCard), 1);
    stack.splice(stack.indexOf(target), 0, ...selected);
    return true;
  };

  Game.prototype.searchDeckToHand = async function (p, matches, prompt, optional = true) {
    var state = this.state;
    var card = await this.chooseCard(p, p.deck.filter(matches), prompt, optional);
    if (state !== this.state || state.over) return;
    if (card && this.takeCard(p.deck, p.hand, card)) {
      this.logMsg(p.idx, "公開「" + card.def.name_zh + "」（" + card.num + "）並加入手牌。");
    }
    shuffle(p.deck);
  };

  Game.prototype.resolveReveal = async function (p, count, filters, remainder, optional = false) {
    var state = this.state;
    var revealed = p.deck.slice(0, count);
    if (revealed.length) this.logMsg(p.idx, "公開牌庫頂：" + revealed.map(c => c.def.name_zh + "（" + c.num + "）").join("、") + "。");
    for (var i = 0; i < filters.length; i++) {
      var available = revealed.filter(card => p.deck.includes(card));
      var candidates = available.filter(filters[i]);
      var nextFilter = filters[i + 1];
      if (nextFilter) {
        var canTakeBoth = candidates.filter(c => available.some(other => other !== c && nextFilter(other)));
        if (canTakeBoth.length) candidates = canTakeBoth;
      }
      var selected = await this.chooseCard(p, candidates, "選擇公開卡片加入手牌", optional);
      if (state !== this.state || state.over) return;
      if (selected && this.takeCard(p.deck, p.hand, selected)) {
        revealed.splice(revealed.indexOf(selected), 1);
      }
    }
    if (remainder === "shuffle") shuffle(p.deck);
    else if (remainder === "discard") for (var rest of revealed) this.takeCard(p.deck, p.discard, rest);
  };

  // Central discard -> hand path (Batch 4 BP04-073 watches this).
  Game.prototype.returnDiscardToHand = function (p, card) {
    if (!this.takeCard(p.discard, p.hand, card)) return false;
    if (this.state.current === p.idx) {
      var o = this.opp(p);
      for (let battle of battleCards(o)) {
        if (!hasFx(battle.def, "opp_return_discard_return1_if_area1_opp_turn") ||
            this.battleAreaOf(o, battle) !== 1) continue;
        this.queueAbility(o, "「" + battle.def.name_zh + "」棄牌回手", async () => {
          if (this.battleAreaOf(o, battle) !== 1 || !o.discard.length) return;
          var back = await this.chooseCard(o, o.discard.slice(),
            "選擇至多 1 張棄牌區卡片加入手牌", true, true);
          if (back) this.returnDiscardToHand(o, back);
        }, battle);
      }
    }
    return true;
  };

  // Batch 7 BP05-020: your discard does not return to the deck by an
  // opponent battle card's effect (a shuffle that accompanies it still
  // happens). Rule reshuffles and your own effects are unaffected.
  Game.prototype.discardReturnBlocked = function (p, source, sourceCard) {
    return !!source && source !== p && !!sourceCard && sourceCard.def.kind === "交戦" &&
      hasFx(this.monsterDef(p), "discard_no_return_by_opp_battle_effect");
  };

  Game.prototype.discardTo = async function (p, n, source = p) {
    var keepCount = Math.max(0, n);
    var choices = p.hand.slice();
    var discarded = [];
    while (choices.length > keepCount) {
      var card = choices.length === 1 ? choices[0] : await this.chooseCard(p, choices,
        "選擇 1 張手牌捨棄（需剩 " + keepCount + " 張）", false, true);
      choices.splice(choices.indexOf(card), 1);
      discarded.push(card);
    }
    for (let card of discarded) this.discardHandCard(p, card, source);
    return discarded;
  };

  Game.prototype.discardHandCard = function (p, card, source = p) {
    if (!this.takeCard(p.hand, p.discard, card)) return false;
    this.logMsg(p.idx, "捨棄「" + card.def.name_zh + "」。");
    if (card.def.kind === "交戦" && hasFx(this.monsterDef(p), "discard_battle_rage_swing")) {
      this.queueAbility(p, "「" + this.monsterDef(p).name_zh + "」捨棄交戰卡", () => {
        var o = this.opp(p);
        if (o.monster.rage > 0) this.lowerRage(o, 1);
        else this.gainRage(p, 1);
      }, top(p.monster.stack));
    }
    if (source !== p && hasFx(card.def, "appear_when_opp_discards") && source.monster.area >= 4) {
      this.queueAbility(p, "「" + card.def.name_zh + "」從棄牌區出現", async () => {
        if (!p.discard.includes(card)) return;
        var area = await this.chooseArea(p, this.battleAreas(p, card), "選擇火焰拉頓出現的區域（可跳過）", true, true);
        if (area !== null) {
          p.discard.splice(p.discard.indexOf(card), 1);
          this.placeBattle(p, card, area, "discard");
        }
      }, card);
    }
    // Batch 4 BP05-059: on the opponent's turn, a Destoroyah battle card
    // discarded by an opponent effect may appear ignoring grade.
    if (source !== p && this.state.current !== p.idx && card.def.kind === "交戦" &&
        hasTrait(card.def, "戴斯特洛伊亞") &&
        p.strategies.some(slot => slot && hasFx(slot.card.def, "opp_effect_discard_destoroyah_appear_opp_turn"))) {
      this.queueAbility(p, "「" + card.def.name_zh + "」從棄牌區出現", async () => {
        if (!p.discard.includes(card)) return;
        var area = await this.chooseArea(p, this.battleAreas(p, card),
          "選擇「" + card.def.name_zh + "」出現的區域（可跳過）", true, true);
        if (area !== null && p.discard.includes(card)) {
          p.discard.splice(p.discard.indexOf(card), 1);
          this.placeBattle(p, card, area, "discard");
        }
      }, card);
    }
    // Batch 5 BP04-046: discarded by an opponent effect, may appear
    // (discard source = opponent, per Batch 2/3 precedent).
    if (source !== p && hasFx(card.def, "appear_when_opp_effect_discards")) {
      this.queueAbility(p, "「" + card.def.name_zh + "」從棄牌區出現", async () => {
        if (!p.discard.includes(card)) return;
        var area = await this.chooseArea(p, this.battleAreas(p, card),
          "選擇「" + card.def.name_zh + "」出現的區域（可跳過）", true, true);
        if (area !== null && p.discard.includes(card)) {
          p.discard.splice(p.discard.indexOf(card), 1);
          this.placeBattle(p, card, area, "discard");
        }
      }, card);
    }
    // Batch 3 discard watchers
    if (card.def.kind === "交戦" && hasFx(this.monsterDef(p), "discard_battle_opp_rage_minus1")) {
      this.queueAbility(p, "「" + this.monsterDef(p).name_zh + "」捨棄交戰卡", () => this.lowerRage(this.opp(p), 1), top(p.monster.stack));
    }
    if (source !== p && hasFx(card.def, "opp_discard_rage_plus2")) {
      this.queueAbility(p, "「" + card.def.name_zh + "」被對手捨棄", () => this.gainRage(p, 2), card);
    }
    if (source !== p && hasFx(card.def, "discard_appear_opp_area48") && source.monster.area >= 4) {
      this.queueAbility(p, "「" + card.def.name_zh + "」從棄牌區出現", async () => {
        if (!p.discard.includes(card)) return;
        var area = await this.chooseArea(p, this.battleAreas(p, card), "選擇「" + card.def.name_zh + "」出現的區域（可跳過）", true, true);
        if (area !== null) {
          p.discard.splice(p.discard.indexOf(card), 1);
          this.placeBattle(p, card, area, "discard");
        }
      }, card);
    }
    if (source !== p) {
      for (let battle of battleCards(p)) {
        if (!hasFx(battle.def, "rage_plus2_on_opp_effect_discard_area8") || this.battleAreaOf(p, battle) !== 8) continue;
        this.queueAbility(p, "「" + battle.def.name_zh + "」對手效果捨牌", () => {
          if (this.battleAreaOf(p, battle) === 8) this.gainRage(p, 2);
        }, battle);
      }
    }
    // Batch 2 discard watchers
    if (card.def.kind === "交戦") {
      var mdef = this.monsterDef(p), o = this.opp(p);
      for (var spec of [["discard_battle_destroy_le4_if_opp_rage0", 4],
                        ["discard_battle_destroy_le6_if_opp_rage0", 6]]) {
        if (hasFx(mdef, spec[0]) && o.monster.rage === 0) {
          let maxGrade = spec[1];
          this.queueAbility(p, "「" + mdef.name_zh + "」捨棄交戰卡", () =>
            this.destroyChoice(p, o, maxGrade, 1,
              "選擇 1 張對手等級 " + maxGrade + " 以下的交戰卡破壞", AREAS,
              { sourceCard: top(p.monster.stack) }), mdef);
        }
      }
    }
    if (this.state.current === p.idx && hasFx(card.def, "appear_from_discard_destroy_lowest_if_2colors")) {
      this.queueAbility(p, "「" + card.def.name_zh + "」從棄牌區出現", async () => {
        if (!p.discard.includes(card)) return;
        if (battleColors(battleCards(p)).size < 2) return;
        var area = await this.chooseArea(p, this.battleAreas(p, card), "選擇「" + card.def.name_zh + "」出現的區域", false, true);
        if (area === null) return;
        p.discard.splice(p.discard.indexOf(card), 1);
        this.placeBattle(p, card, area, "discard");
        var o = this.opp(p);
        var occupied = AREAS.filter(a => o.areas[a]);
        if (!occupied.length) return;
        var lowest = Math.min(...occupied.map(a => this.battleGrade(o, a)));
        await this.destroyChoice(p, o, Infinity, 1, "選擇 1 張對手等級最低的交戰卡破壞",
          occupied.filter(a => this.battleGrade(o, a) === lowest), { sourceCard: card, optional: true });
      }, card);
    }
    return true;
  };

  Game.prototype.mill = function (p, n) {
    var milled = [];
    for (var i = 0; i < n; i++) {
      if (!p.deck.length) break;
      var c = p.deck.shift();
      p.discard.push(c); milled.push(c);
    }
    if (milled.length) this.logMsg(p.idx, "將牌庫頂 " + milled.length + " 張置入棄牌區。");
    return milled;
  };

  // Batch 2: opponent-effect destroy protection. All protections below are
  // opponent-effect only; crush/replace/own effects are never blocked.
  Game.prototype.isBattleDestroyProtected = function (owner, area, source, cause, sourceCard) {
    if (cause !== "effect" || !source || source === owner) return false;
    var stack = owner.areas[area];
    if (!stack) return false;
    var def = top(stack).def, o = this.opp(owner);
    if (hasFx(def, "indestructible_rage3") && owner.monster.rage >= 3 && area <= 5) return true;
    if (hasFx(def, "protect_opp_effect_awaken4_discard_monsters5") && area <= 5 &&
        owner.monster.area >= 4 &&
        this.discardMonsterCount(owner) >= 5) return true;
    if (hasFx(def, "protect_opp_effect_opp_rage0") && o.monster.rage === 0) return true;
    if (hasFx(def, "protect_opp_effect_awaken8") && owner.monster.area >= 8) return true;
    if (hasFx(def, "protect_opp_monster_effect_awaken6") && owner.monster.area >= 6 &&
        sourceCard && sourceCard.def.kind === "怪獣") return true;
    for (var slot of owner.strategies) {
      if (!slot) continue;
      var sdef = slot.card.def;
      if (hasFx(sdef, "protect_own_battle_le5_area15_opp_effect") && area <= 5 &&
          this.battleGrade(owner, area) <= 5) return true;
      if (hasFx(sdef, "protect_named_ghidorah_area15_opp_effect_opp_turn") &&
          this.state.current !== owner.idx && area <= 5 &&
          hasNameJp(def, "高次元怪獣ギドラ")) return true;
      if (hasFx(sdef, "protect_own_battle_opp_effect_opp_turn_opp_battles_le2") &&
          this.state.current !== owner.idx && battleCards(o).length <= 2) return true;
    }
    return false;
  };

  Game.prototype.destroyBattle = function (owner, area, source = owner, cause = "effect", sourceCard = null) {
    var stack = owner.areas[area];
    if (!stack) return false;
    var topCard = top(stack);
    if (this.isBattleDestroyProtected(owner, area, source, cause, sourceCard)) {
      this.logMsg(owner.idx, "的「" + topCard.def.name_zh + "」不受", source?.idx ?? this.opp(owner).idx, "效果破壞。");
      return false;
    }
    owner.areas[area] = null;
    this.breakBattlePair(owner, topCard);
    var movable = stack.filter(c => !rules.isToken(c.def));
    if (hasFx(topCard.def, "to_bottom_on_destroy")) {
      owner.deck.push(...movable);
      this.logMsg(owner.idx, "區域 " + area + " 的「" + topCard.def.name_zh + "」改為置於牌庫底。");
      return false;
    }
    if (cause === "effect" && source !== owner && hasFx(topCard.def, "under_to_hand_on_opp_destroy")) {
      var under = movable.filter(c => c !== topCard);
      owner.hand.push(...under);
      owner.discard.push(topCard);
      if (under.length) this.logMsg(owner.idx, "將「" + topCard.def.name_zh + "」下方的 " + under.length + " 張卡加入手牌。");
    } else {
      owner.discard.push(...movable);
    }
    if (this.state.destroyedThisTurn) this.state.destroyedThisTurn[owner.idx]++;
    this.logMsg(owner.idx, "區域 " + area + " 的「" + topCard.def.name_zh + "」被破壞。");
    var watcher = this.opp(owner);
    if (cause !== "replace" && hasFx(this.monsterDef(watcher), "destroy_le_destroyed_grade_if_discard_strat1_3") &&
        sameColumn(area, watcher.monster.area) &&
        watcher.discard.filter(c => c.def.kind === "戦略" && c.def.grade === 1).length >= 3) {
      var destroyedGrade = topCard.def.grade;
      this.queueAbility(watcher, "「" + this.monsterDef(watcher).name_zh + "」連鎖破壞", () => {
        for (var a = 1; a <= 8; a++) {
          if (owner.areas[a] && this.battleGrade(owner, a) <= destroyedGrade)
            this.destroyBattle(owner, a, watcher, "effect", top(watcher.monster.stack));
        }
      }, top(watcher.monster.stack));
    }
    // Batch 3 counterattacks
    if (cause !== "replace" && hasFx(topCard.def, "counterattack_opp_rage_minus1")) {
      this.queueAbility(owner, "「" + topCard.def.name_zh + "」【逆襲】", () => this.lowerRage(watcher, 1, owner), topCard);
    }
    if (cause !== "replace" && hasFx(topCard.def, "counterattack_rage_per_same_col_opp_battle_if_discard_green10")) {
      this.queueAbility(owner, "「" + topCard.def.name_zh + "」【逆襲】", () => {
        if (owner.discard.filter(c => c.def.kind === "交戦" && rules.colorsOf(c.def).includes("緑")).length < 10) return;
        var count = COL[owner.monster.area].filter(a => watcher.areas[a]).length;
        if (count) this.gainRage(owner, count);
      }, topCard);
    }
    if (cause !== "replace" && hasFx(topCard.def, "counterattack_return_kg")) {
      this.queueAbility(owner, "區域 " + area + "「" + topCard.def.name_zh + "」【逆襲】", async () => {
        var kg = await this.chooseCard(owner, owner.discard.filter(function (c) {
          return c.def.kind === "怪獣" && hasTrait(c.def, "王者基多拉");
        }), "【逆襲】選擇要從棄牌區返回手牌的《王者基多拉》怪獸卡", true);
        if (kg) {
          this.returnDiscardToHand(owner, kg);
          this.logMsg(owner.idx, "將棄牌區的「" + kg.def.name_zh + "」返回手牌。");
        }
      }, topCard);
    }
    if (cause !== "replace" && hasFx(topCard.def, "counterattack_return_rodan_if_5_green")) {
      this.queueAbility(owner, "「" + topCard.def.name_zh + "」【逆襲】", async () => {
        if (owner.discard.filter(c => c.def.kind === "交戦" && rules.colorsOf(c.def).includes("緑")).length < 5) return;
        var rodan = await this.chooseCard(owner, owner.discard.filter(c => c.def.kind === "交戦" && hasTrait(c.def, "拉頓")),
          "選擇最多 1 張《拉頓》交戰卡返回手牌", true);
        if (rodan) this.returnDiscardToHand(owner, rodan);
      }, topCard);
    }
    // Batch 2 destroy watchers
    if (cause !== "replace" && sameColumn(area, watcher.monster.area) &&
        hasFx(this.monsterDef(watcher), "opp_battle_destroyed_same_col_discard_to2_if_strat1") &&
        watcher.strategies.some(slot => slot && slot.card.def.grade === 1)) {
      this.queueAbility(watcher, "「" + this.monsterDef(watcher).name_zh + "」破壞連鎖",
        () => this.discardTo(owner, 2, watcher), top(watcher.monster.stack));
    }
    if (cause !== "replace" && this.state.current !== owner.idx &&
        !rules.colorsOf(topCard.def).includes("赤")) {
      for (let battle of battleCards(owner)) {
        if (!hasFx(battle.def, "move_adjacent_own_monster_on_own_nonred_destroyed")) continue;
        this.queueAbility(owner, "「" + battle.def.name_zh + "」移動", async () => {
          var from = this.battleAreaOf(owner, battle);
          if (!from) return;
          var dests = AREAS.filter(a => a !== owner.monster.area && adjacent(a, owner.monster.area));
          var to = await this.chooseArea(owner, dests, "選擇「" + battle.def.name_zh + "」移動到的怪獸鄰接區域", false, true);
          if (to !== null && to !== from) this.moveBattleTo(owner, from, to);
        }, battle);
      }
    }
    if (cause === "effect" && source !== owner &&
        hasFx(topCard.def, "revive_same_from_deck_on_opp_effect_destroy")) {
      this.queueAbility(owner, "「" + topCard.def.name_zh + "」從牌庫出現", async () => {
        var same = owner.deck.filter(c => c.num === topCard.num);
        var card = same.length ? await this.chooseCard(owner, same, "選擇同名卡在區域 1～5 出現", true) : null;
        if (card) {
          var areas = this.battleAreas(owner, card).filter(a => a <= 5);
          var dest = areas.length ? await this.chooseArea(owner, areas, "選擇出現的區域（1～5）", false, true) : null;
          if (dest !== null) {
            owner.deck.splice(owner.deck.indexOf(card), 1);
            this.placeBattle(owner, card, dest, "deck");
          }
        }
        shuffle(owner.deck);
      }, topCard);
    }
    if ((cause === "effect" || cause === "crush") &&
        hasFx(topCard.def, "counterattack_return_hokokuseiju")) {
      this.queueAbility(owner, "「" + topCard.def.name_zh + "」【逆襲】", async () => {
        var target = await this.chooseCard(owner, owner.discard.filter(c =>
          c.def.kind === "怪獣" && hasTrait(c.def, "護國聖獸")),
          "【逆襲】選擇最多 1 張《護國聖獸》怪獸卡返回手牌", true);
        if (target) this.returnDiscardToHand(owner, target);
      }, topCard);
    }
    // Batch 5 counterattack returns. 12.7.2: triggers when put from field to
    // discard except duplicate-card processing (cause "replace" excluded,
    // consistent with Batches 2-3).
    if (cause !== "replace") {
      var caSpecs = [
        ["counterattack_discard1_return_godzilla1991", c => c.def.kind === "交戦" && hasNameJp(c.def, "ゴジラ(1991)"), false, true, "「哥吉拉（1991）」交戰卡"],
        ["counterattack_return_spacegodzilla_monster", c => c.def.kind === "怪獣" && hasTrait(c.def, "太空哥吉拉"), true, false, "《太空哥吉拉》怪獸卡"],
        ["counterattack_return_godzilla_earth", c => c.def.kind === "交戦" && hasNameJp(c.def, "ゴジラ・アース"), true, false, "「哥吉拉・地球」交戰卡"],
        ["counterattack_return_other_23century_battle", c => c !== topCard && c.def.kind === "交戦" && hasTrait(c.def, "23世紀"), false, false, "其他《23世紀》交戰卡"],
        ["counterattack_discard1_return_other_green_minus00", c => c !== topCard && rules.colorsOf(c.def).includes("緑") && hasTrait(c.def, "-0.0"), false, true, "其他綠色《-0.0》卡"]
      ];
      for (let [tag, filter, optional, cost, label] of caSpecs) {
        if (!hasFx(topCard.def, tag)) continue;
        this.queueAbility(owner, "「" + topCard.def.name_zh + "」【逆襲】", async () => {
          var candidates = owner.discard.filter(filter);
          if (!candidates.length) return;
          if (cost) {
            if (!owner.hand.length) return;
            var pay = await this.chooseCard(owner, owner.hand.slice(),
              "【逆襲】可捨棄 1 張手牌，將棄牌區的" + label + "返回手牌", true, true);
            if (!pay) return;
            this.discardHandCard(owner, pay, owner);
            candidates = owner.discard.filter(filter);
            if (!candidates.length) return;
          }
          var target = await this.chooseCard(owner, candidates,
            "【逆襲】選擇" + (optional ? "最多 " : "") + "1 張" + label + "返回手牌", optional);
          if (target) {
            this.returnDiscardToHand(owner, target);
            this.logMsg(owner.idx, "將棄牌區的「" + target.def.name_zh + "」返回手牌。");
          }
        }, topCard);
      }
      if (hasFx(topCard.def, "counterattack_return_self_if_opp_monster_area1_5")) {
        this.queueAbility(owner, "「" + topCard.def.name_zh + "」【逆襲】", async () => {
          if (this.opp(owner).monster.area > 5) return;
          if (!owner.discard.includes(topCard)) return;
          var yes = await this.chooseYesNo(owner, "【逆襲】將「" + topCard.def.name_zh + "」從棄牌區返回手牌？");
          if (yes) this.returnDiscardToHand(owner, topCard);
        }, topCard);
      }
    }
    this.queueCardEffects("battle-destroyed", owner, topCard, { area: area, source: source, cause: cause });
    return true;
  };

  // Move a battle stack, destroying any occupant of the destination (replace).
  Game.prototype.moveBattleTo = function (p, from, to) {
    if (!p.areas[from] || from === to) return;
    if (hasFx(top(p.areas[from]).def, "immobile")) return;
    if (p.areas[to]) this.destroyBattle(p, to, p, "replace");
    this.moveBattle(p, from, to);
  };

  Game.prototype.blockedEffectMovement = function (p, source) {
    return source !== p && p.strategies.some(slot => slot && hasFx(slot.card.def, "block_opp_effect_movement"));
  };

  Game.prototype.isStrategyDestroyProtected = function (p, source, cause) {
    if (cause !== "effect" || !source || source === p) return false;
    return battleCards(p).some(c => hasFx(c.def, "protect_own_strategies_opp_effect"));
  };

  Game.prototype.onStrategyToDiscard = function (p, card) {
    // Batch 6 BP03-039: draw 1 per card that actually enters your discard
    // from your strategy area (destruction included; freezer stacking is not
    // a discard entry and never reaches this hook).
    for (let watcher of battleCards(p)) {
      if (!hasFx(watcher.def, "draw_on_strategy_to_discard")) continue;
      this.queueAbility(p, "「" + watcher.def.name_zh + "」戰略卡進入棄牌區", () => {
        if (this.battleAreaOf(p, watcher)) this.drawCards(p, 1);
      }, watcher);
    }
    if (!hasFx(card.def, "return_to_hand_from_strategy_discard_if_2_green")) return;
    if (battleCards(p).filter(c => rules.colorsOf(c.def).includes("緑")).length < 2) return;
    this.queueAbility(p, "「" + card.def.name_zh + "」返回手牌", async () => {
      if (!p.discard.includes(card)) return;
      var req = { kind: "yes-no", player: p.idx, prompt: "要將「" + card.def.name_zh + "」從棄牌區返回手牌嗎？" };
      if ((await this.chooseOrDefault(req, { yes: false }))?.yes && this.returnDiscardToHand(p, card)) {
        this.logMsg(p.idx, "將「" + card.def.name_zh + "」返回手牌。");
      }
    }, card);
  };

  // Batch 4 BP05-058: battle stacks stored under this strategy appear
  // (stacks intact, areas chosen) when it leaves the strategy area.
  Game.prototype.onStrategyLeave = function (p, slot) {
    if (!slot?.under?.length) return;
    var stacks = slot.under.splice(0);
    this.queueAbility(p, "「" + slot.card.def.name_zh + "」下方交戰卡出現", async () => {
      for (let stack of stacks) {
        var card = top(stack);
        var area = await this.chooseArea(p, this.battleAreas(p, card),
          "選擇「" + card.def.name_zh + "」出現的區域", false, true);
        if (area === null) area = this.battleAreas(p, card)[0];
        if (p.areas[area]) this.destroyBattle(p, area, p, "replace");
        p.areas[area] = stack;
        this.logMsg(p.idx, "的「" + card.def.name_zh + "」在區域 " + area + " 出現。");
        this.queueBattleAppear(p, card, false, "effect");
      }
    }, slot.card);
  };

  // Batch 5 BP02-012: while it is in area 8, a card that would go from your
  // strategy area to the discard may be stacked under it instead. The choice
  // is queued (destroy/start-phase paths are synchronous); the card is held
  // out of the discard until the choice resolves, before other queued
  // abilities that follow it.
  Game.prototype.sendStrategyToDiscard = function (p, leaving) {
    var card = leaving.card;
    var stack8 = p.areas[8];
    var freezer = stack8 && hasFx(top(stack8).def, "strategy_discard_stack_under_area8") ? top(stack8) : null;
    if (!freezer) {
      p.discard.push(card);
      this.onStrategyLeave(p, leaving);
      this.onStrategyToDiscard(p, card);
      return;
    }
    this.queueAbility(p, "「" + freezer.def.name_zh + "」疊牌", async () => {
      var yes = await this.chooseYesNo(p,
        "將「" + card.def.name_zh + "」改為疊在區域 8「" + freezer.def.name_zh + "」下方，而不是進入棄牌區？");
      var stack = p.areas[8];
      if (yes && stack && top(stack) === freezer) {
        stack.splice(stack.length - 1, 0, card);
        this.logMsg(p.idx, "將「" + card.def.name_zh + "」疊在「" + freezer.def.name_zh + "」下方。");
      } else {
        p.discard.push(card);
        this.onStrategyToDiscard(p, card);
      }
    }, freezer);
    this.onStrategyLeave(p, leaving);
  };

  Game.prototype.destroyStrategy = function (p, card, source = p, cause = "effect", sourceCard = null) {
    var slot = p.strategies.findIndex(s => s?.card === card);
    if (slot < 0) return false;
    if (this.isStrategyDestroyProtected(p, source, cause)) {
      this.logMsg(p.idx, "的戰略卡「" + card.def.name_zh + "」不受", source?.idx ?? this.opp(p).idx, "效果破壞。");
      return false;
    }
    var leaving = p.strategies[slot];
    p.strategies[slot] = null;
    this.logMsg(p.idx, "的「" + card.def.name_zh + "」被破壞。");
    this.sendStrategyToDiscard(p, leaving);
    return true;
  };

  Game.prototype.queueBaseDestruction = function () {
    for (let player of this.state.players) {
      for (let slot of player.strategies) {
        if (slot && hasFx(slot.card.def, "base")) {
          this.queueAbility(player, "「" + slot.card.def.name_zh + "」【據點】", () => this.destroyStrategy(player, slot.card), slot.card);
        }
      }
    }
  };

  Game.prototype.advanceMonster = function (p, steps, invasionCost = null, source = p) {
    var def = this.monsterDef(p);
    if (hasFx(def, "no_forward") || this.blockedEffectMovement(p, source)) return false;
    // Batch 7 BP05-012: does not advance by an opponent's effect.
    if (source !== p && hasFx(def, "no_advance_by_opp_effect")) return false;
    // Batch 4: BP04-081 forbids forward movement and invasion on your turn;
    // BP03-068 forbids invasion only.
    if (this.state.current === p.idx && p.strategies.some(slot => slot &&
        (hasFx(slot.card.def, "no_forward_or_invade_own_turn") ||
         (invasionCost && hasFx(slot.card.def, "no_invade_own_turn"))))) return false;
    var moved = false, basesQueued = false;
    for (var i = 0; i < steps; i++) {
      if (this.state.over) return moved;
      var area = p.monster.area;
      if (area >= 8) {
        var o = this.opp(p);
        var blocked = !!o.areas[8];
        if (!invasionCost || blocked) {
          var message = "的怪獸在區域 8，無法再前進";
          if (blocked) this.logMsg(p.idx, message + "（", o.idx, "區域 8 有交戰卡阻擋）。");
          else this.logMsg(p.idx, message + "（非進攻前進）。");
          break;
        }
        this.logMsg(p.idx, "的怪獸從區域 8 進攻！");
        this.endGame(p.idx, "advance");
        return true;
      }
      let reached = area + 1;
      p.monster.area = reached;
      moved = true;
      if (invasionCost) {
        p.invadedSteps = (p.invadedSteps || 0) + 1;
        if (i === 0) {
          let defender = this.opp(p);
          for (let battle of battleCards(defender)) {
            if (!hasFx(battle.def, "destroy_self_on_opp_invasion")) continue;
            this.queueAbility(defender, "「" + battle.def.name_zh + "」對手進攻", () => {
              var at = this.battleAreaOf(defender, battle);
              if (at) this.destroyBattle(defender, at, defender, "effect", battle);
            }, battle);
          }
        }
      }
      this.logMsg(p.idx, "的怪獸前進至區域 " + p.monster.area + "。");
      let crushed = this.destroyBattle(p, reached, p, "crush");
      if (reached === 8 && hasFx(def, "arrive_8_destroy_all")) {
        this.queueAbility(p, "「" + def.name_zh + "」抵達區域 8", () => {
          for (var a of AREAS) {
            this.destroyBattle(p, a);
            this.destroyBattle(this.opp(p), a, p, "effect", top(p.monster.stack));
          }
        }, def);
      }
      if (hasFx(def, "advance_mill1")) {
        this.queueAbility(p, "「" + def.name_zh + "」前進", () => this.mill(p, 1), def);
      }
      if (invasionCost) {
        if (reached >= 6 && !basesQueued) {
          this.queueBaseDestruction();
          basesQueued = true;
        }
        if (crushed && hasFx(def, "invasion_crush_opp_rage_minus2")) {
          this.queueAbility(p, "「" + def.name_zh + "」踩踏", () => this.lowerRage(this.opp(p), 2), def);
        }
        if (def.effects?.some(tag => tag.startsWith("advance_") && !["advance_mill1", "advance_icon1_as2"].includes(tag))) {
          this.queueAbility(p, "「" + def.name_zh + "」【進攻時】至區域 " + reached,
            () => this.onMonsterAdvanced(p, def, invasionCost, reached), def);
        }
      }
      this.queueCardEffects("monster-advanced", p, top(p.monster.stack), {
        from: area, to: reached, source: source, invasionCost: invasionCost, invasionStart: i === 0, crushed: crushed,
      });
    }
    return moved;
  };

  Game.prototype.onMonsterAdvanced = async function (p, def, invasionCost, reached) {
    var o = this.opp(p);
    // Batch 5 BP02-022: if the invasion cost was a blue battle card, appear
    // that exact card from the discard. Queued once per step; after it
    // appears the card is no longer in the discard, so icon-2 invasions do
    // not repeat it.
    if (hasFx(def, "advance_appear_blue_battle_cost") && invasionCost &&
        invasionCost.def.kind === "交戦" && rules.colorsOf(invasionCost.def).includes("青") &&
        p.discard.includes(invasionCost)) {
      await this.appearFrom(p, p.discard, c => c === invasionCost, 1, false);
    }
    if (hasFx(def, "advance_opp_discard_to_3")) await this.discardTo(o, 3, p);
    if (hasFx(def, "advance_at6_reveal_minus_zero") && reached === 6) {
      await this.resolveReveal(p, 5, [c => hasTrait(c.def, "-0.0")], "shuffle");
    }
    if (hasFx(def, "advance_reveal_weapon_colors")) {
      await this.resolveReveal(p, this.monsterGrade(o), [c =>
        c.def.kind === "交戦" && rules.colorsOf(c.def).some(color => color === "赤" || color === "青")], "discard");
    }
    if (hasFx(def, "advance_discard_to_token_crystal")) {
      var paid = await this.chooseCard(p, p.hand, "可以捨棄 1 張手牌使「結晶體」出現", true, true);
      if (paid) {
        this.discardHandCard(p, paid, p);
        await this.summonTokens(p, "BP02-T03", 1);
      }
    }
    if (hasFx(def, "advance_token_crystal")) await this.summonTokens(p, "BP02-T03", 1);
    if (hasFx(def, "advance_token_crystals3")) await this.summonTokens(p, "BP02-T03", 3);
    if (hasFx(def, "advance_stack_minus_zero_destroy_revive_kg")) {
      var stack = p.monster.stack;
      if (await this.stackFromDiscard(p, top(stack), 3, c => hasTrait(c.def, "-0.0"))) {
        await this.destroyChoice(p, o, Infinity, 3, "選擇 3 張對手交戰卡破壞", AREAS, { sourceCard: top(p.monster.stack) });
        this.mill(p, 3);
        await this.appearFrom(p, p.discard, c => hasTrait(c.def, "王者基多拉"), 3, true);
      }
    }
    if (hasFx(def, "advance_opp_discard2_if_rage2") && p.monster.rage >= 2) {
      await this.discardTo(o, 2, p);
    }
    if (hasFx(def, "advance_opp_rage_minus1")) {
      this.lowerRage(o, 1);
    }
    if (hasFx(def, "advance_destroy_le6_if_rage2") && p.monster.rage >= 2) {
      await this.destroyChoice(p, o, 6, 1, "選擇 1 張對手等級 6 以下的交戰卡破壞", AREAS, { sourceCard: top(p.monster.stack) });
    }
    if (hasFx(def, "advance_destroy3_le4")) {
      await this.destroyChoice(p, o, 4, 3, "選擇最多 3 張對手等級 4 以下的交戰卡破壞", AREAS, { sourceCard: top(p.monster.stack) });
    }
    if (hasFx(def, "advance_mill_destroy_le5")) {
      var milled = this.mill(p, 1);
      if (milled.length && milled[0].def.kind === "怪獣") {
        await this.destroyChoice(p, o, 5, 1, "磨到怪獸卡！選擇 1 張對手等級 5 以下的交戰卡破壞", AREAS, { sourceCard: top(p.monster.stack) });
      }
    }
    if (hasFx(def, "advance_rage_plus1_if_discarded") && invasionCost.def.kind === "怪獣") {
      this.gainRage(p, 1);
    }
    if (hasFx(def, "advance_evolve_one")) {
      await this.evolveChoice(p, 6);
    }
    if (hasFx(def, "advance_put_destroya_under_deck")) {
      var d = await this.chooseCard(p, p.discard.filter(function (c) {
        return c.def.kind === "交戦" && hasTrait(c.def, "戴斯特洛伊亞");
      }), "選擇 1 張《戴斯特洛伊亞》交戰卡置於牌庫底");
      if (d) {
        p.discard.splice(p.discard.indexOf(d), 1);
        p.deck.push(d);
        this.logMsg(p.idx, "將棄牌區的「" + d.def.name_zh + "」置於牌庫底。");
      }
    }
    if (hasFx(def, "advance_search_burst3")) {
      var t = await this.chooseCard(p, p.deck.filter(function (c) {
        return c.def.kind === "怪獣" && c.def.grade === 3 && hasNameJp(c.def, GODZILLA_2023) &&
          ((c.def.effects || []).some(function (tag) { return /^burst[1-4]$/.test(tag); }) ||
            (c.def.keywords || []).some(function (key) { return key.startsWith("強襲"); }));
      }), "選擇最多 1 張有【強襲】的等級Ⅲ「哥吉拉（2023）」", true);
      if (t) {
        p.deck.splice(p.deck.indexOf(t), 1);
        p.hand.push(t);
        this.logMsg(p.idx, "公開「" + t.def.name_zh + "」（" + t.num + "）並加入手牌。");
      }
      shuffle(p.deck);
    }
    if (hasFx(def, "advance_discard_destroy")) {
      var battles = p.hand.filter(function (c) { return c.def.kind === "交戦"; });
      var dc = await this.chooseCard(p, battles, "可捨棄 1 張交戰卡，破壞所有等級在其以下的對手交戰卡", true);
      if (dc) {
        this.discardHandCard(p, dc, p);
        for (var a = 1; a <= 8; a++) {
          var st = o.areas[a];
          if (st && this.battleGrade(o, a) <= dc.def.grade) this.destroyBattle(o, a, p, "effect", top(p.monster.stack));
        }
      }
    }
  };

  Game.prototype.destroyChoice = async function (actor, victim, maxGrade, maxCount, prompt, areas = AREAS, opts = {}) {
    if (maxCount <= 0) return;
    var options = [];
    for (var a of areas) {
      var st = victim.areas[a];
      if (!st) continue;
      var def = top(st).def;
      var grade = this.battleGrade(victim, a);
      if (grade > maxGrade) continue;
      if (opts.maxCP !== undefined && this.battleCP(victim, a) > opts.maxCP) continue;
      options.push({ area: a, grade: grade, num: top(st).num, name_zh: def.name_zh, image: def.image,
        label: "區域 " + a + "「" + def.name_zh + "」（等級 " + grade + "）" });
    }
    if (!options.length) { this.logMsg("沒有可破壞的目標。"); return; }
    var count = Math.min(maxCount, options.length);
    var min = opts.optional ? 0 : count;
    var defaults = options.slice(0, count).map(function (o) { return o.area; });
    var req = { kind: "destroy-targets", player: actor.idx, options: options, min: min, max: count, prompt: prompt };
    if (opts.sourceCard) Object.assign(req, this.sourceInfo(opts.sourceCard));
    var sel = await this.chooseOrDefault(req, { areas: defaults });
    var selected = Array.isArray(sel?.areas) ? [...new Set(sel.areas)] : [];
    if (selected.length < min || selected.length > count || selected.some(a => !options.some(o => o.area === a))) selected = defaults;
    for (var area of selected) this.destroyBattle(victim, area, actor, "effect", opts.sourceCard || null);
  };

  Game.prototype.evolveChoice = async function (p, maxGrade) {
    var area = await this.chooseArea(p, this.evolveOptions(p, maxGrade), "選擇 1 張有【進化】的交戰卡");
    if (area !== null) await this.doEvolve(p, area);
  };

  Game.prototype.doEvolve = async function (p, area, optional) {
    var stack = p.areas[area];
    var previous = stack && top(stack);
    var base = previous?.def;
    var spec = base && evolution(base);
    if (!spec) return false;
    var declined = false;
    var target = await this.withChoiceSource(previous, async () => {
      if (optional) {
        var req = { kind: "yes-no", player: p.idx, prompt: "要發動區域 " + area + "「" + base.name_zh + "」的【進化】嗎？" };
        if (!(await this.chooseOrDefault(req, { yes: false }))?.yes) { declined = true; return null; }
      }
      return this.chooseCard(p, p.deck.filter(c => {
        return c.def.kind === "交戦" && hasTrait(c.def, spec[0]) && c.def.grade <= spec[1] && this.battleAreas(p, c).includes(area);
      }), "選擇「" + base.name_zh + "」的進化目標");
    });
    if (declined) return false;
    if (target) p.deck.splice(p.deck.indexOf(target), 1);
    shuffle(p.deck);
    if (!target) return false;
    stack.push(target);
    this.breakBattlePair(p, previous);
    this.logMsg(p.idx, "公開「" + target.def.name_zh + "」（" + target.num + "），使區域 " + area + " 的「" + base.name_zh + "」進化。");
    this.queueBattleAppear(p, target, true);
    return true;
  };

  function syncRageImages(monster, pool) {
    var images = monster.rageImages ??= [];
    if (images.length > monster.rage) images.length = monster.rage;
    if (pool.length) {
      while (images.length < monster.rage) images.push(pool[Math.floor(artworkRandom() * pool.length)]);
    }
    return images;
  }

  Game.prototype.gainRage = function (p, n) {
    p.monster.rage += n;
    syncRageImages(p.monster, this.rageArtPool);
    this.logMsg(p.idx, "的怪獸怒氣 +" + n + "（現在 " + p.monster.rage + "）。");
    for (var i = 0; i < n; i++) {
      this.queueRageGain(p);
    }
  };

  Game.prototype.lowerRage = function (p, n, source = this.opp(p)) {
    var def = this.monsterDef(p), otherTurn = this.state.current !== p.idx;
    if (source !== p && otherTurn && p.monster.area >= 4 && hasFx(def, "protect_rage_opp_effect_awaken4")) return;
    var before = p.monster.rage;
    var floor = otherTurn && p.monster.area >= this.opp(p).monster.area &&
      hasFx(def, "rage_floor3_overwhelm_opp_turn") ? Math.min(3, before) : 0;
    p.monster.rage = Math.max(floor, before - n);
    var reduced = before - p.monster.rage;
    if (!reduced) return;
    syncRageImages(p.monster, this.rageArtPool);
    this.logMsg(p.idx, "的怪獸怒氣 -" + reduced + "。");
    // Batch 3: PR-020 gains rage when opponent rage reaches 0 on its owner's turn.
    if (before > 0 && p.monster.rage === 0) {
      var watcher = this.opp(p);
      if (this.state.current === watcher.idx && hasFx(this.monsterDef(watcher), "rage_plus2_when_opp_rage_zero_own_turn")) {
        this.queueAbility(watcher, "「" + this.monsterDef(watcher).name_zh + "」對手怒氣歸零", () => this.gainRage(watcher, 2), top(watcher.monster.stack));
      }
    }
    var counter = !otherTurn && p.strategies.find(slot => slot && hasFx(slot.card.def, "store_reduced_rage"));
    if (counter) {
      this.queueAbility(p, "「" + counter.card.def.name_zh + "」累積怒氣", () => this.storeReducedRage(p, reduced), counter.card);
    }
  };

  Game.prototype.storeReducedRage = async function (p, reduced) {
    var options = p.strategies.flatMap((slot, id) => slot && hasFx(slot.card.def, "store_reduced_rage") ?
      [{ id, num: slot.card.num, name_zh: slot.card.def.name_zh, image: slot.card.def.image,
        label: "戰略區 " + (id + 1) + "「" + slot.card.def.name_zh + "」 · 已累積 " + (slot.rageStored || 0) }] : []);
    if (!options.length) return;
    var selected = options[0];
    if (options.length > 1) {
      var req = { kind: "choose-option", player: p.idx, prompt: "選擇放置這次減少的怒氣卡的位置", options: options };
      var answer = await this.chooseOrDefault(req, selected);
      selected = options.find(option => option.id === answer?.id) || selected;
    }
    var slot = p.strategies[selected.id], o = this.opp(p);
    var before = slot.rageStored || 0;
    slot.rageStored = before + reduced;
    this.logMsg(p.idx, "的「" + slot.card.def.name_zh + "」累積至 " + slot.rageStored + " 張怒氣卡。");
    if (before < 15 && slot.rageStored >= 15) {
      for (var area of AREAS) this.destroyBattle(o, area, p, "effect", slot.card);
    }
    if (before < 22 && slot.rageStored >= 22) await this.discardTo(o, 0, p);
    if (before < 30 && slot.rageStored >= 30) this.endGame(p.idx, slot.card.def.name_zh);
  };

  Game.prototype.queueRageGain = function (p) {
    var o = this.opp(p);
    var def = this.monsterDef(p);
    var label = "「" + def.name_zh + "」怒氣增加";
    if (hasFx(def, "rage_gain_destroy_same_area_le6")) {
      this.queueAbility(p, label, () => {
        var stack = o.areas[p.monster.area];
        if (stack && this.battleGrade(o, p.monster.area) <= 6)
          this.destroyBattle(o, p.monster.area, p, "effect", top(p.monster.stack));
      }, def);
    }
    if (hasFx(def, "rage_gain_destroy_per_crystal")) {
      this.queueAbility(p, label, () => this.destroyChoice(p, o, 5, crystalCount(p), "依結晶體數量選擇對手等級 5 以下交戰卡", AREAS, { sourceCard: top(p.monster.stack) }), def);
    }
    if (hasFx(def, "rage_gain_token_crystals2")) {
      this.queueAbility(p, label, () => this.summonTokens(p, "BP02-T03", 2), def);
    }
    // BP01-003: mill 1, if monster destroy opp battle <= 6
    if (hasFx(this.monsterDef(p), "rage_gain_mill_destroy_le6")) {
      this.queueAbility(p, "「" + this.monsterDef(p).name_zh + "」怒氣增加", async () => {
        var milled = this.mill(p, 1);
        if (milled[0]?.def.kind === "怪獣") {
          await this.destroyChoice(p, o, 6, 1, "牌庫頂是怪獸卡。選擇 1 張對手等級 6 以下的交戰卡破壞", AREAS, { sourceCard: top(p.monster.stack) });
        }
      }, top(p.monster.stack));
    }
    if (hasFx(def, "rage_gain_destroy_same_col_all")) {
      this.queueAbility(p, label, () => {
        for (var area of COL[p.monster.area]) {
          if (o.areas[area]) this.destroyBattle(o, area, p, "effect", top(p.monster.stack));
        }
      }, def);
    }
    // Batch 3 rage-gain watchers
    if (this.state.current === p.idx) {
      for (let battle of battleCards(p)) {
        if (!hasFx(battle.def, "rage_gain_move_other_battle_own_turn")) continue;
        this.queueAbility(p, "「" + battle.def.name_zh + "」怒氣增加移動", async () => {
          var fromAreas = AREAS.filter(area => p.areas[area] && top(p.areas[area]) !== battle);
          var empty = AREAS.filter(area => area !== p.monster.area && !p.areas[area]);
          if (!fromAreas.length || !empty.length) return;
          var from = await this.chooseArea(p, fromAreas, "選擇要移動的其他交戰卡（可跳過）", true, false);
          if (from === null) return;
          var to = await this.chooseArea(p, empty, "選擇移動到的空區域", false, true);
          if (to !== null) this.moveBattle(p, from, to);
        }, battle);
      }
      if (hasFx(def, "rage_gain_opp_discard_to3_awaken6_strategy_own_turn") &&
          p.monster.area >= 6 && p.strategies.some(Boolean)) {
        this.queueAbility(p, label, () => {
          if (p.monster.area >= 6 && p.strategies.some(Boolean)) return this.discardTo(o, 3, p);
        }, def);
      }
    }
    if (hasFx(def, "rage_gain_mill2_once_per_turn") && p.rageGainMillTurn !== this.state.turn) {
      p.rageGainMillTurn = this.state.turn;
      this.queueAbility(p, label, () => this.mill(p, 2), def);
    }
    if (hasFx(def, "rage_gain_stack_ghidorah_from_discard")) {
      this.queueAbility(p, label, () =>
        this.stackFromDiscard(p, top(p.monster.stack), 1, c => c.def.kind === "怪獣" && hasTrait(c.def, "王者基多拉")), def);
    }
    for (let battle of battleCards(o)) {
      if (!hasFx(battle.def, "destroy_self_on_opp_rage_gain")) continue;
      this.queueAbility(o, "「" + battle.def.name_zh + "」對手怒氣增加", () => {
        var at = this.battleAreaOf(o, battle);
        if (at) this.destroyBattle(o, at, o, "effect", battle);
      }, battle);
    }
    // SD01-013 strategy trigger
    var triggers = p.strategies.filter(s => this.state.current === p.idx && s && hasFx(s.card.def, "strat_rage_trigger_destroy_le6"));
    for (var i = 0; i < triggers.length; i++) {
      let triggerCard = triggers[i].card;
      this.queueAbility(p, "「銀座毀滅」怒氣增加", () =>
        this.destroyChoice(p, o, 6, 1, "【銀座毀滅】選擇 1 張對手等級 6 以下的交戰卡破壞", AREAS, { sourceCard: triggerCard }), triggerCard);
    }
  };

  // ---- appear triggers ----
  Game.prototype.battleAreas = function (p, card) {
    var opp = this.opp(p), def = card?.def;
    var blockedColumn = hasFx(this.monsterDef(opp), "block_battle_same_col_with_crystals") &&
      opp.monster.area >= 4 && crystalCount(opp) >= 3;
    if (def && hasFx(def, "appear_requires_8_monsters_in_discard") &&
        this.discardMonsterCount(p) < 8) return [];
    return AREAS.filter(area => area !== p.monster.area &&
      (!blockedColumn || !sameColumn(area, opp.monster.area)) &&
      (!def || !hasFx(def, "appear_area8_only") || area === 8));
  };

  // Areas a hand battle card may legally be played to. BP03-051's reduced
  // grade only applies when stacking on a Little Godzilla battle card, so
  // when only the reduced grade qualifies, placements narrow to those stacks.
  Game.prototype.battlePlayAreas = function (p, card) {
    var areas = this.battleAreas(p, card);
    var oppArea = this.opp(p).monster.area;
    // Reduced/ignored grade that only applies when stacking narrows the
    // legal areas to the stacking targets when the normal grade is too high.
    if (hasFx(card.def, "stack_on_little_grade_minus2") && card.def.grade > oppArea)
      areas = areas.filter(a => p.areas[a] && hasTrait(top(p.areas[a]).def, "小哥吉拉"));
    if (hasFx(card.def, "stack_on_godzilla_or_minus00_grade_minus2") &&
        this.effectiveBattleGrade(card, p, { ignoreStackGrade: true }) > oppArea)
      areas = areas.filter(a => p.areas[a] &&
        (hasTrait(top(p.areas[a]).def, "哥吉拉") || hasTrait(top(p.areas[a]).def, "-0.0")));
    if (hasTrait(card.def, "小哥吉拉") &&
        battleCards(p).some(c => hasFx(c.def, "hand_little_stack_ignore_grade_on_this")) &&
        this.effectiveBattleGrade(card, p, { ignoreStackGrade: true }) > oppArea)
      areas = areas.filter(a => p.areas[a] &&
        hasFx(top(p.areas[a]).def, "hand_little_stack_ignore_grade_on_this"));
    return areas;
  };

  Game.prototype.battleAreaOf = function (p, card) {
    return AREAS.find(a => p.areas[a] && top(p.areas[a]) === card);
  };

  Game.prototype.breakBattlePair = function (p, card) {
    if (!card.pairedUid) return;
    var area = AREAS.find(a => p.areas[a] && top(p.areas[a]).uid === card.pairedUid);
    delete card.pairedUid;
    if (area) {
      delete top(p.areas[area]).pairedUid;
      this.destroyBattle(p, area);
    }
  };

  Game.prototype.moveBattle = function (p, from, to) {
    var card = top(p.areas[from]);
    // Batch 4 BP05-044 does not move.
    if (hasFx(card.def, "immobile")) return false;
    p.areas[to] = p.areas[from];
    p.areas[from] = null;
    this.logMsg(p.idx, "的「" + card.def.name_zh + "」移至區域 " + to + "。");
    if (card.pairedUid) this.destroyBattle(p, to);
    return true;
  };

  Game.prototype.appearFrom = async function (p, origin, predicate, count, optional = false, allowed = AREAS) {
    var entries = [];
    var available = allowed.slice();
    for (var i = 0; i < count; i++) {
      var cards = origin.filter(c => c.def.kind === "交戦" && predicate(c) && this.battleAreas(p, c).some(a => available.includes(a)));
      var card = await this.chooseCard(p, cards, "選擇要出現的交戰卡", optional);
      if (!card) break;
      var area = await this.chooseArea(p, this.battleAreas(p, card).filter(a => available.includes(a)), "選擇交戰卡出現的區域", false, true);
      entries.push({card, area});
      origin.splice(origin.indexOf(card), 1);
      available.splice(available.indexOf(area), 1);
    }
    var originName = origin === p.deck ? "deck" : origin === p.discard ? "discard" : origin === p.hand ? "hand" : "effect";
    for (var entry of entries) this.placeBattle(p, entry.card, entry.area, originName);
    return entries.length;
  };

  Game.prototype.summonTokens = async function (p, id, count, allowed = AREAS) {
    var def = this.cards[id];
    if (!def || !rules.isToken(def)) return [];
    var available = this.battleAreas(p, { def }).filter(a => allowed.includes(a));
    var zones = [];
    var total = Math.min(count, available.length);
    while (zones.length < total) {
      var area = total === available.length + zones.length ? available[0] :
        await this.chooseArea(p, available, "選擇「" + def.name_zh + "」衍生物出現的區域", false, true);
      zones.push(area);
      available.splice(available.indexOf(area), 1);
    }
    return zones.map(area => {
      var token = { uid: uid(), num: id, def: def };
      this.placeBattle(p, token, area, "token");
      return token;
    });
  };

  Game.prototype.placeBattle = function (p, card, area, origin = "effect") {
    this.destroyBattle(p, area, p, "replace");
    p.areas[area] = [card];
    this.logMsg(p.idx, "在區域 " + area + " 使「" + card.def.name_zh + "」出現。");
    this.queueBattleAppear(p, card, false, origin);
  };

  Game.prototype.queueBattleAppear = function (p, card, evolved, origin = evolved ? "evolution" : "effect") {
    if (hasFx(card.def, "appear_biollante_shuffle_opp_discard")) {
      this.queueAbility(p, "「" + card.def.name_zh + "」重洗對手棄牌", () => {
        if (p.discard.filter(c => hasTrait(c.def, "碧奧蘭蒂")).length < 2) return;
        var o = this.opp(p);
        if (!this.discardReturnBlocked(o, p, card)) o.deck.push(...o.discard.splice(0));
        shuffle(o.deck);
      }, card);
    }
    if (card.def.effects?.some(function (tag) {
      return tag.startsWith("appear_") && !["appear_when_opp_discards", "appear_requires_8_monsters_in_discard",
        "appear_area8_only", "appear_biollante_shuffle_opp_discard"].includes(tag);
    })) {
      this.queueAbility(p, "「" + card.def.name_zh + "」【出現時】", () => this.onBattleAppear(p, card, evolved), card);
    }
    this.queueCardEffects("battle-appeared", p, card, { area: this.battleAreaOf(p, card), evolved: evolved, origin: origin });
    if (this.state.current === p.idx) {
      let appearedArea = this.battleAreaOf(p, card);
      for (let slot of p.strategies) {
        if (!slot || !hasFx(slot.card.def, "strat_destroy_same_col_le6_on_own_battle_appear")) continue;
        let strategyCard = slot.card;
        this.queueAbility(p, "「" + strategyCard.def.name_zh + "」交戰卡出現", () => {
          var o = this.opp(p);
          for (var area of AREAS) {
            if (o.areas[area] && sameColumn(area, appearedArea) && this.battleGrade(o, area) <= 6)
              this.destroyBattle(o, area, p, "effect", strategyCard);
          }
        }, strategyCard);
      }
    }
    // Batch 7 BP05-024: when your Godzilla-trait battle card appears, look at
    // the top 3 of your deck, put any number back on top in any order, and
    // discard the rest.
    if (hasTrait(card.def, "哥吉拉")) {
      for (let watcher of battleCards(p)) {
        if (watcher === card || !hasFx(watcher.def, "scry3_on_own_godzilla_battle_appear")) continue;
        this.queueAbility(p, "「" + watcher.def.name_zh + "」《哥吉拉》交戰卡出現", async () => {
          if (!this.battleAreaOf(p, watcher)) return;
          var looked = p.deck.slice(0, 3);
          if (!looked.length) return;
          var chosen = [];
          var candidates = looked.slice();
          while (candidates.length) {
            var pick = await this.chooseCard(p, candidates,
              "選擇要放在牌庫頂的下一張（略過則其餘置入棄牌區）", true);
            if (!pick) break;
            chosen.push(pick);
            candidates = candidates.filter(c => c !== pick);
          }
          for (var c of looked) p.deck.splice(p.deck.indexOf(c), 1);
          p.deck.unshift(...chosen);
          p.discard.push(...candidates);
          this.logMsg(p.idx, "查看牌庫頂 " + looked.length + " 張，放回 " + chosen.length +
            " 張，其餘 " + candidates.length + " 張置入棄牌區。");
        }, watcher);
      }
    }
    // Batch 4: opponent-turn watchers for battle cards appearing from deck.
    if (origin === "deck" && this.state.current === p.idx) {
      var watcher = this.opp(p);
      if (hasFx(this.monsterDef(watcher), "opp_deck_appear_discard1_opp_turn")) {
        this.queueAbility(watcher, "「" + this.monsterDef(watcher).name_zh + "」對手從牌庫出現交戰卡",
          () => this.discardTo(p, p.hand.length - 1, watcher), top(watcher.monster.stack));
      }
      for (let battle of battleCards(watcher)) {
        if (!hasFx(battle.def, "opp_deck_appear_search1_if_area5_opp_turn") ||
            this.battleAreaOf(watcher, battle) !== 5) continue;
        this.queueAbility(watcher, "「" + battle.def.name_zh + "」對手從牌庫出現交戰卡", async () => {
          if (this.battleAreaOf(watcher, battle) !== 5) return;
          await this.searchDeckToHand(watcher, () => true, "從牌庫搜尋至多 1 張卡加入手牌", true);
        }, battle);
      }
    }
  };

  Game.prototype.onBattleAppear = async function (p, card, evolved) {
    var def = card.def, o = this.opp(p);
    var area = this.battleAreaOf(p, card);
    if (hasFx(def, "appear_opp_rage_minus1")) this.lowerRage(o, 1);
    if (hasFx(def, "appear_scry1") && p.deck.length) {
      var looked = p.deck[0];
      var req = { kind: "choose-option", player: p.idx, prompt: "牌庫頂：「" + looked.def.name_zh + "」",
        options: [{ id: "keep", label: "放回牌庫頂", num: looked.num, name_zh: looked.def.name_zh, image: looked.def.image },
          { id: "discard", label: "置入棄牌區", num: looked.num, name_zh: looked.def.name_zh, image: looked.def.image }] };
      if ((await this.chooseOrDefault(req, req.options[0]))?.id === "discard") {
        this.takeCard(p.deck, p.discard, looked);
        this.logMsg(p.idx, "將牌庫頂的「" + looked.def.name_zh + "」置入棄牌區。");
      }
    }
    if (hasFx(def, "appear_base_retreat_opp_20000") && hasBase(p) && this.monsterThreat(o) <= 20000 && o.monster.area > 1) {
      this.moveMonsterBack(o, o.monster.area - 1, p);
    }
    if (area && hasFx(def, "appear_token_tentacles2")) {
      await this.summonTokens(p, "BP02-T02", 2, AREAS.filter(a => adjacent(a, area)));
    }
    if (hasFx(def, "appear_token_earth_pair")) {
      var [token] = await this.summonTokens(p, "BP04-T01", 1, [3]);
      area = this.battleAreaOf(p, card);
      if (token && area) {
        card.pairedUid = token.uid;
        token.pairedUid = card.uid;
      } else if (token) {
        this.destroyBattle(p, 3);
      } else if (area) {
        this.destroyBattle(p, area);
      }
    }
    if (hasFx(def, "appear_opp_rage_minus1_if_rage2") && p.monster.rage >= 2) {
      this.lowerRage(o, 1);
    }
    if (hasFx(def, "appear_rage_minus1_if_area8") && top(p.areas[8] || []) === card && p.monster.area >= 4) {
      this.lowerRage(o, 1);
    }
    if (hasFx(def, "appear_opp_grade1_rage_minus1") && this.monsterGrade(o) === 1) {
      this.lowerRage(o, 1);
    }
    if (hasFx(def, "appear_draw1_if_evolved") && evolved) {
      this.logMsg(p.idx, "抽 " + this.drawCards(p, 1, card) + " 張牌。");
    }
    if (hasFx(def, "appear_draw2_discard2") || (hasFx(def, "appear_draw2_discard2_if_evolved") && evolved)) {
      this.logMsg(p.idx, "抽 " + this.drawCards(p, 2, card) + " 張牌。");
      await this.discardTo(p, p.hand.length - 2);
    }
    if (hasFx(def, "appear_mill3_overwhelm") && p.monster.area >= o.monster.area) this.mill(p, 3);
    if (hasFx(def, "appear_evolve_fetch_strategy") && evolved) {
      if (!this.canPlaceStrategy(p)) return;
      var s = await this.chooseCard(p, p.discard.filter(function (c) {
        return c.def.kind === "戦略" && hasNameJp(c.def, VS_DESTOROYAH);
      }), "選擇最多 1 張「哥吉拉VS戴斯特洛伊亞」戰略卡放置並發動", true);
      if (s) {
        p.discard.splice(p.discard.indexOf(s), 1);
        this.placeStrategy(p, s);
      }
    }
  };

  Game.prototype.queueMonsterAppear = function (p, card, origin = "effect") {
    if (!this.monsterAbilitiesLost(p) &&
        card.def.effects?.some(function (tag) { return tag.startsWith("appear_"); })) {
      this.queueAbility(p, "「" + card.def.name_zh + "」【出現時】", () => this.onMonsterAppear(p, card), card);
    }
    this.queueCardEffects("monster-appeared", p, card, { area: p.monster.area, origin: origin });
    if (this.state.current !== p.idx) return;
    // Batch 4 BP03-063: may appear from discard when your monster appears.
    if (p.monster.area >= 4) {
      for (let candidate of p.discard.filter(c =>
        hasFx(c.def, "appear_from_discard_on_own_monster_appear_awaken4_own_turn"))) {
        this.queueAbility(p, "「" + candidate.def.name_zh + "」從棄牌區出現", async () => {
          if (!p.discard.includes(candidate) || p.monster.area < 4) return;
          var area = await this.chooseArea(p, this.battleAreas(p, candidate),
            "選擇「" + candidate.def.name_zh + "」出現的區域（可跳過）", true, true);
          if (area !== null && p.discard.includes(candidate)) {
            p.discard.splice(p.discard.indexOf(candidate), 1);
            this.placeBattle(p, candidate, area, "discard");
          }
        }, candidate);
      }
    }
    // Batch 4 FC01-005: reveal top 5, take every Fes Godzilla, discard rest.
    for (let slot of p.strategies) {
      if (!slot || !hasFx(slot.card.def, "monster_appear_reveal5_take_fes_godzilla_own_turn")) continue;
      let strategyCard = slot.card;
      this.queueAbility(p, "「" + strategyCard.def.name_zh + "」怪獸出現", () => {
        if (!p.strategies.some(s => s?.card === strategyCard)) return;
        var revealed = p.deck.slice(0, 5);
        if (revealed.length) this.logMsg(p.idx, "公開牌庫頂：" +
          revealed.map(c => c.def.name_zh + "（" + c.num + "）").join("、") + "。");
        for (var c of revealed) {
          this.takeCard(p.deck, hasTrait(c.def, "祭典哥吉拉") ? p.hand : p.discard, c);
        }
      }, strategyCard);
    }
    for (let area of AREAS) {
      let battle = p.areas[area] && top(p.areas[area]);
      if (!battle || !hasFx(battle.def, "move_on_own_monster_appear")) continue;
      this.queueAbility(p, "區域 " + area + "「" + battle.def.name_zh + "」移動", async () => {
        var from = AREAS.find(function (a) { return p.areas[a] && top(p.areas[a]) === battle; });
        if (!from) return;
        var free = AREAS.filter(a => a !== p.monster.area && !p.areas[a]);
        var to = await this.chooseArea(p, free, "選擇「" + battle.def.name_zh + "」要移動到的空區域", true, true);
        if (to !== null) {
          this.moveBattle(p, from, to);
        }
      }, battle);
    }
  };

  Game.prototype.onMonsterAppear = async function (p, card) {
    var def = card.def, o = this.opp(p);
    if (hasFx(def, "appear_third_strategy_slot") && p.strategies.length < 3) p.strategies.push(null);
    if (hasFx(def, "appear_opp_advance1")) this.advanceMonster(o, 1, null, p);
    if (hasFx(def, "appear_opp_rage_minus1_if_4_battles") && battleCards(p).length >= 4) this.lowerRage(o, 1);
    if (hasFx(def, "appear_strategy1_destroy_le6") && p.strategies.some(slot => slot?.card.def.grade === 1)) {
      await this.destroyChoice(p, o, 6, 1, "選擇 1 張對手等級 6 以下的交戰卡破壞", AREAS, { sourceCard: top(p.monster.stack) });
    }
    if (hasFx(def, "appear_second_form_destroy_per_strategy") && p.monster.stack.slice(0, -1).some(c => hasTrait(c.def, "第二形態"))) {
      await this.destroyChoice(p, o, 6, p.strategies.filter(Boolean).length, "按戰略卡張數選擇對手等級 6 以下的交戰卡", AREAS, { sourceCard: top(p.monster.stack) });
    }
    if (hasFx(def, "appear_unknown_life_discard_strategy_advance") &&
        p.monster.stack.slice(0, -1).some(c => hasNameJp(c.def, "巨大不明生物"))) {
      var cost = await this.chooseCard(p, p.hand.filter(c => c.def.kind === "戦略"), "可以捨棄戰略卡使怪獸前進 1 區", true, true);
      if (cost) {
        this.takeCard(p.hand, p.discard, cost);
        this.advanceMonster(p, 1);
      }
    }
    if (hasFx(def, "appear_discard_strategy_reveal5")) {
      var cost = await this.chooseCard(p, p.hand.filter(c => c.def.kind === "戦略"), "可以捨棄戰略卡並公開牌庫頂 5 張", true, true);
      if (cost) {
        this.takeCard(p.hand, p.discard, cost);
        await this.resolveReveal(p, 5, [c => c.def.kind === "怪獣"], "discard");
      }
    }
    if (hasFx(def, "appear_reveal_red_blue_battle")) {
      await this.resolveReveal(p, this.monsterGrade(o), ["赤", "青"].map(color =>
        c => c.def.kind === "交戦" && rules.colorsOf(c.def).includes(color)), "discard");
    }
    if (hasFx(def, "appear_blue_destroy_le5") && battleColors(battleCards(p)).has("青")) {
      await this.destroyChoice(p, o, 5, 1, "選擇 1 張對手等級 5 以下交戰卡破壞", AREAS, { sourceCard: top(p.monster.stack) });
    }
    if (hasFx(def, "appear_destroy_area_adj_same_col_le6")) {
      await this.destroyAdjacent(p, o, 6, COL[p.monster.area], top(p.monster.stack));
    }
    if (hasFx(def, "appear_three_discard_colors_rage_minus1") && battleColors(p.discard).size >= 3) this.lowerRage(o, 1);
    if (hasFx(def, "appear_three_discard_colors_destroy_le5") && battleColors(p.discard).size >= 3) {
      await this.destroyChoice(p, o, 5, 1, "選擇 1 張對手等級 5 以下交戰卡破壞", AREAS, { sourceCard: top(p.monster.stack) });
    }
    if (hasFx(def, "appear_token_tentacle") || hasFx(def, "appear_token_tentacles_all")) {
      var neighbors = AREAS.filter(a => adjacent(a, p.monster.area));
      await this.summonTokens(p, "BP02-T02", hasFx(def, "appear_token_tentacle") ? 1 : neighbors.length, neighbors);
    }
    if (hasFx(def, "appear_token_crystals2")) await this.summonTokens(p, "BP02-T03", 2);
    if (hasFx(def, "appear_move_opp_battle_same_col")) {
      var from = await this.chooseArea(p, COL[p.monster.area].filter(a => o.areas[a]), "選擇要移動的對手交戰卡", false, false, o);
      if (from !== null) {
        var to = await this.chooseArea(p, AREAS.filter(a => a !== o.monster.area && !o.areas[a]),
          "選擇對手的空置區域", false, true, o);
        if (to !== null) this.moveBattle(o, from, to);
      }
    }
    if (hasFx(def, "appear_stack1_advance_opp_to5") && await this.stackFromDiscard(p, card, 1, c => c.def.kind === "怪獣")) {
      this.advanceMonster(o, 5 - o.monster.area, null, p);
    }
    if (hasFx(def, "appear_stack2_lower_opp_rage") && await this.stackFromDiscard(p, card, 2, c => c.def.kind === "怪獣")) {
      this.lowerRage(o, 1);
    }
    if (hasFx(def, "appear_opp_discard_to_4")) await this.discardTo(o, 4, p);
    if (hasFx(def, "appear_destroy_le4")) await this.destroyChoice(p, o, 4, 1, "選擇 1 張對手等級 4 以下的交戰卡破壞", AREAS, { sourceCard: top(p.monster.stack) });
    if (hasFx(def, "appear_destroy_same_col")) {
      for (var a = 1; a <= 8; a++) {
        var st = o.areas[a];
        if (st && sameColumn(a, p.monster.area)) this.destroyBattle(o, a, p, "effect", top(p.monster.stack));
      }
    }
    if (hasFx(def, "appear_destroy_all_le3")) {
      for (var a = 1; a <= 8; a++) {
        var s1 = p.areas[a], s2 = o.areas[a];
        if (s1 && this.battleGrade(p, a) <= 3) this.destroyBattle(p, a);
        if (s2 && this.battleGrade(o, a) <= 3) this.destroyBattle(o, a, p, "effect", top(p.monster.stack));
      }
    }
    if (hasFx(def, "appear_reveal_top")) {
      if (p.deck.length) {
        var c = p.deck.shift();
        if (c.def.kind === "怪獣") { p.hand.push(c); this.logMsg(p.idx, "公開牌庫頂是怪獸卡「" + c.def.name_zh + "」，加入手牌。"); }
        else { p.discard.push(c); this.logMsg(p.idx, "公開牌庫頂「" + c.def.name_zh + "」，置入棄牌區。"); }
      }
    }
    if (hasFx(def, "appear_search_red_godzilla")) {
      var revealed = p.deck.slice(0, p.monster.area);
      if (revealed.length) this.logMsg(p.idx, "公開牌庫頂：" + revealed.map(c => c.def.name_zh + "（" + c.num + "）").join("、") + "。");
      var pick = await this.chooseCard(p, revealed.filter(function (c) {
        return c.def.kind === "怪獣" && hasTrait(c.def, "哥吉拉") && (c.def.colors || [c.def.color]).includes("赤");
      }), "選擇 1 張已公開的紅色《哥吉拉》怪獸卡加入手牌");
      if (pick) {
        p.deck.splice(p.deck.indexOf(pick), 1);
        p.hand.push(pick);
        this.logMsg(p.idx, "從牌庫頂找到「" + pick.def.name_zh + "」加入手牌。");
      }
      shuffle(p.deck);
    }
    if (hasFx(def, "appear_mill_area")) this.mill(p, p.monster.area);
    if (hasFx(def, "appear_mill3")) this.mill(p, 3);
    if (hasFx(def, "appear_mill_destroy_by_grade")) {
      var milled = this.mill(p, 1);
      if (milled.length) {
        var budget = milled[0].def.grade, options = [];
        for (var a2 = 1; a2 <= 8; a2++) {
          var st2 = o.areas[a2];
          if (!st2) continue;
          var grade = this.battleGrade(o, a2);
          if (grade <= budget) options.push({ area: a2, grade: grade, num: top(st2).num, name_zh: top(st2).def.name_zh,
            image: top(st2).def.image, label: "區域 " + a2 + "「" + top(st2).def.name_zh + "」（等級 " + grade + "）" });
        }
        if (options.length) {
          var req = { kind: "destroy-by-grade", player: p.idx, options: options, budget: budget, prompt: "選擇要破壞的對手交戰卡（等級合計不超過 " + budget + "）" };
          var sel = await this.chooseOrDefault(req, { areas: [] });
          var chosen = Array.isArray(sel?.areas) ? options.filter(function (o) { return sel.areas.includes(o.area); }) : [];
          if (chosen.reduce(function (sum, o) { return sum + o.grade; }, 0) <= budget) {
            for (var target of chosen) this.destroyBattle(o, target.area, p, "effect", top(p.monster.stack));
          }
        }
      }
    }
    if (hasFx(def, "appear_stack_same")) {
      var same = p.discard.filter(function (c) { return sameNameJp(c.def, def); });
      same.forEach(function (c) {
        p.discard.splice(p.discard.indexOf(c), 1);
        p.monster.stack.splice(p.monster.stack.indexOf(card), 0, c);
      });
      if (same.length) this.logMsg(p.idx, "將棄牌區 " + same.length + " 張「" + def.name_zh + "」疊於怪獸下方。");
    }
    if (hasFx(def, "appear_under3_choice") && p.monster.stack.length - 1 >= 3) {
      var req2 = {
        kind: "choose-option", player: p.idx,
        options: [
          { id: "destroy3", label: "破壞 3 張對手等級 5 以下的交戰卡", num: card.num, name_zh: card.def.name_zh, image: card.def.image },
          { id: "discard3", label: "對手將手牌捨棄至剩下 3 張", num: card.num, name_zh: card.def.name_zh, image: card.def.image },
          { id: "mill3", label: "將你的牌庫頂 3 張置入棄牌區", num: card.num, name_zh: card.def.name_zh, image: card.def.image },
        ],
        prompt: "【王者基多拉(1991)】選擇 1 項執行",
      };
      var sel2 = await this.choose(req2);
      if (sel2.id === "destroy3") await this.destroyChoice(p, o, 5, 3, "選擇最多 3 張對手等級 5 以下的交戰卡破壞", AREAS, { sourceCard: top(p.monster.stack) });
      else if (sel2.id === "discard3") await this.discardTo(o, 3, p);
      else this.mill(p, 3);
    }
    if (hasFx(def, "appear_revive_evolve2") || hasFx(def, "appear_revive_evolve_all_adjacent")) {
      var limit = hasFx(def, "appear_revive_evolve2") ? 2 : 3;
      await this.appearFrom(p, p.discard, c => c.def.grade <= 4 && evolution(c.def), limit, false,
        AREAS.filter(area => adjacent(area, p.monster.area)));
    }
    if (hasFx(def, "appear_return_vs_strategy")) {
      var vs = await this.chooseCard(p, p.discard.filter(function (c) {
        return c.def.kind === "戦略" && hasNameJp(c.def, VS_DESTOROYAH);
      }), "選擇 1 張「哥吉拉VS戴斯特洛伊亞」返回手牌");
      if (vs) {
        this.returnDiscardToHand(p, vs);
        this.logMsg(p.idx, "將棄牌區的「" + vs.def.name_zh + "」返回手牌。");
      }
    }
    if (hasFx(def, "appear_discard_strategy_rage_minus1")) {
      var strats = p.hand.filter(function (c) { return c.def.kind === "戦略"; });
      var dc = await this.chooseCard(p, strats, "可捨棄 1 張戰略卡，使對手怒氣減少 1", true, true);
      if (dc) {
        this.discardHandCard(p, dc, p);
        this.lowerRage(o, 1);
      }
    }
  };

  Game.prototype.placeStrategy = function (p, card) {
    if (!this.canPlaceStrategy(p)) return false;
    var slot = p.strategies.findIndex(function (s) { return !s; });
    p.strategies[slot] = { card: card, placedTurn: this.state.turn };
    this.logMsg(p.idx, "放置「" + card.def.name_zh + "」。");
    if ((card.def.effects || []).some(function (fx) {
      return fx.startsWith("strat_") && !fx.startsWith("strat_repel_bonus_") &&
        !["strat_rage_trigger_destroy_le6", "strat_destroy_same_col_le6_on_own_battle_appear"].includes(fx);
    })) this.queueAbility(p, "發動「" + card.def.name_zh + "」", () => this.resolveStrategy(p, card), card);
    this.queueCardEffects("strategy-placed", p, card, { slot: slot });
  };

  Game.prototype.destroyAdjacent = async function (p, o, maxGrade, allowed = AREAS, sourceCard = null) {
    var req = { kind: "choose-area", player: p.idx, prompt: "指定要破壞交戰卡的對手區域（包含相鄰區域）" };
    if (sourceCard) Object.assign(req, this.sourceInfo(sourceCard));
    if (allowed !== AREAS) req.options = allowed.map(a => {
      var card = o.areas[a] && top(o.areas[a]);
      return { area: a, grade: this.battleGrade(o, a) || 0, num: card ? card.num : null,
        name_zh: card ? card.def.name_zh : null, image: card ? card.def.image : null, label: "區域 " + a };
    });
    var sel = await this.chooseOrDefault(req, { area: allowed[0] });
    var target = allowed.includes(sel?.area) ? sel.area : allowed[0];
    for (var area of AREAS) {
      var stack = o.areas[area];
      if (stack && (area === target || adjacent(area, target)) && this.battleGrade(o, area) <= maxGrade)
        this.destroyBattle(o, area, p, "effect", sourceCard);
    }
  };

  Game.prototype.resolveStrategy = async function (p, card) {
    var def = card.def, o = this.opp(p);
    // Batch 4 BP03-068: grade III+ monster in area 3 moves vertically to 8;
    // own battles in areas 4-7 are not destroyed by this movement.
    if (hasFx(def, "strat_move_monster_area3_to8") &&
        p.monster.area === 3 && this.monsterGrade(p) >= 3) {
      this.destroyBattle(p, 8, p, "crush");
      p.monster.area = 8;
      this.logMsg(p.idx, "的怪獸從區域 3 縱向移動至區域 8。");
    }
    if (hasFx(def, "strat_draw2")) this.logMsg(p.idx, "抽 " + this.drawCards(p, 2, card) + " 張牌。");
    if (hasFx(def, "strat_token_train") && p.discard.filter(c => c.def.kind === "戦略").length >= 5) {
      await this.summonTokens(p, "BP02-T01", 7, AREAS.filter(a => a !== p.monster.area && !p.areas[a])); // rule 4.4.7
    }
    if (hasFx(def, "strat_destroy_area68") || hasFx(def, "strat_destroy_up_to_own_area")) {
      var range = hasFx(def, "strat_destroy_area68") ? [6, 7, 8] : AREAS.filter(a => a <= p.monster.area);
      for (var area of range) this.destroyBattle(o, area, p, "effect", card);
    }
    if (hasFx(def, "strat_destroy_same_col")) {
      for (var area of COL[p.monster.area]) this.destroyBattle(o, area, p, "effect", card);
    }
    if (hasFx(def, "strat_opp_discard_to_2")) await this.discardTo(o, 2, p);
    if (hasFx(def, "strat_search_godzilla_battle") && p.monster.rage >= 2) {
      await this.appearFrom(p, p.deck, c => hasNameJp(c.def, GODZILLA_2023), 1, true);
      shuffle(p.deck);
    }
    if (hasFx(def, "strat_evolve_one")) await this.evolveChoice(p);
    // Batch 3: BP03-074 appears grade+1 shared-trait monster without rage gain.
    // Review ruling (batch 3): with a 【君臨】 monster in play this strategy
    // may still be placed and activated; the monster simply does not appear
    // (no rule forbids playing a card whose effect cannot be carried out).
    if (hasFx(def, "strat_appear_next_grade_shared_trait") && this.monsterGrade(p) <= 3) {
      var current = this.monsterDef(p);
      var next = p.monsterDeck.find(c => c.def.grade === this.monsterGrade(p) + 1 &&
        !rules.hasReign(current) && c.def.traits.some(t => hasTrait(current, t)));
      if (next) {
        p.monsterDeck.splice(p.monsterDeck.indexOf(next), 1);
        p.monster.stack.push(next);
        this.logMsg(p.idx, "使「" + next.def.name_zh + "」從怪獸牌組出現（怒氣不增加）。");
        this.queueMonsterAppear(p, next, "monster-deck");
      }
    }
    if (hasFx(def, "strat_destroy_area_adj")) await this.destroyAdjacent(p, o, Infinity, AREAS, card);
    if (hasFx(def, "strat_destroy_area_adj_le5")) await this.destroyAdjacent(p, o, 5, AREAS, card);
    if (hasFx(def, "strat_opp_advance1")) this.advanceMonster(o, 1, null, p);
    if (hasFx(def, "strat_destroy_area15")) {
      for (var a = 1; a <= 5; a++) this.destroyBattle(o, a, p, "effect", card);
    }
    if (hasFx(def, "strat_repel_opp_if_rage_le2") && o.monster.rage <= 2) this.retreatMonster(o, p);
    if (hasFx(def, "strat_destroy_choice")) {
      var modes = [{ id: "le4", label: "破壞 1 張對手等級 4 以下的交戰卡" }];
      if (AREAS.filter(function (a) { return p.areas[a]; }).length >= 4) {
        modes.push({ id: "area", label: "指定 1 區，破壞該區及鄰接區的對手交戰卡" });
      }
      modes.forEach(function (m) { m.num = card.num; m.name_zh = card.def.name_zh; m.image = card.def.image; });
      var req = { kind: "choose-option", player: p.idx, options: modes, prompt: "【哥吉拉大戰蝶龍】選擇 1 項" };
      var sel = modes.length > 1 ? await this.chooseOrDefault(req, modes[0]) : modes[0];
      if (modes.length > 1 && sel?.id === "area") await this.destroyAdjacent(p, o, Infinity, AREAS, card);
      else await this.destroyChoice(p, o, 4, 1, "選擇 1 張對手等級 4 以下的交戰卡破壞", AREAS, { sourceCard: card });
    }
    if (hasFx(def, "strat_destroy_choice3")) {
      var choices = [{ id: "le4x3", label: "破壞 3 張對手等級 4 以下的交戰卡" }];
      if (p.monster.area >= 6) choices.push({ id: "le6x2", label: "【覺醒6】破壞 2 張對手等級 6 以下的交戰卡" });
      if (p.monster.area >= 8) choices.push({ id: "any1", label: "【覺醒8】破壞 1 張對手交戰卡" });
      choices.forEach(function (m) { m.num = card.num; m.name_zh = card.def.name_zh; m.image = card.def.image; });
      var req4 = { kind: "choose-option", player: p.idx, options: choices, prompt: "【哥吉拉VS王者基多拉】選擇 1 項" };
      var sel4 = choices.length > 1 ? await this.chooseOrDefault(req4, choices[0]) : choices[0];
      if (sel4?.id === "any1" && p.monster.area >= 8) await this.destroyChoice(p, o, Infinity, 1, "選擇 1 張對手交戰卡破壞", AREAS, { sourceCard: card });
      else if (sel4?.id === "le6x2" && p.monster.area >= 6) await this.destroyChoice(p, o, 6, 2, "選擇 2 張對手等級 6 以下的交戰卡破壞", AREAS, { sourceCard: card });
      else await this.destroyChoice(p, o, 4, 3, "選擇 3 張對手等級 4 以下的交戰卡破壞", AREAS, { sourceCard: card });
    }
    if (hasFx(def, "strat_destroy3_revive")) {
      var mine = AREAS.filter(function (a) { return p.areas[a]; });
      var gradeAt = a => this.battleGrade(p, a);
      var victims = [];
      while (mine.length && victims.length < 3) {
        var lowest = Math.min(...mine.map(gradeAt));
        var options = mine.filter(function (a) { return gradeAt(a) === lowest; });
        var victim = options.length === 1 ? options[0] : await this.chooseArea(p, options, "選擇下一張要破壞的交戰卡");
        victims.push(victim);
        mine.splice(mine.indexOf(victim), 1);
      }
      var destroyed = victims.filter(a => this.destroyBattle(p, a)).length;
      if (destroyed === 3) {
        var battles = p.discard.filter(c => c.def.kind === "交戦" && this.battleAreas(p, c).length);
        var highest = Math.max(...battles.map(function (c) { return c.def.grade; }));
        await this.appearFrom(p, p.discard, c => c.def.grade === highest, 1);
      }
    }
    if (hasFx(def, "strat_destroy_leftmost_rightmost_if_3")) {
      var occupied = AREAS.filter(a => o.areas[a]);
      if (occupied.length >= 3) {
        // Viewer (p) left-to-right order of opponent area groups.
        var groups = [[5, 6], [4, 7], [3, 8], [2], [1]];
        var occupiedGroups = groups.map(g => g.filter(a => o.areas[a])).filter(g => g.length);
        var picks = [];
        for (var group of [occupiedGroups[0], occupiedGroups[occupiedGroups.length - 1]]) {
          if (!group) continue;
          var pick = group.length === 1 ? group[0] :
            await this.chooseArea(p, group, "選擇要破壞的對手交戰卡（最左／最右）", false, false, o);
          if (pick !== null && !picks.includes(pick)) picks.push(pick);
        }
        for (var targetArea of picks) this.destroyBattle(o, targetArea, p, "effect", card);
      }
    }
    if (hasFx(def, "strat_destroy_same_col_rage_if_2")) {
      var destroyedCount = 0;
      for (var colArea of COL[p.monster.area]) {
        if (o.areas[colArea] && this.destroyBattle(o, colArea, p, "effect", card)) destroyedCount++;
      }
      if (destroyedCount === 2) this.gainRage(p, 1);
    }
    if (hasFx(def, "strat_keep1_destroy_rest")) {
      if (this.monsterGrade(p) >= 3) {
        var keepMe = await this.chooseKeepOne(p, "選擇 1 張要留在場上的交戰卡");
        var keepOpp = await this.chooseKeepOne(o, "選擇 1 張要留在場上的交戰卡");
        for (var ar of AREAS) {
          if (ar !== keepMe) this.destroyBattle(p, ar);
          if (ar !== keepOpp) this.destroyBattle(o, ar, p, "effect", card);
        }
      }
      if (p.monster.rage >= 3) await this.discardTo(o, 2, p);
    }
  };

  Game.prototype.chooseKeepOne = function (p, prompt) {
    return this.chooseArea(p, AREAS.filter(function (area) { return p.areas[area]; }), prompt);
  };

  function handView(c) {
    return { uid: c.uid, num: c.num, name_zh: c.def.name_zh, name_jp: c.def.name_jp, kind: c.def.kind_zh, grade: c.def.grade, advance_icon: c.def.advance_icon, threat: c.def.threat, counter_power: c.def.counter_power, color_zh: c.def.color_zh, text_zh: c.def.text_zh, text_jp: c.def.text_jp, image: c.def.image };
  }

  // ---- player-facing actions (main phase) ----
  Game.prototype.requireMain = function (p) {
    if (this.state.over) throw new Error("對戰已結束");
    if (this.resolving) throw new Error("請先完成卡片效果的結算");
    if (this.state.phase !== "main") throw new Error("現在不是主要階段");
    if (this.state.current !== p.idx) throw new Error("不是你的回合");
  };

  Game.prototype.playBattle = async function (p, uid, area) {
    this.requireMain(p);
    var card = p.hand[this.findInHand(p, uid)];
    if (!card) throw new Error("手牌中沒有這張卡");
    if (card.def.kind !== "交戦") throw new Error("這不是交戰卡");
    if (!this.battleAreas(p, card).includes(area)) throw new Error("此卡不符合該區域的出現條件");
    if (!this.canPlayBattle(p, card) || !this.battlePlayAreas(p, card).includes(area)) {
      throw new Error("等級 " + this.effectiveBattleGrade(card, p) + " 超過對手怪獸所在區域 " + this.opp(p).monster.area);
    }
    // Batch 7 discard-cost grade reduction: mandatory when the reduction is
    // needed to play, optional otherwise. The cost is paid before appearing.
    var costSpec = this.playDiscardCostSpec(card, p);
    if (costSpec && costSpec.candidates.length) {
      var needed = this.effectiveBattleGrade(card, p, { ignoreDiscardCost: true }) > this.opp(p).monster.area;
      var paid = await this.withChoiceSource(card, () =>
        this.chooseCard(p, costSpec.candidates, costSpec.prompt, !needed, true));
      if (paid) this.discardHandCard(p, paid, p);
      else if (needed) throw new Error("需要捨棄指定的手牌才能以減免等級出現");
    }
    this.removeFromHand(p, uid);
    // Stacking plays keep the whole stack underneath instead of replacing it
    // (Batch 6 BP03-051; Batch 7 BP05-031 Little on Baby, BP05-048 on a
    // Godzilla / -0.0 battle card).
    var destTop = p.areas[area] && top(p.areas[area]);
    var stacking = destTop && (
      (hasFx(card.def, "stack_on_little_grade_minus2") && hasTrait(destTop.def, "小哥吉拉")) ||
      (hasFx(card.def, "stack_on_godzilla_or_minus00_grade_minus2") &&
        (hasTrait(destTop.def, "哥吉拉") || hasTrait(destTop.def, "-0.0"))) ||
      (hasTrait(card.def, "小哥吉拉") && hasFx(destTop.def, "hand_little_stack_ignore_grade_on_this")));
    if (stacking) {
      p.areas[area].push(card);
      this.logMsg(p.idx, "將「" + card.def.name_zh + "」疊在區域 " + area + " 的交戰卡上出現。");
      this.queueBattleAppear(p, card, false, "hand");
    } else {
      this.placeBattle(p, card, area, "hand");
    }
    await this.resolveAbilities();
    return true;
  };

  Game.prototype.playStrategy = async function (p, uid) {
    this.requireMain(p);
    var card = p.hand[this.findInHand(p, uid)];
    if (!card) throw new Error("手牌中沒有這張卡");
    if (card.def.kind !== "戦略") throw new Error("這不是戰略卡");
    if (!this.canPlayStrategy(p, card)) throw new Error("此卡不符合戰略卡的等級或放置條件");
    this.removeFromHand(p, uid);
    this.placeStrategy(p, card);
    await this.resolveAbilities();
    return true;
  };

  Game.prototype.discardMonsterForRage = async function (p, uid) {
    this.requireMain(p);
    var card = p.hand[this.findInHand(p, uid)];
    if (!card) throw new Error("手牌中沒有這張卡");
    if (card.def.kind !== "怪獣") throw new Error("只有怪獸卡能捨棄獲得怒氣");
    // Review ruling (batch 2): discarding a monster card for rage is still
    // a hand discard for discard watchers (source = self).
    this.discardHandCard(p, card, p);
    this.logMsg(p.idx, "捨棄怪獸卡「" + card.def.name_zh + "」獲得怒氣。");
    this.gainRage(p, 1);
    await this.resolveAbilities();
    return true;
  };

  Game.prototype.playMonster = async function (p, uid) {
    this.requireMain(p);
    if (p.monsterPlayed) throw new Error("本回合已出現過怪獸卡");
    var card = p.hand[this.findInHand(p, uid)];
    if (!card) throw new Error("手牌中沒有這張卡");
    if (card.def.kind !== "怪獣") throw new Error("這不是怪獸卡");
    var mode = this.monsterPlayMode(p, card);
    if (!mode) throw new Error("怪獸卡需符合等級及共同特徵，或符合【強襲】的出現條件");
    if (mode === "biollante") {
      var cost = await this.withChoiceSource(card, () =>
        this.chooseCard(p, p.monsterDeck.filter(c => c.def.grade === 3), "將等級Ⅲ怪獸牌組卡疊於目前怪獸下方"));
      p.monsterDeck.splice(p.monsterDeck.indexOf(cost), 1);
      p.monster.stack.splice(p.monster.stack.length - 1, 0, cost);
    }
    this.removeFromHand(p, uid);
    p.monsterPlayed = true;
    p.monster.stack.push(card);
    if (mode === "burst") card.burstDiscard = true;
    this.logMsg(p.idx, "使「" + card.def.name_zh + "」" + (mode === "burst" ? "以【強襲】" : "") + "成為新的進攻怪獸。");
    this.gainRage(p, 1);
    this.queueMonsterAppear(p, card, "hand");
    await this.resolveAbilities();
    return true;
  };

  Game.prototype.doAdvance = async function (p, uid) {
    this.requireMain(p);
    if (p.advanced) throw new Error("本回合已進攻過");
    if (!this.canAdvance(p)) throw new Error("目前的怪獸不能進攻");
    var fromDeck = uid === null;
    if (fromDeck && !this.canAdvanceFromDeck(p)) throw new Error("目前不能從牌庫頂支付進攻費用");
    if (!fromDeck) {
      var costCard = p.hand.find(c => c.uid === uid);
      if (costCard && costCard.def.advance_icon === 1 && hasFx(this.monsterDef(this.opp(p)), "block_opp_invasion_icon1"))
        throw new Error("對手怪獸的效果：不能捨棄進攻圖示 1 的卡進攻");
    }
    var card = fromDeck ? p.deck.shift() : this.removeFromHand(p, uid);
    if (!card) throw new Error("手牌中沒有這張卡");
    p.advanced = true;
    // Review ruling (batch 2, Q510): discarding a hand card as the invasion
    // cost still triggers "when you discard a battle card from hand"
    // watchers, so route it through discardHandCard (source = self, so
    // opponent-effect discard triggers do not fire). Deck-top cost is not
    // a hand discard.
    if (fromDeck) p.discard.push(card);
    else { p.hand.push(card); this.discardHandCard(p, card, p); }
    this.logMsg(p.idx, "從" + (fromDeck ? "牌庫頂" : "手牌") + "捨棄「" + card.def.name_zh + "」發動進攻（進攻圖示 " + card.def.advance_icon + "）。");
    var steps = hasFx(this.monsterDef(p), "advance_icon1_as2") && card.def.advance_icon === 1 ? 2 : card.def.advance_icon;
    var moved = this.advanceMonster(p, steps, card);
    if (moved && !this.state.over) {
      for (let battle of battleCards(p)) {
        if (hasFx(battle.def, "own_invasion_stack_monster_reset_opp_rage")) {
          this.queueAbility(p, "「" + battle.def.name_zh + "」我方進攻", async () => {
            var area = this.battleAreaOf(p, battle);
            if (area && !p.areas[area].slice(0, -1).some(c => c.def.kind === "怪獣") &&
                await this.stackFromDiscard(p, battle, 1, c => c.def.kind === "怪獣")) this.lowerRage(this.opp(p), Infinity);
          }, battle);
        }
        // Batch 3: BP01-020 pays 1 rage in area 8 to search an assault monster.
        if (hasFx(battle.def, "invasion_pay_rage_search_assault_monster_area8") &&
            this.battleAreaOf(p, battle) === 8 && p.monster.rage > 0) {
          this.queueAbility(p, "「" + battle.def.name_zh + "」我方進攻", async () => {
            if (this.battleAreaOf(p, battle) !== 8 || p.monster.rage <= 0) return;
            var req = { kind: "yes-no", player: p.idx, prompt: "要使怪獸怒氣減少 1，從牌庫搜尋【強襲】怪獸卡加入手牌嗎？" };
            if (!(await this.chooseOrDefault(req, { yes: false }))?.yes) return;
            if (p.monster.rage <= 0) return;
            this.lowerRage(p, 1, p);
            await this.searchDeckToHand(p, c => c.def.kind === "怪獣" &&
              (c.def.keywords || []).some(k => k.startsWith("強襲")), "從牌庫選最多 1 張【強襲】怪獸卡加入手牌", true);
          }, battle);
        }
        // Batch 5 BP03-042: on your invasion, if this is in area 8, stack it
        // under your battle card with both 進化 and 《モスラ》 to evolve that
        // card. Review ruling (batch 5, rule 10.5.4 + Q398): the
        // "～することで" cost is optional; declining leaves it in area 8.
        // Queued once per invasion, so icon-2 invasions cannot evolve twice
        // (Q466); after stacking it is no longer the area-8 top card anyway.
        if (hasFx(battle.def, "invasion_stack_under_evolution_mothra_evolve_area8") &&
            this.battleAreaOf(p, battle) === 8) {
          this.queueAbility(p, "「" + battle.def.name_zh + "」我方進攻", async () => {
            if (this.battleAreaOf(p, battle) !== 8) return;
            var targets = AREAS.filter(a => a !== 8 && p.areas[a] &&
              (top(p.areas[a]).def.keywords || []).some(k => k.startsWith("進化")) &&
              hasTrait(top(p.areas[a]).def, "摩斯拉"));
            if (!targets.length) return;
            if (!(await this.chooseYesNo(p,
              "要將「" + battle.def.name_zh + "」疊在持有【進化】的《摩斯拉》交戰卡下方，使其進化嗎？"))) return;
            if (this.battleAreaOf(p, battle) !== 8) return;
            var dest = targets.length === 1 ? targets[0] :
              await this.chooseArea(p, targets, "選擇要進化的《摩斯拉》交戰卡區域", false, true);
            if (dest === null || !p.areas[dest]) return;
            var ownStack = p.areas[8];
            p.areas[8] = null;
            var destStack = p.areas[dest];
            destStack.splice(destStack.length - 1, 0, ...ownStack);
            this.logMsg(p.idx, "將「" + battle.def.name_zh + "」疊在區域 " + dest + " 的交戰卡下方，使其進化。");
            await this.doEvolve(p, dest, false);
          }, battle);
        }
        // Batch 3: BP04-050 chooses draw/discard or discard to lower opponent rage.
        if (hasFx(battle.def, "invasion_choice_draw_discard_or_rage_area8") &&
            this.battleAreaOf(p, battle) === 8) {
          this.queueAbility(p, "「" + battle.def.name_zh + "」我方進攻", async () => {
            if (this.battleAreaOf(p, battle) !== 8) return;
            var options = [{ id: "draw", label: "抽 1 張牌，然後捨棄 1 張手牌" }];
            if (p.hand.length) options.push({ id: "rage", label: "捨棄 1 張手牌，使對手怒氣減少 1" });
            options.forEach(function (m) { m.num = battle.num; m.name_zh = battle.def.name_zh; m.image = battle.def.image; });
            var req = { kind: "choose-option", player: p.idx, prompt: "「" + battle.def.name_zh + "」選擇 1 項執行", options: options };
            var sel = await this.chooseOrDefault(req, options[0]);
            if (sel?.id === "rage" && p.hand.length) {
              var cost = await this.chooseCard(p, p.hand, "選擇要捨棄的手牌", false, true);
              if (cost && this.discardHandCard(p, cost, p)) this.lowerRage(this.opp(p), 1, p);
            } else {
              this.logMsg(p.idx, "抽 " + this.drawCards(p, 1, battle) + " 張牌。");
              if (p.hand.length) await this.discardTo(p, p.hand.length - 1, p);
            }
          }, battle);
        }
      }
    }
    // Batch 5 BP03-061: discarded as your invasion cost, it appears from the
    // discard (mandatory; invasion-cost discards do not use discardHandCard).
    if (!this.state.over && !fromDeck && hasFx(card.def, "appear_when_discarded_as_invasion_cost")) {
      this.queueAbility(p, "「" + card.def.name_zh + "」從棄牌區出現", async () => {
        if (p.discard.includes(card)) await this.appearFrom(p, p.discard, c => c === card, 1, false);
      }, card);
    }
    await this.resolveAbilities();
    return moved;
  };

  // ---- repel / end / turn flow ----
  Game.prototype.moveMonsterBack = function (p, area, source = p) {
    if (!area || area >= p.monster.area || this.blockedEffectMovement(p, source)) return;
    p.monster.area = area;
    this.logMsg(p.idx, "的怪獸退至區域 " + area + "。");
    this.destroyBattle(p, area, p, "crush");
  };

  Game.prototype.retreatMonster = function (p, source = p) {
    if (p.monster.area < 6) return;
    this.moveMonsterBack(p, FRONT_BACK[p.monster.area], source);
  };

  Game.prototype.repelMonster = function (victim, source) {
    source = source || this.opp(victim);
    var cur = this.monsterDef(victim);
    this.logMsg(victim.idx, "的怪獸被擊退！");
    this.retreatMonster(victim);
    var next = victim.monsterDeck.find(c => c.def.grade === cur.grade + 1 && compatibleMonster(c.def, cur));
    if (!next) {
      this.logMsg(victim.idx, "無法從怪獸牌組叫出等級 " + (cur.grade + 1) + " 的怪獸。");
      this.endGame(this.opp(victim).idx, "repel");
      return;
    }
    victim.monsterDeck.splice(victim.monsterDeck.indexOf(next), 1);
    victim.monster.stack.push(next);
    this.logMsg(victim.idx, "叫出新的進攻怪獸「" + next.def.name_zh + "」。");
    this.queueMonsterAppear(victim, next, "monster-deck");
    // Batch 7 SC01-001: when you repel the opponent's monster, this card is
    // put on the bottom of your deck (not when the repel wins the game).
    if (source !== victim && !this.state.over) {
      for (let battle of battleCards(source)) {
        if (!hasFx(battle.def, "on_repel_put_self_deck_bottom")) continue;
        this.queueAbility(source, "「" + battle.def.name_zh + "」擊退成功", () => {
          var area = this.battleAreaOf(source, battle);
          if (!area) return;
          var stack = source.areas[area];
          // Review ruling (rule 3.2.4): the whole stack moves to the deck
          // bottom together, keeping stack order (bottom card first, this
          // card deepest), matching the to_bottom_on_destroy convention.
          var movable = stack.splice(0);
          source.areas[area] = null;
          this.breakBattlePair(source, battle);
          source.deck.push(...movable);
          this.logMsg(source.idx, "將「" + battle.def.name_zh + "」置於牌庫底。");
        }, battle);
      }
    }
  };

  Game.prototype.queueRepelStart = function (p, o) {
    var attacker = this.monsterDef(p), defender = this.monsterDef(o);
    if (p.monster.area === 8) {
      var stronger = hasFx(attacker, "repel8_discard_battle_rage3_destroy_le7");
      if (stronger || hasFx(attacker, "repel8_discard_battle_rage2_destroy_le6")) {
        this.queueAbility(p, "「" + attacker.name_zh + "」【覺醒8】", async () => {
          var cost = await this.chooseCard(p, p.hand.filter(c => c.def.kind === "交戦" && c.def.grade >= 5),
            "可以捨棄等級 5 以上交戰卡，以增加怒氣與破壞對手交戰卡", true, true);
          if (!cost) return;
          this.discardHandCard(p, cost, p);
          this.gainRage(p, stronger ? 3 : 2);
          for (var area of AREAS) {
            if (o.areas[area] && this.battleGrade(o, area) <= (stronger ? 7 : 6))
              this.destroyBattle(o, area, p, "effect", top(p.monster.stack));
          }
        }, attacker);
      }
      if (hasFx(attacker, "repel8_opp_discard_to_3")) {
        this.queueAbility(p, "「" + attacker.name_zh + "」【覺醒8】", () => this.discardTo(o, 3, p), attacker);
      }
    }
    if (hasFx(attacker, "repel_start_rage1_if_rage2") && p.monster.rage >= 2) {
      this.queueAbility(p, "「" + attacker.name_zh + "」擊退階段開始", () => this.gainRage(p, 1), attacker);
    }
    if (hasFx(attacker, "repel_empty_hand_destroy_non_godzilla") && !p.hand.length) {
      this.queueAbility(p, "「" + attacker.name_zh + "」擊退階段開始", () => {
        for (var player of [p, o]) {
          for (var area of AREAS) {
            var stack = player.areas[area];
            if (stack && !hasTrait(top(stack).def, "哥吉拉"))
            this.destroyBattle(player, area, p, "effect", top(p.monster.stack));
          }
        }
        this.gainRage(p, 3);
      }, attacker);
    }
    for (let slot of p.strategies) {
      if (!slot) continue;
      let def = slot.card.def;
      let label = "「" + def.name_zh + "」擊退階段開始";
      if (hasFx(def, "repel_base_search_weapon_mech")) this.queueAbility(p, label, () =>
        this.searchDeckToHand(p, c => c.def.kind === "交戦" && (hasTrait(c.def, "武器") || hasTrait(c.def, "機械")),
          "從牌庫選最多 1 張《武器》或《機械》交戰卡"), def);
      if (hasFx(def, "repel_base_evolve4")) this.queueAbility(p, label, () => this.evolveChoice(p, 4), def);
      if (hasFx(def, "repel_base_appear_godzilla")) this.queueAbility(p, label, () =>
        this.appearFrom(p, p.hand, c => hasTrait(c.def, "哥吉拉"), 1, true), def);
      if (hasFx(def, "repel_base_revive_vulture")) this.queueAbility(p, label, () => {
        var count = Math.floor(p.discard.filter(c => c.def.kind === "交戦" && rules.colorsOf(c.def).includes("緑")).length / 5);
        return this.appearFrom(p, p.discard, c => hasNameJp(c.def, "ヴァルチャー"), count);
      }, def);
    }
    if (hasFx(defender, "opp_repel_start_lose_without_strategy") && !o.strategies.some(Boolean)) {
      this.queueAbility(o, "「" + defender.name_zh + "」敗北條件", () =>
        this.endGame(p.idx, "對手的戰略卡放置區沒有卡", [o.idx, "的戰略卡放置區沒有卡"]), defender);
    }
    if (hasFx(defender, "opp_repel_start_red_destroy_same_col_le5") && battleColors(battleCards(o)).has("赤")) {
      this.queueAbility(o, "「" + defender.name_zh + "」同縱列破壞", () =>
        this.destroyChoice(o, p, 5, 1, "選擇同縱列的等級 5 以下交戰卡破壞", COL[o.monster.area],
          { sourceCard: top(o.monster.stack) }), defender);
    }
    if (hasFx(defender, "opp_repel_discard_strategy_rage1")) {
      this.queueAbility(o, "「" + defender.name_zh + "」增加怒氣", async () => {
        var cost = await this.chooseCard(o, o.hand.filter(c => c.def.kind === "戦略"),
          "可以捨棄 1 張戰略卡以增加怒氣", true, true);
        if (cost) {
          this.discardHandCard(o, cost, o);
          this.gainRage(o, 1);
        }
      }, defender);
    }
    // Batch 2 repel-start battle effects (attacker side)
    for (let battle of battleCards(p)) {
      if (hasFx(battle.def, "repel_start_mill_branch_grade8")) {
        this.queueAbility(p, "「" + battle.def.name_zh + "」擊退階段開始", async () => {
          if (!AREAS.some(a => p.areas[a] && this.battleGrade(p, a) >= 8)) return;
          var milled = this.mill(p, 1);
          if (!milled.length) return;
          if (rules.colorsOf(milled[0].def).includes("青")) {
            await this.destroyChoice(p, p, Infinity, 1, "選擇 1 張自己等級 8 以上的交戰卡破壞",
              AREAS.filter(a => p.areas[a] && this.battleGrade(p, a) >= 8), { sourceCard: battle });
          } else {
            this.lowerRage(o, 2, p);
          }
        }, battle);
      }
      if (hasFx(battle.def, "repel_start_destroy_self_opp_rage_minus3_if_discard_green10")) {
        this.queueAbility(p, "「" + battle.def.name_zh + "」擊退階段開始", async () => {
          if (p.discard.filter(c => c.def.kind === "交戦" && rules.colorsOf(c.def).includes("緑")).length < 10) return;
          var req = { kind: "yes-no", player: p.idx, prompt: "要破壞「" + battle.def.name_zh + "」使對手怒氣減少 3 嗎？" };
          if (!(await this.chooseOrDefault(req, { yes: false }))?.yes) return;
          var at = this.battleAreaOf(p, battle);
          if (at && this.destroyBattle(p, at, p, "effect", battle)) this.lowerRage(o, 3, p);
        }, battle);
      }
      if (hasFx(battle.def, "repel_start_stack_trait_destroy_end")) {
        this.queueAbility(p, "「" + battle.def.name_zh + "」擊退階段開始", async () => {
          var at = this.battleAreaOf(p, battle);
          if (!at) return;
          var candidates = p.hand.filter(c => c.def.kind === "交戦" &&
            ["機械", "武器", "哥吉拉·極限之乘"].some(t => hasTrait(c.def, t)));
          var card = candidates.length ? await this.chooseCard(p, candidates,
            "選擇最多 1 張《機械》／《武器》／《哥吉拉·極限之乘》交戰卡疊於「" + battle.def.name_zh + "」下方", true, true) : null;
          if (!card) return;
          p.hand.splice(p.hand.indexOf(card), 1);
          var stack = p.areas[at];
          stack.splice(stack.indexOf(battle), 0, card);
          battle.destroyAtEndStart = true;
          this.logMsg(p.idx, "將「" + card.def.name_zh + "」疊於「" + battle.def.name_zh + "」下方。");
        }, battle);
      }
    }
    // BP04-014 repel guard (defender monster, awaken 6, own battles >= 2)
    if (hasFx(defender, "repel_guard_discard_battle_awaken6") && o.monster.area >= 6 &&
        battleCards(o).length >= 2) {
      this.queueAbility(o, "「" + defender.name_zh + "」【覺醒6】擊退防護", async () => {
        if (battleCards(o).length < 2) return;
        var cost = await this.chooseCard(o, o.hand.filter(c => c.def.kind === "交戦"),
          "可以捨棄 1 張交戰卡，使本回合擊退力 30000 以下無法擊退或使其後退", true, true);
        if (!cost) return;
        this.discardHandCard(o, cost, o);
        this.state.repelGuard = { player: o.idx, maxCP: 30000 };
      }, defender);
    }
    if (hasFx(defender, "opp_repel_stack3_destroy_area15_le5")) {
      var source = top(o.monster.stack);
      this.queueAbility(o, "「" + defender.name_zh + "」區域 1 到 5 破壞", async () => {
        if (!await this.stackFromDiscard(o, source, 3, c => c.def.kind === "怪獣")) return;
        for (var area of [1, 2, 3, 4, 5]) {
          if (p.areas[area] && this.battleGrade(p, area) <= 5)
            this.destroyBattle(p, area, o, "effect", source);
        }
      }, defender);
    }
    // Batch 4 BP02-029: same-column attacker battle CP doubles until end of
    // turn, based on CP at resolution (snapshot bonus on each card).
    if (hasFx(defender, "opp_turn_repel_double_same_col_cp")) {
      this.queueAbility(o, "「" + defender.name_zh + "」擊退力加倍", () => {
        for (var area of COL[o.monster.area] || []) {
          if (!p.areas[area]) continue;
          var card = top(p.areas[area]);
          card.cpDoubleBonus = this.battleCP(p, area);
          card.cpDoubleTurn = this.state.turn;
        }
      }, defender);
    }
    // Batch 4 FC01-005: discard your whole hand at your repel phase start.
    for (let slot of p.strategies) {
      if (!slot || !hasFx(slot.card.def, "own_repel_start_discard_all_hand")) continue;
      let strategyCard = slot.card;
      this.queueAbility(p, "「" + strategyCard.def.name_zh + "」擊退階段開始", async () => {
        if (p.strategies.some(s => s?.card === strategyCard)) await this.discardTo(p, 0, p);
      }, strategyCard);
    }
    // Batch 5 repel-start stacking (attacker side).
    for (let battle of battleCards(p)) {
      // BP03-043 【覚醒４】: may stack under your ランドモゲラー, then search a
      // 《モゲラ》 battle card and stack it on top of them as it appears.
      if (hasFx(battle.def, "repel_start_stack_under_land_moguera_search_moguera_awaken4") &&
          p.monster.area >= 4) {
        this.queueAbility(p, "「" + battle.def.name_zh + "」【覺醒4】", async () => {
          if (p.monster.area < 4) return;
          var from = this.battleAreaOf(p, battle);
          if (!from) return;
          var targets = AREAS.filter(a => a !== from && p.areas[a] &&
            hasNameJp(top(p.areas[a]).def, "ランドモゲラー"));
          if (!targets.length) return;
          var yes = await this.chooseYesNo(p,
            "將「" + battle.def.name_zh + "」疊在「陸地摩格拉」下方，並從牌庫搜尋《摩格拉》交戰卡疊在其上出現？");
          if (!yes) return;
          from = this.battleAreaOf(p, battle);
          targets = AREAS.filter(a => a !== from && p.areas[a] &&
            hasNameJp(top(p.areas[a]).def, "ランドモゲラー"));
          if (!from || !targets.length) return;
          var dest = targets.length === 1 ? targets[0] :
            await this.chooseArea(p, targets, "選擇「陸地摩格拉」所在的區域", false, true);
          if (dest === null || !p.areas[dest]) return;
          var ownStack = p.areas[from];
          p.areas[from] = null;
          var destStack = p.areas[dest];
          destStack.splice(destStack.length - 1, 0, ...ownStack);
          this.logMsg(p.idx, "將「" + battle.def.name_zh + "」疊在「陸地摩格拉」下方。");
          var found = await this.chooseCard(p, p.deck.filter(c =>
            c.def.kind === "交戦" && hasTrait(c.def, "摩格拉")),
            "從牌庫選最多 1 張《摩格拉》交戰卡疊在其上出現", true);
          if (found && p.areas[dest]) {
            p.deck.splice(p.deck.indexOf(found), 1);
            p.areas[dest].push(found);
            found.origin = "deck";
            this.logMsg(p.idx, "的「" + found.def.name_zh + "」在區域 " + dest + " 出現。");
            this.queueBattleAppear(p, found, false, "deck");
          }
          shuffle(p.deck);
        }, battle);
      }
      // BP04-043: may stack an advance-icon-2 card from your strategy area
      // under this (the strategy slot empties; stored under-cards appear).
      if (hasFx(battle.def, "repel_start_stack_icon2_strategy_under")) {
        this.queueAbility(p, "「" + battle.def.name_zh + "」擊退階段開始", async () => {
          var area = this.battleAreaOf(p, battle);
          if (!area) return;
          var candidates = p.strategies.filter(slot => slot && slot.card.def.advance_icon === 2)
            .map(slot => slot.card);
          if (!candidates.length) return;
          var chosen = await this.chooseCard(p, candidates,
            "可將戰略區 1 張進攻圖示 2 的卡疊在「" + battle.def.name_zh + "」下方", true, true);
          if (!chosen) return;
          var slotIdx = p.strategies.findIndex(slot => slot?.card === chosen);
          area = this.battleAreaOf(p, battle);
          if (slotIdx < 0 || !area) return;
          var leaving = p.strategies[slotIdx];
          p.strategies[slotIdx] = null;
          p.areas[area].splice(p.areas[area].length - 1, 0, chosen);
          this.logMsg(p.idx, "將戰略區的「" + chosen.def.name_zh + "」疊在「" + battle.def.name_zh + "」下方。");
          this.onStrategyLeave(p, leaving);
        }, battle);
      }
      // BP05-025: may mill 1; an advance-icon-2 card is stacked under this
      // instead of going to the discard.
      if (hasFx(battle.def, "repel_start_mill1_stack_icon2_under")) {
        this.queueAbility(p, "「" + battle.def.name_zh + "」擊退階段開始", async () => {
          if (!this.battleAreaOf(p, battle) || !p.deck.length) return;
          var yes = await this.chooseYesNo(p,
            "將牌庫頂 1 張置入棄牌區？（進攻圖示 2 的卡改為疊在「" + battle.def.name_zh + "」下方）");
          if (!yes || !p.deck.length) return;
          var milled = p.deck.shift();
          var area = this.battleAreaOf(p, battle);
          if (milled.def.advance_icon === 2 && area) {
            p.areas[area].splice(p.areas[area].length - 1, 0, milled);
            this.logMsg(p.idx, "將牌庫頂的「" + milled.def.name_zh + "」疊在「" + battle.def.name_zh + "」下方。");
          } else {
            p.discard.push(milled);
            this.logMsg(p.idx, "將牌庫頂的「" + milled.def.name_zh + "」置入棄牌區。");
          }
        }, battle);
      }
    }
  };

  Game.prototype.endMainPhase = async function () {
    var s = this.state;
    if (s.over) return;
    var p = s.players[s.current], o = this.opp(p);
    this.requireMain(p);
    s.phase = "repel";
    this.logMsg("— 擊退階段 —");
    if (this.opts.onAutoPhase) await this.opts.onAutoPhase(this);
    if (s.over) return;
    this.queueRepelStart(p, o);
    var defender = this.monsterDef(o);
    if (hasFx(defender, "repel_start_destroy_same_col_le6") && o.monster.area >= p.monster.area) {
      this.queueAbility(o, "「" + defender.name_zh + "」【壓倒】", () => {
        for (var area of COL[o.monster.area]) {
          var stack = p.areas[area];
          if (stack && this.battleGrade(p, area) <= 6)
            this.destroyBattle(p, area, o, "effect", top(o.monster.stack));
        }
      }, defender);
    }
    for (let area of AREAS) {
      var stack = o.areas[area];
      if (stack && hasFx(top(stack).def, "repel_start_self_destruct_if_no_strategy") && !o.strategies.some(Boolean)) {
        this.queueAbility(o, "區域 " + area + "「哥吉拉（1995）」", () => {
          this.logMsg(o.idx, "的戰略卡放置區沒有卡，自己的交戰卡全被破壞。");
          for (var target of AREAS) this.destroyBattle(o, target);
        }, top(stack));
      }
    }
    this.queueFieldEffects("repel-start", p);
    await this.resolveAbilities();
    if (s.over) return;
    var total = this.repelTotal(p);
    var threat = this.monsterThreat(o);
    this.logMsg(p.idx, "擊退力合計 " + total + " vs ", o.idx, "怪獸威脅度 " + threat + "。");
    defender = this.monsterDef(o);
    var repelGuard = s.repelGuard && s.repelGuard.player === o.idx ? s.repelGuard : null;
    s.repelGuard = null;
    if (total >= threat && repelGuard && total <= repelGuard.maxCP) {
      this.logMsg(o.idx, "的「" + defender.name_zh + "」以擊退防護抵擋擊退（擊退力 " + total + " ≤ " + repelGuard.maxCP + "），也不後退。");
    } else if (total >= threat && hasFx(defender, "repel_protection_attacker_one_battle") && battleCards(p).length <= 1) {
      this.logMsg(o.idx, "的「" + defender.name_zh + "」不會被擊退。");
    } else if (total >= threat && hasFx(defender, "repel_retreat_only_50000_awaken6_opp_turn") &&
               o.monster.area >= 6 && total <= 50000) {
      // Batch 4 BP01-038.
      this.logMsg(o.idx, "的怪獸不被擊退，僅執行被擊退時的移動。");
      this.retreatMonster(o);
      await this.resolveAbilities();
    } else if (total >= threat && hasFx(defender, "repel_retreat_only_40000") &&
               o.monster.area >= 6 && p.strategies.some(Boolean) && total <= 40000) {
      this.retreatMonster(o);
      await this.resolveAbilities();
    } else if (total >= threat && total <= 40000 &&
               o.strategies.some(slot => slot && hasFx(slot.card.def, "repel_retreat_only_40000_strategy"))) {
      // Batch 3: BP01-066 strategy prevents repel at 40000 or less; retreat only.
      this.logMsg(o.idx, "的怪獸不被擊退，僅執行被擊退時的移動。");
      this.retreatMonster(o);
      await this.resolveAbilities();
    } else if (total >= threat) {
      var def = this.monsterDef(p);
      var attackerCard = top(p.monster.stack), defenderCard = top(o.monster.stack);
      this.repelMonster(o);
      if (!s.over && hasFx(def, "on_repel_destroy_all_le6_if_discard_monsters5_awaken4") &&
          p.monster.area >= 4 && this.discardMonsterCount(p) >= 5) {
        this.queueAbility(p, "「" + def.name_zh + "」擊退成功", () => {
          for (var area of AREAS) {
            if (o.areas[area] && this.battleGrade(o, area) <= 6)
              this.destroyBattle(o, area, p, "effect", attackerCard);
          }
        }, def);
      }
      if (!s.over && hasFx(defenderCard.def, "on_repelled_mill5_destroy_per_green_battle")) {
        this.queueAbility(o, "「" + defenderCard.def.name_zh + "」被擊退", async () => {
          var milled = this.mill(o, 5);
          var green = milled.filter(c => c.def.kind === "交戦" && rules.colorsOf(c.def).includes("緑")).length;
          if (green) await this.destroyChoice(o, p, Infinity, green,
            "依公開的綠色交戰卡張數，選擇對手區域 1～5 擊退力 6000 以下的交戰卡破壞",
            [1, 2, 3, 4, 5], { maxCP: 6000, sourceCard: defenderCard });
        }, defenderCard);
      }
      if (!s.over && hasBase(p)) {
        if (hasFx(def, "on_repel_base_rage2")) this.queueAbility(p, "「" + def.name_zh + "」擊退後增加怒氣", () => this.gainRage(p, 2), def);
        if (hasFx(def, "on_repel_base_destroy_le7")) this.queueAbility(p, "「" + def.name_zh + "」擊退後破壞", () =>
          this.destroyChoice(p, o, 7, 1, "選擇 1 張對手等級 7 以下交戰卡破壞", AREAS,
            { sourceCard: top(p.monster.stack) }), def);
        if (hasFx(def, "repel_retreat_to1_if_base")) this.queueAbility(p, "「" + def.name_zh + "」擊退後退回", () =>
          this.moveMonsterBack(o, 1, p), def);
      }
      await this.resolveAbilities();
    } else {
      this.logMsg(p.idx, "擊退力不足，", o.idx, "怪獸未被擊退。");
    }
    if (s.over) return;
    s.phase = "end";
    this.logMsg("— 結束階段 —");
    if (this.opts.onAutoPhase) await this.opts.onAutoPhase(this);
    if (s.over) return;
    var def = this.monsterDef(p);
    for (let chibi of battleCards(p)) {
      if (!hasFx(chibi.def, "end_destroy_revive_chibi")) continue;
      this.queueAbility(p, "「" + chibi.def.name_zh + "」結束階段", async () => {
        var area = this.battleAreaOf(p, chibi);
        if (area) this.destroyBattle(p, area);
        await this.appearFrom(p, p.discard, c => hasNameJp(c.def, "ちびゴジラ"), 1);
      }, chibi);
    }
    if (hasFx(def, "end_advance_if_rage3") && p.monster.rage >= 3) {
      this.queueAbility(p, "「" + def.name_zh + "」前進", async () => {
        var req = { kind: "yes-no", player: p.idx, prompt: "要使「" + def.name_zh + "」前進 1 區嗎？" };
        if ((await this.chooseOrDefault(req, { yes: false }))?.yes) this.advanceMonster(p, 1);
      }, def);
    }
    if (hasFx(def, "end_swap_draw") && p.monster.area >= o.monster.area) {
      this.queueAbility(p, "「" + def.name_zh + "」【壓倒】", async () => {
        var card = await this.chooseCard(p, p.hand.filter(function (c) { return c.def.kind === "交戦"; }),
          "可公開 1 張手牌交戰卡置於牌庫底，以抽 1 張牌", true, true);
        if (card) {
          this.removeFromHand(p, card.uid);
          p.deck.push(card);
          this.logMsg(p.idx, "公開「" + card.def.name_zh + "」並置於牌庫底。");
          this.logMsg(p.idx, "抽 " + this.drawCards(p, 1, top(p.monster.stack)) + " 張牌。");
        }
      }, def);
    }
    for (let burst of p.monster.stack.filter(function (c) { return c.burstDiscard; })) {
      this.queueAbility(p, "「" + burst.def.name_zh + "」【強襲】結束", () => {
        p.monster.stack.splice(p.monster.stack.indexOf(burst), 1);
        delete burst.burstDiscard;
        p.discard.push(burst);
        this.logMsg("【強襲】", p.idx, "的「" + burst.def.name_zh + "」在結束階段被捨棄。");
        if (hasFx(burst.def, "burst_expiry_return")) this.queueAbility(p, "「" + burst.def.name_zh + "」返回手牌", () => {
          if (this.returnDiscardToHand(p, burst)) this.logMsg(p.idx, "的「" + burst.def.name_zh + "」返回手牌。");
        }, burst);
      }, burst);
    }
    // Batch 2 end-start battle effects
    for (let battle of battleCards(p)) {
      if (hasFx(battle.def, "end_destroy_self_if_cp_ge5000")) {
        this.queueAbility(p, "「" + battle.def.name_zh + "」結束階段", () => {
          var at = this.battleAreaOf(p, battle);
          if (at && this.battleCP(p, at) >= 5000) this.destroyBattle(p, at, p, "effect", battle);
        }, battle);
      }
      if (battle.destroyAtEndStart) {
        this.queueAbility(p, "「" + battle.def.name_zh + "」結束階段破壞", () => {
          delete battle.destroyAtEndStart;
          var at = this.battleAreaOf(p, battle);
          if (at) this.destroyBattle(p, at, p, "effect", battle);
        }, battle);
      }
      if (hasFx(battle.def, "end_move_left_right_then_destroy_if_adjacent_monster")) {
        this.queueAbility(p, "「" + battle.def.name_zh + "」結束階段移動", async () => {
          var from = this.battleAreaOf(p, battle);
          if (!from) return;
          var row = from <= 5 ? [1, 2, 3, 4, 5] : [6, 7, 8];
          var dests = [from - 1, from + 1].filter(a => row.includes(a) && a !== p.monster.area);
          if (dests.length) {
            var to = await this.chooseArea(p, dests, "選擇「" + battle.def.name_zh + "」向左或右移動的區域", false, true);
            if (to !== null) this.moveBattleTo(p, from, to);
          }
          var at = this.battleAreaOf(p, battle);
          if (at && adjacent(at, p.monster.area)) this.destroyBattle(p, at, p, "effect", battle);
        }, battle);
      }
    }
    // Batch 4 BP05-058: store own battle stacks grade 4 or less under it.
    // Review ruling (batch 4): the player chooses the stacking order when
    // storing; on leaving, stacks appear in that order, each choosing its
    // area (onStrategyLeave). First chosen = first to appear.
    for (let slot of p.strategies) {
      if (!slot || !hasFx(slot.card.def, "end_store_own_battles_le4_under_strategy")) continue;
      let strategySlot = slot;
      this.queueAbility(p, "「" + slot.card.def.name_zh + "」結束階段", async () => {
        if (!p.strategies.includes(strategySlot)) return;
        strategySlot.under = strategySlot.under || [];
        var remaining = AREAS.filter(area => p.areas[area] && this.battleGrade(p, area) <= 4);
        while (remaining.length) {
          var pickArea = remaining[0];
          if (remaining.length > 1) {
            var picked = await this.chooseCard(p, remaining.map(area => top(p.areas[area])),
              "選擇疊入「" + strategySlot.card.def.name_zh + "」下方的順序（先選的先出現）", false, true);
            pickArea = remaining.find(area => top(p.areas[area]) === picked) ?? remaining[0];
          }
          remaining.splice(remaining.indexOf(pickArea), 1);
          if (p.areas[pickArea]) {
            strategySlot.under.push(p.areas[pickArea]);
            p.areas[pickArea] = null;
          }
        }
        if (strategySlot.under.length) this.logMsg(p.idx, "將交戰卡疊於「" +
          strategySlot.card.def.name_zh + "」下方（共 " + strategySlot.under.length + " 疊）。");
      }, slot.card);
    }
    this.queueFieldEffects("end-start", p);
    await this.resolveAbilities();
    if (s.over) return;
    if (p.monster.area <= 7) {
      var extra = hasFx(this.monsterDef(p), "end_extra_forward_per_crystal") ? crystalCount(p) : 0;
      this.advanceMonster(p, 1 + extra);
    }
    await this.resolveAbilities();
    if (s.over) return;
    if (p.hand.length < 5) {
      var drawn = this.drawCards(p, 5 - p.hand.length);
      this.logMsg(p.idx, "補抽 " + drawn + " 張牌，手牌剩 " + p.hand.length + " 張。");
    }
    s.turn++;
    s.current = o.idx;
    await this.beginTurn();
  };

  Game.prototype.surrender = function (idx) {
    if (this.state.over) return;
    this.state.surrendered = idx;
    this.logMsg(idx, "投降！");
    this.endGame(idx === 0 ? 1 : 0, "surrender");
  };

  Game.prototype.endGame = function (winnerIdx, reason, logReason) {
    var s = this.state;
    if (s.over) return;
    s.over = true; s.winner = winnerIdx;
    s.winReason = reason === "advance" ? "進攻勝利" : reason === "repel" ? "擊退勝利" :
      reason === "surrender" ? "對手投降" : reason;
    var reasonParts = reason === "surrender" ? [1 - winnerIdx, "投降"] : (logReason || [s.winReason]);
    this.logMsg("★ ", winnerIdx, "獲勝（", ...reasonParts, "）！");
  };

  // legal action summary for UI/AI
  Game.prototype.legalActions = function (p) {
    var acts = { battles: [], strategies: [], monsters: [], rageSources: [], canAdvance: false, advanceFromDeck: false, invasionCosts: [] };
    var self = this;
    p.hand.forEach(function (c) {
      if (c.def.kind === "交戦" && self.canPlayBattle(p, c)) acts.battles.push(c.uid);
      if (c.def.kind === "戦略" && self.canPlayStrategy(p, c)) acts.strategies.push(c.uid);
      if (c.def.kind === "怪獣" && !p.monsterPlayed && self.canPlayMonster(p, c)) acts.monsters.push(c.uid);
      if (c.def.kind === "怪獣") acts.rageSources.push(c.uid);
    });
    var icon1Blocked = hasFx(this.monsterDef(this.opp(p)), "block_opp_invasion_icon1");
    acts.invasionCosts = p.hand.filter(c => !(icon1Blocked && c.def.advance_icon === 1)).map(c => c.uid);
    if (!p.advanced && this.canAdvance(p)) {
      acts.canAdvance = acts.invasionCosts.length > 0;
      acts.advanceFromDeck = this.canAdvanceFromDeck(p);
    }
    return acts;
  };

  Game.prototype.snapshot = function (viewerIdx) {
    viewerIdx = viewerIdx || 0;
    var s = this.state, game = this;
    function pubPlayer(p, isSelf) {
      var legal = isSelf && !s.over && s.phase === "main" && s.current === p.idx ? game.legalActions(p) : null;
      var battlePlacements = legal ? Object.fromEntries(p.hand.filter(c => legal.battles.includes(c.uid))
        .map(c => [c.uid, game.battlePlayAreas(p, c)])) : {};
      return {
        idx: p.idx, deckId: p.deckId, name: p.name,
        deckCount: p.deck.length, monsterDeckCount: p.monsterDeck.length,
        // Rule 4.6.2: monster deck contents are private; only the viewer
        // receives their own, the opponent's stays null (count only), so
        // P2P state sync never leaks the opponent's monster deck.
        monsterDeck: isSelf ? p.monsterDeck.map(function (c) {
          return { num: c.num, name_zh: c.def.name_zh, grade: c.def.grade,
            kind: c.def.kind_zh, image: c.def.image };
        }) : null,
        // UI display values (v0.9.8): current repel total and the grade-I
        // monster colour used for the ally total badge.
        repelTotal: game.repelTotal(p),
        grade1Color_zh: (p.monster.stack.concat(p.monsterDeck)
          .find(function (c) { return c.def.grade === 1; }) || top(p.monster.stack)).def.color_zh,
        handCount: p.hand.length,
        hand: isSelf ? p.hand.map(function (c) {
          var view = handView(c);
          view.effectiveGrade = c.def.kind === "交戦" ? game.effectiveBattleGrade(c, p) :
            c.def.kind === "戦略" ? game.effectiveStrategyGrade(c, p) : c.def.grade;
          return view;
        }) : null,
        discard: p.discard.map(function (c) {
          return { num: c.num, name_zh: c.def.name_zh, grade: c.def.grade,
            kind: c.def.kind_zh, image: c.def.image };
        }),
        areas: [1, 2, 3, 4, 5, 6, 7, 8].map(function (a) {
          var st = p.areas[a];
          if (!st) return null;
          // v0.9.11 stack viewer: field stacks are public information, so
          // both viewers receive the under-cards (bottom first, the card
          // directly below the top last), like monster.under below.
          // `under` stays the count for older clients.
          return { area: a, top: stackView(top(st)), under: st.length - 1,
            underCards: st.slice(0, -1).map(stackView),
            grade: game.battleGrade(p, a), counterPower: game.battleCP(p, a) };
        }),
        monster: {
          area: p.monster.area, rage: p.monster.rage, threat: game.monsterThreat(p),
          rageImages: syncRageImages(p.monster, game.rageArtPool).slice(),
          top: stackView(top(p.monster.stack)), under: p.monster.stack.slice(0, -1).map(stackView),
        },
        strategies: p.strategies.map(function (x) {
          // Placed strategy cards have no field grade modifiers; the
          // effective grade equals the printed grade.
          // v0.9.11 stack viewer: battle stacks stored under a placed
          // strategy (e.g. BP05-058 結晶牢獄) are public; underStacks
          // keeps the stored order (first stored appears first) and each
          // stack is bottom-first. `under` stays the total card count.
          return x ? { ...stackView(x.card), effectiveGrade: x.card.def.grade, rageStored: x.rageStored,
            under: (x.under || []).reduce((n, st) => n + st.length, 0),
            underStacks: (x.under || []).map(function (st) { return st.map(stackView); }) } : null;
        }),
        monsterPlayed: p.monsterPlayed, advanced: p.advanced, legal: legal, battlePlacements: battlePlacements,
      };
    }
    function stackView(c) {
      return { uid: c.uid, num: c.num, name_zh: c.def.name_zh, name_jp: c.def.name_jp, kind: c.def.kind_zh, grade: c.def.grade, advance_icon: c.def.advance_icon, threat: c.def.threat, counter_power: c.def.counter_power, color_zh: c.def.color_zh, text_zh: c.def.text_zh, text_jp: c.def.text_jp, image: c.def.image };
    }
    var logEntries = this.logEntries.slice(-120).map(entry => entry.slice());
    return {
      turn: s.turn, current: s.current, phase: s.phase, over: s.over,
      winner: s.winner, winReason: s.winReason,
      players: [pubPlayer(s.players[0], viewerIdx === 0), pubPlayer(s.players[1], viewerIdx === 1)],
      log: logEntries.map(entry => logText(entry, viewerIdx)), logEntries: logEntries,
    };
  };

  Game.prototype.snapshotFor = function (viewerIdx) {
    return this.snapshot(viewerIdx);
  };

  root.GodzillaEngine = { Game: Game, handView: handView, sameColumn: sameColumn, adjacent: adjacent };
  if (typeof module !== "undefined" && module.exports) module.exports = root.GodzillaEngine;
})(typeof window !== "undefined" ? window : globalThis);
