"""Fetch public Google Drive folder pages and build filename -> file ID mapping.
Root folder GZL id 1RNgrha7G283BY1s9bE4qXIinUSnXJOt4.
Parsing: each file row in the folder HTML has data-id="<file id>" and
data-tooltip="<filename> Image". No IDs are guessed.
"""
import re, json, sys, urllib.request, time

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"}
ROOT = "1RNgrha7G283BY1s9bE4qXIinUSnXJOt4"

def fetch(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode("utf-8", errors="ignore")

def parse_files(html):
    # returns list of (file_id, filename) in page order
    out = []
    for fid, name in re.findall(r'data-id="([A-Za-z0-9_\-]{28,})"[^>]{0,300}?data-tooltip="([^"]+?)"', html):
        name = name.replace(" Shared folder", "").removesuffix(" Image")
        out.append((fid, name))
    return out

def parse_folders(html):
    # folder rows have data-tooltip="<NAME>" without extension; data-id is folder id
    out = {}
    for fid, name in parse_files(html):
        if "." not in name:
            out[name] = fid
    return out

root_html = fetch(f"https://drive.google.com/drive/folders/{ROOT}")
folders = parse_folders(root_html)
print("subfolders:", folders, file=sys.stderr)
mapping = {}
for name, fid in sorted(folders.items()):
    time.sleep(0.5)
    html = fetch(f"https://drive.google.com/drive/folders/{fid}")
    files = parse_files(html)
    print(f"{name}: {len(files)} entries", file=sys.stderr)
    for file_id, fname in files:
        if "." in fname:  # files only
            key = f"{name}/{fname}"
            if key in mapping and mapping[key] != file_id:
                print(f"  DUP {key}", file=sys.stderr)
            mapping[key] = file_id
out = {
    "root_folder_id": ROOT,
    "root_folder_url": f"https://drive.google.com/drive/folders/{ROOT}",
    "folders": folders,
    "files": mapping,
    "thumbnail_url_pattern": "https://drive.google.com/thumbnail?id=<FILE_ID>&sz=w1000",
}
with open("/home/hatch/workspace/godzilla-tcg/data/drive_mapping.json", "w") as f:
    json.dump(out, f, indent=2, ensure_ascii=False)
print("total files:", len(mapping))
