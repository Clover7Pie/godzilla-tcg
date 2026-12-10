/* Godzilla Card Game - Phase 1 engine (Comprehensive Rules ver. 1.07, 2026-12-10).
 * Pure logic, no DOM. Works in browser (window.GodzillaEngine) and Node (module.exports).
 * Assumptions (rules text silent or ambiguous), noted in README/phase1 notes:
 *  - Deck-out on a forced draw = loss.
 *  - Rage belongs to the attacking-monster slot and persists across monster
 *    changes; it resets only at its owner's start phase (7.2.4).
 *  - BP02-045 threat bonus counts +3000 while the opponent's current monster is grade I.
 *  - SD01-012's "move on monster appear" and BP01-059's discard-triggered appear
 *    are NOT automated (shown as manual notes); everything else tagged in
 *    phase1_cards.json has an engine handler.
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

  function Game(cards, decks, opts) {
    this.cards = {}; // number -> card def
    cards.forEach(function (c) { this.cards[c.id || c.number] = c; }, this);
    this.decks = decks; // {decks:[...]}
    this.opts = opts || {};
    this.log = [];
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
    var p0 = this.newPlayer(0, dA), p1 = this.newPlayer(1, dB);
    this.state = {
      players: [p0, p1], turn: 1, current: (firstIdx == null ? (Math.random() < 0.5 ? 0 : 1) : firstIdx),
      phase: "main", winner: null, winReason: null, over: false, surrendered: null,
    };
    var self = this;
    [p0, p1].forEach(function (p) {
      self.drawCards(p, 5, true);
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

  Game.prototype.drawCards = function (p, n, opening) {
    // 1.07 has no deck-out loss (win/loss is 1.2.1-1.2.4 only): drawing from an
    // empty deck simply draws nothing.
    for (var i = 0; i < n; i++) {
      if (!p.deck.length) return;
      p.hand.push(p.deck.shift());
    }
  };

  Game.prototype.beginTurn = function () {
    var s = this.state, p = s.players[s.current], o = this.opp(p);
    // 7.2.2 draw = opponent monster grade
    var n = this.monsterGrade(o);
    this.logMsg("— 第 " + s.turn + " 回合：" + p.name + " 的回合 —");
    this.drawCards(p, n);
    if (s.over) return;
    this.logMsg(p.name + " 抽 " + n + " 張牌（對手怪獸等級 " + n + "）。");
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
    s.phase = "main";
    this.logMsg("主要階段開始。");
  };

  // ---- stats ----
  Game.prototype.monsterGrade = function (p) { return top(p.monster.stack).def.grade; };
  Game.prototype.monsterDef = function (p) { return top(p.monster.stack).def; };
  Game.prototype.monsterThreat = function (p, viewerIdx) {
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
      var n = m.stack.slice(0, -1).filter(function (c) { return c.num === (def.id || def.number); }).length;
      t += 3000 * n;
    }
    if (hasFx(def, "threat_opp_grade1") && this.monsterGrade(o) === 1) t += 3000;
    // SD04-006: opponent's turn, +5000 per Destoroyah battle in your areas
    if (viewerIdx !== undefined && viewerIdx !== p.idx) {
      p.strategies.forEach(function (slot) {
        if (slot && hasFx(slot.card.def, "threat_per_destroya")) {
          var cnt = 0;
          for (var a = 1; a <= 8; a++) {
            var st = p.areas[a];
            if (st && hasTrait(top(st).def, "破壞獸")) cnt++;
          }
          t += 5000 * cnt;
        }
      });
    }
    return t;
  };

  Game.prototype.battleCP = function (p, area, viewerIdx) {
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
    if (hasFx(def, "cp_area8_aura")) {
      // SD01-010: boosts OTHER battle cards in area 8 (handled in repelTotal caller)
    }
    if (hasFx(def, "block_advance_same_col") && sameColumn(area, o.monster.area)) cp += 3000;
    return cp;
  };

  Game.prototype.repelTotal = function (p) {
    var total = 0, self = this, o = this.opp(p);
    for (var a = 1; a <= 8; a++) {
      var st = p.areas[a];
      if (!st) continue;
      var cp = this.battleCP(p, a);
      // SD01-010 aura: other battle cards in area 8
      if (a === 8) {
        var aura = 0;
        for (var b = 1; b <= 8; b++) {
          if (b === 8) continue;
          var st2 = p.areas[b];
          if (st2 && hasFx(top(st2).def, "cp_area8_aura")) {
            var cond1 = p.monster.rage >= 2, cond2 = p.monster.area >= 6;
            if (cond1 && cond2) aura += 10000; else if (cond1 || cond2) aura += 5000;
          }
        }
        cp += aura;
      }
      total += cp;
    }
    // SD04-004 overwhelm: +10000 if a Godzilla VS Destoroyah strategy is placed
    // and this monster is in same-or-further area than opponent monster
    if (hasFx(this.monsterDef(p), "repel_bonus_vs_strategy") &&
        p.monster.area >= o.monster.area) {
      var hasVS = p.strategies.some(function (s) {
        return s && (s.card.num === "BP01-062" || s.card.num === "BP01-065" || s.card.num === "SD04-006");
      });
      if (hasVS) total += 10000;
    }
    // BP01-062: +10000 per copy while a Destoroyah battle is in your areas
    p.strategies.forEach(function (s) {
      if (s && hasFx(s.card.def, "strat_repel_bonus_10000")) {
        var hasD = false;
        for (var a2 = 1; a2 <= 8; a2++) {
          var st3 = p.areas[a2];
          if (st3 && hasTrait(top(st3).def, "破壞獸")) { hasD = true; break; }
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
    if (hasFx(def, "play_grade_minus1_if_advancing") && this.state && this.advancingFlag === p.idx) g -= 1;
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
  Game.prototype.canPlayMonster = function (p, card) {
    var cur = this.monsterDef(p);
    var shared = card.def.traits.some(function (t) { return cur.traits.indexOf(t) >= 0; });
    if (!shared) return false;
    var burst = null;
    if (hasFx(card.def, "burst1")) burst = 1;
    else if (hasFx(card.def, "burst2")) burst = 2;
    else if (hasFx(card.def, "burst3")) burst = 3;
    if (burst !== null) return this.monsterGrade(p) === burst;
    return card.def.grade === this.monsterGrade(p);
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
  Game.prototype.evolveOptions = function (p) {
    var out = [];
    for (var a = 1; a <= 8; a++) {
      var st = p.areas[a];
      if (!st) continue;
      var def = top(st).def;
      var evo = null;
      if (hasFx(def, "evolve_mothra5")) evo = { trait: "摩斯拉", maxGrade: 5 };
      else if (hasFx(def, "evolve_battra6")) evo = { trait: "巴特拉", maxGrade: 6 };
      else if (hasFx(def, "evolve_destroya6")) evo = { trait: "破壞獸", maxGrade: 6 };
      else if (hasFx(def, "evolve_destroya8")) evo = { trait: "破壞獸", maxGrade: 8 };
      else if (hasFx(def, "evolve_little5")) evo = { trait: "小哥吉拉", maxGrade: 5 };
      if (!evo) continue;
      if (st.evolvedThisTurn) continue;
      var target = p.deck.filter(function (c) {
        return c.def.kind === "交戦" && hasTrait(c.def, evo.trait) && c.def.grade <= evo.maxGrade;
      })[0];
      if (target) out.push({ area: a, card: target, base: def });
    }
    return out;
  };

  // ---- choice helper ----
  Game.prototype.choose = async function (req) {
    if (!this.chooser) throw new Error("no chooser for " + req.kind);
    return await this.chooser.choose(req);
  };
  Game.prototype.chooseOrDefault = async function (req, def) {
    try { return await this.choose(req); } catch (e) { return def; }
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

  Game.prototype.discardTo = function (p, n, chooserPlayer) {
    // make player p discard down to n cards in hand (auto: lowest value first for AI;
    // human chooser picks)
    return (async function () {
      while (p.hand.length > n) {
        var req = {
          kind: "discard-to", player: p.idx, targetCount: n, hand: p.hand.map(handView),
          prompt: "選擇 1 張手牌捨棄（需剩 " + n + " 張）",
        };
        var sel = await this.choose(req);
        var card = this.removeFromHand(p, sel.uid);
        if (!card) card = p.hand.pop();
        p.discard.push(card);
        this.logMsg(p.name + " 捨棄「" + card.def.name_zh + "」。");
      }
    }).call(this);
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

  Game.prototype.destroyBattle = async function (owner, area, opts) {
    opts = opts || {};
    var stack = owner.areas[area];
    if (!stack) return;
    owner.areas[area] = null;
    var topCard = top(stack);
    var toBottom = hasFx(topCard.def, "to_bottom_on_destroy") && !opts.ignoreBottom;
    if (toBottom) {
      owner.deck.push(topCard);
      this.logMsg("「" + topCard.def.name_zh + "」被破壞時改為置於牌庫底。");
      stack.slice(0, -1).forEach(function (c) { owner.discard.push(c); });
    } else {
      stack.forEach(function (c) { owner.discard.push(c); });
      this.logMsg(owner.name + " 區域 " + area + " 的「" + topCard.def.name_zh + "」被破壞。");
    }
    if (!opts.noCounter && hasFx(topCard.def, "counterattack_return_kg")) {
      var kg = owner.discard.filter(function (c) {
        return c.def.kind === "怪獣" && hasTrait(c.def, "王者基多拉");
      })[0];
      if (kg) {
        owner.discard.splice(owner.discard.indexOf(kg), 1);
        owner.hand.push(kg);
        this.logMsg("【逆襲】「" + topCard.def.name_zh + "」：" + owner.name + " 將棄牌區的「" + kg.def.name_zh + "」返回手牌。");
      }
    }
  };

  Game.prototype.advanceMonster = async function (p, steps, viaInvasion) {
    // returns true if the monster actually advanced at least once
    var moved = false;
    for (var i = 0; i < steps; i++) {
      if (this.state.over) return moved;
      var area = p.monster.area;
      if (area >= 8) {
        var o = this.opp(p);
        var blocked = !!o.areas[8];
        if (!viaInvasion || blocked) {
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
      await this.onMonsterAdvanced(p, viaInvasion);
      if (this.state.over) return moved;
    }
    return moved;
  };

  Game.prototype.onMonsterAdvanced = async function (p, viaInvasion) {
    var def = this.monsterDef(p), o = this.opp(p);
    if (hasFx(def, "advance_mill1")) this.mill(p, 1);
    if (viaInvasion) {
      if (hasFx(def, "advance_opp_discard2_if_rage2") && p.monster.rage >= 2) {
        await this.discardTo(o, 2);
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
      if (hasFx(def, "advance_rage_plus1_if_discarded") && this.lastAdvanceDiscardedMonster) {
        await this.gainRage(p, 1, true);
      }
      if (hasFx(def, "advance_evolve_one")) {
        await this.evolveChoice(p, 1);
      }
      if (hasFx(def, "advance_put_destroya_under_deck")) {
        var d = p.discard.filter(function (c) { return c.def.kind === "交戦" && hasTrait(c.def, "破壞獸"); })[0];
        if (d) {
          p.discard.splice(p.discard.indexOf(d), 1);
          p.deck.push(d);
          this.logMsg(p.name + " 將棄牌區的「" + d.def.name_zh + "」置於牌庫底。");
        }
      }
      if (hasFx(def, "advance_search_burst3")) {
        var t = p.deck.filter(function (c) { return c.num === "SD01-006"; })[0];
        if (t) {
          p.deck.splice(p.deck.indexOf(t), 1);
          p.hand.push(t);
          shuffle(p.deck);
          this.logMsg(p.name + " 從牌庫找到「哥吉拉(2023)」【強襲】加入手牌。");
        }
      }
      if (hasFx(def, "advance_discard_destroy")) {
        var battles = p.hand.filter(function (c) { return c.def.kind === "交戦"; });
        if (battles.length) {
          var req = { kind: "discard-one-battle", player: p.idx, hand: battles.map(handView), prompt: "捨棄 1 張交戰卡，破壞所有等級在其以下的對手交戰卡" };
          var sel = await this.choose(req);
          var dc = this.removeFromHand(p, sel.uid) || battles[0];
          if (dc && this.findInHand(p, dc.uid) >= 0) this.removeFromHand(p, dc.uid);
          p.discard.push(dc);
          this.logMsg(p.name + " 捨棄「" + dc.def.name_zh + "」（等級 " + dc.def.grade + "）。");
          for (var a = 1; a <= 8; a++) {
            var st = o.areas[a];
            if (st && top(st).def.grade <= dc.def.grade) await this.destroyBattle(o, a);
          }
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
      if (hasFx(def, "indestructible_rage3") && victim.monster.rage >= 3 && a >= 1 && a <= 5) continue;
      options.push({ area: a, uid: top(st).uid, label: "區域 " + a + "「" + def.name_zh + "」（等級 " + def.grade + "）" });
    }
    if (!options.length) { this.logMsg("沒有可破壞的目標。"); return; }
    var req = { kind: "destroy-targets", player: actor.idx, options: options, max: maxCount, prompt: prompt };
    var sel = await this.choose(req);
    var areas = (sel.areas || []).slice(0, maxCount);
    for (var i = 0; i < areas.length; i++) await this.destroyBattle(victim, areas[i]);
  };

  Game.prototype.evolveChoice = async function (p, count) {
    for (var k = 0; k < count; k++) {
      var opts = this.evolveOptions(p);
      if (!opts.length) return;
      var req = {
        kind: "evolve", player: p.idx,
        options: opts.map(function (o) {
          return { area: o.area, uid: o.card.uid, label: "區域 " + o.area + "「" + o.base.name_zh + "」→「" + o.card.def.name_zh + "」" };
        }),
        prompt: "選擇 1 張交戰卡進化（可跳過）", skippable: true,
      };
      var sel = await this.chooseOrDefault(req, { skip: true });
      if (!sel || sel.skip || sel.area == null) return;
      await this.doEvolve(p, sel.area);
    }
  };

  Game.prototype.doEvolve = async function (p, area) {
    var opts = this.evolveOptions(p).filter(function (o) { return o.area === area; });
    if (!opts.length) return false;
    var target = opts[0].card;
    p.deck.splice(p.deck.indexOf(target), 1);
    var stack = p.areas[area];
    stack.push(target);
    stack.evolvedThisTurn = true;
    shuffle(p.deck);
    this.logMsg(p.name + " 區域 " + area + " 的「" + opts[0].base.name_zh + "」進化為「" + target.def.name_zh + "」！");
    await this.onBattleAppear(p, target, area, true);
    return true;
  };

  Game.prototype.gainRage = async function (p, n, silent) {
    n = n || 1;
    for (var i = 0; i < n; i++) {
      p.monster.rage++;
      this.logMsg(p.name + " 的怪獸怒氣 +" + 1 + "（現在 " + p.monster.rage + "）。");
      await this.onRageGain(p);
    }
  };

  Game.prototype.onRageGain = async function (p) {
    var o = this.opp(p);
    // BP01-003: mill 1, if monster destroy opp battle <= 6
    if (hasFx(this.monsterDef(p), "rage_gain_mill_destroy_le6")) {
      var milled = this.mill(p, 1);
      if (milled.length && milled[0].def.kind === "怪獣") {
        await this.destroyChoice(p, o, 6, 1, "磨到怪獸卡！選擇 1 張對手等級 6 以下的交戰卡破壞");
      }
    }
    // SD01-013 strategy trigger
    var triggers = p.strategies.filter(function (s) { return s && hasFx(s.card.def, "strat_rage_trigger_destroy_le6"); });
    for (var i = 0; i < triggers.length; i++) {
      await this.destroyChoice(p, o, 6, 1, "【銀座毀滅】選擇 1 張對手等級 6 以下的交戰卡破壞");
    }
  };

  // ---- appear triggers ----
  Game.prototype.onBattleAppear = async function (p, card, area, evolved) {
    var def = card.def, o = this.opp(p);
    if (hasFx(def, "appear_opp_rage_minus1_if_rage2") && p.monster.rage >= 2) {
      o.monster.rage = Math.max(0, o.monster.rage - 1);
      this.logMsg(o.name + " 的怪獸怒氣 -1。");
    }
    if (hasFx(def, "appear_rage_minus1_if_area8") && area === 8 && p.monster.area >= 4) {
      o.monster.rage = Math.max(0, o.monster.rage - 1);
      this.logMsg(o.name + " 的怪獸怒氣 -1。");
    }
    if (hasFx(def, "appear_draw1_if_evolved") && evolved) { this.drawCards(p, 1); this.logMsg(p.name + " 抽 1 張牌。"); }
    if (hasFx(def, "appear_draw2_discard2") || (hasFx(def, "appear_draw2_discard2_if_evolved") && evolved)) {
      this.drawCards(p, 2);
      this.logMsg(p.name + " 抽 2 張牌。");
      await this.discardTo(p, p.hand.length - 2);
    }
    if (hasFx(def, "appear_mill3_overwhelm") && p.monster.area >= o.monster.area) this.mill(p, 3);
    if (hasFx(def, "appear_evolve_fetch_strategy") && evolved) {
      var s = p.discard.filter(function (c) { return c.num === "BP01-062" || c.num === "BP01-065" || c.num === "SD04-006"; })[0];
      var free = p.strategies.some(function (x) { return !x; });
      if (s && free) {
        p.discard.splice(p.discard.indexOf(s), 1);
        var slot = p.strategies[0] ? 1 : 0;
        p.strategies[slot] = { card: s, placedTurn: this.state.turn };
        this.logMsg(p.name + " 從棄牌區取出「" + s.def.name_zh + "」放置並發動。");
        await this.resolveStrategy(p, s, true);
      }
    }
  };

  Game.prototype.onMonsterAppear = async function (p, card) {
    var def = card.def, o = this.opp(p);
    if (hasFx(def, "appear_opp_discard_to_4")) await this.discardTo(o, 4);
    if (hasFx(def, "appear_destroy_le4")) await this.destroyChoice(p, o, 4, 1, "選擇 1 張對手等級 4 以下的交戰卡破壞");
    if (hasFx(def, "appear_destroy_same_col")) {
      for (var a = 1; a <= 8; a++) {
        var st = o.areas[a];
        if (st && sameColumn(a, p.monster.area)) await this.destroyBattle(o, a);
      }
    }
    if (hasFx(def, "appear_destroy_all_le3")) {
      for (var a = 1; a <= 8; a++) {
        var s1 = p.areas[a], s2 = o.areas[a];
        if (s1 && top(s1).def.grade <= 3) await this.destroyBattle(p, a);
        if (s2 && top(s2).def.grade <= 3) await this.destroyBattle(o, a);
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
      var n = p.monster.area, revealed = [];
      for (var i = 0; i < n && p.deck.length; i++) revealed.push(p.deck.shift());
      var pick = revealed.filter(function (c) { return c.def.kind === "怪獣" && hasTrait(c.def, "哥吉拉") && c.def.color === "赤"; })[0];
      if (pick) {
        revealed.splice(revealed.indexOf(pick), 1);
        p.hand.push(pick);
        this.logMsg(p.name + " 從牌庫頂找到「" + pick.def.name_zh + "」加入手牌。");
      }
      revealed.forEach(function (c) { p.deck.push(c); });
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
          if (st2) options.push({ area: a2, uid: top(st2).uid, grade: top(st2).def.grade, label: "區域 " + a2 + "「" + top(st2).def.name_zh + "」（等級 " + top(st2).def.grade + "）" });
        }
        if (options.length) {
          var req = { kind: "destroy-by-grade", player: p.idx, options: options, budget: budget, prompt: "磨到等級 " + budget + " 的卡。選擇對手交戰卡破壞（等級合計不超過 " + budget + "）" };
          var sel = await this.choose(req);
          var chosen = (sel.areas || []).filter(function (ar) {
            var st3 = o.areas[ar];
            return st3 && top(st3).def.grade <= budget;
          });
          var sum = 0;
          for (var j = 0; j < chosen.length; j++) {
            var st4 = o.areas[chosen[j]];
            if (!st4) continue;
            if (sum + top(st4).def.grade > budget) continue;
            sum += top(st4).def.grade;
            await this.destroyBattle(o, chosen[j]);
          }
        }
      }
    }
    if (hasFx(def, "appear_stack_same")) {
      var same = p.discard.filter(function (c) { return c.num === card.num; });
      same.forEach(function (c) {
        p.discard.splice(p.discard.indexOf(c), 1);
        p.monster.stack.splice(p.monster.stack.length - 1, 0, c);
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
      else if (sel2.id === "discard3") await this.discardTo(o, 3);
      else this.mill(p, 3);
    }
    if (hasFx(def, "appear_revive_evolve2")) {
      var evos = p.discard.filter(function (c) {
        return c.def.kind === "交戦" && c.def.grade <= 4 &&
          ["evolve_mothra5", "evolve_battra6", "evolve_destroya6", "evolve_destroya8", "evolve_little5"]
            .some(function (t) { return hasFx(c.def, t); });
      }).slice(0, 2);
      var adj = [];
      for (var a3 = 1; a3 <= 8; a3++) if (adjacent(a3, p.monster.area) && !p.areas[a3]) adj.push(a3);
      for (var k = 0; k < evos.length && adj.length; k++) {
        var c2 = evos[k];
        p.discard.splice(p.discard.indexOf(c2), 1);
        var area = adj.shift();
        p.areas[area] = [c2];
        this.logMsg(p.name + " 從棄牌區使「" + c2.def.name_zh + "」在區域 " + area + " 登場。");
        await this.onBattleAppear(p, c2, area, false);
      }
    }
    if (hasFx(def, "appear_return_vs_strategy")) {
      var vs = p.discard.filter(function (c) { return c.num === "BP01-062" || c.num === "BP01-065" || c.num === "SD04-006"; })[0];
      if (vs) {
        p.discard.splice(p.discard.indexOf(vs), 1);
        p.hand.push(vs);
        this.logMsg(p.name + " 將棄牌區的「" + vs.def.name_zh + "」返回手牌。");
      }
    }
    if (hasFx(def, "appear_discard_strategy_rage_minus1")) {
      var strats = p.hand.filter(function (c) { return c.def.kind === "戦略"; });
      if (strats.length) {
        var req3 = { kind: "discard-one-strategy", player: p.idx, hand: strats.map(handView), prompt: "可捨棄 1 張戰略卡，使對手怒氣 -1（可跳過）", skippable: true };
        var sel3 = await this.chooseOrDefault(req3, { skip: true });
        if (sel3 && !sel3.skip && sel3.uid) {
          var dc = this.removeFromHand(p, sel3.uid);
          if (dc) {
            p.discard.push(dc);
            o.monster.rage = Math.max(0, o.monster.rage - 1);
            this.logMsg(p.name + " 捨棄「" + dc.def.name_zh + "」，" + o.name + " 的怪獸怒氣 -1。");
          }
        }
      }
    }
    if (hasFx(def, "appear_opp_grade1_rage_minus1")) {
      // SD03-006 is a battle card; handled in onBattleAppear path below
    }
  };

  // strategy resolution (when placed; `fromDiscard` skips grade check)
  Game.prototype.resolveStrategy = async function (p, card, fromDiscard) {
    var def = card.def, o = this.opp(p);
    if (hasFx(def, "strat_destroy_same_col")) {
      for (var a = 1; a <= 8; a++) {
        var st = o.areas[a];
        if (st && sameColumn(a, p.monster.area)) await this.destroyBattle(o, a);
      }
    }
    if (hasFx(def, "strat_opp_discard_to_2")) await this.discardTo(o, 2);
    if (hasFx(def, "strat_search_godzilla_battle")) {
      if (p.monster.rage >= 2) {
        var t = p.deck.filter(function (c) { return c.def.kind === "交戦" && c.def.name_jp === "ゴジラ(2023)"; })[0];
        if (t) {
          p.deck.splice(p.deck.indexOf(t), 1);
          shuffle(p.deck);
          var freeAreas = [];
          for (var a2 = 1; a2 <= 8; a2++) if (!p.areas[a2]) freeAreas.push(a2);
          if (freeAreas.length) {
            var area = freeAreas[freeAreas.length - 1];
            p.areas[area] = [t];
            this.logMsg(p.name + " 從牌庫找到「哥吉拉(2023)」交戰卡，在區域 " + area + " 登場。");
            await this.onBattleAppear(p, t, area, false);
          } else { p.hand.push(t); this.logMsg("沒有空格區域，改為加入手牌。"); }
        }
      } else this.logMsg("怒氣未滿 2，「哥吉拉出現」沒有效果。");
    }
    if (hasFx(def, "strat_evolve_one")) await this.evolveChoice(p, 1);
    if (hasFx(def, "strat_destroy_area_adj") || hasFx(def, "strat_destroy_area_adj_le5")) {
      var maxG = hasFx(def, "strat_destroy_area_adj_le5") ? 5 : 99;
      var req = { kind: "choose-area", player: p.idx, prompt: "指定對手 1 個區域，破壞該區域及其鄰接區域的交戰卡" + (maxG < 99 ? "（等級 " + maxG + " 以下）" : "") };
      var sel = await this.choose(req);
      var target = sel.area;
      var areas = [target].concat([1, 2, 3, 4, 5, 6, 7, 8].filter(function (x) { return adjacent(x, target); }));
      for (var i = 0; i < areas.length; i++) {
        var st2 = o.areas[areas[i]];
        if (st2 && top(st2).def.grade <= maxG) await this.destroyBattle(o, areas[i]);
      }
    }
    if (hasFx(def, "strat_opp_advance1")) {
      this.logMsg("「哥吉拉登陸」：對手的怪獸前進 1 區。");
      await this.advanceMonster(o, 1, false);
    }
    if (hasFx(def, "strat_destroy_area15")) {
      for (var a3 = 1; a3 <= 5; a3++) if (o.areas[a3]) await this.destroyBattle(o, a3);
    }
    if (hasFx(def, "strat_repel_opp_if_rage_le2")) {
      if (o.monster.rage <= 2) {
        this.logMsg("「氧氣破壞者」：對手怒氣在 2 以下，如同擊退一般移動對手怪獸。");
        await this.repelMonster(o, p);
      } else this.logMsg("對手怒氣超過 2，「氧氣破壞者」沒有效果。");
    }
    if (hasFx(def, "strat_destroy_choice")) {
      var req2 = {
        kind: "choose-option", player: p.idx,
        options: [
          { id: "le4", label: "破壞 1 張對手等級 4 以下的交戰卡" },
          { id: "area", label: "我方區域有 4 張以上交戰卡時：指定 1 區，破壞該區及鄰接區的對手交戰卡" },
        ],
        prompt: "【哥吉拉×美加基拉斯】選擇 1 項",
      };
      var sel2 = await this.choose(req2);
      if (sel2.id === "le4") await this.destroyChoice(p, o, 4, 1, "選擇 1 張對手等級 4 以下的交戰卡破壞");
      else {
        var cnt = 0;
        for (var a4 = 1; a4 <= 8; a4++) if (p.areas[a4]) cnt++;
        if (cnt >= 4) {
          var req3 = { kind: "choose-area", player: p.idx, prompt: "指定對手 1 個區域，破壞該區域及其鄰接區域的交戰卡" };
          var sel3 = await this.choose(req3);
          var areas2 = [sel3.area].concat([1, 2, 3, 4, 5, 6, 7, 8].filter(function (x) { return adjacent(x, sel3.area); }));
          for (var j = 0; j < areas2.length; j++) if (o.areas[areas2[j]]) await this.destroyBattle(o, areas2[j]);
        } else this.logMsg("我方區域交戰卡未滿 4 張，沒有效果。");
      }
    }
    if (hasFx(def, "strat_destroy_choice3")) {
      var opts3 = [{ id: "le4x3", label: "破壞 3 張對手等級 4 以下的交戰卡" }];
      if (p.monster.area >= 6) opts3.push({ id: "le6x2", label: "【覺醒６】破壞 2 張對手等級 6 以下的交戰卡" });
      if (p.monster.area >= 8) opts3.push({ id: "any1", label: "【覺醒８】破壞 1 張對手交戰卡" });
      var req4 = { kind: "choose-option", player: p.idx, options: opts3, prompt: "【哥吉拉VS王者基多拉】選擇 1 項" };
      var sel4 = await this.choose(req4);
      if (sel4.id === "le4x3") await this.destroyChoice(p, o, 4, 3, "選擇最多 3 張對手等級 4 以下的交戰卡破壞");
      else if (sel4.id === "le6x2") await this.destroyChoice(p, o, 6, 2, "選擇最多 2 張對手等級 6 以下的交戰卡破壞");
      else await this.destroyChoice(p, o, 99, 1, "選擇 1 張對手交戰卡破壞");
    }
    if (hasFx(def, "strat_destroy3_revive")) {
      var mine = [];
      for (var a5 = 1; a5 <= 8; a5++) if (p.areas[a5]) mine.push({ area: a5, grade: top(p.areas[a5]).def.grade });
      mine.sort(function (x, y) { return x.grade - y.grade; });
      var victims = mine.slice(0, 3);
      for (var k = 0; k < victims.length; k++) await this.destroyBattle(p, victims[k].area, { noCounter: false });
      if (victims.length === 3) {
        var rev = p.discard.filter(function (c) { return c.def.kind === "交戦"; })
          .sort(function (x, y) { return y.def.grade - x.def.grade; })[0];
        if (rev) {
          p.discard.splice(p.discard.indexOf(rev), 1);
          var free = [];
          for (var a6 = 1; a6 <= 8; a6++) if (!p.areas[a6]) free.push(a6);
          if (free.length) {
            p.areas[free[0]] = [rev];
            this.logMsg(p.name + " 從棄牌區使「" + rev.def.name_zh + "」在區域 " + free[0] + " 登場。");
            await this.onBattleAppear(p, rev, free[0], false);
          }
        }
      }
    }
    if (hasFx(def, "strat_keep1_destroy_rest")) {
      if (this.monsterGrade(p) >= 3) {
        // each player keeps 1 battle card; actor chooses first
        var keepMe = await this.chooseKeepOne(p, "選擇 1 張要留在場上的交戰卡");
        var keepOpp = await this.chooseKeepOne(o, "選擇 1 張要留在場上的交戰卡");
        for (var a7 = 1; a7 <= 8; a7++) {
          if (p.areas[a7] && a7 !== keepMe) await this.destroyBattle(p, a7);
          if (o.areas[a7] && a7 !== keepOpp) await this.destroyBattle(o, a7);
        }
      } else this.logMsg("怪獸等級未滿Ⅲ，「人類的罪與罰」前半沒有效果。");
      if (p.monster.rage >= 3) await this.discardTo(o, 2);
    }
  };

  Game.prototype.chooseKeepOne = async function (p, prompt) {
    var options = [];
    for (var a = 1; a <= 8; a++) if (p.areas[a]) options.push({ area: a, uid: top(p.areas[a]).uid, label: "區域 " + a + "「" + top(p.areas[a]).def.name_zh + "」" });
    if (!options.length) return -1;
    var req = { kind: "choose-area", player: p.idx, options: options, prompt: prompt };
    var sel = await this.choose(req);
    return sel.area;
  };

  function handView(c) {
    return { uid: c.uid, num: c.num, name_zh: c.def.name_zh, name_jp: c.def.name_jp, kind: c.def.kind_zh, grade: c.def.grade, advance_icon: c.def.advance_icon, threat: c.def.threat, counter_power: c.def.counter_power, color_zh: c.def.color_zh, text_zh: c.def.text_zh, text_jp: c.def.text_jp, image: c.def.image };
  }

  // ---- player-facing actions (main phase) ----
  Game.prototype.requireMain = function (p) {
    if (this.state.over) throw new Error("對戰已結束");
    if (this.state.phase !== "main") throw new Error("現在不是主要階段");
    if (this.state.current !== p.idx) throw new Error("不是你的回合");
  };

  Game.prototype.playBattle = async function (p, uid, area) {
    this.requireMain(p);
    var card = this.removeFromHand(p, uid);
    if (!card) throw new Error("手牌中沒有這張卡");
    if (card.def.kind !== "交戦") { p.hand.push(card); throw new Error("這不是交戰卡"); }
    if (p.areas[area]) { p.hand.push(card); throw new Error("該區域已有卡"); }
    if (!this.canPlayBattle(p, card)) {
      p.hand.push(card);
      throw new Error("等級 " + this.effectiveBattleGrade(card, p) + " 超過對手怪獸所在區域 " + this.opp(p).monster.area);
    }
    p.areas[area] = [card];
    this.logMsg(p.name + " 在區域 " + area + " 出現「" + card.def.name_zh + "」（等級 " + card.def.grade + "、擊退力 " + (card.def.counter_power || 0) + "）。");
    await this.onBattleAppear(p, card, area, false);
    if (hasFx(card.def, "appear_opp_grade1_rage_minus1")) {
      var o = this.opp(p);
      if (this.monsterGrade(o) === 1) {
        o.monster.rage = Math.max(0, o.monster.rage - 1);
        this.logMsg(o.name + " 的怪獸怒氣 -1。");
      }
    }
    return true;
  };

  Game.prototype.playStrategy = async function (p, uid) {
    this.requireMain(p);
    var card = this.removeFromHand(p, uid);
    if (!card) throw new Error("手牌中沒有這張卡");
    if (card.def.kind !== "戦略") { p.hand.push(card); throw new Error("這不是戰略卡"); }
    if (!this.canPlayStrategy(p, card)) {
      p.hand.push(card);
      throw new Error("等級超過自身怪獸所在區域，或戰略卡放置區已滿（2格）");
    }
    var slot = p.strategies[0] ? 1 : 0;
    p.strategies[slot] = { card: card, placedTurn: this.state.turn };
    this.logMsg(p.name + " 發動戰略卡「" + card.def.name_zh + "」。");
    await this.resolveStrategy(p, card, false);
    return true;
  };

  Game.prototype.discardMonsterForRage = async function (p, uid) {
    this.requireMain(p);
    var card = this.removeFromHand(p, uid);
    if (!card) throw new Error("手牌中沒有這張卡");
    if (card.def.kind !== "怪獣") { p.hand.push(card); throw new Error("只有怪獸卡能捨棄獲得怒氣"); }
    p.discard.push(card);
    this.logMsg(p.name + " 捨棄怪獸卡「" + card.def.name_zh + "」獲得怒氣。");
    await this.gainRage(p, 1);
    return true;
  };

  Game.prototype.playMonster = async function (p, uid) {
    this.requireMain(p);
    if (p.monsterPlayed) throw new Error("本回合已出現過怪獸卡");
    var card = this.removeFromHand(p, uid);
    if (!card) throw new Error("手牌中沒有這張卡");
    if (card.def.kind !== "怪獣") { p.hand.push(card); throw new Error("這不是怪獸卡"); }
    if (!this.canPlayMonster(p, card)) {
      p.hand.push(card);
      throw new Error("怪獸卡等級／特徵不符（需與目前怪獸同等級且特徵相同，或符合【強襲】）");
    }
    p.monsterPlayed = true;
    var burst = hasFx(card.def, "burst1") || hasFx(card.def, "burst2") || hasFx(card.def, "burst3");
    p.monster.stack.push(card);
    if (burst) card.burstDiscard = true;
    this.logMsg(p.name + " 出現新的進攻怪獸「" + card.def.name_zh + "」（等級 " + card.def.grade + "、威脅度 " + (card.def.threat || 0) + "）！");
    await this.gainRage(p, 1, true); // 8.5.1.1
    await this.onMonsterAppear(p, card);
    return true;
  };

  Game.prototype.doAdvance = async function (p, uid) {
    this.requireMain(p);
    if (p.advanced) throw new Error("本回合已進攻過");
    if (!this.canAdvance(p)) throw new Error("對手的機械王者基多拉阻擋進攻（同一縱列）");
    var card = this.removeFromHand(p, uid);
    if (!card) throw new Error("手牌中沒有這張卡");
    p.advanced = true;
    this.lastAdvanceDiscardedMonster = card.def.kind === "怪獣";
    p.discard.push(card);
    this.logMsg(p.name + " 捨棄「" + card.def.name_zh + "」發動進攻（進攻圖示 " + card.def.advance_icon + "）。");
    this.advancingFlag = p.idx;
    var moved = await this.advanceMonster(p, card.def.advance_icon, true);
    this.advancingFlag = null;
    this.lastAdvanceDiscardedMonster = false;
    return moved;
  };

  Game.prototype.evolve = async function (p, area) {
    this.requireMain(p);
    return await this.doEvolve(p, area);
  };

  // ---- repel / end / turn flow ----
  Game.prototype.repelMonster = async function (victim, byPlayer) {
    var oldGrade = this.monsterGrade(victim);
    var oldArea = victim.monster.area;
    var newArea = oldArea;
    if (oldArea === 6) newArea = 5;
    else if (oldArea === 7) newArea = 4;
    else if (oldArea === 8) newArea = 3;
    victim.monster.area = newArea;
    this.logMsg(victim.name + " 的怪獸被擊退，退至區域 " + newArea + "！");
    var cur = this.monsterDef(victim);
    var candidates = victim.monsterDeck.filter(function (c) {
      return c.def.grade === oldGrade + 1 &&
        c.def.traits.some(function (t) { return cur.traits.indexOf(t) >= 0; });
    });
    if (!candidates.length) {
      this.logMsg(victim.name + " 無法從怪獸牌組叫出等級 " + (oldGrade + 1) + " 的怪獸！");
      this.endGame(this.opp(victim).idx, "repel");
      return;
    }
    var next = candidates[0];
    victim.monsterDeck.splice(victim.monsterDeck.indexOf(next), 1);
    victim.monster.stack.push(next);
    victim.monster.rage = 0;
    this.logMsg(victim.name + " 叫出新的進攻怪獸「" + next.def.name_zh + "」（等級 " + next.def.grade + "、威脅度 " + (next.def.threat || 0) + "）！");
    await this.onMonsterAppear(victim, next);
  };

  Game.prototype.endMainPhase = async function () {
    var s = this.state;
    if (s.over) return;
    var p = s.players[s.current], o = this.opp(p);
    if (s.phase !== "main") throw new Error("現在不是主要階段");
    s.phase = "repel";
    this.logMsg("— 擊退階段 —");
    // repel-start triggers of the defender's cards (SD03-003 / SD04-005)
    var defs = [];
    for (var a = 1; a <= 8; a++) {
      var st = o.areas[a];
      if (!st) continue;
      var def = top(st).def;
      if (hasFx(def, "repel_start_destroy_same_col_le6") && a >= p.monster.area) defs.push({ area: a, def: def });
      if (hasFx(def, "repel_start_self_destruct_if_no_strategy")) {
        if (!o.strategies.some(function (x) { return !!x; })) {
          this.logMsg("【哥吉拉(1995)】" + o.name + " 沒有放置戰略卡，區域內所有交戰卡破壞！");
          for (var a2 = 8; a2 >= 1; a2--) if (o.areas[a2]) await this.destroyBattle(o, a2);
        }
      }
    }
    for (var i = 0; i < defs.length; i++) {
      var d = defs[i];
      if (!o.areas[d.area]) continue;
      this.logMsg("【壓倒】" + o.name + " 區域 " + d.area + " 的「" + d.def.name_zh + "」發動！");
      for (var a3 = 1; a3 <= 8; a3++) {
        var st3 = p.areas[a3];
        if (st3 && sameColumn(a3, d.area) && top(st3).def.grade <= 6) await this.destroyBattle(p, a3);
      }
    }
    if (s.over) return;
    var total = this.repelTotal(p);
    var threat = this.monsterThreat(o, p.idx);
    this.logMsg(p.name + " 擊退力合計 " + total + " vs " + o.name + " 怪獸威脅度 " + threat + "。");
    if (total >= threat) {
      await this.repelMonster(o, p);
      if (s.over) return;
    } else {
      this.logMsg("擊退力不足，怪獸未被擊退。");
    }
    // end phase
    s.phase = "end";
    this.logMsg("— 結束階段 —");
    // end-phase-start triggers
    if (hasFx(this.monsterDef(p), "end_advance_if_rage3") && p.monster.rage >= 3) {
      var req = { kind: "yes-no", player: p.idx, prompt: "【哥吉拉(2026)】怒氣 3 以上，可將怪獸前進 1 區。要發動嗎？" };
      var sel = await this.chooseOrDefault(req, { yes: true });
      if (sel.yes) await this.advanceMonster(p, 1, false);
    }
    if (hasFx(this.monsterDef(p), "end_swap_draw") && p.monster.area >= o.monster.area) {
      var battles = p.hand.filter(function (c) { return c.def.kind === "交戦"; });
      if (battles.length) {
        var req2 = { kind: "discard-one-battle", player: p.idx, hand: battles.map(handView), prompt: "【破壞獸幼體】可公開 1 張手牌交戰卡置於牌庫底，抽 1 張牌（可跳過）", skippable: true };
        var sel2 = await this.chooseOrDefault(req2, { skip: true });
        if (sel2 && !sel2.skip && sel2.uid) {
          var dc = this.removeFromHand(p, sel2.uid);
          if (dc) {
            p.deck.push(dc);
            this.drawCards(p, 1);
            this.logMsg(p.name + " 將「" + dc.def.name_zh + "」置於牌庫底，抽 1 張牌。");
          }
        }
      }
    }
    // burst monsters discard at end phase start
    var mstack = p.monster.stack;
    if (mstack.length > 1 && top(mstack).burstDiscard) {
      var burst = mstack.pop();
      p.discard.push(burst);
      this.logMsg("【強襲】「" + burst.def.name_zh + "」在結束階段被捨棄。");
    }
    if (s.over) return;
    // 7.5.2 advance if area <= 7
    if (p.monster.area <= 7) await this.advanceMonster(p, 1, false);
    if (s.over) return;
    // 7.5.4 refill to 5
    if (p.hand.length < 5) {
      var need = 5 - p.hand.length;
      this.drawCards(p, need);
      this.logMsg(p.name + " 補牌至 5 張。");
    }
    if (s.over) return;
    // next turn
    s.turn++;
    s.current = o.idx;
    s.phase = "main";
    this.beginTurn();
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
    var o = this.opp(p), acts = { battles: [], strategies: [], monsters: [], rageSources: [], evolves: [], canAdvance: false };
    var self = this;
    p.hand.forEach(function (c) {
      if (c.def.kind === "交戦" && self.canPlayBattle(p, c)) acts.battles.push(c.uid);
      if (c.def.kind === "戦略" && self.canPlayStrategy(p, c)) acts.strategies.push(c.uid);
      if (c.def.kind === "怪獣" && !p.monsterPlayed && self.canPlayMonster(p, c)) acts.monsters.push(c.uid);
      if (c.def.kind === "怪獣") acts.rageSources.push(c.uid);
    });
    acts.evolves = this.evolveOptions(p).map(function (x) { return x.area; });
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
          return { area: a, top: stackView(top(st)), under: st.length - 1, evolvedThisTurn: !!st.evolvedThisTurn };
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
