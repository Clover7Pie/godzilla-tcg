const assert = require("node:assert/strict");
const { test } = require("node:test");
const cards = require("../data/cards.json");
const effects = require("../data/expansion_effects.json");
const { decks } = require("../data/decks.json");
const { Game } = require("../js/engine");
const rules = require("../js/card-rules");

const byId = Object.fromEntries(cards.map(card => [card.id, card]));
const areas = [1, 2, 3, 4, 5, 6, 7, 8];
let serial = 0;

function card(id) {
  assert.ok(byId[id], id);
  return { uid: `test-${++serial}`, num: id, def: byId[id] };
}

function setup(choose) {
  const game = new Game(cards, { decks });
  const [p, o] = game.start("SD03", "SD04", 0).players;
  for (const player of [p, o]) {
    player.deck = [];
    player.hand = [];
    player.discard = [];
  }
  game.chooser = { choose: req => choose?.(req) };
  return { game, p, o };
}

function monster(p, id, area, rage = 0) {
  p.monster = { stack: [card(id)], area, rage };
}

function battle(p, area, id) {
  const placed = card(id);
  p.areas[area] = [placed];
  return placed;
}

function swap(deck, out, incoming, area = "main_deck") {
  const copy = structuredClone(deck);
  if (--copy[area][out] === 0) delete copy[area][out];
  copy[area][incoming] = (copy[area][incoming] || 0) + 1;
  return copy;
}

test("published expansion effects match their manifest and starter equivalents", () => {
  for (const [id, tags] of Object.entries(effects)) assert.deepEqual(byId[id].effects, tags, id);
  const expansion = cards.filter(c => effects[c.id]);
  assert.equal(expansion.filter(c => /^【強襲[ⅠⅡⅢⅣ]/u.test(c.text_jp)).length, 18);
  assert.equal(expansion.filter(c => /^【拠点】/u.test(c.text_jp)).length, 7);
  assert.equal(expansion.filter(c => c.effects.some(effect => effect.startsWith("evolve_"))).length, 8);
  const aliases = {
    "BP01-017": "BP02-034", "BP01-018": "SD01-009", "BP01-064#2": "BP01-064",
    "BP01-067": "SD01-009", "BP02-061": "BP02-034", "BP03-059": "BP02-058",
    "BP03-072": "PR-004", "BP04-084": "PR-004", "PR-005": "PR-004",
  };
  for (const [alias, starter] of Object.entries(aliases)) {
    assert.equal(byId[alias].text_jp, byId[starter].text_jp, alias);
    assert.deepEqual(byId[alias].effects, byId[starter].effects, alias);
  }
});

test("battle readiness blocks incomplete cards from either seat before a game starts", () => {
  const starter = decks.find(deck => deck.id === "SD03");
  const incomplete = { ...swap(starter, "BP01-030", "BP04-037"), id: "CUSTOM" };
  // Batch 7 cleared every real pending card, so synthesize an unsupported
  // copy of BP04-037 (effect text present, no executable binding).
  const catalog = cards.map(c => c.id === "BP04-037" ?
    { ...c, effects: [], effectDefinitions: undefined } : c);
  const catalogById = Object.fromEntries(catalog.map(card => [card.id, card]));
  assert.deepEqual(rules.validateDeck(incomplete, catalogById), []);
  const game = new Game(catalog, { decks: [...decks, incomplete] });
  assert.throws(() => game.start("CUSTOM", "SD04", 0), /BP04-037/);
  assert.throws(() => game.start("SD04", "CUSTOM", 0), /BP04-037/);
  assert.equal(game.state, null);
  const supported = { ...swap(starter, "BP01-030", "PR-005"), id: "CUSTOM" };
  assert.deepEqual(rules.battleDeckProblems(supported, byId), []);
  assert.doesNotThrow(() => new Game(cards, { decks: [...decks, supported] }).start("CUSTOM", "SD04", 0));
  assert.ok(cards.some(c => c.kind === "交戦" && !c.text_jp && rules.isBattleReady(c)));
});

test("construction enforces token, Reign, copy and all four Resonance conditions", () => {
  const validate = (main_deck, monster_deck, partial = true) => rules.validateDeck({ main_deck, monster_deck }, byId, partial);
  for (const token of cards.filter(rules.isToken)) assert.match(validate({ [token.id]: 1 }, {}).join(), /衍生物/);
  assert.match(validate({ "BP05-005": 1 }, {}).join(), /君臨/);
  assert.deepEqual(validate({}, { "BP05-005": 1 }), []);
  assert.equal(rules.maxCopies(byId["BP01-077"]), 1);
  for (const id of ["BP01-046", "BP02-031", "BP03-031", "BP04-059"]) {
    assert.equal(rules.maxCopies(byId[id]), Infinity);
    assert.deepEqual(validate({ [id]: 5 }, {}), []);
  }
  assert.match(validate({ "BP01-064": 3, "BP01-064#2": 2 }, {}).join(), /合計 5/);
  assert.match(validate({ "PR-005": 1.5 }, {}).join(), /無效/);
  assert.match(validate([], {}).join(), /格式/);
  assert.match(validate({ "SD03-005": 1 }, { "BP03-006": 1 }).join(), /共鳴/);
  assert.match(validate({}, { "BP03-018": 1, "BP03-007": 1 }, false).join(), /共鳴.*摩斯拉.*10 張/);
  assert.match(validate({ "BP01-017": 1 }, { "BP03-024": 1 }).join(), /共鳴.*等級 5/);
  assert.match(validate({ "BP01-067": 1 }, { "BP04-031": 1 }).join(), /共鳴.*最後戰役/);
  assert.deepEqual(validate({ "PR-005": 1 }, { "BP04-031": 1, "BP04-032": 1, "BP04-033": 1 }), []);
});

test("Monster X counts each distinct battle color and survives a repel with one attacker", async () => {
  const { game, p, o } = setup();
  monster(o, "BP04-031", 1);
  o.monsterDeck = [card("BP04-032"), card("BP04-033")];
  battle(p, 8, "BP05-049");
  await game.endMainPhase();
  assert.equal(game.monsterDef(o).id, "BP04-031");
  assert.equal(o.monsterDeck.length, 2);

  battle(o, 4, "BP04-047");
  battle(o, 5, "BP01-017");
  battle(o, 6, "BP02-T03");
  battle(o, 7, "BP01-067");
  assert.equal(game.monsterThreat(o), 12000);
  assert.equal(game.battleCP(o, 4), 9000);
  for (const a of [4, 5, 6, 7]) o.areas[a] = null;
  game.state.current = p.idx;
  battle(p, 7, "BP05-049");
  await game.endMainPhase();
  assert.equal(game.monsterDef(o).id, "BP04-032");
  game.repelMonster(o);
  assert.equal(game.monsterDef(o).id, "BP04-033");
});

test("battle eligibility applies Mothra support, hand-grade reduction and the field-grade floor", async () => {
  const { game, p, o } = setup();
  monster(p, "BP03-025", 6);
  monster(o, "BP03-026", 7);
  battle(p, 8, "BP05-029");
  battle(o, 2, "BP01-044");
  assert.equal(game.repelTotal(p), 0);
  assert.equal(game.battleGrade(o, 2), 0);
  battle(p, 2, "BP03-044");
  assert.equal(game.repelTotal(p), byId["BP05-029"].counter_power + byId["BP03-044"].counter_power);
  p.discard.push(...Array.from({length: 8}, () => card("SD05-001")), card("BP05-049"));
  const mecha = card("BP05-049");
  p.hand.push(mecha);
  assert.equal(game.effectiveBattleGrade(mecha, p), 7);
  await game.playBattle(p, mecha.uid, 7);
  assert.equal(game.battleGrade(p, 7), 23);
  assert.equal(game.battleCP(p, 7), byId["BP05-049"].counter_power + 5000);
});

test("Burst supports lower printed ranks, expiry return, and normal appearance", async () => {
  const { game, p } = setup();
  monster(p, "SD01-003", 4);
  const returner = card("BP02-009");
  p.hand.push(returner);
  await game.playMonster(p, returner.uid);
  assert.equal(game.monsterGrade(p), 4);
  assert.equal(returner.burstDiscard, true);
  await game.endMainPhase();
  assert.equal(game.monsterGrade(p), 3);
  assert.ok(p.hand.includes(returner));
  game.state.current = 0;
  p.monsterPlayed = false;
  monster(p, "BP01-004", 5);
  const lower = card("BP02-008");
  p.hand.push(lower);
  await game.playMonster(p, lower.uid);
  assert.equal(game.monsterGrade(p), 3);
  assert.equal(lower.burstDiscard, true);
});

test("invasion uses the alternate deck cost and waits until all movement ends for area-eight triggers", async () => {
  const { game, p, o } = setup();
  monster(p, "BP03-004", 4);
  const cost = card("BP01-075");
  p.deck = [cost];
  assert.equal(game.legalActions(p).advanceFromDeck, true);
  await game.doAdvance(p, null);
  assert.equal(p.monster.area, 6);
  assert.ok(p.discard.includes(cost));

  game.state.current = o.idx;
  p.monster.rage = 4;
  game.lowerRage(p, 2);
  assert.equal(p.monster.rage, 4);
  game.state.current = p.idx;
  monster(p, "BP01-004", 7);
  p.advanced = false;
  const blocker = battle(o, 8, "BP01-017");
  const payment = card("BP01-075");
  p.hand.push(payment);
  await game.doAdvance(p, payment.uid);
  assert.equal(game.state.over, false);
  assert.equal(o.areas[8], null);
  assert.ok(o.discard.includes(blocker));
});

test("Biollante starts in area five, then can deploy in adjacent occupied areas", async () => {
  const seed = { ...swap(decks.find(deck => deck.id === "SD04"), "SD04-001", "BP02-024", "monster_deck"), id: "PLANT" };
  const game = new Game(cards, { decks: [...decks, seed] });
  const [p] = game.start("PLANT", "SD03", 0).players;
  assert.equal(p.monster.area, 5);
  assert.equal(game.canAdvance(p), false);
  assert.equal(game.advanceMonster(p, 1), false);
  monster(p, "BP02-025", 7);
  const old = battle(p, 4, "BP03-044");
  const out = card("BP04-012");
  p.monsterDeck = [card("BP02-027")];
  p.hand = [out];
  await game.playMonster(p, out.uid);
  assert.deepEqual(p.monster.stack.map(c => c.num), ["BP02-027", "BP02-025", "BP04-012"]);
  for (const a of [4, 6, 8]) assert.equal(p.areas[a][0].num, "BP02-T02");
  assert.ok(p.discard.includes(old));
  assert.equal(game.destroyBattle(p, 4), true);
  assert.ok(!p.discard.some(c => c.num === "BP02-T02"));
});

test("evolution at main-phase start and from a Base uses the printed trait and rank", async () => {
  const { game, p } = setup(req => req.kind === "yes-no" ? { yes: true } : {});
  monster(p, "SD03-001", 2);
  battle(p, 4, "BP03-044");
  p.deck = [card("BP03-050"), card("BP04-047")];
  await game.beginMainPhase(p);
  assert.deepEqual(p.areas[4].map(c => c.num), ["BP03-044", "BP03-050"]);
  assert.equal(p.deck[0].num, "BP04-047");

  game.placeStrategy(p, card("BP03-075"));
  battle(p, 7, "BP01-044");
  p.deck = [card("BP03-044")];
  await game.endMainPhase();
  assert.deepEqual(p.areas[7].map(c => c.num), ["BP01-044", "BP03-044"]);
});

test("Bases survive start, block forced movement and break on either player's invasion", async () => {
  const { game, p, o } = setup();
  monster(p, "SD03-002", 4);
  monster(o, "SD04-001", 5);
  const station = card("BP03-076"), rest = card("BP04-076"), old = card("PR-005");
  p.strategies = [{ card: station, placedTurn: 1 }, { card: old, placedTurn: 1 }];
  o.strategies[0] = { card: rest, placedTurn: 1 };
  game.state.turn = 2;
  await game.beginTurn();
  assert.equal(p.strategies[0].card, station);
  assert.equal(p.strategies[1], null);
  assert.equal(game.advanceMonster(o, 1, null, p), false);
  assert.ok(game.advanceMonster(o, 1));
  assert.equal(o.strategies[0].card, rest);
  p.hand = [card("BP01-075")];
  await game.doAdvance(p, p.hand[0].uid);
  assert.ok(p.discard.includes(station));
  assert.ok(o.discard.includes(rest));
});

test("Mechagodzilla City deploys a Vulture and applies its counter-power bonus before repel", async () => {
  const { game, p, o } = setup();
  monster(p, "BP02-052", 4);
  monster(o, "SD04-002", 1);
  const city = card("BP04-086"), vulture = card("BP04-060");
  p.hand = [city];
  p.discard = [vulture, ...Array.from({length: 4}, () => card("BP04-059"))];
  await game.playStrategy(p, city.uid);
  game.state.phase = "repel";
  game.queueRepelStart(p, o);
  await game.resolveAbilities();
  assert.equal(p.areas[1][0], vulture);
  assert.equal(game.battleCP(p, 1), vulture.def.counter_power + 3000);
  assert.equal(p.discard.length, 4);
});

test("retreat-only Biollante keeps its rank and a monster with no required strategy loses", async () => {
  const { game, p, o } = setup();
  monster(o, "BP02-027", 7);
  o.monsterDeck = [card("BP02-028")];
  const bigBattle = card("BP05-049");
  bigBattle.def = { ...bigBattle.def, counter_power: 40000, effects: [] };
  p.areas[6] = [bigBattle];
  game.placeStrategy(p, card("PR-005"));
  await game.endMainPhase();
  assert.equal(o.monster.area, 4);
  assert.equal(game.monsterDef(o).id, "BP02-027");
  assert.equal(o.monsterDeck.length, 1);

  game.state.current = p.idx;
  monster(o, "BP03-013", 4);
  await game.onMonsterAppear(o, o.monster.stack[0]);
  assert.equal(o.strategies.length, 3);
  await game.endMainPhase();
  assert.equal(game.state.winner, p.idx);
  assert.match(game.state.winReason, /戰略卡放置區沒有卡/);
});

test("train tokens fill empty areas, reduce opposing rage and vanish on destruction", async () => {
  const { game, p, o } = setup();
  monster(p, "SD03-002", 6);
  o.monster.rage = 8;
  const occupied = battle(p, 3, "BP01-017");
  p.discard = Array.from({length: 5}, () => card("PR-005"));
  const train = card("BP02-020");
  p.hand = [train];
  await game.playStrategy(p, train.uid);
  assert.equal(o.monster.rage, 2);
  assert.equal(p.areas[3][0], occupied);
  assert.equal(areas.filter(a => p.areas[a]?.[0].num === "BP02-T01").length, 6);
  game.destroyBattle(p, 8);
  assert.ok(!p.discard.some(c => rules.isToken(c.def)));
});

test("Crystal threat, appearance restrictions, and extra end movement use the live token count", async () => {
  const { game, p, o } = setup();
  monster(o, "BP02-055", 4);
  await game.summonTokens(o, "BP02-T03", 3, [1, 5, 6]);
  assert.equal(game.monsterThreat(o), byId["BP02-055"].threat + 3000);
  const target = card("BP01-017");
  p.hand = [target];
  assert.deepEqual(game.snapshotFor(0).players[0].battlePlacements[target.uid], [3, 4, 5, 6, 8]);
  assert.deepEqual(game.snapshotFor(1).players[0].battlePlacements, {});
  await assert.rejects(game.playBattle(p, target.uid, 2), /出現條件/);
  game.destroyBattle(o, 1);
  assert.ok(game.battleAreas(p, target).includes(2));
  game.state.current = o.idx;
  monster(o, "BP02-056", 4);
  await game.endMainPhase();
  assert.equal(o.monster.area, 7);
  assert.ok(o.discard.every(c => !rules.isToken(c.def)));
});

test("Godzilla Earth can only appear in area eight and both halves are destroyed if either moves", async () => {
  const { game, p, o } = setup();
  monster(o, "SD04-003", 7);
  const earth = card("BP04-067");
  p.hand = [earth];
  assert.deepEqual(game.battleAreas(p, earth), [8]);
  await game.playBattle(p, earth.uid, 8);
  assert.equal(p.areas[3][0].num, "BP04-T01");
  game.moveBattle(p, 3, 4);
  assert.equal(p.areas[8], null);
  assert.equal(p.areas[4], null);
  assert.deepEqual(p.discard, [earth]);
});

test("Reign protects rage and its empty-hand condition destroys only non-Godzilla battles", async () => {
  const { game, p, o } = setup();
  monster(p, "BP05-005", 5);
  monster(o, "SD04-002", 3);
  battle(p, 1, "BP01-044");
  battle(o, 1, "BP01-044");
  const godzilla = battle(o, 2, "BP05-029");
  assert.equal(game.canPlayMonster(p, card("BP01-004")), false);
  await game.endMainPhase();
  assert.equal(p.areas[1], null);
  assert.equal(o.areas[1], null);
  assert.equal(o.areas[2][0], godzilla);
  assert.equal(p.monster.rage, 3);
  game.lowerRage(p, 2);
  assert.equal(p.monster.rage, 3);
  p.monster.rage = 1;
  game.lowerRage(p, 2);
  assert.equal(p.monster.rage, 1);
});

test("Inherited Life counts start-phase rage loss and resolves thresholds 15, 22 and 30", async () => {
  const { game, p, o } = setup();
  const life = card("BP04-089");
  p.strategies[0] = { card: life, placedTurn: 1, rageStored: 14 };
  battle(o, 2, "BP01-017");
  o.hand = [card("BP01-017")];
  game.state.turn = 3;
  p.monster.rage = 2;
  await game.beginTurn();
  assert.equal(p.strategies[0].rageStored, 16);
  assert.equal(o.areas[2], null);
  assert.equal(o.hand.length, 1);
  p.monster.rage = 7;
  game.lowerRage(p, 7, p);
  await game.resolveAbilities();
  assert.equal(p.strategies[0].rageStored, 23);
  assert.equal(o.hand.length, 0);
  p.monster.rage = 7;
  game.state.current = o.idx;
  game.lowerRage(p, 1);
  await game.resolveAbilities();
  assert.equal(p.strategies[0].rageStored, 23);
  game.state.current = p.idx;
  p.monster.rage = 7;
  await game.beginTurn();
  assert.equal(game.state.winner, p.idx);
  assert.equal(game.state.winReason, life.def.name_zh);
});
