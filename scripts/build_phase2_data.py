# -*- coding: utf-8 -*-
"""Build Phase 2 data: all 564 card groups (base number + card name).
See module docstring in git history / README for full source notes."""
import collections
import re

from build_phase1_data import (
    COLOR_ZH, DATA_DIR, EFFECTS, KIND_ZH, OFFICIAL, TRANSLATIONS,
    TRAIT_ZH as PHASE1_TRAIT_ZH, base_num, japanese_text, official_path, read_json, write_json,
)

PHASE1 = DATA_DIR / "phase1_cards.json"
DECKS = DATA_DIR / "decks.json"
OUT = DATA_DIR / "cards.json"
EXPANSION_EFFECTS = DATA_DIR / "expansion_effects.json"
EFFECT_DEFINITIONS = DATA_DIR / "effect_definitions.json"
PRINTED_STAT_PLUS = DATA_DIR / "printed_stat_plus.json"

TRAIT_ZH = dict(PHASE1_TRAIT_ZH)
TRAIT_ZH.update({
    "FINAL_WARS": "最後戰役", "FEST": "祭典哥吉拉", "GIGAN": "蓋剛",
    "BIOLLANTE": "碧奧蘭蒂", "SACRED_GUARDIAN_BEASTS": "護國聖獸",
    "SPACEGODZILLA": "太空哥吉拉", "MECH": "機械", "FOURTH_FORM": "第四形態",
    "ANGUIRUS": "安基拉斯", "TOKEN": "衍生物", "KAISER_GHIDORAH": "凱撒基多拉",
    "JET_JAGUAR": "噴射傑格", "MOGUERA": "摩格拉",
    "CHIBI_GODZILLA_RAIDS_AGAIN": "小小哥吉拉來襲", "GHIDORAH": "基多拉",
    "MONSTER_X": "怪獸X", "CHIBI": "小小", "GODZILLA_THE_RIDE": "哥吉拉·極限之乘",
    "MINILLA": "迷你拉", "KING_CAESAR": "西薩王", "HEDORAH": "黑多拉",
    "MANDA": "曼達", "BARAGON": "巴拉剛", "THIRD_FORM": "第三形態",
    "GODZILLA_EARTH": "哥吉拉・地球", "EBIRAH": "艾比拉", "KUMONGA": "庫蒙加",
    "KAMACURAS": "卡瑪庫拉斯", "ORGA": "奧魯加", "SECOND_FORM": "第二形態",
    "GODZILLA_JR": "哥吉拉二世", "ZILLA": "吉拉", "TITANOSAURUS": "泰坦龍",
    "MEGANULA": "梅加紐拉", "MEGAGUIRUS": "蝶龍", "GOROSAURUS": "哥羅龍",
    "VARAN": "巴朗", "GIANT_CONDOR": "大禿鷹", "GABARA": "加巴拉",
    "MEGALON": "美加洛", "CRYSTAL": "結晶", "GHOGO": "高高",
    "DESGHIDORAH": "死亡基多拉", "DAGAHRA": "達加拉",
    "HIGHER_DIMENSIONAL": "高次元", "SERVUM": "瑟爾瓦姆",
    "VALKYRIE": "瓦爾基麗", "GEZORA": "蓋佐拉", "GANIMES": "卡尼美",
    "KAMOEBAS": "卡美巴", "SANDA": "珊達", "GAIRA": "蓋拉",
})
LB = chr(0x3010)
RB = chr(0x3011)


def keywords_of(text_jp_norm):
    out = []
    pat = LB + "([^" + RB + "]+)" + RB
    for m in re.finditer(pat, text_jp_norm or ""):
        inner = m.group(1).strip()
        if not inner or inner.startswith("《"):
            continue
        out.append(inner)
    return out


def main(cards_path=OFFICIAL):
    official = read_json(cards_path)
    sim = read_json(DATA_DIR / "sim_stats.json")
    drive_files = read_json(DATA_DIR / "drive_mapping.json")["files"]
    translations = read_json(TRANSLATIONS)
    expansion_effects = read_json(EXPANSION_EFFECTS)
    effect_definitions = read_json(EFFECT_DEFINITIONS) if EFFECT_DEFINITIONS.exists() else {}
    # The compact list omits treat_2. The side table maps each marked
    # card group to the official detail ID used to check the printed "+".
    printed_stat_plus = read_json(PRINTED_STAT_PLUS)
    phase1_by_num = {c["number"]: c for c in read_json(PHASE1)}
    groups = {}
    for c in official:
        b = base_num(c["card_number"])
        groups.setdefault((b, c["card_name"]), []).append(c)
    assert len(groups) == 564, len(groups)
    base_names = collections.defaultdict(list)
    for (b, n) in groups:
        base_names[b].append(n)
    group_id = {}
    for b, names in base_names.items():
        for i, n in enumerate(sorted(names)):
            group_id[(b, n)] = b if i == 0 else "%s#%d" % (b, i + 1)
    manual = {
        "BP05-018": {"grade": 4, "threat": 37000, "counter_power": None,
                     "advance_icon": 1, "traits": ["王者基多拉", "-0.0"]},
    }
    exp_order = {"BP01": 1, "BP02": 2, "BP03": 3, "BP04": 4, "BP05": 5,
                 "FC01": 6, "PR": 7, "SC01": 8, "SD01": 9, "SD02": 10,
                 "SD03": 11, "SD04": 12, "SD05": 13, "SDS01": 14}
    cards = []
    kw_counts = collections.Counter()
    stats_status = collections.Counter()
    name_status = collections.Counter()
    text_status = collections.Counter()
    drive_primary = 0
    drive_any = 0
    no_text = 0
    for (b, name_jp), variants in sorted(groups.items()):
        first = variants[0]
        kind = first["card_kind"]
        color = first["color"]
        colors = [c for c in color.split("/") if c] if color else []
        color_zh = "/".join(COLOR_ZH[c] for c in colors) if colors else "—"
        canon = max(variants, key=lambda v: len(v.get("text") or ""))
        text_jp = japanese_text(canon.get("text"))
        if not text_jp:
            no_text += 1
        kws = keywords_of(text_jp)
        for k in kws:
            kw_counts[k] += 1
        var_list = []
        seen_pic = set()
        for v in sorted(variants, key=lambda x: x["picture"]):
            pic = v["picture"]
            if pic in seen_pic:
                continue
            seen_pic.add(pic)
            folder, fn = pic.split("/", 1)
            key = folder + "/" + (fn[:-4] + ".webp" if fn.endswith(".png") else fn)
            fid = drive_files.get(key)
            var_list.append({
                "picture": pic, "drive_id": fid,
                "drive_url": ("https://drive.google.com/thumbnail?id=%s&sz=w1000" % fid) if fid else None,
                "official_url": "https://godzilla-cardgame.com/wordpress/wp-content/images/cardlist/" + pic,
                "expansion": v["expansion"], "rare": v["rare"],
            })
        if any(v["drive_id"] for v in var_list):
            drive_any += 1
        def prim_key(v):
            folder = v["picture"].split("/")[0]
            return (0 if v["drive_id"] else 1, 0 if folder == b.split("-")[0] else 1)
        primary = sorted(var_list, key=prim_key)[0]
        if primary["drive_id"]:
            drive_primary += 1
        s = sim.get(b)
        if b in manual:
            st = manual[b]
            grade, threat, cp = st["grade"], st["threat"], st["counter_power"]
            adv = st["advance_icon"]
            traits = st["traits"]
            sstatus = "card_image"
        elif s is not None:
            grade = s["rank"]
            threat = s["threat_level"]
            cp = s["counter_power"]
            adv = int(first["step_icon"]) if str(first.get("step_icon") or "").isdigit() else s["invasion_icon"]
            traits = [TRAIT_ZH.get(re.sub(r"CardEnums\.CardTrait\.", "", t), t) for t in s["traits"]]
            if b == "BP04-T01":
                traits = ["衍生物", "哥吉拉"]  # Comprehensive rules 1.07, Appendix A.
            sstatus = "sim"
        elif kind == "怒り":
            grade = threat = cp = adv = None
            traits = []
            sstatus = "rage_none"
        else:
            grade = threat = cp = adv = None
            traits = []
            sstatus = "missing"
        stats_status[sstatus] += 1
        p1 = phase1_by_num.get(b)
        gid = group_id[(b, name_jp)]
        fx = EFFECTS.get(b, []) if p1 and p1["name_jp"] == name_jp else expansion_effects.get(gid, [])
        name_zh = translations["names"][name_jp] if name_jp else ""
        text_zh = translations["effects"][text_jp] if text_jp else None
        nstatus = "hand" if name_zh else "none"
        tstatus = "hand" if text_zh else "none"
        name_status[nstatus] += 1
        text_status[tstatus] += 1
        if sstatus == "sim":
            source = "數值來自非官方模擬器 Godzilla Sim（hunterdurbin/godzilla-sim）。"
        elif sstatus == "card_image":
            source = "數值由卡圖直接判讀（Drive 卡圖 BP05-018）。"
        elif sstatus == "rage_none":
            source = "怒氣卡：規則上不放入牌組，無等級／威脅度／擊退力。"
        else:
            source = "無可用數值來源。"
        cards.append({
            "id": group_id[(b, name_jp)], "number": b,
            "name_jp": name_jp, "name_zh": name_zh, "name_status": nstatus,
            "kind": kind, "kind_zh": KIND_ZH[kind],
            "color": color, "color_zh": color_zh, "colors": colors,
            "rarity": primary["rare"], "expansion": primary["expansion"],
            "expansions": sorted(set(v["expansion"] for v in variants)),
            "grade": grade, "threat": threat, "counter_power": cp,
            **({"stat_plus": True} if gid in printed_stat_plus else {}),
            "advance_icon": adv, "traits": traits,
            "keywords": sorted(set(kws)),
            "text_jp": text_jp, "text_zh": text_zh, "text_status": tstatus,
            "effects": fx, "image": primary, "variants": var_list,
            **({"effectDefinitions": effect_definitions[gid]} if gid in effect_definitions else {}),
            "stats_status": sstatus, "source": source,
        })
    cards.sort(key=lambda c: (exp_order.get(c["expansion"], 99), c["number"], c["name_jp"]))
    assert {*expansion_effects}.issubset({c["id"] for c in cards})
    assert {*effect_definitions}.issubset({c["id"] for c in cards})
    assert set(printed_stat_plus).issubset({
        c["id"] for c in cards if (c["threat"] is None) != (c["counter_power"] is None)
    })
    write_json(OUT, cards)
    return cards, group_id, kw_counts, stats_status, name_status, text_status, drive_primary, drive_any, no_text


def convert_decks(group_id):
    phase1_by_num = {c["number"]: c for c in read_json(PHASE1)}

    def to_gid(base):
        p1 = phase1_by_num.get(base)
        if p1 is None:
            return base
        return group_id[(base, p1["name_jp"])]
    decks_v1 = read_json(DECKS)["decks"]
    out = []
    for d in decks_v1:
        out.append({
            "id": d["id"], "name_zh": d["name_zh"], "name_jp": d["name_jp"],
            "provisional": True,
            "provisional_note": d["provisional_note"],
            "monster_deck": {to_gid(k): v for k, v in d["monster_deck"].items()},
            "main_deck": {to_gid(k): v for k, v in d["main_deck"].items()},
            "validation": d["validation"],
            "notes": d["notes"],
        })
    write_json(DECKS, {"decks": out})
    return out


if __name__ == "__main__":
    cards, group_id, kw_counts, stats_status, name_status, text_status, drive_primary, drive_any, no_text = main(official_path(__doc__))
    decks_out = convert_decks(group_id)
    coverage = {
        "total_groups": len(cards),
        "stats_status": dict(stats_status),
        "name_status": dict(name_status),
        "text_status": dict(text_status),
        "drive_primary_with_id": drive_primary,
        "drive_any_variant_with_id": drive_any,
        "groups_with_no_japanese_text": no_text,
        "keyword_types": len(kw_counts),
        "keyword_counts": dict(kw_counts.most_common()),
        "kinds": dict(collections.Counter(c["kind"] for c in cards)),
        "missing_stats_groups": [c["id"] for c in cards if c["stats_status"] == "missing"],
        "partial_name_groups": [c["id"] for c in cards if c["name_status"] == "partial"],
    }
    write_json(DATA_DIR / "coverage_phase2.json", coverage)
    write_json(DATA_DIR / "keywords.json", dict(kw_counts.most_common()))
    print("cards:", len(cards))
    print("stats:", dict(stats_status))
    print("names:", dict(name_status))
    print("texts:", dict(text_status))
    print("drive primary:", drive_primary, "/ 564; any variant:", drive_any)
    print("no JP text:", no_text)
    print("keywords:", len(kw_counts), kw_counts.most_common(15))
    print("partial names:", len(coverage["partial_name_groups"]))
    print("decks:", [(d["id"], sum(d["main_deck"].values()), len(d["monster_deck"])) for d in decks_out])
