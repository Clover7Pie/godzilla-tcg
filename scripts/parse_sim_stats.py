"""Parse Unofficial Godzilla Sim card set files (GDScript dicts) into stats.
Source: https://github.com/hunterdurbin/godzilla-sim (fan-made sim, CC/educational).
Fields per card: rank (grade I-IV), threat_level, counter_power (repel),
invasion_icon (advance icon), traits, card_type, colors.
Sim IDs: ESD01-001 -> SD01-001, EBP01-002 -> BP01-002, EPR-004 -> PR-004, etc.
"""
import re, json, glob

def parse_gd(path):
    text = open(path, encoding="utf-8", errors="ignore").read()
    cards = []
    # Each card is a { ... } block starting with "id":
    for m in re.finditer(r'"id":\s*"([^"]+)"(.*?)(?:\n\t\},|\n\t\}\n\])', text, re.S):
        cid, body = m.group(1), m.group(2)
        def num(field):
            mm = re.search(r'"%s":\s*(-?\d+)' % field, body)
            return int(mm.group(1)) if mm else None
        def arr(field):
            mm = re.search(r'"%s":\s*\[([^\]]*)\]' % field, body)
            if not mm: return []
            return [x.strip().strip('"') for x in mm.group(1).split(",") if x.strip()]
        def s(field):
            mm = re.search(r'"%s":\s*"([^"]*)"' % field, body)
            return mm.group(1) if mm else None
        cards.append({
            "sim_id": cid,
            "name_en": s("name"),
            "card_type": s("card_type"),
            "rank": num("rank"),
            "threat_level": num("threat_level"),
            "counter_power": num("counter_power"),
            "invasion_icon": num("invasion_icon"),
            "colors": arr("colors"),
            "traits": arr("traits"),
            "description_en": s("description"),
        })
    return cards

def to_jp(sim_id):
    # ESD01-001 -> SD01-001 ; EBP01-002 -> BP01-002 ; EPR-004 -> PR-004
    return re.sub(r'^E([A-Z]+)(\d+)-', r'\1\2-', sim_id) if False else sim_id[1:]

all_cards = {}
for path in sorted(glob.glob("/home/hatch/workspace/godzilla-tcg/scripts/sim/card_set_*.gd")):
    for c in parse_gd(path):
        jp = to_jp(c["sim_id"])
        all_cards[jp] = c
print("sim cards parsed:", len(all_cards))
json.dump(all_cards, open("/home/hatch/workspace/godzilla-tcg/data/sim_stats.json","w"), indent=1, ensure_ascii=False)

# Join with official JSON for Phase 1 (SD01-05 entries)
d = json.load(open("/home/hatch/workspace/goals/godzilla-card-game-research/files/godzilla-cardlist-1272.json"))
sd = [c for c in d if c['expansion'] in ('SD01','SD02','SD03','SD04','SD05')]
base = {}
for c in sd:
    base.setdefault(c['card_number'].rstrip('+'), c)
print("Phase 1 distinct base (incl Rage):", len(base))
missing = []
mismatch_icon = []
for b, c in sorted(base.items()):
    s = all_cards.get(b)
    if not s:
        missing.append(b); continue
    if c['step_icon'] and s.get('invasion_icon') is not None and int(c['step_icon']) != s['invasion_icon']:
        mismatch_icon.append((b, c['step_icon'], s['invasion_icon']))
print("missing in sim:", missing)
print("step_icon vs sim invasion_icon mismatches:", mismatch_icon)
# coverage stats
with_stats = [b for b in base if b in all_cards]
print("with sim stats:", len(with_stats))
# check kinds
for b in sorted(base):
    s = all_cards.get(b)
    if s:
        print(b, base[b]['card_name'], base[b]['card_kind'], "rank", s['rank'], "threat", s['threat_level'], "repel", s['counter_power'], "inv", s['invasion_icon'], "traits", s['traits'])
