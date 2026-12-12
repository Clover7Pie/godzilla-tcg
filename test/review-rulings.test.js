const assert = require("node:assert/strict");
const { test} = require("node:test");
const cards = require("../data/cards.json");
const { decks} = require("../data/decks.json");
const { Game} = require("../js/engine");

const byId = Object.fromEntries(cards.map(card => [card.id, card]));
let serial = 0;
function card(id) {
assert.ok(byId[id], id);
return { uid: `rr-${++serial}`, num: id, def: byId[id]};
}
function setup(answer) {
const game = new Game(cards, { decks});
const [p, o] = game.start("SD03", "SD04", 0).players;
for (const player of [p, o]) {
player.deck = [];
player.hand = [];
player.discard = [];
player.areas = {};
player.strategies = [null, null, null];
}
game.state.current = p.idx;
game.state.phase = "main";
game.chooser = {
choose: req => {
const custom = answer?.(req);
if (custom!== undefined) return custom;
if (req.kind === "choose-card") return { uid: req.hand[0]?.uid};
if (req.kind === "choose-area") return req.options[0];
if (req.kind === "choose-option") return req.options[0];
if (req.kind === "destroy-targets") return { areas: req.options.slice(0, req.max).map(x => x.area)};
if (req.kind === "yes-no") return { yes: true};
return undefined;
},
};
return { game, p, o};
}
function monster(p, id, area, rage = 0) {
p.monster = { stack: [card(id)], area, rage};
return p.monster.stack[0];
}
function battle(p, area, id) {
const placed = card(id);
p.areas[area] = [placed];
return placed;
}
function strategy(p, slot, id) {
const placed = card(id);
p.strategies[slot] = { card: placed, placedTurn: 1};
return placed;
}

// Batch 1 ruling: effect-placed strategy ignores grade (rule 8.3.1 only
// limits main-phase hand plays).
test("review 1: BP03-012 places a grade-6 blue strategy from hand at area 2", async () => {
const { game, p, o} = setup();
monster(o, "SD04-001", 5);
const strat = card("BP03-074"); // blue strategy, grade 6
p.hand = [strat];
const placed = monster(p, "BP03-012", 2);
assert.equal(game.canPlayStrategy(p, strat), false); // hand play still grade-limited
game.queueMonsterAppear(p, placed, "hand");
await game.resolveAbilities();
assert.equal(p.hand.length, 0);
assert.equal(p.strategies[0].card, strat); // placed and activated by effect
});

// Batch 1 ruling: fires per area actually advanced (Q637/Q645),
// resolved after all movement, sequentially.
test("review 2: invasion trigger fires twice for icon 2, once when blocked at area 8", async () => {
const { game, p, o} = setup();
monster(p, "BP01-040", 3); monster(o, "SD04-001", 5);
p.discard = Array.from({ length: 5}, () => card("BP01-015")); // 5 monsters in discard
const fodder = cards.find(c => c.advance_icon === 2 && c.kind === "交戦");
p.hand = [card(fodder.id)];
await game.doAdvance(p, p.hand[0].uid);
assert.equal(p.monster.area, 5);
assert.equal(p.monster.rage, 2);

const s2 = setup();
monster(s2.p, "BP01-040", 7); monster(s2.o, "SD04-001", 5);
battle(s2.o, 8, "BP01-016"); // blocks the invasion win from area 8
s2.p.discard = Array.from({ length: 5}, () => card("BP01-015"));
s2.p.hand = [card(fodder.id)]; // icon 2 but only advances 1 area
await s2.game.doAdvance(s2.p, s2.p.hand[0].uid);
assert.equal(s2.p.monster.area, 8);
assert.equal(s2.p.monster.rage, 1);
assert.equal(s2.game.state.over, false);
});

// Batch 2 ruling: discard triggers include invasion cost and rage discard
// (Q510); opponent-effect discard triggers stay source-based.
test("review 3: invasion-cost battle discard triggers BP04-015; own discard does not trigger opponent-effect appearance", async () => {
const { game, p, o} = setup();
monster(p, "BP04-015", 3); monster(o, "SD04-001", 5, 0);
battle(o, 2, "BP01-016"); // grade 1, destroyed by the discard trigger
const cost = card("BP01-024"); // battle card, advance icon 1
p.hand = [cost];
await game.doAdvance(p, cost.uid);
assert.equal(p.monster.area, 4);
assert.equal(o.areas[2], null);

const s2 = setup();
monster(s2.p, "SD03-001", 3); monster(s2.o, "SD04-001", 5);
const rodans = card("BP04-046"); // appears when discarded by opponent effect
s2.p.hand = [rodans];
s2.game.discardHandCard(s2.p, rodans, s2.p); // own discard: no appearance
await s2.game.resolveAbilities();
assert.equal(s2.p.discard.length, 1);
assert.equal(Object.values(s2.p.areas).filter(Boolean).length, 0);
});

// Batch 3 ruling: BP03-074 may be played beside a monster; the
// effect simply does nothing.
test("review 4: BP03-074 is playable beside a reign monster and fizzles", async () => {
const { game, p, o} = setup();
monster(p, "BP05-005", 6, 1); // grade IV
monster(o, "SD04-001", 5);
p.monsterDeck = [card("BP03-016")];
const strat = card("BP03-074");
p.hand = [strat];
assert.ok(game.legalActions(p).strategies.includes(strat.uid));
await game.playStrategy(p, strat.uid);
assert.equal(p.strategies[0].card, strat);
assert.equal(p.monster.stack.length, 1); // no monster appeared
assert.equal(p.monster.rage, 1);
assert.equal(p.monsterDeck.length, 1);
});

// Batch 3 ruling: BP04-010 setting rage to 2 is a decrease by the
// difference (4->2 stores 2 on BP04-089; 2->2 stores nothing).
test("review 5: BP04-010 rage 4->2 counts as a decrease of 2, 2->2 as no change", async () => {
const { game, p, o} = setup();
monster(p, "BP04-010", 2, 4); monster(o, "BP01-035", 5);
strategy(p, 0, "BP04-089");
p.hand = [card("BP01-016"), card("BP01-017"), card("BP01-018")];
p.deck = [card("BP01-019"), card("BP01-020")];
await game.resolveStartPhase(p);
assert.equal(p.monster.rage, 2);
assert.equal(p.strategies[0].rageStored, 2);

const s2 = setup();
monster(s2.p, "BP04-010", 2, 2); monster(s2.o, "BP01-035", 5);
strategy(s2.p, 0, "BP04-089");
s2.p.hand = [card("BP01-016"), card("BP01-017"), card("BP01-018")];
s2.p.deck = [card("BP01-019"), card("BP01-020")];
await s2.game.resolveStartPhase(s2.p);
assert.equal(s2.p.monster.rage, 2);
assert.equal(s2.p.strategies[0].rageStored || 0, 0);
});

// Batch 4 ruling: BP05-058 storing order is chosen by the player and the
// stacks re-appear in that order.
test("review 6: BP05-058 stores stacks in the chosen order", async () => {
const order = [];
const { game, p, o} = setup(req => {
if (req.kind === "choose-card" && req.prompt.includes("順序")) {
// pick the grade-4 stack first, then the rest
const pick = req.hand.find(c => c.num === "BP05-044") || req.hand[0];
order.push(pick.num);
return { uid: pick.uid};
}
if (req.kind === "choose-area") {
return req.options.find(option => option.label.includes("（空）")) || req.options[0];
}
return undefined;
});
monster(p, "BP01-035", 1);
monster(o, "BP01-035", 5);
const placed = strategy(p, 0, "BP05-058");
battle(p, 2, "BP02-011"); // grade 3
battle(p, 4, "BP05-044"); // grade 4
await game.endMainPhase();
assert.deepEqual(order, ["BP05-044"]); // last remaining stack needs no prompt
assert.deepEqual(p.strategies[0].under.map(stack => stack.at(-1).num),
["BP05-044", "BP02-011"]);
assert.equal(game.destroyStrategy(p, placed), true);
await game.resolveAbilities();
const appeared = [1, 2, 3, 4, 5, 6, 7, 8]
.filter(a => p.areas[a]).map(a => p.areas[a].at(-1).num).sort();
assert.deepEqual(appeared, ["BP02-011", "BP05-044"]);
});

// Batch 5 ruling: BP03-042 "～することで" cost is optional (rule 10.5.4).
test("review 7: BP03-042 may decline stacking under evolution Mothra", async () => {
const { game, p, o} = setup(req =>
req.kind === "yes-no" && req.prompt.includes("BP03-042") === false &&
req.prompt.includes("疊")? { yes: false}: undefined);
monster(p, "BP01-001", 3);
monster(o, "BP01-041", 1);
const gogo = battle(p, 8, "BP03-042");
battle(p, 2, "BP01-050"); // Mothra larva, evolution
p.deck = [card("BP01-044"), card("BP01-016")];
const cost = card("BP01-016");
p.hand = [cost];
await game.doAdvance(p, cost.uid);
assert.equal(p.areas[8].at(-1), gogo); // stayed in area 8
assert.equal(p.areas[2].at(-1).num, "BP01-050"); // not evolved
});

// Batch 6 ruling 2: BP01-057 / BP02-021 adjacent grade<=5 auras use the
// effective (on-field) grade. BP03-025 reduces opponent battle grades by 1
// during its controller's turn, so a printed grade-6 battle counts as 5.
test("review 8: adjacent le5 auras use effective grade", () => {
const { game, p, o} = setup();
monster(p, "BP02-021", 3); // Godzilla 1993 monster aura
monster(o, "BP03-025", 5); // reduces p's battle grades on o's turn
battle(p, 4, "BP01-024"); // printed grade 6, CP 2000, adjacent to monster
battle(p, 2, "BP01-057"); // Mothra adult, adjacent to area... not 4
game.state.current = o.idx;
assert.equal(game.battleGrade(p, 4), 5);
assert.equal(game.battleCP(p, 4), 2000 + 3000); // monster aura applies
game.state.current = p.idx;
assert.equal(game.battleGrade(p, 4), 6);
assert.equal(game.battleCP(p, 4), 2000); // no aura at effective grade 6

const s2 = setup();
monster(s2.p, "BP01-001", 1);
monster(s2.o, "BP03-025", 5);
battle(s2.p, 3, "BP01-057"); // aura source
battle(s2.p, 4, "BP01-024"); // printed grade 6 adjacent to Mothra
s2.game.state.current = s2.o.idx;
assert.equal(s2.game.battleCP(s2.p, 4), 2000 + 3000);
s2.game.state.current = s2.p.idx;
assert.equal(s2.game.battleCP(s2.p, 4), 2000);
});

// Batch 6 ruling 3: empty area (rule 4.4.7) excludes the monster's area.
// BP02-051 threat per opponent empty area; BP03-057 DSL emptyAreas count.
test("review 9: monster area is not an empty area", async () => {
const { game, p, o} = setup();
p.monster = { stack: [card("BP01-016"), card("BP01-016"), card("BP01-016"),
card("BP01-016"), card("BP01-016"), card("BP02-051")], area: 1, rage: 0};
monster(o, "BP01-001", 5);
battle(o, 2, "BP01-016");
// Opponent areas: battle at 2, monster at 5 -> empty = 1,3,4,6,7,8 = 6.
assert.equal(game.monsterThreat(p), 37000 + 3000 * 6);

// BP03-057: destroy opponent strategy if opponent empty areas >= 3.
// With battles in 6 areas + monster area, empty = 1 -> no destroy.
const s2 = setup();
monster(s2.p, "BP01-001", 1);
monster(s2.o, "BP01-001", 8);
for (const a of [1, 2, 3, 4, 5, 6]) battle(s2.o, a, "BP01-016");
const strat = strategy(s2.o, 0, "BP05-053");
const appeared = card("BP03-057");
s2.p.areas[3] = [appeared];
s2.game.queueBattleAppear(s2.p, appeared, false);
await s2.game.resolveAbilities();
assert.equal(s2.o.strategies[0].card, strat); // not destroyed: only 1 empty
});

// Batch 6 ruling 4: BP02-067 counts the opponent monster itself when it has
// the Godzilla trait.
test("review 10: BP02-067 counts opponent Godzilla monster", () => {
const { game, p, o} = setup();
monster(p, "BP02-024", 1);
monster(o, "BP01-001", 5); // Godzilla-trait monster, no battle cards
battle(p, 3, "BP02-067"); // CP 10000
assert.equal(game.battleCP(p, 3), 15000);
monster(o, "BP02-024", 5); // Biollante, no Godzilla trait
assert.equal(game.battleCP(p, 3), 10000);
});

// Batch 7 ruling: BP05-022 is conditional, +4000 once regardless of copies.
test("review 11: BP05-022 adds 4000 once with two copies", () => {
const { game, p, o} = setup();
monster(p, "BP01-001", 1);
monster(o, "BP01-001", 5);
battle(p, 2, "BP05-022");
battle(p, 3, "BP05-022");
strategy(p, 0, "BP05-053"); // trait strategy
assert.equal(game.repelTotal(p), 4000);
});

// Batch 7 ruling: SC01-001 whole stack goes to deck bottom (rule 3.2.4),
// keeping stack order with SC01-001 deepest.
test("review 12: SC01-001 stack moves to deck bottom together", async () => {
const { game, p, o} = setup();
monster(p, "BP01-001", 1);
monster(o, "BP01-001", 6);
o.monsterDeck = [card("BP01-002")]; // grade 2 Godzilla for repel summon
const under = card("BP02-011");
const sc = card("SC01-001");
p.areas[3] = [under, sc];
const keep = card("BP01-016");
p.deck = [keep];
game.repelMonster(o, p);
await game.resolveAbilities();
assert.equal(p.areas[3], null);
assert.deepEqual(p.deck, [keep, under, sc]);
});

// v0.9.9 check: BP02-049 King Ghidorah (1991) grade III appear effect
// needs 3+ cards UNDER it (これの下にカードが３枚以上). Summoned by repel
// with 3 cards underneath, the three-way choice is offered and resolves.
test("review 13: BP02-049 repel summon with 3 under offers choice, mill 3 resolves", async () => {
const reqs = [];
const { game, p, o} = setup(req => {
reqs.push(req);
if (req.kind === "choose-option") return { id: "mill3"};
return undefined;
});
monster(o, "SD04-001", 5);
p.monster = { stack: [card("BP01-001"), card("BP01-016"), card("BP02-048")], area: 6, rage: 0};
p.monsterDeck = [card("BP02-049")];
p.deck = Array.from({ length: 5}, () => card("BP01-016"));
game.repelMonster(p, o);
await game.resolveAbilities();
assert.equal(p.monster.stack.at(-1).num, "BP02-049");
assert.equal(p.monster.stack.length - 1, 3); // 3 cards underneath
const choice = reqs.find(req => req.kind === "choose-option");
assert.ok(choice, "three-way choice offered");
assert.deepEqual(choice.options.map(x => x.id), ["destroy3", "discard3", "mill3"]);
assert.equal(p.deck.length, 2); // milled 3
assert.equal(p.discard.length, 3);
});

// Same summon with only 2 cards underneath (the reported screenshot:
// "下方 2 張") must not offer the choice.
test("review 14: BP02-049 repel summon with 2 under offers no choice", async () => {
const reqs = [];
const { game, p, o} = setup(req => { reqs.push(req); return undefined;});
monster(o, "SD04-001", 5);
p.monster = { stack: [card("BP01-001"), card("BP02-048")], area: 6, rage: 0};
p.monsterDeck = [card("BP02-049")];
p.deck = Array.from({ length: 5}, () => card("BP01-016"));
game.repelMonster(p, o);
await game.resolveAbilities();
assert.equal(p.monster.stack.at(-1).num, "BP02-049");
assert.equal(p.monster.stack.length - 1, 2); // only 2 cards underneath
assert.equal(reqs.filter(req => req.kind === "choose-option").length, 0);
assert.equal(p.deck.length, 5);
assert.equal(p.discard.length, 0);
});

// Rule 4.6.2: monster deck contents are private. A snapshot carries only
// the viewer's own monster deck; the opponent's is null (count only), so
// P2P state sync cannot leak it.
test("review 15: snapshot hides opponent monster deck contents", () => {
const { game, p, o} = setup();
monster(p, "BP01-001", 1);
monster(o, "SD04-001", 5);
p.monsterDeck = [card("BP01-002"), card("BP01-015")];
o.monsterDeck = [card("BP02-049")];
const snap0 = game.snapshotFor(0);
assert.deepEqual(snap0.players[0].monsterDeck.map(c => c.num), ["BP01-002", "BP01-015"]);
assert.equal(snap0.players[1].monsterDeck, null);
assert.equal(snap0.players[1].monsterDeckCount, 1);
const snap1 = game.snapshotFor(1);
assert.deepEqual(snap1.players[1].monsterDeck.map(c => c.num), ["BP02-049"]);
assert.equal(snap1.players[0].monsterDeck, null);
assert.equal(snap1.players[0].monsterDeckCount, 2);
});
