const assert = require("node:assert/strict");
const { EventEmitter, once } = require("node:events");
const { test } = require("node:test");
const cards = require("../data/cards.json");
const decks = require("../data/decks.json");
const { Game } = require("../js/engine");
const { AIChooser } = require("../js/ai");

const byId = new Map(cards.map(card => [card.id, card]));
let nextUid = 0;
function card(id) {
  assert.ok(byId.has(id), id);
  return { num: id, def: byId.get(id), uid: "test-" + ++nextUid };
}
function scenario(choose) {
  const game = new Game(cards, decks);
  const players = game.start("SD01", "SD02", 0).players;
  const ai = players.map(p => new AIChooser(game, p.idx));
  game.chooser = { choose: req => choose?.(req) ?? ai[req.player].choose(req) };
  for (const p of players) {
    p.deck = [];
    p.hand = [];
    p.discard = [];
  }
  return [game, ...players];
}
function monster(p, id, area, rage = 0) {
  Object.assign(p.monster, { stack: [card(id)], area, rage });
}
function battle(p, area, id) {
  const placed = card(id);
  p.areas[area] = [placed];
  return placed;
}
function give(p, id) {
  const c = card(id);
  p.hand.push(c);
  return c.uid;
}

test("automatic phases wait for the battle display before resolving", { timeout: 1000 }, async () => {
  const phases = new EventEmitter();
  const game = new Game(cards, decks, {
    onAutoPhase: activeGame => new Promise(resolve => phases.emit("phase", activeGame.state.phase, resolve)),
  });

  let next = once(phases, "phase");
  const state = game.start("SD01", "SD02", 0);
  const [start, resumeStart] = await next;
  assert.equal(start, "start");
  assert.equal(state.players[0].hand.length, 5);
  resumeStart();
  await game.openingTurn;
  assert.equal(state.phase, "main");
  assert.equal(state.players[0].hand.length, 6);

  next = once(phases, "phase");
  const endTurn = game.endMainPhase();
  const [repel, resumeRepel] = await next;
  assert.equal(repel, "repel");
  assert.equal(game.log.some(line => line.includes("擊退力合計")), false);

  next = once(phases, "phase");
  resumeRepel();
  const [end, resumeEnd] = await next;
  assert.equal(end, "end");
  assert.equal(state.players[0].monster.area, 1);

  next = once(phases, "phase");
  resumeEnd();
  const [nextStart, resumeNextStart] = await next;
  assert.equal(nextStart, "start");
  assert.equal(state.players[0].monster.area, 2);
  assert.equal(state.turn, 2);
  assert.equal(state.current, 1);
  resumeNextStart();
  await endTurn;
  assert.equal(state.phase, "main");
});

test("battle logs identify either viewer even when both decks share a name", async () => {
  const game = new Game(cards, decks);
  const [host, guest] = game.start("SD01", "SD01", 1).players;
  const placed = battle(host, 3, "SD01-008");
  game.destroyBattle(host, 3, guest);
  await game.endMainPhase();
  game.surrender(1);

  const fromHost = game.snapshotFor(0);
  const fromGuest = game.snapshotFor(1);
  assert.deepEqual(fromHost.logEntries, fromGuest.logEntries);
  assert.deepEqual(fromHost.logEntries[0], ["對戰開始！先攻：", 1, "。"]);
  assert.equal(fromHost.log[0], "對戰開始！先攻：敵方。");
  assert.equal(fromGuest.log[0], "對戰開始！先攻：我方。");
  assert.ok(fromHost.log.includes(`我方區域 3 的「${placed.def.name_zh}」被破壞。`));
  assert.ok(fromGuest.log.includes(`敵方區域 3 的「${placed.def.name_zh}」被破壞。`));
  assert.ok(fromHost.log.includes("敵方擊退力合計 0 vs 我方怪獸威脅度 6000。"));
  assert.ok(fromGuest.log.includes("我方擊退力合計 0 vs 敵方怪獸威脅度 6000。"));
  assert.equal(fromHost.log.at(-1), "★ 我方獲勝（敵方投降）！");
  assert.equal(fromGuest.log.at(-1), "★ 敵方獲勝（我方投降）！");
  assert.ok(fromHost.log.every(line => !line.includes(host.name)));
});

test("both viewers see the same rage cards until rage is spent or cleared", async () => {
  const [game, p] = scenario();
  await game.discardMonsterForRage(p, give(p, "SD01-005"));
  const first = game.snapshotFor(0).players[0].monster;
  assert.equal(first.rage, 1);
  assert.equal(first.rageImages.length, 1);
  assert.ok(first.rageImages[0].official_url);

  game.gainRage(p, 2);
  const stacked = game.snapshotFor(0).players[0].monster;
  assert.equal(stacked.rage, 3);
  assert.equal(stacked.rageImages.length, 3);
  assert.deepEqual(stacked.rageImages[0], first.rageImages[0]);
  assert.deepEqual(game.snapshotFor(1).players[0].monster.rageImages, stacked.rageImages);

  game.lowerRage(p, 1, p);
  assert.deepEqual(game.snapshotFor(1).players[0].monster.rageImages, stacked.rageImages.slice(0, 2));
  game.lowerRage(p, Infinity, p);
  const cleared = game.snapshotFor(0).players[0].monster;
  assert.equal(cleared.rage, 0);
  assert.deepEqual(cleared.rageImages, []);
});

test("BP01-077 only retreats an eligible monster and crushes the destination", async () => {
  for (const [area, rage, destination] of [[5, 2, 5], [6, 2, 5], [7, 2, 4], [8, 2, 3], [8, 3, 8]]) {
    const [game, p, o] = scenario();
    monster(p, "SD01-001", 8);
    monster(o, "SD02-004", area, rage);
    o.monsterDeck = [];
    const blocker = area !== destination && battle(o, destination, "BP01-075");
    await game.playStrategy(p, give(p, "BP01-077"));
    assert.equal(o.monster.area, destination);
    assert.equal(game.monsterGrade(o), 4);
    assert.equal(o.monster.rage, rage);
    assert.equal(game.state.over, false);
    if (blocker) assert.ok(o.discard.includes(blocker));
  }
});

test("two-zone invasion finishes moving before BP02-048 can destroy its blocker", async () => {
  const [game, p, o] = scenario();
  monster(p, "BP02-048", 7);
  monster(o, "SD02-001", 2);
  const blocker = battle(o, 8, "SD01-008");
  await game.doAdvance(p, give(p, "BP01-075"));
  assert.equal(p.monster.area, 8);
  assert.equal(game.state.over, false);
  assert.ok(o.discard.includes(blocker));
});

test("invasion crushes each crossed zone and resolves both progress triggers afterwards", async () => {
  const [game, p] = scenario(req => {
    if (req.kind === "choose-option") {
      assert.equal(p.monster.area, 6);
      return { id: req.options.find(o => o.label.endsWith("前進"))?.id ?? req.options[0].id };
    }
  });
  monster(p, "BP02-047", 4);
  const first = battle(p, 5, "BP02-058");
  const second = battle(p, 6, "BP02-058");
  const target = card("BP02-046");
  p.deck = [target, card("SD01-008"), card("SD01-009")];
  await game.doAdvance(p, give(p, "BP01-075"));
  assert.equal(p.monster.area, 6);
  assert.ok(p.discard.includes(first));
  assert.ok(p.discard.includes(second));
  assert.equal(p.deck.length, 1);
  assert.ok(p.hand.includes(target));
});

test("SD03-003 destroys eligible cards before counter power is calculated", async () => {
  const [game, p, o] = scenario();
  monster(p, "SD03-001", 3);
  monster(o, "SD03-003", 6);
  const target = battle(p, 1, "SD01-008");
  const tooHigh = battle(p, 5, "BP01-075");
  await game.endMainPhase();
  assert.equal(p.areas[1], null);
  assert.equal(p.areas[5][0], tooHigh);
  const destruction = game.log.findIndex(line => line.includes(target.def.name_zh) && line.includes("被破壞"));
  assert.ok(destruction >= 0 && destruction < game.log.findIndex(line => line.includes("擊退力合計")));
});

test("BP01-075 withstands both targeted and area-wide opposing effects", async () => {
  const [game, p, o] = scenario(req => req.kind === "destroy-targets" ? { areas: [5] } : undefined);
  monster(p, "SD01-003", 8, 2);
  monster(o, "SD02-001", 6, 3);
  const protectedCard = battle(o, 5, "BP01-075");
  await game.playStrategy(p, give(p, "BP01-065"));
  assert.equal(o.areas[5][0], protectedCard);
  await game.destroyChoice(p, o, 8, 1, "choose");
  assert.equal(o.areas[5][0], protectedCard);
  assert.equal(game.destroyBattle(o, 5), true);
});

test("SD03-007 is reduced after a successful invasion while Overwhelm applies", async () => {
  const [game, p, o] = scenario();
  monster(p, "SD03-001", 4);
  monster(o, "SD02-001", 5);
  const uid = give(p, "SD03-007");
  assert.equal(game.canPlayBattle(p, p.hand[0]), false);
  await game.doAdvance(p, give(p, "SD01-008"));
  assert.equal(game.canPlayBattle(p, p.hand[0]), true);
  await game.playBattle(p, uid, 6);
  assert.equal(p.areas[6][0].def.grade, 6);
  o.monster.area = 6;
  assert.equal(game.effectiveBattleGrade(card("SD03-007"), p), 6);
});

test("a normal same-rank appearance stays in play while Burst discards its own card", async () => {
  for (const [starting, shouldDiscard] of [["SD01-002", false], ["SD01-001", true]]) {
    const [game, p] = scenario();
    monster(p, starting, 1);
    await game.playMonster(p, give(p, "SD01-005"));
    const appeared = p.monster.stack.at(-1);
    if (shouldDiscard) p.monster.stack.push(card("SD01-003"));
    await game.endMainPhase();
    assert.equal(p.monster.stack.includes(appeared), !shouldDiscard);
    assert.equal(p.hand.includes(appeared), shouldDiscard, "end-phase draw recycles an empty deck");
  }
});

test("native evolution offers deck choices at main-phase start and can evolve later", async () => {
  const [game, p] = scenario(req => {
    if (req.kind === "choose-card" && req.hand.some(c => c.num === "BP01-054")) {
      assert.equal(game.state.phase, "main-start");
      assert.equal(req.hand.length, 2);
      return { uid: req.hand.find(c => c.num === "BP01-054").uid };
    }
  });
  battle(p, 4, "BP01-049");
  p.deck = ["SD01-008", "BP01-049", "BP01-054", "SD01-008", "SD01-009"].map(card);
  await game.beginTurn();
  assert.equal(p.areas[4].at(-1).num, "BP01-054");
  p.deck = ["SD01-008", "BP01-060"].map(card);
  game.state.turn += 2;
  await game.beginTurn();
  assert.equal(p.areas[4].at(-1).num, "BP01-060");
  assert.equal(game.state.phase, "main");
});

test("SD04-002 can evolve the same stack twice when it still qualifies", async () => {
  const [game, p] = scenario(req => {
    if (req.hand?.some(c => c.num === "BP01-054")) return { uid: req.hand.find(c => c.num === "BP01-054").uid };
  });
  monster(p, "SD04-002", 3);
  battle(p, 8, "BP01-049");
  p.deck = ["BP01-054", "BP01-060", "SD01-008", "SD01-008", "SD01-008"].map(card);
  await game.doAdvance(p, give(p, "BP01-075"));
  assert.deepEqual(p.areas[8].map(c => c.num), ["BP01-049", "BP01-054", "BP01-060"]);
});

test("draws recycle discard and draw-two-discard-two resolves with one available card", async () => {
  const [game, p, o] = scenario();
  const recycled = card("SD01-008");
  p.discard.push(recycled);
  assert.equal(game.drawCards(p, 2), 1);
  assert.equal(p.hand.pop(), recycled);
  monster(o, "SD02-001", 8);
  p.deck = [recycled];
  await game.playBattle(p, give(p, "BP02-037"), 2);
  assert.equal(p.hand.length, 0);
  assert.deepEqual(p.discard, [recycled]);
});

test("SD01-002 can search the other matching starter card or select zero", async () => {
  for (const skip of [false, true]) {
    const [game, p] = scenario(req => {
      assert.deepEqual(req.hand.map(c => c.num), ["SD01-006", "BP01-009", "BP05-006"]);
      return skip ? { skip: true } : { uid: req.hand[1].uid };
    });
    monster(p, "SD01-002", 2);
    p.deck = ["SD01-006", "BP01-009", "BP05-006", "SD01-005"].map(card);
    await game.doAdvance(p, give(p, "SD01-008"));
    assert.deepEqual(p.hand.map(c => c.num), skip ? [] : ["BP01-009"]);
  }
});

test("SD01-014 can cover a battle card and SD03-006 still triggers on appearance", async () => {
  const [game, p, o] = scenario(req => {
    if (req.kind === "choose-area") {
      assert.ok(req.options.some(c => c.area === 8));
      assert.ok(!req.options.some(c => c.area === 7));
      return { area: 8 };
    }
  });
  monster(p, "SD01-001", 7, 2);
  monster(o, "SD02-001", 2, 2);
  const old = battle(p, 8, "BP02-058");
  const returnCandidate = card("BP02-045");
  p.discard = [returnCandidate];
  p.deck = [card("SD03-006")];
  await game.playStrategy(p, give(p, "SD01-014"));
  assert.equal(p.areas[8][0].num, "SD03-006");
  assert.deepEqual(p.discard, [returnCandidate, old], "overwriting does not trigger Counterattack");
  assert.equal(o.monster.rage, 1);
});

test("SD01-012 can move after the owner's monster appears", async () => {
  const [game, p] = scenario(req => {
    if (req.kind === "choose-area") {
      assert.ok(!req.options.some(o => [1, 2, 3].includes(o.area)));
      return { area: 8 };
    }
  });
  monster(p, "SD01-001", 1);
  const moved = battle(p, 2, "SD01-012");
  battle(p, 3, "SD01-008");
  await game.playMonster(p, give(p, "SD01-005"));
  assert.equal(p.areas[2], null);
  assert.equal(p.areas[8][0], moved);
});

test("only an opposing discard effect with the right monster position triggers BP01-059", async () => {
  for (const [area, expectAppearance] of [[3, false], [4, true], [8, true]]) {
    const [game, p, o] = scenario(req => {
      if (req.kind === "choose-card") return { uid: req.hand[0].uid };
      if (req.kind === "choose-area") return { area: 8 };
    });
    monster(p, "SD01-001", area);
    monster(o, "SD02-001", 1);
    const rodans = [card("BP01-059"), card("BP01-059")];
    o.hand = [...rodans, card("SD01-008"), card("SD01-009")];
    await game.playMonster(p, give(p, "SD01-005"));
    assert.ok(o.hand.includes(rodans[0]), "four cards do not trigger forced discards");
    o.hand.push(card("SD01-008"));
    p.monsterPlayed = false;
    monster(p, "SD01-001", area);
    await game.playMonster(p, give(p, "SD01-005"));
    assert.equal(o.areas[8]?.[0] === rodans[0], expectAppearance);
    assert.equal(o.discard.includes(rodans[0]), !expectAppearance);
  }
});

test("BP02-045 scales with opposing rank and BP02-046 recognizes another same-name card", async () => {
  const [game, p, o] = scenario();
  monster(p, "BP02-045", 1);
  monster(o, "SD02-004", 1);
  assert.equal(game.monsterThreat(p), 23000);
  monster(p, "BP02-049", 1);
  p.discard = [card("BP05-020"), card("BP02-046"), card("BP02-047")];
  await game.playMonster(p, give(p, "BP02-046"));
  assert.equal(game.monsterThreat(p), 34000);
  assert.deepEqual(p.monster.stack.map(c => c.num), ["BP02-049", "BP05-020", "BP02-046", "BP02-046"]);
});

test("SD05-005 counts actual destruction before reviving", async () => {
  const [game, p] = scenario();
  monster(p, "SD01-001", 8);
  battle(p, 1, "SD01-008");
  battle(p, 2, "SD01-008");
  const replaced = battle(p, 3, "SD01-011");
  const revive = card("BP01-075");
  p.discard = [revive];
  await game.playStrategy(p, give(p, "SD05-005"));
  assert.ok(p.deck.includes(replaced));
  assert.ok(p.discard.includes(revive));
});

test("SD05-002 can select a noncontiguous subset within its grade budget", async () => {
  const [game, p, o] = scenario(req => req.kind === "destroy-by-grade" ? { areas: [2, 7] } : undefined);
  monster(p, "BP02-050", 3);
  monster(o, "SD02-001", 1);
  battle(o, 2, "SD01-008");
  const spared = battle(o, 4, "SD01-008");
  battle(o, 7, "SD01-008");
  p.deck = [card("BP01-049")];
  await game.playMonster(p, give(p, "SD05-002"));
  assert.equal(o.areas[2], null);
  assert.equal(o.areas[4][0], spared);
  assert.equal(o.areas[7], null);
});

test("SD02-004 can decline its discard cost", async () => {
  const [game, p, o] = scenario(req => {
    if (req.kind === "choose-card" && req.skippable) return { skip: true };
  });
  monster(p, "SD02-004", 4);
  const target = battle(o, 5, "SD01-008");
  const hold = give(p, "BP01-075");
  await game.doAdvance(p, give(p, "SD01-008"));
  assert.equal(o.areas[5][0], target);
  assert.equal(p.hand[0].uid, hold);
});

test("SD02-003 revives two chosen cards into distinct adjacent zones even when occupied", async () => {
  const [game, p] = scenario(req => {
    if (req.kind === "choose-area") return { area: req.options.some(o => o.area === 4) ? 4 : 8 };
    if (req.kind === "choose-card") return { uid: req.hand.at(-1).uid };
  });
  monster(p, "SD01-003", 7);
  const old = battle(p, 4, "SD01-008");
  p.discard = ["BP01-049", "SD02-007", "SD02-008"].map(card);
  await game.playMonster(p, give(p, "SD02-003"));
  assert.equal(p.areas[4][0].num, "SD02-008");
  assert.equal(p.areas[8][0].num, "SD02-007");
  assert.equal(p.areas[6], null);
  assert.ok(p.discard.includes(old));
  assert.ok(p.discard.some(c => c.num === "BP01-049"));
});

test("SD03-004 lets the player choose among all revealed matching monsters", async () => {
  const [game, p] = scenario(req => {
    if (req.kind === "choose-card") {
      assert.deepEqual(req.hand.map(c => c.num), ["SD03-001", "SD01-005"]);
      return { uid: req.hand[1].uid };
    }
  });
  monster(p, "SD01-004", 3);
  p.deck = ["SD03-001", "SD01-008", "SD01-005", "SD03-002"].map(card);
  await game.playMonster(p, give(p, "SD03-004"));
  assert.deepEqual(p.hand.map(c => c.num), ["SD01-005"]);
  assert.ok(game.log.some(line => line.includes("公開") && line.includes("SD01-008")));
});
