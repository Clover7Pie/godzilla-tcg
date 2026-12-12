const assert = require("node:assert/strict");
const { test } = require("node:test");
const cards = require("../data/cards.json");
const definitions = require("../data/effect_definitions.json");
const expansionEffects = require("../data/expansion_effects.json");
const { decks } = require("../data/decks.json");
const { Game } = require("../js/engine");
const rules = require("../js/card-rules");

const byId = Object.fromEntries(cards.map(card => [card.id, card]));
const BATCH3 = ("BP01-001 BP01-020 BP01-020#2 BP01-022 BP01-023 BP01-031 BP01-037 BP01-056 " +
  "BP01-061 BP01-066 BP01-073#2 BP02-005 BP02-011 BP02-044 BP02-074 BP03-002 BP03-015 " +
  "BP03-016 BP03-060 BP03-074 BP03-079 BP04-001 BP04-010 BP04-050 BP04-052 BP04-062 " +
  "BP04-062#2 BP05-001 BP05-013 BP05-017 BP05-021 BP05-046 BP05-062 BP05-062#2 BP05-064 PR-020").split(" ");
let serial = 0;
function card(id) {
  assert.ok(byId[id], id);
  return { uid: `b3-${++serial}`, num: id, def: byId[id] };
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
      if (req.kind === "destroy-targets") return { areas: req.options.slice(0, req.max).map(x => x.area) };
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
function battle(p, area, id) {
  const placed = card(id);
  p.areas[area] = [placed];
  return placed;
}
function strategy(p, slot, id) {
  const placed = card(id);
  p.strategies[slot] = { card: placed, placedTurn: 0 };
  return placed;
}
async function placeStrategy(game, p, id) {
  const placed = card(id);
  game.placeStrategy(p, placed);
  await game.resolveAbilities();
  return placed;
}

test("batch 3 binds 36 rage groups, all battle-ready, pending drops to 129", () => {
  assert.equal(BATCH3.length, 36);
  for (const id of BATCH3) {
    assert.ok(byId[id].keywords.includes("怒り"), id);
    assert.equal(rules.isBattleReady(byId[id]), true, id);
    if (definitions[id]) assert.deepEqual(byId[id].effectDefinitions, definitions[id], id);
    if (expansionEffects[id]) assert.deepEqual(byId[id].effects, expansionEffects[id], id);
    assert.ok(definitions[id] || expansionEffects[id], id);
  }
  const notReady = cards.filter(c => !rules.isBattleReady(c)).map(c => c.id);
  assert.equal(notReady.length, 2); // 0 pending + 2 token groups (Batch 7)
  assert.ok(notReady.includes("BP02-T02") && notReady.includes("BP04-T01"));
});

test("static CP rage bonuses (BP01-023, BP02-011, BP01-056)", () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 1, 1); monster(o, "BP01-035", 5, 3);
  battle(p, 2, "BP01-023"); // cp 4000, +3000 at rage>=2
  battle(p, 3, "BP02-011");
  assert.equal(game.battleCP(p, 2), 4000);
  p.monster.rage = 2;
  assert.equal(game.battleCP(p, 2), 7000);
  assert.equal(game.battleCP(p, 3), byId["BP02-011"].counter_power + 3000);
  battle(p, 8, "BP01-056"); // cp 5000, same column as o monster area3, +3000 per opp rage
  o.monster.area = 3;
  assert.equal(game.battleCP(p, 8), 5000 + 9000);
  o.monster.area = 5; // different column from area8
  assert.equal(game.battleCP(p, 8), 5000);
});

test("strategy rage effects (BP01-031, BP01-061, BP03-079, BP05-062, BP02-074)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 1, 1); monster(o, "BP05-021", 5, 5); // opp grade 3
  const place = async id => { await placeStrategy(game, p, id); p.strategies = [null, null, null]; };
  o.hand = [card("BP01-016"), card("BP01-017"), card("BP01-018"), card("BP01-019")];
  await place("BP01-031"); // rage 1 < 2: no discard
  assert.equal(o.hand.length, 4);
  p.monster.rage = 2;
  await place("BP01-031");
  assert.equal(o.hand.length, 2);
  await place("BP01-061"); // opp rage 5 -> -3
  assert.equal(o.monster.rage, 2);
  await place("BP01-061"); // opp rage 2 < 5: nothing
  assert.equal(o.monster.rage, 2);
  o.monster.rage = 8;
  await place("BP05-062"); // halve: 8 -> 4
  assert.equal(o.monster.rage, 4);
  o.monster.rage = 3;
  await place("BP05-062#2"); // halve round up: 3 -> 2
  assert.equal(o.monster.rage, 2);
  await place("BP03-079"); // set to 0
  assert.equal(o.monster.rage, 0);
  p.monster.rage = 0;
  await place("BP02-074"); // gain = opp monster grade 3
  assert.equal(p.monster.rage, 3);
});

test("BP05-064 invaded rage and ghidorah repel bonus", async () => {
  const { game, p, o } = setup();
  monster(p, "BP05-021", 3, 0); monster(o, "BP01-035", 5);
  battle(p, 2, "BP03-060"); // cp 5000
  await placeStrategy(game, p, "BP05-064"); // not invaded yet
  assert.equal(p.monster.rage, 0);
  assert.equal(game.repelTotal(p), 10000); // 5000 battle + 5000 strategy bonus
  p.advanced = true;
  await placeStrategy(game, p, "BP05-064");
  assert.equal(p.monster.rage, 2);
  monster(p, "BP01-035", 3, 0); // non-ghidorah: no bonus
  assert.equal(game.repelTotal(p), 5000);
});

test("phase triggers (BP01-001 mill, BP04-001 same column, BP03-002 costs)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-001", 1, 0); monster(o, "BP01-035", 5);
  p.deck = [card("BP01-016")]; // battle card: no rage
  game.queueFieldEffects("repel-start", p);
  await game.resolveAbilities();
  assert.equal(p.monster.rage, 0);
  assert.equal(p.discard.length, 1);
  p.deck = [card("BP01-037")]; // monster card: rage +1
  game.queueFieldEffects("repel-start", p);
  await game.resolveAbilities();
  assert.equal(p.monster.rage, 1);

  const s2 = setup();
  monster(s2.p, "BP04-001", 2, 0); monster(s2.o, "BP01-035", 5);
  s2.game.state.current = 1; // opponent turn repel phase
  s2.game.queueFieldEffects("repel-start", s2.o);
  await s2.game.resolveAbilities();
  assert.equal(s2.p.monster.rage, 1); // no opp battle in column of area2
  battle(s2.o, 7, "BP01-016"); // same column as area2
  s2.game.queueFieldEffects("repel-start", s2.o);
  await s2.game.resolveAbilities();
  assert.equal(s2.p.monster.rage, 1);

  const s3 = setup();
  monster(s3.p, "BP03-002", 4, 0); monster(s3.o, "BP01-035", 5);
  s3.p.hand = [card("BP01-022")]; // grade5 battle
  s3.game.state.current = 1;
  s3.game.queueFieldEffects("repel-start", s3.o);
  await s3.game.resolveAbilities();
  assert.equal(s3.p.monster.rage, 1);
  assert.equal(s3.p.hand.length, 0);
  monster(s3.p, "BP03-002", 8, 0);
  s3.p.hand = [card("BP01-023")];
  s3.game.state.current = 0; // own repel phase, awaken 8: +2
  s3.game.queueFieldEffects("repel-start", s3.p);
  await s3.game.resolveAbilities();
  assert.equal(s3.p.monster.rage, 2);
});

test("advance triggers (BP01-037, BP02-044, BP05-017)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-037", 1, 0); monster(o, "BP01-035", 5);
  p.hand = [card("BP01-028"), card("BP01-016")]; // strategy + invasion cost (icon1)
  await game.doAdvance(p, p.hand[1].uid);
  assert.equal(p.monster.area, 2);
  assert.equal(p.monster.rage, 1); // discarded strategy
  assert.equal(p.hand.length, 0);

  const s2 = setup();
  monster(s2.p, "BP02-044", 1, 0); monster(s2.o, "BP01-035", 7, 4);
  s2.p.hand = [card("BP05-050")]; // icon2: 【進攻時】 fires per area (review ruling)
  await s2.game.doAdvance(s2.p, s2.p.hand[0].uid);
  assert.equal(s2.o.monster.rage, 0); // -2 twice
  s2.o.monster.area = 3;
  s2.game.queueFieldEffects("end-start", s2.p);
  await s2.game.resolveAbilities();
  assert.equal(s2.p.monster.rage, 2); // opp area 1-5 at own end phase

  const s3 = setup();
  monster(s3.p, "BP05-017", 1, 0); monster(s3.o, "BP01-035", 5, 4);
  s3.p.hand = [card("BP05-050")]; // icon2, trait -0.0: -1 per step
  await s3.game.doAdvance(s3.p, s3.p.hand[0].uid);
  assert.equal(s3.p.monster.area, 3);
  assert.equal(s3.o.monster.rage, 2);
});

test("invasion watchers in area 8 (BP01-020, BP04-050)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 1, 2); monster(o, "BP01-035", 5);
  battle(p, 8, "BP01-020");
  p.deck = [card("BP01-016"), card("SD01-002")]; // SD01-002 is assault monster
  p.hand = [card("BP01-017")]; // icon1 cost
  await game.doAdvance(p, p.hand[0].uid);
  assert.equal(p.monster.rage, 1); // paid 1
  assert.ok(p.hand.some(c => c.num === "SD01-002"));

  const s2 = setup(req => req.kind === "choose-option" ? req.options[1] : undefined);
  monster(s2.p, "BP01-035", 1, 0); monster(s2.o, "BP01-035", 5, 3);
  battle(s2.p, 8, "BP04-050");
  s2.p.hand = [card("BP01-016"), card("BP01-017")];
  await s2.game.doAdvance(s2.p, s2.p.hand[1].uid); // choose discard -> opp rage -1
  assert.equal(s2.o.monster.rage, 2);
  assert.equal(s2.p.hand.length, 0);

  const s3 = setup(); // default first option: draw then discard
  monster(s3.p, "BP01-035", 1, 0); monster(s3.o, "BP01-035", 5, 3);
  battle(s3.p, 8, "BP04-050");
  s3.p.deck = [card("BP01-018")];
  s3.p.hand = [card("BP01-016")];
  await s3.game.doAdvance(s3.p, s3.p.hand[0].uid);
  assert.equal(s3.o.monster.rage, 3);
  assert.equal(s3.p.hand.length, 0); // drew 1, discarded 1
});

test("rage-gain watchers (BP01-022, BP02-005, BP05-013, BP05-021)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 1, 0); monster(o, "BP01-035", 5);
  battle(p, 2, "BP01-022");
  battle(p, 3, "BP01-016");
  game.gainRage(p, 1); // move other battle to first empty area (4)
  await game.resolveAbilities();
  assert.equal(p.areas[3], null);
  assert.ok(p.areas[4]);

  const s2 = setup();
  monster(s2.p, "BP02-005", 6, 0); monster(s2.o, "BP01-035", 5);
  strategy(s2.p, 0, "BP01-028");
  s2.o.hand = [card("BP01-016"), card("BP01-017"), card("BP01-018"), card("BP01-019"), card("BP01-020")];
  s2.game.gainRage(s2.p, 1);
  await s2.game.resolveAbilities();
  assert.equal(s2.o.hand.length, 3);

  const s3 = setup();
  monster(s3.p, "BP05-013", 1, 0); monster(s3.o, "BP01-035", 5);
  s3.p.deck = [card("BP01-016"), card("BP01-017"), card("BP01-018"), card("BP01-019")];
  s3.game.gainRage(s3.p, 2); // simultaneous +2: mill only 2, once per turn
  await s3.game.resolveAbilities();
  assert.equal(s3.p.discard.length, 2);
  s3.game.gainRage(s3.p, 1);
  await s3.game.resolveAbilities();
  assert.equal(s3.p.discard.length, 2);
  s3.game.state.turn++;
  s3.game.gainRage(s3.p, 1);
  await s3.game.resolveAbilities();
  assert.equal(s3.p.discard.length, 4);

  const s4 = setup();
  monster(s4.p, "BP05-021", 3, 0); monster(s4.o, "BP01-035", 5);
  s4.p.discard = [card("BP05-017")]; // King Ghidorah monster
  s4.game.gainRage(s4.p, 1);
  await s4.game.resolveAbilities();
  assert.equal(s4.p.monster.stack.length, 2);
  assert.equal(s4.p.discard.length, 0);
});

test("discard watchers (BP03-015, BP03-016, PR-020, BP01-066, BP04-052)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP03-015", 2, 0); monster(o, "BP01-035", 5, 3);
  p.hand = [card("BP01-016")];
  game.discardHandCard(p, p.hand[0], p);
  await game.resolveAbilities();
  assert.equal(o.monster.rage, 2);

  const s2 = setup();
  monster(s2.p, "BP03-016", 3, 0); monster(s2.o, "BP01-035", 5, 0);
  s2.p.hand = [card("BP01-016")];
  s2.game.discardHandCard(s2.p, s2.p.hand[0], s2.p);
  await s2.game.resolveAbilities();
  assert.equal(s2.p.monster.rage, 1); // swing: opp rage 0 -> own +1

  const s3 = setup();
  monster(s3.p, "PR-020", 3, 0); monster(s3.o, "BP01-035", 5, 1);
  s3.p.hand = [card("BP01-016")];
  s3.game.discardHandCard(s3.p, s3.p.hand[0], s3.p); // opp rage 1 -> 0, own +2
  await s3.game.resolveAbilities();
  assert.equal(s3.o.monster.rage, 0);
  assert.equal(s3.p.monster.rage, 2);

  const s4 = setup();
  monster(s4.p, "BP01-035", 1, 0); monster(s4.o, "BP01-035", 5);
  s4.p.hand = [card("BP01-066")];
  s4.game.discardHandCard(s4.p, s4.p.hand[0], s4.o); // discarded by opponent effect
  await s4.game.resolveAbilities();
  assert.equal(s4.p.monster.rage, 2);

  const s5 = setup();
  monster(s5.p, "BP01-035", 1, 0); monster(s5.o, "BP01-035", 6);
  battle(s5.p, 8, "BP04-052");
  s5.p.hand = [card("BP04-052"), card("BP01-016")];
  s5.game.discardHandCard(s5.p, s5.p.hand[0], s5.o); // appears + area8 watcher +2
  await s5.game.resolveAbilities();
  assert.equal(s5.p.monster.rage, 2);
  assert.ok(s5.p.areas[1] || s5.p.areas[2]); // second copy appeared from discard
});

test("BP01-066 strategy repel protection retreats only", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 1, 0);
  monster(o, "BP01-001", 6, 0); // threat 5000
  battle(p, 2, "BP03-060"); // cp 5000: total 5000 <= 40000
  strategy(o, 0, "BP01-066");
  await game.endMainPhase();
  assert.equal(game.state.over, false);
  assert.equal(o.monster.area, 5); // retreated 6 -> 5, not repelled
  assert.equal(o.monster.stack.at(-1).num, "BP01-001");
});

test("counterattacks (BP03-060, BP04-062)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 1, 0); monster(o, "BP01-035", 5, 3);
  battle(p, 2, "BP03-060");
  game.destroyBattle(p, 2, o, "effect");
  await game.resolveAbilities();
  assert.equal(o.monster.rage, 2);

  const s2 = setup();
  monster(s2.p, "BP01-035", 2, 0); monster(s2.o, "BP01-035", 5);
  battle(s2.p, 3, "BP04-062");
  battle(s2.o, 7, "BP01-016"); // same column as p monster area2
  battle(s2.o, 4, "BP01-017"); // same column too
  s2.p.discard = Array.from({ length: 9 }, () => card("BP02-059")); // 9 green battles
  s2.game.destroyBattle(s2.p, 3, s2.o, "effect"); // itself makes 10
  await s2.game.resolveAbilities();
  assert.equal(s2.p.monster.rage, 2);
});

test("BP03-074 appears next-grade shared-trait monster without rage", async () => {
  const { game, p, o } = setup();
  monster(p, "BP03-002", 2, 0); monster(o, "BP01-035", 5); // grade2 Godzilla
  p.monsterDeck = [card("BP03-016")]; // grade3 Godzilla
  await placeStrategy(game, p, "BP03-074");
  assert.equal(p.monster.stack.at(-1).num, "BP03-016");
  assert.equal(p.monster.rage, 0);
  assert.equal(p.monsterDeck.length, 0);
});

test("BP04-010 start phase rage keep", async () => {
  const { game, p, o } = setup();
  monster(p, "BP04-010", 2, 3); monster(o, "BP01-035", 5);
  p.hand = [card("BP01-016"), card("BP01-017"), card("BP01-018")];
  p.deck = [card("BP01-019"), card("BP01-020")];
  await game.resolveStartPhase(p);
  assert.equal(p.monster.rage, 2);
  assert.equal(p.hand.length, 3); // drew opp grade, discarded 2

  const s2 = setup(req => req.kind === "yes-no" ? { yes: false } : undefined);
  monster(s2.p, "BP04-010", 2, 3); monster(s2.o, "BP01-035", 5);
  s2.p.hand = [card("BP01-016"), card("BP01-017")];
  s2.p.deck = [card("BP01-019")];
  await s2.game.resolveStartPhase(s2.p);
  assert.equal(s2.p.monster.rage, 0);
});

test("BP05-001 end phase pay rage advance opponent; BP05-046 draw watcher", async () => {
  const { game, p, o } = setup();
  monster(p, "BP05-001", 4, 2); monster(o, "BP01-035", 3, 0);
  p.advanced = true;
  game.queueFieldEffects("end-start", p);
  await game.resolveAbilities();
  assert.equal(p.monster.rage, 1);
  assert.equal(o.monster.area, 4);

  const s2 = setup();
  monster(s2.p, "BP01-035", 1, 0); monster(s2.o, "BP01-035", 5, 0);
  battle(s2.o, 8, "BP05-046");
  battle(s2.p, 2, "BP03-060"); // battle card source
  s2.p.deck = [card("BP01-016"), card("BP01-017")];
  s2.game.drawCards(s2.p, 2, s2.p.areas[2][0]);
  await s2.game.resolveAbilities();
  assert.equal(s2.o.monster.rage, 2); // +1 per card drawn
  s2.game.drawCards(s2.p, 1); // no battle source: no trigger
  await s2.game.resolveAbilities();
  assert.equal(s2.o.monster.rage, 2);
});

test("BP01-073#2 name alias, appear restriction, invasion stack reset", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 1, 0); monster(o, "BP01-035", 5, 4);
  const placed = card("BP01-073#2");
  assert.deepEqual(game.battleAreas(p, placed), []); // needs 8+ monsters in discard
  p.discard = Array.from({ length: 8 }, () => card("BP01-037"));
  assert.ok(game.battleAreas(p, placed).length > 0);
  battle(p, 8, "BP01-073#2");
  p.hand = [card("BP01-016")];
  await game.doAdvance(p, p.hand[0].uid); // stack monster under it, opp rage -> 0
  assert.equal(o.monster.rage, 0);
  assert.equal(p.areas[8].length, 2);
});
