const assert = require("node:assert/strict");
const { test } = require("node:test");
const cards = require("../data/cards.json");
const { decks } = require("../data/decks.json");
const { Game } = require("../js/engine");

const byId = Object.fromEntries(cards.map(card => [card.id, card]));
let serial = 0;
function card(id) {
  assert.ok(byId[id], id);
  return { uid: `ui-${++serial}`, num: id, def: byId[id] };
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
  game.state.current = p.idx;
  game.state.phase = "main";
  const seen = [];
  game.chooser = {
    choose: req => {
      seen.push(req);
      const custom = answer?.(req);
      if (custom !== undefined) return custom;
      if (req.kind === "choose-card") return { uid: req.hand[0]?.uid };
      if (req.kind === "choose-area") return req.options[0];
      if (req.kind === "choose-option") return req.options[0];
      if (req.kind === "destroy-targets" || req.kind === "destroy-by-grade") {
        return { areas: req.options.slice(0, req.max ?? 1).map(x => x.area) };
      }
      if (req.kind === "yes-no") return { yes: true };
      return undefined;
    },
  };
  return { game, p, o, seen };
}
function battle(p, area, id) {
  const placed = card(id);
  p.areas[area] = [placed];
  return placed;
}

// v0.9.10: choice options carry num/name/image so the UI can render
// thumbnail rows with hover previews; labels and answers are unchanged.
test("ui 1: destroy-targets and choose-area options carry card identity", async () => {
  const { game, p, o, seen } = setup();
  battle(o, 3, "BP02-058");
  battle(o, 4, "SD05-003");
  await game.destroyChoice(p, o, 99, 1, "選擇破壞目標");
  const destroyReq = seen.find(req => req.kind === "destroy-targets");
  assert.ok(destroyReq);
  assert.deepEqual(destroyReq.options.map(x => x.num), ["BP02-058", "SD05-003"]);
  for (const option of destroyReq.options) {
    assert.equal(option.name_zh, byId[option.num].name_zh);
    assert.ok(option.image && (option.image.drive_url || option.image.official_url));
    assert.match(option.label, /區域 \d/);
  }
  const area = await game.chooseArea(p, [4, 5], "選擇區域", false, false, o);
  assert.equal(area, 4);
  const areaReq = seen.find(req => req.kind === "choose-area");
  assert.equal(areaReq.options[0].num, "SD05-003");
  assert.ok(areaReq.options[0].image);
  assert.equal(areaReq.options[1].num, null); // empty area: no card
  assert.match(areaReq.options[1].label, /（空）/);
});

test("ui 2: choose-card hand views and effect-order options carry card identity", async () => {
  const { game, p, seen } = setup();
  const chosen = await game.chooseCard(p, [card("BP02-045"), card("BP02-049")], "選擇卡片");
  assert.equal(chosen.num, "BP02-045");
  const cardReq = seen.find(req => req.kind === "choose-card");
  assert.deepEqual(cardReq.hand.map(x => x.num), ["BP02-045", "BP02-049"]);
  assert.ok(cardReq.hand.every(x => x.image && x.name_zh && x.grade != null));

  game.queueAbility(p, "效果甲", () => {}, "BP02-045");
  game.queueAbility(p, "效果乙", () => {}, "BP02-049");
  await game.resolveAbilities();
  const orderReq = seen.find(req => req.kind === "choose-option");
  assert.ok(orderReq);
  assert.deepEqual(orderReq.options.map(x => x.num), ["BP02-045", "BP02-049"]);
});

// v0.9.11 stack viewer: snapshot carries public under-card display info
// for battle stacks, monster stacks and battle stacks stored under a
// placed strategy, for BOTH viewers (field stacks are public), while
// hand / monster-deck contents stay private. Under-cards are
// bottom-first (the card directly below the top is last); the UI
// reverses them to list the top card first. Counts (`under`) are kept
// for older clients.
test("ui 3: battle and monster under-cards are in both snapshots, hand stays private", () => {
  const { game, p, o } = setup();
  p.areas[3] = [card("SD05-003"), card("BP02-058"), card("SD05-003")];
  o.areas[5] = [card("BP02-058"), card("SD05-003")];
  p.monster.stack = [card("BP01-001"), card("BP02-045"), card("BP02-049")];
  o.monster.stack = [card("BP01-016"), card("BP01-002")];
  p.hand = [card("BP02-058")];
  o.hand = [card("SD05-003")];

  for (const viewer of [0, 1]) {
    const snap = game.snapshotFor(viewer);
    const [sp, so] = snap.players;
    assert.equal(sp.areas[2].top.num, "SD05-003");
    assert.equal(sp.areas[2].under, 2);
    assert.deepEqual(sp.areas[2].underCards.map(x => x.num), ["SD05-003", "BP02-058"]);
    assert.deepEqual(so.areas[4].underCards.map(x => x.num), ["BP02-058"]);
    assert.equal(so.areas[4].under, 1);
    assert.equal(sp.monster.top.num, "BP02-049");
    assert.deepEqual(sp.monster.under.map(x => x.num), ["BP01-001", "BP02-045"]);
    assert.deepEqual(so.monster.under.map(x => x.num), ["BP01-016"]);
    for (const view of [...sp.areas[2].underCards, ...sp.monster.under]) {
      assert.equal(view.name_zh, byId[view.num].name_zh);
      assert.equal(view.kind, byId[view.num].kind_zh);
      assert.equal(view.grade, byId[view.num].grade);
      assert.ok(view.image && (view.image.drive_url || view.image.official_url));
    }
    // No private-information leak: only the viewer's own hand and
    // monster deck contents are present.
    assert.equal(snap.players[viewer].hand.length, 1);
    assert.equal(snap.players[1 - viewer].hand, null);
    assert.equal(snap.players[1 - viewer].monsterDeck, null);
  }
});

test("ui 4: strategy stored stacks are grouped in both snapshots", () => {
  const { game, p, o } = setup();
  p.strategies[0] = { card: card("BP05-058"), placedTurn: 1,
    under: [[card("BP02-058"), card("SD05-003")], [card("BP02-058")]] };
  o.strategies[1] = { card: card("BP05-058"), placedTurn: 1,
    under: [[card("SD05-003")]] };

  for (const viewer of [0, 1]) {
    const snap = game.snapshotFor(viewer);
    const mine = snap.players[0].strategies[0];
    const theirs = snap.players[1].strategies[1];
    assert.equal(mine.num, "BP05-058");
    assert.equal(mine.under, 3);
    assert.deepEqual(mine.underStacks.map(st => st.map(x => x.num)),
      [["BP02-058", "SD05-003"], ["BP02-058"]]);
    assert.equal(theirs.under, 1);
    assert.deepEqual(theirs.underStacks.map(st => st.map(x => x.num)), [["SD05-003"]]);
    for (const view of mine.underStacks.flat()) {
      assert.equal(view.name_zh, byId[view.num].name_zh);
      assert.equal(view.kind, "交戰");
      assert.ok(view.image && (view.image.drive_url || view.image.official_url));
    }
  }
});

test("ui 5: unstacked field cards report empty under-card lists", () => {
  const { game, p } = setup();
  battle(p, 2, "BP02-058");
  p.strategies[0] = { card: card("BP05-058"), placedTurn: 1 };
  const snap = game.snapshotFor(1);
  assert.equal(snap.players[0].areas[1].under, 0);
  assert.deepEqual(snap.players[0].areas[1].underCards, []);
  assert.equal(snap.players[0].strategies[0].under, 0);
  assert.deepEqual(snap.players[0].strategies[0].underStacks, []);
  assert.equal(snap.players[0].areas[0], null);
});
