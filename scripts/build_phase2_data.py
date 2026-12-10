# -*- coding: utf-8 -*-
"""Build Phase 2 data: all 564 card groups (base number + card name).
See module docstring in git history / README for full source notes."""
import json, re, collections, importlib.util

BASE = "/home/hatch/workspace"
OFFICIAL = BASE + "/goals/godzilla-card-game-research/files/godzilla-cardlist-1272.json"
SIM_JSON = BASE + "/godzilla-tcg/data/sim_stats.json"
DRIVE_JSON = BASE + "/godzilla-tcg/data/drive_mapping.json"
PHASE1 = BASE + "/godzilla-tcg/data/phase1_cards.json"
DECKS_V1 = BASE + "/godzilla-tcg/data/decks.json"
OUT = BASE + "/godzilla-tcg/data/cards.json"


def base_num(n):
    return re.sub(r"\++$", "", n)


spec = importlib.util.spec_from_file_location("bp1", BASE + "/godzilla-tcg/scripts/build_phase1_data.py")
bp1 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bp1)
T = bp1.T
phase1 = json.load(open(PHASE1))
P1_BY_NUM = {c["number"]: c for c in phase1}

TRAIT_ZH = dict(bp1.TRAIT_ZH)
TRAIT_ZH.update({
    "FINAL_WARS": "最終戰爭", "FEST": "哥吉卡祭", "GIGAN": "蓋剛",
    "BIOLLANTE": "碧奧蘭蒂", "SACRED_GUARDIAN_BEASTS": "聖守護獸",
    "SPACEGODZILLA": "太空哥吉拉", "MECH": "機械", "FOURTH_FORM": "第四形態",
    "ANGUIRUS": "安基拉斯", "TOKEN": "衍生物", "KAISER_GHIDORAH": "凱撒基多拉",
    "JET_JAGUAR": "噴射美洲豹", "MOGUERA": "摩格拉",
    "CHIBI_GODZILLA_RAIDS_AGAIN": "小小哥吉拉來襲", "GHIDORAH": "基多拉",
    "MONSTER_X": "怪獸X", "CHIBI": "小小", "GODZILLA_THE_RIDE": "哥吉拉乘車",
    "MINILLA": "迷你拉", "KING_CAESAR": "王者西薩", "HEDORAH": "黑多拉",
    "MANDA": "曼達", "BARAGON": "巴拉剛", "THIRD_FORM": "第三形態",
    "GODZILLA_EARTH": "哥吉拉・地球", "EBIRAH": "艾比拉", "KUMONGA": "庫蒙加",
    "KAMACURAS": "卡瑪庫拉斯", "ORGA": "奧魯加", "SECOND_FORM": "第二形態",
    "GODZILLA_JR": "哥吉拉Jr.", "ZILLA": "吉拉", "TITANOSAURUS": "泰坦龍",
    "MEGANULA": "美加紐拉", "MEGAGUIRUS": "美加基拉斯", "GOROSAURUS": "哥羅龍",
    "VARAN": "巴朗", "GIANT_CONDOR": "大禿鷹", "GABARA": "加巴拉",
    "MEGALON": "美加洛", "CRYSTAL": "結晶", "GHOGO": "高高",
    "DESGHIDORAH": "死亡基多拉", "DAGAHRA": "達加拉",
    "HIGHER_DIMENSIONAL": "高次元", "SERVUM": "瑟爾瓦姆",
    "VALKYRIE": "瓦爾基麗", "GEZORA": "蓋佐拉", "GANIMES": "卡尼美",
    "KAMOEBAS": "卡美巴", "SANDA": "珊達", "GAIRA": "蓋拉",
})
COLOR_ZH = {"赤": "紅", "青": "藍", "緑": "綠", "白": "白"}
KIND_ZH = {"怪獣": "怪獸", "交戦": "交戰", "戦略": "戰略", "怒り": "怒氣"}

KATA = {
    "メカキングギドラ": "機械王者基多拉", "キングギドラ": "王者基多拉",
    "スペースゴジラ": "太空哥吉拉", "メカゴジラ": "機械哥吉拉",
    "スーパーメカゴジラ": "超級機械哥吉拉", "ゴジラザウルス": "哥吉拉龍",
    "ゴジラジュニア": "哥吉拉Jr.", "ベビーゴジラ": "哥吉拉寶寶",
    "リトルゴジラ": "小哥吉拉", "ちびメカゴジラ": "小小機械哥吉拉",
    "ちびモスラ": "小小摩斯拉", "ちびゴジラ": "小小哥吉拉",
    "ゴジラアース": "哥吉拉・地球", "ゴジラ・フィリウス": "哥吉拉・菲利烏斯",
    "ゴジラウルティマ": "哥吉拉Ultima", "ゴジラアクアティリス": "哥吉拉Aquatilis",
    "ゴジラアンフィビア": "哥吉拉Amphibia", "ゴジラテレストリス": "哥吉拉Terrestris",
    "ゴジラ・ザ・ライド": "哥吉拉・乘車", "ゴジラ・フェス": "哥吉拉祭",
    "フェス・ゴジラ": "祭典哥吉拉", "ゴジカ・フェス": "哥吉卡祭",
    "バーニングゴジラ": "燃燒哥吉拉", "キングシーサー": "王者西薩",
    "ジェットジャガー": "噴射美洲豹", "オキシジェン・デストロイヤー": "氧氣破壞者",
    "オールウェポンアタック": "全武器攻擊", "ハイパースパイラル熱線": "超螺旋熱線",
    "ウラニウム熱線": "鈾熱線", "ブラッディ・チェーンソー": "血腥電鋸",
    "プチ・レールガン": "小型磁軌砲", "インファント島": "嬰兒島",
    "ギャラクシーオデッセイ": "銀河奧德賽", "グレートクラッシュ": "大衝撞",
    "スターファルコン": "星際獵鷹", "ランドモゲラー": "陸地摩格拉",
    "ファイヤーラドン": "火焰拉頓", "オルガフェイズ": "奧魯加形態",
    "カイザーギドラ": "凱撒基多拉", "デスギドラ": "死亡基多拉",
    "モンスターX": "怪獸X", "レインボーモスラ": "彩虹摩斯拉",
    "アクアモスラ": "水棲摩斯拉", "モスラレオ": "摩斯拉雷歐",
    "鎧モスラ": "鎧甲摩斯拉", "原始モスラ": "原始摩斯拉",
    "モスラ3": "摩斯拉3", "ゴジラ2000": "哥吉拉2000",
    "デストロイア": "破壞獸", "ビオランテ": "碧奧蘭蒂",
    "メガギラス": "美加基拉斯", "メガニューラ": "美加紐拉",
    "チタノザウルス": "泰坦龍", "カマキラス": "卡瑪庫拉斯",
    "アンギラス": "安基拉斯", "ガイガン": "蓋剛",
    "ヘドラ": "黑多拉", "バトラ": "巴特拉",
    "モスラ": "摩斯拉", "ラドン": "拉頓",
    "マンダ": "曼達", "バラゴン": "巴拉剛",
    "ガバラ": "加巴拉", "メガロ": "美加洛",
    "クモンガ": "庫蒙加", "エビラ": "艾比拉",
    "オルガ": "奧魯加", "モゲラ": "摩格拉",
    "ギドラ": "基多拉", "ゴジラ": "哥吉拉",
    "ミニラ": "迷你拉", "ガルーダ": "迦樓羅",
    "ガニメ": "卡尼美", "ゲゾラ": "蓋佐拉",
    "カメーバ": "卡美巴", "バラン": "巴朗",
    "ゴロザウルス": "哥羅龍", "ゴーゴ": "高高",
    "サンダ": "珊達", "ガイラ": "蓋拉",
    "ジラ": "吉拉", "ダガーラ": "達加拉",
    "セルヴァム": "瑟爾瓦姆", "ヴァルチャー": "禿鷹",
    "ドラット": "多拉特", "カイザー": "凱撒",
    "キング": "王者", "メカ": "機械",
    "スペース": "太空", "バース島": "巴斯島",
    "スーパーX": "超級X", "メーサー": "梅瑟",
    "ビーム": "光束", "フェス": "祭",
    "モゲラー": "摩格拉", "ハンター": "獵人",
    "星雲人": "星雲人", "幼虫": "幼蟲",
    "成虫": "成蟲", "飛行形態": "飛行形態",
    "植獣形態": "植獸形態", "花獣形態": "花獸形態",
    "第2形態": "第二形態", "第3形態": "第三形態",
    "第4形態": "第四形態", "しらさぎ": "白鷺",
    "ちび": "小小", "ミレニアム": "千禧年",
    "アース": "地球", "シティ": "城市", "エターナル": "永恆",
    "タワー": "塔",
    "FINAL WARS": "最終戰爭", "M.O.G.E.R.A.": "M.O.G.E.R.A.",
}

HAND_NAMES = {
    "はじまりのふたり": "最初的兩人",
    "ゴジラ、空を飛ぶ": "哥吉拉，在天空飛翔",
    "東京ドームシティに「ゴジラ」来襲。": "「哥吉拉」來襲東京巨蛋城。",
    "「巨大不明生物の上陸はありません」": "「沒有巨大不明生物登陸」",
    "ゴジラ ゴジラ・フェスに現わる": "哥吉拉 現身哥吉拉祭",
    "バース島のゴジラとリトル": "巴斯島的哥吉拉與小哥吉拉",
    "ヤシオリ作戦 -無人在来線爆弾-": "矢志織作戰 -無人傳統線炸彈-",
    "無人在来線爆弾": "無人傳統線炸彈",
    "特殊潜行艇さつま": "特殊潛行艇薩摩",
    "メガロとガイガン、悪役タッグ": "美加洛與蓋剛，惡役搭檔",
    "モスラ親子の絆": "摩斯拉親子的羈絆",
    "千年竜王キングギドラ": "千年龍王王者基多拉",
    "仕組まれた未来": "被安排的未來",
    "人類の罪と罰。": "人類的罪與罰。",
    "信じられない光景": "難以置信的光景",
    "銀座壊滅": "銀座毀滅",
    "這い寄る厄災": "迫近的災厄",
    "異変を探れ！": "調查異變！",
    "中央区銀座 立入禁止指定区域": "中央區銀座 禁止進入指定區域",
    "芦ノ湖の怪獣": "蘆之湖的怪獸",
    "連れ去られた怪獣達": "被帶走的怪獸們",
    "空駆ける繭糸": "翱翔天空的繭絲",
    "タバ作戦": "塔巴作戰",
    "噛みつき": "啃咬",
    "噛みつき攻撃！": "啃咬攻擊！",
    "ゴジラ捕獲！": "捕獲哥吉拉！",
    "白亜紀型キングギドラ(1998)": "白堊紀型王者基多拉（1998）",
    "高次元怪獣ギドラ": "高次元怪獸基多拉",
    "第1機龍隊 家城茜": "第一機龍隊 家城茜",
    "3式機龍": "三式機龍",
    "3式機龍〈改〉": "三式機龍〈改〉",
    "90式メーサー殺獣光線車": "90式梅瑟殺獸光線車",
    "92式メーサービーム戦車": "92式梅瑟光束戰車",
    "92式メーサー戦車（改）": "92式梅瑟戰車（改）",
    "ゼロ式機獣 Gブレイカー": "零式機獸 G破壞者",
    "AC-3 しらさぎ": "AC-3 白鷺",
    "内閣搭乗ヘリコプター": "內閣搭乘直升機",
    "福岡タワー決戦": "福岡塔決戰",
    "大コンドル": "大禿鷹",
    "モスラ3 キングギドラ来襲": "摩斯拉3 王者基多拉來襲",
    "ゴジラ2000 ミレニアム": "哥吉拉2000 千禧年",
    "ゴジラ FINAL WARS": "哥吉拉 最終戰爭",
    "ゴジラ ギャラクシーオデッセイ": "哥吉拉 銀河奧德賽",
    "M宇宙ハンター星雲人の罠": "M宇宙獵人星雲人的陷阱",
    "X星人の母艦": "X星人的母艦",
    "1億3千万年の旅": "1億3千萬年的旅",
    "絡みつく恐怖": "纏繞的恐怖",
    "受け継がれし命": "傳承下來的生命",
}

SHINJITAI = str.maketrans({
"亜": "亞", "囲": "圍", "栄": "榮", "営": "營", "応": "應", "桜": "櫻",
"奥": "奧", "隠": "隱", "拡": "擴", "覚": "覺", "楽": "樂", "気": "氣",
"挙": "舉", "厳": "嚴", "効": "效", "広": "廣", "国": "國", "黒": "黑",
"済": "濟", "雑": "雜", "残": "殘", "歯": "齒", "児": "兒", "実": "實",
"写": "寫", "収": "收", "処": "處", "図": "圖", "数": "數", "声": "聲",
"専": "專", "戦": "戰", "浅": "淺", "増": "增", "属": "屬", "対": "對",
"団": "團", "断": "斷", "遅": "遲", "昼": "晝", "虫": "蟲", "鉄": "鐵",
"転": "轉", "点": "點", "伝": "傳", "党": "黨", "湯": "湯", "灯": "燈",
"当": "當", "発": "發", "髪": "髮", "変": "變", "辺": "邊", "弁": "辯",
"歩": "步", "毎": "每", "万": "萬", "満": "滿", "訳": "譯", "余": "餘",
"与": "與", "両": "兩", "乗": "乘", "乱": "亂", "労": "勞", "涙": "淚",
"歴": "歷", "練": "練", "連": "連", "録": "錄", "論": "論", "隣": "鄰",
"霊": "靈", "礼": "禮", "歳": "歲", "仏": "佛", "会": "會", "体": "體",
"価": "價", "売": "賣", "学": "學", "旧": "舊", "沢": "澤", "浜": "濱",
"竜": "龍", "円": "圓", "圧": "壓", "帰": "歸", "戸": "戶", "駆": "驅",
"験": "驗", "険": "險", "検": "檢", "権": "權", "歓": "歡", "館": "館",
"覧": "覽", "観": "觀", "証": "證", "読": "讀", "運": "運", "遠": "遠",
"壊": "壞", "撃": "擊", "捨": "捨", "巻": "卷", "帯": "帶",
})
FW_DIGITS = str.maketrans("０１２３４５６７８９", "0123456789")
CIRCLED = {"㉑": "21", "㉒": "22", "㉓": "23", "㉔": "24", "㉕": "25",
"㉖": "26", "㉗": "27", "㉘": "28", "㉙": "29", "㉚": "30",
"①": "1", "②": "2", "③": "3", "④": "4", "⑤": "5",
"⑥": "6", "⑦": "7", "⑧": "8", "⑨": "9", "⑩": "10"}
KANA_RE = re.compile(r"[\u3040-\u30fa\u30fd-\u30ff]")

def translate_name(jp):
    if not jp:
        return "", "none"
    if jp in HAND_NAMES:
        return HAND_NAMES[jp], "hand"
    s = jp
    for k in sorted(KATA, key=len, reverse=True):
        s = s.replace(k, KATA[k])
    s = s.translate(SHINJITAI)
    s = s.replace("(", "（").replace(")", "）")
    s = s.replace("ｘ", "×").replace("･", "・")
    s = s.replace("の", "的").replace("と", "和")
    if KANA_RE.search(s):
        return s, "partial"
    return s, "auto"


GLOSSARY = [
    ("あなたの捨て札に", "你的棄牌區有"), ("あなたの捨て札", "你的棄牌區"),
    ("相手の捨て札", "對手的棄牌區"), ("捨て札に", "棄牌區有"),
    ("あなたの山札を上から", "將你的牌庫頂"), ("山札を上から", "將牌庫頂"),
    ("あなたの山札", "你的牌庫"), ("相手の山札", "對手的牌庫"),
    ("あなたの手札", "你的手牌"), ("相手の手札", "對手的手牌"),
    ("あなたの怪獣カード", "你的怪獸卡"), ("相手の怪獣カード", "對手的怪獸卡"),
    ("あなたの交戦カード", "你的交戰卡"), ("相手の交戦カード", "對手的交戰卡"),
    ("あなたの戦略カード", "你的戰略卡"), ("相手の戦略カード", "對手的戰略卡"),
    ("怪獣カード", "怪獸卡"), ("交戦カード", "交戰卡"), ("戦略カード", "戰略卡"),
    ("怪獣", "怪獸"), ("交戦", "交戰"), ("戦略", "戰略"),
    ("捨て札にする", "置入棄牌區"), ("捨て札", "棄牌區"),
    ("捨てる", "捨棄"), ("捨て", "捨棄"),
    ("破壊する", "破壞"), ("破壊", "破壞"),
    ("撃退力", "擊退力"), ("威脅度", "威脅度"), ("撃退", "擊退"),
    ("強襲", "強襲"), ("進化", "進化"), ("覚醒", "覺醒"), ("圧倒", "壓倒"),
    ("逆襲", "逆襲"), ("怒り", "怒氣"), ("進攻時", "進攻時"),
    ("出現時", "出現時"), ("進攻", "進攻"),
    ("増やす", "增加"), ("増える", "增加"), ("減らす", "減少"), ("減る", "減少"),
    ("選択", "選擇"), ("選ぶ", "選擇"), ("指定", "指定"),
    ("公開する", "公開"), ("公開", "公開"), ("探す", "尋找"),
    ("加える", "加入"), ("戻す", "返回"), ("置く", "放置"),
    ("登場", "登場"), ("前進", "前進"), ("移動", "移動"),
    ("重ねる", "重疊"), ("重ね", "重疊"), ("洗う", "重洗"),
    ("手札", "手牌"), ("山札", "牌庫"), ("エリア", "區域"),
    ("引く", "抽"), ("抽", "抽"),
    ("以上", "以上"), ("以下", "以下"), ("合計", "合計"),
    ("枚", "張"), ("毎", "每"), ("場合", "情況"),
    ("相手", "對手"), ("あなた", "你"), ("自分", "自己"),
    ("これの", "此卡的"), ("このカード", "此卡"), ("これ", "此卡"),
    ("できる", "可以"), ("できない", "無法"), ("される", "被"),
    ("する", ""), ("なければ", "若無"), ("なら", "若"),
    ("とき", "時"), ("たら", "時"),
    ("になるよう", "變成"), ("になる", "變成"),
    ("まで", "到"), ("から", "從"),
    ("の", "的"), ("を", ""), ("に", ""), ("は", ""), ("が", ""),
    ("と", "和"), ("も", "也"), ("で", ""),
    ("へ", "往"), ("や", "或"), ("か", "或"),
    ("ない", "不"),
    ("フェイズ", "階段"), ("カード", "卡"), ("それ", "該牌"),
    ("させる", ""),
    ("持つ", "持有"),
    ("ある", "有"), ("いる", "在"), ("なる", "成為"),
]




LB = chr(0x3010)
RB = chr(0x3011)


def translate_effect(jp):
    if not jp:
        return None
    s = jp.replace("⁅", LB).replace("＠⁆", RB)
    def trait_sub(m):
        zh, _st = translate_name(m.group(1))
        return "《" + zh + "》"
    pat = LB + "《([^" + RB + "]*)》" + RB
    s = re.sub(pat, trait_sub, s)
    s = s.translate(FW_DIGITS)
    for c, r in CIRCLED.items():
        s = s.replace(c, r)
    s = s.replace("(", "（").replace(")", "）")
    for a, b in GLOSSARY:
        s = s.replace(a, b)
    s = s.translate(SHINJITAI)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def keywords_of(text_jp_norm):
    out = []
    pat = LB + "([^" + RB + "]+)" + RB
    for m in re.finditer(pat, text_jp_norm or ""):
        inner = m.group(1).strip()
        if not inner or inner.startswith("《"):
            continue
        out.append(inner)
    return out


def main():
    official = json.load(open(OFFICIAL))
    sim = json.load(open(SIM_JSON))
    drive_files = json.load(open(DRIVE_JSON))["files"]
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
        raw = canon.get("text") or ""
        text_jp = raw.replace("⁅", LB).replace("＠⁆", RB) if raw else ""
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
        p1 = P1_BY_NUM.get(b)
        if p1 is not None and p1["name_jp"] == name_jp and b in T:
            name_zh, text_zh, fx = T[b]
            nstatus = "hand"
            tstatus = "hand" if text_zh else "none"
            if not text_jp:
                text_zh = None
        else:
            name_zh, nstatus = translate_name(name_jp)
            fx = []
            text_zh = translate_effect(raw) if text_jp else None
            tstatus = "glossary" if text_zh else "none"
        if kind == "怒り" and not name_jp:
            name_zh, nstatus = "", "none"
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
            "advance_icon": adv, "traits": traits,
            "keywords": sorted(set(kws)),
            "text_jp": text_jp, "text_zh": text_zh, "text_status": tstatus,
            "effects": fx, "image": primary, "variants": var_list,
            "stats_status": sstatus, "source": source,
        })
    cards.sort(key=lambda c: (exp_order.get(c["expansion"], 99), c["number"], c["name_jp"]))
    json.dump(cards, open(OUT, "w"), ensure_ascii=False, indent=1)
    return cards, group_id, kw_counts, stats_status, name_status, text_status, drive_primary, drive_any, no_text


def convert_decks(group_id):
    def to_gid(base):
        p1 = P1_BY_NUM.get(base)
        if p1 is None:
            return base
        return group_id[(base, p1["name_jp"])]
    decks_v1 = json.load(open(DECKS_V1))["decks"]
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
    json.dump({"decks": out}, open(DECKS_V1, "w"), ensure_ascii=False, indent=1)
    return out


if __name__ == "__main__":
    cards, group_id, kw_counts, stats_status, name_status, text_status, drive_primary, drive_any, no_text = main()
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
    json.dump(coverage, open(BASE + "/godzilla-tcg/data/coverage_phase2.json", "w"), ensure_ascii=False, indent=1)
    json.dump(dict(kw_counts.most_common()), open(BASE + "/godzilla-tcg/data/keywords.json", "w"), ensure_ascii=False, indent=1)
    print("cards:", len(cards))
    print("stats:", dict(stats_status))
    print("names:", dict(name_status))
    print("texts:", dict(text_status))
    print("drive primary:", drive_primary, "/ 564; any variant:", drive_any)
    print("no JP text:", no_text)
    print("keywords:", len(kw_counts), kw_counts.most_common(15))
    print("partial names:", len(coverage["partial_name_groups"]))
    print("decks:", [(d["id"], sum(d["main_deck"].values()), len(d["monster_deck"])) for d in decks_out])
