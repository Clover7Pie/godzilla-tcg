const assert = require("node:assert/strict");
const { test } = require("node:test");
const cards = require("../data/cards.json");
const definitions = require("../data/effect_definitions.json");
const expansionEffects = require("../data/expansion_effects.json");
const { decks } = require("../data/decks.json");
const { Game } = require("../js/engine");
const rules = require("../js/card-rules");

const byId = Object.fromEntries(cards.map(card => [card.id, card]));
const BATCH6 = ("BP01-011 BP01-012 BP01-025 BP01-026 BP01-026#2 BP01-026#3 BP01-027 BP01-027#2 " +
  "BP01-051 BP01-068 BP01-074 BP01-078 BP01-078#2 BP01-079 BP02-002 BP02-015 BP02-016 " +
  "BP02-019 BP02-021 BP02-036 BP02-040 BP02-041 BP02-043 BP02-051 BP02-067 BP02-069 " +
  "BP02-076 BP02-080 BP03-014 BP03-032 BP03-039 BP03-040 BP03-045 BP03-047 BP03-051 " +
  "BP03-056 BP03-065 BP03-071 BP03-077").split(" ");
let serial = 0;
function card(id) {
  assert.ok(byId[id], id);
  return { uid: `b6-${++serial}`, num: id, def: byId[id] };
}
function setup(answer) {
  const game = new Game(cards, { decks });
  const [p, o] = game.start("SD03", "SD04", 0).players;
  for (const player of [p, o]) {
    player.deck = [];
    player.hand = [];
    player.discard = [];
    player.monsterDeck = [];
    player.areas = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null };
    player.strategies = [null, null, null];
    player.invadedSteps = 0;
    player.advanced = false;
  }
  game.state.current = 0;
  game.state.phase = "main";
  game.chooser = {
    choose: req => {
      const custom = answer?.(req);
      if (custom !== undefined) return custom;
      if (req.kind === "choose-card") return { uid: req.hand[0]?.uid };
      if (req.kind === "choose-area") return req.options[0];
      if (req.kind === "choose-option") return req.options[0];
      if (req.kind === "yes-no") return { yes: true };
      return undefined;
    },
  };
  return { game, p, o };
}
function monster(p, id, area, rage = 0, under = []) {
  p.monster = { stack: [...under.map(card), card(id)], area, rage };
  return p.monster.stack.at(-1);
}
function battle(p, area, id, under = []) {
  const placed = card(id);
  p.areas[area] = [...under.map(card), placed];
  return placed;
}
function strategy(p, slot, id) {
  const placed = card(id);
  p.strategies[slot] = { card: placed, placedTurn: 0 };
  return placed;
}

test("batch 6 binds 39 BP01-BP03 groups, all battle-ready, pending drops to 36", () => {
  assert.equal(BATCH6.length, 39);
  for (const id of BATCH6) {
    assert.deepEqual(byId[id].keywords, [], id);
    assert.equal(rules.isBattleReady(byId[id]), true, id);
    if (definitions[id]) assert.deepEqual(byId[id].effectDefinitions, definitions[id], id);
    if (expansionEffects[id]) assert.deepEqual(byId[id].effects, expansionEffects[id], id);
    assert.ok(definitions[id] || expansionEffects[id], id);
  }
  const notReady = cards.filter(c => !rules.isBattleReady(c)).map(c => c.id);
  assert.equal(notReady.length, 2); // 0 pending + 2 token groups (Batch 7)
  assert.ok(notReady.includes("BP02-T02") && notReady.includes("BP04-T01"));
});

test("battle CP statics (adjacency, column, discard, strategy, trait, under)", () => {
  for (const [id, base] of [["BP01-025", 4000], ["BP01-068", 1000],
      ["BP02-076", 3000], ["BP03-045", 2000]]) {
    const { game, p, o } = setup();
    monster(p, "BP01-001", 4);
    monster(o, "BP02-002", 1);
    battle(p, 5, id); // adjacent to own monster
    assert.equal(game.battleCP(p, 5), base + 3000, id);
    p.monster.area = 1;
    assert.equal(game.battleCP(p, 5), base, id);
  }

  const { game, p, o } = setup();
  monster(p, "BP01-001", 1);
  monster(o, "BP02-002", 6);
  battle(p, 6, "BP02-015"); // same area number as opponent monster
  assert.equal(game.battleCP(p, 6), 7000);
  o.monster.area = 5;
  assert.equal(game.battleCP(p, 6), 4000);
  battle(p, 5, "BP02-016"); // same column as opponent monster (area 5)
  battle(p, 6, "BP03-056");
  o.monster.area = 1;
  assert.equal(game.battleCP(p, 5), 12000);
  assert.equal(game.battleCP(p, 6), 5000);
  o.monster.area = 2;
  assert.equal(game.battleCP(p, 5), 7000);
  assert.equal(game.battleCP(p, 6), 2000);

  battle(p, 2, "BP01-074");
  assert.equal(game.battleCP(p, 2), 8000);
  strategy(p, 0, "BP01-079"); // Gravity Beam placed
  assert.equal(game.battleCP(p, 2), 28000);

  battle(p, 3, "BP02-067");
  battle(o, 2, "BP01-016"); // no Godzilla trait; opponent monster (BP02-002) has it and counts (review ruling)
  assert.equal(game.battleCP(p, 3), 15000);
  battle(o, 3, "BP02-036"); // Godzilla-trait battle card in opponent areas
  assert.equal(game.battleCP(p, 3), 15000);

  battle(p, 4, "BP03-065");
  assert.equal(game.battleCP(p, 4), 7000);
  monster(p, "BP01-001", 1, 0, ["BP01-016", "BP01-016", "BP01-016", "BP01-016", "BP01-016"]);
  assert.equal(game.battleCP(p, 4), 10000);

  battle(p, 7, "BP03-039");
  p.discard = [card("BP01-078"), card("BP01-078"), card("BP01-078"), card("BP01-078")];
  assert.equal(game.battleCP(p, 7), 5000);
  p.discard.push(card("BP01-078"));
  assert.equal(game.battleCP(p, 7), 10000);
});

test("monster auras and threat statics (BP02-002/021/041/043/051)", () => {
  const { game, p, o } = setup();
  monster(o, "BP02-002", 1);
  monster(p, "BP02-021", 4);
  battle(p, 5, "BP01-023"); // grade 5, adjacent
  battle(p, 3, "BP01-024"); // grade 6, adjacent: no bonus
  battle(p, 1, "BP01-023"); // grade 5, not adjacent
  assert.equal(game.battleCP(p, 5), 7000);
  assert.equal(game.battleCP(p, 3), 2000);
  assert.equal(game.battleCP(p, 1), 4000);

  monster(p, "BP02-041", 4);
  assert.equal(game.battleCP(p, 3), 3000);
  monster(p, "BP02-043", 4, 0, ["BP01-016", "BP01-016", "BP01-016"]);
  assert.equal(game.battleCP(p, 3), 5000); // +1000 per card under the monster

  monster(p, "BP02-002", 2);
  assert.equal(game.monsterThreat(p), 11000);
  strategy(p, 0, "BP01-078");
  assert.equal(game.monsterThreat(p), 16000);

  battle(o, 2, "BP01-016");
  battle(o, 3, "BP01-016"); // opponent empty areas: 5 (monster area 1 not empty, rule 4.4.7)
  monster(p, "BP02-051", 4, 0, ["BP01-016", "BP01-016", "BP01-016", "BP01-016"]);
  assert.equal(game.monsterThreat(p), 37000);
  monster(p, "BP02-051", 4, 0, ["BP01-016", "BP01-016", "BP01-016", "BP01-016", "BP01-016"]);
  assert.equal(game.monsterThreat(p), 37000 + 15000);
});

test("hand grade reductions and stacking play (BP01-027/#2, BP03-051)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-001", 1);
  monster(o, "BP02-002", 5);
  battle(p, 2, "BP01-016");
  battle(p, 3, "BP01-016");
  const hedorah = card("BP01-027");
  p.hand = [hedorah];
  assert.equal(game.effectiveBattleGrade(hedorah, p), 6);
  assert.equal(game.canPlayBattle(p, hedorah), false);
  battle(p, 4, "BP01-016");
  assert.equal(game.effectiveBattleGrade(hedorah, p), 5);
  assert.equal(game.canPlayBattle(p, hedorah), true);
  await game.playBattle(p, hedorah.uid, 6);
  assert.equal(game.battleGrade(p, 6), 8); // field grade stays 8

  const s2 = setup();
  monster(s2.p, "BP01-001", 1);
  monster(s2.o, "BP02-002", 5);
  battle(s2.p, 3, "BP02-033", ["BP01-016"]); // Little Godzilla stack
  const jr = card("BP03-051");
  s2.p.hand = [jr];
  assert.equal(s2.game.effectiveBattleGrade(jr, s2.p), 5);
  assert.deepEqual(s2.game.battlePlayAreas(s2.p, jr), [3]);
  assert.deepEqual(s2.game.snapshotFor(0).players[0].battlePlacements[jr.uid], [3]);
  await assert.rejects(() => s2.game.playBattle(s2.p, jr.uid, 2)); // reduced grade only when stacking
  await s2.game.playBattle(s2.p, jr.uid, 3);
  assert.equal(s2.p.areas[3].length, 3); // whole stack kept underneath
  assert.equal(s2.p.areas[3].at(-1), jr);
  assert.equal(s2.game.battleGrade(s2.p, 3), 7);
  assert.equal(s2.game.battleCP(s2.p, 3), 6000 + 10000); // +5000 per under card

  const s3 = setup();
  monster(s3.p, "BP01-001", 1);
  monster(s3.o, "BP02-002", 7);
  battle(s3.p, 2, "BP01-016");
  const jr3 = card("BP03-051");
  s3.p.hand = [jr3];
  await s3.game.playBattle(s3.p, jr3.uid, 2); // normal grade-7 replacement play
  assert.equal(s3.p.areas[2].length, 1);
  assert.equal(s3.game.battleCP(s3.p, 2), 6000);
});

test("festival monster advance triggers (BP01-011, BP01-012)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-011", 4);
  monster(o, "BP02-002", 1);
  game.advanceMonster(p, 1); // 4 -> 5 enters opponent monster's column
  await game.resolveAbilities();
  assert.equal(p.monster.area, 5);
  assert.equal(o.monster.area, 2);
  game.advanceMonster(p, 1); // 5 -> 6 stays in the same column: no trigger
  await game.resolveAbilities();
  assert.equal(o.monster.area, 2);

  const s2 = setup();
  monster(s2.p, "BP01-012", 3);
  monster(s2.o, "BP02-002", 2);
  s2.game.queueFieldEffects("end-start", s2.p);
  await s2.game.resolveAbilities();
  assert.equal(s2.o.monster.area, 2); // did not invade this turn
  s2.p.advanced = true;
  s2.game.queueFieldEffects("end-start", s2.p);
  await s2.game.resolveAbilities();
  assert.equal(s2.o.monster.area, 3);
});

test("Jet Jaguar stack from discard (BP01-026 variants)", async () => {
  for (const id of ["BP01-026", "BP01-026#2", "BP01-026#3"]) {
    const { game, p, o } = setup();
    monster(p, "BP01-001", 1);
    monster(o, "BP02-002", 1);
    battle(p, 5, id);
    assert.equal(game.battleCP(p, 5), 7000, id);
    p.discard = [card("BP01-016"), card("BP01-072")]; // Gigan + Festival Godzilla
    game.queueFieldEffects("repel-start", p);
    await game.resolveAbilities();
    assert.deepEqual(p.areas[5].map(c => c.def.id), ["BP01-072", id], id);
    assert.equal(game.battleCP(p, 5), 12000, id);
  }
  const s2 = setup(req => req.kind === "choose-card" ? { skip: true } : undefined);
  monster(s2.p, "BP01-001", 1);
  monster(s2.o, "BP02-002", 1);
  battle(s2.p, 5, "BP01-026");
  s2.p.discard = [card("BP01-072")];
  s2.game.queueFieldEffects("repel-start", s2.p);
  await s2.game.resolveAbilities();
  assert.equal(s2.p.areas[5].length, 1); // declined
});

test("strategy effects (BP01-078/#2, BP01-079, BP02-019, BP02-069)", async () => {
  for (const id of ["BP01-078", "BP01-078#2"]) {
    const { game, p, o } = setup();
    monster(p, "BP01-001", 3);
    monster(o, "BP02-002", 1);
    game.placeStrategy(p, card(id));
    await game.resolveAbilities();
    assert.equal(p.monster.area, 6, id);
    game.placeStrategy(p, card(id));
    await game.resolveAbilities();
    assert.equal(p.monster.area, 6, id); // already at 6: no movement
  }

  const s2 = setup();
  monster(s2.p, "BP01-001", 1);
  monster(s2.o, "BP02-002", 1);
  s2.o.hand = [card("BP01-016"), card("BP01-016"), card("BP01-016"), card("BP01-016"), card("BP01-016")];
  s2.game.placeStrategy(s2.p, card("BP01-079"));
  await s2.game.resolveAbilities();
  assert.equal(s2.o.hand.length, 3);
  assert.equal(s2.o.discard.length, 2);

  const areas = [{ area: 2 }, { area: 5 }];
  const s3 = setup(req => req.kind === "choose-area" ? areas.shift() : undefined);
  monster(s3.p, "BP01-001", 3);
  monster(s3.o, "BP02-002", 1);
  battle(s3.p, 2, "BP01-016");
  s3.p.advanced = true;
  s3.game.placeStrategy(s3.p, card("BP02-019"));
  await s3.game.resolveAbilities();
  assert.equal(s3.p.areas[2], null);
  assert.equal(s3.p.areas[5].at(-1).def.id, "BP01-016");
  assert.equal(s3.p.monster.area, 4); // invaded this turn: advance 1

  const s4 = setup();
  monster(s4.p, "BP01-001", 3);
  monster(s4.o, "BP02-002", 1);
  battle(s4.p, 2, "BP01-016");
  s4.game.placeStrategy(s4.p, card("BP02-019"));
  await s4.game.resolveAbilities();
  assert.equal(s4.p.monster.area, 3); // no invasion: no advance

  const swapAreas = [{ area: 2 }, { area: 5 }];
  const s5 = setup(req => req.kind === "choose-area" ? swapAreas.shift() : undefined);
  monster(s5.p, "BP01-001", 1);
  monster(s5.o, "BP02-002", 1);
  battle(s5.o, 2, "BP01-016");
  battle(s5.o, 5, "BP01-017");
  s5.game.placeStrategy(s5.p, card("BP02-069"));
  await s5.game.resolveAbilities();
  assert.equal(s5.o.areas[2].at(-1).def.id, "BP01-017");
  assert.equal(s5.o.areas[5].at(-1).def.id, "BP01-016");
});

test("maser operation and co-op reveal (BP02-040, BP02-080)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-001", 8);
  monster(o, "BP02-002", 1);
  for (const [area, id] of [[1, "BP01-046"], [2, "BP02-031"], [3, "BP03-031"],
      [4, "BP01-046"], [5, "BP02-031"]]) battle(p, area, id);
  p.hand = [card("BP01-016"), card("BP01-017")];
  p.deck = Array.from({ length: 7 }, () => card("BP01-016"));
  game.placeStrategy(p, card("BP02-040"));
  await game.resolveAbilities();
  assert.equal(p.hand.length, 5);
  assert.equal(p.deck.length, 2);
  assert.equal(p.discard.length, 2);

  const s2 = setup();
  monster(s2.p, "BP01-001", 8);
  monster(s2.o, "BP02-002", 1);
  for (const area of [1, 2, 3, 4]) battle(s2.p, area, "BP01-046");
  battle(s2.p, 5, "BP05-057"); // name contains maser but it is a strategy, not a battle card
  s2.p.hand = [card("BP01-016")];
  s2.p.deck = [card("BP01-016")];
  s2.game.placeStrategy(s2.p, card("BP02-040"));
  await s2.game.resolveAbilities();
  assert.equal(s2.p.hand.length, 1); // only 4 maser battle cards: no effect
  assert.equal(s2.p.deck.length, 1);

  async function reveal(deckIds) {
    const s = setup();
    monster(s.p, "BP01-001", 1);
    monster(s.o, "BP02-002", 1);
    s.p.deck = deckIds.map(card);
    s.game.placeStrategy(s.p, card("BP02-080"));
    await s.game.resolveAbilities();
    return s.p;
  }
  let player = await reveal(["BP01-016", "BP01-017", "BP01-016"]); // differing traits
  assert.equal(player.hand.length, 2);
  assert.equal(player.deck.length, 1);
  player = await reveal(["BP01-016", "BP01-016", "BP01-017"]); // identical trait sets
  assert.equal(player.hand.length, 0);
  assert.equal(player.discard.length, 2);
  player = await reveal(["BP01-041", "BP01-011", "BP01-016"]); // subset traits still differ
  assert.equal(player.hand.length, 2);
});

test("end/repel phase effects (BP02-036, BP03-014, BP03-032, BP03-040, BP03-047)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-001", 4);
  monster(o, "BP02-002", 3);
  battle(p, 5, "BP02-036"); // adjacent to own monster
  game.queueFieldEffects("end-start", p);
  await game.resolveAbilities();
  assert.equal(o.monster.area, 2);
  monster(o, "BP02-029", 3); // threat 55000 > 40000
  game.queueFieldEffects("end-start", p);
  await game.resolveAbilities();
  assert.equal(o.monster.area, 3);

  const s2 = setup();
  monster(s2.p, "BP03-014", 1);
  monster(s2.o, "BP02-002", 1);
  s2.p.hand = [card("BP01-016")];
  s2.p.deck = [card("BP01-017"), card("BP01-016")];
  s2.game.queueFieldEffects("end-start", s2.p);
  await s2.game.resolveAbilities();
  assert.deepEqual(s2.p.hand.map(c => c.def.id), ["BP01-017"]);
  assert.equal(s2.p.discard.length, 1);

  const s3 = setup(req => req.kind === "choose-card" ? { skip: true } : undefined);
  monster(s3.p, "BP03-014", 1);
  monster(s3.o, "BP02-002", 1);
  s3.p.hand = [card("BP01-016")];
  s3.p.deck = [card("BP01-017")];
  s3.game.queueFieldEffects("end-start", s3.p);
  await s3.game.resolveAbilities();
  assert.equal(s3.p.hand.length, 1); // declined cost: no draw
  assert.equal(s3.p.deck.length, 1);

  const s4 = setup();
  monster(s4.p, "BP01-001", 4);
  monster(s4.o, "BP02-002", 1);
  battle(s4.p, 5, "BP03-032");
  s4.p.hand = [card("BP01-016"), card("BP01-016"), card("BP01-016")];
  assert.equal(s4.game.battleCP(s4.p, 5), 3000);
  s4.game.queueFieldEffects("repel-start", s4.p);
  await s4.game.resolveAbilities();
  assert.equal(s4.p.hand.length, 0);
  assert.equal(s4.game.battleCP(s4.p, 5), 6000); // +1000 per discarded card this turn
  s4.game.state.turn += 1;
  assert.equal(s4.game.battleCP(s4.p, 5), 3000); // bonus expires

  const s5 = setup(req => req.kind === "choose-area" &&
    req.prompt.includes("空區域") ? { area: 2 } : undefined);
  monster(s5.p, "BP01-001", 1);
  monster(s5.o, "BP02-002", 1);
  battle(s5.p, 5, "BP03-040"); // same column as opponent monster
  battle(s5.p, 6, "BP01-016");
  assert.equal(s5.game.battleCP(s5.p, 5), 9000);
  s5.game.queueFieldEffects("repel-start", s5.p);
  await s5.game.resolveAbilities();
  assert.equal(s5.p.areas[5], null);
  assert.equal(s5.p.areas[2].at(-1).def.id, "BP03-040"); // only itself moved
  assert.equal(s5.p.areas[6].at(-1).def.id, "BP01-016");
  assert.equal(s5.game.battleCP(s5.p, 2), 6000);

  const s6 = setup();
  monster(s6.p, "BP02-002", 1);
  monster(s6.o, "BP02-002", 1);
  battle(s6.p, 5, "BP03-047"); // same column as opponent monster
  s6.p.hand = [card("BP01-072")]; // weapon battle card as cost
  s6.p.deck = [card("BP01-016"), card("BP04-051"), card("BP01-017")];
  s6.game.queueFieldEffects("repel-start", s6.p);
  await s6.game.resolveAbilities();
  assert.deepEqual(s6.p.areas[5].map(c => c.def.id), ["BP03-047", "BP04-051"]);
  assert.deepEqual(s6.p.discard.map(c => c.def.id), ["BP01-072"]);
  assert.equal(s6.p.deck.length, 2); // searched, then shuffled

  const s7 = setup(req => req.kind === "choose-card" ? { skip: true } : undefined);
  monster(s7.p, "BP02-002", 1);
  monster(s7.o, "BP02-002", 1);
  battle(s7.p, 5, "BP03-047");
  s7.p.hand = [card("BP01-072")];
  s7.p.deck = [card("BP04-051")];
  s7.game.queueFieldEffects("repel-start", s7.p);
  await s7.game.resolveAbilities();
  assert.equal(s7.p.areas[5].length, 1); // declined cost: no search
  assert.equal(s7.p.deck.length, 1);
});

test("strategy-to-discard draw watcher (BP03-039)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-001", 1);
  monster(o, "BP02-002", 1);
  battle(p, 5, "BP03-039");
  const first = strategy(p, 0, "BP01-078");
  const second = strategy(p, 1, "BP01-079");
  p.deck = [card("BP01-016"), card("BP01-017"), card("BP01-016")];
  game.destroyStrategy(p, first);
  game.destroyStrategy(p, second);
  await game.resolveAbilities();
  assert.equal(p.hand.length, 2); // 1 draw per strategy card entering discard
  assert.equal(p.discard.length, 2);

  const s2 = setup(); // freezer stacks it instead: no discard entry, no draw
  monster(s2.p, "BP01-001", 1);
  monster(s2.o, "BP02-002", 1);
  battle(s2.p, 5, "BP03-039");
  battle(s2.p, 8, "BP02-012");
  const strat = strategy(s2.p, 0, "BP01-078");
  s2.p.deck = [card("BP01-016")];
  s2.game.destroyStrategy(s2.p, strat);
  await s2.game.resolveAbilities();
  assert.equal(s2.p.hand.length, 0);
  assert.equal(s2.p.discard.includes(strat), false);
  assert.deepEqual(s2.p.areas[8].map(c => c.def.id), ["BP01-078", "BP02-012"]);
});

test("Godzilla bones counting and scry, mothra choice (BP03-071, BP03-077)", async () => {
  const { game, p, o } = setup(req => req.kind === "choose-card" ? { skip: true } : undefined);
  monster(p, "BP01-001", 1);
  monster(o, "BP02-002", 1);
  battle(p, 2, "BP01-051");
  p.discard = [card("BP01-001"), card("BP01-001"), card("BP01-001"), card("BP01-001")];
  assert.equal(game.discardMonsterCount(p), 4);
  assert.equal(game.battleCP(p, 2), 3000);
  strategy(p, 0, "BP03-071"); // placed: does not count as a discard monster
  assert.equal(game.discardMonsterCount(p), 4);
  p.strategies[0] = null;
  p.discard.push(card("BP03-071"));
  assert.equal(game.discardMonsterCount(p), 5);
  assert.equal(game.battleCP(p, 2), 6000);

  p.deck = ["BP01-016", "BP01-017", "BP03-044", "BP01-016", "BP01-017", "BP03-044"].map(card);
  game.placeStrategy(p, card("BP03-071"));
  await game.resolveAbilities();
  assert.equal(p.hand.length, 2); // scry 4 (all discarded on skip), then draw 2
  assert.equal(p.deck.length, 0);
  assert.equal(p.discard.filter(c => c.def.id !== "BP03-071").length, 8);

  const s2 = setup();
  monster(s2.p, "BP01-001", 1);
  monster(s2.o, "BP02-002", 1);
  s2.p.discard = [card("BP02-021"), card("BP01-001")]; // grade III and grade I monsters
  s2.game.placeStrategy(s2.p, card("BP03-077"));
  await s2.game.resolveAbilities();
  assert.deepEqual(s2.p.hand.map(c => c.def.id), ["BP01-001"]); // grade II or lower only

  const s3 = setup(req => req.kind === "choose-option" &&
    req.options.some(option => option.label.includes("返回手牌")) ? { id: "1" } : undefined);
  monster(s3.p, "BP01-001", 1, 0, ["BP01-016", "BP01-016", "BP01-016", "BP01-016", "BP01-016"]);
  monster(s3.o, "BP02-002", 1);
  s3.p.discard = [card("BP02-021"), card("BP01-001")];
  s3.game.placeStrategy(s3.p, card("BP03-077"));
  await s3.game.resolveAbilities();
  assert.deepEqual(s3.p.hand.map(c => c.def.id), ["BP02-021"]); // any monster with 5+ under
});
