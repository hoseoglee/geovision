#!/usr/bin/env python3
"""카메라 '처음 들어온 날짜' 기록(cam_first_seen.json) 첫 채우기 (2026-12-18).

왜: 목록에서 새로 추가된 카메라를 위에 보이려면 카메라마다 들어온 시각이 필요한데, 지금까지는 기록이 없었다.
- 유튜브 라이브(livecams): AI 분류 시각(live/llm.json 의 at) = 목록에 들어온 때와 거의 같다.
- 그 밖의 출처: 그 수집기 코드가 git 에 처음 들어온 시각(출처를 붙이면 그 출처 카메라가 한꺼번에 들어온다).
이미 있는 기록은 덮지 않는다(더 이른 값을 남긴다). 이후 새 카메라는 서버(server/firstSeen.mjs)가 처음 본 시각으로 적는다.
사용: python3 scripts/backfill-cam-first-seen.py [상태폴더]
"""
import json, os, subprocess, sys, time
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
ST = Path(sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser('~/.anima/state/geovision'))
OUT = ST / 'cam_first_seen.json'

def load(p, d):
    try: return json.loads(p.read_text())
    except Exception: return d

db = load(ST / 'extcams.json', {'cams': []})
live = load(ST / 'live_cams.json', {'cams': []})
llm = load(ST / 'live' / 'llm.json', {})
cur = load(OUT, {'ids': {}})
ids: dict = cur.get('ids', {})

first_by_src: dict = {}
def src_time(src: str) -> int:
    if src not in first_by_src:
        t = 0
        for pat in (f"'{src}'", src):
            r = subprocess.run(['git', 'log', '--reverse', '--format=%ct', '-S', pat, '--', 'server/', 'scripts/'],
                               cwd=REPO, capture_output=True, text=True).stdout.split()
            if r: t = int(r[0]); break
        first_by_src[src] = t
    return first_by_src[src]

livecams_t = src_time('livecams')
n = 0
def put(cid, t):
    global n
    if not cid or not t: return
    old = ids.get(cid)
    if not old or t < old:
        ids[cid] = t; n += 1

for c in db.get('cams', []):
    if c.get('src') == 'livecams': continue
    put(c['id'], src_time(c.get('src', '')))
for c in live.get('cams', []):
    v = c.get('vid')
    put(c['id'], (llm.get(v) or {}).get('at') if v else None or livecams_t)
    if c['id'] not in ids: put(c['id'], livecams_t)

tmp = OUT.with_suffix('.tmp')
tmp.write_text(json.dumps({'v': 1, 'updatedAt': int(time.time()), 'ids': ids}, separators=(',', ':')))
tmp.replace(OUT)
print(f'기록 {len(ids)}대 (이번에 {n}대 채움) · 출처별 시각 {len(first_by_src)}개')
