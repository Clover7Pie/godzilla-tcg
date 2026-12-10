/* Godzilla Card Game - Phase 1 engine (Comprehensive Rules ver. 1.07, 2026-12-10).
 * Pure logic, no DOM. Works in browser (window.GodzillaEngine) and Node (module.exports).
 */
(function (root) {
  "use strict";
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
  // same-column map: my area -> opponent areas in the same column (4.4.5.4)
  var COL = { 1: [5, 6], 2: [4, 7], 3: [3, 8], 8: [3, 8], 4: [2, 7], 5: [1, 6], 6: [1, 5], 7: [2, 4] };
  var FRONT_BACK = { 8: 3, 7: 4, 6: 5, 3: 8, 4: 7, 5: 6 }; // area -> area behind it (4.4.5.1)
  function sameColumn(myArea, oppArea) { return (COL[myArea] || []).indexOf(oppArea) >= 0; }
  function adjacent(a, b) {
    if (a === b) return false;
    if (Math.abs(a - b) === 1) return true;
    return FRONT_BACK[a] === b;
  }
  function hasFx(def, tag) { return def.effects && def.effects.indexOf(tag) >= 0; }
  function hasTrait(def, trait) { return def.traits && def.traits.indexOf(trait) >= 0; }
  function top(stack) { return stack[stack.length - 1]; }
  var AREAS = [1, 2, 3, 4, 5, 6, 7, 8];
  var VS_DESTOROYAH = "ゴジラVSデストロイア";
  var GODZILLA_2023 = "ゴジラ(2023)";
  var EVOLUTIONS = {
    evolve_mothra5: ["摩斯拉", 5],
    evolve_battra6: ["巴特拉", 6],
    evolve_destroya6: ["戴斯特洛伊亞", 6],
    evolve_destroya8: ["戴斯特洛伊亞", 8],
    evolve_little5: ["小哥吉拉", 5],
  };
  function evolution(def) {
    var tag = (def.effects || []).find(function (fx) { return EVOLUTIONS[fx]; });
    return EVOLUTIONS[tag];
  }

  function Game(cards, decks, opts) {
    this.cards = {}; // number -> card def
    cards.forEach(function (c) { this.cards[c.id || c.number] = c; }, this);
    this.decks = decks; // {decks:[...]}
    this.opts = opts || {};
    this.log = [];
    this.abilities = [];
    this.resolving = false;
    this.chooser = null; // {choose(req)->Promise<selection>}
    this.state = null;
  }

  Game.prototype.logMsg = function (msg) {
    this.log.push(msg);
    if (this.opts.onLog) this.opts.onLog(msg);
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
      monster: { stack: [], area: 1, rage: 0 },
      strategies: [null, null], // {card, placedTurn}
      monsterPlayed: false, advanced: false,
    };
  };

  Game.prototype.start = function (deckIdA, deckIdB, firstIdx) {
    var dA = null, dB = null;
    this.decks.decks.forEach(function (d) {
      if (d.id === deckIdA) dA = d;
      if (d.id === deckIdB) dB = d;
    });
    if (!dA || !dB) throw new Error("unknown deck id");
    this.abilities = [];
    var p0 = this.newPlayer(0, dA), p1 = this.newPlayer(1, dB);
    this.state = {
      players: [p0, p1], turn: 1, current: (firstIdx == null ? (Math.random() < 0.5 ? 0 : 1) : firstIdx),
      phase: "main", winner: null, winReason: null, over: false, surrendered: null,
    };
    var self = this;
    [p0, p1].forEach(function (p) {
      self.drawCards(p, 5);
      var g1 = p.monsterDeck.filter(function (c) { return c.def.grade === 1; })[0];
      p.monsterDeck.splice(p.monsterDeck.indexOf(g1), 1);
      p.monster.stack = [g1];
      p.monster.area = 1; p.monster.rage = 0;
    });
    this.logMsg("對戰開始！先攻：" + this.state.players[this.state.current].name +
      "（" + (this.state.current === 0 ? "你" : "對手") + "）");
    this.logMsg("雙方各抽 5 張手牌，等級Ⅰ怪獸在區域 1 登場。");
    this.beginTurn();
    return this.state;
  };

  Game.prototype.opp = function (p) { return this.state.players[p.idx === 0 ? 1 : 0]; };
  Game.prototype.me = function (idx) { return this.state.players[idx]; };

  Game.prototype.drawCards = function (p, n) {
    var drawn = 0;
    for (; drawn < n; drawn++) {
      if (!p.deck.length) {
        if (!p.discard.length) break;
        p.deck = shuffle(p.discard.splice(0));
        this.logMsg(p.name + " 將棄牌重洗為牌庫。");
      }
      p.hand.push(p.deck.shift());
    }
    return drawn;
  };

  Game.prototype.beginTurn = function () {
    var s = this.state, p = s.players[s.current], o = this.opp(p);
    // 7.2.2 draw = opponent monster grade
    var n = this.monsterGrade(o);
    this.logMsg("— 第 " + s.turn + " 回合：" + p.name + " 的回合 —");
    var drawn = this.drawCards(p, n);
    if (s.over) return;
    this.logMsg(p.name + " 抽 " + drawn + " 張牌（對手怪獸等級 " + n + "）。");
    // 7.2.3 discard strategies placed before this turn
    for (var i = 0; i < 2; i++) {
      if (p.strategies[i] && p.strategies[i].placedTurn < s.turn) {
        this.logMsg(p.name + " 捨棄上回合的戰略卡「" + p.strategies[i].card.def.name_zh + "」。");
        p.discard.push(p.strategies[i].card);
        p.strategies[i] = null;
      }
    }
    // 7.2.4 rage -> 0
    if (p.monster.rage !== 0) { p.monster.rage = 0; this.logMsg(p.name + " 的怪獸怒氣歸 0。"); }
    p.monsterPlayed = false; p.advanced = false;
    s.phase = "main-start";
    this.logMsg("主要階段開始。");
    for (let area of this.evolveOptions(p)) {
      this.queueAbility(p, "區域 " + area + "【進化】", () => this.doEvolve(p, area, true));
    }
    if (!this.abilities.length) { s.phase = "main"; return; }
    return this.resolveAbilities().then(function () { s.phase = "main"; });
  };

  // ---- stats ----
  Game.prototype.monsterGrade = function (p) { return top(p.monster.stack).def.grade; };
  Game.prototype.monsterDef = function (p) { return top(p.monster.stack).def; };
  Game.prototype.monsterThreat = function (p) {
    var m = p.monster, def = this.monsterDef(p);
    var t = def.threat || 0;
    t += 5000 * m.rage; // 3.4.5
    var o = this.opp(p);
    if (hasFx(def, "threat_rage2_5000") && m.rage >= 2) t += 5000;
    if (hasFx(def, "threat_per_opp_strategy")) t += 5000 * o.strategies.filter(Boolean).length;
    if (hasFx(def, "threat_under4_15000")) {
      var under = m.stack.slice(0, -1);
      if (under.some(function (c) { return c.def.grade === 4; })) t += 15000;
    }
    if (hasFx(def, "threat_area8_15000") && m.area === 8) t += 15000;
    if (hasFx(def, "threat_per_same_under")) {
      var n = m.stack.slice(0, -1).filter(function (c) { return c.def.name_jp === def.name_jp; }).length;
      t += 3000 * n;
    }
    if (hasFx(def, "threat_per_opp_grade")) t += 3000 * this.monsterGrade(o);
    // SD04-006: opponent's turn, +5000 per Destoroyah battle in your areas
    if (this.state.current !== p.idx) {
      p.strategies.forEach(function (slot) {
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
    if (hasFx(def, "cp_awaken4") && m.area >= 4) cp += 3000;
    if (hasFx(def, "cp_awaken6") && m.area >= 6) cp += 3000;
    if (hasFx(def, "cp_area8_3000") && area === 8) cp += 3000;
    if (hasFx(def, "cp_per_rage_3000")) cp += 3000 * m.rage;
    if (hasFx(def, "cp_grade4_same_col")) {
      if (this.monsterGrade(o) >= 4) cp += 5000;
      if (sameColumn(area, o.monster.area)) cp += 3000;
    }
    if (hasFx(def, "cp_overwhelm_3000") && m.area >= o.monster.area) cp += 3000;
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
    return cp;
  };

  Game.prototype.repelTotal = function (p) {
    var o = this.opp(p);
    var total = AREAS.reduce((sum, area) => sum + this.battleCP(p, area), 0);
    // SD04-004 overwhelm: +10000 if a Godzilla VS Destoroyah strategy is placed
    // and this monster is in same-or-further area than opponent monster
    if (hasFx(this.monsterDef(p), "repel_bonus_vs_strategy") &&
        p.monster.area >= o.monster.area) {
      var hasVS = p.strategies.some(function (s) {
        return s && s.card.def.name_jp === VS_DESTOROYAH;
      });
      if (hasVS) total += 10000;
    }
    // BP01-062: +10000 per copy while a Destoroyah battle is in your areas
    if (this.state.current !== p.idx) return total;
    p.strategies.forEach(function (s) {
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

  // effective grade when playing a battle card from hand
  Game.prototype.effectiveBattleGrade = function (card, p) {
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
    return g;
  };

  Game.prototype.canPlayBattle = function (p, card) {
    var o = this.opp(p);
    return this.effectiveBattleGrade(card, p) <= o.monster.area;
  };
  Game.prototype.canPlayStrategy = function (p, card) {
    return card.def.grade <= p.monster.area && p.strategies.some(function (s) { return !s; });
  };
  Game.prototype.monsterPlayMode = function (p, card) {
    var cur = this.monsterDef(p);
    var shared = card.def.traits.some(function (t) { return cur.traits.indexOf(t) >= 0; });
    if (!shared) return null;
    var grade = this.monsterGrade(p);
    if (card.def.grade === grade) return "normal";
    return hasFx(card.def, "burst" + grade) ? "burst" : null;
  };

  Game.prototype.canPlayMonster = function (p, card) {
    return this.monsterPlayMode(p, card) !== null;
  };
  Game.prototype.canAdvance = function (p) {
    var o = this.opp(p);
    // BP02-068: opponent battle in same column as your monster blocks advance
    for (var a = 1; a <= 8; a++) {
      var st = o.areas[a];
      if (st && hasFx(top(st).def, "block_advance_same_col") && sameColumn(a, p.monster.area)) return false;
    }
    return true;
  };
  Game.prototype.evolveOptions = function (p, maxGrade = Infinity) {
    return AREAS.filter(function (area) {
      var card = p.areas[area] && top(p.areas[area]);
      return card && card.def.grade <= maxGrade && evolution(card.def);
    });
  };

  // ---- choice helper ----
  Game.prototype.choose = async function (req) {
    if (!this.chooser) throw new Error("no chooser for " + req.kind);
    return await this.chooser.choose(req);
  };
  Game.prototype.chooseOrDefault = async function (req, def) {
    try { return await this.choose(req); } catch (e) { return def; }
  };

  Game.prototype.queueAbility = function (p, label, resolve) {
    this.abilities.push({ player: p.idx, label: label, resolve: resolve });
  };

  Game.prototype.resolveAbilities = async function () {
    this.resolving = true;
    try {
      while (this.abilities.length && !this.state.over) {
        var active = this.state.current;
        var player = this.abilities.some(function (a) { return a.player === active; }) ? active : 1 - active;
        var options = this.abilities.flatMap(function (a, id) {
          return a.player === player ? [{ id: id, label: a.label }] : [];
        });
        var first = options[0];
        var selected = first;
        if (options.some(function (o) { return o.label !== first.label; })) {
          var req = { kind: "choose-option", player: player, options: options, prompt: "選擇先結算的卡片效果" };
          var answer = await this.chooseOrDefault(req, first);
          selected = options.find(function (o) { return o.id === answer?.id; }) || first;
        }
        if (this.state.over) break;
        var ability = this.abilities.splice(selected.id, 1)[0];
        await ability.resolve();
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

  Game.prototype.chooseArea = async function (p, areas, prompt, optional = false, placement = false) {
    if (!areas.length) return null;
    var options = areas.map(function (area) {
      var card = p.areas[area] && top(p.areas[area]);
      return { area: area, grade: card?.def.grade || 0,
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
    for (let card of discarded) {
      this.removeFromHand(p, card.uid);
      p.discard.push(card);
      this.logMsg(p.name + " 捨棄「" + card.def.name_zh + "」。");
      if (source !== p && hasFx(card.def, "appear_when_opp_discards") && source.monster.area >= 4) {
        this.queueAbility(p, "「" + card.def.name_zh + "」從棄牌區出現", async () => {
          if (!p.discard.includes(card)) return;
          var area = await this.chooseArea(p, this.battleAreas(p), "選擇火焰拉頓出現的區域（可跳過）", true, true);
          if (area !== null) {
            p.discard.splice(p.discard.indexOf(card), 1);
            this.placeBattle(p, card, area);
          }
        });
      }
    }
  };

  Game.prototype.mill = function (p, n) {
    var milled = [];
    for (var i = 0; i < n; i++) {
      if (!p.deck.length) break;
      var c = p.deck.shift();
      p.discard.push(c); milled.push(c);
    }
    if (milled.length) this.logMsg(p.name + " 將牌庫頂 " + milled.length + " 張置入棄牌區。");
    return milled;
  };

  Game.prototype.destroyBattle = function (owner, area, source = owner, cause = "effect") {
    var stack = owner.areas[area];
    if (!stack) return false;
    var topCard = top(stack);
    if (cause === "effect" && source !== owner && hasFx(topCard.def, "indestructible_rage3") &&
        owner.monster.rage >= 3 && area <= 5) {
      this.logMsg("「" + topCard.def.name_zh + "」不受對手效果破壞。");
      return false;
    }
    owner.areas[area] = null;
    if (hasFx(topCard.def, "to_bottom_on_destroy")) {
      owner.deck.push(...stack);
      this.logMsg("區域 " + area + " 的「" + topCard.def.name_zh + "」改為置於牌庫底。");
      return false;
    }
    owner.discard.push(...stack);
    this.logMsg(owner.name + " 區域 " + area + " 的「" + topCard.def.name_zh + "」被破壞。");
    if (cause !== "replace" && hasFx(topCard.def, "counterattack_return_kg")) {
      this.queueAbility(owner, "區域 " + area + "「" + topCard.def.name_zh + "」【逆襲】", async () => {
        var kg = await this.chooseCard(owner, owner.discard.filter(function (c) {
          return c.def.kind === "怪獣" && hasTrait(c.def, "王者基多拉");
        }), "【逆襲】選擇要從棄牌區返回手牌的《王者基多拉》怪獸卡", true);
        if (kg) {
          owner.discard.splice(owner.discard.indexOf(kg), 1);
          owner.hand.push(kg);
          this.logMsg(owner.name + " 將棄牌區的「" + kg.def.name_zh + "」返回手牌。");
        }
      });
    }
    return true;
  };

  Game.prototype.advanceMonster = function (p, steps, invasionCost = null) {
    var moved = false;
    for (var i = 0; i < steps; i++) {
      if (this.state.over) return moved;
      var area = p.monster.area;
      if (area >= 8) {
        var o = this.opp(p);
        var blocked = !!o.areas[8];
        if (!invasionCost || blocked) {
          this.logMsg(p.name + " 的怪獸在區域 8，無法再前進" + (blocked ? "（對手區域 8 有交戰卡阻擋）" : "（非進攻前進）") + "。");
          break;
        }
        this.logMsg(p.name + " 的怪獸從區域 8 進攻！");
        this.endGame(p.idx, "advance");
        return true;
      }
      p.monster.area = area + 1;
      moved = true;
      this.logMsg(p.name + " 的怪獸前進至區域 " + p.monster.area + "。");
      this.destroyBattle(p, p.monster.area, p, "crush");
      var def = this.monsterDef(p);
      if (hasFx(def, "advance_mill1")) {
        this.queueAbility(p, "「" + def.name_zh + "」前進", () => this.mill(p, 1));
      }
      if (invasionCost && def.effects?.some(function (tag) { return tag.startsWith("advance_") && tag !== "advance_mill1"; })) {
        this.queueAbility(p, "「" + def.name_zh + "」【進攻時】", () => this.onMonsterAdvanced(p, def, invasionCost));
      }
    }
    return moved;
  };

  Game.prototype.onMonsterAdvanced = async function (p, def, invasionCost) {
    var o = this.opp(p);
    if (hasFx(def, "advance_opp_discard2_if_rage2") && p.monster.rage >= 2) {
      await this.discardTo(o, 2, p);
    }
    if (hasFx(def, "advance_opp_rage_minus1")) {
      o.monster.rage = Math.max(0, o.monster.rage - 1);
      this.logMsg(o.name + " 的怪獸怒氣 -1。");
    }
    if (hasFx(def, "advance_destroy_le6_if_rage2") && p.monster.rage >= 2) {
      await this.destroyChoice(p, o, 6, 1, "選擇 1 張對手等級 6 以下的交戰卡破壞");
    }
    if (hasFx(def, "advance_destroy3_le4")) {
      await this.destroyChoice(p, o, 4, 3, "選擇最多 3 張對手等級 4 以下的交戰卡破壞");
    }
    if (hasFx(def, "advance_mill_destroy_le5")) {
      var milled = this.mill(p, 1);
      if (milled.length && milled[0].def.kind === "怪獣") {
        await this.destroyChoice(p, o, 5, 1, "磨到怪獸卡！選擇 1 張對手等級 5 以下的交戰卡破壞");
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
        this.logMsg(p.name + " 將棄牌區的「" + d.def.name_zh + "」置於牌庫底。");
      }
    }
    if (hasFx(def, "advance_search_burst3")) {
      var t = await this.chooseCard(p, p.deck.filter(function (c) {
        return c.def.kind === "怪獣" && c.def.grade === 3 && c.def.name_jp === GODZILLA_2023 &&
          ((c.def.effects || []).some(function (tag) { return /^burst[1-4]$/.test(tag); }) ||
            (c.def.keywords || []).some(function (key) { return key.startsWith("強襲"); }));
      }), "選擇最多 1 張有【強襲】的等級Ⅲ「哥吉拉（2023）」", true);
      if (t) {
        p.deck.splice(p.deck.indexOf(t), 1);
        p.hand.push(t);
        this.logMsg(p.name + " 公開「" + t.def.name_zh + "」（" + t.num + "）並加入手牌。");
      }
      shuffle(p.deck);
    }
    if (hasFx(def, "advance_discard_destroy")) {
      var battles = p.hand.filter(function (c) { return c.def.kind === "交戦"; });
      var dc = await this.chooseCard(p, battles, "可捨棄 1 張交戰卡，破壞所有等級在其以下的對手交戰卡", true);
      if (dc) {
        this.removeFromHand(p, dc.uid);
        p.discard.push(dc);
        this.logMsg(p.name + " 捨棄「" + dc.def.name_zh + "」（等級 " + dc.def.grade + "）。");
        for (var a = 1; a <= 8; a++) {
          var st = o.areas[a];
          if (st && top(st).def.grade <= dc.def.grade) this.destroyBattle(o, a, p);
        }
      }
    }
  };

  Game.prototype.destroyChoice = async function (actor, victim, maxGrade, maxCount, prompt) {
    var options = [];
    for (var a = 1; a <= 8; a++) {
      var st = victim.areas[a];
      if (!st) continue;
      var def = top(st).def;
      if (def.grade > maxGrade) continue;
      options.push({ area: a, grade: def.grade, label: "區域 " + a + "「" + def.name_zh + "」（等級 " + def.grade + "）" });
    }
    if (!options.length) { this.logMsg("沒有可破壞的目標。"); return; }
    var count = Math.min(maxCount, options.length);
    var defaults = options.slice(0, count).map(function (o) { return o.area; });
    var req = { kind: "destroy-targets", player: actor.idx, options: options, min: count, max: count, prompt: prompt };
    var sel = await this.chooseOrDefault(req, { areas: defaults });
    var areas = Array.isArray(sel?.areas) ? [...new Set(sel.areas)] : [];
    if (areas.length !== count || areas.some(function (a) { return !options.some(function (o) { return o.area === a; }); })) areas = defaults;
    for (var i = 0; i < areas.length; i++) this.destroyBattle(victim, areas[i], actor);
  };

  Game.prototype.evolveChoice = async function (p, maxGrade) {
    var area = await this.chooseArea(p, this.evolveOptions(p, maxGrade), "選擇 1 張有【進化】的交戰卡");
    if (area !== null) await this.doEvolve(p, area);
  };

  Game.prototype.doEvolve = async function (p, area, optional) {
    var stack = p.areas[area];
    var base = stack && top(stack).def;
    var spec = base && evolution(base);
    if (!spec) return false;
    if (optional) {
      var req = { kind: "yes-no", player: p.idx, prompt: "要發動區域 " + area + "「" + base.name_zh + "」的【進化】嗎？" };
      if (!(await this.chooseOrDefault(req, { yes: false }))?.yes) return false;
    }
    var target = await this.chooseCard(p, p.deck.filter(function (c) {
      return c.def.kind === "交戦" && hasTrait(c.def, spec[0]) && c.def.grade <= spec[1];
    }), "選擇「" + base.name_zh + "」的進化目標");
    if (target) p.deck.splice(p.deck.indexOf(target), 1);
    shuffle(p.deck);
    if (!target) return false;
    stack.push(target);
    this.logMsg(p.name + " 公開「" + target.def.name_zh + "」（" + target.num + "），使區域 " + area + " 的「" + base.name_zh + "」進化。");
    this.queueBattleAppear(p, target, true);
    return true;
  };

  Game.prototype.gainRage = function (p, n) {
    for (var i = 0; i < n; i++) {
      p.monster.rage++;
      this.logMsg(p.name + " 的怪獸怒氣 +" + 1 + "（現在 " + p.monster.rage + "）。");
      this.queueRageGain(p);
    }
  };

  Game.prototype.queueRageGain = function (p) {
    var o = this.opp(p);
    // BP01-003: mill 1, if monster destroy opp battle <= 6
    if (hasFx(this.monsterDef(p), "rage_gain_mill_destroy_le6")) {
      this.queueAbility(p, "「" + this.monsterDef(p).name_zh + "」怒氣增加", async () => {
        var milled = this.mill(p, 1);
        if (milled[0]?.def.kind === "怪獣") {
          await this.destroyChoice(p, o, 6, 1, "牌庫頂是怪獸卡。選擇 1 張對手等級 6 以下的交戰卡破壞");
        }
      });
    }
    // SD01-013 strategy trigger
    var triggers = p.strategies.filter(s => this.state.current === p.idx && s && hasFx(s.card.def, "strat_rage_trigger_destroy_le6"));
    for (var i = 0; i < triggers.length; i++) {
      this.queueAbility(p, "「銀座毀滅」怒氣增加", () =>
        this.destroyChoice(p, o, 6, 1, "【銀座毀滅】選擇 1 張對手等級 6 以下的交戰卡破壞"));
    }
  };

  // ---- appear triggers ----
  Game.prototype.battleAreas = function (p) {
    return AREAS.filter(function (area) { return area !== p.monster.area; });
  };

  Game.prototype.placeBattle = function (p, card, area) {
    this.destroyBattle(p, area, p, "replace");
    p.areas[area] = [card];
    this.logMsg(p.name + " 在區域 " + area + " 使「" + card.def.name_zh + "」出現。");
    this.queueBattleAppear(p, card, false);
  };

  Game.prototype.queueBattleAppear = function (p, card, evolved) {
    if (card.def.effects?.some(function (tag) { return tag.startsWith("appear_") && tag !== "appear_when_opp_discards"; })) {
      this.queueAbility(p, "「" + card.def.name_zh + "」【出現時】", () => this.onBattleAppear(p, card, evolved));
    }
  };

  Game.prototype.onBattleAppear = async function (p, card, evolved) {
    var def = card.def, o = this.opp(p);
    if (hasFx(def, "appear_opp_rage_minus1_if_rage2") && p.monster.rage >= 2) {
      o.monster.rage = Math.max(0, o.monster.rage - 1);
      this.logMsg(o.name + " 的怪獸怒氣 -1。");
    }
    if (hasFx(def, "appear_rage_minus1_if_area8") && top(p.areas[8] || []) === card && p.monster.area >= 4) {
      o.monster.rage = Math.max(0, o.monster.rage - 1);
      this.logMsg(o.name + " 的怪獸怒氣 -1。");
    }
    if (hasFx(def, "appear_opp_grade1_rage_minus1") && this.monsterGrade(o) === 1) {
      o.monster.rage = Math.max(0, o.monster.rage - 1);
      this.logMsg(o.name + " 的怪獸怒氣 -1。");
    }
    if (hasFx(def, "appear_draw1_if_evolved") && evolved) {
      this.logMsg(p.name + " 抽 " + this.drawCards(p, 1) + " 張牌。");
    }
    if (hasFx(def, "appear_draw2_discard2") || (hasFx(def, "appear_draw2_discard2_if_evolved") && evolved)) {
      this.logMsg(p.name + " 抽 " + this.drawCards(p, 2) + " 張牌。");
      await this.discardTo(p, p.hand.length - 2);
    }
    if (hasFx(def, "appear_mill3_overwhelm") && p.monster.area >= o.monster.area) this.mill(p, 3);
    if (hasFx(def, "appear_evolve_fetch_strategy") && evolved) {
      if (p.strategies.every(Boolean)) return;
      var s = await this.chooseCard(p, p.discard.filter(function (c) {
        return c.def.kind === "戦略" && c.def.name_jp === VS_DESTOROYAH;
      }), "選擇最多 1 張「哥吉拉VS戴斯特洛伊亞」戰略卡放置並發動", true);
      if (s) {
        p.discard.splice(p.discard.indexOf(s), 1);
        this.placeStrategy(p, s);
      }
    }
  };

  Game.prototype.queueMonsterAppear = function (p, card) {
    if (card.def.effects?.some(function (tag) { return tag.startsWith("appear_"); })) {
      this.queueAbility(p, "「" + card.def.name_zh + "」【出現時】", () => this.onMonsterAppear(p, card));
    }
    if (this.state.current !== p.idx) return;
    for (let area of AREAS) {
      let battle = p.areas[area] && top(p.areas[area]);
      if (!battle || !hasFx(battle.def, "move_on_own_monster_appear")) continue;
      this.queueAbility(p, "區域 " + area + "「" + battle.def.name_zh + "」移動", async () => {
        var from = AREAS.find(function (a) { return p.areas[a] && top(p.areas[a]) === battle; });
        if (!from) return;
        var free = this.battleAreas(p).filter(function (a) { return !p.areas[a]; });
        var to = await this.chooseArea(p, free, "選擇「" + battle.def.name_zh + "」要移動到的空區域", true, true);
        if (to !== null) {
          p.areas[to] = p.areas[from];
          p.areas[from] = null;
          this.logMsg(p.name + " 將「" + battle.def.name_zh + "」移至區域 " + to + "。");
        }
      });
    }
  };

  Game.prototype.onMonsterAppear = async function (p, card) {
    var def = card.def, o = this.opp(p);
    if (hasFx(def, "appear_opp_discard_to_4")) await this.discardTo(o, 4, p);
    if (hasFx(def, "appear_destroy_le4")) await this.destroyChoice(p, o, 4, 1, "選擇 1 張對手等級 4 以下的交戰卡破壞");
    if (hasFx(def, "appear_destroy_same_col")) {
      for (var a = 1; a <= 8; a++) {
        var st = o.areas[a];
        if (st && sameColumn(a, p.monster.area)) this.destroyBattle(o, a, p);
      }
    }
    if (hasFx(def, "appear_destroy_all_le3")) {
      for (var a = 1; a <= 8; a++) {
        var s1 = p.areas[a], s2 = o.areas[a];
        if (s1 && top(s1).def.grade <= 3) this.destroyBattle(p, a);
        if (s2 && top(s2).def.grade <= 3) this.destroyBattle(o, a, p);
      }
    }
    if (hasFx(def, "appear_reveal_top")) {
      if (p.deck.length) {
        var c = p.deck.shift();
        if (c.def.kind === "怪獣") { p.hand.push(c); this.logMsg(p.name + " 公開牌庫頂是怪獸卡「" + c.def.name_zh + "」，加入手牌。"); }
        else { p.discard.push(c); this.logMsg(p.name + " 公開牌庫頂「" + c.def.name_zh + "」，置入棄牌區。"); }
      }
    }
    if (hasFx(def, "appear_search_red_godzilla")) {
      var revealed = p.deck.slice(0, p.monster.area);
      if (revealed.length) this.logMsg(p.name + " 公開牌庫頂：" + revealed.map(c => c.def.name_zh + "（" + c.num + "）").join("、") + "。");
      var pick = await this.chooseCard(p, revealed.filter(function (c) {
        return c.def.kind === "怪獣" && hasTrait(c.def, "哥吉拉") && (c.def.colors || [c.def.color]).includes("赤");
      }), "選擇 1 張已公開的紅色《哥吉拉》怪獸卡加入手牌");
      if (pick) {
        p.deck.splice(p.deck.indexOf(pick), 1);
        p.hand.push(pick);
        this.logMsg(p.name + " 從牌庫頂找到「" + pick.def.name_zh + "」加入手牌。");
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
          if (st2 && top(st2).def.grade <= budget) options.push({ area: a2, grade: top(st2).def.grade, label: "區域 " + a2 + "「" + top(st2).def.name_zh + "」（等級 " + top(st2).def.grade + "）" });
        }
        if (options.length) {
          var req = { kind: "destroy-by-grade", player: p.idx, options: options, budget: budget, prompt: "選擇要破壞的對手交戰卡（等級合計不超過 " + budget + "）" };
          var sel = await this.chooseOrDefault(req, { areas: [] });
          var chosen = Array.isArray(sel?.areas) ? options.filter(function (o) { return sel.areas.includes(o.area); }) : [];
          if (chosen.reduce(function (sum, o) { return sum + o.grade; }, 0) <= budget) {
            for (var target of chosen) this.destroyBattle(o, target.area, p);
          }
        }
      }
    }
    if (hasFx(def, "appear_stack_same")) {
      var same = p.discard.filter(function (c) { return c.def.name_jp === def.name_jp; });
      same.forEach(function (c) {
        p.discard.splice(p.discard.indexOf(c), 1);
        p.monster.stack.splice(p.monster.stack.indexOf(card), 0, c);
      });
      if (same.length) this.logMsg(p.name + " 將棄牌區 " + same.length + " 張「" + def.name_zh + "」疊於怪獸下方。");
    }
    if (hasFx(def, "appear_under3_choice") && p.monster.stack.length - 1 >= 3) {
      var req2 = {
        kind: "choose-option", player: p.idx,
        options: [
          { id: "destroy3", label: "破壞 3 張對手等級 5 以下的交戰卡" },
          { id: "discard3", label: "對手將手牌捨棄至剩下 3 張" },
          { id: "mill3", label: "將你的牌庫頂 3 張置入棄牌區" },
        ],
        prompt: "【王者基多拉(1991)】選擇 1 項執行",
      };
      var sel2 = await this.choose(req2);
      if (sel2.id === "destroy3") await this.destroyChoice(p, o, 5, 3, "選擇最多 3 張對手等級 5 以下的交戰卡破壞");
      else if (sel2.id === "discard3") await this.discardTo(o, 3, p);
      else this.mill(p, 3);
    }
    if (hasFx(def, "appear_revive_evolve2")) {
      var evos = p.discard.filter(function (c) {
        return c.def.kind === "交戦" && c.def.grade <= 4 &&
          (evolution(c.def) || c.def.keywords?.some(function (tag) { return tag.startsWith("進化"); }));
      });
      var adj = this.battleAreas(p).filter(function (area) { return adjacent(area, p.monster.area); });
      var placements = [];
      for (var k = 0; k < 2 && evos.length && adj.length; k++) {
        var c2 = await this.chooseCard(p, evos, "選擇要從棄牌區出現的【進化】交戰卡");
        var area = await this.chooseArea(p, adj, "選擇「" + c2.def.name_zh + "」出現的相鄰區域", false, true);
        evos.splice(evos.indexOf(c2), 1);
        adj.splice(adj.indexOf(area), 1);
        placements.push({ card: c2, area: area });
      }
      for (var placement of placements) {
        p.discard.splice(p.discard.indexOf(placement.card), 1);
        this.placeBattle(p, placement.card, placement.area);
      }
    }
    if (hasFx(def, "appear_return_vs_strategy")) {
      var vs = await this.chooseCard(p, p.discard.filter(function (c) {
        return c.def.kind === "戦略" && c.def.name_jp === VS_DESTOROYAH;
      }), "選擇 1 張「哥吉拉VS戴斯特洛伊亞」返回手牌");
      if (vs) {
        p.discard.splice(p.discard.indexOf(vs), 1);
        p.hand.push(vs);
        this.logMsg(p.name + " 將棄牌區的「" + vs.def.name_zh + "」返回手牌。");
      }
    }
    if (hasFx(def, "appear_discard_strategy_rage_minus1")) {
      var strats = p.hand.filter(function (c) { return c.def.kind === "戦略"; });
      var dc = await this.chooseCard(p, strats, "可捨棄 1 張戰略卡，使對手怒氣減少 1", true, true);
      if (dc) {
        this.removeFromHand(p, dc.uid);
        p.discard.push(dc);
        o.monster.rage = Math.max(0, o.monster.rage - 1);
        this.logMsg(p.name + " 捨棄「" + dc.def.name_zh + "」，" + o.name + " 的怪獸怒氣 -1。");
      }
    }
  };

  Game.prototype.placeStrategy = function (p, card) {
    var slot = p.strategies.findIndex(function (s) { return !s; });
    p.strategies[slot] = { card: card, placedTurn: this.state.turn };
    this.logMsg(p.name + " 放置「" + card.def.name_zh + "」。");
    if ((card.def.effects || []).some(function (fx) {
      return fx.startsWith("strat_") && fx !== "strat_repel_bonus_10000" && fx !== "strat_rage_trigger_destroy_le6";
    })) this.queueAbility(p, "發動「" + card.def.name_zh + "」", () => this.resolveStrategy(p, card));
  };

  Game.prototype.destroyAdjacent = async function (p, o, maxGrade) {
    var req = { kind: "choose-area", player: p.idx, prompt: "指定要破壞交戰卡的對手區域（包含相鄰區域）" };
    var sel = await this.chooseOrDefault(req, { area: 1 });
    var target = AREAS.includes(sel?.area) ? sel.area : 1;
    for (var area of AREAS) {
      var stack = o.areas[area];
      if (stack && (area === target || adjacent(area, target)) && top(stack).def.grade <= maxGrade) this.destroyBattle(o, area, p);
    }
  };

  Game.prototype.resolveStrategy = async function (p, card) {
    var def = card.def, o = this.opp(p);
    if (hasFx(def, "strat_destroy_same_col")) {
      for (var area of COL[p.monster.area]) this.destroyBattle(o, area, p);
    }
    if (hasFx(def, "strat_opp_discard_to_2")) await this.discardTo(o, 2, p);
    if (hasFx(def, "strat_search_godzilla_battle") && p.monster.rage >= 2) {
      var target = await this.chooseCard(p, p.deck.filter(function (c) {
        return c.def.kind === "交戦" && c.def.name_jp === GODZILLA_2023;
      }), "選擇最多 1 張「哥吉拉（2023）」交戰卡使其出現", true);
      if (target) {
        var destination = await this.chooseArea(p, this.battleAreas(p), "選擇「" + target.def.name_zh + "」出現的區域", false, true);
        p.deck.splice(p.deck.indexOf(target), 1);
        this.placeBattle(p, target, destination);
      }
      shuffle(p.deck);
    }
    if (hasFx(def, "strat_evolve_one")) await this.evolveChoice(p);
    if (hasFx(def, "strat_destroy_area_adj")) await this.destroyAdjacent(p, o, Infinity);
    if (hasFx(def, "strat_destroy_area_adj_le5")) await this.destroyAdjacent(p, o, 5);
    if (hasFx(def, "strat_opp_advance1")) this.advanceMonster(o, 1);
    if (hasFx(def, "strat_destroy_area15")) {
      for (var a = 1; a <= 5; a++) this.destroyBattle(o, a, p);
    }
    if (hasFx(def, "strat_repel_opp_if_rage_le2") && o.monster.rage <= 2) this.retreatMonster(o);
    if (hasFx(def, "strat_destroy_choice")) {
      var modes = [{ id: "le4", label: "破壞 1 張對手等級 4 以下的交戰卡" }];
      if (AREAS.filter(function (a) { return p.areas[a]; }).length >= 4) {
        modes.push({ id: "area", label: "指定 1 區，破壞該區及鄰接區的對手交戰卡" });
      }
      var req = { kind: "choose-option", player: p.idx, options: modes, prompt: "【哥吉拉大戰蝶龍】選擇 1 項" };
      var sel = modes.length > 1 ? await this.chooseOrDefault(req, modes[0]) : modes[0];
      if (modes.length > 1 && sel?.id === "area") await this.destroyAdjacent(p, o, Infinity);
      else await this.destroyChoice(p, o, 4, 1, "選擇 1 張對手等級 4 以下的交戰卡破壞");
    }
    if (hasFx(def, "strat_destroy_choice3")) {
      var choices = [{ id: "le4x3", label: "破壞 3 張對手等級 4 以下的交戰卡" }];
      if (p.monster.area >= 6) choices.push({ id: "le6x2", label: "【覺醒6】破壞 2 張對手等級 6 以下的交戰卡" });
      if (p.monster.area >= 8) choices.push({ id: "any1", label: "【覺醒8】破壞 1 張對手交戰卡" });
      var req4 = { kind: "choose-option", player: p.idx, options: choices, prompt: "【哥吉拉VS王者基多拉】選擇 1 項" };
      var sel4 = choices.length > 1 ? await this.chooseOrDefault(req4, choices[0]) : choices[0];
      if (sel4?.id === "any1" && p.monster.area >= 8) await this.destroyChoice(p, o, Infinity, 1, "選擇 1 張對手交戰卡破壞");
      else if (sel4?.id === "le6x2" && p.monster.area >= 6) await this.destroyChoice(p, o, 6, 2, "選擇 2 張對手等級 6 以下的交戰卡破壞");
      else await this.destroyChoice(p, o, 4, 3, "選擇 3 張對手等級 4 以下的交戰卡破壞");
    }
    if (hasFx(def, "strat_destroy3_revive")) {
      var mine = AREAS.filter(function (a) { return p.areas[a]; });
      var gradeAt = function (a) { return top(p.areas[a]).def.grade; };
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
        var battles = p.discard.filter(function (c) { return c.def.kind === "交戦"; });
        var highest = Math.max(...battles.map(function (c) { return c.def.grade; }));
        var revived = await this.chooseCard(p, battles.filter(function (c) { return c.def.grade === highest; }),
          "選擇棄牌區中 1 張等級最高的交戰卡");
        var zone = await this.chooseArea(p, this.battleAreas(p), "選擇「" + revived.def.name_zh + "」出現的區域", false, true);
        p.discard.splice(p.discard.indexOf(revived), 1);
        this.placeBattle(p, revived, zone);
      }
    }
    if (hasFx(def, "strat_keep1_destroy_rest")) {
      if (this.monsterGrade(p) >= 3) {
        var keepMe = await this.chooseKeepOne(p, "選擇 1 張要留在場上的交戰卡");
        var keepOpp = await this.chooseKeepOne(o, "選擇 1 張要留在場上的交戰卡");
        for (var ar of AREAS) {
          if (ar !== keepMe) this.destroyBattle(p, ar);
          if (ar !== keepOpp) this.destroyBattle(o, ar, p);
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
    if (!this.battleAreas(p).includes(area)) throw new Error("請選擇自己的怪獸所在區域以外的區域");
    if (!this.canPlayBattle(p, card)) {
      throw new Error("等級 " + this.effectiveBattleGrade(card, p) + " 超過對手怪獸所在區域 " + this.opp(p).monster.area);
    }
    this.removeFromHand(p, uid);
    this.placeBattle(p, card, area);
    await this.resolveAbilities();
    return true;
  };

  Game.prototype.playStrategy = async function (p, uid) {
    this.requireMain(p);
    var card = p.hand[this.findInHand(p, uid)];
    if (!card) throw new Error("手牌中沒有這張卡");
    if (card.def.kind !== "戦略") throw new Error("這不是戰略卡");
    if (!this.canPlayStrategy(p, card)) throw new Error("等級超過自身怪獸所在區域，或戰略卡放置區已滿");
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
    this.removeFromHand(p, uid);
    p.discard.push(card);
    this.logMsg(p.name + " 捨棄怪獸卡「" + card.def.name_zh + "」獲得怒氣。");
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
    this.removeFromHand(p, uid);
    p.monsterPlayed = true;
    p.monster.stack.push(card);
    if (mode === "burst") card.burstDiscard = true;
    this.logMsg(p.name + " 使「" + card.def.name_zh + "」" + (mode === "burst" ? "以【強襲】" : "") + "成為新的進攻怪獸。");
    this.gainRage(p, 1);
    this.queueMonsterAppear(p, card);
    await this.resolveAbilities();
    return true;
  };

  Game.prototype.doAdvance = async function (p, uid) {
    this.requireMain(p);
    if (p.advanced) throw new Error("本回合已進攻過");
    if (!this.canAdvance(p)) throw new Error("對手的機械王者基多拉阻擋進攻（同一縱列）");
    var card = this.removeFromHand(p, uid);
    if (!card) throw new Error("手牌中沒有這張卡");
    p.advanced = true;
    p.discard.push(card);
    this.logMsg(p.name + " 捨棄「" + card.def.name_zh + "」發動進攻（進攻圖示 " + card.def.advance_icon + "）。");
    var moved = this.advanceMonster(p, card.def.advance_icon, card);
    await this.resolveAbilities();
    return moved;
  };

  // ---- repel / end / turn flow ----
  Game.prototype.retreatMonster = function (p) {
    if (p.monster.area < 6) return;
    p.monster.area = FRONT_BACK[p.monster.area];
    this.logMsg(p.name + " 的怪獸退至區域 " + p.monster.area + "。");
    this.destroyBattle(p, p.monster.area, p, "crush");
  };

  Game.prototype.repelMonster = function (victim) {
    var cur = this.monsterDef(victim);
    this.logMsg(victim.name + " 的怪獸被擊退！");
    this.retreatMonster(victim);
    var next = victim.monsterDeck.find(function (c) {
      return c.def.grade === cur.grade + 1 && c.def.traits.some(function (t) { return cur.traits.includes(t); });
    });
    if (!next) {
      this.logMsg(victim.name + " 無法從怪獸牌組叫出等級 " + (cur.grade + 1) + " 的怪獸。");
      this.endGame(this.opp(victim).idx, "repel");
      return;
    }
    victim.monsterDeck.splice(victim.monsterDeck.indexOf(next), 1);
    victim.monster.stack.push(next);
    this.logMsg(victim.name + " 叫出新的進攻怪獸「" + next.def.name_zh + "」。");
    this.queueMonsterAppear(victim, next);
  };

  Game.prototype.endMainPhase = async function () {
    var s = this.state;
    if (s.over) return;
    var p = s.players[s.current], o = this.opp(p);
    this.requireMain(p);
    s.phase = "repel";
    this.logMsg("— 擊退階段 —");
    var defender = this.monsterDef(o);
    if (hasFx(defender, "repel_start_destroy_same_col_le6") && o.monster.area >= p.monster.area) {
      this.queueAbility(o, "「" + defender.name_zh + "」【壓倒】", () => {
        for (var area of COL[o.monster.area]) {
          var stack = p.areas[area];
          if (stack && top(stack).def.grade <= 6) this.destroyBattle(p, area, o);
        }
      });
    }
    for (let area of AREAS) {
      var stack = o.areas[area];
      if (stack && hasFx(top(stack).def, "repel_start_self_destruct_if_no_strategy") && !o.strategies.some(Boolean)) {
        this.queueAbility(o, "區域 " + area + "「哥吉拉（1995）」", () => {
          this.logMsg(o.name + " 的戰略卡放置區沒有卡，自己的交戰卡全被破壞。");
          for (var target of AREAS) this.destroyBattle(o, target);
        });
      }
    }
    await this.resolveAbilities();
    if (s.over) return;
    var total = this.repelTotal(p);
    var threat = this.monsterThreat(o);
    this.logMsg(p.name + " 擊退力合計 " + total + " vs " + o.name + " 怪獸威脅度 " + threat + "。");
    if (total >= threat) {
      this.repelMonster(o);
      await this.resolveAbilities();
    } else {
      this.logMsg("擊退力不足，怪獸未被擊退。");
    }
    if (s.over) return;
    s.phase = "end";
    this.logMsg("— 結束階段 —");
    var def = this.monsterDef(p);
    if (hasFx(def, "end_advance_if_rage3") && p.monster.rage >= 3) {
      this.queueAbility(p, "「" + def.name_zh + "」前進", async () => {
        var req = { kind: "yes-no", player: p.idx, prompt: "要使「" + def.name_zh + "」前進 1 區嗎？" };
        if ((await this.chooseOrDefault(req, { yes: false }))?.yes) this.advanceMonster(p, 1);
      });
    }
    if (hasFx(def, "end_swap_draw") && p.monster.area >= o.monster.area) {
      this.queueAbility(p, "「" + def.name_zh + "」【壓倒】", async () => {
        var card = await this.chooseCard(p, p.hand.filter(function (c) { return c.def.kind === "交戦"; }),
          "可公開 1 張手牌交戰卡置於牌庫底，以抽 1 張牌", true, true);
        if (card) {
          this.removeFromHand(p, card.uid);
          p.deck.push(card);
          this.logMsg(p.name + " 公開「" + card.def.name_zh + "」並置於牌庫底。");
          this.logMsg(p.name + " 抽 " + this.drawCards(p, 1) + " 張牌。");
        }
      });
    }
    for (let burst of p.monster.stack.filter(function (c) { return c.burstDiscard; })) {
      this.queueAbility(p, "「" + burst.def.name_zh + "」【強襲】結束", () => {
        p.monster.stack.splice(p.monster.stack.indexOf(burst), 1);
        delete burst.burstDiscard;
        p.discard.push(burst);
        this.logMsg("【強襲】「" + burst.def.name_zh + "」在結束階段被捨棄。");
      });
    }
    await this.resolveAbilities();
    if (s.over) return;
    if (p.monster.area <= 7) this.advanceMonster(p, 1);
    await this.resolveAbilities();
    if (s.over) return;
    if (p.hand.length < 5) {
      var drawn = this.drawCards(p, 5 - p.hand.length);
      this.logMsg(p.name + " 補抽 " + drawn + " 張牌，手牌剩 " + p.hand.length + " 張。");
    }
    s.turn++;
    s.current = o.idx;
    await this.beginTurn();
  };

  Game.prototype.surrender = function (idx) {
    if (this.state.over) return;
    this.state.surrendered = idx;
    this.logMsg(this.state.players[idx].name + " 投降！");
    this.endGame(idx === 0 ? 1 : 0, "surrender");
  };

  Game.prototype.endGame = function (winnerIdx, reason) {
    var s = this.state;
    if (s.over) return;
    s.over = true; s.winner = winnerIdx;
    s.winReason = reason === "advance" ? "進攻勝利" : reason === "repel" ? "擊退勝利" :
      reason === "surrender" ? "對手投降" : reason;
    this.logMsg("★ " + s.players[winnerIdx].name + " 獲勝（" + s.winReason + "）！");
  };

  // legal action summary for UI/AI
  Game.prototype.legalActions = function (p) {
    var acts = { battles: [], strategies: [], monsters: [], rageSources: [], canAdvance: false };
    var self = this;
    p.hand.forEach(function (c) {
      if (c.def.kind === "交戦" && self.canPlayBattle(p, c)) acts.battles.push(c.uid);
      if (c.def.kind === "戦略" && self.canPlayStrategy(p, c)) acts.strategies.push(c.uid);
      if (c.def.kind === "怪獣" && !p.monsterPlayed && self.canPlayMonster(p, c)) acts.monsters.push(c.uid);
      if (c.def.kind === "怪獣") acts.rageSources.push(c.uid);
    });
    acts.canAdvance = !p.advanced && this.canAdvance(p) && p.hand.length > 0;
    return acts;
  };

  Game.prototype.snapshot = function (viewerIdx) {
    viewerIdx = viewerIdx || 0;
    var s = this.state;
    function pubPlayer(p, isSelf) {
      return {
        idx: p.idx, deckId: p.deckId, name: p.name,
        deckCount: p.deck.length, monsterDeckCount: p.monsterDeck.length,
        handCount: p.hand.length, hand: isSelf ? p.hand.map(handView) : null,
        discard: p.discard.map(function (c) { return { num: c.num, name_zh: c.def.name_zh }; }),
        areas: [1, 2, 3, 4, 5, 6, 7, 8].map(function (a) {
          var st = p.areas[a];
          if (!st) return null;
          return { area: a, top: stackView(top(st)), under: st.length - 1 };
        }),
        monster: {
          area: p.monster.area, rage: p.monster.rage,
          top: stackView(top(p.monster.stack)), under: p.monster.stack.slice(0, -1).map(stackView),
        },
        strategies: p.strategies.map(function (x) { return x ? stackView(x.card) : null; }),
        monsterPlayed: p.monsterPlayed, advanced: p.advanced,
      };
    }
    function stackView(c) {
      return { uid: c.uid, num: c.num, name_zh: c.def.name_zh, name_jp: c.def.name_jp, kind: c.def.kind_zh, grade: c.def.grade, advance_icon: c.def.advance_icon, threat: c.def.threat, counter_power: c.def.counter_power, color_zh: c.def.color_zh, text_zh: c.def.text_zh, text_jp: c.def.text_jp, image: c.def.image };
    }
    return {
      turn: s.turn, current: s.current, phase: s.phase, over: s.over,
      winner: s.winner, winReason: s.winReason,
      players: [pubPlayer(s.players[0], viewerIdx === 0), pubPlayer(s.players[1], viewerIdx === 1)],
      log: this.log.slice(-120),
    };
  };

  Game.prototype.snapshotFor = function (viewerIdx) {
    return this.snapshot(viewerIdx);
  };

  root.GodzillaEngine = { Game: Game, handView: handView, sameColumn: sameColumn, adjacent: adjacent };
  if (typeof module !== "undefined" && module.exports) module.exports = root.GodzillaEngine;
})(typeof window !== "undefined" ? window : globalThis);
