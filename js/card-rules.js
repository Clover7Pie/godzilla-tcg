/* Deck construction and battle availability for the card catalog. */
(function (root) {
  "use strict";

  const effectDefinitions = typeof module !== "undefined" && module.exports ?
    require("./effect-definitions.js") : root.GodzillaEffectDefinitions;

  const RESONANCE = {
    "BP03-006": { colors: ["赤", "青"], monsters: ["武器", "機械"], battles: ["武器", "機械"] },
    "BP03-018": { colors: ["青", "緑"], monsters: ["摩斯拉"], minStrategies: 10 },
    "BP03-024": { colors: ["緑", "赤"], monsters: ["護國聖獸"], minBattleGrade: 5 },
    "BP04-031": { colors: ["赤", "青", "緑"], battles: ["最後戰役"] },
  };

  function isToken(card) { return (card.traits || []).includes("衍生物"); }
  function hasReign(card) { return /^【君臨】/u.test(card.text_jp || ""); }
  function colorsOf(card) { return card.colors || (card.color || "").split("/").filter(Boolean); }
  function label(card) { return (card.id || card.number) + " " + (card.name_zh || card.name_jp || card.kind_zh); }

  function maxCopies(card) {
    if (card.number === "BP01-077") return 1;
    if (/これはデッキに好きな枚数入れてよい/u.test(card.text_jp || "")) return Infinity;
    return 4;
  }

  function isBattleReady(card) {
    const compiled = cardEffectRules(card);
    if (compiled) return !compiled.error;
    return !card.text_jp?.trim() || card.effects?.length > 0 ||
      (card.id || card.number) === "SD01-008";
  }

  function cardEffectRules(card) {
    if (card.effectDefinitions === undefined) return null;
    if (!effectDefinitions) return { error: "共用效果模組未載入" };
    try {
      return { rules: effectDefinitions.compile(card.effectDefinitions) };
    } catch (error) {
      return { error: error.message };
    }
  }

  function deckPlacementProblem(card, isMonsterDeck) {
    if (isToken(card)) return "衍生物不能放入牌組（" + label(card) + "）";
    if (card.kind === "怒り") return "怒氣卡不能放入牌組（" + label(card) + "）";
    if (!isMonsterDeck && hasReign(card)) return "【君臨】只能放入怪獸牌組（" + label(card) + "）";
    if (isMonsterDeck && (card.kind !== "怪獣" || ![1, 2, 3, 4].includes(card.grade))) {
      return "怪獸牌組只能放入等級Ⅰ至Ⅳ的怪獸卡（" + label(card) + "）";
    }
    return null;
  }

  function entries(map, catalog, deckName, problems) {
    if (!map || typeof map !== "object" || Array.isArray(map)) {
      problems.push(deckName + "格式不正確");
      return [];
    }
    return Object.entries(map).flatMap(function ([id, count]) {
      const card = Object.hasOwn(catalog, id) && catalog[id];
      if (!card || !Number.isSafeInteger(count) || count < 1) {
        problems.push(deckName + "含無效的卡片或張數（" + id + "）");
        return [];
      }
      return [{ card, count }];
    });
  }

  function validateDeck(deck, catalog, partial = false) {
    const problems = [];
    const main = entries(deck.main_deck, catalog, "主牌組", problems);
    const monsters = entries(deck.monster_deck, catalog, "怪獸牌組", problems);
    const sum = (list) => list.reduce((total, entry) => total + entry.count, 0);
    const mainCount = sum(main);
    const monsterCount = sum(monsters);
    if (mainCount > 50 || (!partial && mainCount !== 50)) problems.push("主牌組需要正好 50 張（目前 " + mainCount + " 張）");
    if (monsterCount > 4 || (!partial && monsterCount !== 4)) problems.push("怪獸牌組需要正好 4 張（目前 " + monsterCount + " 張）");
    const grades = new Set();
    for (const {card, count} of monsters) {
      const issue = deckPlacementProblem(card, true);
      if (issue) {
        problems.push(issue);
      } else {
        if (grades.has(card.grade) || count !== 1) problems.push("怪獸牌組的等級 " + card.grade + " 只能放 1 張");
        grades.add(card.grade);
      }
    }
    if (!partial && grades.size !== 4) problems.push("怪獸牌組的等級Ⅰ、Ⅱ、Ⅲ、Ⅳ各需 1 張");
    const advance2 = sum(main.filter(({card}) => card.advance_icon === 2));
    if (advance2 > 10) problems.push("主牌組的進攻圖示 2 最多 10 張（目前 " + advance2 + " 張）");

    const grade1 = monsters.find(({card}) => card.kind === "怪獣" && card.grade === 1)?.card;
    const resonance = grade1 && RESONANCE[grade1.number];
    const colors = resonance?.colors || (grade1 && colorsOf(grade1));
    const copies = new Map();
    for (const {card, count} of [...main, ...monsters]) {
      const group = copies.get(card.number) || { count: 0, max: maxCopies(card) };
      group.count += count;
      group.max = Math.max(group.max, maxCopies(card));
      copies.set(card.number, group);
      if (colors && !colorsOf(card).some(color => color === "白" || colors.includes(color))) {
        problems.push("卡片顏色與等級Ⅰ怪獸不符（" + label(card) + "）");
      }
      const traits = card.kind === "怪獣" ? resonance?.monsters : card.kind === "交戦" ? resonance?.battles : null;
      if (traits && !traits.some(trait => card.traits.includes(trait))) {
        problems.push("【共鳴】要求《" + traits.join("》或《") + "》（" + label(card) + "）");
      }
      if (card.kind === "交戦" && resonance?.minBattleGrade && card.grade < resonance.minBattleGrade) {
        problems.push("【共鳴】的交戰卡須為等級 " + resonance.minBattleGrade + " 以上（" + label(card) + "）");
      }
    }
    for (const {card} of main) {
      const issue = deckPlacementProblem(card, false);
      if (issue) problems.push(issue);
    }
    for (const [number, {count, max}] of copies) {
      if (count > max) problems.push("卡號 " + number + " 合計 " + count + " 張（最多 " + max + " 張）");
    }
    if (!partial && resonance?.minStrategies &&
        sum(main.filter(({card}) => card.kind === "戦略")) < resonance.minStrategies) {
      problems.push("【共鳴】至少需要 " + resonance.minStrategies + " 張戰略卡");
    }
    return problems;
  }

  function battleDeckProblems(deck, catalog) {
    const problems = validateDeck(deck, catalog);
    const ids = new Set([...Object.keys(deck.main_deck || {}), ...Object.keys(deck.monster_deck || {})]);
    for (const id of ids) {
      const card = Object.hasOwn(catalog, id) && catalog[id];
      if (!card || isToken(card)) continue;
      const compiled = cardEffectRules(card);
      if (compiled?.error) problems.push("卡效資料無效（" + label(card) + "） " + compiled.error);
      else if (!compiled && !isBattleReady(card)) problems.push("卡效尚未完整支援（" + label(card) + "）");
    }
    return problems;
  }

  const api = { isToken, hasReign, colorsOf, maxCopies, isBattleReady, deckPlacementProblem, validateDeck, battleDeckProblems,
    cardEffectRules, effectTriggers: effectDefinitions?.triggers };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.GodzillaCardRules = api;
})(typeof window !== "undefined" ? window : globalThis);
