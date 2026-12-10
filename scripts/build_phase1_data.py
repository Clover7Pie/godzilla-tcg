# -*- coding: utf-8 -*-
"""Build Phase 1 data files for the Godzilla TCG web game."""
import argparse
import collections
import json
import re
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parents[1] / "data"
OFFICIAL = Path("/home/hatch/workspace/goals/godzilla-card-game-research/files/godzilla-cardlist-1272.json")
TRANSLATIONS = DATA_DIR / "card_translations.json"


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8-sig"))


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")


def official_path(description):
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("official_json", type=Path, nargs="?", default=OFFICIAL,
                        help="Path to the exported Japanese official card list")
    return parser.parse_args().official_json


def base_num(n):
    return re.sub(r"\++$", "", n)


def japanese_text(raw):
    return (raw or "").replace("⁅", "【").replace("＠⁆", "】")


TRAIT_ZH = {
    "GODZILLA": "哥吉拉", "KING_GHIDORAH": "王者基多拉", "DESTOROYAH": "戴斯特洛伊亞",
    "MOTHRA": "摩斯拉", "BATTRA": "巴特拉", "MECHAGODZILLA": "機械哥吉拉",
    "SUPER_X": "超級X", "WEAPON": "武器", "BOAT": "船", "CITY": "城市",
    "DORAT": "多拉特", "GODZILLASAURUS": "哥吉拉龍", "LITTLE_GODZILLA": "小哥吉拉",
    "BABY_GODZILLA": "哥吉拉寶寶", "RODAN": "拉頓", "MINUS_ZERO": "-0.0",
    "TWENTY_THIRD_CENTURY": "23世紀",
}
COLOR_ZH = {"赤": "紅", "青": "藍", "緑": "綠", "白": "白"}
KIND_ZH = {"怪獣": "怪獸", "交戦": "交戰", "戦略": "戰略", "怒り": "怒氣"}

# Effect tags implemented by the game engine.
EFFECTS = {
    "SD01-001": [],
    "SD01-002": ["advance_search_burst3"],
    "SD01-003": ["threat_rage2_5000"],
    "SD01-004": ["advance_opp_discard2_if_rage2"],
    "SD01-005": ["burst1", "appear_opp_discard_to_4"],
    "SD01-006": ["burst2", "appear_destroy_le4"],
    "SD01-007": ["burst3", "appear_destroy_same_col"],
    "SD01-008": [],
    "SD01-009": ["cp_awaken4"],
    "SD01-010": ["cp_area8_aura"],
    "SD01-011": ["appear_opp_rage_minus1_if_rage2", "to_bottom_on_destroy"],
    "SD01-012": ["cp_area8_3000", "to_bottom_on_destroy", "move_on_own_monster_appear"],
    "SD01-013": ["strat_rage_trigger_destroy_le6"],
    "SD01-014": ["strat_search_godzilla_battle"],
    "SD01-015": ["strat_opp_discard_to_2"],
    "PR-004": ["strat_destroy_same_col"],
    "SD02-001": [],
    "SD02-002": ["appear_destroy_le4"],
    "SD02-003": ["appear_revive_evolve2"],
    "SD02-004": ["advance_discard_destroy"],
    "SD02-005": ["advance_opp_rage_minus1"],
    "SD02-006": ["threat_per_opp_strategy"],
    "SD02-007": ["evolve_mothra5"],
    "SD02-008": ["evolve_battra6"],
    "SD02-009": ["appear_rage_minus1_if_area8"],
    "SD02-010": ["appear_draw1_if_evolved"],
    "SD02-011": ["cp_awaken6"],
    "SD02-012": ["cp_grade4_same_col"],
    "SD02-013": [],
    "SD02-014": ["strat_evolve_one"],
    "SD02-015": ["strat_destroy_area_adj"],
    "SD03-001": ["advance_rage_plus1_if_discarded"],
    "SD03-002": ["appear_destroy_all_le3"],
    "SD03-003": ["appear_reveal_top", "repel_start_destroy_same_col_le6"],
    "SD03-004": ["appear_search_red_godzilla"],
    "SD03-005": ["threat_under4_15000", "threat_area8_15000", "end_advance_if_rage3"],
    "SD03-006": ["appear_opp_grade1_rage_minus1", "cp_overwhelm_3000"],
    "SD03-007": ["cp_awaken6", "play_grade_minus1_if_advancing"],
    "SD03-008": ["strat_keep1_destroy_rest"],
    "BP01-002": ["burst1", "advance_mill_destroy_le5"],
    "BP01-003": ["rage_gain_mill_destroy_le6"],
    "BP01-009": ["burst2", "advance_destroy_le6_if_rage2"],
    "BP01-029": ["strat_destroy_area_adj_le5"],
    "BP01-030": ["strat_opp_advance1"],
    "BP01-075": ["cp_per_rage_3000", "indestructible_rage3", "play_grade_minus4_if_area8"],
    "SD04-001": ["end_swap_draw"],
    "SD04-002": ["advance_evolve_one"],
    "SD04-003": ["appear_return_vs_strategy", "advance_put_destroya_under_deck"],
    "SD04-004": ["appear_discard_strategy_rage_minus1", "repel_bonus_vs_strategy"],
    "SD04-005": ["repel_start_self_destruct_if_no_strategy"],
    "SD04-006": ["threat_per_destroya"],
    "BP01-049": ["evolve_destroya6"],
    "BP01-054": ["evolve_destroya8", "appear_draw2_discard2_if_evolved"],
    "BP01-059": ["cp_area8_3000", "appear_when_opp_discards"],
    "BP01-060": ["appear_evolve_fetch_strategy"],
    "BP01-062": ["strat_repel_bonus_10000"],
    "BP01-064": ["strat_destroy_choice"],
    "BP01-065": ["strat_destroy_area15"],
    "BP01-077": ["strat_repel_opp_if_rage_le2", "restricted1"],
    "BP02-030": ["evolve_little5"],
    "BP02-033": ["cp_awaken4"],
    "BP02-034": ["cp_area8_3000"],
    "BP02-037": ["appear_draw2_discard2"],
    "SD05-001": ["appear_mill_area"],
    "SD05-002": ["appear_mill_destroy_by_grade"],
    "SD05-003": ["appear_mill3_overwhelm"],
    "SD05-004": ["cp_under_monster"],
    "SD05-005": ["strat_destroy3_revive"],
    "BP02-045": ["threat_per_opp_grade"],
    "BP02-046": ["appear_stack_same", "threat_per_same_under"],
    "BP02-047": ["advance_mill1"],
    "BP02-048": ["appear_mill3", "advance_destroy3_le4"],
    "BP02-049": ["appear_under3_choice"],
    "BP02-058": ["counterattack_return_kg"],
    "BP02-065": ["cp_awaken6_under"],
    "BP02-066": ["cp_awaken6"],
    "BP02-068": ["rank23_reduction", "block_advance_same_col"],
    "BP02-071": ["strat_destroy_choice3"],
    "PR-014": ["strat_destroy_same_col"],
}

# Provisional decklists (see header notes in part 1 comments; full rationale in decks.json)
DECKS = {
"SD01": {
  "name_zh": "哥吉拉 -1.0", "name_jp": "ゴジラ-1.0",
  "monster": {"SD01-001": 1, "SD01-002": 1, "SD01-003": 1, "SD01-004": 1},
  "main": {"SD01-005": 4, "SD01-006": 4, "SD01-007": 4, "SD01-008": 4, "SD01-009": 4,
           "SD01-010": 4, "SD01-011": 4, "SD01-012": 4, "SD01-013": 4, "SD01-014": 4,
           "SD01-015": 4, "PR-004": 4, "SD01-002": 2},
  "notes": "以模擬器 esd01_starter.deck 為底（42張），刪除模擬器自創卡 ESD01-016 熱線×3，補 PR-004×4（官方卡，SD01盒內同名效果卡），其餘3張的卡補至4張，再以怪獸卡 SD01-002×2 放入主牌組補足50張。主牌組進攻圖示2合計8張。",
},
"SD02": {
  "name_zh": "平成・VS系列", "name_jp": "平成・VSシリーズ",
  "monster": {"SD02-001": 1, "SD02-002": 1, "SD02-003": 1, "SD02-004": 1},
  "main": {"SD02-003": 3, "SD02-005": 4, "SD02-004": 3, "SD02-006": 4, "SD02-007": 4,
           "SD02-008": 4, "SD02-009": 4, "SD02-010": 4, "SD02-011": 4, "SD02-012": 4,
           "SD02-013": 2, "SD02-014": 4, "SD02-015": 4, "PR-004": 2},
  "notes": "以模擬器 esd02_starter.deck 為底（50張合法），刪除模擬器自創卡 ESD01-016 熱線×2，改補 PR-004×2（官方卡，SD02盒內同名效果卡）。主牌組進攻圖示2合計10張（上限）。SD02-003/SD02-004 在主牌組各3張＋怪獸牌組各1張，合計各4張。",
},
"SD03": {
  "name_zh": "紅哥吉拉", "name_jp": "赤ゴジラ",
  "monster": {"SD03-001": 1, "SD03-002": 1, "SD03-003": 1, "SD03-004": 1},
  "main": {"SD03-005": 4, "SD03-006": 3, "SD03-007": 4, "SD03-008": 4, "BP01-002": 4,
           "BP01-003": 4, "BP01-009": 4, "BP01-029": 4, "BP01-030": 4, "BP01-075": 4,
           "SD01-005": 4, "SD01-012": 3, "PR-004": 4},
  "notes": "依 SD03 商品卡池重建（官網卡表 SD03/ 圖片資料夾：SD03-001～008、BP01-002/003/009/029/030/075、SD01-005/012、PR-004）。主牌組進攻圖示2合計10張（BP01-075×4、SD01-012×3、SD03-006×3，上限）。",
},
"SD04": {
  "name_zh": "藍戴斯特洛伊亞", "name_jp": "青デストロイア",
  "monster": {"SD04-001": 1, "SD04-002": 1, "SD04-003": 1, "SD04-004": 1},
  "main": {"SD04-005": 3, "SD04-006": 3, "BP01-049": 4, "BP01-054": 4, "BP01-059": 4,
           "BP01-060": 4, "BP01-062": 3, "BP01-064": 4, "BP01-065": 4, "BP01-077": 1,
           "BP02-030": 4, "BP02-033": 4, "BP02-034": 4, "BP02-037": 4},
  "notes": "依 SD04 商品卡池重建（官網卡表 SD04/ 圖片資料夾：SD04-001～006、BP01-049/054/059/060/062/064/065/077、BP02-030/033/034/037）。BP01-077 氧氣破壞者為殿堂卡，只放1張。主牌組進攻圖示2合計9張。",
},
"SD05": {
  "name_zh": "綠王者基多拉", "name_jp": "緑キングギドラ",
  "monster": {"BP02-047": 1, "BP02-048": 1, "BP02-049": 1, "SD05-002": 1},
  "main": {"SD05-001": 4, "SD05-003": 4, "SD05-004": 4, "SD05-005": 3, "BP02-045": 4,
           "BP02-046": 4, "BP02-058": 4, "BP02-065": 3, "BP02-066": 3, "BP02-068": 4,
           "BP02-071": 4, "PR-014": 4, "BP02-047": 2, "BP02-048": 2, "BP02-049": 1},
  "notes": "依 SD05 商品卡池重建（官網卡表 SD05/ 圖片資料夾：SD05-001～005、BP02-045/046/047/048/049/058/065/066/068/071、PR-014）。怪獸牌組為 BP02-047（Ⅰ）、BP02-048（Ⅱ）、BP02-049（Ⅲ）、SD05-002（Ⅳ），皆為《王者基多拉》。主牌組另含怪獸卡 BP02-047×2、048×2、049×1。主牌組進攻圖示2合計9張。",
},
}

def main(cards_path=OFFICIAL):
    cards = read_json(cards_path)
    sim = read_json(DATA_DIR / "sim_stats.json")
    drive = read_json(DATA_DIR / "drive_mapping.json")
    translations = read_json(TRANSLATIONS)
    drive_files = drive["files"]

    by_base = {}
    variants = {}
    for c in cards:
        b = base_num(c["card_number"])
        by_base.setdefault(b, c)
        variants.setdefault(b, []).append(c)

    pools = collections.defaultdict(set)
    for c in cards:
        m = re.match(r"(SD0\d)/", c["picture"])
        if m:
            pools[m.group(1)].add(base_num(c["card_number"]))
    pool = set().union(*pools.values())
    for r in ("Rage-GZ30", "Rage-GZ16", "Rage-SD03", "Rage-SD04", "Rage-SD05"):
        pool.discard(r)
    assert len(pool) == 79, f"pool={len(pool)}"
    assert EFFECTS.keys() == pool, f"effect keys != pool: {EFFECTS.keys() ^ pool}"

    out_cards = []
    drive_primary = 0
    for b in sorted(pool):
        c = by_base[b]
        s = sim.get(b)
        assert s, f"no sim stats for {b}"
        name_jp = c["card_name"]
        text_jp = japanese_text(c["text"])
        name_zh = translations["names"][name_jp]
        text_zh = translations["effects"][text_jp] if text_jp else ""
        var_list = []
        seen = set()
        for v in sorted(variants[b], key=lambda x: x["picture"]):
            pic = v["picture"]
            if pic in seen:
                continue
            seen.add(pic)
            key = pic[:-4] + ".webp" if pic.endswith(".png") else pic
            fid = drive_files.get(key)
            var_list.append({
                "picture": pic,
                "drive_id": fid,
                "drive_url": f"https://drive.google.com/thumbnail?id={fid}&sz=w1000" if fid else None,
                "official_url": "https://godzilla-cardgame.com/wordpress/wp-content/images/cardlist/" + pic,
            })
        primary = next((v for v in var_list if re.match(r"SD0\d/", v["picture"])), var_list[0])
        if primary["drive_id"]:
            drive_primary += 1
        traits = [TRAIT_ZH.get(re.sub(r"CardEnums\.CardTrait\.", "", t), t) for t in s["traits"]]
        out_cards.append({
            "number": b, "name_jp": name_jp, "name_zh": name_zh,
            "kind": c["card_kind"], "kind_zh": KIND_ZH[c["card_kind"]],
            "color": c["color"], "color_zh": COLOR_ZH[c["color"]],
            "rarity": c["rare"], "expansion": c["expansion"],
            "grade": s["rank"], "threat": s["threat_level"], "counter_power": s["counter_power"],
            "advance_icon": int(c["step_icon"]) if str(c["step_icon"]).isdigit() else s["invasion_icon"],
            "traits": traits,
            "text_jp": text_jp,
            "text_zh": text_zh,
            "effects": EFFECTS[b],
            "image": primary,
            "variants": var_list,
            "source": "數值來自非官方模擬器 Godzilla Sim（hunterdurbin/godzilla-sim），已目視抽驗 8 張卡圖全數相符；進攻圖示與官網 step_icon 全數一致。",
        })

    write_json(DATA_DIR / "phase1_cards.json", out_cards)
    print(f"phase1_cards.json: {len(out_cards)} cards, Drive primary coverage {drive_primary}/79")

    by_num = {cc["number"]: cc for cc in out_cards}
    decks_out = []
    for did, d in DECKS.items():
        main_total = sum(d["main"].values())
        assert main_total == 50, f"{did} main={main_total}"
        assert len(d["monster"]) == 4
        grades = sorted(by_num[n]["grade"] for n in d["monster"])
        assert grades == [1, 2, 3, 4], f"{did} monster grades {grades}"
        inv2 = sum(cnt for n, cnt in d["main"].items() if by_num[n]["advance_icon"] == 2)
        assert inv2 <= 10, f"{did} inv2={inv2}"
        combined = dict(d["main"])
        for n, cnt in d["monster"].items():
            combined[n] = combined.get(n, 0) + cnt
        assert all(v <= 4 for v in combined.values()), f"{did} over-4: {combined}"
        g1 = sorted(d["monster"], key=lambda n: by_num[n]["grade"])[0]
        g1color = by_num[g1]["color"]
        bad_color = [n for n in list(d["main"]) + list(d["monster"])
                     if by_num[n]["color"] not in (g1color, "白")]
        assert not bad_color, f"{did} bad colors {bad_color}"
        assert all(by_num[n]["kind"] != "怒り" for n in combined)
        decks_out.append({
            "id": did, "name_zh": d["name_zh"], "name_jp": d["name_jp"],
            "provisional": True,
            "provisional_note": "暫定牌表——官方未公布每張卡的張數，此牌表依 1.07 §6.1 規則重建，需使用者核對。",
            "monster_deck": d["monster"], "main_deck": d["main"],
            "validation": {"main_total": main_total, "monster_grades": grades,
                           "advance_icon_2_in_main": inv2,
                           "max_copies_combined": max(combined.values()),
                           "grade1_color": g1color, "legal_6_1": True},
            "notes": d["notes"],
        })
        print(f"{did}: main 50, monster grades {grades}, inv2={inv2}, max copies {max(combined.values())}, color {g1color} OK")
    write_json(DATA_DIR / "decks.json", {"decks": decks_out})
    print("decks.json written")

if __name__ == "__main__":
    main(official_path(__doc__))
