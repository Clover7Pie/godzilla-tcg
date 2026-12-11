/* Compile structured effect data to the shared engine's trusted rule interface. */
(function (root) {
  "use strict";

  const triggers = new Set([
    "battle-appeared", "monster-appeared", "strategy-placed", "battle-destroyed", "monster-advanced",
    "main-start", "repel-start", "end-start",
  ]);
  const metrics = new Map([
    ["handSize", player => player.hand.length],
    ["monsterArea", player => player.monster.area],
    ["rage", player => player.monster.rage],
  ]);
  const eventFields = new Map([
    ["battle-appeared", ["area"]], ["monster-appeared", ["area"]], ["battle-destroyed", ["area"]],
    ["monster-advanced", ["from", "to"]], ["strategy-placed", ["slot"]],
  ]);
  const counters = new Map([
    ["draw", ({ game }, player, count) => game.drawCards(player, count)],
    ["gain-rage", ({ game }, player, count) => game.gainRage(player, count)],
    ["lose-rage", ({ game, owner }, player, count) => game.lowerRage(player, count, owner)],
    ["mill", ({ game }, player, count) => game.mill(player, count)],
  ]);

  function object(value, keys, path) {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(path + " 須為物件");
    for (const key of Object.keys(value)) {
      if (!keys.includes(key)) throw new TypeError(path + "." + key + " 為未知欄位");
    }
  }

  function playerFor(side, path) {
    if (side === "owner") return ({ owner }) => owner;
    if (side === "opponent") return ({ game, owner }) => game.opp(owner);
    throw new TypeError(path + " 須為 owner 或 opponent");
  }

  function range(bounds, path) {
    object(bounds, ["min", "max"], path);
    const { min, max } = bounds;
    if ((min === undefined && max === undefined) ||
        [min, max].some(value => value !== undefined && (!Number.isSafeInteger(value) || value < 0)) ||
        (min !== undefined && max !== undefined && min > max)) throw new TypeError(path + " 的範圍無效");
    return value => Number.isFinite(value) && value >= (min ?? 0) && value <= (max ?? Infinity);
  }

  function countOf(action, path) {
    if (!Number.isSafeInteger(action.count) || action.count <= 0) throw new TypeError(path + ".count 須為正整數");
    return action.count;
  }

  function cardFilter(def, path) {
    object(def, ["kind", "trait", "grade"], path);
    const { kind, trait, grade } = def;
    for (const field of ["kind", "trait"]) {
      if (Object.hasOwn(def, field) && (typeof def[field] !== "string" || !def[field].trim())) {
        throw new TypeError(path + "." + field + " 須為非空文字");
      }
    }
    const matchesGrade = grade === undefined ? () => true : range(grade, path + ".grade");
    return ({ def: card }) => (kind === undefined || card.kind === kind) &&
      (trait === undefined || card.traits?.includes(trait)) && matchesGrade(card.grade);
  }

  function compileZoneAction(action, path) {
    const { kind } = action;
    const reveal = kind === "reveal-top";
    const keys = ["kind", "player", "filter", "optional"];
    object(action, reveal ? [...keys, "count", "remainder"] : keys, path);
    const getPlayer = playerFor(action.player, path + ".player");
    const matches = action.filter === undefined ? () => true : cardFilter(action.filter, path + ".filter");
    const optional = action.optional === undefined ? !reveal : action.optional;
    if (typeof optional !== "boolean") throw new TypeError(path + ".optional 須為布林值");
    if (reveal) {
      const count = countOf(action, path);
      const { remainder } = action;
      if (!["keep", "discard", "shuffle"].includes(remainder)) throw new TypeError(path + ".remainder 為未知處理方式");
      return context => context.game.resolveReveal(getPlayer(context), count, [matches], remainder, optional);
    }
    if (kind === "search-deck") return context => context.game.searchDeckToHand(getPlayer(context), matches, "從牌庫選一張牌", optional);
    return async context => {
      const { game } = context;
      const state = game.state;
      const player = getPlayer(context);
      const card = await game.chooseCard(player, player.discard.filter(matches), "從棄牌區選一張牌", optional);
      if (card && state === game.state && !state.over && game.takeCard(player.discard, player.hand, card)) {
        game.logMsg(player.idx, "將棄牌區的「" + card.def.name_zh + "」（" + card.num + "）加入手牌。");
      }
    };
  }

  function compileCondition(def, path, trigger) {
    if (def?.event !== undefined) {
      object(def, ["event", "range"], path);
      if (!eventFields.get(trigger)?.includes(def.event)) throw new TypeError(path + ".event 與觸發時機不符");
      const matches = range(def.range, path + ".range");
      return ({ event }) => matches(event[def.event]);
    }
    object(def, ["player", "metric", "range"], path);
    const getPlayer = playerFor(def.player, path + ".player");
    const measure = metrics.get(def.metric);
    if (!measure) throw new TypeError(path + ".metric 為未知條件");
    const matches = range(def.range, path + ".range");
    return context => matches(measure(getPlayer(context)));
  }

  function compileSelection(def, path) {
    object(def, ["kind", "player", "grade", "optional"], path);
    const { kind, optional = false } = def;
    if (!["hand-card", "battle-area"].includes(kind)) throw new TypeError(path + ".kind 為未知目標");
    if (typeof optional !== "boolean") throw new TypeError(path + ".optional 須為布林值");
    const getPlayer = playerFor(def.player, path + ".player");
    const matches = def.grade === undefined ? () => true : range(def.grade, path + ".grade");
    if (kind === "hand-card") return {
      kind,
      async choose(context) {
        const player = getPlayer(context);
        // The player whose hand is being inspected chooses the card.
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
        const { game, owner } = context;
        const player = getPlayer(context);
        const targets = new Map(Object.entries(player.areas).filter(([area, stack]) =>
          stack && matches(game.battleGrade(player, Number(area)))).map(([area, stack]) => [Number(area), stack.at(-1)]));
        const area = await game.chooseArea(owner, [...targets.keys()], "選擇交戰區域", optional, false, player);
        return targets.has(area) ? { area, card: targets.get(area) } : null;
      },
      apply(context, { area, card }) {
        const player = getPlayer(context);
        return player.areas[area]?.at(-1) === card && matches(context.game.battleGrade(player, area)) &&
          context.game.destroyBattle(player, area, context.owner);
      },
    };
  }

  function compileEffect(def, index) {
    const path = "effectDefinitions[" + index + "]";
    object(def, ["trigger", "label", "when", "canResolve", "select", "actions"], path);
    if (!triggers.has(def.trigger)) throw new TypeError(path + ".trigger 為未知觸發時機");
    if (def.label !== undefined && typeof def.label !== "string") throw new TypeError(path + ".label 須為文字");
    if (!Array.isArray(def.actions) || !def.actions.length) throw new TypeError(path + ".actions 不可為空");
    function conditions(key) {
      if (def[key] === undefined) return;
      const at = path + "." + key;
      if (!Array.isArray(def[key])) throw new TypeError(at + " 須為陣列");
      const checks = Array.from(def[key], (item, i) => compileCondition(item, at + "[" + i + "]", def.trigger));
      return context => checks.every(check => check(context));
    }
    const target = def.select === undefined ? null : compileSelection(def.select, path + ".select");
    const actions = Array.from(def.actions, (action, i) => {
      const at = path + ".actions[" + i + "]";
      const kind = action?.kind;
      if (kind === "discard-selected" || kind === "destroy-selected") {
        object(action, ["kind"], at);
        const requiredTarget = kind === "discard-selected" ? "hand-card" : "battle-area";
        if (i !== 0 || target?.kind !== requiredTarget) throw new TypeError(at + " 須為首個動作並搭配 " + requiredTarget);
        return target.apply;
      }
      if (["search-deck", "reveal-top", "recover-discard"].includes(kind)) return compileZoneAction(action, at);
      object(action, ["kind", "player", "count"], at);
      const execute = counters.get(kind);
      if (!execute) throw new TypeError(at + ".kind 為未知動作");
      const getPlayer = playerFor(action.player, at + ".player");
      const count = countOf(action, at);
      return context => execute(context, getPlayer(context), count);
    });
    if (target && !["discard-selected", "destroy-selected"].includes(def.actions[0].kind)) {
      throw new TypeError(path + ".select 需要對應的首個動作");
    }
    return {
      trigger: def.trigger, label: def.label,
      when: conditions("when"), canResolve: conditions("canResolve"),
      choose: target?.choose,
      async resolve(context, selection) {
        const { game } = context;
        const state = game.state;
        for (const action of actions) {
          if (game.state !== state || state.over) break;
          if (await action(context, selection) === false) break;
        }
      },
    };
  }

  function compile(definitions) {
    if (!Array.isArray(definitions) || !definitions.length) throw new TypeError("effectDefinitions 須為非空陣列");
    return Array.from(definitions, compileEffect);
  }

  const api = { compile, triggers };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GodzillaEffectDefinitions = api;
})(typeof window !== "undefined" ? window : globalThis);
