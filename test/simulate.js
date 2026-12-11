// Headless AI-vs-AI simulation to shake out engine bugs. Usage: node test/simulate.js [games] [seed]
const fs = require("fs");
const { Game } = require("../js/engine.js");
const { AIChooser, aiTakeTurn } = require("../js/ai.js");

const cards = JSON.parse(fs.readFileSync(__dirname + "/../data/phase1_cards.json", "utf8"));
const decks = JSON.parse(fs.readFileSync(__dirname + "/../data/decks.json", "utf8"));
const N = parseInt(process.argv[2] || "20", 10);

function countCards(p) {
  let n = p.deck.length + p.hand.length + p.discard.length + p.monsterDeck.length + p.monster.stack.length;
  for (let a = 1; a <= 8; a++) if (p.areas[a]) n += p.areas[a].length;
  n += p.strategies.filter(Boolean).length;
  for (const slot of p.strategies) if (slot?.under) for (const st of slot.under) n += st.length;
  return n;
}
function checkInvariants(game, where) {
  for (const p of game.state.players) {
    const n = countCards(p);
    if (n !== 54) throw new Error(`card conservation broken for ${p.name} at ${where}: ${n} != 54`);
    if (p.hand.length > 30) throw new Error("hand too big");
    if (p.monster.stack.length < 1) throw new Error("monster stack empty");
    for (let a = 1; a <= 8; a++) {
      const st = p.areas[a];
      if (st && st.some(c => c.def.kind !== "交戦")) throw new Error("non-battle card in area");
    }
    if (p.monster.area < 1 || p.monster.area > 8) throw new Error("monster area out of range");
    if (p.monster.rage < 0) throw new Error("negative rage");
  }
  if (game.state.turn > 200) throw new Error("game exceeded 200 turns");
}

async function playOne(deckA, deckB, first) {
  const game = new Game(cards, decks);
  const choosers = [new AIChooser(game, 0), new AIChooser(game, 1)];
  game.chooser = {
    choose: async (req) => choosers[req.player].choose(req),
  };
  game.start(deckA, deckB, first);
  let guard = 0;
  while (!game.state.over && guard++ < 400) {
    const idx = game.state.current;
    if (game.state.phase !== "main") { await game.endMainPhase(); continue; }
    const before = game.log.length;
    await aiTakeTurn(game, idx);
    if (!game.state.over && game.state.phase === "main" && game.state.current === idx) {
      await game.endMainPhase();
    }
    checkInvariants(game, `turn ${game.state.turn} after player ${idx}`);
    if (game.log.length === before && !game.state.over) {
      // no progress at all; force end
      if (game.state.phase === "main") await game.endMainPhase();
    }
  }
  checkInvariants(game, "end");
  return game;
}

(async () => {
  const ids = decks.decks.map(d => d.id);
  const results = {};
  let errors = 0;
  for (let g = 0; g < N; g++) {
    const a = ids[g % ids.length];
    const b = ids[(g + 1 + Math.floor(g / ids.length)) % ids.length];
    try {
      const game = await playOne(a, b, g % 2);
      const key = `${a} vs ${b}`;
      results[key] = results[key] || {};
      const w = game.state.winner === 0 ? a : b;
      results[key][w] = (results[key][w] || 0) + 1;
      results[key].reasons = results[key].reasons || {};
      results[key].reasons[game.state.winReason] = (results[key].reasons[game.state.winReason] || 0) + 1;
      results[key].turns = (results[key].turns || 0) + game.state.turn;
      results[key].games = (results[key].games || 0) + 1;
      if (g < 3) {
        console.log(`--- game ${g + 1}: ${a} vs ${b}, winner=${w} (${game.state.winReason}), turns=${game.state.turn}`);
      }
    } catch (e) {
      errors++;
      console.error(`GAME ${g + 1} (${a} vs ${b}) FAILED: ${e.stack}`);
      if (errors >= 3) break;
    }
  }
  console.log("\n==== summary ====");
  for (const k of Object.keys(results)) {
    const r = results[k];
    console.log(`${k}: games=${r.games} avgTurns=${(r.turns / r.games).toFixed(1)} reasons=${JSON.stringify(r.reasons)}`);
  }
  console.log(`errors: ${errors}`);
  process.exit(errors ? 1 : 0);
})();
