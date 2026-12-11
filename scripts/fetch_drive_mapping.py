"""Fetch public Google Drive folder listings and build filename -> file ID mapping.
Root folder GZL id 1RNgrha7G283BY1s9bE4qXIinUSnXJOt4.

Uses embeddedfolderview, which lists ALL files in a folder (the normal
/drive/folders/ page only lists the first ~50). Each row is a flip-entry
div whose id="entry-<file id>" and whose flip-entry-title holds the
filename; the file/d/<id> link inside the same row is cross-checked
against the entry id. No IDs are guessed.
"""
import html
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"}
ROOT = "1RNgrha7G283BY1s9bE4qXIinUSnXJOt4"
OUT = Path(__file__).resolve().parent.parent / "data" / "drive_mapping.json"

ROW_RE = re.compile(
    r'<div class="flip-entry" id="entry-([A-Za-z0-9_\-]+)"[^>]*>(.*?)'
    r'<div class="flip-entry-last-modified">', re.S)
TITLE_RE = re.compile(r'flip-entry-title">([^<]+)</div>')
LINK_RE = re.compile(r'drive\.google\.com/file/d/([A-Za-z0-9_\-]+)/')


def fetch(folder_id):
    url = f"https://drive.google.com/embeddedfolderview?id={folder_id}#list"
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", errors="ignore")


def parse_rows(page):
    """Return [(file_id, name)] parsed per row so name and ID belong together."""
    rows = []
    for file_id, block in ROW_RE.findall(page):
        title = TITLE_RE.search(block)
        if not title:
            raise ValueError(f"row {file_id} has no title")
        link = LINK_RE.search(block)
        if link and link.group(1) != file_id:
            raise ValueError(f"row id {file_id} != link id {link.group(1)}")
        rows.append((file_id, html.unescape(title.group(1).strip())))
    return rows


def main():
    root_rows = parse_rows(fetch(ROOT))
    folders = {name: fid for fid, name in root_rows if "." not in name}
    print("subfolders:", folders, file=sys.stderr)
    mapping = {}
    for name, fid in sorted(folders.items()):
        time.sleep(0.5)
        files = [(i, n) for i, n in parse_rows(fetch(fid)) if "." in n]
        print(f"{name}: {len(files)} files", file=sys.stderr)
        for file_id, fname in files:
            key = f"{name}/{fname}"
            if key in mapping and mapping[key] != file_id:
                raise ValueError(f"duplicate {key}: {mapping[key]} vs {file_id}")
            mapping[key] = file_id
    out = {
        "root_folder_id": ROOT,
        "root_folder_url": f"https://drive.google.com/drive/folders/{ROOT}",
        "folders": folders,
        "files": dict(sorted(mapping.items())),
        "thumbnail_url_pattern": "https://drive.google.com/thumbnail?id=<FILE_ID>&sz=w1000",
    }
    OUT.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print("total files:", len(mapping))


if __name__ == "__main__":
    main()
