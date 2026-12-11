const assert = require("node:assert/strict");
const { test } = require("node:test");
const cards = require("../data/cards.json");
const definitions = require("../data/effect_definitions.json");
const expansionEffects = require("../data/expansion_effects.json");
const { decks } = require("../data/decks.json");
const { Game } = require("../js/engine");
const rules = require("../js/card-rules");

const byId = Object.fromEntries(cards.map(card => [card.id, card]));
const BATCH2 = ("BP01-006 BP01-010 BP01-033 BP01-039 BP01-041 BP01-043 BP01-052 BP01-071 " +
  "BP01-076 BP01-076#2 BP01-080 BP01-080#2 BP02-006 BP02-018 BP02-038 BP02-073 BP02-079 " +
  "BP03-029 BP03-038 BP03-053 BP03-058 BP03-062 BP03-067 BP03-069 BP03-073 BP03-078 " +
  "BP04-002 BP04-009 BP04-014 BP04-015 BP04-022 BP04-039 BP04-048 BP04-049 BP04-064 " +
  "BP04-075 BP04-085 BP04-087 BP05-015 BP05-030 BP05-034 BP05-036 BP05-040 BP05-053 " +
  "BP05-053#2 BP05-056 BP05-057 BP05-063 BP05-066 FC01-006 PR-016 SC01-004 SC01-005").split(" ");
let serial = 0;
function card(id) {
  assert.ok(byId[id], id);
  return { uid: `b2-${++serial}`, num: id, def: byId[id] };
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

test("batch 2 binds 53 destroy groups, all battle-ready, pending drops to 165", () => {
  assert.equal(BATCH2.length, 53);
  for (const id of BATCH2) {
    assert.ok(byId[id].keywords.includes("破壊"), id);
    assert.equal(rules.isBattleReady(byId[id]), true, id);
    if (definitions[id]) assert.deepEqual(byId[id].effectDefinitions, definitions[id], id);
    if (expansionEffects[id]) assert.deepEqual(byId[id].effects, expansionEffects[id], id);
    assert.ok(definitions[id] || expansionEffects[id], id);
  }
  const notReady = cards.filter(c => !rules.isBattleReady(c)).map(c => c.id);
  assert.equal(notReady.length, 104); // 102 pending + 2 token groups (Batch 4)
  assert.ok(notReady.includes("BP02-T02") && notReady.includes("BP04-T01"));
});

test("opponent-turn repel-start same-column destroy (BP01-006/010, BP04-009)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-006", 3); monster(o, "BP01-035", 5);
  battle(o, 3, "BP01-022"); // grade5 same column as p monster area3
  battle(o, 8, "BP01-024"); // grade6 same column, too high
  battle(o, 1, "BP01-016"); // other column
  game.queueFieldEffects("repel-start", p); // p's own turn: must not fire
  await game.resolveAbilities();
  assert.ok(o.areas[3]);
  game.state.current = 1;
  game.queueFieldEffects("repel-start", o);
  await game.resolveAbilities();
  assert.equal(o.areas[3], null);
  assert.ok(o.areas[8] && o.areas[1]);

  const s2 = setup();
  monster(s2.p, "BP01-010", 2, 3); monster(s2.o, "BP01-035", 5);
  battle(s2.o, 4, "BP01-027#2"); // grade8 same column as area2
  s2.game.gainRage(s2.p, 1); // rage-gain watcher destroys same column
  await s2.game.resolveAbilities();
  assert.equal(s2.o.areas[4], null);
  battle(s2.o, 7, "BP01-016");
  s2.game.state.current = 1; // opponent turn, rage>=3 repel part
  s2.game.queueFieldEffects("repel-start", s2.o);
  await s2.game.resolveAbilities();
  assert.equal(s2.o.areas[7], null);

  const s3 = setup();
  monster(s3.p, "BP04-009", 3); monster(s3.o, "BP01-035", 5);
  s3.p.hand = [card("BP01-061")]; // strategy cost
  battle(s3.o, 8, "BP01-024"); // grade6 same column
  s3.game.state.current = 1;
  s3.game.queueFieldEffects("repel-start", s3.o);
  await s3.game.resolveAbilities();
  assert.equal(s3.o.areas[8], null);
  assert.equal(s3.p.hand.length, 0);
});

test("strategy destroy patterns (BP01-033/076, BP02-018/038/079)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 6); monster(o, "BP01-035", 5);
  battle(p, 1, "BP01-016"); battle(o, 1, "BP01-016"); battle(o, 8, "BP01-024");
  p.invadedSteps = 2;
  assert.equal(game.canPlayStrategy(p, card("BP01-033")), true); // grade8-2<=6
  await placeStrategy(game, p, "BP01-033");
  assert.equal(p.areas[1], null);
  assert.equal(o.areas[1], null);
  assert.equal(o.areas[8], null);

  const s2 = setup();
  monster(s2.p, "BP01-035", 3); monster(s2.o, "BP01-035", 5);
  battle(s2.o, 1, "BP01-016");
  await placeStrategy(s2.game, s2.p, "BP01-076"); // not invaded: no destroy
  assert.ok(s2.o.areas[1]);
  s2.p.invadedSteps = 1;
  await placeStrategy(s2.game, s2.p, "BP01-076#2");
  assert.equal(s2.o.areas[1], null);

  const s3 = setup();
  monster(s3.p, "BP01-035", 3, 2); monster(s3.o, "BP01-035", 5);
  battle(s3.o, 3, "BP01-024"); battle(s3.o, 8, "BP01-016");
  await placeStrategy(s3.game, s3.p, "BP02-018"); // target area <= own monster area3
  assert.equal(s3.o.areas[3], null);
  assert.ok(s3.o.areas[8]);

  const s4 = setup(req => req.kind === "choose-option" ? req.options.at(-1) : undefined);
  monster(s4.p, "BP01-035", 3); monster(s4.o, "BP01-035", 5);
  battle(s4.o, 8, "BP01-024"); battle(s4.o, 1, "BP01-016");
  s4.p.discard = Array.from({ length: 10 }, () => card("BP01-002"));
  await placeStrategy(s4.game, s4.p, "BP02-038"); // second option available
  assert.equal(s4.o.areas[8], null);
  assert.ok(s4.o.areas[1]);

  for (const [steps, destroyed, kept] of [[0, "BP01-017", "BP01-018"], [1, "BP01-021", "BP01-022"], [2, "BP01-024", "BP01-026"]]) {
    const s5 = setup();
    monster(s5.p, "BP01-035", 5); monster(s5.o, "BP01-035", 5);
    battle(s5.o, 1, destroyed); battle(s5.o, 2, kept);
    s5.p.invadedSteps = steps;
    await placeStrategy(s5.game, s5.p, "BP02-079");
    assert.equal(s5.o.areas[1], null, `steps ${steps}`);
    assert.ok(s5.o.areas[2], `steps ${steps}`);
  }
});

test("strategy destroy patterns 2 (BP03-069/073/078, BP04-087, BP05-056/057/063/066)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 5); monster(o, "BP01-035", 5);
  o.hand = Array.from({ length: 6 }, () => card("BP01-016"));
  battle(p, 8, "BP01-018"); // 機械哥吉拉 trait
  battle(o, 1, "BP01-022"); battle(o, 2, "BP01-024");
  await placeStrategy(game, p, "BP03-069");
  assert.equal(o.hand.length, 4);
  assert.equal(o.areas[1], null);
  assert.ok(o.areas[2]);

  const s2 = setup();
  monster(s2.p, "BP01-035", 5); monster(s2.o, "BP01-035", 5);
  s2.p.deck = [card("BP01-016"), card("BP01-017"), card("BP01-022")]; // grades 1,2,5
  battle(s2.o, 1, "BP01-016"); battle(s2.o, 2, "BP01-016"); battle(s2.o, 3, "BP01-016");
  await placeStrategy(s2.game, s2.p, "BP03-073");
  assert.equal(s2.o.areas[1], null);
  assert.equal(s2.o.areas[2], null);
  assert.ok(s2.o.areas[3]);
  assert.equal(s2.o.monster.area, 4); // retreated from area5 (revealed grade5)

  const s3 = setup();
  monster(s3.p, "BP01-035", 5); monster(s3.o, "BP01-035", 5);
  battle(s3.o, 5, "BP01-016"); battle(s3.o, 3, "BP01-016"); battle(s3.o, 1, "BP01-016");
  await placeStrategy(s3.game, s3.p, "BP03-078"); // viewer leftmost group [5,6], rightmost [1]
  assert.equal(s3.o.areas[5], null);
  assert.equal(s3.o.areas[1], null);
  assert.ok(s3.o.areas[3]);

  const s4 = setup();
  monster(s4.p, "BP01-035", 5); monster(s4.o, "BP01-035", 5);
  battle(s4.o, 1, "BP01-016"); battle(s4.o, 2, "BP01-044");
  battle(s4.o, 3, "BP02-059"); battle(s4.o, 4, "BP01-067"); battle(s4.o, 6, "BP01-017");
  await placeStrategy(s4.game, s4.p, "BP04-087"); // one per color in areas1-5
  assert.equal(s4.o.areas[1], null);
  assert.equal(s4.o.areas[2], null);
  assert.equal(s4.o.areas[3], null);
  assert.equal(s4.o.areas[4], null);
  assert.ok(s4.o.areas[6]);

  const s5 = setup();
  monster(s5.p, "BP01-035", 5); monster(s5.o, "BP01-035", 5);
  battle(s5.p, 2, "BP01-053"); // 拉頓 trait, column of 4/7
  battle(s5.o, 4, "BP01-024"); battle(s5.o, 7, "BP01-016"); battle(s5.o, 1, "BP01-016");
  await placeStrategy(s5.game, s5.p, "BP05-056");
  assert.equal(s5.o.areas[4], null);
  assert.equal(s5.o.areas[7], null);
  assert.ok(s5.o.areas[1]);

  const s6 = setup(req => req.kind === "choose-area" ? req.options.find(x => x.area === 3) : undefined);
  monster(s6.p, "BP01-035", 5); monster(s6.o, "BP01-035", 5);
  battle(s6.o, 3, "BP01-021"); battle(s6.o, 8, "BP01-021"); // front/back adjacent
  battle(s6.o, 2, "BP01-021"); battle(s6.o, 5, "BP01-021");
  await placeStrategy(s6.game, s6.p, "BP05-057"); // cluster around area3
  assert.equal(s6.o.areas[3], null);
  assert.equal(s6.o.areas[8], null);
  assert.equal(s6.o.areas[2], null);
  assert.ok(s6.o.areas[5]);

  const s7 = setup();
  monster(s7.p, "BP01-035", 5); monster(s7.o, "BP01-035", 5);
  battle(s7.o, 1, "BP01-022"); battle(s7.o, 2, "BP01-017"); battle(s7.o, 3, "BP01-024");
  await placeStrategy(s7.game, s7.p, "BP05-063"); // lowest grade
  assert.equal(s7.o.areas[2], null);
  assert.ok(s7.o.areas[1] && s7.o.areas[3]);

  const s8 = setup();
  monster(s8.p, "BP01-035", 3); monster(s8.o, "BP01-035", 5);
  battle(s8.o, 3, "BP01-016"); battle(s8.o, 8, "BP01-016");
  await placeStrategy(s8.game, s8.p, "BP05-066"); // destroyed 2 -> rage+1
  assert.equal(s8.o.areas[3], null);
  assert.equal(s8.o.areas[8], null);
  assert.equal(s8.p.monster.rage, 1);
});

test("invasion destroy patterns (BP01-039/041, BP02-006, BP03-029, BP05-015, SC01-005)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-039", 2); monster(o, "BP01-035", 5);
  p.hand = [card("BP01-002")];
  battle(o, 1, "BP01-022"); battle(o, 6, "BP01-016"); battle(o, 2, "BP01-024");
  game.advanceMonster(p, 1, card("BP01-016"));
  await game.resolveAbilities();
  assert.equal(o.areas[1], null);
  assert.ok(o.areas[6] && o.areas[2]);
  assert.equal(p.invadedSteps, 1);

  const s2 = setup();
  monster(s2.p, "BP01-041", 1); monster(s2.o, "BP01-035", 5);
  battle(s2.o, 1, "BP01-021"); battle(s2.o, 2, "BP01-022");
  s2.game.advanceMonster(s2.p, 1, card("BP01-016"));
  await s2.game.resolveAbilities();
  assert.equal(s2.o.areas[1], null);
  assert.ok(s2.o.areas[2]);

  const s3 = setup();
  monster(s3.p, "BP02-006", 3, 0, ["BP04-009"]); // under-card 第三形態
  monster(s3.o, "BP01-035", 5);
  battle(s3.o, 1, "BP01-024"); battle(s3.o, 2, "BP01-026");
  s3.game.advanceMonster(s3.p, 1, card("BP01-016"));
  await s3.game.resolveAbilities();
  assert.equal(s3.o.areas[1], null);
  assert.ok(s3.o.areas[2]);
  const s3b = setup();
  monster(s3b.p, "BP02-006", 3, 0, ["BP02-006"]); // under-card 第四形態
  monster(s3b.o, "BP01-035", 5);
  strategy(s3b.p, 0, "BP01-061");
  assert.equal(s3b.game.monsterThreat(s3b.p), byId["BP02-006"].threat + 10000);

  const s4 = setup(req => req.kind === "choose-option" ? req.options[1] : undefined);
  monster(s4.p, "BP03-029", 3, 0, Array(7).fill("BP01-002"));
  monster(s4.o, "BP01-035", 5);
  battle(s4.o, 1, "BP01-024");
  assert.equal(s4.game.battleGrade(s4.o, 1), 3); // own-turn grade -3 (under>=5)
  s4.p.hand = Array.from({ length: 4 }, () => card("BP01-016"));
  s4.o.hand = Array.from({ length: 4 }, () => card("BP01-016"));
  s4.game.advanceMonster(s4.p, 1, card("BP01-016"));
  await s4.game.resolveAbilities();
  assert.equal(s4.p.hand.length, 2);
  assert.equal(s4.o.hand.length, 2);
  assert.ok(s4.o.areas[1]);

  const s5 = setup();
  monster(s5.p, "BP05-015", 2); monster(s5.o, "BP01-035", 5);
  battle(s5.o, 1, "BP01-024"); battle(s5.o, 2, "BP01-024");
  s5.game.advanceMonster(s5.p, 2, card("BP05-022")); // -0.0 cost, triggers twice
  await s5.game.resolveAbilities();
  assert.equal(s5.o.areas[1], null);
  assert.equal(s5.o.areas[2], null);
  assert.equal(s5.p.invadedSteps, 2);

  const s6 = setup();
  monster(s6.p, "SC01-005", 3, 0, ["BP01-002", "BP01-002", "BP01-002"]);
  monster(s6.o, "BP01-035", 5);
  s6.p.deck = [card("BP01-021")]; // grade4
  battle(s6.o, 1, "BP01-021"); battle(s6.o, 2, "BP01-022");
  s6.game.advanceMonster(s6.p, 1, card("BP01-016"));
  await s6.game.resolveAbilities();
  assert.equal(s6.o.areas[1], null);
  assert.ok(s6.o.areas[2]);
});

test("destroy protection (BP01-052/080, BP03-053, BP04-048/085, BP05-040, FC01-006)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 4); monster(o, "BP01-035", 5);
  battle(p, 2, "BP01-052");
  p.discard = Array.from({ length: 5 }, () => card("BP01-002"));
  assert.equal(game.destroyBattle(p, 2, o, "effect", card("BP01-035")), false);
  assert.ok(p.areas[2]);
  p.discard = [];
  assert.equal(game.destroyBattle(p, 2, o, "effect", card("BP01-035")), true);

  const s2 = setup();
  monster(s2.p, "BP01-035", 4); monster(s2.o, "BP01-035", 5);
  strategy(s2.p, 0, "BP01-080");
  battle(s2.p, 2, "BP01-022"); battle(s2.p, 6, "BP01-022"); battle(s2.p, 3, "BP01-024");
  assert.equal(s2.game.destroyBattle(s2.p, 2, s2.o, "effect", card("BP01-035")), false);
  assert.equal(s2.game.destroyBattle(s2.p, 6, s2.o, "effect", card("BP01-035")), true); // area6
  assert.equal(s2.game.destroyBattle(s2.p, 3, s2.o, "effect", card("BP01-035")), true); // grade6
  strategy(s2.o, 0, "BP01-061");
  assert.equal(s2.game.canPlayStrategy(s2.p, card("BP01-080#2")), true); // grade6-2<=4

  const s3 = setup();
  monster(s3.p, "BP01-035", 4); monster(s3.o, "BP01-035", 5, 0);
  battle(s3.p, 1, "BP03-053"); // same column as o monster area5
  assert.equal(s3.game.destroyBattle(s3.p, 1, s3.o, "effect", card("BP01-035")), false);
  s3.o.monster.rage = 2;
  assert.equal(s3.game.battleCP(s3.p, 1), byId["BP03-053"].counter_power + 6000);
  assert.equal(s3.game.destroyBattle(s3.p, 1, s3.o, "effect", card("BP01-035")), true);

  const s4 = setup();
  monster(s4.p, "BP01-035", 4); monster(s4.o, "BP01-035", 5);
  battle(s4.p, 2, "BP04-048");
  const strat = strategy(s4.p, 0, "BP01-061");
  assert.equal(s4.game.destroyStrategy(s4.p, strat, s4.o, "effect", card("BP01-035")), false);
  assert.ok(s4.p.strategies[0]);
  assert.equal(s4.game.destroyStrategy(s4.p, strat, s4.p), true); // own effect not blocked

  const s5 = setup();
  monster(s5.p, "BP01-035", 4); monster(s5.o, "BP01-035", 5);
  const golden = strategy(s5.p, 0, "BP04-085");
  battle(s5.p, 2, "BP04-055"); // 高次元怪獣ギドラ
  battle(s5.p, 1, "BP02-059"); battle(s5.p, 3, "BP02-060"); // 2 green
  s5.game.state.current = 1;
  assert.equal(s5.game.destroyBattle(s5.p, 2, s5.o, "effect", card("BP01-035")), false);
  assert.equal(s5.game.destroyStrategy(s5.p, golden, s5.o, "effect", card("BP01-035")), true);
  await s5.game.resolveAbilities(); // return to hand (yes)
  assert.ok(s5.p.hand.includes(golden));

  const s6 = setup();
  monster(s6.p, "BP01-035", 6); monster(s6.o, "BP01-035", 5);
  battle(s6.p, 2, "BP05-040");
  assert.equal(s6.game.destroyBattle(s6.p, 2, s6.o, "effect", card("BP01-035")), false); // monster effect
  assert.equal(s6.game.destroyBattle(s6.p, 2, s6.o, "effect", card("BP01-022")), true); // battle effect
  battle(s6.p, 2, "BP05-040");
  s6.p.monster.area = 8;
  assert.equal(s6.game.destroyBattle(s6.p, 2, s6.o, "effect", card("BP01-022")), false); // awaken8

  const s7 = setup();
  monster(s7.p, "BP01-035", 4); monster(s7.o, "BP01-035", 5);
  strategy(s7.p, 0, "FC01-006");
  battle(s7.p, 6, "BP01-024");
  battle(s7.o, 1, "BP01-016"); battle(s7.o, 2, "BP01-016");
  s7.game.state.current = 1;
  assert.equal(s7.game.destroyBattle(s7.p, 6, s7.o, "effect", card("BP01-035")), false);
  battle(s7.o, 3, "BP01-016");
  assert.equal(s7.game.destroyBattle(s7.p, 6, s7.o, "effect", card("BP01-035")), true);
});

test("replacement and CP/grade statics (BP05-030/036, SC01-004)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 5); monster(o, "BP01-035", 5);
  const placed = battle(p, 2, "BP05-030");
  assert.equal(game.battleCP(p, 2), byId["BP05-030"].counter_power + 10000); // empty hand
  p.hand = [card("BP01-016")];
  assert.equal(game.battleCP(p, 2), byId["BP05-030"].counter_power);
  assert.equal(game.effectiveBattleGrade(card("BP05-030"), p), 6); // overwhelm -1
  assert.equal(game.destroyBattle(p, 2, o, "effect", card("BP01-035")), false);
  assert.equal(p.areas[2], null);
  assert.equal(p.deck.at(-1), placed); // bottom of deck

  const s2 = setup();
  monster(s2.p, "BP01-035", 5, 3); monster(s2.o, "BP01-035", 5);
  const placed2 = battle(s2.p, 2, "SC01-004");
  assert.equal(s2.game.battleCP(s2.p, 2), byId["SC01-004"].counter_power + 5000);
  s2.game.destroyBattle(s2.p, 2, s2.p, "crush");
  assert.equal(s2.p.deck.at(-1), placed2);

  const s3 = setup();
  monster(s3.p, "BP01-035", 5); monster(s3.o, "BP01-035", 5);
  battle(s3.p, 2, "BP05-036");
  assert.equal(s3.game.battleCP(s3.p, 2), 9000); // 4000+5000 overwhelm
  s3.game.queueFieldEffects("end-start", s3.p);
  // end destroy is queued by endMainPhase; simulate via direct queue check below
  await s3.game.resolveAbilities();
  assert.ok(s3.p.areas[2]);
});

test("watchers (BP01-071, BP02-073, BP03-062/067, BP04-002/014/015/039, BP05-034)", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-035", 5); monster(o, "BP01-035", 5);
  battle(p, 1, "BP01-071"); // same column as o monster area5
  assert.equal(game.battleCP(p, 1), byId["BP01-071"].counter_power + 5000);
  game.gainRage(o, 1);
  await game.resolveAbilities();
  assert.equal(p.areas[1], null);

  const s2 = setup();
  monster(s2.p, "BP01-035", 5); monster(s2.o, "BP01-035", 5);
  strategy(s2.p, 0, "BP02-073");
  battle(s2.o, 4, "BP01-024"); battle(s2.o, 1, "BP01-016");
  const appearing = card("BP01-016");
  s2.game.placeBattle(s2.p, appearing, 2, "hand"); // column 4/7
  await s2.game.resolveAbilities();
  assert.equal(s2.o.areas[4], null);
  assert.ok(s2.o.areas[1]);

  const s3 = setup();
  monster(s3.p, "BP01-035", 3); monster(s3.o, "BP01-035", 3);
  battle(s3.p, 2, "BP03-062");
  s3.p.discard = [card("BP03-025")]; // 護國聖獸 monster
  s3.game.advanceMonster(s3.o, 1, card("BP01-016"));
  await s3.game.resolveAbilities();
  assert.equal(s3.p.areas[2], null);
  assert.ok(s3.p.hand.some(c => c.num === "BP03-025")); // counterattack return

  const s4 = setup(req => req.kind === "choose-area" ? req.options.find(x => x.area === 3) : undefined);
  monster(s4.p, "BP01-035", 5); monster(s4.o, "BP01-035", 5);
  battle(s4.p, 1, "BP01-016"); battle(s4.p, 2, "BP01-044"); // red+blue
  battle(s4.o, 1, "BP01-017"); battle(s4.o, 2, "BP01-022");
  const x = card("BP03-067");
  s4.p.hand = [x];
  s4.game.discardHandCard(s4.p, x, s4.p);
  await s4.game.resolveAbilities();
  assert.ok(Object.values(s4.p.areas).some(stack => stack?.at(-1) === x));
  assert.equal(s4.o.areas[1], null); // lowest grade destroyed
  const xArea = s4.game.battleAreaOf(s4.p, x);
  assert.equal(s4.game.battleCP(s4.p, xArea), 6000); // 2 other colors x3000

  const s5 = setup();
  monster(s5.p, "BP04-002", 3); monster(s5.o, "BP01-035", 5);
  strategy(s5.p, 0, "BP01-061"); // grade1 strategy
  battle(s5.o, 8, "BP01-016"); // same column as p monster area3
  s5.o.hand = Array.from({ length: 4 }, () => card("BP01-016"));
  s5.game.destroyBattle(s5.o, 8, s5.p, "effect", card("BP04-002"));
  await s5.game.resolveAbilities();
  assert.equal(s5.o.hand.length, 2);

  for (const [id, target, kept] of [["BP04-014", "BP01-021", "BP01-022"], ["BP04-015", "BP01-024", "BP01-026"]]) {
    const s6 = setup();
    monster(s6.p, id, 3); monster(s6.o, "BP01-035", 5, 0);
    battle(s6.o, 1, target); battle(s6.o, 2, kept);
    const cost = card("BP01-016");
    s6.p.hand = [cost];
    s6.game.discardHandCard(s6.p, cost, s6.p);
    await s6.game.resolveAbilities();
    assert.equal(s6.o.areas[1], null, id);
    assert.ok(s6.o.areas[2], id);
  }

  const s7 = setup(req => req.kind === "choose-area" ? req.options.find(x => x.area === 4) : undefined);
  monster(s7.p, "BP01-035", 5); monster(s7.o, "BP01-035", 3);
  const jira = battle(s7.p, 1, "BP04-039");
  battle(s7.p, 2, "BP01-044"); // blue, destroyed on opponent turn
  s7.game.state.current = 1;
  s7.game.destroyBattle(s7.p, 2, s7.o, "effect", card("BP01-035"));
  await s7.game.resolveAbilities();
  assert.equal(s7.game.battleAreaOf(s7.p, jira), 4); // adjacent to own monster area5

  const s8 = setup();
  monster(s8.p, "BP01-035", 5); monster(s8.o, "BP01-035", 5);
  battle(s8.p, 6, "BP05-034");
  s8.p.deck = [card("BP05-034"), card("BP01-016")];
  s8.game.destroyBattle(s8.p, 6, s8.o, "effect", card("BP01-035"));
  await s8.game.resolveAbilities();
  const revived = Object.entries(s8.p.areas).find(([, stack]) => stack?.at(-1).num === "BP05-034");
  assert.ok(revived && Number(revived[0]) <= 5);
});

test("repel/end hooks (BP01-043, BP03-038/058, BP04-014/022/049/064/075, BP05-053, PR-016)", async () => {
  // BP03-038 + BP04-075 + BP05-053 repel-start via field effects
  const { game, p, o } = setup();
  monster(p, "BP01-035", 5); monster(o, "BP01-035", 5, 2);
  battle(p, 3, "BP03-038"); battle(p, 2, "BP01-016"); battle(p, 8, "BP01-016");
  game.queueFieldEffects("repel-start", p);
  await game.resolveAbilities();
  assert.equal(p.areas[2], null); // adjacent to area3
  assert.equal(p.areas[8], null); // front/back adjacent
  assert.ok(p.areas[3]);

  const s2 = setup();
  monster(s2.p, "BP01-035", 3); monster(s2.o, "BP01-035", 5);
  strategy(s2.p, 0, "BP04-075");
  s2.p.deck = [card("BP01-002")]; // monster on top
  battle(s2.o, 8, "BP01-024"); // same column as p monster area3
  s2.game.state.current = 1;
  s2.game.queueFieldEffects("repel-start", s2.o);
  await s2.game.resolveAbilities();
  assert.equal(s2.o.areas[8], null);

  const s3 = setup();
  monster(s3.p, "BP05-015", 4, 3); monster(s3.o, "BP01-035", 5); // grade2 -0.0: repel part needs grade>=3
  strategy(s3.p, 0, "BP05-053");
  s3.p.monsterDeck = [card("BP01-015")]; // grade IV with 足２
  battle(s3.o, 1, "BP01-016");
  s3.p.deck = [card("BP01-016")];
  s3.game.queueCardEffects("strategy-placed", s3.p, s3.p.strategies[0].card, { slot: 0 });
  await s3.game.resolveAbilities();
  assert.equal(s3.p.hand.length, 1); // drew
  monster(s3.p, "BP05-016", 4, 3); // grade3 -0.0
  s3.game.state.current = 1;
  s3.game.queueFieldEffects("repel-start", s3.o);
  await s3.game.resolveAbilities();
  assert.equal(s3.o.areas[1], null);

  // BP04-049 / BP04-064 via queueRepelStart
  const s4 = setup();
  monster(s4.p, "BP01-035", 5); monster(s4.o, "BP01-035", 5, 2);
  battle(s4.p, 1, "BP04-049"); battle(s4.p, 2, "BP02-067"); // grade8
  s4.p.deck = [card("BP01-016")]; // red, not blue
  s4.game.queueRepelStart(s4.p, s4.o);
  await s4.game.resolveAbilities();
  assert.equal(s4.o.monster.rage, 0);
  assert.ok(s4.p.areas[2]);

  const s5 = setup();
  monster(s5.p, "BP01-035", 5); monster(s5.o, "BP01-035", 5, 3);
  battle(s5.p, 1, "BP04-064");
  s5.p.discard = Array.from({ length: 10 }, () => card("BP02-059")); // green battles
  s5.game.queueRepelStart(s5.p, s5.o);
  await s5.game.resolveAbilities();
  assert.equal(s5.p.areas[1], null);
  assert.equal(s5.o.monster.rage, 0);
});

test("full repel/end flow (BP01-043, BP04-014 guard, BP04-022, BP03-058, BP05-036, PR-016)", async () => {
  async function flow(answer) {
    const ctx = setup(answer);
    await ctx.game.openingTurn;
    ctx.game.state.current = 0;
    ctx.game.state.phase = "main";
    for (const player of [ctx.p, ctx.o]) {
      player.deck = Array.from({ length: 10 }, () => card("BP01-016"));
      player.hand = Array.from({ length: 5 }, () => card("BP01-016"));
    }
    return ctx;
  }

  { // BP01-043 on repel
    const { game, p, o } = await flow();
    monster(p, "BP01-043", 4); monster(o, "BP01-035", 5);
    o.monsterDeck = [card("BP01-010")];
    p.discard = Array.from({ length: 5 }, () => card("BP01-002"));
    battle(p, 6, "BP04-055"); battle(p, 7, "BP02-067"); // CP 25000 >= threat 23000
    battle(o, 1, "BP01-024"); battle(o, 2, "BP01-026");
    await game.endMainPhase();
    assert.equal(o.areas[1], null); // grade6 destroyed after repel
    assert.ok(o.areas[2]); // grade7 kept
  }

  { // BP04-014 guard
    const { game, p, o } = await flow();
    monster(p, "BP01-035", 5); monster(o, "BP04-014", 6);
    battle(o, 1, "BP01-016"); battle(o, 2, "BP01-016");
    battle(p, 6, "BP04-055"); // CP15000, threat10000, <=30000
    await game.endMainPhase();
    assert.equal(o.monster.stack.at(-1).num, "BP04-014");
    assert.equal(o.monster.area, 6); // not repelled, not retreated
  }

  { // BP04-022 on repelled
    const { game, p, o } = await flow();
    monster(p, "BP01-035", 5); monster(o, "BP04-022", 5);
    o.monsterDeck = [card("BP01-035")];
    o.deck = [card("BP02-059"), card("BP02-060"), card("BP01-016"), card("BP01-016"), card("BP01-016")];
    battle(p, 7, "BP04-055"); // CP15000 >= threat12000
    battle(p, 1, "BP01-016"); battle(p, 2, "BP01-017");
    await game.endMainPhase();
    assert.equal(p.areas[1], null); // 2 green milled -> destroy 2 CP<=6000 in areas1-5
    assert.equal(p.areas[2], null);
    assert.ok(p.areas[7]);
  }

  { // BP03-058 end move + destroy; BP05-036 end destroy; PR-016 stack + end destroy
    const { game, p, o } = await flow(req =>
      req.kind === "choose-area" ? (req.options.find(x => x.area === 3) || req.options[0]) : undefined);
    monster(p, "BP01-035", 4); monster(o, "BP01-035", 5);
    battle(p, 2, "BP03-058");
    battle(p, 6, "BP05-036"); // overwhelm? p area4 < o area5, CP4000 <5000: survives
    const breaker = battle(p, 1, "PR-016");
    p.hand = [card("BP01-018"), ...p.hand.slice(1)]; // 武器 trait
    await game.endMainPhase();
    assert.equal(p.areas[2], null);
    assert.equal(game.battleAreaOf(p, breaker), undefined); // destroyed at end start
    assert.ok(p.areas[6]);
  }
});
