/* Compile structured effect data to the shared engine's trusted rule interface. */
(function (root) {
"use strict";

const triggers = new Set([
"battle-appeared", "monster-appeared", "strategy-placed", "battle-destroyed", "monster-advanced",
"main-start", "repel-start", "end-start",
]);
const AREAS = [1, 2, 3, 4, 5, 6, 7, 8];
const COL = { 1: [5, 6], 2: [4, 7], 3: [3, 8], 8: [3, 8], 4: [2, 7], 5: [1, 6], 6: [1, 5], 7: [2, 4]};
const FRONT_BACK = { 8: 3, 7: 4, 6: 5, 3: 8, 4: 7, 5: 6};
const metrics = new Map([
["handSize", player => player.hand.length],
["monsterArea", player => player.monster.area],
["rage", player => player.monster.rage],
["monsterGrade", player => player.monster.stack.at(-1)?.def.grade || 0],
]);
const eventFields = new Map([
["battle-appeared", ["area"]], ["monster-appeared", ["area"]], ["battle-destroyed", ["area"]],
["monster-advanced", ["from", "to"]], ["strategy-placed", ["slot"]],
]);
const counters = new Map([
["draw", ({ game, card}, player, count) => game.drawCards(player, count, card)],
["gain-rage", ({ game}, player, count) => game.gainRage(player, count)],
["lose-rage", ({ game, owner}, player, count) => game.lowerRage(player, count, owner)],
["mill", ({ game}, player, count) => game.mill(player, count)],
]);

function object(value, keys, path) {
if (!value || typeof value!== "object" || Array.isArray(value)) throw new TypeError(path + " 須為物件");
for (const key of Object.keys(value)) {
if (!keys.includes(key)) throw new TypeError(path + "." + key + " 為未知欄位");
}
}
function text(value, path) {
if (typeof value!== "string" ||!value.trim()) throw new TypeError(path + " 須為非空文字");
return value;
}
function textList(value, path) {
if (!Array.isArray(value) ||!value.length) throw new TypeError(path + " 須為非空陣列");
return value.map((item, i) => text(item, path + "[" + i + "]"));
}
function bool(value, path, fallback) {
if (value === undefined) return fallback;
if (typeof value!== "boolean") throw new TypeError(path + " 須為布林值");
return value;
}
function playerFor(side, path) {
if (side === "owner") return ({ owner}) => owner;
if (side === "opponent") return ({ game, owner}) => game.opp(owner);
throw new TypeError(path + " 須為 owner 或 opponent");
}
function range(bounds, path) {
object(bounds, ["min", "max"], path);
const { min, max} = bounds;
if ((min === undefined && max === undefined) ||
[min, max].some(value => value!== undefined && (!Number.isSafeInteger(value) || value < 0)) ||
(min!== undefined && max!== undefined && min > max)) throw new TypeError(path + " 的範圍無效");
return value => Number.isFinite(value) && value >= (min?? 0) && value <= (max?? Infinity);
}
function countOf(action, path, allowZero = false) {
if (!Number.isSafeInteger(action.count) || action.count < (allowZero? 0: 1)) {
throw new TypeError(path + ".count 須為" + (allowZero? "非負": "正") + "整數");
}
return action.count;
}
function adjacent(a, b) {
return a!== b && (Math.abs(a - b) === 1 || FRONT_BACK[a] === b);
}
function sameColumn(a, b) { return (COL[a] || []).includes(b);}
function top(stack) { return stack?.at(-1);}
function battleCards(player, areas) { return (areas || AREAS).map(area => top(player.areas[area])).filter(Boolean);}
function colorsOf(card) { return card.colors || (card.color || "").split("/").filter(Boolean);}
function shuffleDeck(player) {
for (let i = player.deck.length - 1; i > 0; i--) {
const j = Math.floor(Math.random() * (i + 1));
[player.deck[i], player.deck[j]] = [player.deck[j], player.deck[i]];
}
}

function nameAliasJp(card) {
const match = /ルール上「(.+?)」として扱う/u.exec(card.text_jp || "");
return match? match[1]: null;
}
function cardFilter(def, path) {
if (def === undefined) return () => true;
object(def, ["kind", "trait", "traitsAny", "traitsAll", "nameJp", "nameJpContains", "nameZh", "color", "colorsAny",
"excludeColor", "grade", "keyword", "keywordPrefix", "advanceIcon"], path);
const kind = def.kind === undefined? undefined: text(def.kind, path + ".kind");
const trait = def.trait === undefined? undefined: text(def.trait, path + ".trait");
const traitsAny = def.traitsAny === undefined? undefined: textList(def.traitsAny, path + ".traitsAny");
const traitsAll = def.traitsAll === undefined? undefined: textList(def.traitsAll, path + ".traitsAll");
const nameJp = def.nameJp === undefined? undefined: text(def.nameJp, path + ".nameJp");
const nameJpContains = def.nameJpContains === undefined? undefined: text(def.nameJpContains, path + ".nameJpContains");
const nameZh = def.nameZh === undefined? undefined: text(def.nameZh, path + ".nameZh");
const color = def.color === undefined? undefined: text(def.color, path + ".color");
const excludeColor = def.excludeColor === undefined? undefined: text(def.excludeColor, path + ".excludeColor");
const colorsAny = def.colorsAny === undefined? undefined: textList(def.colorsAny, path + ".colorsAny");
const keyword = def.keyword === undefined? undefined: text(def.keyword, path + ".keyword");
const keywordPrefix = def.keywordPrefix === undefined? undefined: text(def.keywordPrefix, path + ".keywordPrefix");
const matchesGrade = def.grade === undefined? () => true: range(def.grade, path + ".grade");
if (def.advanceIcon!== undefined && ![1, 2].includes(def.advanceIcon)) {
throw new TypeError(path + ".advanceIcon 須為 1 或 2");
}
return ({ def: card}) => (kind === undefined || card.kind === kind) &&
(trait === undefined || card.traits?.includes(trait)) &&
(traitsAny === undefined || traitsAny.some(t => card.traits?.includes(t))) &&
(traitsAll === undefined || traitsAll.every(t => card.traits?.includes(t))) &&
(nameJp === undefined || card.name_jp === nameJp || nameAliasJp(card) === nameJp) &&
(nameJpContains === undefined || (card.name_jp || "").includes(nameJpContains) ||
(nameAliasJp(card) || "").includes(nameJpContains)) &&
(nameZh === undefined || card.name_zh === nameZh) &&
(color === undefined || colorsOf(card).includes(color)) &&
(excludeColor === undefined ||!colorsOf(card).includes(excludeColor)) &&
(colorsAny === undefined || colorsAny.some(c => colorsOf(card).includes(c))) &&
(keyword === undefined || card.keywords?.includes(keyword)) &&
(keywordPrefix === undefined || card.keywords?.some(k => k.startsWith(keywordPrefix))) &&
(def.advanceIcon === undefined || card.advance_icon === def.advanceIcon) &&
matchesGrade(card.grade);
}

function sourceStack(context) {
const { game, owner, card} = context;
if (owner.monster.stack.includes(card)) return owner.monster.stack;
const area = game.battleAreaOf(owner, card);
return area? owner.areas[area]: null;
}
function sourceArea(context) {
const { game, owner, card, event} = context;
return game.battleAreaOf(owner, card)?? (owner.monster.stack.includes(card)? owner.monster.area: event?.area);
}
function zoneCards(context, player, zone, excludeSource, areas) {
const { owner, card} = context;
let cards;
if (zone === "areas") cards = battleCards(player, areas);
else if (zone === "discard") cards = player.discard;
else if (zone === "hand") cards = player.hand;
else if (zone === "deck") cards = player.deck;
else if (zone === "strategies") cards = player.strategies.filter(Boolean).map(slot => slot.card);
else if (zone === "underSource") {
const stack = sourceStack(context);
cards = stack? stack.slice(0, stack.indexOf(card)): [];
} else if (zone === "underMonster") cards = player.monster.stack.slice(0, -1);
else if (zone === "monsterStack") cards = player.monster.stack;
else throw new TypeError("未知區域 " + zone);
return excludeSource? cards.filter(candidate => candidate!== card): cards.slice();
}
function compileCountSpec(def, path) {
object(def, ["player", "zone", "filter", "excludeSource", "areas"], path);
const getPlayer = playerFor(def.player?? "owner", path + ".player");
const zone = text(def.zone, path + ".zone");
const matches = cardFilter(def.filter, path + ".filter");
const excludeSource = bool(def.excludeSource, path + ".excludeSource", false);
// Batch 6 BP03-071: when the owner counts monster cards in their own
// discard, a counts_as_monster_in_discard card also counts (other filter
// criteria still apply to it as if its kind were monster).
const countMatches = (context, card) => matches(card) ||
(zone === "discard" && def.filter?.kind === "怪獣" &&
getPlayer(context) === context.owner &&
(card.def.effects || []).includes("counts_as_monster_in_discard") &&
matches({ def: {...card.def, kind: "怪獣"}}));
if (zone === "emptyAreas") {
return context => AREAS.filter(area => area !== getPlayer(context).monster.area && !getPlayer(context).areas[area]).length; // rule 4.4.7: monster area is not empty
}
if (def.areas === "sameColumnSource") {
return context => zoneCards(context, getPlayer(context), zone, excludeSource,
COL[sourceArea(context)] || []).filter(card => countMatches(context, card)).length;
}
const areas = def.areas === undefined? null: def.areas;
if (areas && (!Array.isArray(areas) || areas.some(a =>!AREAS.includes(a)))) throw new TypeError(path + ".areas 無效");
return context => zoneCards(context, getPlayer(context), zone, excludeSource, areas).filter(card => countMatches(context, card)).length;
}

function compileCondition(def, path, trigger) {
if (!def || typeof def!== "object" || Array.isArray(def)) throw new TypeError(path + " 須為物件");
if (def.anyOf!== undefined || def.allOf!== undefined) {
const key = def.anyOf!== undefined? "anyOf": "allOf";
object(def, [key], path);
if (!Array.isArray(def[key]) ||!def[key].length) throw new TypeError(path + "." + key + " 須為非空陣列");
const checks = def[key].map((item, i) => compileCondition(item, path + "." + key + "[" + i + "]", trigger));
return context => key === "anyOf"? checks.some(check => check(context)): checks.every(check => check(context));
}
if (def.event!== undefined) {
object(def, ["event", "range"], path);
if (!eventFields.get(trigger)?.includes(def.event)) throw new TypeError(path + ".event 與觸發時機不符");
const matches = range(def.range, path + ".range");
return ({ event}) => matches(event[def.event]);
}
if (def.metric!== undefined) {
object(def, ["player", "metric", "range"], path);
const getPlayer = playerFor(def.player, path + ".player");
const measure = metrics.get(def.metric);
if (!measure) throw new TypeError(path + ".metric 為未知條件");
const matches = range(def.range, path + ".range");
return context => matches(measure(getPlayer(context)));
}
if (def.count!== undefined) {
object(def, ["count", "range"], path);
const count = compileCountSpec(def.count, path + ".count");
const matches = range(def.range, path + ".range");
return context => matches(count(context));
}
if (def.sourceArea!== undefined) {
object(def, ["sourceArea"], path);
const matches = range(def.sourceArea, path + ".sourceArea");
return context => matches(sourceArea(context));
}
if (def.sourceAreaParity!== undefined) {
object(def, ["sourceAreaParity"], path);
if (!["odd", "even"].includes(def.sourceAreaParity)) throw new TypeError(path + ".sourceAreaParity 無效");
return context => sourceArea(context) % 2 === (def.sourceAreaParity === "odd"? 1: 0);
}
if (def.underCount!== undefined) {
object(def, ["underCount"], path);
const matches = range(def.underCount, path + ".underCount");
return context => {
const stack = sourceStack(context);
return matches(stack? stack.indexOf(context.card): 0);
};
}
if (def.monsterUnderCount!== undefined) {
object(def, ["monsterUnderCount"], path);
const matches = range(def.monsterUnderCount, path + ".monsterUnderCount");
return context => matches(context.owner.monster.stack.length - 1);
}
if (def.destroyedThisTurn!== undefined) {
object(def, ["destroyedThisTurn", "range"], path);
const getPlayer = playerFor(def.destroyedThisTurn, path + ".destroyedThisTurn");
const matches = range(def.range, path + ".range");
return context => matches(context.game.state.destroyedThisTurn?.[getPlayer(context).idx] || 0);
}
if (def.monsterThreat!== undefined) {
object(def, ["monsterThreat", "range"], path);
const getPlayer = playerFor(def.monsterThreat, path + ".monsterThreat");
const matches = range(def.range, path + ".range");
return context => matches(context.game.monsterThreat(getPlayer(context)));
}
if (def.invadedSteps!== undefined) {
object(def, ["invadedSteps", "range"], path);
const getPlayer = playerFor(def.invadedSteps, path + ".invadedSteps");
const matches = range(def.range, path + ".range");
return context => matches(getPlayer(context).invadedSteps || 0);
}
if (def.monsterTrait!== undefined) {
object(def, ["monsterTrait"], path);
const getPlayer = playerFor(def.monsterTrait.player?? "owner", path + ".monsterTrait.player");
const trait = text(def.monsterTrait.trait, path + ".monsterTrait.trait");
return context => { const t = top(getPlayer(context).monster.stack); return!!t && (t.def.traits || []).includes(trait); };
}
if (def.invasionCostFilter!== undefined) {
object(def, ["invasionCostFilter"], path);
const matches = cardFilter(def.invasionCostFilter, path + ".invasionCostFilter");
return context =>!!context.event?.invasionCost && matches(context.event.invasionCost);
}
const flags = ["sourceSameColumnOpponentMonster", "sourceAdjacentOwnMonster", "ownTurn", "opponentTurn",
"invadedThisTurn", "eventInvasion", "eventInvasionStart", "monsterAreaAtLeastOpponent",
"eventEnteredSameColumnOpponentMonster"];
const flag = flags.find(key => def[key]!== undefined);
if (flag) {
object(def, [flag], path);
if (def[flag]!== true) throw new TypeError(path + "." + flag + " 須為 true");
if (flag === "sourceSameColumnOpponentMonster") {
return context => sameColumn(sourceArea(context), context.game.opp(context.owner).monster.area);
}
if (flag === "sourceAdjacentOwnMonster") {
return context => adjacent(sourceArea(context), context.owner.monster.area);
}
if (flag === "ownTurn") return context => context.game.state.current === context.owner.idx;
if (flag === "opponentTurn") return context => context.game.state.current !== context.owner.idx;
if (flag === "invadedThisTurn") return context =>!!context.owner.advanced;
if (flag === "eventInvasionStart") return context =>!!context.event?.invasionCost && !!context.event?.invasionStart;
if (flag === "eventEnteredSameColumnOpponentMonster") {
// Batch 6 BP01-011: this advance step entered the opponent monster's
// column (evaluated in `when`, i.e. at trigger time).
return context => {
const oppArea = context.game.opp(context.owner).monster.area;
return context.event?.from!= null && context.event?.to!= null &&
!sameColumn(context.event.from, oppArea) && sameColumn(context.event.to, oppArea);
};
}
if (flag === "monsterAreaAtLeastOpponent") {
return context => context.owner.monster.area >= context.game.opp(context.owner).monster.area;
}
return context =>!!context.event?.invasionCost;
}
if (def.sourceOrigin!== undefined) {
object(def, ["sourceOrigin"], path);
const origin = text(def.sourceOrigin, path + ".sourceOrigin");
return context => context.event?.origin === origin;
}
throw new TypeError(path + " 為未知條件");
}

function compileZoneAction(action, path) {
const { kind} = action;
const reveal = kind === "reveal-top";
const keys = ["kind", "player", "filter", "optional"];
object(action, reveal? [...keys, "count", "remainder"]: keys, path);
const getPlayer = playerFor(action.player, path + ".player");
const matches = cardFilter(action.filter, path + ".filter");
const optional = bool(action.optional, path + ".optional",!reveal);
if (reveal) {
const count = countOf(action, path);
if (!["keep", "discard", "shuffle"].includes(action.remainder)) {
throw new TypeError(path + ".remainder 為未知處理方式");
}
return context => context.game.resolveReveal(getPlayer(context), count, [matches], action.remainder, optional);
}
if (kind === "search-deck") {
return context => context.game.searchDeckToHand(getPlayer(context), matches, "從牌庫選一張牌", optional);
}
return async context => {
const { game} = context;
const state = game.state;
const player = getPlayer(context);
const card = await game.chooseCard(player, player.discard.filter(matches), "從棄牌區選一張牌", optional);
if (card && state === game.state &&!state.over && game.returnDiscardToHand(player, card)) {
game.logMsg(player.idx, "將棄牌區的「" + card.def.name_zh + "」（" + card.num + "）加入手牌。");
}
};
}

function compileSelection(def, path) {
object(def, ["kind", "player", "grade", "optional"], path);
const { kind, optional = false} = def;
if (!["hand-card", "battle-area"].includes(kind)) throw new TypeError(path + ".kind 為未知目標");
if (typeof optional!== "boolean") throw new TypeError(path + ".optional 須為布林值");
const getPlayer = playerFor(def.player, path + ".player");
const matches = def.grade === undefined? () => true: range(def.grade, path + ".grade");
if (kind === "hand-card") return {
kind,
async choose(context) {
const player = getPlayer(context);
return context.game.chooseCard(player, player.hand.filter(card => matches(card.def.grade)), "選擇一張手牌", optional);
},
apply(context, card) {
const player = getPlayer(context);
return matches(card.def.grade) && context.game.discardHandCard(player, card, context.owner);
},
};
return {
kind,
async choose(context) {
const { game, owner} = context;
const player = getPlayer(context);
const targets = new Map(Object.entries(player.areas).filter(([area, stack]) =>
stack && matches(game.battleGrade(player, Number(area)))).map(([area, stack]) => [Number(area), stack.at(-1)]));
const area = await game.chooseArea(owner, [...targets.keys()], "選擇交戰區域", optional, false, player);
return targets.has(area)? { area, card: targets.get(area)}: null;
},
apply(context, { area, card}) {
const player = getPlayer(context);
return player.areas[area]?.at(-1) === card && matches(context.game.battleGrade(player, area)) &&
context.game.destroyBattle(player, area, context.owner, "effect", context.card);
},
};
}

function areaRestriction(action, path) {
const areas = action.areas === undefined? undefined: action.areas;
if (areas!== undefined && (!Array.isArray(areas) || areas.some(a =>!AREAS.includes(a)))) {
throw new TypeError(path + ".areas 無效");
}
return context => {
let allowed = areas? areas.slice(): AREAS.slice();
if (action.adjacentToSource) allowed = allowed.filter(a => adjacent(a, sourceArea(context)));
if (action.adjacentToOpponentMonster) {
const area = context.game.opp(context.owner).monster.area;
allowed = allowed.filter(a => adjacent(a, area));
}
if (action.sameColumnOpponentMonster) {
const area = context.game.opp(context.owner).monster.area;
allowed = allowed.filter(a => sameColumn(a, area));
}
if (action.sameColumnSource) allowed = allowed.filter(a => sameColumn(a, sourceArea(context)));
if (action.sameColumnOwnMonster) allowed = allowed.filter(a => sameColumn(a, context.owner.monster.area));
if (action.sameColumnEvent) allowed = allowed.filter(a => context.event?.area!= null && sameColumn(a, context.event.area));
if (action.maxOwnMonsterArea) allowed = allowed.filter(a => a <= context.owner.monster.area);
if (action.areaRange) {
const matches = range(action.areaRange, path + ".areaRange");
allowed = allowed.filter(matches);
}
return allowed;
};
}

async function chooseDestroyTargets(context, victim, options, min, max, budget, prompt) {
if (!options.length) return [];
const req = { kind: "destroy-targets", player: context.owner.idx, options, min, max, prompt};
if (Number.isFinite(budget)) req.budget = budget;
const defaults = [];
let total = 0;
for (const option of options) {
if (defaults.length >= max || total + option.grade > budget) continue;
defaults.push(option.area); total += option.grade;
if (defaults.length >= min && min === max) break;
}
const sel = await context.game.chooseOrDefault(req, { areas: defaults});
const selected = Array.isArray(sel?.areas)? [...new Set(sel.areas)]: [];
const valid = selected.length >= min && selected.length <= max &&
selected.every(area => options.some(option => option.area === area)) &&
selected.reduce((sum, area) => sum + options.find(option => option.area === area).grade, 0) <= budget;
return valid? selected: defaults;
}

function compileAction(action, path, target, index) {
const kind = action?.kind;
if (kind === "discard-selected" || kind === "destroy-selected") {
object(action, ["kind"], path);
const requiredTarget = kind === "discard-selected"? "hand-card": "battle-area";
if (index!== 0 || target?.kind!== requiredTarget) {
throw new TypeError(path + " 須為首個動作並搭配 " + requiredTarget);
}
return target.apply;
}
if (["search-deck", "reveal-top", "recover-discard"].includes(kind)) return compileZoneAction(action, path);
if (counters.has(kind)) {
object(action, ["kind", "player", "count", "per", "countMetric"], path);
const execute = counters.get(kind);
const getPlayer = playerFor(action.player, path + ".player");
const per = action.per === undefined? null: compileCountSpec(action.per, path + ".per");
if (action.countMetric !== undefined) {
if (action.count !== undefined || per) throw new TypeError(path + ".countMetric 不可與 count/per 並用");
object(action.countMetric, ["player", "metric"], path + ".countMetric");
const getCountPlayer = playerFor(action.countMetric.player?? "owner", path + ".countMetric.player");
const measure = metrics.get(action.countMetric.metric);
if (!measure) throw new TypeError(path + ".countMetric.metric 為未知條件");
return context => execute(context, getPlayer(context), measure(getCountPlayer(context)));
}
const count = countOf(action, path);
return context => execute(context, getPlayer(context), count * (per? per(context): 1));
}
if (kind === "set-rage") {
object(action, ["kind", "player", "value"], path);
const getPlayer = playerFor(action.player, path + ".player");
if (!Number.isSafeInteger(action.value) || action.value < 0) throw new TypeError(path + ".value 須為非負整數");
return context => {
const player = getPlayer(context);
if (player.monster.rage > action.value) context.game.lowerRage(player, player.monster.rage - action.value, context.owner);
else if (player.monster.rage < action.value) context.game.gainRage(player, action.value - player.monster.rage);
return true;
};
}
if (kind === "halve-rage") {
object(action, ["kind", "player"], path);
const getPlayer = playerFor(action.player, path + ".player");
return context => {
const player = getPlayer(context);
context.game.lowerRage(player, Math.floor(player.monster.rage / 2), context.owner);
return true;
};
}
if (kind === "pay-rage") {
object(action, ["kind", "count", "optional"], path);
const count = countOf(action, path);
const optional = bool(action.optional, path + ".optional", false);
return async context => {
const { game, owner} = context;
if (owner.monster.rage < count) return false;
if (optional) {
const req = { kind: "yes-no", player: owner.idx,
prompt: "要使「" + context.card.def.name_zh + "」的怒氣減少 " + count + " 嗎？"};
if (!(await game.chooseOrDefault(req, { yes: false}))?.yes) return false;
if (owner.monster.rage < count) return false;
}
game.lowerRage(owner, count, owner);
return true;
};
}
if (kind === "discard-hand") {
object(action, ["kind", "player", "count", "filter", "optional", "requiredIfAble"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const count = countOf(action, path);
const matches = cardFilter(action.filter, path + ".filter");
const optional = bool(action.optional, path + ".optional", false);
const requiredIfAble = bool(action.requiredIfAble, path + ".requiredIfAble", false);
return async context => {
const player = getPlayer(context);
for (let i = 0; i < count; i++) {
const candidates = player.hand.filter(matches);
if (!candidates.length) return requiredIfAble? false:!optional;
const card = await context.game.chooseCard(player, candidates,
"選擇要捨棄的手牌（" + (i + 1) + "／" + count + "）", optional && i === 0, true);
if (!card) return false;
context.game.discardHandCard(player, card, context.owner);
}
return true;
};
}
if (kind === "discard-to") {
object(action, ["kind", "player", "count", "ifDiscardedFilter", "actions"], path);
const getPlayer = playerFor(action.player, path + ".player");
const count = countOf(action, path, true);
const matches = action.ifDiscardedFilter === undefined? null:
cardFilter(action.ifDiscardedFilter, path + ".ifDiscardedFilter");
const nested = action.actions === undefined? []: compileActions(action.actions, path + ".actions");
return async context => {
const discarded = await context.game.discardTo(getPlayer(context), count, context.owner);
if (matches && discarded?.some(matches)) {
for (const step of nested) if (await step(context) === false) break;
}
return true;
};
}
if (kind === "discard-all") {
object(action, ["kind", "player", "optional", "ragePerFilter", "cpPerDiscarded"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const optional = bool(action.optional, path + ".optional", false);
const matches = action.ragePerFilter === undefined? null: cardFilter(action.ragePerFilter, path + ".ragePerFilter");
if (action.cpPerDiscarded!== undefined &&
(!Number.isSafeInteger(action.cpPerDiscarded) || action.cpPerDiscarded <= 0)) {
throw new TypeError(path + ".cpPerDiscarded 須為正整數");
}
return async context => {
const player = getPlayer(context);
if (optional) {
const req = { kind: "yes-no", player: player.idx, prompt: "要捨棄全部手牌嗎？"};
if (!(await context.game.chooseOrDefault(req, { yes: false}))?.yes) return false;
}
const discarded = player.hand.slice();
for (const card of discarded) context.game.discardHandCard(player, card, context.owner);
if (matches) context.game.gainRage(player, discarded.filter(matches).length);
// Batch 6 BP03-032: turn-scoped CP bonus on the source card.
if (action.cpPerDiscarded) {
context.card.cpDiscardBonus = action.cpPerDiscarded * discarded.length;
context.card.cpDiscardTurn = context.game.state.turn;
}
return true;
};
}
if (kind === "destroy-battle") {
object(action, ["kind", "player", "count", "filter", "optional", "all", "areas", "areaRange",
"adjacentToSource", "adjacentToOpponentMonster", "sameColumnOpponentMonster", "sameColumnSource",
"sameColumnOwnMonster", "sameColumnEvent", "maxOwnMonsterArea", "totalGradeMax", "excludeSource", "lowestGrade"], path);
const getPlayer = playerFor(action.player, path + ".player");
const matches = cardFilter(action.filter, path + ".filter");
const optional = bool(action.optional, path + ".optional", false);
const all = bool(action.all, path + ".all", false);
const excludeSource = bool(action.excludeSource, path + ".excludeSource", false);
const count = all? Infinity: countOf(action, path);
const budget = action.totalGradeMax === undefined? Infinity: action.totalGradeMax;
if (budget!== Infinity && (!Number.isSafeInteger(budget) || budget < 0)) {
throw new TypeError(path + ".totalGradeMax 無效");
}
const allowedAreas = areaRestriction(action, path);
const lowestGrade = bool(action.lowestGrade, path + ".lowestGrade", false);
return async context => {
const victim = getPlayer(context);
let options = allowedAreas(context).filter(area => {
const stack = victim.areas[area];
if (!stack || (excludeSource && top(stack) === context.card)) return false;
const card = top(stack);
// Filter grade is the effective battle grade for field targets.
return matches({ def: {...card.def, grade: context.game.battleGrade(victim, area)}});
}).map(area => ({
area, grade: context.game.battleGrade(victim, area),
num: top(victim.areas[area]).num, name_zh: top(victim.areas[area]).def.name_zh,
image: top(victim.areas[area]).def.image,
label: "區域 " + area + "「" + top(victim.areas[area]).def.name_zh + "」（等級 " +
context.game.battleGrade(victim, area) + "）",
}));
if (lowestGrade && options.length) {
const min = Math.min(...options.map(option => option.grade));
options = options.filter(option => option.grade === min);
}
if (all) {
for (const option of options) context.game.destroyBattle(victim, option.area, context.owner, "effect", context.card);
return true;
}
const max = Math.min(count, options.length);
const min = optional? 0: max;
const selected = await chooseDestroyTargets(context, victim, options, min, max, budget,
"選擇要破壞的交戰卡");
for (const area of selected) context.game.destroyBattle(victim, area, context.owner, "effect", context.card);
return true;
};
}
if (kind === "destroy-strategy") {
object(action, ["kind", "player", "count", "all", "optional"], path);
const getPlayer = playerFor(action.player, path + ".player");
const all = bool(action.all, path + ".all", false);
const optional = bool(action.optional, path + ".optional", false);
const count = all? Infinity: countOf(action, path);
return async context => {
const victim = getPlayer(context);
let targets = victim.strategies.filter(Boolean).map(slot => slot.card);
if (all) {
for (const card of targets) context.game.destroyStrategy(victim, card, context.owner, "effect", context.card);
return true;
}
for (let i = 0; i < Math.min(count, targets.length); i++) {
const card = await context.game.chooseCard(context.owner, targets, "選擇要破壞的戰略卡", optional);
if (!card) break;
context.game.destroyStrategy(victim, card, context.owner, "effect", context.card);
targets = targets.filter(candidate => candidate!== card);
}
return true;
};
}
if (kind === "destroy-own-or-source") {
object(action, ["kind", "filter", "count"], path);
const matches = cardFilter(action.filter, path + ".filter");
const count = countOf(action, path);
return async context => {
const { game, owner, card} = context;
const options = AREAS.filter(area => {
const stack = owner.areas[area];
return stack && top(stack)!== card && matches(top(stack));
});
let destroyOwn = false;
if (options.length >= count) {
const req = { kind: "choose-option", player: owner.idx, prompt: "選擇「" + card.def.name_zh + "」的效果",
options: [{ id: "own", label: "破壞自己的 " + count + " 張交戰卡", num: card.num, name_zh: card.def.name_zh, image: card.def.image},
{ id: "source", label: "破壞這張卡", num: card.num, name_zh: card.def.name_zh, image: card.def.image}]};
destroyOwn = (await game.chooseOrDefault(req, req.options[1]))?.id === "own";
}
if (destroyOwn) {
const targets = options.map(area => ({ area, grade: game.battleGrade(owner, area),
num: top(owner.areas[area]).num, name_zh: top(owner.areas[area]).def.name_zh,
image: top(owner.areas[area]).def.image,
label: "區域 " + area + "「" + top(owner.areas[area]).def.name_zh + "」"}));
const selected = await chooseDestroyTargets(context, owner, targets, count, count, Infinity,
"選擇要破壞的自己交戰卡");
for (const area of selected) game.destroyBattle(owner, area, owner, "effect", context.card);
} else {
const area = game.battleAreaOf(owner, card);
if (area) game.destroyBattle(owner, area, owner, "effect", context.card);
}
return true;
};
}
if (kind === "move-battle") {
object(action, ["kind", "player", "excludeSource", "optional", "sourceOnly"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const excludeSource = bool(action.excludeSource, path + ".excludeSource", true);
const optional = bool(action.optional, path + ".optional", false);
const sourceOnly = bool(action.sourceOnly, path + ".sourceOnly", false);
return async context => {
const player = getPlayer(context);
const empty = AREAS.filter(area => area!== player.monster.area &&!player.areas[area]);
if (!empty.length) return true;
let fromAreas = AREAS.filter(area => player.areas[area] &&
(!excludeSource || top(player.areas[area])!== context.card));
if (sourceOnly) fromAreas = fromAreas.filter(area => top(player.areas[area]) === context.card);
if (!fromAreas.length) return true;
const from = await context.game.chooseArea(context.owner, fromAreas, "選擇要移動的交戰卡", optional, false, player);
if (from === null) return true;
const to = await context.game.chooseArea(context.owner, empty, "選擇移動到的空區域", false, true, player);
if (to!== null) context.game.moveBattle(player, from, to);
return true;
};
}
if (kind === "swap-battles") {
object(action, ["kind", "player", "optional"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const optional = bool(action.optional, path + ".optional", true);
return async context => {
const player = getPlayer(context);
const occupied = AREAS.filter(area => player.areas[area] &&
!(top(player.areas[area]).def.effects || []).includes("immobile"));
if (occupied.length < 2) return true;
const first = await context.game.chooseArea(context.owner, occupied, "選擇要交換位置的第 1 張交戰卡", optional, false, player);
if (first === null) return true;
const second = await context.game.chooseArea(context.owner, occupied.filter(area => area!== first),
"選擇要交換位置的第 2 張交戰卡", false, false, player);
if (second === null) return true;
const a = player.areas[first], b = player.areas[second];
player.areas[first] = b; player.areas[second] = a;
context.game.logMsg(player.idx, "交換區域 " + first + " 與區域 " + second + " 的交戰卡。");
for (const area of [first, second]) {
if (top(player.areas[area])?.pairedUid) context.game.destroyBattle(player, area);
}
return true;
};
}
if (kind === "advance-monster") {
object(action, ["kind", "player", "to", "steps"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
if ((action.to === undefined) === (action.steps === undefined)) throw new TypeError(path + " 須指定 to 或 steps 之一");
return context => {
const player = getPlayer(context);
const steps = action.to === undefined? action.steps: action.to - player.monster.area;
if (steps > 0) context.game.advanceMonster(player, steps, null, context.owner);
return true;
};
}
if (kind === "retreat-monster") {
object(action, ["kind", "player", "steps", "to", "threatMax"], path);
const getPlayer = playerFor(action.player, path + ".player");
return context => {
const player = getPlayer(context);
if (action.threatMax!== undefined && context.game.monsterThreat(player) > action.threatMax) return true;
const target = action.to === undefined? Math.max(1, player.monster.area - (action.steps?? 1)): action.to;
context.game.moveMonsterBack(player, target, context.owner);
return true;
};
}
if (kind === "repel-monster") {
object(action, ["kind", "player"], path);
const getPlayer = playerFor(action.player?? "opponent", path + ".player");
return context => {
context.game.repelMonster(getPlayer(context), context.owner);
return true;
};
}
if (kind === "appear") {
object(action, ["kind", "player", "from", "filter", "count", "optional", "adjacentToSource", "areas", "thenEvolve",
"gradeMaxMonsterArea"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
if (!["deck", "discard", "hand"].includes(action.from)) throw new TypeError(path + ".from 無效");
const matches = cardFilter(action.filter, path + ".filter");
const count = countOf(action, path);
const optional = bool(action.optional, path + ".optional", false);
const thenEvolve = bool(action.thenEvolve, path + ".thenEvolve", false);
const gradeMaxMonsterArea = bool(action.gradeMaxMonsterArea, path + ".gradeMaxMonsterArea", false);
const allowedAreas = areaRestriction(action, path);
return async context => {
const player = getPlayer(context);
const before = new Set(battleCards(player));
const origin = action.from === "deck"? player.deck: action.from === "discard"? player.discard: player.hand;
const appearMatches = gradeMaxMonsterArea?
card => matches(card) && card.def.grade <= player.monster.area: matches;
await context.game.appearFrom(player, origin, appearMatches, count, optional, allowedAreas(context));
if (action.from === "deck") {
// Search-and-appear text shuffles after searching, even if nothing was found.
for (let i = player.deck.length - 1; i > 0; i--) {
const j = Math.floor(Math.random() * (i + 1));
[player.deck[i], player.deck[j]] = [player.deck[j], player.deck[i]];
}
}
if (thenEvolve) {
for (const area of AREAS) {
const card = top(player.areas[area]);
if (card &&!before.has(card) && matches(card)) await context.game.doEvolve(player, area, false);
}
}
return true;
};
}
if (kind === "evolve") {
object(action, ["kind", "player", "filter", "adjacentToSource", "all", "areas"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const matches = cardFilter(action.filter, path + ".filter");
const allowedAreas = areaRestriction(action, path);
return async context => {
const player = getPlayer(context);
const snapshot = allowedAreas(context).map(area => [area, top(player.areas[area])])
.filter(([, card]) => card && matches(card) && context.game.evolutionSpec?.(card.def));
for (const [area, card] of snapshot) {
if (top(player.areas[area]) === card) await context.game.doEvolve(player, area, false);
}
return true;
};
}
if (kind === "place-strategy") {
object(action, ["kind", "player", "from", "filter", "optional", "ignoreGrade"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
if (!["deck", "discard", "hand"].includes(action.from)) throw new TypeError(path + ".from 無效");
const matches = cardFilter(action.filter, path + ".filter");
const optional = bool(action.optional, path + ".optional", true);
// Review ruling (batch 1): a strategy card placed and activated by an
// effect ignores the grade restriction; the grade limit (rule 8.3.1)
// applies only to playing from hand in the main phase. The legacy
// ignoreGrade field is accepted but no longer changes anything.
bool(action.ignoreGrade, path + ".ignoreGrade", false);
return async context => {
const player = getPlayer(context);
if (!player.strategies.some(slot =>!slot)) return true;
const origin = action.from === "deck"? player.deck: action.from === "discard"? player.discard: player.hand;
const candidates = origin.filter(card => matches(card));
const card = await context.game.chooseCard(player, candidates, "選擇要放置並發動的戰略卡", optional);
if (card && context.game.takeCard(origin, [], card)) context.game.placeStrategy(player, card);
if (action.from === "deck") {
for (let i = player.deck.length - 1; i > 0; i--) {
const j = Math.floor(Math.random() * (i + 1));
[player.deck[i], player.deck[j]] = [player.deck[j], player.deck[i]];
}
}
return true;
};
}
if (kind === "search-to-discard") {
object(action, ["kind", "player", "filter", "optional"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const matches = cardFilter(action.filter, path + ".filter");
const optional = bool(action.optional, path + ".optional", true);
return async context => {
const player = getPlayer(context);
const card = await context.game.chooseCard(player, player.deck.filter(matches),
"選擇要從牌庫置入棄牌區的卡", optional);
if (card) context.game.takeCard(player.deck, player.discard, card);
for (let i = player.deck.length - 1; i > 0; i--) {
const j = Math.floor(Math.random() * (i + 1));
[player.deck[i], player.deck[j]] = [player.deck[j], player.deck[i]];
}
return true;
};
}
if (kind === "return-discard") {
object(action, ["kind", "player", "filter", "count", "all", "optional", "destination"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const matches = cardFilter(action.filter, path + ".filter");
const all = bool(action.all, path + ".all", false);
const optional = bool(action.optional, path + ".optional", false);
const count = all? Infinity: countOf(action, path);
if (!["hand", "deck-top", "deck-shuffle"].includes(action.destination)) {
throw new TypeError(path + ".destination 無效");
}
return async context => {
const player = getPlayer(context);
// Batch 7 BP05-020: discard does not return to the deck by an opponent
// battle card's effect; an accompanying shuffle still happens.
if (action.destination!== "hand" &&
context.game.discardReturnBlocked?.(player, context.owner, context.card)) {
if (action.destination === "deck-shuffle") shuffleDeck(player);
return true;
}
const selected = [];
let candidates = player.discard.filter(matches);
if (all) selected.push(...candidates);
else {
for (let i = 0; i < Math.min(count, candidates.length); i++) {
const card = await context.game.chooseCard(player, candidates, "選擇棄牌區的卡", optional);
if (!card) break;
selected.push(card);
candidates = candidates.filter(candidate => candidate!== card);
}
}
if (action.destination === "hand") {
for (const card of selected) context.game.returnDiscardToHand(player, card);
} else {
for (const card of selected) player.discard.splice(player.discard.indexOf(card), 1);
if (action.destination === "deck-top") player.deck.unshift(...selected);
else {
player.deck.push(...selected);
for (let i = player.deck.length - 1; i > 0; i--) {
const j = Math.floor(Math.random() * (i + 1));
[player.deck[i], player.deck[j]] = [player.deck[j], player.deck[i]];
}
}
}
return true;
};
}
if (kind === "shuffle-discard-into-deck") {
object(action, ["kind", "player"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
return context => {
const player = getPlayer(context);
if (!context.game.discardReturnBlocked?.(player, context.owner, context.card)) {
player.deck.push(...player.discard.splice(0));
}
shuffleDeck(player);
return true;
};
}
if (kind === "stack") {
object(action, ["kind", "player", "from", "filter", "count", "optional", "target"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
if (!["deck", "discard", "hand"].includes(action.from)) throw new TypeError(path + ".from 無效");
if (!["source", "monster"].includes(action.target?? "source")) throw new TypeError(path + ".target 無效");
const matches = cardFilter(action.filter, path + ".filter");
const count = countOf(action, path);
const optional = bool(action.optional, path + ".optional", false);
return async context => {
const player = getPlayer(context);
const origin = action.from === "deck"? player.deck: action.from === "discard"? player.discard: player.hand;
const targetCard = action.target === "monster"? top(player.monster.stack): context.card;
const stack = action.target === "monster"? player.monster.stack: sourceStack(context);
if (!stack ||!stack.includes(targetCard)) return true;
const selected = [];
let candidates = origin.filter(matches);
for (let i = 0; i < Math.min(count, candidates.length); i++) {
const card = await context.game.chooseCard(player, candidates, "選擇要疊在下方的卡", optional);
if (!card) break;
selected.push(card);
candidates = candidates.filter(candidate => candidate!== card);
}
for (const card of selected) origin.splice(origin.indexOf(card), 1);
stack.splice(stack.indexOf(targetCard), 0,...selected);
if (action.from === "deck") {
for (let i = player.deck.length - 1; i > 0; i--) {
const j = Math.floor(Math.random() * (i + 1));
[player.deck[i], player.deck[j]] = [player.deck[j], player.deck[i]];
}
}
return true;
};
}
if (kind === "mill-conditional") {
object(action, ["kind", "player", "count", "filter", "actions"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const count = countOf(action, path);
const matches = cardFilter(action.filter, path + ".filter");
const nested = compileActions(action.actions, path + ".actions");
return async context => {
const milled = context.game.mill(getPlayer(context), count);
if (milled.some(matches)) {
for (const step of nested) if (await step(context) === false) break;
}
return true;
};
}
if (kind === "reveal-take-all") {
object(action, ["kind", "player", "count", "filter", "remainder"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const count = countOf(action, path);
const matches = cardFilter(action.filter, path + ".filter");
if (!["discard", "shuffle", "keep"].includes(action.remainder?? "discard")) {
throw new TypeError(path + ".remainder 無效");
}
return context => {
const player = getPlayer(context);
const revealed = player.deck.slice(0, count);
if (revealed.length) {
context.game.logMsg(player.idx, "公開牌庫頂：" +
revealed.map(card => card.def.name_zh + "（" + card.num + "）").join("、") + "。");
}
const taken = revealed.filter(matches);
for (const card of taken) context.game.takeCard(player.deck, player.hand, card);
const rest = revealed.filter(card =>!taken.includes(card));
if (action.remainder === "discard") for (const card of rest) context.game.takeCard(player.deck, player.discard, card);
if (action.remainder === "shuffle") {
for (let i = player.deck.length - 1; i > 0; i--) {
const j = Math.floor(Math.random() * (i + 1));
[player.deck[i], player.deck[j]] = [player.deck[j], player.deck[i]];
}
}
return true;
};
}
if (kind === "reveal-discard-rage-advance") {
object(action, ["kind", "player", "count", "ragePerFilter", "advanceIcon", "advanceTo"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const count = countOf(action, path);
const matches = cardFilter(action.ragePerFilter, path + ".ragePerFilter");
return context => {
const player = getPlayer(context);
const milled = context.game.mill(player, count);
context.game.gainRage(player, milled.filter(matches).length);
if (milled.some(card => card.def.advance_icon === action.advanceIcon) &&
player.monster.area < action.advanceTo) {
context.game.advanceMonster(player, action.advanceTo - player.monster.area, null, context.owner);
}
return true;
};
}
if (kind === "scry") {
object(action, ["kind", "player", "count", "mode"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const count = countOf(action, path);
if (!["top-or-discard", "reorder-discard"].includes(action.mode)) throw new TypeError(path + ".mode 無效");
return async context => {
const player = getPlayer(context);
const looked = player.deck.slice(0, count);
if (!looked.length) return true;
if (action.mode === "top-or-discard") {
const card = looked[0];
const req = { kind: "choose-option", player: player.idx,
prompt: "牌庫頂：「" + card.def.name_zh + "」",
options: [{ id: "keep", label: "放回牌庫頂", num: card.num, name_zh: card.def.name_zh, image: card.def.image},
{ id: "discard", label: "置入棄牌區", num: card.num, name_zh: card.def.name_zh, image: card.def.image}]};
if ((await context.game.chooseOrDefault(req, req.options[0]))?.id === "discard") {
context.game.takeCard(player.deck, player.discard, card);
}
return true;
}
const chosen = [];
let candidates = looked.slice();
while (candidates.length) {
const card = await context.game.chooseCard(player, candidates,
"選擇要放在牌庫頂的下一張（略過則其餘置入棄牌區）", true);
if (!card) break;
chosen.push(card);
candidates = candidates.filter(candidate => candidate!== card);
}
for (const card of looked) player.deck.splice(player.deck.indexOf(card), 1);
player.deck.unshift(...chosen);
player.discard.push(...candidates);
return true;
};
}
if (kind === "choice") {
object(action, ["kind", "options"], path);
if (!Array.isArray(action.options) ||!action.options.length) throw new TypeError(path + ".options 須為非空陣列");
const options = action.options.map((option, i) => {
const at = path + ".options[" + i + "]";
object(option, ["label", "actions", "when"], at);
return { id: String(i), label: text(option.label, at + ".label"),
when: option.when === undefined? null: compileCondition(option.when, at + ".when", undefined),
steps: compileActions(option.actions, at + ".actions")};
});
return async context => {
const available = options.filter(option =>!option.when || option.when(context));
if (!available.length) return true;
const req = { kind: "choose-option", player: context.owner.idx, prompt: "選擇 1 項執行",
options: available.map(({ id, label}) => ({ id, label, num: context.card.num, name_zh: context.card.def.name_zh, image: context.card.def.image}))};
const answer = await context.game.chooseOrDefault(req, req.options[0]);
const selected = available.find(option => option.id === answer?.id) || available[0];
for (const step of selected.steps) if (await step(context) === false) break;
return true;
};
}
if (kind === "destroy-by-reveal-grades") {
object(action, ["kind", "player", "count"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const count = countOf(action, path);
return context => {
const player = getPlayer(context);
const opponent = context.game.opp(player);
const milled = context.game.mill(player, count);
const grades = new Set(milled.map(card => card.def.grade));
for (const area of AREAS) {
if (grades.has(area) && opponent.areas[area]) context.game.destroyBattle(opponent, area, context.owner, "effect", context.card);
}
if (grades.has(opponent.monster.area)) {
context.game.moveMonsterBack(opponent, opponent.monster.area - 1, context.owner);
}
return true;
};
}
if (kind === "destroy-by-discard-colors") {
object(action, ["kind", "player"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
return context => {
const player = getPlayer(context);
const opponent = context.game.opp(player);
const colors = new Set(player.discard.filter(card => card.def.kind === "交戦")
.flatMap(card => colorsOf(card.def)));
for (let i = 0; i < colors.size; i++) {
const area = AREAS.find(candidate => opponent.areas[candidate]);
if (!area) break;
context.game.destroyBattle(opponent, area, context.owner, "effect", context.card);
}
return true;
};
}
if (kind === "discard-under") {
object(action, ["kind", "optional", "loseRage"], path);
const optional = bool(action.optional, path + ".optional", true);
return async context => {
const stack = sourceStack(context);
if (!stack) return true;
const under = stack.slice(0, stack.indexOf(context.card));
if (!under.length) return true;
if (optional) {
const req = { kind: "yes-no", player: context.owner.idx, prompt: "要捨棄這張卡下方的全部卡片嗎？"};
if (!(await context.game.chooseOrDefault(req, { yes: false}))?.yes) return true;
}
stack.splice(0, under.length);
context.owner.discard.push(...under);
if (action.loseRage) context.game.lowerRage(context.game.opp(context.owner), action.loseRage, context.owner);
return true;
};
}
if (kind === "retrigger-monster-appearance") {
object(action, ["kind"], path);
return context => {
const { game, owner} = context;
const card = top(owner.monster.stack);
if (card.def.effects?.some(tag => tag.startsWith("appear_"))) {
game.queueAbility(owner, "「" + card.def.name_zh + "」", () => game.onMonsterAppear(owner, card), card);
}
game.queueCardEffects("monster-appeared", owner, card, { area: owner.monster.area, origin: "retrigger"});
return true;
};
}
if (kind === "destroy-area-cluster") {
object(action, ["kind", "player", "gradeMax"], path);
const getPlayer = playerFor(action.player, path + ".player");
return async context => {
const victim = getPlayer(context);
const area = await context.game.chooseArea(context.owner, AREAS, "指定對手 1 個區域", false, false, victim);
if (area === null) return true;
for (const target of AREAS.filter(a => a === area || adjacent(a, area))) {
if (target < 1 || target > 8 || !victim.areas[target]) continue;
if (action.gradeMax === undefined || context.game.battleGrade(victim, target) <= action.gradeMax) {
context.game.destroyBattle(victim, target, context.owner, "effect", context.card);
}
}
return true;
};
}
if (kind === "reveal-area-take-icon") {
object(action, ["kind", "player", "advanceIcon", "optional"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const optional = bool(action.optional, path + ".optional", true);
return async context => {
const player = getPlayer(context);
if (optional) {
const req = { kind: "yes-no", player: player.idx,
prompt: "要公開牌庫頂 " + sourceArea(context) + " 張牌嗎？（之後破壞自己全部交戰卡）"};
if (!(await context.game.chooseOrDefault(req, { yes: false}))?.yes) return true;
}
const revealed = player.deck.slice(0, sourceArea(context));
if (revealed.length) {
context.game.logMsg(player.idx, "公開牌庫頂：" +
revealed.map(card => card.def.name_zh + "（" + card.num + "）").join("、") + "。");
}
const candidates = revealed.filter(card => card.def.advance_icon === action.advanceIcon);
const taken = candidates.length?
await context.game.chooseCard(player, candidates, "選擇 1 張進攻圖示 " + action.advanceIcon + " 的卡加入手牌", false): null;
if (taken) context.game.takeCard(player.deck, player.hand, taken);
for (let i = player.deck.length - 1; i > 0; i--) {
const j = Math.floor(Math.random() * (i + 1));
[player.deck[i], player.deck[j]] = [player.deck[j], player.deck[i]];
}
for (const area of AREAS) if (player.areas[area]) context.game.destroyBattle(player, area, context.owner, "effect", context.card);
return true;
};
}
if (kind === "destroy-source") {
object(action, ["kind"], path);
return context => {
const area = context.game.battleAreaOf(context.owner, context.card);
if (area) context.game.destroyBattle(context.owner, area, context.owner, "effect", context.card);
return true;
};
}
if (kind === "mill-destroy-by-grade") {
object(action, ["kind", "count"], path);
const count = countOf(action, path);
return async context => {
const { game, owner} = context;
const opponent = game.opp(owner);
const milled = game.mill(owner, count);
for (const card of milled) {
const grade = card.def.grade;
if (typeof grade!== "number") continue;
const options = AREAS.filter(area => opponent.areas[area] &&
game.battleGrade(opponent, area) <= grade).map(area => ({ area,
grade: game.battleGrade(opponent, area),
num: top(opponent.areas[area]).num, name_zh: top(opponent.areas[area]).def.name_zh,
image: top(opponent.areas[area]).def.image,
label: "區域 " + area + "「" + top(opponent.areas[area]).def.name_zh + "」"}));
if (!options.length) continue;
const selected = await chooseDestroyTargets(context, opponent, options, 0, 1, Infinity,
"選擇要破壞的交戰卡（等級 " + grade + " 以下）");
for (const area of selected) game.destroyBattle(opponent, area, owner, "effect", context.card);
}
return true;
};
}
if (kind === "reveal-monster-deck-iv") {
object(action, ["kind", "keywordsAny"], path);
const keywords = textList(action.keywordsAny, path + ".keywordsAny");
return context => {
const { game, owner} = context;
const iv = owner.monsterDeck.find(card => card.def.grade === 4);
if (!iv) return true;
game.logMsg(owner.idx, "公開怪獸牌組等級IV「" + iv.def.name_zh + "」。");
if ((iv.def.keywords || []).some(k => keywords.includes(k))) game.drawCards(owner, 1, context.card);
return true;
};
}
if (kind === "destroy-same-column-chosen") {
object(action, ["kind", "filter"], path);
const matches = cardFilter(action.filter, path + ".filter");
return async context => {
const { game, owner} = context;
const own = AREAS.filter(area => {
const card = top(owner.areas[area]);
return card && matches({ def: {...card.def, grade: game.battleGrade(owner, area)}});
});
if (!own.length) return true;
const area = await game.chooseArea(owner, own, "選擇自己的交戰卡", false, true, owner);
if (area === null) return true;
const opponent = game.opp(owner);
for (const target of AREAS.filter(a => sameColumn(a, area))) {
if (opponent.areas[target]) game.destroyBattle(opponent, target, owner, "effect", context.card);
}
return true;
};
}
if (kind === "reveal-two-trait-difference") {
// Batch 6 BP02-080: reveal top 2; if their trait sets differ at all, both
// go to hand, otherwise both go to the discard.
object(action, ["kind", "player"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
return context => {
const player = getPlayer(context);
const revealed = player.deck.slice(0, 2);
if (revealed.length) {
context.game.logMsg(player.idx, "公開牌庫頂：" +
revealed.map(card => card.def.name_zh + "（" + card.num + "）").join("、") + "。");
}
let differ = false;
if (revealed.length === 2) {
const a = new Set(revealed[0].def.traits || []);
const b = new Set(revealed[1].def.traits || []);
differ = [...a].some(t =>!b.has(t)) || [...b].some(t =>!a.has(t));
}
const destination = differ? player.hand: player.discard;
for (const card of revealed) context.game.takeCard(player.deck, destination, card);
return true;
};
}
if (kind === "search-stack-on-source") {
// Batch 6 BP03-047: search the deck for up to 1 matching card, stack it on
// top of the source battle card and make it appear; shuffle afterwards
// whether or not a card was found.
object(action, ["kind", "player", "filter", "optional"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const matches = cardFilter(action.filter, path + ".filter");
const optional = bool(action.optional, path + ".optional", true);
return async context => {
const { game, owner} = context;
const player = getPlayer(context);
const area = game.battleAreaOf(owner, context.card);
if (area) {
const found = await game.chooseCard(player, player.deck.filter(matches),
"從牌庫選最多 1 張卡疊在「" + context.card.def.name_zh + "」上出現", optional);
const stack = owner.areas[area];
if (found && stack && top(stack) === context.card &&
game.takeCard(player.deck, [], found)) {
stack.push(found);
found.origin = "deck";
game.logMsg(player.idx, "將「" + found.def.name_zh + "」疊在「" +
context.card.def.name_zh + "」上出現。");
game.queueBattleAppear(owner, found, false, "deck");
} else if (found) {
player.deck.unshift(found);
}
}
for (let i = player.deck.length - 1; i > 0; i--) {
const j = Math.floor(Math.random() * (i + 1));
[player.deck[i], player.deck[j]] = [player.deck[j], player.deck[i]];
}
return true;
};
}

if (kind === "reveal-take-or-appear") {
// Batch 7 BP04-077: reveal the top N, take up to 1 matching card to hand;
// a named card may appear in the given area instead. Rest to the discard.
object(action, ["kind", "player", "count", "filter", "appearNamesJp", "area", "optional"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const count = countOf(action, path);
const matches = cardFilter(action.filter, path + ".filter");
const appearNames = textList(action.appearNamesJp, path + ".appearNamesJp");
const optional = bool(action.optional, path + ".optional", true);
if (!AREAS.includes(action.area)) throw new TypeError(path + ".area 無效");
return async context => {
const { game} = context;
const player = getPlayer(context);
const revealed = player.deck.slice(0, count);
if (revealed.length) {
game.logMsg(player.idx, "公開牌庫頂：" +
revealed.map(card => card.def.name_zh + "（" + card.num + "）").join("、") + "。");
}
const candidates = revealed.filter(matches);
const taken = candidates.length?
await game.chooseCard(player, candidates, "選擇最多 1 張加入手牌", optional): null;
let appeared = false;
if (taken && appearNames.some(name => taken.def.name_jp === name) &&
game.battleAreas(player, taken).includes(action.area)) {
const req = { kind: "yes-no", player: player.idx,
prompt: "改為使「" + taken.def.name_zh + "」在區域 " + action.area + " 出現嗎？"};
if ((await game.chooseOrDefault(req, { yes: false}))?.yes &&
player.deck.includes(taken) && game.battleAreas(player, taken).includes(action.area)) {
player.deck.splice(player.deck.indexOf(taken), 1);
game.placeBattle(player, taken, action.area, "deck");
appeared = true;
}
}
if (taken &&!appeared) game.takeCard(player.deck, player.hand, taken);
for (const card of revealed) {
if (card!== taken) game.takeCard(player.deck, player.discard, card);
}
return true;
};
}
if (kind === "reveal-appear-all") {
// Batch 7 BP04-079: reveal the top N and make every matching battle card
// appear (areas chosen one by one); the rest go to the discard.
object(action, ["kind", "player", "count", "filter"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
const count = countOf(action, path);
const matches = cardFilter(action.filter, path + ".filter");
return async context => {
const { game} = context;
const player = getPlayer(context);
const revealed = player.deck.slice(0, count);
if (revealed.length) {
game.logMsg(player.idx, "公開牌庫頂：" +
revealed.map(card => card.def.name_zh + "（" + card.num + "）").join("、") + "。");
}
for (const card of revealed.filter(matches)) {
if (!player.deck.includes(card)) continue;
const areas = game.battleAreas(player, card);
if (!areas.length) continue;
const area = await game.chooseArea(player, areas,
"選擇「" + card.def.name_zh + "」出現的區域", false, true);
if (area === null ||!player.deck.includes(card)) continue;
player.deck.splice(player.deck.indexOf(card), 1);
game.placeBattle(player, card, area, "deck");
}
for (const card of revealed) game.takeCard(player.deck, player.discard, card);
return true;
};
}
if (kind === "mill-appear-if-grade-le-monster-area") {
// Batch 7 BP05-051: mill 1; if it is a battle card whose grade is at most
// your monster's area number, make it appear.
object(action, ["kind", "player"], path);
const getPlayer = playerFor(action.player?? "owner", path + ".player");
return async context => {
const { game} = context;
const player = getPlayer(context);
const milled = game.mill(player, 1);
const card = milled[0];
if (card && card.def.kind === "交戦" && card.def.grade <= player.monster.area &&
player.discard.includes(card)) {
const area = await game.chooseArea(player, game.battleAreas(player, card),
"選擇「" + card.def.name_zh + "」出現的區域", false, true);
if (area!== null && player.discard.includes(card)) {
player.discard.splice(player.discard.indexOf(card), 1);
game.placeBattle(player, card, area, "discard");
}
}
return true;
};
}
if (kind === "shuffle-hands-into-decks") {
// Batch 7 BP05-054: each player returns their whole hand to their deck and
// shuffles; then the opponent draws until they have drawOpponentTo cards.
object(action, ["kind", "drawOpponentTo"], path);
if (!Number.isSafeInteger(action.drawOpponentTo) || action.drawOpponentTo < 0) {
throw new TypeError(path + ".drawOpponentTo 須為非負整數");
}
return context => {
const { game, owner} = context;
for (const player of game.state.players) {
player.deck.push(...player.hand.splice(0));
shuffleDeck(player);
game.logMsg(player.idx, "將全部手牌放回牌庫並重洗。");
}
const opponent = game.opp(owner);
const need = Math.max(0, action.drawOpponentTo - opponent.hand.length);
if (need) game.logMsg(opponent.idx, "抽 " + game.drawCards(opponent, need, context.card) + " 張牌。");
return true;
};
}
if (kind === "move-monster-vertical") {
// Batch 7 BP04-078: move the opponent monster in areas 3-5 vertically
// (3->8, 4->7, 5->6); battle cards in between are not destroyed, the
// destination area's battle card is crushed as usual.
object(action, ["kind", "player"], path);
const getPlayer = playerFor(action.player?? "opponent", path + ".player");
return context => {
const { game, owner} = context;
const player = getPlayer(context);
const destination = FRONT_BACK[player.monster.area];
if (!destination || destination < player.monster.area) return true;
if (game.blockedEffectMovement(player, owner)) return true;
const from = player.monster.area;
player.monster.area = destination;
game.logMsg(player.idx, "的怪獸從區域 " + from + " 縱向移動至區域 " + destination + "。");
game.destroyBattle(player, destination, player, "crush");
return true;
};
}
throw new TypeError(path + ".kind 為未知動作");
}

function compileActions(actions, path, target = null) {
if (!Array.isArray(actions) ||!actions.length) throw new TypeError(path + " 不可為空");
return actions.map((action, i) => compileAction(action, path + "[" + i + "]", target, i));
}

function compileEffect(def, index) {
const path = "effectDefinitions[" + index + "]";
object(def, ["trigger", "label", "when", "canResolve", "select", "actions"], path);
if (!triggers.has(def.trigger)) throw new TypeError(path + ".trigger 為未知觸發時機");
if (def.label!== undefined && typeof def.label!== "string") throw new TypeError(path + ".label 須為文字");
if (!Array.isArray(def.actions) ||!def.actions.length) throw new TypeError(path + ".actions 不可為空");
function conditions(key) {
if (def[key] === undefined) return;
const at = path + "." + key;
if (!Array.isArray(def[key])) throw new TypeError(at + " 須為陣列");
const checks = Array.from(def[key], (item, i) => compileCondition(item, at + "[" + i + "]", def.trigger));
return context => checks.every(check => check(context));
}
const target = def.select === undefined? null: compileSelection(def.select, path + ".select");
const actions = compileActions(def.actions, path + ".actions", target);
if (target && !["discard-selected", "destroy-selected"].includes(def.actions[0].kind)) {
throw new TypeError(path + ".select 需要對應的首個動作");
}
return {
trigger: def.trigger, label: def.label,
when: conditions("when"), canResolve: conditions("canResolve"),
choose: target?.choose,
async resolve(context, selection) {
const { game} = context;
const state = game.state;
for (const action of actions) {
if (game.state!== state || state.over) break;
if (await action(context, selection) === false) break;
}
},
};
}

function compile(definitions) {
if (!Array.isArray(definitions) ||!definitions.length) throw new TypeError("effectDefinitions 須為非空陣列");
return Array.from(definitions, compileEffect);
}

const api = { compile, triggers};
if (typeof module!== "undefined" && module.exports) module.exports = api;
else root.GodzillaEffectDefinitions = api;
})(typeof window!== "undefined"? window: globalThis);
