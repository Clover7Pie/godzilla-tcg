/* Simple heuristic AI for the Godzilla TCG engine. No DOM. */
(function (root) {
  "use strict";
  function cardValue(c) {
    // rough "keep value": higher = more worth keeping
    var v = (c.def.grade || 0) * 2 + ((c.def.counter_power || c.def.threat || 0) / 5000);
    if (c.def.kind === "怪獣") v += 2;
    if (c.def.kind === "戦略") v += 1;
    return v;
  }
  function sortLowFirst(list) {
    return list.slice().sort(function (a, b) { return cardValue(a) - cardValue(b); });
  }

  function AIChooser(game, idx) { this.game = game; this.idx = idx; }
  AIChooser.prototype.choose = async function (req) {
    var game = this.game;
    switch (req.kind) {
      case "discard-to": {
        var hand = req.hand.slice().sort(function (a, b) { return (a.grade - b.grade) || ((a.counter_power || a.threat || 0) - (b.counter_power || b.threat || 0)); });
        return { uid: hand[0].uid };
      }
      case "discard-one-battle":
      case "discard-one-strategy": {
        if (req.skippable && req.kind === "discard-one-strategy") return { skip: true };
        var h = req.hand.slice().sort(function (a, b) { return a.grade - b.grade; });
        return h.length ? { uid: h[0].uid } : { skip: true };
      }
      case "destroy-targets": {
        var opts = req.options.slice().sort(function (a, b) {
          var la = a.label, lb = b.label; return lb.length - la.length;
        });
        var n = Math.min(req.max || 1, opts.length);
        return { areas: opts.slice(0, n).map(function (o) { return o.area; }) };
      }
      case "destroy-by-grade": {
        var budget = req.budget, sum = 0, areas = [];
        var opts = req.options.slice().sort(function (a, b) { return b.grade - a.grade; });
        for (var i = 0; i < opts.length; i++) {
          if (sum + opts[i].grade <= budget) { sum += opts[i].grade; areas.push(opts[i].area); }
        }
        return { areas: areas };
      }
      case "choose-area": {
        if (req.options) { // keep-one: keep the highest-grade own card
          var best = req.options.slice().sort(function (a, b) { return b.label.localeCompare(a.label); })[0];
          return { area: best.area };
        }
        // destroy area: pick the area whose neighbourhood has most enemy battle cards
        var p = game.state.players[this.idx], o = game.state.players[this.idx === 0 ? 1 : 0];
        var bestArea = 1, bestScore = -1;
        for (var a = 1; a <= 8; a++) {
          var score = 0;
          [a].concat([1, 2, 3, 4, 5, 6, 7, 8].filter(function (x) { return Math.abs(x - a) === 1 || (x === 3 && a === 8) || (x === 8 && a === 3) || (x === 4 && a === 7) || (x === 7 && a === 4) || (x === 5 && a === 6) || (x === 6 && a === 5); })).forEach(function (ar) {
            if (o.areas[ar]) score += 1 + (o.areas[ar][o.areas[ar].length - 1].def.counter_power || 0) / 5000;
          });
          if (score > bestScore) { bestScore = score; bestArea = a; }
        }
        return { area: bestArea };
      }
      case "choose-option": {
        var id = req.options[0].id;
        if (req.options.some(function (o) { return o.id === "destroy3"; })) id = "destroy3";
        else if (req.options.some(function (o) { return o.id === "le4"; })) id = "le4";
        else if (req.options.some(function (o) { return o.id === "le4x3"; })) id = "le4x3";
        return { id: id };
      }
      case "evolve": {
        if (!req.options.length) return { skip: true };
        return { area: req.options[0].area };
      }
      case "yes-no": return { yes: true };
      default: return {};
    }
  };

  async function aiTakeTurn(game, idx) {
    var p = game.state.players[idx];
    var guard = 0;
    while (!game.state.over && game.state.phase === "main" && game.state.current === idx && guard++ < 300) {
      var legal = game.legalActions(p);
      var acted = false;
      // 1) evolve
      if (legal.evolves.length) {
        await game.evolve(p, legal.evolves[0]);
        acted = true;
      }
      // 2) summon a better monster
      if (!acted && legal.monsters.length && !p.monsterPlayed) {
        var cur = game.monsterDef(p);
        var cands = legal.monsters.map(function (u) { return p.hand.filter(function (c) { return c.uid === u; })[0]; })
          .sort(function (a, b) { return (b.def.threat || 0) - (a.def.threat || 0); });
        var best = cands[0];
        var curTop = topCard(p);
        if (best && ((best.def.threat || 0) > (cur.threat || 0) || curTop.burstDiscard || (p.monster.rage < 2 && (best.def.threat || 0) >= (cur.threat || 0)))) {
          await game.playMonster(p, best.uid);
          acted = true;
        }
      }
      // 3) play battle cards (highest CP first)
      if (!acted && legal.battles.length) {
        var battles = legal.battles.map(function (u) { return p.hand.filter(function (c) { return c.uid === u; })[0]; })
          .sort(function (a, b) { return (b.def.counter_power || 0) - (a.def.counter_power || 0); });
        var card = battles[0];
        var area = pickArea(game, p, card);
        if (area) { await game.playBattle(p, card.uid, area); acted = true; }
      }
      // 4) play a strategy
      if (!acted && legal.strategies.length) {
        var strat = legal.strategies.map(function (u) { return p.hand.filter(function (c) { return c.uid === u; })[0]; })[0];
        var ok = true;
        if (strat.num === "BP01-030" && game.opp(p).monster.area !== 5) ok = false;
        if (strat.num === "SD01-014" && p.monster.rage < 2) ok = false;
        if (strat.num === "SD02-014" && !legal.evolves.length) ok = false;
        if (ok) { await game.playStrategy(p, strat.uid); acted = true; }
      }
      // 5) gain rage with a spare monster
      if (!acted) {
        var monsters = p.hand.filter(function (c) { return c.def.kind === "怪獣"; });
        var playableMon = monsters.filter(function (c) { return legal.monsters.indexOf(c.uid) >= 0; });
        var spare = monsters.filter(function (c) { return playableMon.indexOf(c) < 0; });
        if (spare.length && p.monster.rage < 4) {
          spare.sort(function (a, b) { return a.def.grade - b.def.grade; });
          await game.discardMonsterForRage(p, spare[0].uid);
          acted = true;
        } else if (playableMon.length > 1 && p.monster.rage < 2 && !p.monsterPlayed) {
          // keep one for summon, burn the weakest extra
          playableMon.sort(function (a, b) { return (a.def.threat || 0) - (b.def.threat || 0); });
          await game.discardMonsterForRage(p, playableMon[0].uid);
          acted = true;
        }
      }
      // 6) advance
      if (!acted && legal.canAdvance) {
        var areaNow = p.monster.area;
        var fodder = sortLowFirst(p.hand.filter(function (c) { return c.def.kind !== "怪獣"; }));
        if (areaNow >= 3 && fodder.length) {
          await game.doAdvance(p, fodder[0].uid);
          acted = true;
        } else if (areaNow >= 6 && p.hand.length) {
          var any = sortLowFirst(p.hand)[0];
          await game.doAdvance(p, any.uid);
          acted = true;
        }
      }
      if (!acted) break;
    }
    if (guard >= 300) game.logMsg("AI 回合行動次數達上限，強制結束主要階段。");
  }
  function topCard(p) { return p.monster.stack[p.monster.stack.length - 1]; }
  function pickArea(game, p, card) {
    var empty = [];
    for (var a = 1; a <= 8; a++) if (!p.areas[a]) empty.push(a);
    if (!empty.length) return null;
    var def = card.def;
    var fx = def.effects || [];
    if (fx.indexOf("cp_area8_3000") >= 0 || fx.indexOf("cp_area8_aura") >= 0) {
      if (empty.indexOf(8) >= 0) return 8;
    }
    if (fx.indexOf("block_advance_same_col") >= 0) {
      var o = game.opp(p);
      for (var i = 0; i < empty.length; i++) {
        var col = { 1: [5, 6], 2: [4, 7], 3: [3, 8], 8: [3, 8], 4: [2, 7], 5: [1, 6], 6: [1, 5], 7: [2, 4] }[empty[i]];
        if (col.indexOf(o.monster.area) >= 0) return empty[i];
      }
    }
    return empty[0];
  }

  root.GodzillaAI = { AIChooser: AIChooser, aiTakeTurn: aiTakeTurn, cardValue: cardValue };
  if (typeof module !== "undefined" && module.exports) module.exports = root.GodzillaAI;
})(typeof window !== "undefined" ? window : globalThis);
