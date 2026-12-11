const assert = require("node:assert/strict");
const { test } = require("node:test");
const cards = require("../data/cards.json");
const definitions = require("../data/effect_definitions.json");
const expansionEffects = require("../data/expansion_effects.json");
const { decks } = require("../data/decks.json");
const { Game } = require("../js/engine");
const rules = require("../js/card-rules");

const byId = Object.fromEntries(cards.map(card => [card.id, card]));
const BATCH4 = ("BP01-014 BP01-014#2 BP01-028 BP01-038 BP02-017 BP02-029 BP02-039 BP03-027 " +
  "BP03-063 BP03-068 BP04-006 BP04-027 BP04-028 BP04-066 BP04-068 BP04-072 BP04-073 " +
  "BP04-081 BP05-007 BP05-044 BP05-045 BP05-052 BP05-058 BP05-059 BP05-060 BP05-065 " +
  "FC01-005").split(" ");
let serial = 0;
function card(id) {
  assert.ok(byId[id], id);
  return { uid: `b4-${++serial}`, num: id, def: byId[id] };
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

test("batch 4 binds 27 turn groups, all battle-ready, pending drops to 102", () => {
  assert.equal(BATCH4.length, 27);
  for (const id of BATCH4) {
    assert.ok(byId[id].keywords.includes("相手のターン中") ||
      byId[id].keywords.includes("あなたのターン中"), id);
    assert.equal(rules.isBattleReady(byId[id]), true, id);
    if (definitions[id]) assert.deepEqual(byId[id].effectDefinitions, definitions[id], id);
    if (expansionEffects[id]) assert.deepEqual(byId[id].effects, expansionEffects[id], id);
    assert.ok(definitions[id] || expansionEffects[id], id);
  }
  const notReady = cards.filter(c => !rules.isBattleReady(c)).map(c => c.id);
  assert.equal(notReady.length, 77); // 75 pending + 2 token groups (Batch 5)
  assert.ok(notReady.includes("BP02-T02") && notReady.includes("BP04-T01"));
});

test("cannot-battle exclusions (BP01-014/#2, BP01-028, BP04-006, BP05-052)", () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 1);
  battle(p, 2, "BP01-023"); // grade 5, CP 4000
  battle(p, 3, "BP01-024"); // grade 6
  const grade6CP = game.battleCP(p, 3);
  monster(o, "BP01-014", 4);
  battle(o, 1, "BP01-016");
  assert.equal(game.repelTotal(p), 4000 + grade6CP); // only 1 defender battle
  battle(o, 2, "BP01-016");
  assert.equal(game.repelTotal(p), grade6CP); // grade 5 cannot battle
  monster(o, "BP01-014#2", 4);
  assert.equal(game.repelTotal(p), grade6CP);
  monster(o, "BP01-035", 4);
  o.areas = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null };
  strategy(o, 0, "BP01-028");
  battle(p, 4, "BP02-011"); // grade 3, CP 2000
  assert.equal(game.repelTotal(p), 4000 + grade6CP);
  o.strategies = [null, null, null];
  monster(o, "BP04-006", 4);
  o.discard = [card("BP01-061"), card("BP02-069")];
  assert.equal(game.repelTotal(p), 4000 + grade6CP + 2000);
  o.discard.push(card("BP03-072")); // third grade-1 strategy
  assert.equal(game.repelTotal(p), grade6CP); // grades 3 and 5 cannot battle
  monster(o, "BP01-035", 4);
  strategy(o, 0, "BP05-052");
  battle(o, 1, "BP01-016");
  assert.equal(game.repelTotal(p), 4000 + grade6CP + 2000);
  battle(o, 2, "BP01-016");
  assert.equal(game.repelTotal(p), 0); // grade 6 and below cannot battle
  battle(p, 5, "BP04-066"); // grade 7, CP 5000
  assert.equal(game.repelTotal(p), 5000);
});

test("BP01-038 retreats only at repel total 50000 or less", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 1);
  for (const area of [2, 3, 4, 5]) battle(p, area, "BP04-068"); // 11000 x4
  monster(o, "BP01-038", 6);
  await game.endMainPhase();
  assert.equal(o.monster.area, 5);
  assert.equal(o.monster.stack.length, 1);
  assert.equal(game.state.over, false);

  const s2 = setup();
  monster(s2.p, "BP01-035", 1);
  for (const area of [2, 3, 4, 5, 6]) battle(s2.p, area, "BP04-068"); // 55000
  monster(s2.o, "BP01-038", 6);
  await s2.game.endMainPhase();
  assert.equal(s2.game.state.over, true); // repelled, no next monster
  assert.equal(s2.game.state.winner, 0);
});

test("repel bonuses and BP05-060 (BP02-017, ignore grade, ability loss)", () => {
  const { game, p, o } = setup();
  monster(p, "BP01-014", 1);
  monster(o, "BP01-035", 5);
  strategy(p, 0, "BP02-017");
  for (const area of [2, 3, 4]) battle(p, area, "BP01-016");
  assert.equal(game.repelTotal(p), 3000);
  battle(p, 5, "BP01-016");
  assert.equal(game.repelTotal(p), 4000 + 5000);

  const bond = card("BP05-060");
  p.hand = [bond];
  assert.equal(game.effectiveStrategyGrade(bond, p), 0); // grade IV Godzilla
  assert.equal(game.canPlayStrategy(p, bond), true);
  monster(p, "BP01-035", 1); // grade III
  assert.equal(game.effectiveStrategyGrade(bond, p), 7);

  const s2 = setup();
  monster(s2.p, "BP01-014", 4);
  monster(s2.o, "BP01-035", 5);
  strategy(s2.p, 0, "BP05-060");
  battle(s2.p, 1, "BP01-016");
  battle(s2.p, 2, "BP02-030"); // baby Godzilla trait
  const babyCP = s2.game.battleCP(s2.p, 2);
  assert.equal(s2.game.repelTotal(s2.p), 1000 + babyCP + 10000);
  // Opponent turn: Godzilla monster loses abilities, cannot-battle is off.
  s2.game.state.current = 1;
  battle(s2.o, 3, "BP01-023"); // grade 5, CP 4000
  assert.deepEqual(s2.game.monsterDef(s2.p).effects, []);
  assert.equal(s2.game.repelTotal(s2.o), 4000);
});

test("hand grade modifiers (BP02-039, BP05-065, BP04-028, BP04-066, BP04-068, BP05-045)", () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 8);
  monster(o, "BP01-035", 5);
  strategy(p, 0, "BP02-039");
  const biollante = card("BP01-058"); // grade 7
  assert.equal(game.effectiveBattleGrade(biollante, p), 4);
  assert.equal(game.effectiveBattleGrade(card("BP01-024"), p), 6);
  game.state.current = 1;
  assert.equal(game.effectiveBattleGrade(biollante, p), 7);
  game.state.current = 0;
  p.strategies = [null, null, null];
  strategy(o, 0, "BP05-065");
  assert.equal(game.effectiveBattleGrade(card("BP02-011"), p), 4);
  o.strategies = [null, null, null];

  const strat5 = card("BP02-039");
  monster(o, "BP04-028", 3);
  assert.equal(game.effectiveStrategyGrade(strat5, p), 8);
  monster(o, "BP01-035", 3);
  battle(o, 1, "BP04-066");
  assert.equal(game.effectiveStrategyGrade(strat5, p), 5); // only green battles
  battle(o, 2, "BP01-016"); // red
  assert.equal(game.effectiveStrategyGrade(strat5, p), 7);
  o.areas = { 1: null, 2: null, 3: null, 4: null, 5: null, 6: null, 7: null, 8: null };

  battle(p, 1, "BP04-068");
  p.discard = [card("BP01-016"), card("BP01-052"), card("BP04-066")]; // red/blue/green
  assert.equal(game.effectiveStrategyGrade(strat5, p), 2);
  strategy(p, 0, "BP01-028");
  assert.equal(game.effectiveStrategyGrade(strat5, p), 5);
  p.strategies = [null, null, null];

  battle(o, 5, "BP05-045");
  assert.equal(game.canPlayStrategy(p, strat5), false); // original grade = area 5
  assert.equal(game.canPlayStrategy(p, card("BP05-052")), true); // grade 4
  strategy(p, 0, "BP01-028");
  assert.equal(game.canPlayStrategy(p, strat5), true);
});

test("BP03-027 grade reduction and invasion discard", async () => {
  const { game, p, o } = setup();
  monster(p, "BP03-027", 2, 0, ["BP01-016", "BP01-016", "BP01-016"]);
  monster(o, "BP01-035", 5);
  battle(o, 3, "BP01-023"); // grade 5
  assert.equal(game.battleGrade(o, 3), 3);
  monster(p, "BP03-027", 2, 0, ["BP01-016", "BP01-016"]);
  assert.equal(game.battleGrade(o, 3), 5);
  monster(p, "BP03-027", 2, 0,
    ["BP01-016", "BP01-016", "BP01-016", "BP01-016", "BP01-016"]);
  o.hand = Array.from({ length: 6 }, () => card("BP01-016"));
  game.advanceMonster(p, 1, card("BP01-016"));
  await game.resolveAbilities();
  assert.equal(p.monster.area, 3);
  assert.equal(o.hand.length, 4);
});

test("monster-appear watchers (BP03-063, FC01-005) and repel hand discard", async () => {
  const { game, p, o } = setup();
  const topCard = monster(p, "BP01-035", 4);
  monster(o, "BP01-035", 5);
  p.discard = [card("BP03-063")];
  game.queueMonsterAppear(p, topCard);
  await game.resolveAbilities();
  assert.equal(p.discard.length, 0);
  assert.equal(p.areas[1].at(-1).num, "BP03-063");

  const s2 = setup();
  const top2 = monster(s2.p, "BP01-035", 3);
  monster(s2.o, "BP01-035", 5);
  s2.p.discard = [card("BP03-063")];
  s2.game.queueMonsterAppear(s2.p, top2);
  await s2.game.resolveAbilities();
  assert.equal(s2.p.discard.length, 1); // area below 4

  const s3 = setup();
  const top3 = monster(s3.p, "BP01-035", 4);
  monster(s3.o, "BP01-035", 5);
  strategy(s3.p, 0, "FC01-005");
  s3.p.deck = [card("BP01-011"), card("BP01-016"), card("BP01-012"),
    card("BP01-017"), card("BP01-018"), card("BP01-019")];
  s3.game.queueMonsterAppear(s3.p, top3);
  await s3.game.resolveAbilities();
  assert.deepEqual(s3.p.hand.map(c => c.num), ["BP01-011", "BP01-012"]);
  assert.equal(s3.p.discard.length, 3);
  assert.equal(s3.p.deck.length, 1);
  s3.game.queueRepelStart(s3.p, s3.o);
  await s3.game.resolveAbilities();
  assert.equal(s3.p.hand.length, 0);
  assert.equal(s3.p.discard.length, 5);
});

test("invasion/forward blocks and vertical move (BP03-068, BP04-081)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 3);
  monster(o, "BP01-035", 5);
  battle(p, 5, "BP01-016");
  battle(p, 8, "BP01-017");
  const placed = card("BP03-068");
  game.placeStrategy(p, placed);
  await game.resolveAbilities();
  assert.equal(p.monster.area, 8);
  assert.equal(p.areas[8], null);
  assert.ok(p.areas[5]); // areas 4-7 not destroyed
  assert.equal(p.discard.length, 1);
  assert.equal(game.canAdvance(p), false);

  const s2 = setup();
  monster(s2.p, "BP01-035", 3);
  monster(s2.o, "BP01-035", 5);
  strategy(s2.p, 0, "BP04-081");
  assert.equal(s2.game.canAdvance(s2.p), false);
  assert.equal(s2.game.advanceMonster(s2.p, 1), false);
  assert.equal(s2.p.monster.area, 3);
  assert.equal(s2.game.advanceMonster(s2.p, 1, card("BP01-016")), false);
});

test("BP04-027 main-start discard icon 2 to repel, both turns", async () => {
  const { game, p, o } = setup();
  monster(p, "BP04-027", 4);
  p.monsterDeck = [card("BP04-028")];
  monster(o, "BP01-035", 5);
  assert.equal(game.canAdvance(p), false); // no_forward
  o.hand = [card("BP01-026"), card("BP01-016")]; // icon 2 first
  game.state.current = 1;
  await game.beginMainPhase(o);
  assert.equal(o.hand.length, 1);
  assert.equal(p.monster.stack.at(-1).num, "BP04-028");

  const s2 = setup();
  monster(s2.p, "BP04-027", 4);
  s2.p.monsterDeck = [card("BP04-028")];
  monster(s2.o, "BP01-035", 5);
  s2.p.hand = [card("BP01-026")];
  await s2.game.beginMainPhase(s2.p);
  assert.equal(s2.p.hand.length, 0);
  assert.equal(s2.p.monster.stack.at(-1).num, "BP04-028");
});

test("deck-appear and return-to-hand watchers (BP04-028, BP04-072, BP04-073)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 1);
  monster(o, "BP04-028", 3);
  battle(o, 5, "BP04-072");
  p.hand = [card("BP01-017"), card("BP01-018")];
  o.deck = [card("BP01-019")];
  game.placeBattle(p, card("BP01-016"), 2, "deck");
  await game.resolveAbilities();
  assert.equal(p.hand.length, 1);
  assert.deepEqual(o.hand.map(c => c.num), ["BP01-019"]);

  const s2 = setup();
  monster(s2.p, "BP01-035", 1);
  monster(s2.o, "BP01-035", 5);
  battle(s2.o, 1, "BP04-073");
  s2.o.discard = [card("BP01-017")];
  const back = card("BP01-016");
  s2.p.discard = [back];
  assert.equal(s2.game.returnDiscardToHand(s2.p, back), true);
  await s2.game.resolveAbilities();
  assert.deepEqual(s2.p.hand.map(c => c.num), ["BP01-016"]);
  assert.deepEqual(s2.o.hand.map(c => c.num), ["BP01-017"]);
});

test("BP05-007 draws and discards on even areas", async () => {
  const { game, p, o } = setup();
  monster(p, "BP05-007", 1);
  monster(o, "BP01-035", 5);
  p.deck = [card("BP01-016"), card("BP01-017")];
  p.hand = [card("BP01-018")];
  game.advanceMonster(p, 1);
  await game.resolveAbilities();
  assert.equal(p.monster.area, 2);
  assert.equal(p.hand.length, 1);
  assert.equal(p.discard.length, 2);
  game.advanceMonster(p, 1);
  await game.resolveAbilities();
  assert.equal(p.monster.area, 3);
  assert.equal(p.hand.length, 1);
  assert.equal(p.discard.length, 2);
});

test("Godzilla Tower and Gigan CP, immobile (BP05-044, BP05-045)", () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 1);
  monster(o, "BP01-035", 2);
  battle(p, 4, "BP05-044");
  battle(o, 2, "BP01-023"); // CP 4000, same column, farther
  battle(o, 7, "BP01-016"); // CP 1000, same column, nearest front area
  assert.equal(game.battleCP(p, 4), 3000 + 1000);
  game.state.current = 1;
  assert.equal(game.battleCP(p, 4), 3000); // nearest CP only on own turn
  game.state.current = 0;
  battle(p, 5, "BP01-016");
  game.moveBattleTo(p, 4, 5);
  assert.equal(p.areas[4].at(-1).num, "BP05-044");
  assert.equal(p.areas[5].at(-1).num, "BP01-016");
  battle(p, 1, "BP05-045");
  assert.equal(game.battleCP(p, 1), 6000);
  p.areas[4] = null;
  assert.equal(game.battleCP(p, 1), 3000);
});

test("BP02-029 doubles same-column CP at repel start", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 1);
  monster(o, "BP02-029", 4);
  battle(p, 2, "BP01-023"); // same column as area 4, CP 4000
  battle(p, 7, "BP01-016"); // same column, CP 1000
  battle(p, 3, "BP01-016"); // different column
  game.queueRepelStart(p, o);
  await game.resolveAbilities();
  assert.equal(game.battleCP(p, 2), 8000);
  assert.equal(game.battleCP(p, 7), 2000);
  assert.equal(game.battleCP(p, 3), 1000);
  assert.equal(game.repelTotal(p), 11000);
});

test("BP05-058 stores battles under it and re-appears them on leaving", async () => {
  const { game, p, o } = setup(req => req.kind === "choose-area"
    ? req.options.find(option => option.label.includes("（空）")) || req.options[0]
    : undefined);
  monster(p, "BP01-035", 1);
  monster(o, "BP01-035", 5);
  const placed = strategy(p, 0, "BP05-058");
  battle(p, 2, "BP02-011", ["BP01-016"]); // grade 3 stack
  battle(p, 3, "BP01-023"); // grade 5 stays
  battle(p, 4, "BP05-044"); // grade 4 stored
  await game.endMainPhase();
  assert.equal(p.areas[2], null);
  assert.equal(p.areas[4], null);
  assert.ok(p.areas[3]);
  assert.equal(p.strategies[0].under.length, 2);
  assert.equal(game.destroyStrategy(p, placed), true);
  await game.resolveAbilities();
  const appeared = [1, 2, 3, 4, 5, 6, 7, 8]
    .filter(a => p.areas[a]).map(a => p.areas[a].at(-1).num).sort();
  assert.deepEqual(appeared, ["BP01-023", "BP02-011", "BP05-044"]);
  const stackArea = [1, 2, 3, 4, 5, 6, 7, 8]
    .find(a => p.areas[a]?.at(-1).num === "BP02-011");
  assert.equal(p.areas[stackArea].length, 2); // stack preserved
});

test("BP05-059 appears a Destoroyah discarded by opponent effect", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 8);
  monster(o, "BP01-035", 5);
  strategy(p, 0, "BP05-059");
  const destoroyah = card("BP05-034");
  p.hand = [destoroyah];
  game.state.current = 1;
  game.discardHandCard(p, destoroyah, o);
  await game.resolveAbilities();
  assert.equal(p.areas[1].at(-1).num, "BP05-034");

  const s2 = setup();
  monster(s2.p, "BP01-035", 1);
  monster(s2.o, "BP01-035", 5);
  strategy(s2.p, 0, "BP05-059");
  const own = card("BP05-034");
  s2.p.hand = [own];
  s2.game.state.current = 1;
  s2.game.discardHandCard(s2.p, own, s2.p); // own effect: no appearance
  await s2.game.resolveAbilities();
  assert.equal(s2.p.discard.length, 1);
  assert.equal(s2.p.areas[1], null);
});
