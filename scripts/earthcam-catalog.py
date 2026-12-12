#!/usr/bin/env python3
"""EarthCam 지도 검색의 '색인 카메라'(EarthCam 이 직접 운영하지 않는 제3자 웹캠) 전체 목록 만들기 (2026-12-12)

EarthCam 자체 네트워크(ECN, 약 300대)는 server/extcams.mjs 의 earthcam 수집기가 바로 받는다.
이 스크립트는 earthcam.com/mapsearch 지도가 '네트워크 밖 카메라'로 띄우는 목록(약 4~5천 대)을 모은다.
  1) /api/mapsearch/get_locations 는 보이는 범위(bbox)의 카메라를 주는데 범위가 넓으면 일부만 준다 →
     칸을 잘게 나눠(많이 나오면 4등분 반복) 전부 받는다. 초당 1건, 칸 결과는 캐시해 재실행 시 다시 묻지 않는다.
  2) 좌표는 EarthCam 이 이미 준다(지오코딩 불필요).
  3) 2017년 무렵 색인된 것이 많아 사라진 사이트가 섞여 있다 → 원본 주소를 한 번씩 열어 보고
     (DNS 없음·연결 거부·404/410·유튜브 삭제 영상) 죽은 것은 뺀다. 결과는 캐시(30일 뒤 다시 확인).
  4) 썸네일(camshots)은 색인 당시 한 번 찍힌 옛 사진이라 '정지화면'으로 쓰지 않는다 →
     유튜브는 재생 주소(embedUrl), 나머지는 원본 페이지 링크(pageUrl)만.
결과 파일은 server/extcams.mjs 의 earthcamdir 수집기가 읽는다.

출력(기본 ~/.anima/state/geovision = 컨테이너 /state):
  earthcam_tiles.json   칸 → 카메라 목록 캐시
  earthcam_check.json   주소 → 생존 확인 결과 캐시
  earthcam_dir.json     {updatedAt, cams:[{id,name,city,country,lat,lng,pageUrl,embedUrl?,src}]}
사용: python3 scripts/earthcam-catalog.py [--state DIR] [--refresh-tiles] [--no-check]
"""
import concurrent.futures as cf
import hashlib, json, os, re, socket, ssl, sys, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131 Safari/537.36'
API = 'https://www.earthcam.com/api/mapsearch/get_locations'
SPLIT_AT = 150          # 한 칸에서 이만큼 이상 나오면 잘렸을 수 있으니 4등분
MIN_SPAN = 0.25         # 이보다 작은 칸은 더 나누지 않는다
CHECK_TTL = 30 * 86400

args = sys.argv[1:]
state = Path(args[args.index('--state') + 1] if '--state' in args else os.path.expanduser('~/.anima/state/geovision'))
state.mkdir(parents=True, exist_ok=True)
TILES, CHECK, OUT = state / 'earthcam_tiles.json', state / 'earthcam_check.json', state / 'earthcam_dir.json'


def load(p, default):
    try:
        return json.loads(p.read_text())
    except Exception:
        return default


def save(p, obj):
    tmp = p.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj, ensure_ascii=False))
    tmp.replace(p)


tiles = {} if '--refresh-tiles' in args else load(TILES, {})
last_call = [0.0]


def fetch_tile(s, w, n, e):
    key = f'{s},{w},{n},{e}'
    if key in tiles:
        return tiles[key]
    wait = 1.0 - (time.time() - last_call[0])
    if wait > 0:
        time.sleep(wait)
    q = dict(nwx=n, nwy=w, nex=n, ney=e, sex=s, sey=e, swx=s, swy=w, zoom=10)
    req = urllib.request.Request(f'{API}?{urllib.parse.urlencode(q)}', headers={'User-Agent': UA, 'Referer': 'https://www.earthcam.com/mapsearch/'})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                d = json.loads(r.read())
            break
        except Exception as ex:
            print('  재시도', key, ex, file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    else:
        raise RuntimeError(f'칸 {key} 실패')
    last_call[0] = time.time()
    places = (d[0] if isinstance(d, list) else d.get('data', [{}])[0]).get('places') or []
    tiles[key] = places
    if len(tiles) % 20 == 0:
        save(TILES, tiles)
    return places


def walk(s, w, n, e, out):
    places = fetch_tile(s, w, n, e)
    if len(places) >= SPLIT_AT and (n - s) > MIN_SPAN:
        ms, mw = (s + n) / 2, (w + e) / 2
        for t in ((s, w, ms, mw), (s, mw, ms, e), (ms, w, n, mw), (ms, mw, n, e)):
            walk(*t, out)
    else:
        out.extend(places)


def youtube_id(url):
    m = re.search(r'(?:youtu\.be/|youtube\.com/(?:watch\?(?:.*&)?v=|embed/|live/|shorts/))([\w-]{11})', url)
    return m.group(1) if m else None


def check(url):
    """원본 주소가 아직 살아 있나 — 'dead'(확실히 없음) / 'ok' / 'unknown'(차단·시간 초과 등, 남겨 둔다)"""
    yt = youtube_id(url)
    target = f'https://www.youtube.com/oembed?url={urllib.parse.quote("https://www.youtube.com/watch?v=" + yt)}&format=json' if yt else url
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE  # 오래된 개인 사이트는 인증서가 만료된 경우가 많다 — 살아 있는지만 본다
    try:
        req = urllib.request.Request(target, headers={'User-Agent': UA, 'Accept': '*/*'})
        with urllib.request.urlopen(req, timeout=15, context=ctx) as r:
            r.read(2048)
            return 'ok', r.status
    except urllib.error.HTTPError as ex:
        if ex.code in (404, 410) or (yt and ex.code in (400, 401, 403)):
            return 'dead', ex.code
        return 'unknown', ex.code
    except urllib.error.URLError as ex:
        r = ex.reason
        if isinstance(r, (socket.gaierror, ConnectionRefusedError)) or any(t in str(r) for t in ('Name or service not known', 'No address', 'no host given', 'unknown url type')):
            return 'dead', str(r)[:80]
        return 'unknown', str(r)[:80]
    except Exception as ex:
        return 'unknown', str(ex)[:80]


def main():
    raw = []
    # 위도 30도 × 경도 30도 칸으로 시작해 많이 나오는 칸만 더 나눈다
    for s in range(-90, 90, 30):
        for w in range(-180, 180, 30):
            walk(s, w, s + 30, w + 30, raw)
    save(TILES, tiles)
    print(f'칸 {len(tiles)}개, 받은 항목 {len(raw)}')

    cams = {}
    for x in raw:
        try:
            lat, lng = float(x['posn'][0]), float(x['posn'][1])
        except Exception:
            continue
        url = (x.get('url') or '').strip()
        if not url or (lat == 0 and lng == 0) or abs(lat) > 90 or abs(lng) > 180:
            continue
        host = urllib.parse.urlsplit(url if '://' in url else 'http://' + url).hostname or ''
        # EarthCam 자체 카메라(ECN 수집기가 정지화면으로 받음)·Skyline(skyline 수집기가 받음)은 중복이라 뺀다
        if host.endswith('earthcam.com') and not host.endswith('myearthcam.com') or host.endswith('skylinewebcams.com'):
            continue
        name = re.sub(r'\s+', ' ', x.get('name') or '').strip() or host
        key = hashlib.md5(f'{url}|{lat:.4f}|{lng:.4f}'.encode()).hexdigest()[:16]
        if key in cams:
            continue
        cams[key] = dict(id=f'ecx-{key}', name=name, city=x.get('city') or x.get('location') or '', country=x.get('country') or '',
                         lat=lat, lng=lng, pageUrl=url if '://' in url else 'http://' + url, src='earthcamdir', host=host)
    print(f'중복 뺀 카메라 {len(cams)}')

    checks = load(CHECK, {})
    if '--no-check' not in args:
        now = time.time()
        todo = sorted({c['pageUrl'] for c in cams.values() if now - checks.get(c['pageUrl'], {}).get('at', 0) > CHECK_TTL})
        print(f'생존 확인 {len(todo)}건')
        with cf.ThreadPoolExecutor(8) as ex:
            for i, (u, res) in enumerate(zip(todo, ex.map(check, todo)), 1):
                checks[u] = dict(state=res[0], detail=res[1], at=now)
                if i % 100 == 0:
                    save(CHECK, checks)
                    print(f'  {i}/{len(todo)}')
        save(CHECK, checks)

    out, dead, yt = [], 0, 0
    for c in cams.values():
        ck = checks.get(c['pageUrl'], {})
        if ck.get('state') == 'dead' or any(t in str(ck.get('detail')) for t in ('no host given', 'unknown url type')):
            dead += 1
            continue
        c = {k: v for k, v in c.items() if k != 'host'}
        vid = youtube_id(c['pageUrl'])
        if vid:
            c['embedUrl'] = f'https://www.youtube.com/embed/{vid}?autoplay=1&mute=1'
            yt += 1
        out.append(c)
    save(OUT, dict(updatedAt=int(time.time() * 1000), total=len(cams), dead=dead, youtube=yt, cams=out))
    print(f'저장 {len(out)}대 (죽은 링크 {dead} 제외, 유튜브 {yt}) → {OUT}')


if __name__ == '__main__':
    main()
