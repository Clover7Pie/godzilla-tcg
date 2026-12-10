// Phase 2: AI-vs-AI with full cards.json + a custom-built deck.
const fs = require("fs");
const { Game } = require("../js/engine.js");
const { AIChooser, aiTakeTurn } = require("../js/ai.js");
const cards = JSON.parse(fs.readFileSync(__dirname + "/../data/cards.json", "utf8"));
const decks = JSON.parse(fs.readFileSync(__dirname + "/../data/decks.json", "utf8")).decks;
const byId = {};
cards.forEach(c => { byId[c.id] = c; });

// custom deck: SD03 preset copied, then swap 2 cards for other legal cards
function customDeck() {
  const d = decks.find(x => x.id === "SD03");
  const main = Object.assign({}, d.main_deck);
  const monster = Object.assign({}, d.monster_deck);
  // swap: remove 1x BP01-030, add 1x BP01-064 (same number family check)
  main["BP01-030"] -= 1; if (main["BP01-030"] === 0) delete main["BP01-030"];
  main["BP01-064"] = (main["BP01-064"] || 0) + 1;
  return { id: "CUSTOM", name_zh: "自訂測試牌組", main_deck: main, monster_deck: monster };
}
function countCards(p) {
  let n = p.deck.length + p.hand.length + p.discard.length + p.monsterDeck.length + p.monster.stack.length;
  for (let a = 1; a <= 8; a++) if (p.areas[a]) n += p.areas[a].length;
  n += p.strategies.filter(Boolean).length;
  return n;
}
async function playOne(seed) {
  const custom = customDeck();
  const allDecks = decks.concat([custom]);
  const game = new Game(cards, { decks: allDecks });
  const chooser0 = new AIChooser(game, 0), chooser1 = new AIChooser(game, 1);
  game.chooser = { choose: async (req) => (req.player === 0 ? chooser0 : chooser1).choose(req) };
  game.start("CUSTOM", "SD04", 0);
  let guard = 0;
  while (!game.state.over && guard++ < 400) {
    const cur = game.state.current;
    if (game.state.phase === "main") {
      await aiTakeTurn(game, cur);
      if (!game.state.over && game.state.phase === "main" && game.state.current === cur) await game.endMainPhase();
    } else {
      await game.endMainPhase();
    }
    for (const p of game.state.players) {
      const n = countCards(p);
      if (n !== 54) throw new Error("card conservation broken: " + n);
    }
  }
  if (!game.state.over) throw new Error("game did not finish");
  return game.state.winReason;
}
(async () => {
  const N = parseInt(process.argv[2] || "10", 10);
  const wins = {};
  for (let i = 0; i < N; i++) {
    const w = await playOne(i);
    wins[w] = (wins[w] || 0) + 1;
    console.log("game", i + 1, "->", w);
  }
  console.log("DONE", N, "games, outcomes:", JSON.stringify(wins));
})().catch(e => { console.error("FAIL:", e.message); process.exit(1); });
