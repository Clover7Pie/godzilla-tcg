const assert = require("node:assert/strict");
const { test } = require("node:test");
const cards = require("../data/cards.json");
const definitions = require("../data/effect_definitions.json");
const { decks } = require("../data/decks.json");
const { Game } = require("../js/engine");
const rules = require("../js/card-rules");

const byId = Object.fromEntries(cards.map(card => [card.id, card]));
let serial = 0;
function card(id) {
  assert.ok(byId[id], id);
  return { uid: `b1-${++serial}`, num: id, def: byId[id] };
}
function setup(answer) {
  const game = new Game(cards, { decks });
  const [p, o] = game.start("SD03", "SD04", 0).players;
  for (const player of [p, o]) {
    player.deck = [];
    player.hand = [];
    player.discard = [];
    player.areas = {};
    player.strategies = [null, null, null];
  }
  game.chooser = {
    choose: req => {
      const custom = answer?.(req);
      if (custom !== undefined) return custom;
      if (req.kind === "choose-card") return { uid: req.hand[0]?.uid };
      if (req.kind === "choose-area") return req.options[0];
      if (req.kind === "choose-option") return req.options[0];
      if (req.kind === "destroy-targets") return { areas: req.options.slice(0, req.max).map(o => o.area) };
      if (req.kind === "yes-no") return { yes: true };
      return undefined;
    },
  };
  return { game, p, o };
}
function monster(p, id, area, rage = 0) {
  p.monster = { stack: [card(id)], area, rage };
  return p.monster.stack[0];
}
function battle(p, area, id) {
  const placed = card(id);
  p.areas[area] = [placed];
  return placed;
}
async function appearMonster(game, p, id, area) {
  const placed = monster(p, id, area, p.monster.rage);
  game.queueMonsterAppear(p, placed, "hand");
  await game.resolveAbilities();
  return placed;
}
async function appearBattle(game, p, id, area, origin = "hand") {
  const placed = card(id);
  game.placeBattle(p, placed, area, origin);
  await game.resolveAbilities();
  return placed;
}

test("batch 1 binds 88 appearance groups and all compile battle-ready", () => {
  const batch1 = Object.keys(definitions).filter(id => byId[id].keywords.includes("出現時"));
  assert.equal(batch1.length, 88);
  for (const id of batch1) {
    assert.deepEqual(byId[id].effectDefinitions, definitions[id], id);
    assert.equal(rules.isBattleReady(byId[id]), true, id);
  }
});

test("rage change, conditional rage, draw-discard patterns", async () => {
  const { game, p, o } = setup();
  monster(p, "SD03-001", 3); monster(o, "SD04-001", 5, 2);
  await appearBattle(game, p, "BP01-024", 2);
  assert.equal(o.monster.rage, 1);
  battle(p, 3, "BP01-047"); battle(p, 4, "BP01-055");
  await appearBattle(game, p, "BP01-045", 1); // same column as opp area 5, 2 other battles
  assert.equal(o.monster.rage, 0);
  p.deck = [card("BP01-024"), card("BP01-024")];
  p.hand = [card("BP01-024")];
  await appearBattle(game, p, "BP01-047", 6);
  assert.equal(p.hand.length, 1);
  assert.equal(p.discard.length, 1);
});

test("destroy on appearance and invasion rage fires per area advanced (review ruling)", async () => {
  const { game, p, o } = setup();
  monster(p, "SD03-001", 3); monster(o, "SD04-001", 5);
  battle(o, 2, "BP01-024"); // grade 6
  await appearMonster(game, p, "BP01-040", 3);
  assert.equal(o.areas[2], null);
  p.discard = Array.from({ length: 5 }, () => card("BP01-015"));
  const fodder = cards.find(c => c.advance_icon === 2 && c.kind === "交戦");
  p.hand = [card(fodder.id)];
  game.state.current = p.idx; game.state.phase = "main"; p.advanced = false;
  await game.doAdvance(p, p.hand[0].uid);
  assert.equal(p.monster.area, 5);
  assert.equal(p.monster.rage, 2); // icon 2, advanced 2 areas: 【進攻時】 fires twice
});

test("cost discard, destroy choice, discard-battle rage swing", async () => {
  const { game, p, o } = setup();
  monster(p, "BP03-017", 4); monster(o, "SD04-001", 5, 1);
  battle(o, 2, "BP01-047"); // grade 3
  p.hand = [card("BP01-024")];
  game.queueMonsterAppear(p, p.monster.stack[0], "hand");
  await game.resolveAbilities();
  assert.equal(o.areas[2], null);
  assert.equal(p.discard.length, 1);
  assert.equal(o.monster.rage, 0); // cost discard already swung rage
  // discarding a battle card from hand swings rage
  const extra = card("BP01-024");
  p.hand = [extra];
  game.discardHandCard(p, extra, p);
  await game.resolveAbilities();
  assert.equal(p.monster.rage, 1);
  const extra2 = card("BP01-024");
  p.hand = [extra2];
  game.discardHandCard(p, extra2, p);
  await game.resolveAbilities();
  assert.equal(p.monster.rage, 2);
});

test("appear from deck with origin and awaken conditions", async () => {
  const { game, p, o } = setup(req =>
    req.kind === "choose-area" ? req.options.at(-1) : undefined);
  monster(p, "SD03-001", 6); monster(o, "SD04-001", 5);
  const kamacuras = cards.filter(c => c.traits.includes("卡瑪庫拉斯") && c.kind === "交戦");
  assert.ok(kamacuras.length >= 2);
  p.deck = [card(kamacuras[0].id), card(kamacuras[1].id), card("BP01-024")];
  await appearBattle(game, p, "BP01-019", 2, "hand");
  const appeared = Object.values(p.areas).filter(Boolean).length;
  assert.equal(appeared, 3);
  // origin not hand: no trigger
  const again = setup();
  monster(again.p, "SD03-001", 6); monster(again.o, "SD04-001", 5);
  again.p.deck = [card(kamacuras[0].id)];
  await appearBattle(again.game, again.p, "BP01-019", 2, "deck");
  assert.equal(Object.values(again.p.areas).filter(Boolean).length, 1);
});

test("evolve adjacent evolution battles", async () => {
  const { game, p, o } = setup();
  monster(p, "SD03-001", 4); monster(o, "SD04-001", 5);
  battle(p, 3, "BP01-050"); // Mothra larva grade 4, evolve_mothra7
  const mothra7 = cards.find(c => c.traits.includes("摩斯拉") && c.kind === "交戦" && c.grade === 7);
  p.deck = [card(mothra7.id)];
  await appearMonster(game, p, "BP01-035", 4);
  assert.equal(p.areas[3].length, 2);
  assert.equal(p.areas[3].at(-1).def.id, mothra7.id);
});

test("choice, discard-to with rage, strategy destroy patterns", async () => {
  const { game, p, o } = setup(req =>
    req.kind === "choose-option" ? req.options[1] : undefined);
  monster(p, "SD03-001", 4); monster(o, "SD04-001", 5);
  battle(p, 2, "BP01-024"); battle(p, 3, "BP01-024");
  o.hand = [card("BP01-024"), card("BP01-024"), card("BP01-024"), card("BP01-024"), card("BP01-024")];
  await appearMonster(game, p, "BP03-010", 4);
  assert.equal(o.hand.length, 4);
  assert.equal(p.monster.rage, 1); // a battle card was discarded
  o.strategies = [{ card: card("BP03-069") }, null, null];
  await appearBattle(game, p, "BP04-074", 6);
  assert.equal(o.strategies[0], null);
});

test("static threat/cp auras and grade reductions", () => {
  const { game, p, o } = setup();
  monster(p, "BP01-042", 3); monster(o, "SD04-001", 5);
  const base = game.monsterThreat(p);
  p.discard = Array.from({ length: 5 }, () => card("BP01-015"));
  assert.equal(game.monsterThreat(p), base + 10000);
  battle(p, 2, "BP01-057");
  battle(p, 3, "BP01-047"); // grade 3 adjacent to aura source
  assert.equal(game.battleCP(p, 3), byId["BP01-047"].counter_power + 3000);
  const biollante = card("BP01-058");
  assert.equal(game.effectiveBattleGrade(biollante, p), 7);
  p.discard.push(card("BP01-048")); // evolution + Biollante trait
  assert.equal(game.effectiveBattleGrade(biollante, p), 5);
});

test("invasion icon restriction and end-phase draw block", async () => {
  const { game, p, o } = setup();
  monster(p, "SD03-001", 3); monster(o, "BP04-029", 5);
  const icon1 = cards.find(c => c.advance_icon === 1 && c.kind === "交戦");
  const icon2 = cards.find(c => c.advance_icon === 2 && c.kind === "交戦");
  p.hand = [card(icon1.id), card(icon2.id)];
  game.state.current = p.idx; game.state.phase = "main"; p.advanced = false;
  const legal = game.legalActions(p);
  assert.deepEqual(legal.invasionCosts, [p.hand[1].uid]);
  await assert.rejects(() => game.doAdvance(p, p.hand[0].uid), /進攻圖示 1/);
  monster(o, "BP04-030", 5);
  game.state.phase = "end";
  p.deck = [card("BP01-024")];
  assert.equal(game.drawCards(p, 1), 0);
  game.state.phase = "main";
  assert.equal(game.drawCards(p, 1), 1);
});

test("reveal, mill-conditional retreat, scry patterns", async () => {
  const { game, p, o } = setup();
  monster(p, "SD03-001", 3); monster(o, "SD04-001", 5);
  const icon2Monster = cards.find(c => c.kind === "怪獣" && c.advance_icon === 2);
  p.deck = [card(icon2Monster.id), card("BP01-015"), card("BP01-024"), card("BP01-024"), card("BP01-024")];
  game.state.current = p.idx;
  await appearMonster(game, p, "BP01-015", 3);
  assert.equal(p.monster.rage, 2);
  assert.equal(p.monster.area, 6);
  // mill battle -> retreat opponent threat<=50000
  const threat = game.monsterThreat(o);
  assert.ok(threat <= 50000, String(threat));
  p.deck = [card("BP01-024")];
  await appearBattle(game, p, "BP01-072", 1); // same column as opp area 5
  assert.equal(o.monster.area, 4);
});

test("stack under source, discard-under rage, under-to-hand on destroy", async () => {
  const { game, p, o } = setup();
  monster(p, "SD03-001", 6); monster(o, "SD04-001", 5, 3);
  p.deck = [card("BP03-046"), card("BP03-043")];
  const mogera = await appearBattle(game, p, "BP03-052", 2);
  assert.equal(p.areas[2].length, 3);
  game.destroyBattle(p, 2, o, "effect");
  assert.equal(p.hand.length, 2);
  // BP05-035 stack from hand then repel-start discard-under
  p.hand = [card("BP05-057")];
  await appearBattle(game, p, "BP05-035", 3);
  assert.equal(p.areas[3].length, 2);
  game.queueFieldEffects("repel-start", p);
  await game.resolveAbilities();
  assert.equal(p.areas[3].length, 1);
  assert.equal(o.monster.rage, 0);
});

test("place strategy from deck/hand/discard and search-to-discard", async () => {
  const { game, p, o } = setup();
  monster(p, "SD03-001", 4); monster(o, "SD04-001", 5);
  const grade1 = cards.find(c => c.kind === "戦略" && c.grade === 1);
  p.deck = [card(grade1.id), card("BP01-024")];
  await appearMonster(game, p, "BP04-005", 4);
  assert.ok(p.strategies.some(Boolean));
  const again = setup();
  monster(again.p, "SD03-001", 2); monster(again.o, "SD04-001", 5);
  again.p.discard = [card("BP04-083")]; // Godzilla VS Destoroyah strategy
  await appearMonster(again.game, again.p, "BP05-011", 2);
  assert.ok(again.p.strategies.some(Boolean));
  const third = setup();
  monster(third.p, "SD03-001", 4); monster(third.o, "SD04-001", 5);
  const ghidorah = cards.find(c => c.traits.includes("王者基多拉"));
  third.p.deck = [card(ghidorah.id)];
  await appearMonster(third.game, third.p, "BP05-014", 2);
  assert.equal(third.p.discard.length, 1);
});
