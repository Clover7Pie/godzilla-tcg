const assert = require("node:assert/strict");
const { test } = require("node:test");
const cards = require("../data/cards.json");
const definitions = require("../data/effect_definitions.json");
const expansionEffects = require("../data/expansion_effects.json");
const { decks } = require("../data/decks.json");
const { Game } = require("../js/engine");
const rules = require("../js/card-rules");

const byId = Object.fromEntries(cards.map(card => [card.id, card]));
const BATCH5 = ("BP01-063 BP02-012 BP02-022 BP02-059 BP02-060 BP02-062 BP02-064 BP02-064#2 " +
  "BP03-001 BP03-042 BP03-043 BP03-061 BP04-043 BP04-044 BP04-046 BP04-058 BP04-063 " +
  "BP04-069 BP04-070 BP04-071 BP04-080 BP05-025 BP05-028 BP05-041 BP05-042 BP05-043 " +
  "BP05-050").split(" ");
let serial = 0;
function card(id) {
  assert.ok(byId[id], id);
  return { uid: `b5-${++serial}`, num: id, def: byId[id] };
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

test("batch 5 binds 27 keyword groups, all battle-ready, pending drops to 75", () => {
  assert.equal(BATCH5.length, 27);
  for (const id of BATCH5) {
    assert.ok(byId[id].keywords.length > 0, id);
    assert.equal(rules.isBattleReady(byId[id]), true, id);
    if (definitions[id]) assert.deepEqual(byId[id].effectDefinitions, definitions[id], id);
    if (expansionEffects[id]) assert.deepEqual(byId[id].effects, expansionEffects[id], id);
    assert.ok(definitions[id] || expansionEffects[id], id);
  }
  const notReady = cards.filter(c => !rules.isBattleReady(c)).map(c => c.id);
  assert.equal(notReady.length, 38); // 36 pending + 2 token groups (Batch 6)
  assert.ok(notReady.includes("BP02-T02") && notReady.includes("BP04-T01"));
});

test("evolve-all strategies (BP01-063 grade<=4, BP04-080 areas 1-5 grade<=3)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-001", 1);
  monster(o, "BP01-041", 1);
  battle(p, 6, "BP01-050"); // grade 4 evolution
  battle(p, 7, "BP04-047"); // grade 5 evolution: not evolved by BP01-063
  p.deck = [card("BP03-044"), card("BP01-016")]; // mothra grade 3 target
  game.placeStrategy(p, card("BP01-063"));
  await game.resolveAbilities();
  assert.equal(p.areas[6].at(-1).def.id, "BP03-044");
  assert.equal(p.areas[7].at(-1).def.id, "BP04-047");

  const s2 = setup();
  monster(s2.p, "BP01-001", 1);
  monster(s2.o, "BP01-041", 1);
  battle(s2.p, 3, "BP03-044"); // grade 3 evolution in areas 1-5
  battle(s2.p, 6, "BP01-044"); // grade 1 evolution outside areas 1-5
  s2.p.deck = [card("BP01-050"), card("BP01-016")]; // mothra grade 4 target
  s2.game.placeStrategy(s2.p, card("BP04-080"));
  await s2.game.resolveAbilities();
  assert.equal(s2.p.areas[3].at(-1).def.id, "BP01-050");
  assert.equal(s2.p.areas[6].at(-1).def.id, "BP01-044");
});

test("BP02-012 stacks strategy-area discards under itself in area 8", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-001", 4);
  monster(o, "BP01-041", 1);
  const freezer = battle(p, 8, "BP02-012");
  const strat = strategy(p, 0, "BP01-016");
  game.destroyStrategy(p, strat);
  await game.resolveAbilities();
  assert.equal(p.strategies[0], null);
  assert.equal(p.discard.includes(strat), false);
  assert.deepEqual(p.areas[8].map(c => c.def.id), ["BP01-016", "BP02-012"]);
  assert.equal(p.areas[8].at(-1), freezer);

  const s2 = setup(req => req.kind === "yes-no" ? { yes: false } : undefined);
  monster(s2.p, "BP01-001", 4);
  monster(s2.o, "BP01-041", 1);
  battle(s2.p, 8, "BP02-012");
  const strat2 = strategy(s2.p, 0, "BP01-016");
  s2.game.destroyStrategy(s2.p, strat2);
  await s2.game.resolveAbilities();
  assert.equal(s2.p.discard.includes(strat2), true);
  assert.equal(s2.p.areas[8].length, 1);
});

test("BP02-012 awaken4 main-start repels with 2+ cards under it", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-003", 4);
  monster(o, "BP01-001", 3);
  o.monsterDeck = [card("BP01-002")];
  battle(p, 8, "BP02-012", ["BP01-016", "BP01-017"]);
  game.beginMainPhase(p);
  await game.resolveAbilities();
  assert.equal(o.monster.stack.at(-1).def.id, "BP01-002");

  const s2 = setup();
  monster(s2.p, "BP01-003", 4);
  monster(s2.o, "BP01-001", 3);
  s2.o.monsterDeck = [card("BP01-002")];
  battle(s2.p, 8, "BP02-012", ["BP01-016"]); // only 1 under
  s2.game.beginMainPhase(s2.p);
  await s2.game.resolveAbilities();
  assert.equal(s2.o.monster.stack.at(-1).def.id, "BP01-001");
});

test("BP02-022 appears the blue battle invasion cost", async () => {
  const { game, p, o } = setup();
  monster(p, "BP02-022", 3);
  monster(o, "BP01-041", 1);
  const cost = card("BP01-045"); // blue battle, icon 1
  p.hand = [cost];
  await game.doAdvance(p, cost.uid);
  assert.equal(p.monster.area, 4);
  assert.equal(p.discard.includes(cost), false);
  assert.ok(Object.values(p.areas).some(stack => stack?.at(-1) === cost));

  const s2 = setup();
  monster(s2.p, "BP02-022", 3);
  monster(s2.o, "BP01-041", 1);
  const red = card("BP01-016"); // red battle cost: no appearance
  s2.p.hand = [red];
  await s2.game.doAdvance(s2.p, red.uid);
  assert.equal(s2.p.discard.includes(red), true);
});

test("counterattack returns (BP02-059/062/064, BP04-063, BP05-042/043)", async () => {
  // BP02-059: discard 1 hand, return Godzilla (1991) battle
  let s = setup();
  monster(s.p, "BP01-001", 1); monster(s.o, "BP01-041", 1);
  battle(s.p, 2, "BP02-059");
  const g1991 = card("BP02-065");
  s.p.discard = [g1991];
  s.p.hand = [card("BP01-016")];
  s.game.destroyBattle(s.p, 2, s.o, "effect");
  await s.game.resolveAbilities();
  assert.equal(s.p.hand.includes(g1991), true);
  assert.equal(s.p.hand.length, 1); // cost discarded

  // BP02-062: return up to 1 SpaceGodzilla monster
  s = setup();
  monster(s.p, "BP01-001", 1); monster(s.o, "BP01-041", 1);
  battle(s.p, 2, "BP02-062");
  const space = card("BP02-055");
  s.p.discard = [space];
  s.game.destroyBattle(s.p, 2, s.o, "crush");
  await s.game.resolveAbilities();
  assert.equal(s.p.hand.includes(space), true);

  // BP02-064 / #2: CP with King Ghidorah or Megalon present; return KG monster
  s = setup();
  monster(s.p, "BP01-001", 1); monster(s.o, "BP01-041", 1);
  battle(s.p, 2, "BP02-064");
  assert.equal(s.game.battleCP(s.p, 2), 3000);
  battle(s.p, 3, "BP02-063"); // Megalon
  assert.equal(s.game.battleCP(s.p, 2), 6000);
  const kg = card("BP02-050");
  s.p.discard = [kg];
  s.game.destroyBattle(s.p, 2, s.o, "effect");
  await s.game.resolveAbilities();
  assert.equal(s.p.hand.includes(kg), true);
  battle(s.p, 2, "BP02-064#2");
  assert.equal(s.game.battleCP(s.p, 2), 6000);

  // BP04-063: return up to 1 Godzilla Earth battle
  s = setup();
  monster(s.p, "BP01-001", 1); monster(s.o, "BP01-041", 1);
  battle(s.p, 2, "BP04-063");
  const earth = card("BP04-065");
  s.p.discard = [earth];
  s.game.destroyBattle(s.p, 2, s.o, "effect");
  await s.game.resolveAbilities();
  assert.equal(s.p.hand.includes(earth), true);

  // BP05-042: return exactly 1 other 23rd-century battle, never itself
  s = setup();
  monster(s.p, "BP01-001", 1); monster(s.o, "BP01-041", 1);
  const kids = battle(s.p, 2, "BP05-042");
  const mother = card("BP05-041");
  s.p.discard = [mother];
  s.game.destroyBattle(s.p, 2, s.o, "effect");
  await s.game.resolveAbilities();
  assert.equal(s.p.hand.includes(mother), true);
  assert.equal(s.p.discard.includes(kids), true);

  s = setup();
  monster(s.p, "BP01-001", 1); monster(s.o, "BP01-041", 1);
  const kids2 = battle(s.p, 2, "BP05-042");
  s.game.destroyBattle(s.p, 2, s.o, "effect");
  await s.game.resolveAbilities();
  assert.equal(s.p.hand.length, 0);
  assert.equal(s.p.discard.includes(kids2), true);

  // BP05-043: discard 1 hand, return other green -0.0 card
  s = setup();
  monster(s.p, "BP01-001", 1); monster(s.o, "BP01-041", 1);
  battle(s.p, 2, "BP05-043");
  const green = card("BP05-046");
  s.p.discard = [green];
  s.p.hand = [card("BP01-016")];
  s.game.destroyBattle(s.p, 2, s.o, "effect");
  await s.game.resolveAbilities();
  assert.equal(s.p.hand.includes(green), true);
});

test("BP02-060 same-column CP and counterattack self-return", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-001", 1);
  monster(o, "BP01-041", 5); // same column as area 1
  const gigan = battle(p, 1, "BP02-060");
  assert.equal(game.battleCP(p, 1), 5000);
  game.destroyBattle(p, 1, o, "effect");
  await game.resolveAbilities();
  assert.equal(p.hand.includes(gigan), true); // opponent monster in areas 1-5

  const s2 = setup();
  monster(s2.p, "BP01-001", 1);
  monster(s2.o, "BP01-041", 6); // outside areas 1-5
  const gigan2 = battle(s2.p, 2, "BP02-060");
  s2.game.destroyBattle(s2.p, 2, s2.o, "effect");
  await s2.game.resolveAbilities();
  assert.equal(s2.p.discard.includes(gigan2), true);
});

test("awakening / overwhelm statics (BP04-058, BP04-069/070/071, BP05-028/041)", () => {
  const { game, p, o } = setup();
  monster(p, "BP01-003", 4);
  monster(o, "BP01-041", 1); // blue monster
  battle(p, 5, "BP04-058"); // adjacent to own monster area 4
  assert.equal(game.battleCP(p, 5), 5000);
  battle(p, 2, "BP04-058"); // not adjacent
  assert.equal(game.battleCP(p, 2), 2000);
  battle(p, 6, "BP04-069"); // same column as blue monster area 1
  assert.equal(game.battleCP(p, 6), 7000);
  battle(p, 7, "BP04-070"); // wants green monster
  assert.equal(game.battleCP(p, 7), 3000);
  monster(o, "BP02-041", 2); // green monster, same column as area 7
  assert.equal(game.battleCP(p, 7), 8000);
  battle(p, 3, "BP04-071"); // wants red monster; same column as area 8/3
  monster(o, "BP01-001", 8);
  assert.equal(game.battleCP(p, 3), 9000);
  monster(p, "BP01-002", 3); // awakening off below area 4
  assert.equal(game.battleCP(p, 3), 4000);

  const s2 = setup();
  monster(s2.p, "BP01-003", 6);
  monster(s2.o, "BP01-041", 6);
  battle(s2.p, 2, "BP05-028"); // awaken6 + overwhelm
  assert.equal(s2.game.battleCP(s2.p, 2), 9000);
  monster(s2.o, "BP01-041", 7); // overwhelm off
  assert.equal(s2.game.battleCP(s2.p, 2), 6000);
  monster(s2.p, "BP01-003", 4); // awaken6 off, overwhelm off
  assert.equal(s2.game.battleCP(s2.p, 2), 3000);

  const s3 = setup();
  monster(s3.p, "BP01-003", 4);
  monster(s3.o, "BP01-041", 1);
  battle(s3.p, 3, "BP05-041"); // MOTHER
  battle(s3.p, 8, "BP02-059"); // green, front/back adjacent to area 3
  assert.equal(s3.game.battleCP(s3.p, 8), 5000);
  battle(s3.p, 6, "BP02-059"); // green, not adjacent to area 3
  assert.equal(s3.game.battleCP(s3.p, 6), 2000);
  monster(s3.p, "BP01-002", 3); // awakening off
  assert.equal(s3.game.battleCP(s3.p, 8), 2000);
});

test("hand grade reductions and heat-ray CP (BP04-044, BP05-050)", () => {
  const { game, p, o } = setup();
  monster(p, "BP01-003", 4);
  monster(o, "BP01-041", 1);
  battle(p, 2, "BP01-045"); // non-red
  battle(p, 3, "BP01-016"); // red
  assert.equal(game.effectiveBattleGrade(card("BP04-044"), p), 6);
  monster(p, "BP01-002", 3); // awakening off
  assert.equal(game.effectiveBattleGrade(card("BP04-044"), p), 8);

  const s2 = setup();
  monster(s2.p, "BP01-003", 5);
  monster(s2.o, "BP01-041", 5);
  battle(s2.p, 2, "BP05-050");
  assert.equal(s2.game.battleCP(s2.p, 2), 10000);
  strategy(s2.p, 0, "PR-004");
  strategy(s2.p, 1, "BP05-066");
  assert.equal(s2.game.battleCP(s2.p, 2), 20000);
  assert.equal(s2.game.effectiveBattleGrade(card("BP05-050"), s2.p), 8);
  s2.p.discard = Array.from({ length: 5 }, () => card("BP05-046")); // -0.0 trait
  assert.equal(s2.game.effectiveBattleGrade(card("BP05-050"), s2.p), 6);
  monster(s2.o, "BP01-041", 6); // overwhelm off
  assert.equal(s2.game.effectiveBattleGrade(card("BP05-050"), s2.p), 8);
});

test("BP03-001 end-start advance and awaken6 threat", async () => {
  const { game, p, o } = setup();
  monster(p, "BP03-001", 4);
  monster(o, "BP01-041", 1);
  p.hand = [card("BP01-023")]; // grade 5 battle
  game.queueFieldEffects("end-start", p);
  await game.resolveAbilities();
  assert.equal(p.monster.area, 5);
  assert.equal(p.hand.length, 0);
  const base = byId["BP03-001"].threat;
  assert.equal(game.monsterThreat(p), base);
  p.monster.area = 6;
  assert.equal(game.monsterThreat(p), base + 5000);
});

test("BP03-042 stacks under evolution Mothra on invasion and evolves it", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-001", 3);
  monster(o, "BP01-041", 1);
  const gogo = battle(p, 8, "BP03-042");
  battle(p, 2, "BP01-050"); // Mothra larva, evolution 7
  p.deck = [card("BP01-044"), card("BP01-016")]; // mothra target
  const cost = card("BP01-016");
  p.hand = [cost];
  await game.doAdvance(p, cost.uid);
  assert.equal(p.areas[8], null);
  assert.equal(p.areas[2].at(-1).def.id, "BP01-044");
  assert.ok(p.areas[2].includes(gogo));
});

test("BP03-043 repel-start stacks under Land Moguera, searches Moguera on top", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-003", 4);
  monster(o, "BP01-041", 1);
  const falcon = battle(p, 2, "BP03-043");
  const land = battle(p, 3, "BP03-046"); // Land Moguera
  const moguera = card("BP03-036");
  p.deck = [moguera, card("BP01-016")];
  game.queueRepelStart(p, o);
  await game.resolveAbilities();
  assert.equal(p.areas[2], null);
  assert.equal(p.areas[3].at(-1), moguera);
  assert.ok(p.areas[3].includes(falcon));
  assert.ok(p.areas[3].indexOf(falcon) < p.areas[3].indexOf(land));

  const s2 = setup();
  monster(s2.p, "BP01-002", 3); // awakening off
  monster(s2.o, "BP01-041", 1);
  battle(s2.p, 2, "BP03-043");
  battle(s2.p, 3, "BP03-046");
  s2.p.deck = [card("BP03-036")];
  s2.game.queueRepelStart(s2.p, s2.o);
  await s2.game.resolveAbilities();
  assert.ok(s2.p.areas[2]);
});

test("repel-start under-card stacking (BP04-043 strategy, BP05-025 mill)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-003", 4);
  monster(o, "BP01-041", 1);
  battle(p, 2, "BP04-043");
  assert.equal(game.battleCP(p, 2), 7000);
  const strat = strategy(p, 0, "BP01-063"); // advance icon 2
  game.queueRepelStart(p, o);
  await game.resolveAbilities();
  assert.equal(p.strategies[0], null);
  assert.ok(p.areas[2].includes(strat));
  assert.equal(game.battleCP(p, 2), 17000);

  const s2 = setup();
  monster(s2.p, "BP01-003", 4);
  monster(s2.o, "BP01-041", 1);
  battle(s2.p, 2, "BP05-025");
  const icon2 = card("BP01-063");
  s2.p.deck = [icon2];
  s2.game.queueRepelStart(s2.p, s2.o);
  await s2.game.resolveAbilities();
  assert.ok(s2.p.areas[2].includes(icon2));
  assert.equal(s2.game.battleCP(s2.p, 2), 8000);

  const s3 = setup();
  monster(s3.p, "BP01-003", 4);
  monster(s3.o, "BP01-041", 1);
  battle(s3.p, 2, "BP05-025");
  const icon1 = card("BP01-016");
  s3.p.deck = [icon1];
  s3.game.queueRepelStart(s3.p, s3.o);
  await s3.game.resolveAbilities();
  assert.equal(s3.p.discard.includes(icon1), true);
  assert.equal(s3.game.battleCP(s3.p, 2), 3000);
});

test("discard appearance (BP03-061 invasion cost, BP04-046 opponent effect)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-002", 3);
  monster(o, "BP01-041", 1);
  const dagara = card("BP03-061"); // advance icon 1
  p.hand = [dagara];
  await game.doAdvance(p, dagara.uid);
  assert.equal(p.discard.includes(dagara), false);
  assert.ok(Object.values(p.areas).some(stack => stack?.at(-1) === dagara));
  p.monster.area = 6;
  const area = game.battleAreaOf(p, dagara);
  assert.equal(game.battleCP(p, area), 6000); // awaken6 +3000

  const s2 = setup();
  monster(s2.p, "BP01-003", 6);
  monster(s2.o, "BP01-041", 1);
  const rodan = card("BP04-046");
  s2.p.hand = [rodan];
  s2.game.discardHandCard(s2.p, rodan, s2.o);
  await s2.game.resolveAbilities();
  assert.ok(Object.values(s2.p.areas).some(stack => stack?.at(-1) === rodan));
  const area2 = s2.game.battleAreaOf(s2.p, rodan);
  assert.equal(s2.game.battleCP(s2.p, area2), 5000); // awaken6 +3000

  const s3 = setup();
  monster(s3.p, "BP01-003", 6);
  monster(s3.o, "BP01-041", 1);
  const rodan2 = card("BP04-046");
  s3.p.hand = [rodan2];
  s3.game.discardHandCard(s3.p, rodan2, s3.p); // own discard: no appearance
  await s3.game.resolveAbilities();
  assert.equal(s3.p.discard.includes(rodan2), true);
});
