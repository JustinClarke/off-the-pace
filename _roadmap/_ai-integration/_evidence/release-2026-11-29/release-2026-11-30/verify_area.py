"""Compare a bucket area with the local export and the pre-release inventory. Read-only.

Usage: verify_area.py staging|prod INVENTORY.json   (INVENTORY: `gcloud storage objects list 'gs://BUCKET/**' --format=json`)
"""
import base64
import collections
import hashlib
import json
import os
import sys

R = os.path.dirname(os.path.abspath(__file__))
LOCAL = '/Users/justin/github/off-the-pace/app/public/data'
area, inventory = sys.argv[1], sys.argv[2]
prefix = {'staging': 'staging/', 'prod': ''}[area]

now = {o['name']: o for o in json.load(open(inventory))}
pre = {o['name']: o for o in json.load(open(f'{R}/pre_inventory.json'))}


def md5(path):
    return base64.b64encode(hashlib.md5(open(path, 'rb').read()).digest()).decode()


local = {}
for root, _, files in os.walk(LOCAL):
    for f in files:
        p = os.path.join(root, f)
        local[os.path.relpath(p, LOCAL)] = p

missing, differ, no_md5, cache = [], [], [], collections.Counter()
for rel, path in sorted(local.items()):
    o = now.get(f'{prefix}data/{rel}')
    if not o:
        missing.append(rel)
        continue
    if int(o['size']) != os.path.getsize(path):
        differ.append(rel)
    elif not o.get('md5_hash'):
        no_md5.append(rel)
    elif o['md5_hash'] != md5(path):
        differ.append(rel)
    cache[o.get('cache_control')] += 1

total = sum(os.path.getsize(p) for p in local.values())
print(f'{area}: local files {len(local)} ({total / 1e6:.1f} MB) | identical {len(local) - len(missing) - len(differ) - len(no_md5)}'
      f' | missing {len(missing)} | different {len(differ)} | no md5 {len(no_md5)}')
for label, items in (('missing', missing), ('different', differ), ('no md5', no_md5)):
    for rel in items[:10]:
        print(f'  {label}: {rel}')
print('cache-control on these objects:', dict(cache))

# Nothing may be deleted, and nothing outside the area's data/ may change.
deleted = [n for n in pre if n not in now]
outside = [n for n, o in now.items()
           if not n.startswith((f'{prefix}data/', 'backup-')) and not (area == 'prod' and n.startswith('staging/'))
           and (n not in pre or pre[n]['crc32c_hash'] != o['crc32c_hash'])]
models = [n for n, o in now.items() if n.startswith(('models/', 'staging/models/'))
          and (n not in pre or pre[n]['generation'] != o['generation'])]
print(f'deleted since backup: {len(deleted)} {deleted[:5]}')
print(f'new or changed outside {prefix}data/: {len(outside)} {outside[:5]}')
print(f'model objects new or rewritten: {len(models)} {models[:5]}')
sys.exit(1 if missing or differ or no_md5 or deleted or outside or models else 0)
