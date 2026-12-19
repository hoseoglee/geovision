#!/usr/bin/env python3
"""SkylineWebcams 전체 카메라 목록 + 좌표 캐시 만들기 (2026-12-12)

Skyline 은 좌표를 공개하지 않는다(카메라 페이지에도 없음). 그래서
  1) 사이트맵의 나라 페이지(약 120개)에서 카메라 번호·이름·주소(나라/지역/도시)를 모으고
  2) 도시 이름을 Nominatim 으로 좌표로 바꾼다 — 초당 1건, 결과는 캐시 파일에 남겨 재실행 시 다시 묻지 않는다.
결과 파일은 server/extcams.mjs 의 skyline 수집기가 읽는다(수집기는 지오코딩을 하지 않는다).

영상은 Skyline 이 외부 재생을 막으므로(copyright_violation 조각) 쓰지 않는다 — 정지화면 + 원본 페이지 링크만.

출력(기본 ~/.anima/state/geovision = 컨테이너 /state):
  skyline_geocode.json  도시 → 좌표 캐시
  skyline_cams.json     [{id,name,city,country,lat,lng,imageUrl,pageUrl,src}]
사용: python3 scripts/skyline-catalog.py [--state DIR] [--no-geocode]
"""
import concurrent.futures, email.utils, hashlib, json, os, re, sys, time, urllib.parse, urllib.request
from html import unescape
from pathlib import Path

UA_SITE = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36'
UA_NOMI = 'GeoVision/1.0 (personal map viewer; one-off geocoding of webcam city names)'
BASE = 'https://www.skylinewebcams.com'

# 사이트 주소의 나라 부분 → ISO 국가 코드 (Nominatim 검색 범위를 그 나라로 묶어 'georgia' 같은 혼동을 막는다)
CC = {
    'albania': 'al', 'anguilla': 'ai', 'argentina': 'ar', 'australia': 'au', 'austria': 'at', 'barbados': 'bb',
    'belarus': 'by', 'belgique': 'be', 'bolivia': 'bo', 'brasil': 'br', 'caribbean-netherlands': 'bq', 'chile': 'cl',
    'china': 'cn', 'colombia': 'co', 'costa-rica': 'cr', 'curacao': 'cw', 'cyprus': 'cy', 'czech-republic': 'cz',
    'deutschland': 'de', 'dominican-republic': 'do', 'ecuador': 'ec', 'el-salvador': 'sv', 'ellada': 'gr',
    'espana': 'es', 'faroe-islands': 'fo', 'france': 'fr', 'grenada': 'gd', 'honduras': 'hn', 'hrvatska': 'hr',
    'hungary': 'hu', 'iceland': 'is', 'indonesia': 'id', 'ireland': 'ie', 'israel': 'il', 'italia': 'it',
    'jordan': 'jo', 'kenya': 'ke', 'maldives': 'mv', 'malta': 'mt', 'mexico': 'mx', 'morocco': 'ma',
    'netherlands': 'nl', 'nicaragua': 'ni', 'norge': 'no', 'panama': 'pa', 'peru': 'pe', 'philippines': 'ph',
    'poland': 'pl', 'portugal': 'pt', 'puerto-rico': 'pr', 'repubblica-di-san-marino': 'sm',
    'republic-of-singapore': 'sg', 'romania': 'ro', 'russia': 'ru', 'schweiz': 'ch', 'seychelles': 'sc',
    'slovenija': 'si', 'south-africa': 'za', 'srbija': 'rs', 'thailand': 'th', 'turkey': 'tr',
    'united-arab-emirates': 'ae', 'united-kingdom': 'gb', 'united-states': 'us', 'us-virgin-islands': 'vi',
    'venezuela': 've', 'zambia': 'zm', 'zanzibar': 'tz', 'guadeloupe': 'gp', 'mauritius': 'mu', 'japan': 'jp',
    'citta-del-vaticano': 'va', 'vietnam': 'vn', 'taiwan': 'tw', 'south-korea': 'kr', 'finland': 'fi',
    'canada': 'ca', 'british-virgin-islands': 'vg', 'saudi-arabia': 'sa', 'bulgaria': 'bg',
    'bosnia-and-herzegovina': 'ba', 'greenland': 'gl', 'denmark': 'dk', 'svezia': 'se', 'ukraine': 'ua',
    'saint-barthelemy': 'bl', 'nouvelle-caledonie': 'nc', 'slovakia': 'sk', 'cabo-verde': 'cv', 'namibia': 'na',
    'jamaica': 'jm', 'kazakhstan': 'kz', 'estonia': 'ee', 'belize': 'bz', 'north-macedonia': 'mk',
    'guatemala': 'gt', 'new-zealand': 'nz', 'turks-and-caicos': 'tc', 'bermuda': 'bm', 'azerbaijan': 'az',
    'georgia': 'ge', 'kyrgyzstan': 'kg', 'sint-maarten': 'sx', 'latvia': 'lv', 'cayman-islands': 'ky',
    'sri-lanka': 'lk', 'pakistan': 'pk', 'india': 'in', 'palestine': 'ps', 'armenia': 'am', 'lebanon': 'lb',
    'aruba': 'aw', 'uruguay': 'uy', 'iraq': 'iq', 'iran': 'ir', 'paraguay': 'py', 'lithuania': 'lt',
    'senegal': 'sn', 'luxembourg': 'lu', 'martinique': 'mq', 'oman': 'om', 'uzbekistan': 'uz',
}


def get(url, ua=UA_SITE):
    with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': ua}), timeout=40) as r:
        return r.read().decode('utf-8', 'replace')


def words(slug):
    return slug.replace('-', ' ').strip()


def load(p, d):
    try:
        return json.loads(p.read_text())
    except Exception:
        return d


def save(p, obj):
    tmp = p.with_suffix('.tmp')
    tmp.write_text(json.dumps(obj, ensure_ascii=False, indent=0))
    tmp.replace(p)


def collect():
    smap = get(f'{BASE}/sitemap_en.xml')
    # 나라·지역·도시 목록 페이지 — 나라 페이지는 일부만 보여줘서(미국 47대 vs 도시 합계 수백) 세 단계를 다 훑는다.
    # 목록에는 켜져 있는 카메라만 나온다(사이트맵의 나머지는 'temporarily not live').
    pages = sorted({m for m in re.findall(r'<loc>https://www\.skylinewebcams\.com/en/webcam/([a-z0-9-]+(?:/[a-z0-9-]+){0,2})\.html</loc>', smap)})
    cams = {}
    for i, pg in enumerate(pages):
        c = pg.split('/')[0]
        try:
            html = get(f'{BASE}/en/webcam/{pg}.html')
        except Exception as e:
            print('skip page', pg, e, file=sys.stderr); continue
        time.sleep(0.3)
        n0 = len(cams)
        # <div class="cam"><span class="thumb"><img src=".../live1151.jpg" ... alt="..."> ... <a class="cam-title" href="/en/webcam/italia/lazio/roma/roma-colosseo.html">Rome - Colosseum</a>
        for m in re.finditer(r'<div class="cam">.*?live(\d+)\.jpg.*?<a class="cam-title" href="(/en/webcam/[^"]+\.html)">([^<]*)</a>', html, re.S):
            key, href, title = m.group(1), m.group(2), unescape(m.group(3)).strip()
            parts = href[len('/en/webcam/'):-len('.html')].split('/')
            if len(parts) != 4 or parts[0] != c: continue  # 다른 나라 추천 칸·타임랩스 제외
            if key in cams: continue
            cams[key] = {'key': key, 'name': title, 'country_slug': c, 'region': parts[1], 'city': parts[2],
                         'pageUrl': BASE + href}
        if '/' not in pg or i % 100 == 0: print(f'[{i + 1}/{len(pages)}] {pg}: +{len(cams) - n0} (누적 {len(cams)})', file=sys.stderr)
        if c not in CC: print('  ! 국가코드 없음', c, file=sys.stderr)
    return list(cams.values())


def nominatim(q, cc):
    url = 'https://nominatim.openstreetmap.org/search?' + urllib.parse.urlencode(
        {'q': q, 'format': 'jsonv2', 'limit': 1, 'countrycodes': cc, 'accept-language': 'en'})
    for attempt in range(3):
        try:
            d = json.loads(get(url, UA_NOMI))
            return d[0] if d else None
        except Exception as e:
            print('  nominatim 오류', q, e, file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    raise RuntimeError('nominatim 연속 실패')


def geocode(cams, cache_path):
    cache = load(cache_path, {})
    todo = sorted({(c['country_slug'], c['region'], c['city']) for c in cams})
    need = [t for t in todo if '|'.join(t) not in cache]
    print(f'도시 {len(todo)}곳, 새로 물을 곳 {len(need)}', file=sys.stderr)
    for i, (cs, rg, ct) in enumerate(need):
        cc = CC.get(cs)
        hit, how = None, None
        # 도시+지역 → 도시만 → 지역만(지역 중심점, 정확도 낮음 표시)
        for q, h in ((f'{words(ct)}, {words(rg)}', 'city+region'), (words(ct), 'city'), (words(rg), 'region')):
            r = nominatim(q, cc) if cc else None
            time.sleep(1.1)
            if r:
                hit, how = r, h; break
        cache['|'.join((cs, rg, ct))] = (
            {'lat': float(hit['lat']), 'lng': float(hit['lon']), 'how': how, 'name': hit.get('display_name', '')[:120]}
            if hit else {'miss': True})
        if i % 20 == 0:
            save(cache_path, cache)
            print(f'  {i + 1}/{len(need)} {cs}/{rg}/{ct} → {how}', file=sys.stderr)
    save(cache_path, cache)
    return cache


def jitter(key, lat, lng):
    # 같은 도시 카메라가 한 점에 겹치지 않게 번호로 정해지는 작은 퍼짐(약 ±300m)
    h = hashlib.md5(key.encode()).digest()
    return lat + (h[0] - 127.5) / 127.5 * 0.003, lng + (h[1] - 127.5) / 127.5 * 0.004


STALE_DAYS = 7


def image_age_days(url):
    """정지화면이 마지막으로 바뀐 뒤 지난 날 수. 모르면 None."""
    try:
        req = urllib.request.Request(url, method='HEAD', headers={'User-Agent': UA_SITE})
        with urllib.request.urlopen(req, timeout=20) as r:
            lm = r.headers.get('Last-Modified')
        return (time.time() - email.utils.parsedate_to_datetime(lm).timestamp()) / 86400 if lm else None
    except Exception:
        return None


def main():
    state = Path(os.path.expanduser('~/.anima/state/geovision'))
    if '--state' in sys.argv: state = Path(sys.argv[sys.argv.index('--state') + 1])
    cams = collect()
    print(f'카메라 {len(cams)}대', file=sys.stderr)
    cache = {} if '--no-geocode' in sys.argv else geocode(cams, state / 'skyline_geocode.json')
    out, miss = [], 0
    for c in cams:
        g = cache.get('|'.join((c['country_slug'], c['region'], c['city'])))
        if not g or g.get('miss'):
            miss += 1; continue
        lat, lng = jitter(c['key'], g['lat'], g['lng'])
        out.append({'id': f"sk-{c['key']}", 'name': c['name'], 'city': words(c['city']).title(),
                    'country': (CC.get(c['country_slug']) or '').upper(), 'lat': round(lat, 6), 'lng': round(lng, 6),
                    'geo': g['how'], 'imageUrl': f"https://cdn.skylinewebcams.com/{c['key']}.jpg",
                    'pageUrl': c['pageUrl'], 'src': 'skyline'})
    # 꺼진 카메라 빼기 — 지도는 Skyline 을 정지화면으로만 보여 주는데, 절반 넘게(표본 300대 중 167대) 정지화면이
    # 30일~수년째 그대로였다(두바이 3대: 2021-11·2025-12·2026-03, 2026-12-19 확인). 페이지의 'player off' 표시는
    # 꺼진 카메라에도 없을 때가 있어 정지화면이 바뀐 시각(Last-Modified)으로 판단한다. 시각을 모르면 남긴다.
    with concurrent.futures.ThreadPoolExecutor(6) as ex:
        ages = list(ex.map(lambda c: image_age_days(c['imageUrl']), out))
    stale = [c for c, a in zip(out, ages) if a is not None and a > STALE_DAYS]
    out = [c for c, a in zip(out, ages) if a is None or a <= STALE_DAYS]
    print(f'꺼진 카메라(정지화면 {STALE_DAYS}일+ 그대로) {len(stale)}대 제외', file=sys.stderr)
    save(state / 'skyline_cams.json', {'updatedAt': int(time.time() * 1000), 'count': len(out), 'cams': out})
    print(f'저장 {len(out)}대 (좌표 못 찾음 {miss})', file=sys.stderr)


if __name__ == '__main__':
    main()
