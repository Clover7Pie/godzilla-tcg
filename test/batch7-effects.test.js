const assert = require("node:assert/strict");
const { test } = require("node:test");
const cards = require("../data/cards.json");
const definitions = require("../data/effect_definitions.json");
const expansionEffects = require("../data/expansion_effects.json");
const { decks } = require("../data/decks.json");
const { Game } = require("../js/engine");
const rules = require("../js/card-rules");

const byId = Object.fromEntries(cards.map(card => [card.id, card]));
const BATCH7 = ("BP04-011 BP04-016 BP04-017 BP04-019 BP04-021 BP04-023 BP04-037 BP04-038 " +
  "BP04-045 BP04-054 BP04-057 BP04-065 BP04-077 BP04-078 BP04-079 BP04-088 BP05-012 " +
  "BP05-020 BP05-022 BP05-023 BP05-024 BP05-026 BP05-031 BP05-037 BP05-038 BP05-047 " +
  "BP05-048 BP05-051 BP05-054 BP05-061 BP05-067 FC01-004 PR-015 PR-018 PR-019 SC01-001").split(" ");
let serial = 0;
function card(id) {
  assert.ok(byId[id], id);
  return { uid: `b7-${++serial}`, num: id, def: byId[id] };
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

test("batch 7 binds the final 36 groups; only the 2 token groups are not ready", () => {
  assert.equal(BATCH7.length, 36);
  for (const id of BATCH7) {
    assert.deepEqual(byId[id].keywords, [], id);
    assert.equal(rules.isBattleReady(byId[id]), true, id);
    if (definitions[id]) assert.deepEqual(byId[id].effectDefinitions, definitions[id], id);
    if (expansionEffects[id]) assert.deepEqual(byId[id].effects, expansionEffects[id], id);
    assert.ok(definitions[id] || expansionEffects[id], id);
  }
  const notReady = cards.filter(c => !rules.isBattleReady(c)).map(c => c.id);
  assert.deepEqual(notReady.sort(), ["BP02-T02", "BP04-T01"]);
});

test("monster threat and repel-total statics (BP04-011/016/017/019/023, BP05-012/022)", () => {
  const { game, p, o } = setup();
  monster(o, "BP01-001", 3);
  monster(p, "BP04-011", 4);
  assert.equal(game.monsterThreat(p), 37000);
  battle(p, 2, "BP01-016"); // red
  assert.equal(game.monsterThreat(p), 37000);
  battle(p, 5, "BP04-045"); // blue
  assert.equal(game.monsterThreat(p), 47000);

  monster(p, "BP04-016", 2);
  assert.equal(game.monsterThreat(p), 5000);
  p.monster.area = 3;
  assert.equal(game.monsterThreat(p), 8000);

  monster(p, "BP04-017", 3);
  const baseTotal = game.repelTotal(p);
  p.monster.area = 2;
  assert.equal(game.repelTotal(p), baseTotal - 5000);

  monster(p, "BP04-019", 3);
  assert.equal(game.monsterThreat(p), 34000);
  p.discard = [card("BP01-001"), card("BP01-001"), card("BP01-001"), card("BP01-001")];
  assert.equal(game.monsterThreat(p), 34000);
  p.discard.push(card("BP01-001"));
  assert.equal(game.monsterThreat(p), 44000);
  const total19 = game.repelTotal(p);
  p.discard.pop();
  assert.equal(game.repelTotal(p), total19 - 10000);

  monster(p, "BP04-023", 4); // same column opponent areas 2 and 7
  battle(o, 2, "BP01-016");
  assert.equal(game.monsterThreat(p), 27000);
  battle(o, 7, "BP01-016");
  assert.equal(game.monsterThreat(p), 37000);
  battle(o, 3, "BP01-016"); // different column
  assert.equal(game.monsterThreat(p), 37000);

  monster(p, "BP05-012", 4);
  assert.equal(game.monsterThreat(p), 34000);
  strategy(p, 0, "BP01-030");
  strategy(p, 1, "BP01-030");
  assert.equal(game.monsterThreat(p), 44000);

  const s2 = setup();
  monster(s2.p, "BP01-001", 1);
  monster(s2.o, "BP01-001", 3);
  battle(s2.p, 2, "BP05-022");
  assert.equal(s2.game.repelTotal(s2.p), 0);
  strategy(s2.p, 0, "BP01-030"); // no traits
  assert.equal(s2.game.repelTotal(s2.p), 0);
  strategy(s2.p, 1, "BP05-054"); // -0.0 trait
  assert.equal(s2.game.repelTotal(s2.p), 4000);
});

test("battle CP statics (BP04-037/038/054/057/065, BP05-026/037/038/047/048, PR-015)", () => {
  const { game, p, o } = setup();
  monster(p, "BP01-001", 1);
  monster(o, "BP01-001", 6);
  battle(p, 2, "BP04-037");
  assert.equal(game.battleCP(p, 2), 2000);
  strategy(p, 0, "BP05-051"); // grade 1 strategy
  assert.equal(game.battleCP(p, 2), 5000);

  battle(p, 3, "BP04-038");
  assert.equal(game.battleCP(p, 3), 2000); // only one other battle
  battle(p, 4, "BP01-016");
  assert.equal(game.battleCP(p, 3), 5000);

  battle(p, 5, "BP04-054");
  assert.equal(game.battleCP(p, 5), 15000); // 10000 + 1 own strategy x5000
  strategy(o, 0, "BP01-030");
  strategy(o, 1, "BP01-030");
  assert.equal(game.battleCP(p, 5), 5000);

  battle(p, 6, "BP04-057");
  assert.equal(game.battleCP(p, 6), 5000); // non-green battles present
  const s2 = setup();
  monster(s2.p, "BP01-001", 1);
  monster(s2.o, "BP01-001", 6);
  battle(s2.p, 6, "BP04-057");
  battle(s2.p, 7, "BP04-065"); // green
  s2.o.monster.area = 2; // same column as area 7
  assert.equal(s2.game.battleCP(s2.p, 6), 2000);
  assert.equal(s2.game.battleCP(s2.p, 7), 8000);
  s2.o.monster.area = 3;
  assert.equal(s2.game.battleCP(s2.p, 7), 5000);

  battle(s2.p, 2, "BP05-026");
  assert.equal(s2.game.repelTotal(s2.p), s2.game.battleCP(s2.p, 6) + s2.game.battleCP(s2.p, 7));
  battle(s2.p, 4, "BP05-023"); // Mothra trait
  assert.equal(s2.game.repelTotal(s2.p),
    s2.game.battleCP(s2.p, 6) + s2.game.battleCP(s2.p, 7) + 7000 + 1000);

  battle(s2.p, 3, "BP05-037");
  assert.equal(s2.game.battleCP(s2.p, 3), 5000);
  battle(s2.p, 5, "BP05-037");
  assert.equal(s2.game.battleCP(s2.p, 3), 8000);
  assert.equal(s2.game.battleCP(s2.p, 5), 8000);

  battle(s2.p, 8, "BP05-038");
  assert.equal(s2.game.battleCP(s2.p, 8), 4000);
  s2.p.discard = [card("BP05-031")];
  assert.equal(s2.game.battleCP(s2.p, 8), 9000);

  battle(s2.p, 1, "BP05-047");
  assert.equal(s2.game.battleCP(s2.p, 1), 6000);
  monster(s2.p, "BP01-001", 1, 0, Array(7).fill("BP01-016"));
  assert.equal(s2.game.battleCP(s2.p, 1), 16000);

  battle(s2.p, 2, "BP05-048", ["BP02-036"]); // Godzilla battle underneath
  assert.equal(s2.game.battleCP(s2.p, 2), 14000);
  battle(s2.p, 2, "BP05-048", ["BP01-016"]);
  assert.equal(s2.game.battleCP(s2.p, 2), 9000);

  battle(s2.p, 3, "PR-015");
  assert.equal(s2.game.battleCP(s2.p, 3), 4000);
  s2.p.discard.push(card("PR-018")); // Godzilla The Ride trait
  assert.equal(s2.game.battleCP(s2.p, 3), 9000);
});

test("hand grade reductions, discard costs and stacking plays", async () => {
  // BP04-045: discard a non-blue battle to play at grade -2.
  const s1 = setup();
  monster(s1.p, "BP01-001", 1);
  monster(s1.o, "BP01-001", 1);
  const manda = card("BP04-045");
  const fodder = card("BP01-016"); // red battle
  s1.p.hand = [manda, fodder];
  assert.equal(s1.game.effectiveBattleGrade(manda, s1.p), 1);
  assert.equal(s1.game.canPlayBattle(s1.p, manda), true);
  await s1.game.playBattle(s1.p, manda.uid, 2);
  assert.deepEqual(s1.p.discard, [fodder]);
  assert.equal(s1.game.battleGrade(s1.p, 2), 3);

  // Optional when the reduction is not needed: declining keeps the fodder.
  const s1b = setup(req => req.kind === "choose-card" ? { skip: true } : undefined);
  monster(s1b.p, "BP01-001", 1);
  monster(s1b.o, "BP01-001", 5);
  const manda2 = card("BP04-045");
  const fodder2 = card("BP01-016");
  s1b.p.hand = [manda2, fodder2];
  await s1b.game.playBattle(s1b.p, manda2.uid, 2);
  assert.deepEqual(s1b.p.hand, [fodder2]);
  assert.equal(s1b.p.discard.length, 0);

  // SC01-001: discard a Godzilla-trait card to play at grade -4.
  const s2 = setup();
  monster(s2.p, "BP01-001", 1);
  monster(s2.o, "BP01-001", 6);
  const g1954 = card("SC01-001");
  const godzillaCard = card("BP02-036");
  s2.p.hand = [g1954, godzillaCard];
  assert.equal(s2.game.effectiveBattleGrade(g1954, s2.p), 4);
  await s2.game.playBattle(s2.p, g1954.uid, 5); // same column as opponent area 6
  assert.deepEqual(s2.p.discard, [godzillaCard]);
  assert.equal(s2.game.battleGrade(s2.p, 5), 8);
  assert.equal(s2.game.battleCP(s2.p, 5), 8000);

  // FC01-004: -1 per opponent battle card.
  const s3 = setup();
  monster(s3.p, "BP01-001", 1);
  monster(s3.o, "BP01-001", 5);
  battle(s3.o, 2, "BP01-016");
  battle(s3.o, 3, "BP01-016");
  battle(s3.o, 4, "BP01-016");
  const hedorah = card("FC01-004");
  s3.p.hand = [hedorah];
  assert.equal(s3.game.effectiveBattleGrade(hedorah, s3.p), 5);
  assert.equal(s3.game.canPlayBattle(s3.p, hedorah), true);

  // BP05-023 aura: red Godzilla/Radon hand battles at grade -1.
  const s4 = setup(req => req.kind === "choose-area" ?
    req.options.find(option => option.label.includes("（空）")) : undefined);
  monster(s4.p, "BP01-001", 1);
  monster(s4.o, "BP01-001", 5);
  battle(s4.p, 2, "BP05-023");
  const redGodzilla = card("BP01-016"); // red, no Godzilla trait: unaffected
  const redRodan = card("BP05-026"); // red Radon, grade 5
  s4.p.hand = [redGodzilla, redRodan];
  assert.equal(s4.game.effectiveBattleGrade(redGodzilla, s4.p), 1);
  assert.equal(s4.game.effectiveBattleGrade(redRodan, s4.p), 4);

  // BP05-031: Little Godzilla ignores grade stacking on Baby Godzilla.
  const s5 = setup();
  monster(s5.p, "BP01-001", 1);
  monster(s5.o, "BP01-001", 1);
  battle(s5.p, 3, "BP05-031", ["BP01-016"]);
  const little = card("BP05-033");
  s5.p.hand = [little];
  assert.equal(s5.game.effectiveBattleGrade(little, s5.p), 0);
  assert.deepEqual(s5.game.battlePlayAreas(s5.p, little), [3]);
  await s5.game.playBattle(s5.p, little.uid, 3);
  assert.equal(s5.p.areas[3].length, 3); // whole stack kept underneath
  assert.equal(s5.p.areas[3].at(-1), little);

  // BP05-048: grade -2 stacking on a Godzilla/-0.0 battle card.
  const s6 = setup();
  monster(s6.p, "BP01-001", 1);
  monster(s6.o, "BP01-001", 6);
  battle(s6.p, 4, "BP02-036", ["BP01-016"]); // Godzilla trait
  battle(s6.p, 5, "BP01-016");
  const kg = card("BP05-048");
  s6.p.hand = [kg];
  assert.equal(s6.game.effectiveBattleGrade(kg, s6.p), 6);
  assert.deepEqual(s6.game.battlePlayAreas(s6.p, kg), [4]);
  await assert.rejects(() => s6.game.playBattle(s6.p, kg.uid, 5));
  await s6.game.playBattle(s6.p, kg.uid, 4);
  assert.equal(s6.p.areas[4].length, 3);
  assert.equal(s6.game.battleGrade(s6.p, 4), 8);
  assert.equal(s6.game.battleCP(s6.p, 4), 14000); // Godzilla battle underneath

  // PR-019: grade -3 with a Fes Godzilla + King Ghidorah battle card.
  const s7 = setup();
  monster(s7.p, "BP01-001", 4);
  monster(s7.o, "BP01-001", 3);
  const gravity = card("PR-019");
  s7.p.hand = [gravity];
  assert.equal(s7.game.effectiveStrategyGrade(gravity, s7.p), 7);
  battle(s7.p, 2, "BP05-048"); // King Ghidorah + -0.0, no Fes Godzilla
  assert.equal(s7.game.effectiveStrategyGrade(gravity, s7.p), 7);
  const fesKg = card("BP05-048");
  fesKg.def = { ...fesKg.def, traits: ["王者基多拉", "祭典哥吉拉"] };
  s7.p.areas[3] = [fesKg];
  assert.equal(s7.game.effectiveStrategyGrade(gravity, s7.p), 4);
  s7.o.hand = [card("BP01-016"), card("BP01-016"), card("BP01-016"), card("BP01-016")];
  await s7.game.playStrategy(s7.p, gravity.uid);
  assert.equal(s7.o.hand.length, 3);
});

test("protections: BP05-012 advance block and BP05-020 discard return block", async () => {
  const { game, p, o } = setup();
  monster(p, "BP01-001", 1);
  monster(o, "BP05-012", 3);
  assert.equal(game.advanceMonster(o, 2, null, p), false);
  assert.equal(o.monster.area, 3);
  assert.equal(game.advanceMonster(o, 1), true); // own advance still works
  assert.equal(o.monster.area, 4);

  // BP05-067 cannot advance a BP05-012 monster.
  const s2 = setup();
  monster(s2.p, "BP01-001", 8);
  monster(s2.o, "BP05-012", 3);
  s2.p.hand = [card("BP05-067")];
  await s2.game.playStrategy(s2.p, s2.p.hand[0].uid);
  assert.equal(s2.o.monster.area, 3);
  monster(s2.o, "BP01-001", 3);
  strategy(s2.p, 1, "BP05-067");
  s2.game.placeStrategy(s2.p, card("BP05-067"));
  await s2.game.resolveAbilities();
  assert.equal(s2.o.monster.area, 8);

  // BP05-020: opponent battle effect cannot return the discard to the deck.
  const s3 = setup();
  monster(s3.p, "BP01-001", 1);
  monster(s3.o, "BP05-020", 2);
  s3.p.discard = [card("BP02-035"), card("BP01-058")]; // 2 Biollante trait
  s3.o.discard = [card("BP01-016"), card("BP01-017")];
  s3.o.deck = [card("BP01-016")];
  battle(s3.p, 3, "BP02-035");
  s3.game.queueBattleAppear(s3.p, s3.p.areas[3][0], false, "hand");
  await s3.game.resolveAbilities();
  assert.equal(s3.o.discard.length, 2);
  assert.equal(s3.o.deck.length, 1);
  monster(s3.o, "BP01-001", 2);
  battle(s3.p, 4, "BP02-035");
  s3.game.queueBattleAppear(s3.p, s3.p.areas[4][0], false, "hand");
  await s3.game.resolveAbilities();
  assert.equal(s3.o.discard.length, 0);
  assert.equal(s3.o.deck.length, 3);
});

test("triggered and strategy DSL (BP04-021/077/078/079/088, BP05-051/054/061, PR-018)", async () => {
  // BP04-021 repel-start mill.
  const s1 = setup();
  monster(s1.p, "BP04-021", 1);
  monster(s1.o, "BP01-001", 3);
  s1.p.deck = [card("BP04-057"), card("BP01-016")]; // green battle on top
  s1.o.hand = Array.from({ length: 6 }, () => card("BP01-016"));
  s1.game.queueFieldEffects("repel-start", s1.p);
  await s1.game.resolveAbilities();
  assert.equal(s1.o.hand.length, 4);
  assert.equal(s1.p.discard.length, 1);
  s1.p.deck = [card("BP01-016")]; // red battle: no discard
  s1.game.queueFieldEffects("repel-start", s1.p);
  await s1.game.resolveAbilities();
  assert.equal(s1.o.hand.length, 4);

  // BP04-077 reveal 3: take to hand, or named card appears in area 8.
  const s2 = setup();
  monster(s2.p, "BP01-001", 1);
  monster(s2.o, "BP01-001", 3);
  s2.p.deck = [card("BP01-018"), card("BP01-016"), card("BP01-017"), card("BP01-016")];
  s2.game.placeStrategy(s2.p, card("BP04-077"));
  await s2.game.resolveAbilities();
  assert.deepEqual(s2.p.hand.map(c => c.num), ["BP01-018"]);
  assert.equal(s2.p.discard.length, 2);
  assert.equal(s2.p.deck.length, 1);
  s2.p.deck = [card("BP04-043"), card("BP01-016"), card("BP01-017")];
  s2.game.placeStrategy(s2.p, card("BP04-077"));
  await s2.game.resolveAbilities();
  assert.equal(s2.p.areas[8][0].num, "BP04-043");
  assert.equal(s2.p.hand.length, 1);

  // BP04-078 vertical move: destination crushed, intermediates untouched.
  const s3 = setup();
  monster(s3.p, "BP01-001", 1);
  monster(s3.o, "BP01-001", 4);
  battle(s3.o, 7, "BP01-016");
  battle(s3.o, 5, "BP01-017");
  battle(s3.o, 6, "BP01-016");
  s3.game.placeStrategy(s3.p, card("BP04-078"));
  await s3.game.resolveAbilities();
  assert.equal(s3.o.monster.area, 7);
  assert.equal(s3.o.areas[7], null);
  assert.ok(s3.o.areas[5] && s3.o.areas[6]);
  assert.equal(s3.o.discard.length, 1);
  // Blocked by BP04-076 movement protection.
  monster(s3.o, "BP01-001", 3);
  strategy(s3.o, 0, "BP04-076");
  s3.game.placeStrategy(s3.p, card("BP04-078"));
  await s3.game.resolveAbilities();
  assert.equal(s3.o.monster.area, 3);

  // BP04-079 reveal 7: all FINAL WARS battles appear, rest discarded.
  const s4 = setup(req => req.kind === "choose-area" ?
    req.options.find(option => option.label.includes("（空）")) : undefined);
  monster(s4.p, "BP01-001", 1);
  monster(s4.o, "BP01-001", 3);
  s4.p.deck = [card("BP01-016"), card("BP02-036"), card("BP01-017"),
    card("BP04-037"), card("BP01-030"), card("BP01-001"), card("BP04-038")];
  s4.game.placeStrategy(s4.p, card("BP04-079"));
  await s4.game.resolveAbilities();
  const appeared = Object.values(s4.p.areas).filter(Boolean).map(st => st.at(-1).num).sort();
  assert.deepEqual(appeared, ["BP01-016", "BP01-017", "BP04-037", "BP04-038"]);
  assert.equal(s4.p.discard.length, 3);
  assert.equal(s4.p.deck.length, 0);

  // BP04-088 return up to 2 non-green battles from discard.
  const s5 = setup();
  monster(s5.p, "BP01-001", 8);
  monster(s5.o, "BP01-001", 3);
  s5.p.discard = [card("BP04-057"), card("BP01-016"), card("BP04-045"), card("BP01-017")];
  s5.game.placeStrategy(s5.p, card("BP04-088"));
  await s5.game.resolveAbilities();
  assert.deepEqual(s5.p.hand.map(c => c.num), ["BP01-016", "BP04-045"]);
  assert.deepEqual(s5.p.discard.map(c => c.num), ["BP04-057", "BP01-017"]);

  // BP05-051 mill and appear if grade <= monster area.
  const s6 = setup();
  monster(s6.p, "BP01-001", 3);
  monster(s6.o, "BP01-001", 3);
  s6.p.deck = [card("BP01-017")]; // grade 2
  s6.game.placeStrategy(s6.p, card("BP05-051"));
  await s6.game.resolveAbilities();
  assert.ok(Object.values(s6.p.areas).some(st => st && st.at(-1).num === "BP01-017"));
  s6.p.deck = [card("BP01-023")]; // grade 5 > area 3
  s6.game.placeStrategy(s6.p, card("BP05-051"));
  await s6.game.resolveAbilities();
  assert.deepEqual(s6.p.discard.map(c => c.num), ["BP01-023"]);

  // BP05-054 both hands shuffled back, opponent draws 3.
  const s7 = setup();
  monster(s7.p, "BP01-001", 5);
  monster(s7.o, "BP01-001", 3);
  s7.p.hand = [card("BP01-016"), card("BP01-017")];
  s7.p.deck = [card("BP01-016")];
  s7.o.hand = [card("BP01-016")];
  s7.o.deck = Array.from({ length: 5 }, () => card("BP01-017"));
  s7.game.placeStrategy(s7.p, card("BP05-054"));
  await s7.game.resolveAbilities();
  assert.equal(s7.p.hand.length, 0);
  assert.equal(s7.p.deck.length, 3);
  assert.equal(s7.o.hand.length, 3);
  assert.equal(s7.o.deck.length, 3);

  // BP05-061 appear a King Ghidorah battle from discard, grade <= area.
  const s8 = setup();
  monster(s8.p, "BP01-001", 5);
  monster(s8.o, "BP01-001", 3);
  s8.p.discard = [card("BP03-059")]; // grade 5 KG battle
  s8.game.placeStrategy(s8.p, card("BP05-061"));
  await s8.game.resolveAbilities();
  assert.ok(Object.values(s8.p.areas).some(st => st && st.at(-1).num === "BP03-059"));
  const s8b = setup();
  monster(s8b.p, "BP01-001", 4);
  monster(s8b.o, "BP01-001", 3);
  s8b.p.discard = [card("BP03-059")];
  s8b.game.placeStrategy(s8b.p, card("BP05-061"));
  await s8b.game.resolveAbilities();
  assert.equal(s8b.p.discard.length, 1);

  // PR-018 discard 1 then search; empty hand means no search.
  const s9 = setup();
  monster(s9.p, "BP01-001", 5);
  monster(s9.o, "BP01-001", 3);
  s9.p.hand = [card("BP01-016")];
  s9.p.deck = [card("BP01-017"), card("BP01-018"), card("BP01-016")];
  s9.game.placeStrategy(s9.p, card("PR-018"));
  await s9.game.resolveAbilities();
  assert.deepEqual(s9.p.hand.map(c => c.num), ["BP01-018"]);
  assert.deepEqual(s9.p.discard.map(c => c.num), ["BP01-016"]);
  const s9b = setup();
  monster(s9b.p, "BP01-001", 5);
  monster(s9b.o, "BP01-001", 3);
  s9b.p.deck = [card("BP01-018")];
  s9b.game.placeStrategy(s9b.p, card("PR-018"));
  await s9b.game.resolveAbilities();
  assert.equal(s9b.p.hand.length, 0);
  assert.equal(s9b.p.deck.length, 1);
});

test("watchers: BP05-024 scry, BP05-038 discard appear, SC01-001 repel to deck bottom", async () => {
  let scryPicks = 0;
  const { game, p, o } = setup(req =>
    req.kind === "choose-card" && ++scryPicks > 1 ? { skip: true } : undefined);
  monster(p, "BP01-001", 1);
  monster(o, "BP01-001", 3);
  battle(p, 2, "BP05-024");
  const top3 = [card("BP01-016"), card("BP01-017"), card("BP04-037")];
  p.deck = [...top3, card("BP01-030")];
  const godzilla = battle(p, 4, "BP02-036");
  game.queueBattleAppear(p, godzilla, false, "hand");
  await game.resolveAbilities();
  // Default chooser keeps the first card on top, discards the rest.
  assert.equal(p.deck[0], top3[0]);
  assert.deepEqual(p.discard, [top3[1], top3[2]]);

  // BP05-038 discarded by an opponent effect appears (opponent area 4-8).
  const s2 = setup();
  monster(s2.p, "BP01-001", 1);
  monster(s2.o, "BP01-001", 4);
  const rodan = card("BP05-038");
  s2.p.hand = [rodan];
  s2.game.discardHandCard(s2.p, rodan, s2.o);
  await s2.game.resolveAbilities();
  assert.ok(Object.values(s2.p.areas).some(st => st && st.at(-1) === rodan));
  const s2b = setup();
  monster(s2b.p, "BP01-001", 1);
  monster(s2b.o, "BP01-001", 3);
  const rodan2 = card("BP05-038");
  s2b.p.hand = [rodan2];
  s2b.game.discardHandCard(s2b.p, rodan2, s2b.o);
  await s2b.game.resolveAbilities();
  assert.deepEqual(s2b.p.discard, [rodan2]);

  // SC01-001 goes to the deck bottom when you repel the opponent monster.
  const s3 = setup();
  monster(s3.p, "BP01-001", 1);
  monster(s3.o, "BP01-001", 6);
  s3.o.monsterDeck = [card("BP02-002")];
  const g1954 = battle(s3.p, 5, "SC01-001", ["BP01-016"]);
  s3.p.deck = [card("BP01-017")];
  s3.game.repelMonster(s3.o, s3.p);
  await s3.game.resolveAbilities();
  assert.equal(s3.p.deck.at(-1), g1954);
  assert.equal(s3.p.deck.at(-2).num, "BP01-016"); // whole stack to deck bottom (rule 3.2.4, review ruling)
  assert.equal(s3.p.areas[5], null);
  // Repel that wins the game does not trigger it.
  const s3b = setup();
  monster(s3b.p, "BP01-001", 1);
  monster(s3b.o, "BP01-001", 6);
  const g1954b = battle(s3b.p, 5, "SC01-001");
  s3b.game.repelMonster(s3b.o, s3b.p);
  await s3b.game.resolveAbilities();
  assert.equal(s3b.game.state.over, true);
  assert.equal(s3b.p.areas[5].at(-1), g1954b);
});
