"""Download every hosted file from the live site and compare its sha256 with the tested build. Read-only."""
import concurrent.futures as cf, gzip, hashlib, os, subprocess, sys, urllib.parse
R = os.path.dirname(os.path.abspath(__file__)); L = 'https://off-the-pace.web.app/'
rows = [l.rstrip('\n').split(None, 1) for l in open(f'{R}/dist.sha256')]
def check(row):
    digest, name = row
    url = L + ('' if name == 'index.html' else urllib.parse.quote(name))
    for _ in range(3):
        p = subprocess.run(['curl', '-sf', '--compressed', '--max-time', '500', url], capture_output=True)
        if p.returncode == 0:
            return name, hashlib.sha256(p.stdout).hexdigest() == digest
    return name, None
with cf.ThreadPoolExecutor(4) as pool:
    res = list(pool.map(check, rows))
print(f"served files identical to tested build: {sum(r is True for _, r in res)}/{len(res)}, different: {[n for n, r in res if r is False][:5]}, not fetched: {[n for n, r in res if r is None][:5]}")
sys.exit(0 if all(r is True for _, r in res) else 1)
