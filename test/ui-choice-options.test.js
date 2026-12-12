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
