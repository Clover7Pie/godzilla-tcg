"""Merge data/drive_mapping.json into data/cards.json.

Touches ONLY drive_id/drive_url on each variant and on the group-level
image (which mirrors one variant's picture). Used instead of a full
build_phase2_data.py rebuild, which needs the official card-list export.
Never removes an existing drive_id; aborts if the mapping disagrees
with an ID already present.
"""
import collections
import json
from pathlib import Path

DATA = Path(__file__).resolve().parent.parent / "data"
THUMB = "https://drive.google.com/thumbnail?id=%s&sz=w1000"


def key_of(picture):
    return picture.rsplit(".", 1)[0] + ".webp"


def main():
    mapping = json.loads((DATA / "drive_mapping.json").read_text(encoding="utf-8"))["files"]
    cards = json.loads((DATA / "cards.json").read_text(encoding="utf-8"))
    total = collections.Counter()
    have = collections.Counter()
    changed = 0
    for card in cards:
        for img in [card["image"], *card["variants"]]:
            fid = mapping.get(key_of(img["picture"]))
            if img.get("drive_id") and fid and img["drive_id"] != fid:
                raise SystemExit(f"conflict {card['id']} {img['picture']}: "
                                 f"{img['drive_id']} vs mapping {fid}")
            if fid and img.get("drive_id") != fid:
                img["drive_id"] = fid
                img["drive_url"] = THUMB % fid
                changed += 1
        for v in card["variants"]:
            total[v["expansion"]] += 1
            if v.get("drive_id"):
                have[v["expansion"]] += 1
    (DATA / "cards.json").write_text(
        json.dumps(cards, ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    for exp in sorted(total):
        print(f"{exp}: {have[exp]}/{total[exp]}")
    print(f"total variants with drive_id: {sum(have.values())}/{sum(total.values())}")
    print(f"image entries updated: {changed}")


if __name__ == "__main__":
    main()
