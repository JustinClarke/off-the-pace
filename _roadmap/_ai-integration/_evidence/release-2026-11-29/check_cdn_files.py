#!/usr/bin/env python3
"""HEAD every file a published manifest names. Read-only. Usage: check_cdn_files.py [base-url]"""
import concurrent.futures as cf, json, sys, urllib.error, urllib.request
base = sys.argv[1] if len(sys.argv) > 1 else "https://storage.googleapis.com/off-the-pace-cdn"
m = json.load(urllib.request.urlopen(f"{base}/data/_manifest.json"))
paths = []
def walk(node):
    kids = node.get("partitions") or node.get("subPartitions")
    if kids:
        for k in kids: walk(k)
    elif node.get("path", "").endswith(".parquet"):
        paths.append(node["path"])
    else:
        paths.append(node["path"] + ".parquet")
for t in m["tables"]: walk(t)
paths += [c["path"] for c in (m.get("assistant") or {}).get("cards", [])]
if m.get("assistant"): paths.append("/data/assistant/catalogue.json")
def head(p):
    err = None
    for _ in range(3):  # retry dropped connections; an HTTP status is final
        try: urllib.request.urlopen(urllib.request.Request(base + p, method="HEAD"), timeout=30); return None
        except urllib.error.HTTPError as e: return (e.code, p)
        except Exception as e: err = str(e)
    return (err, p)
bad = [r for r in cf.ThreadPoolExecutor(16).map(head, paths) if r]
print(f"version {m['version']}: {len(paths)} files named, {len(bad)} missing")
for r in bad[:20]: print(" ", *r)
sys.exit(1 if bad else 0)
