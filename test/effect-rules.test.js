const assert = require("node:assert/strict");
const { test } = require("node:test");
const { Game } = require("../js/engine");

function fixture(effectRules, definitions = {}) {
  const main = Array.from({ length: 13 }, (_, i) => ({
    id: `TEST-${i}`, number: `TEST-${i}`, name_zh: `測試卡 ${i}`, kind: "交戦",
    color: "白", traits: [], grade: 1, counter_power: 0, advance_icon: i === 12 ? 2 : 1,
  }));
  Object.assign(main[10], { kind: "怪獣", traits: ["測試"], threat: 10000 });
  Object.assign(main[11], { kind: "戦略" });
  const monsters = Array.from({ length: 4 }, (_, i) => ({
    id: `TEST-M${i}`, number: `TEST-M${i}`, name_zh: `測試怪獸 ${i}`, kind: "怪獣",
    color: "白", traits: ["測試"], grade: i + 1, threat: 10000, advance_icon: 1,
  }));
  const deck = {
    id: "TEST", name_zh: "測試牌組",
    main_deck: Object.fromEntries(main.map((card, i) => [card.id, i === 12 ? 2 : 4])),
    monster_deck: Object.fromEntries(monsters.map(card => [card.id, 1])),
  };
  const cards = [...main, ...monsters];
  for (const entry of cards) {
    if (Object.hasOwn(definitions, entry.id)) {
      entry.text_jp = "測試說明";
      entry.effectDefinitions = JSON.parse(JSON.stringify(definitions[entry.id]));
    }
  }
  return new Game(cards, { decks: [deck] }, { effectRules });
}

function putInHand(player, id) {
  const held = player.hand.find(card => card.num === id);
  if (held) return held;
  const index = player.deck.findIndex(card => card.num === id);
  assert.notEqual(index, -1);
  const [card] = player.deck.splice(index, 1);
  player.hand.push(card);
  return card;
}

function arrangeDeckTop(game, player, ids) {
  const arranged = ids.map(id => game.removeFromHand(player, putInHand(player, id).uid));
  player.deck.unshift(...arranged);
  return arranged;
}

test("appearance effects check the event and use the existing card chooser before moving a card", async () => {
  const game = fixture({
    "TEST-0": [{
      trigger: "battle-appeared",
      when: ({ event }) => event.area === 3,
      choose: ({ game, owner, card }) => game.chooseCard(owner,
        owner.hand.filter(candidate => candidate.num === "TEST-1"), `為${card.def.name_zh}選擇一張牌`, true),
      resolve: ({ game, owner }, selected) => game.takeCard(owner.hand, owner.discard, selected),
    }],
  });
  const [owner] = game.start("TEST", "TEST", 0).players;
  await game.openingTurn;
  const target = putInHand(owner, "TEST-1");
  const requests = [];
  game.chooser = { choose: request => {
    requests.push(request);
    return { uid: target.uid };
  } };

  await game.playBattle(owner, putInHand(owner, "TEST-0").uid, 2);
  assert.equal(requests.length, 0);
  await game.playBattle(owner, putInHand(owner, "TEST-0").uid, 3);
  assert.equal(requests.length, 1);
  const [request] = requests;
  assert.equal(request.kind, "choose-card");
  assert.equal(request.player, owner.idx);
  assert.ok(request.hand.every(card => card.num === "TEST-1"));
  assert.ok(!owner.hand.includes(target));
  assert.ok(owner.discard.includes(target));
});

test("phase effects from both seats settle in turn-player order and use existing game actions", async () => {
  const trace = [];
  const game = fixture({
    "TEST-M0": [
      { trigger: "main-start", when: ({ owner, event }) => owner === event.player,
        resolve: ({ owner }) => trace.push(["main", owner.idx]) },
      { trigger: "repel-start", resolve: ({ game, owner }) => {
        trace.push(["repel", owner.idx]);
        game.gainRage(owner, 1);
      } },
      { trigger: "end-start", when: ({ owner, event }) => owner === event.player,
        resolve: ({ game, owner }) => {
          trace.push(["end", owner.monster.area]);
          game.drawCards(owner, 1);
        } },
    ],
  });
  const [opponent, first] = game.start("TEST", "TEST", 1).players;
  await game.openingTurn;
  const before = first.hand.length;
  await game.endMainPhase();
  assert.deepEqual(trace, [["main", 1], ["repel", 1], ["repel", 0], ["end", 1], ["main", 0]]);
  assert.equal(first.hand.length, before + 1);
  assert.equal(first.monster.rage, 1);
  assert.equal(opponent.monster.rage, 0);
});

test("placement effects see the strategy slot and the new monster already on the board", async () => {
  const seen = [];
  const game = fixture({
    "TEST-10": [{ trigger: "monster-appeared",
      resolve: ({ owner, card, event }) => seen.push([owner.monster.stack.at(-1) === card, event.area]) }],
    "TEST-11": [{ trigger: "strategy-placed",
      resolve: ({ owner, card, event }) => seen.push([owner.strategies[event.slot].card === card, event.slot]) }],
  });
  const [owner] = game.start("TEST", "TEST", 0).players;
  await game.openingTurn;
  await game.playStrategy(owner, putInHand(owner, "TEST-11").uid);
  await game.playMonster(owner, putInHand(owner, "TEST-10").uid);
  assert.deepEqual(seen, [[true, 0], [true, 1]]);
});

test("destruction and movement effects share the queue and settle after a multi-step action", async () => {
  const trace = [];
  const game = fixture({
    "TEST-0": [{ trigger: "battle-destroyed", label: "離場效果",
      resolve: ({ owner, card, event }) => trace.push([event.cause, event.area, owner.discard.includes(card)]) }],
    "TEST-M0": [{ trigger: "monster-advanced", label: "移動效果",
      resolve: ({ owner, event }) => trace.push([event.from, event.to, owner.monster.area]) }],
  });
  const [owner] = game.start("TEST", "TEST", 0).players;
  await game.openingTurn;
  await game.playBattle(owner, putInHand(owner, "TEST-0").uid, 2);
  assert.equal(await game.doAdvance(owner, putInHand(owner, "TEST-12").uid), true);
  assert.deepEqual(trace, [["crush", 2, true], [1, 2, 3], [2, 3, 3]]);
});

test("skipped and late choices do not apply state changes", { timeout: 1000 }, async () => {
  const game = fixture({
    "TEST-0": [{ trigger: "battle-appeared",
      choose: ({ game, owner }) => game.chooseCard(owner, owner.hand, "選擇一張測試手牌", true),
      resolve: ({ game, owner }, selected) => game.takeCard(owner.hand, owner.discard, selected) }],
  });
  const [owner] = game.start("TEST", "TEST", 0).players;
  await game.openingTurn;
  const target = putInHand(owner, "TEST-1");
  game.chooser = { choose: () => ({ skip: true }) };
  await game.playBattle(owner, putInHand(owner, "TEST-0").uid, 2);
  assert.deepEqual(owner.discard, []);

  let answer;
  const choiceOpened = new Promise(opened => {
    game.chooser = { choose: request => new Promise(resolve => { answer = resolve; opened(request); }) };
  });
  const playing = game.playBattle(owner, putInHand(owner, "TEST-0").uid, 3);
  assert.equal((await choiceOpened).kind, "choose-card");
  game.surrender(owner.idx);
  answer({ uid: target.uid });
  await playing;
  assert.ok(owner.hand.includes(target));
  assert.deepEqual(owner.discard, []);
});

test("an earlier ability can invalidate a later ability without prompting for an unusable choice", async () => {
  const game = fixture({
    "TEST-0": [
      { trigger: "battle-appeared", label: "移除來源",
        resolve: ({ game, owner, event }) => game.destroyBattle(owner, event.area) },
      { trigger: "battle-appeared", label: "來源在場才生效",
        canResolve: ({ owner, card, event }) => owner.areas[event.area]?.at(-1) === card,
        choose: ({ game, owner }) => game.chooseCard(owner, owner.hand, "選擇一張測試手牌"),
        resolve: ({ game, owner }, selected) => game.takeCard(owner.hand, owner.discard, selected) },
    ],
  });
  const [owner] = game.start("TEST", "TEST", 0).players;
  await game.openingTurn;
  const kinds = [];
  game.chooser = { choose: request => {
    kinds.push(request.kind);
    return request.options?.find(option => option.label === "移除來源");
  } };
  const source = putInHand(owner, "TEST-0");
  await game.playBattle(owner, source.uid, 3);
  assert.deepEqual(kinds, ["choose-option"]);
  assert.deepEqual(owner.discard, [source]);
});

test("invalid effect registration is rejected before opening the game", () => {
  assert.throws(() => fixture({ "TEST-0": [{ trigger: "unknown", resolve() {} }] }), /TEST-0/);
  assert.throws(() => fixture({ "TEST-0": [{ trigger: "main-start", choose: "invalid", resolve() {} }] }), /TEST-0/);
  assert.throws(() => fixture({ MISSING: [{ trigger: "main-start", resolve() {} }] }), /MISSING/);
});

test("structured data uses its conditions, target threshold, action sequence and exact numbers", async () => {
  const game = fixture(undefined, {
    "TEST-0": [{
      trigger: "battle-appeared",
      when: [
        { event: "area", range: { min: 3, max: 3 } },
        { player: "owner", metric: "rage", range: { min: 2 } },
      ],
      select: { kind: "hand-card", player: "owner", grade: { min: 1, max: 1 }, optional: true },
      actions: [{ kind: "discard-selected" }, { kind: "draw", player: "owner", count: 2 },
        { kind: "lose-rage", player: "owner", count: 1 }],
    }],
  });
  const [owner] = game.start("TEST", "TEST", 0).players;
  await game.openingTurn;
  const cost = putInHand(owner, "TEST-1");
  const requests = [];
  game.chooser = { choose: request => {
    requests.push(request);
    return { uid: cost.uid };
  } };
  await game.playBattle(owner, putInHand(owner, "TEST-0").uid, 3);
  assert.equal(requests.length, 0);
  game.gainRage(owner, 2);
  await game.playBattle(owner, putInHand(owner, "TEST-0").uid, 2);
  assert.equal(requests.length, 0);

  const source = putInHand(owner, "TEST-0");
  const topTwo = owner.deck.slice(0, 2);
  await game.playBattle(owner, source.uid, 3);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].player, 0);
  assert.ok(requests[0].hand.every(card => card.grade === 1));
  assert.deepEqual(owner.hand.slice(-2), topTwo);
  assert.ok(owner.discard.includes(cost));
  assert.equal(owner.monster.rage, 1);
});

test("a required selection uses the affected player's private hand", async () => {
  const game = fixture(undefined, {
    "TEST-11": [{ trigger: "strategy-placed", select: { kind: "hand-card", player: "opponent" },
      actions: [{ kind: "discard-selected" }, { kind: "gain-rage", player: "owner", count: 2 }] }],
  });
  const [owner, opponent] = game.start("TEST", "TEST", 0).players;
  await game.openingTurn;
  const cost = putInHand(opponent, "TEST-1");
  const requests = [];
  game.chooser = { choose: request => { requests.push(request); return { uid: cost.uid }; } };
  await game.playStrategy(owner, putInHand(owner, "TEST-11").uid);
  assert.deepEqual(requests.map(request => request.player), [1]);
  assert.deepEqual(opponent.discard, [cost]);
  assert.equal(owner.monster.rage, 2);
});

test("structured conditions can be rechecked after the player chooses", async () => {
  const game = fixture(undefined, {
    "TEST-11": [{ trigger: "strategy-placed",
      canResolve: [{ player: "owner", metric: "rage", range: { min: 2 } }],
      select: { kind: "hand-card", player: "owner" },
      actions: [{ kind: "discard-selected" }, { kind: "draw", player: "owner", count: 2 }] }],
  });
  const [owner] = game.start("TEST", "TEST", 0).players;
  await game.openingTurn;
  const cost = putInHand(owner, "TEST-1");
  game.gainRage(owner, 2);
  game.chooser = { choose() {
    game.lowerRage(owner, 1, owner);
    return { uid: cost.uid };
  } };
  const source = putInHand(owner, "TEST-11");
  const deckCount = owner.deck.length;
  await game.playStrategy(owner, source.uid);
  assert.equal(owner.monster.rage, 1);
  assert.ok(owner.hand.includes(cost));
  assert.equal(owner.deck.length, deckCount);
});

test("an area selection cannot affect a replacement that enters the selected area during the choice", async () => {
  const game = fixture(undefined, {
    "TEST-11": [{ trigger: "strategy-placed", select: { kind: "battle-area", player: "opponent", grade: { max: 1 } },
      actions: [{ kind: "destroy-selected" }, { kind: "gain-rage", player: "owner", count: 3 }] }],
  });
  const [owner, opponent] = game.start("TEST", "TEST", 0).players;
  await game.openingTurn;
  const original = putInHand(opponent, "TEST-1");
  game.removeFromHand(opponent, original.uid);
  game.placeBattle(opponent, original, 2);
  const replacement = putInHand(opponent, "TEST-2");
  const requests = [];
  game.chooser = { choose(request) {
    requests.push(request);
    game.removeFromHand(opponent, replacement.uid);
    game.placeBattle(opponent, replacement, 2);
    return { area: 2 };
  } };
  await game.playStrategy(owner, putInHand(owner, "TEST-11").uid);
  assert.deepEqual(requests.map(request => request.options.map(option => option.area)), [[2]]);
  assert.deepEqual(opponent.areas[2], [replacement]);
  assert.deepEqual(opponent.discard, [original]);
  assert.equal(owner.monster.rage, 0);

  game.chooser = { choose: () => ({ area: 2 }) };
  await game.playStrategy(owner, putInHand(owner, "TEST-11").uid);
  assert.equal(opponent.areas[2], null);
  assert.deepEqual(opponent.discard, [original, replacement]);
  assert.equal(owner.monster.rage, 3);
});

test("malformed data identifies the card and invalid field without disabling unrelated decks", () => {
  const game = fixture(undefined, {
    "TEST-0": [{ trigger: "main-start", actions: [{ kind: "draw", player: "owner", count: 1, typo: true }] }],
  });
  assert.throws(() => game.start("TEST", "TEST", 0), /TEST-0.*effectDefinitions\[0\]\.actions\[0\]\.typo/);
  const original = game.decks.decks[0];
  const alternate = { ...original, id: "ALT", main_deck: { ...original.main_deck, "TEST-12": 4, ALT: 2 } };
  delete alternate.main_deck["TEST-0"];
  game.cards.ALT = { ...game.cards["TEST-1"], id: "ALT", number: "ALT" };
  game.decks.decks.push(alternate);
  assert.doesNotThrow(() => game.start("ALT", "ALT", 0));
});

test("structured effects search by card attributes and resolve later actions after the search", async () => {
  const game = fixture(undefined, {
    "TEST-11": [{ trigger: "strategy-placed", actions: [
      { kind: "search-deck", player: "owner", filter: { kind: "怪獣", trait: "測試", grade: { max: 1 } } },
      { kind: "gain-rage", player: "owner", count: 2 },
    ] }],
  });
  const [owner] = game.start("TEST", "TEST", 0).players;
  await game.openingTurn;
  const moved = putInHand(owner, "TEST-10");
  game.takeCard(owner.hand, owner.deck, moved);
  const source = putInHand(owner, "TEST-11");
  const requests = [];
  game.chooser = { choose(request) {
    requests.push({ cards: request.hand.map(card => card.num), rage: owner.monster.rage });
    return { uid: moved.uid };
  } };
  await game.playStrategy(owner, source.uid);
  assert.equal(requests.length, 1);
  assert.ok(requests[0].cards.length);
  assert.ok(requests[0].cards.every(id => id === "TEST-10"));
  assert.equal(requests[0].rage, 0);
  assert.ok(owner.hand.includes(moved));
  assert.ok(!owner.deck.includes(moved));
  assert.equal(owner.monster.rage, 2);
});

test("revealing a bounded number of cards applies the specified remainder rule", async t => {
  for (const remainder of ["keep", "discard", "shuffle"]) await t.test(remainder, async () => {
    const game = fixture(undefined, {
      "TEST-11": [{ trigger: "strategy-placed", actions: [
        { kind: "reveal-top", player: "owner", count: 2, filter: { kind: "怪獣" }, remainder },
      ] }],
    });
    const [owner] = game.start("TEST", "TEST", 0).players;
    await game.openingTurn;
    const source = putInHand(owner, "TEST-11");
    const [remainderCard, pickedCard, hiddenCard] = arrangeDeckTop(game, owner, ["TEST-1", "TEST-10", "TEST-8"]);
    const deckBefore = owner.deck.slice();
    const requests = [];
    game.chooser = { choose(request) { requests.push(request); return { uid: pickedCard.uid }; } };
    await game.playStrategy(owner, source.uid);

    assert.deepEqual(requests.map(request => request.hand.map(card => card.uid)), [[pickedCard.uid]]);
    const revealed = game.log.find(line => line.includes("公開牌庫頂"));
    assert.ok(revealed.includes(pickedCard.num) && revealed.includes(remainderCard.num));
    assert.ok(!revealed.includes(hiddenCard.num));
    assert.ok(owner.hand.includes(pickedCard));
    if (remainder === "keep") assert.deepEqual(owner.deck.slice(0, 2), [remainderCard, hiddenCard]);
    if (remainder === "discard") {
      assert.deepEqual(owner.discard, [remainderCard]);
      assert.equal(owner.deck[0], hiddenCard);
    }
    if (remainder === "shuffle") {
      assert.deepEqual(new Set(owner.deck), new Set(deckBefore.filter(card => card !== pickedCard)));
      assert.equal(owner.deck.length, deckBefore.length - 1);
    }
  });
});

test("milling and recovery share the same discard pile and recover only a filtered card", async () => {
  const game = fixture(undefined, {
    "TEST-11": [{ trigger: "strategy-placed", actions: [
      { kind: "mill", player: "opponent", count: 2 },
      { kind: "recover-discard", player: "opponent", filter: { trait: "測試" }, optional: false },
    ] }],
  });
  const [owner, opponent] = game.start("TEST", "TEST", 0).players;
  await game.openingTurn;
  const [keepDiscarded, recover, untouched] = arrangeDeckTop(game, opponent, ["TEST-1", "TEST-10", "TEST-8"]);
  const requests = [];
  game.chooser = { choose(request) { requests.push(request); return { uid: recover.uid }; } };
  await game.playStrategy(owner, putInHand(owner, "TEST-11").uid);
  assert.deepEqual(requests.map(request => [request.player, request.skippable, request.hand.map(card => card.uid)]),
    [[opponent.idx, false, [recover.uid]]]);
  assert.deepEqual(opponent.discard, [keepDiscarded]);
  assert.ok(opponent.hand.includes(recover));
  assert.equal(opponent.deck[0], untouched);
});

test("a pending deck search makes no changes when the match ends", { timeout: 1000 }, async () => {
  const game = fixture(undefined, {
    "TEST-11": [{ trigger: "strategy-placed", actions: [
      { kind: "search-deck", player: "owner" }, { kind: "gain-rage", player: "owner", count: 2 },
    ] }],
  });
  const [owner] = game.start("TEST", "TEST", 0).players;
  await game.openingTurn;
  const source = putInHand(owner, "TEST-11");
  const initialDeck = owner.deck.slice();
  const initialHand = owner.hand.filter(card => card !== source);
  let respond;
  const prompted = new Promise(resolve => {
    game.chooser = { choose: () => new Promise(finish => { respond = finish; resolve(); }) };
  });
  const placing = game.playStrategy(owner, source.uid);
  await prompted;
  game.surrender(owner.idx);
  respond({ uid: initialDeck[0].uid });
  await placing;
  assert.deepEqual(owner.hand, initialHand);
  assert.deepEqual(owner.deck, initialDeck);
  assert.equal(owner.monster.rage, 0);
});
