"""Download backup objects over their public URL, resuming partial files, and check every MD5 against the
inventory taken from the source before the backup. Writes only into backup-copy/ beside this script.
Usage: fetch_backup.py tree [tree ...]   (data, models)    --check-only to report what is still missing."""
import base64, concurrent.futures as cf, hashlib, json, os, subprocess, sys, time, urllib.parse
R = os.path.dirname(os.path.abspath(__file__))
PREFIX = 'backup-20261129T200723Z/'
BASE = 'https://storage.googleapis.com/off-the-pace-cdn/'
check_only = '--check-only' in sys.argv
trees = [a for a in sys.argv[1:] if not a.startswith('--')]
objs = [o for o in json.load(open(f'{R}/pre_inventory.json')) if o['name'].split('/')[0] in trees]

def good(o):
    p = f"{R}/backup-copy/{o['name']}"
    if not os.path.isfile(p) or os.path.getsize(p) != int(o['size']):
        return False
    return base64.b64encode(hashlib.md5(open(p, 'rb').read()).digest()).decode() == o['md5_hash']

def fetch(o):
    p = f"{R}/backup-copy/{o['name']}"
    part = p + '.part'
    os.makedirs(os.path.dirname(p), exist_ok=True)
    for _ in range(40):
        subprocess.run(['curl', '-sf', '--connect-timeout', '20', '--speed-limit', '1000', '--speed-time', '45',
                        '-C', '-', '-o', part, BASE + urllib.parse.quote(PREFIX + o['name'])])
        if os.path.isfile(part) and os.path.getsize(part) >= int(o['size']):
            os.replace(part, p)
            if good(o):
                return True
            os.remove(p)
        time.sleep(2)
    return False

todo = [o for o in objs if not good(o)]
print(f"{len(objs)} objects in {trees}: {len(objs)-len(todo)} verified, {len(todo)} to fetch "
      f"({sum(int(o['size']) for o in todo)/1e6:.0f} MB)", flush=True)
if check_only:
    sys.exit(0)
done = failed = 0
last = time.time()
with cf.ThreadPoolExecutor(4) as pool:
    for fut in cf.as_completed([pool.submit(fetch, o) for o in sorted(todo, key=lambda o: int(o['size']))]):
        done += 1
        failed += not fut.result()
        if time.time() - last > 420:
            last = time.time()
            print(f'progress {done}/{len(todo)}, failed {failed}', flush=True)
left = [o['name'] for o in objs if not good(o)]
print(f'FINISHED {len(objs)-len(left)}/{len(objs)} verified by md5; failed: {left[:5]}', flush=True)
sys.exit(1 if left else 0)
