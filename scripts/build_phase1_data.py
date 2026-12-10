# -*- coding: utf-8 -*-
"""Build Phase 1 data files for the Godzilla TCG web game."""
import json, re, collections

BASE = "/home/hatch/workspace"
CARDS_JSON = BASE + "/goals/godzilla-card-game-research/files/godzilla-cardlist-1272.json"
SIM_JSON = BASE + "/godzilla-tcg/data/sim_stats.json"
DRIVE_JSON = BASE + "/godzilla-tcg/data/drive_mapping.json"

def base_num(n):
    return re.sub(r"\++$", "", n)

TRAIT_ZH = {
    "GODZILLA": "哥吉拉", "KING_GHIDORAH": "王者基多拉", "DESTOROYAH": "破壞獸",
    "MOTHRA": "摩斯拉", "BATTRA": "巴特拉", "MECHAGODZILLA": "機械哥吉拉",
    "SUPER_X": "超級X", "WEAPON": "武器", "BOAT": "船", "CITY": "城市",
    "DORAT": "多拉特", "GODZILLASAURUS": "哥吉拉龍", "LITTLE_GODZILLA": "小哥吉拉",
    "BABY_GODZILLA": "哥吉拉寶寶", "RODAN": "拉頓", "MINUS_ZERO": "-0.0",
    "TWENTY_THIRD_CENTURY": "23世紀",
}
COLOR_ZH = {"赤": "紅", "青": "藍", "緑": "綠", "白": "白"}
KIND_ZH = {"怪獣": "怪獸", "交戦": "交戰", "戦略": "戰略", "怒り": "怒氣"}

# name_zh, text_zh, effect tags (implemented by the game engine)
T = {
"SD01-001": ("哥吉拉（2023）", "", []),
"SD01-002": ("哥吉拉（2023）", "【進攻時】從你的牌庫中尋找1張持有【強襲】的等級Ⅲ「哥吉拉(2023)」、公開後加入手牌，並重洗牌庫。（前進2區時發動2次）", ["advance_search_burst3"]),
"SD01-003": ("哥吉拉（2023）", "若此卡【怒氣】在2以上，威脅度＋5000。", ["threat_rage2_5000"]),
"SD01-004": ("哥吉拉（2023）", "【進攻時】若此卡【怒氣】在2以上，對手將手牌捨棄至剩下2張。", ["advance_opp_discard2_if_rage2"]),
"SD01-005": ("哥吉拉（2023）", "【強襲Ⅰ】（可從等級Ⅰ登場。若如此，在該回合的結束階段開始時，將此卡1張置入棄牌區）【出現時】對手將手牌捨棄至剩下4張。", ["burst1", "appear_opp_discard_to_4"]),
"SD01-006": ("哥吉拉（2023）", "【強襲Ⅱ】（可從等級Ⅱ登場。若如此，在下一個你的結束階段開始時，將此卡1張置入棄牌區）【出現時】破壞1張對手等級4以下的交戰卡。", ["burst2", "appear_destroy_le4"]),
"SD01-007": ("哥吉拉（2023）", "【強襲Ⅲ】（可從等級Ⅲ登場。若如此，在下一個你的結束階段開始時，將此卡1張置入棄牌區）【出現時】破壞所有與此卡同一縱列的對手交戰卡。", ["burst3", "appear_destroy_same_col"]),
"SD01-008": ("新生丸", "（手牌的交戰卡只要等級在對手怪獸卡所在區域數字以下即可使用）", []),
"SD01-009": ("援軍", "【覺醒４】此卡擊退力＋3000。（你的怪獸卡在區域4之後時有效）", ["cp_awaken4"]),
"SD01-010": ("東京街道", "若你的怪獸卡【怒氣】在2以上，你在區域8的其他交戰卡擊退力＋5000。【覺醒６】你在區域8的其他交戰卡擊退力＋5000。（任一條件成立即有效。若你的怪獸卡【怒氣】在2以上且在區域6之後，則＋10000）", ["cp_area8_aura"]),
"SD01-011": ("哥吉拉（2023）", "【出現時】若你的怪獸卡【怒氣】在2以上，對手的【怒氣】減少1。此卡被破壞時，改為置於你的牌庫底。", ["appear_opp_rage_minus1_if_rage2", "to_bottom_on_destroy"]),
"SD01-012": ("哥吉拉（2023）", "【你的回合中】你的怪獸卡登場時，可將此卡移動至空格區域。若此卡在區域8，擊退力＋3000。此卡被破壞時，改為置於你的牌庫底。", ["cp_area8_3000", "to_bottom_on_destroy"]),
"SD01-013": ("銀座毀滅", "【你的回合中】你的怪獸卡【怒氣】每次增加時，破壞1張對手等級6以下的交戰卡。", ["strat_rage_trigger_destroy_le6"]),
"SD01-014": ("哥吉拉出現", "若你的怪獸卡【怒氣】在2以上，從你的牌庫中尋找1張「哥吉拉(2023)」的交戰卡並使其登場，然後重洗牌庫。", ["strat_search_godzilla_battle"]),
"SD01-015": ("海神作戰", "對手將手牌捨棄至剩下2張。", ["strat_opp_discard_to_2"]),
"PR-004": ("放射熱線", "破壞所有與你的怪獸卡同一縱列的對手交戰卡。", ["strat_destroy_same_col"]),
"SD02-001": ("哥吉拉（1984）", "", []),
"SD02-002": ("哥吉拉（1989）", "【出現時】破壞1張對手等級4以下的交戰卡。", ["appear_destroy_le4"]),
"SD02-003": ("哥吉拉（1992）", "【出現時】從你的棄牌區中，將2張持有【進化】的等級4以下交戰卡，在此卡的鄰接區域登場。（例如區域7的鄰接為4、6、8）", ["appear_revive_evolve2"]),
"SD02-004": ("哥吉拉（1994）", "【進攻時】從手牌捨棄1張交戰卡，破壞所有等級在該捨棄卡等級以下的對手交戰卡。", ["advance_discard_destroy"]),
"SD02-005": ("哥吉拉（1993）", "【進攻時】對手的【怒氣】減少1。（前進2區時發動2次）", ["advance_opp_rage_minus1"]),
"SD02-006": ("哥吉拉（1995）", "對手放置的戰略卡每有1張，此卡威脅度＋5000。", ["threat_per_opp_strategy"]),
"SD02-007": ("摩斯拉幼蟲（1992）", "【進化５】《摩斯拉》（你的主要階段開始時，可從牌庫中將1張持有《摩斯拉》的等級5以下交戰卡重疊在此卡上登場。→「摩斯拉成蟲(1992)」等級5、擊退力5000）", ["evolve_mothra5"]),
"SD02-008": ("巴特拉幼蟲", "【進化６】《巴特拉》（你的主要階段開始時，可從牌庫中將1張持有《巴特拉》的等級6以下交戰卡重疊在此卡上登場。→「巴特拉成蟲」等級6、擊退力5000+）", ["evolve_battra6"]),
"SD02-009": ("超級X", "【覺醒４】【出現時】若此卡在區域8出現，對手的【怒氣】減少1。（你的怪獸卡在區域4之後，且此卡在區域8出現時有效）", ["appear_rage_minus1_if_area8"]),
"SD02-010": ("摩斯拉成蟲（1992）", "【出現時】若以進化方式出現，你抽1張牌。", ["appear_draw1_if_evolved"]),
"SD02-011": ("巴特拉成蟲", "【覺醒６】此卡擊退力＋3000。（你的怪獸卡在區域6之後時有效）", ["cp_awaken6"]),
"SD02-012": ("機械哥吉拉（1993）", "若對手的怪獸卡等級Ⅳ以上，此卡擊退力＋5000。若此卡與對手的怪獸卡同一縱列，擊退力＋3000。（任一條件成立即有效。兩者皆成立時＋8000）", ["cp_grade4_same_col"]),
"SD02-013": ("破壞獸完全體", "", []),
"SD02-014": ("嬰兒島的傳說", "使你的1張持有【進化】的交戰卡進化。", ["strat_evolve_one"]),
"SD02-015": ("燃燒哥吉拉暴走", "指定對手1個區域，破壞該區域及其鄰接區域的所有對手交戰卡。（例如指定區域7時，破壞區域4、6、7、8的交戰卡）", ["strat_destroy_area_adj"]),
"SD03-001": ("哥吉拉（2026）", "【進攻時】若此次進攻有從手牌捨棄怪獸卡，此卡【怒氣】增加1。（前進2區時發動2次）", ["advance_rage_plus1_if_discarded"]),
"SD03-002": ("哥吉拉（2026）", "【出現時】破壞所有雙方等級3以下的交戰卡。", ["appear_destroy_all_le3"]),
"SD03-003": ("哥吉拉（2026）", "【出現時】公開你的牌庫頂1張牌。若是怪獸卡則加入手牌，否則置入棄牌區。【對手回合中】【壓倒】擊退階段開始時，破壞所有與此卡同一縱列的對手等級6以下交戰卡。（此卡在對手怪獸相同或更前方的區域時有效）", ["appear_reveal_top", "repel_start_destroy_same_col_le6"]),
"SD03-004": ("哥吉拉（2026）", "【出現時】公開你的牌庫頂與此卡所在區域數字相同張數的牌，將其中1張持有《哥吉拉》的紅色怪獸卡加入手牌，其餘放回牌庫並重洗。", ["appear_search_red_godzilla"]),
"SD03-005": ("哥吉拉（2026）", "若此卡下方有等級Ⅳ的怪獸卡，威脅度＋15000。你的結束階段開始時，若此卡【怒氣】在3以上，可將此卡前進1區。【覺醒８】此卡威脅度＋15000。（此卡在區域8時有效）", ["threat_under4_15000", "threat_area8_15000", "end_advance_if_rage3"]),
"SD03-006": ("哥吉拉（2023）", "【出現時】對手等級Ⅰ怪獸卡的【怒氣】減少1。【壓倒】此卡擊退力＋3000。（你的怪獸在對手怪獸相同或更前方的區域時有效）", ["appear_opp_grade1_rage_minus1", "cp_overwhelm_3000"]),
"SD03-007": ("哥吉拉（2026）", "【覺醒６】此卡擊退力＋3000。（你的怪獸在區域6之後時有效）【壓倒】此回合你的怪獸卡進攻中時，可將此卡等級－1從手牌登場。（你的怪獸在對手怪獸相同或更前方的區域時有效。登場後等級為6）", ["cp_awaken6", "play_grade_minus1_if_advancing"]),
"SD03-008": ("人類的罪與罰。", "若你的怪獸卡等級Ⅲ以上，雙方各選擇自己區域內的1張交戰卡，破壞其餘所有交戰卡。（先由你宣言要留在區域的交戰卡）若你的怪獸卡【怒氣】在3以上，對手將手牌捨棄至剩下2張。", ["strat_keep1_destroy_rest"]),
"BP01-002": ("哥吉拉（1954）", "【強襲Ⅰ】（可從等級Ⅰ登場。若如此，在該回合的結束階段開始時，將此卡1張置入棄牌區）【進攻時】將你的牌庫頂1張牌置入棄牌區。若該牌是怪獸卡，破壞1張對手等級5以下的交戰卡。（前進2區時發動2次）", ["burst1", "advance_mill_destroy_le5"]),
"BP01-003": ("哥吉拉（1954）", "若此卡【怒氣】每次增加，將你的牌庫頂1張牌置入棄牌區。若該牌是怪獸卡，破壞1張對手等級6以下的交戰卡。", ["rage_gain_mill_destroy_le6"]),
"BP01-009": ("哥吉拉（2023）", "【強襲Ⅱ】【進攻時】若此卡【怒氣】在2以上，破壞1張對手等級6以下的交戰卡。", ["burst2", "advance_destroy_le6_if_rage2"]),
"BP01-029": ("難以置信的光景", "指定對手1個區域，破壞該區域及其鄰接區域的所有對手等級5以下交戰卡。（例如指定區域7時，破壞區域4、6、7、8的交戰卡）", ["strat_destroy_area_adj_le5"]),
"BP01-030": ("哥吉拉登陸", "將對手的怪獸卡前進1區。", ["strat_opp_advance1"]),
"BP01-075": ("怪獸王哥吉拉", "你的怪獸卡【怒氣】每有1，此卡擊退力＋3000。若你的怪獸卡【怒氣】在3以上，且此卡在區域1～5，則此卡不會被對手的效果破壞。【覺醒８】可將等級－4從手牌登場。（你的怪獸在區域8時有效。登場後等級為8）", ["cp_per_rage_3000", "indestructible_rage3", "play_grade_minus4_if_area8"]),
"SD04-001": ("破壞獸幼體", "【壓倒】你的結束階段開始時，公開你手牌的1張交戰卡並置於牌庫底，抽1張牌。（此卡在對手怪獸相同或更前方的區域時有效）", ["end_swap_draw"]),
"SD04-002": ("破壞獸集合體", "【進攻時】使你的1張持有【進化】的等級6以下交戰卡進化。（前進2區時發動2次）", ["advance_evolve_one"]),
"SD04-003": ("破壞獸飛翔體", "【出現時】將你棄牌區的1張「哥吉拉VS破壞獸」返回手牌。【進攻時】將你棄牌區的1張持有《破壞獸》的交戰卡置於牌庫底。（前進2區時發動2次）", ["appear_return_vs_strategy", "advance_put_destroya_under_deck"]),
"SD04-004": ("破壞獸完全體", "【出現時】捨棄你手牌的1張戰略卡，對手的【怒氣】減少1。【壓倒】若你放置著「哥吉拉VS破壞獸」，你的擊退力合計＋10000。（此卡在對手怪獸相同或更前方的區域時有效）", ["appear_discard_strategy_rage_minus1", "repel_bonus_vs_strategy"]),
"SD04-005": ("哥吉拉（1995）", "【對手回合中】擊退階段開始時，若你的戰略卡放置區沒有卡，將你區域內的所有交戰卡破壞。（包含此卡）", ["repel_start_self_destruct_if_no_strategy"]),
"SD04-006": ("哥吉拉VS破壞獸", "【對手回合中】你區域內每有1張持有《破壞獸》的交戰卡，你的怪獸卡威脅度＋5000。（以進化重疊的卡合計視為1張）", ["threat_per_destroya"]),
"BP01-049": ("破壞獸集合體", "【進化６】《破壞獸》（你的主要階段開始時，可從牌庫中將1張持有《破壞獸》的等級6以下交戰卡重疊在此卡上登場→「破壞獸飛翔體」等級6、擊退力4000）", ["evolve_destroya6"]),
"BP01-054": ("破壞獸飛翔體", "【進化８】《破壞獸》（你的主要階段開始時，可從牌庫中將1張持有《破壞獸》的等級8以下交戰卡重疊在此卡上登場）【出現時】若以進化方式出現，你抽2張牌並捨棄2張手牌。", ["evolve_destroya8", "appear_draw2_discard2_if_evolved"]),
"BP01-059": ("火焰拉頓", "當對手的效果將此卡從手牌捨棄時，若對手的怪獸卡在區域4～8，可將此卡登場。若此卡在區域8，擊退力＋3000。", ["cp_area8_3000"]),
"BP01-060": ("破壞獸完全體", "【出現時】若以進化方式出現，從你的棄牌區選擇最多1張「哥吉拉VS破壞獸」戰略卡。若你放置的戰略卡在1張以下，可將選擇的卡放置並發動。（可無視等級）", ["appear_evolve_fetch_strategy"]),
"BP01-062": ("哥吉拉VS破壞獸", "【你的回合中】若你的區域內有持有《破壞獸》的交戰卡，你的擊退力合計＋10000。（放置2張時合計＋20000）", ["strat_repel_bonus_10000"]),
"BP01-064": ("哥吉拉×美加基拉斯 G消滅作戰", "執行以下其中一項。・破壞1張對手等級4以下的交戰卡。・若你的區域內有4張以上交戰卡，指定對手1個區域，破壞該區域及其鄰接區域的所有對手交戰卡。", ["strat_destroy_choice"]),
"BP01-065": ("哥吉拉VS破壞獸", "破壞對手區域1～5的所有交戰卡。", ["strat_destroy_area15"]),
"BP01-077": ("氧氣破壞者", "若對手的【怒氣】在2以下，如同擊退對手的怪獸卡一般移動它。（此為殿堂卡，牌組中只能放入1張）", ["strat_repel_opp_if_rage_le2", "restricted1"]),
"BP02-030": ("哥吉拉寶寶", "【進化５】《小哥吉拉》（你的主要階段開始時，可從牌庫中將1張持有《小哥吉拉》的等級5以下交戰卡重疊在此卡上登場→「小哥吉拉」等級5、擊退力3000+）", ["evolve_little5"]),
"BP02-033": ("小哥吉拉", "【覺醒４】此卡擊退力＋3000。（你的怪獸在區域4之後時有效）", ["cp_awaken4"]),
"BP02-034": ("超級X3", "若此卡在區域8，擊退力＋3000。", ["cp_area8_3000"]),
"BP02-037": ("破壞獸完全體", "【出現時】你抽2張牌並捨棄2張手牌。", ["appear_draw2_discard2"]),
"SD05-001": ("王者基多拉（1991）", "【出現時】將你的牌庫頂與此卡所在區域數字相同張數的牌置入棄牌區。", ["appear_mill_area"]),
"SD05-002": ("王者基多拉（1991）", "【出現時】將你的牌庫頂1張牌置入棄牌區，選擇對手區域內的交戰卡，在其等級合計不超過捨棄卡等級的範圍內任意張數，將其破壞。", ["appear_mill_destroy_by_grade"]),
"SD05-003": ("多拉特", "【壓倒】【出現時】將你的牌庫頂3張牌置入棄牌區。（你的怪獸在對手怪獸相同或更前方的區域時有效）", ["appear_mill3_overwhelm"]),
"SD05-004": ("哥吉拉龍", "若你的怪獸卡下方有卡，此卡擊退力＋3000。", ["cp_under_monster"]),
"SD05-005": ("被安排的未來", "破壞你區域內等級由低至高的3張交戰卡。若破壞了3張，從你的棄牌區使等級最高的1張交戰卡登場。", ["strat_destroy3_revive"]),
"BP02-045": ("王者基多拉（1964）", "對手怪獸卡的等級Ⅰ每有1張，此卡威脅度＋3000。", ["threat_opp_grade1"]),
"BP02-046": ("王者基多拉（1965）", "【出現時】將你棄牌區中與此卡相同的卡全部重疊在此卡下方。此卡下方的每1張相同卡，威脅度＋3000。", ["appear_stack_same", "threat_per_same_under"]),
"BP02-047": ("王者基多拉（1991）", "此卡每次前進，將你的牌庫頂1張牌置入棄牌區。（進攻時亦發動。前進2區時捨棄2張）", ["advance_mill1"]),
"BP02-048": ("王者基多拉（1991）", "【出現時】將你的牌庫頂3張牌置入棄牌區。【進攻時】破壞3張對手等級4以下的交戰卡。（前進2區時發動2次）", ["appear_mill3", "advance_destroy3_le4"]),
"BP02-049": ("王者基多拉（1991）", "【出現時】若此卡下方有3張以上卡，執行以下其中一項。・破壞3張對手等級5以下的交戰卡。・對手將手牌捨棄至剩下3張。・將你的牌庫頂3張牌置入棄牌區。", ["appear_under3_choice"]),
"BP02-058": ("多拉特", "【逆襲】將你棄牌區的1張持有《王者基多拉》的怪獸卡返回手牌。", ["counterattack_return_kg"]),
"BP02-065": ("哥吉拉（1991）", "【覺醒６】若你的怪獸卡下方有3張以上卡，此卡擊退力＋5000。5張以上時，再＋5000。（你的怪獸在區域6之後時有效）", ["cp_awaken6_under"]),
"BP02-066": ("王者基多拉（1964）", "【覺醒６】此卡擊退力＋3000。（你的怪獸在區域6之後時有效）", ["cp_awaken6"]),
"BP02-068": ("機械王者基多拉", "你的棄牌區每有1張等級㉓以外的持有《王者基多拉》的卡，可將等級－2從手牌登場。（登場後等級為㉓）若此卡與對手的怪獸卡同一縱列，對手無法進攻，且此卡擊退力＋3000。", ["rank23_reduction", "block_advance_same_col"]),
"BP02-071": ("哥吉拉VS王者基多拉", "執行以下其中一項。・破壞3張對手等級4以下的交戰卡。・【覺醒６】破壞2張對手等級6以下的交戰卡。・【覺醒８】破壞1張對手交戰卡。", ["strat_destroy_choice3"]),
"PR-014": ("反重力光線", "破壞所有與你的怪獸卡同一縱列的對手交戰卡。", ["strat_destroy_same_col"]),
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
  "name_zh": "藍破壞獸", "name_jp": "青デストロイア",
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

def main():
    cards = json.load(open(CARDS_JSON))
    sim = json.load(open(SIM_JSON))
    drive = json.load(open(DRIVE_JSON))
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
    assert set(T.keys()) == pool, f"translation keys != pool: {set(T.keys()) ^ pool}"

    out_cards = []
    drive_primary = 0
    for b in sorted(pool):
        c = by_base[b]
        s = sim.get(b)
        assert s, f"no sim stats for {b}"
        name_zh, text_zh, fx = T[b]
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
            "number": b, "name_jp": c["card_name"], "name_zh": name_zh,
            "kind": c["card_kind"], "kind_zh": KIND_ZH[c["card_kind"]],
            "color": c["color"], "color_zh": COLOR_ZH[c["color"]],
            "rarity": c["rare"], "expansion": c["expansion"],
            "grade": s["rank"], "threat": s["threat_level"], "counter_power": s["counter_power"],
            "advance_icon": int(c["step_icon"]) if str(c["step_icon"]).isdigit() else s["invasion_icon"],
            "traits": traits,
            "text_jp": (c["text"] or "").replace("⁅", "【").replace("＠⁆", "】"),
            "text_zh": text_zh,
            "effects": fx,
            "image": primary,
            "variants": var_list,
            "source": "數值來自非官方模擬器 Godzilla Sim（hunterdurbin/godzilla-sim），已目視抽驗 8 張卡圖全數相符；進攻圖示與官網 step_icon 全數一致。",
        })

    json.dump(out_cards, open(BASE + "/godzilla-tcg/data/phase1_cards.json", "w"),
              ensure_ascii=False, indent=1)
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
    json.dump({"decks": decks_out}, open(BASE + "/godzilla-tcg/data/decks.json", "w"),
              ensure_ascii=False, indent=1)
    print("decks.json written")

if __name__ == "__main__":
    main()
