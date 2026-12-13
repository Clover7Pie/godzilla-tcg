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

// v0.9.12 hover placement geometry: the popup must not cover the
// modal option rows (or the hovered element on a normal page). The
// pure geometry functions are extracted from js/app.js between the
// hover-placement markers so the shipped code itself is tested.
const fs = require("node:fs");
const path = require("node:path");
const appSrc = fs.readFileSync(path.join(__dirname, "..", "js", "app.js"), "utf8");
const geoSrc = appSrc.slice(appSrc.indexOf("// hover-placement:start"),
  appSrc.indexOf("// hover-placement:end"));
const { hoverAvoidCaps, hoverPlacement, hoverRectOverlap } =
  new Function(geoSrc + "; return { hoverAvoidCaps, hoverPlacement, hoverRectOverlap };")();
function rect(left, top, width, height) {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

test("ui 6: choice-modal rows - popup sits beside the modal, never over the options", () => {
  // Screenshot geometry: 1366x768, centred 820px modal, rows full width.
  const vw = 1366, vh = 768;
  const modal = rect(273, 40, 820, 688);
  const caps = hoverAvoidCaps(vw, vh, modal);
  assert.equal(caps.mode, "side");
  assert.ok(caps.maxW <= 273 - 20, `cap ${caps.maxW} fits beside modal`);
  // Landscape strategy popup at the capped width (was 40vw = 546px,
  // which fit on neither side and clamped back over the list).
  const w = Math.floor(caps.maxW), h = Math.round((w - 14) * 63 / 88) + 60;
  let prevSide = null, first = null;
  for (const rowTop of [120, 300, 480, 620]) { // first .. last option row
    const row = rect(291, rowTop, 784, 64);
    const placed = hoverPlacement(vw, vh, row, modal, w, h,
      { modal: true, prevSide });
    assert.equal(placed.overlapAvoid, 0, `row@${rowTop} modal overlap`);
    assert.equal(placed.overlapAnchor, 0, `row@${rowTop} row overlap`);
    assert.ok(placed.left + w <= modal.left - 12 || placed.left >= modal.right + 12);
    if (first) { // stable: same side and same position for every row
      assert.equal(placed.side, first.side);
      assert.equal(placed.left, first.left);
      assert.equal(placed.top, first.top);
    } else first = placed;
    prevSide = placed.side;
  }
});

test("ui 7: modal side choice follows the roomier side and sticks to it", () => {
  const vw = 1600, vh = 900;
  const modalLeft = rect(60, 60, 820, 700);   // more room on the right
  const rowL = rect(78, 600, 784, 64);
  const capsL = hoverAvoidCaps(vw, vh, modalLeft);
  const placedL = hoverPlacement(vw, vh, rowL, modalLeft,
    Math.floor(capsL.maxW), 500, { modal: true });
  assert.equal(placedL.side, "right");
  assert.equal(placedL.overlapAvoid, 0);
  const modalRight = rect(720, 60, 820, 700); // more room on the left
  const rowR = rect(738, 600, 784, 64);
  const capsR = hoverAvoidCaps(vw, vh, modalRight);
  const placedR = hoverPlacement(vw, vh, rowR, modalRight,
    Math.floor(capsR.maxW), 500, { modal: true });
  assert.equal(placedR.side, "left");
  assert.equal(placedR.overlapAvoid, 0);
  // Portrait popup taller than the modal still fits beside it.
  const tall = hoverPlacement(vw, vh, rowL, modalLeft, 400, 860, { modal: true });
  assert.equal(tall.overlapAvoid, 0);
  assert.ok(tall.top >= 8 && tall.top + 860 <= vh - 8);
});

test("ui 8: narrow viewport - shrink beside modal, else minimise overlap", () => {
  // 800px window, 94%-wide modal: ~4px each side, modal 92vh tall.
  const modal = rect(24, 24, 752, 552);
  const caps = hoverAvoidCaps(800, 600, modal);
  assert.equal(caps.mode, "fallback");
  assert.ok(caps.maxW >= 240); // readable minimum, overlap minimised
  const row = rect(42, 60, 716, 64); // hovered row near the top
  const placed = hoverPlacement(800, 600, row, modal, 240, 380, { modal: true });
  assert.equal(placed.overlapAnchor, 0); // never covers the hovered row
  const centred = { left: 280, top: 110, width: 240, height: 380 };
  assert.ok(placed.overlapAvoid < hoverRectOverlap(centred, modal));
  // A short modal in a narrow window leaves room above/below instead.
  const shortModal = rect(24, 200, 752, 200);
  const caps2 = hoverAvoidCaps(800, 600, shortModal);
  assert.equal(caps2.mode, "vertical");
  assert.ok(caps2.maxH <= 200 - 20);
  const placed2 = hoverPlacement(800, 600, rect(42, 260, 716, 64),
    shortModal, 300, Math.floor(caps2.maxH), { modal: true });
  assert.equal(placed2.overlapAvoid, 0);
});

test("ui 9: normal page and battle follow - popup never covers the anchor", () => {
  const vw = 1366, vh = 768;
  // Card-list tile near the centre; adjacent tile keeps the same side.
  let prevSide = null;
  for (const tileLeft of [500, 690]) {
    const tile = rect(tileLeft, 200, 180, 250);
    const caps = hoverAvoidCaps(vw, vh, tile, prevSide);
    const w = Math.min(528, Math.floor(caps.maxW));
    const placed = hoverPlacement(vw, vh, tile, tile, w, 700, { prevSide });
    assert.equal(placed.overlapAnchor, 0);
    if (prevSide) assert.equal(placed.side, prevSide);
    prevSide = placed.side;
  }
  // Battle hover following the mouse over a field card.
  const card = rect(600, 300, 110, 154);
  const capsB = hoverAvoidCaps(vw, vh, card);
  const placedB = hoverPlacement(vw, vh, card, card,
    Math.min(546, Math.floor(capsB.maxW)), 460,
    { follow: true, point: { x: 655, y: 377 } });
  assert.equal(placedB.overlapAnchor, 0);
  // Deck-panel row at the right edge: popup goes to its left.
  const row = rect(1050, 150, 300, 44);
  const placedR = hoverPlacement(vw, vh, row, row, 500, 700, {});
  assert.equal(placedR.side, "left");
  assert.equal(placedR.overlapAnchor, 0);
  // Hover layer must not intercept clicks (CSS contract).
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(html, /#hoverPreview \{[^}]*pointer-events:none/);
});

// v0.9.13 stack chip restyle: vertical "疊X" at the card's top-right
// for battle / monster / strategy stored cards (strategy shows the
// stored total). The shipped stackChipHtml is extracted and run; the
// CSS placement is checked as a contract like ui 9.
test("ui 10: stack chips show vertical 疊X, descriptive aria-label kept", () => {
  const start = appSrc.indexOf("function stackChipHtml");
  const end = appSrc.indexOf("function renderSide", start);
  assert.ok(start >= 0 && end > start);
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const stackChipHtml = new Function("esc",
    appSrc.slice(start, end) + "; return stackChipHtml;")(esc);
  const battle = stackChipHtml("battle", true, 3, 1, "下方 1 張", "battle-stack-chip");
  assert.match(battle, /data-stack='battle:me:3'/);
  assert.match(battle, /aria-label='查看整疊卡片（下方 1 張）'>疊1<\/button>/);
  const monster = stackChipHtml("monster", false, 0, 12, "下方 12 張", "monster-stack-chip");
  assert.match(monster, /data-stack='monster:opp:0'/);
  assert.match(monster, />疊12<\/button>/);
  // Strategy chip count is the stored total, not the number of stacks.
  const strategy = stackChipHtml("strategy", true, 1, 5,
    "下方 2 疊 · 5 張", "strategy-stack-chip");
  assert.match(strategy, /aria-label='查看整疊卡片（下方 2 疊 · 5 張）'>疊5<\/button>/);
  // Call sites pass under-card / stored-total counts, and the monster
  // summary link keeps the descriptive "下方 N 張" text.
  assert.match(appSrc, /stackChipHtml\("battle", isMe, area, cell\.underCards\.length/);
  assert.match(appSrc, /stackChipHtml\("monster", isMe, 0, m\.under\.length/);
  assert.match(appSrc, /stackChipHtml\("strategy", isMe, i, storedCount/);
  assert.match(appSrc, /class='stack-link'[^>]*>下方 " \+ m\.under\.length \+ " 張<\/button>/);
  // CSS: top-right, vertical upright text; shared-area battle chip
  // shifts left of the monster and below the grade circle.
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(html, /\.stack-chip \{[^}]*top:2px; right:2px; writing-mode:vertical-rl; text-orientation:upright;/);
  assert.match(html, /\.battle-stack-chip\.shared-area \{[^}]*right:calc\(56% \+ 3px\);/);
  assert.doesNotMatch(html, /\.battle-stack-chip \{[^}]*bottom:/);
});

// v0.9.14 cross-placed threat labels: enemy threat (yellow/black) above
// my repel-total badge, my threat (grade-I monster colour/white) below
// the enemy badge. Labels live on the battlefield layer so text stays
// upright despite the opponent mat's 180deg rotation; values come from
// the snapshot's effective monster.threat with thousands separators.
test("ui 11: threat labels cross-placed next to repel badges", () => {
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  // Markup: enemy label + ally label inside the battlefield, after mats.
  assert.match(html, /<div class="threat-label enemy" id="oppThreatLabel"><\/div>/);
  assert.match(html, /<div class="threat-label ally" id="myThreatLabel"><\/div>/);
  // CSS contract: responsive sizing, no click interception;
  // enemy label right-aligned above the ally badge (bottom:47%+4px of
  // the battlefield = just above the centre-line badge), ally label
  // left-aligned below the enemy badge (top:47%+4px).
  assert.match(html, /\.threat-label \{[^}]*font-size:clamp\(11px,3\.8cqw,32px\);[^}]*pointer-events:none; \}/);
  assert.match(html, /\.threat-label\.enemy \{ right:1\.5%; bottom:calc\(47% \+ 4px\); background:#ffde00; color:#14100f; \}/);
  assert.match(html, /\.threat-label\.ally \{ left:1\.5%; top:calc\(47% \+ 4px\); color:#fff;/);
  assert.match(html, /\.battlefield \{ position:relative;/);
  // No rotation on the labels themselves (upright on the enemy side).
  assert.doesNotMatch(html, /\.threat-label[^{]*\{[^}]*transform:rotate/);
  // Each pair sits outside its label, towards the centre of the field.
  assert.match(html, /\.threat-label\.ally \.threat-marks \{ left:calc\(100% \+/);
  assert.match(html, /\.threat-label\.enemy \.threat-marks \{ right:calc\(100% \+/);
  assert.match(html, /\.threat-marks \.number-mark \{[^}]*position:static;[^}]*transform:none;/);
  // Snapshot carries effective threat for both players (public info).
  const { game } = setup();
  const snap = game.snapshot(0);
  for (const p of snap.players) assert.equal(typeof p.monster.threat, "number");
});

// v0.9.15 resolution-order rows carry their source card: the screenshot
// case (area 5 Dorat counterattack vs King Ghidorah (1991) advance)
// queued through the real destroy/advance paths, not hand-queued labels.
test("ui 12: counterattack and advance order options carry card identity", async () => {
  const { game, p, o, seen } = setup();
  p.monster.stack = [card("BP02-047")]; // 王者基多拉（1991）advance_mill1
  p.monster.area = 1;
  battle(p, 5, "BP02-058"); // 多拉特 counterattack_return_kg
  game.advanceMonster(p, 1);
  game.destroyBattle(p, 5, o, "effect");
  await game.resolveAbilities();
  const req = seen.find(r => r.kind === "choose-option" &&
    r.prompt === "選擇先結算的卡片效果");
  assert.ok(req, "order choice was offered");
  assert.deepEqual(req.options.map(x => x.label),
    ["「王者基多拉（1991）」前進", "區域 5「多拉特」【逆襲】"]);
  assert.deepEqual(req.options.map(x => x.num), ["BP02-047", "BP02-058"]);
  for (const option of req.options) {
    assert.equal(option.name_zh, byId[option.num].name_zh);
    assert.ok(option.image && (option.image.drive_url || option.image.official_url));
  }
  // Frontend renders these rows through the thumbnail/hover path.
  assert.match(appSrc, /req\.kind === "choose-option"\) \{\s*req\.options\.forEach\(function \(o\) \{\s*button\(o\.label, function \(\) \{ finish\(\{ id: o\.id \}\); \}, choiceCardInfo\(o\)\);/);

  // Old-format entries (no source, or a bare number string) still queue
  // and resolve: text-only row stays selectable, number backfills
  // name/image from the card table.
  const legacy = setup();
  const order = [];
  legacy.game.queueAbility(legacy.p, "舊格式文字列", () => order.push("text"));
  legacy.game.queueAbility(legacy.p, "舊格式卡號", () => order.push("num"), "BP02-045");
  await legacy.game.resolveAbilities();
  const legacyReq = legacy.seen.find(r => r.kind === "choose-option");
  assert.equal(legacyReq.options[0].num, null);
  assert.equal(legacyReq.options[0].image, null);
  assert.equal(legacyReq.options[1].num, "BP02-045");
  assert.equal(legacyReq.options[1].name_zh, byId["BP02-045"].name_zh);
  assert.ok(legacyReq.options[1].image);
  assert.deepEqual(order, ["text", "num"]);
});

// v0.9.16 prompt source card: the choice request itself carries
// num/name_zh/image so the frontend shows a thumbnail + hover preview
// before the prompt text (screenshot: 【逆襲】recover a King Ghidorah
// monster card from the discard, options had thumbnails but the prompt
// did not). Covers an engine counterattack (choose-card), a DSL
// battle-appeared discard (choose-card via effect-definitions), and an
// engine monster-appeared destroy choice (destroy-targets). The
// resolution-order prompt has no single source and stays plain text.
test("ui 13: choice prompts carry their source card", async () => {
  const assertSource = (req, num) => {
    assert.ok(req, "request was offered");
    assert.equal(req.num, num);
    assert.equal(req.name_zh, byId[num].name_zh);
    assert.ok(req.image && (req.image.drive_url || req.image.official_url));
  };

  // Screenshot case: Dorat destroyed -> 【逆襲】choose a King Ghidorah
  // monster card in the discard to return to hand.
  const s1 = setup();
  battle(s1.p, 5, "BP02-058"); // 多拉特 counterattack_return_kg
  s1.p.discard = [card("BP02-047")]; // 王者基多拉（1991）
  s1.game.destroyBattle(s1.p, 5, s1.o, "effect");
  await s1.game.resolveAbilities();
  assertSource(s1.seen.find(r => r.prompt ===
    "【逆襲】選擇要從棄牌區返回手牌的《王者基多拉》怪獸卡"), "BP02-058");

  // DSL path: BP01-055 battle-appeared draws, then discards a hand card
  // through effect-definitions chooseCard.
  const s2 = setup();
  const battra = battle(s2.p, 3, "BP01-055");
  s2.p.deck = [card("BP02-058"), card("BP02-058")];
  s2.p.hand = [card("SD05-003")];
  s2.game.queueBattleAppear(s2.p, battra, false, "hand");
  await s2.game.resolveAbilities();
  assertSource(s2.seen.find(r => r.kind === "choose-card" &&
    /選擇要捨棄的手牌/.test(r.prompt)), "BP01-055");

  // Engine destroy-targets: SD01-006 monster-appeared destroys a
  // grade<=4 opponent battle card.
  const s3 = setup();
  s3.p.monster.stack = [card("SD01-006")];
  battle(s3.o, 4, "BP02-058");
  s3.game.queueMonsterAppear(s3.p, s3.p.monster.stack[0], "hand");
  await s3.game.resolveAbilities();
  assertSource(s3.seen.find(r => r.kind === "destroy-targets"), "SD01-006");

  // Resolution order: multiple sources, prompt itself stays plain text
  // (num null) while each option row keeps its own card.
  const s4 = setup();
  s4.game.queueAbility(s4.p, "效果甲", () => {}, "BP02-045");
  s4.game.queueAbility(s4.p, "效果乙", () => {}, "BP02-049");
  await s4.game.resolveAbilities();
  const orderReq = s4.seen.find(r => r.prompt === "選擇先結算的卡片效果");
  assert.ok(orderReq);
  assert.equal(orderReq.num, null);
  assert.deepEqual(orderReq.options.map(x => x.num), ["BP02-045", "BP02-049"]);

  // Frontend: prompt thumbnail rendered before the prompt text and
  // bound to the existing hover preview; no source -> plain <p>.
  assert.match(appSrc, /var promptInfo = choiceCardInfo\(req\);/);
  assert.match(appSrc, /<div class='choice-prompt'><span class='choice-thumb/);
  assert.match(appSrc, /bindCardHover\(modal\.querySelector\("\.choice-prompt \.choice-thumb"\),\s*promptInfo\.num, promptInfo\.image\)/);
});

// v0.9.17: monster grade text (I/II/III/IV) is gold-to-red gradient
// everywhere it is displayed; battle/strategy grades stay plain
// numerals. The helpers are extracted from app.js and exercised
// directly, and every display site is checked for wiring.
test("ui 14: monster grades render as gradient roman numerals", () => {
  const start = appSrc.indexOf("function isMonsterKind");
  const end = appSrc.indexOf("function imgUrl", start);
  assert.ok(start > 0 && end > start);
  const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;")
    .replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const helpers = new Function("MONSTER_GRADES", "esc",
    appSrc.slice(start, end) +
    "; return { isMonsterKind, monsterGradeTextHtml, gradeTextHtml," +
    " cardGradeTextHtml, highlightMonsterGrades };")(
    [null, "I", "II", "III", "IV"], esc);
  const grad = r => `<span class='monster-grade-text'>${r}</span>`;

  // Both kind spellings (card list Japanese, snapshot Chinese).
  assert.equal(helpers.cardGradeTextHtml({ kind: "怪獣", grade: 3 }), grad("III"));
  assert.equal(helpers.cardGradeTextHtml({ kind: "怪獸", grade: 1 }), grad("I"));
  assert.equal(helpers.cardGradeTextHtml({ kind_zh: "怪獸", grade: 4 }), grad("IV"));
  assert.equal(helpers.monsterGradeTextHtml(2), grad("II"));
  // Battle/strategy grades are untouched, including grade 23 and null.
  assert.equal(helpers.cardGradeTextHtml({ kind: "交戦", grade: 5 }), "5");
  assert.equal(helpers.cardGradeTextHtml({ kind: "戰略", grade: 23 }), "23");
  assert.equal(helpers.cardGradeTextHtml({ kind: "怒り", grade: null }), "無");
  assert.equal(helpers.gradeTextHtml("交戰", 4), "4");

  // Prose highlighting: unambiguous monster grades only.
  assert.equal(helpers.highlightMonsterGrades("選擇等級Ⅲ怪獸卡"),
    "選擇等級" + grad("III") + "怪獸卡");
  assert.equal(helpers.highlightMonsterGrades("怪獸等級 2"),
    "怪獸等級 " + grad("II"));
  assert.equal(helpers.highlightMonsterGrades("無法叫出等級 3 的怪獸"),
    "無法叫出等級 " + grad("III") + " 的怪獸");
  assert.equal(helpers.highlightMonsterGrades("破壞等級 5 以下的交戰卡"),
    "破壞等級 5 以下的交戰卡");
  assert.equal(helpers.highlightMonsterGrades("<等級Ⅰ>"),
    "&lt;等級" + grad("I") + "&gt;");

  // Display-site wiring: deck rows, empty monster slots, card tiles,
  // card modal, choice rows, discard/monster-deck lists, stack rows,
  // summary and both grade circles (inner span, circle
  // background kept).
  for (const pattern of [
    /deckRowHtml[\s\S]*?cardGradeTextHtml\(c\)/,
    /deckrow empty\\">等級 " \+ monsterGradeTextHtml\(g\)/,
    /c\.grade != null \? " · 等級 " \+ cardGradeTextHtml\(c\)/,
    /等級：<b>" \+ cardGradeTextHtml\(c\)/,
    /gradeTextHtml\(info\.isMonster \? "怪獸" : info\.kind, info\.grade, info\.printedGrade\)/,
    /monsterGradeTextHtml\(monsterGrade, m\.top\.grade\)/,
    /monsterGradeMark\(m\.top\)/,
    /monsterGradeMark\(c, "hand-grade-mark"\)/,
    /highlightMonsterGrades\(part\)/,
  ]) assert.match(appSrc, pattern);
  // Same row markup at 5 sites: deck rows, card tiles, discard list,
  // monster-deck list, stack rows.
  assert.equal((appSrc.match(/" · 等級 " \+ cardGradeTextHtml\(c\)/g) || []).length, 5);

  // CSS contract: gold-to-red gradient clipped to the text, readable
  // stroke/shadow; the old plain-white monster mark is gone.
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(html, /\.monster-grade-text \{ background-image:linear-gradient\(180deg,#fff3b0[^}]*#e60012 100%\); -webkit-text-stroke:/);
  assert.match(html, /\.value-up \{ background-image:linear-gradient\(180deg,#fff 32%,#ff2538 72%\)/);
  assert.match(html, /\.value-down \{ background-image:linear-gradient\(180deg,#fff 32%,#00d66b 72%\)/);
  // A text shadow inherited from the field circle paints over the gradient.
  assert.match(html, /\.monster-grade-text, \.value-up, \.value-down\s*\{[^}]*background-clip:text;[^}]*text-shadow:none; filter:drop-shadow/);
  assert.doesNotMatch(html, /\.monster-grade-mark \{ color:#fff; \}/);
  assert.match(html, /id="siteTitle"[^\n]*v0\.9\.24/);
});

// Run the app's actual rendering code against lightweight DOM stand-ins.
function battleUI(snap) {
  const labels = { myThreatLabel: { style: {} }, oppThreatLabel: { style: {} }, myHand: {}, handTitle: {} };
  const ui = new Function("$", "byId", "byNum", "pending", "snap", "myIdx", "bindCardHover",
    appSrc.match(/var MONSTER_GRADES = .+;/)[0] +
    appSrc.match(/var monsterMarkColors = .+;/)[0] +
    appSrc.slice(appSrc.indexOf("function esc("), appSrc.indexOf("function toast(")) +
    appSrc.slice(appSrc.indexOf("function choiceCardInfo("), appSrc.indexOf("function humanChoose(")) +
    appSrc.slice(appSrc.indexOf("function monsterMarkBackground("), appSrc.indexOf("function renderLog(")) +
    "; return { renderSide, renderHand, choiceCardInfo, fillChoiceButton, statHtml, statText, detailStatHtml };")(
    id => labels[id], byId, {}, null, snap, 0, () => {});
  return { ...ui, labels };
}

// v0.9.19: compare the rendered label with the actual marks on the mat.
test("ui 15: both threat labels repeat the current monster's grade and area marks", () => {
  const { labels, renderSide } = battleUI();
  const { game } = setup();
  const [me, opp] = game.snapshotFor(0).players;
  const mat = { querySelectorAll: () => [] };
  function check(player, isMe, grade, area, threat) {
    renderSide({}, mat, player, isMe);
    const label = isMe ? labels.myThreatLabel : labels.oppThreatLabel;
    assert.equal(label.innerHTML.split("<span class='threat-marks'")[0], "威脅度：" + threat);
    const gradeMark = mat.innerHTML.match(/<span class='number-mark field-grade-mark monster-grade-mark'[^>]*><span class='monster-grade-text'>([IV]+)<\/span><\/span>/);
    const areaMark = mat.innerHTML.match(/<span class='number-mark monster-area-mark (ally|enemy)-mark'[^>]*>(\d+)<\/span>/);
    assert.equal(gradeMark[1], grade);
    assert.equal(areaMark[1], isMe ? "ally" : "enemy");
    assert.equal(areaMark[2], String(area));
    assert.ok(label.innerHTML.includes(gradeMark[0] + areaMark[0]));
    assert.equal(label.innerHTML.match(/number-mark/g).length, 2);
  }
  me.grade1Color_zh = "紅";
  Object.assign(me.monster, { area: 2, threat: 16500 });
  Object.assign(me.monster.top, { grade: 2, color_zh: "藍/綠", threat: 0 });
  check(me, true, "II", 2, "<span class='value-up'>16,500</span>");
  assert.equal(labels.myThreatLabel.style.background, "#bd1930");
  assert.match(labels.myThreatLabel.innerHTML, /linear-gradient\(90deg, #195c9c .+#137145/);
  Object.assign(opp.monster, { area: 8, threat: 0 });
  Object.assign(opp.monster.top, { grade: 4, threat: 20000 });
  check(opp, false, "IV", 8, "<span class='value-down'>0</span>");
  assert.equal(labels.oppThreatLabel.style.background, undefined);
  // A new monster and area must replace the old pair without accumulating marks.
  Object.assign(me.monster, { area: 5, threat: undefined });
  Object.assign(me.monster.top, { grade: 3, color_zh: "綠", threat: 12000 });
  check(me, true, "III", 5, "12,000");
  assert.match(labels.oppThreatLabel.innerHTML, /威脅度：<span class='value-down'>0</);
});

test("ui 16: field and choice values follow printed stats and reset when effects end", async () => {
  const { game, p, o, seen } = setup();
  Object.assign(p.monster, { stack: [card("BP02-021")], area: 3, rage: 1 });
  o.monster.stack = [card("BP03-025")];
  battle(p, 4, "BP01-024"); // grade 6 -> 5, so the adjacent monster grants +3000 CP
  game.state.current = o.idx;
  const snap = game.snapshotFor(0);
  const { renderSide, labels, fillChoiceButton, choiceCardInfo } = battleUI(snap);
  const summary = {}, mat = { querySelectorAll: () => [] }, button = {};
  renderSide(summary, mat, snap.players[0], true);
  assert.match(mat.innerHTML, /field-grade-mark'[^>]*><span class='value-down'>5</);
  assert.match(mat.innerHTML, /stat-bar ally'[^>]*><span class='value-up'>5000</);
  assert.match(mat.innerHTML, /monster-stat'[^>]*><span class='value-up'>30000</);
  assert.match(summary.innerHTML, /威脅 <b><span class='value-up'>30000</);
  assert.match(labels.myThreatLabel.innerHTML, /威脅度：<span class='value-up'>30,000</);
  assert.match(mat.innerHTML, /合計擊退力：[\d,]+<\/div>/);
  await game.chooseArea(o, [4], "選擇區域", false, false, p);
  fillChoiceButton(button, "選擇", choiceCardInfo(seen[0].options[0]));
  assert.match(button.innerHTML, /等級 <span class='value-down'>5</);

  game.state.current = p.idx;
  p.monster.rage = 0;
  renderSide(summary, mat, game.snapshotFor(0).players[0], true);
  assert.doesNotMatch(mat.innerHTML + summary.innerHTML + labels.myThreatLabel.innerHTML, /value-(up|down)/);
  Object.assign(o.monster, { stack: [card("BP05-010")], area: 6 });
  renderSide(summary, mat, game.snapshotFor(0).players[1], false);
  assert.match(mat.innerHTML, /stat-bar enemy monster-stat'><span class='value-down'>20000</);
  assert.match(labels.oppThreatLabel.innerHTML, /威脅度：<span class='value-down'>20,000</);
});

test("ui 17: hand circles and choices agree without changing other copies", () => {
  const { game, p, o } = setup();
  o.strategies[0] = { card: card("BP05-065") }; // +1 to battle grades in hand
  p.monster.area = 5;
  o.monster.area = 1;
  p.hand = [card("BP02-011"), card("BP05-055")]; // strategy grade 8 -> 6
  const snap = game.snapshotFor(0);
  const { renderHand, labels, choiceCardInfo, fillChoiceButton } = battleUI(snap);
  const me = snap.players[0];
  renderHand(me);
  assert.match(labels.myHand.innerHTML, /hand-grade-mark enemy-mark'[^>]*><span class='value-up'>4<\/span>/);
  assert.match(labels.myHand.innerHTML, /hand-grade-mark ally-mark'[^>]*><span class='value-down'>6<\/span>/);
  const button = {};
  fillChoiceButton(button, "手牌", choiceCardInfo({ num: "BP02-011", uid: p.hand[0].uid, grade: 3 }));
  assert.match(button.innerHTML, /等級 <span class='value-up'>4</);
  fillChoiceButton(button, "同卡號的其他卡", choiceCardInfo({ num: "BP02-011", uid: "other", grade: 3 }));
  assert.match(button.innerHTML, /等級 3</);
  assert.doesNotMatch(button.innerHTML, /value-up/);

  // Synthetic changes also preserve Roman numerals and a reduced grade of zero.
  me.hand = [{ kind: "怪獸", grade: 2, effectiveGrade: 3 }, { kind: "交戰", grade: 1, effectiveGrade: 0 }];
  renderHand(me);
  assert.match(labels.myHand.innerHTML, /hand-grade-mark monster-grade-mark'[^>]*><span class='value-up'>III<\/span>/);
  assert.match(labels.myHand.innerHTML, /hand-grade-mark enemy-mark'[^>]*><span class='value-down'>0<\/span>/);
});

test("ui 18: hand art shows printed stats and advance icons with name-only captions", () => {
  const { game, p } = setup();
  p.hand = ["SD01-001", "SD02-013", "BP05-055", "BP04-031", "SD01-010"].map(card);
  battle(p, 2, "SD02-013");
  const snap = game.snapshotFor(0);
  const { renderHand, renderSide, labels } = battleUI(snap);
  const me = snap.players[0];
  renderHand(me);
  const buttons = labels.myHand.innerHTML.match(/<button\b.*?<\/button>/g);
  assert.equal(buttons.length, me.hand.length);
  for (const [i, c] of me.hand.entries()) {
    const button = buttons[i];
    assert.ok(button.includes("data-uid='" + c.uid + "' data-num='" + c.num + "'"));
    assert.ok(button.endsWith("<span class='cap'><b>" + c.name_zh + "</b></span></button>"));
    assert.ok(button.includes("<span class='hand-advance' data-advance='" + c.advance_icon + "'>" + c.advance_icon + "</span>"));
    assert.match(button, /aria-label='[^']*等級 \d+[^']*進攻圖示 [12]'/);
  }
  assert.match(buttons[0], /stat-bar ally monster-stat' style='background:#bd1930'>6000</);
  assert.match(buttons[1], /stat-bar ally' style='background:#195c9c'>13000</);
  assert.doesNotMatch(buttons[2], /stat-bar/);
  assert.match(buttons[3], /stat-bar ally monster-stat'[^>]*>0</);
  assert.match(buttons[4], /stat-bar ally'[^>]*><span class='stat-with-plus'>0\+<\/span>/);
  const mat = { querySelectorAll: () => [] };
  renderSide({}, mat, me, true);
  assert.doesNotMatch(mat.innerHTML, /hand-advance|hand-badges/);
  renderHand({ hand: [{ name_zh: "A&B", kind: "怒氣", advance_icon: null }] });
  assert.doesNotMatch(labels.myHand.innerHTML, /hand-advance|stat-bar/);
  assert.match(labels.myHand.innerHTML, /<b>A&amp;B<\/b>/);
  const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
  assert.match(html, /\.hand-advance\[data-advance="1"\]\s*\{[^}]*grayscale\(1\)/);
  assert.match(html, /\.hand-advance\s*\{[^}]*url\("assets\/advance.svg"\)/);
  assert.ok(fs.existsSync(path.join(__dirname, "..", "assets", "advance.svg")));
});

test("ui 19: printed plus signs are per-stat and disappear only while that stat changes", () => {
  const { game, p } = setup();
  p.monster.stack = [card("SD03-005")];
  p.monster.area = 2;
  battle(p, 4, "BP01-075");
  p.hand = [card("SD03-005"), card("BP01-075"), card("SD01-001"), card("SD01-010")];
  const { labels, renderHand, renderSide, statHtml, statText } = battleUI();
  const mat = { querySelectorAll: () => [] }, summary = {};
  const player = () => game.snapshotFor(0).players[0];
  const me = player();
  me.hand[1].effectiveGrade = 4;
  renderHand(me);
  assert.match(labels.myHand.innerHTML, /威脅度 30000\+ · 進攻圖示/);
  assert.match(labels.myHand.innerHTML, /等級 4 · 擊退力 5000\+ · 進攻圖示/);
  assert.match(labels.myHand.innerHTML, /class='stat-with-plus'>5000\+</);
  assert.doesNotMatch(labels.myHand.innerHTML, /6000\+/);
  assert.equal(statText(byId["SD01-010"], 0), "0+");
  assert.equal(statText(byId["BP04-031"], 0), "0");
  assert.equal(statHtml(byId["BP01-075"], 3000), "<span class='value-down'>3000</span>");
  for (const rage of [0, 1, 0]) {
    p.monster.rage = rage;
    renderSide(summary, mat, player(), true);
    if (rage) {
      assert.match(mat.innerHTML, /class='value-up'>8000</);
      assert.match(summary.innerHTML, /class='value-up'>35000</);
      assert.match(labels.myThreatLabel.innerHTML, /class='value-up'>35,000</);
      assert.doesNotMatch(mat.innerHTML + summary.innerHTML + labels.myThreatLabel.innerHTML, /stat-with-plus|\d\+/);
    } else {
      assert.match(mat.innerHTML, /class='stat-with-plus'>5000\+</);
      assert.match(mat.innerHTML, /class='stat-with-plus'>30000\+</);
      assert.match(mat.innerHTML, /擊退 5000\+/);
      assert.match(summary.innerHTML, /30000\+</);
      assert.match(labels.myThreatLabel.innerHTML, /30,000\+</);
    }
  }
});

test("ui 20: printed plus signs stay separate from numeric stats across the catalog", () => {
  const marked = require("../data/printed_stat_plus.json");
  const { statHtml, detailStatHtml } = battleUI();
  assert.deepEqual(cards.filter(c => c.stat_plus).map(c => c.id).sort(), Object.keys(marked).sort());
  for (const c of cards) {
    const value = c.threat ?? c.counter_power;
    if (value == null) { assert.ok(!c.stat_plus); continue; }
    assert.equal(typeof value, "number");
    assert.equal(statHtml(c, value).includes("+"), !!marked[c.id], c.id);
    assert.equal(detailStatHtml(c), statHtml(c, value));
    assert.equal(statHtml(c, value + 1000), "<span class='value-up'>" + (value + 1000) + "</span>");
  }
});

test("ui 21: live card details follow the selected copy while catalog details stay printed", () => {
  const { game, p, o } = setup();
  p.monster.stack = [card("SD03-005")];
  const ally = battle(p, 2, "BP01-075");
  const enemy = battle(o, 3, "BP01-075");
  const snap = game.snapshotFor(0);
  const [me, opp] = snap.players;
  const { detailStatHtml } = battleUI(snap);
  const c = ally.def, printed = "<span class='stat-with-plus'>5000+</span>";
  me.areas[1].counterPower = 0;
  opp.areas[2].counterPower = 8000;
  me.monster.threat = 35000;
  assert.equal(detailStatHtml(c), printed);
  assert.equal(detailStatHtml(c, ally.uid), "<span class='value-down'>0</span>");
  assert.equal(detailStatHtml(c, enemy.uid), "<span class='value-up'>8000</span>");
  assert.equal(detailStatHtml(byId["SD03-005"], me.monster.top.uid), "<span class='value-up'>35000</span>");
  me.areas[1].counterPower = 5000;
  opp.areas[2] = null;
  assert.equal(detailStatHtml(c, ally.uid), printed);
  assert.equal(detailStatHtml(c, enemy.uid), printed);
});

test("ui 22: advance stays selected across renders and cancels before a hand card is used", () => {
  const { game, p } = setup();
  const strategy = card("PR-004");
  p.hand = [strategy];
  const snap = game.snapshotFor(0);
  const advance = {
    addEventListener(event, handler) { this[event] = handler; },
    setAttribute(name, value) { this[name] = value; },
  };
  let message;
  const actions = [];
  const ui = new Function("$", "snap", "game", "hint", "doAction",
    "var pending, finishChoice, resolvingGame, mode = 'ai', myIdx = 0;" +
    "function updateChoiceReturnButton() {} function render() { renderActions(snap.players[myIdx]); }" +
    appSrc.slice(appSrc.indexOf("function canSelectHandCard("), appSrc.indexOf("function renderHand(")) +
    appSrc.slice(appSrc.indexOf("function renderActions("), appSrc.indexOf("function refreshBattle(")) +
    appSrc.slice(appSrc.indexOf("function onHandCardClick("), appSrc.indexOf("function doAction(")) +
    appSrc.slice(appSrc.indexOf('$("btnAdvance").addEventListener'), appSrc.indexOf('$("btnAdvanceFromDeck").addEventListener')) +
    "return { render, onHandCardClick };")(
    id => id === "btnAdvance" ? advance : { setAttribute() {} }, snap, game, msg => { message = msg; }, action => actions.push(action));

  ui.render();
  const normal = message;
  assert.equal(advance["aria-pressed"], "false");
  advance.click();
  ui.render();
  assert.equal(advance["aria-pressed"], "true");
  assert.match(message, /進攻.*捨棄.*再點「進攻」.*取消/);
  advance.click();
  assert.equal(advance["aria-pressed"], "false");
  assert.equal(message, normal);
  assert.deepEqual(actions, []);
  ui.onHandCardClick(strategy.uid, "戰略");
  assert.deepEqual(actions, [{ kind: "playStrategy", uid: strategy.uid }]);

  advance.click();
  ui.onHandCardClick(strategy.uid, "戰略");
  assert.deepEqual(actions[1], { kind: "advance", uid: strategy.uid });
  assert.equal(advance["aria-pressed"], "false");

  advance.click();
  snap.current = 1;
  ui.render();
  assert.equal(advance.disabled, true);
  assert.equal(advance["aria-pressed"], "false");
});
