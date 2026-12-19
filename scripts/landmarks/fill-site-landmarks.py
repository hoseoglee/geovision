#!/usr/bin/env python3
"""랜드마크 ↔ SkylineWebcams·EarthCam 카메라 연결 (2026-12-12)

두 사이트는 외부 영상 재생을 막는다 — EarthCam 은 광고·토큰(외부 요청 404),
Skyline 은 외부에서 영상 주소를 쓰면 'copyright_violation' 조각을 보낸다.
이 차단은 우회하지 않는다. 대신 지도에는 사이트가 공개하는 최신 정지화면 + [원본 사이트에서 보기] 로 넣는다.

입력: world-landmarks.tsv, Skyline 사이트맵, EarthCam 지도 API
출력: src/data/siteLandmarkCams.ts
"""
import json, math, re, sys, time, urllib.request
from html import unescape as html_unescape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
TSV = ROOT / 'scripts/landmarks/world-landmarks.tsv'
EXCLUDE = ROOT / 'scripts/landmarks/site-exclude.txt'
INCLUDE = ROOT / 'scripts/landmarks/site-include.tsv'
OUT = ROOT / 'src/data/siteLandmarkCams.ts'
UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36'
PER_LANDMARK = 3

# Skyline 주소의 나라 부분 → 국가 코드 (랜드마크 목록에 있는 나라만)
SK_CC = {
    'south-korea': 'KR', 'japan': 'JP', 'china': 'CN', 'taiwan': 'TW', 'thailand': 'TH', 'republic-of-singapore': 'SG',
    'malasya': 'MY', 'indonesia': 'ID', 'nepal': 'NP', 'india': 'IN', 'maldives': 'MV', 'united-arab-emirates': 'AE',
    'saudi-arabia': 'SA', 'israel': 'IL', 'jordan': 'JO', 'turkey': 'TR', 'egypt': 'EG', 'morocco': 'MA',
    'south-africa': 'ZA', 'kenya': 'KE', 'namibia': 'NA', 'france': 'FR', 'united-kingdom': 'GB', 'ireland': 'IE',
    'italia': 'IT', 'citta-del-vaticano': 'VA', 'espana': 'ES', 'portugal': 'PT', 'deutschland': 'DE',
    'netherlands': 'NL', 'belgique': 'BE', 'schweiz': 'CH', 'austria': 'AT', 'czech-republic': 'CZ', 'hungary': 'HU',
    'poland': 'PL', 'ellada': 'GR', 'hrvatska': 'HR', 'norge': 'NO', 'finland': 'FI', 'iceland': 'IS', 'russia': 'RU',
    'ukraine': 'UA', 'estonia': 'EE', 'united-states': 'US', 'canada': 'CA', 'mexico': 'MX', 'brasil': 'BR',
    'argentina': 'AR', 'peru': 'PE', 'chile': 'CL', 'colombia': 'CO', 'ecuador': 'EC', 'panama': 'PA',
    'australia': 'AU', 'new-zealand': 'NZ', 'philippines': 'PH', 'vietnam': 'VN', 'svezia': 'SE', 'denmark': 'DK',
    'bulgaria': 'BG', 'romania': 'RO', 'slovenija': 'SI', 'sri-lanka': 'LK', 'iran': 'IR', 'zanzibar': 'TZ',
}
EC_CC = {'United States': 'US', 'Canada': 'CA', 'Israel': 'IL', 'Ireland': 'IE', 'Hungary': 'HU', 'Netherlands': 'NL',
         'England': 'GB', 'United Kingdom': 'GB', 'Russia': 'RU', 'New Zealand': 'NZ', 'South Africa': 'ZA', 'Hong Kong': 'HK'}


def get(url, referer=None):
    h = {'User-Agent': UA}
    if referer: h['Referer'] = referer
    with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=40) as r:
        return r.read().decode('utf-8', 'replace')


def hav(a, b, c, d):
    p = math.radians
    x = math.sin(p(c - a) / 2) ** 2 + math.cos(p(a)) * math.cos(p(c)) * math.sin(p(d - b) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(x))


def ts(s):
    return json.dumps(s, ensure_ascii=False)


def main():
    exclude = set()
    if EXCLUDE.exists():
        exclude = {l.split('#')[0].strip() for l in EXCLUDE.read_text().splitlines() if l.split('#')[0].strip()}
    include: dict[str, list[str]] = {}
    if INCLUDE.exists():
        for l in INCLUDE.read_text().splitlines():
            if l.strip() and not l.startswith('#') and '\t' in l:
                u, k = l.split('\t', 1)
                include.setdefault(k.strip(), []).append(u.strip())
    lms = [l.rstrip('\n').split('\t') for l in TSV.read_text().splitlines() if l.strip() and not l.startswith('#')]
    smap = get('https://www.skylinewebcams.com/sitemap_en.xml')
    sk_urls = [u for u in re.findall(r'<loc>([^<]*)</loc>', smap)
               if '/en/webcam/' in u and 'timelapse' not in u and u.count('/') >= 8]
    ec = json.loads(get('https://www.earthcam.com/api/mapsearch/get_locations_network.php?r=ecn&a=fetch',
                        'https://www.earthcam.com/network/'))['data'][0]['places']

    out, seen = [], set()
    for r in lms:
        cc, kn, lat, lng = r[0], r[2], float(r[4]), float(r[5])
        words = [w.strip() for w in r[6].split('|') if re.fullmatch(r"[a-z0-9 .'-]{5,}", w.strip())]
        slugs = [w.replace(' ', '-').replace("'", '') for w in words]
        # Skyline — 같은 나라 + 주소 끝부분에 명소 낱말
        hits = []
        for u in sk_urls:
            parts = u.split('/en/webcam/')[1].split('/')
            if SK_CC.get(parts[0]) != cc or u in exclude: continue
            last = parts[-1].replace('.html', '')
            best = max((len(s) for s in slugs if s in last), default=0)
            if best: hits.append((best, u))
        hits += [(999, u) for u in include.get(kn, []) if u not in exclude]  # 직접 지정한 카메라가 먼저
        hits.sort(key=lambda x: -x[0])
        for _, u in hits[:PER_LANDMARK]:
            if u in seen: continue
            try:
                html = get(u)
            except Exception as e:
                print('skip', u, e, file=sys.stderr); continue
            time.sleep(0.5)
            if 'class="player off"' in html or "player off" in html:
                continue  # 꺼진 카메라
            key = re.search(r'nkey:\s*"(\d+)\.jpg"', html)
            title = re.search(r'og:title" content="【LIVE】 Webcam ([^|"]*)', html)
            if not key: continue
            seen.add(u)
            n = len([o for o in out if o['lm'] == kn])
            out.append({'id': f'sk-{key.group(1)}', 'name': html_unescape(title.group(1).strip()) if title else u.split('/')[-1].replace('.html', '').replace('-', ' ').title(),
                        'lm': kn, 'cc': cc, 'lat': lat + 0.0006 * (n + 1), 'lng': lng + 0.0006 * (n + 1),
                        'imageUrl': f'https://cdn.skylinewebcams.com/{key.group(1)}.jpg', 'pageUrl': u, 'source': 'skyline'})
        # EarthCam — 3km 안, 또는 이름에 명소 낱말 + 30km 안
        for x in ec:
            try: xl, xg = float(x['posn'][0]), float(x['posn'][1])
            except Exception: continue
            d = hav(lat, lng, xl, xg)
            name = x['name'].lower()
            if x['url'] in exclude or x['url'] in seen: continue
            if d < 1.0 or (d < 30 and any(w in name for w in words)):
                if len([o for o in out if o['lm'] == kn and o['source'] == 'earthcam']) >= PER_LANDMARK: break
                seen.add(x['url'])
                out.append({'id': f"ec-{x['id']}", 'name': re.sub(r'\s*Cam$', '', x['name']), 'lm': kn, 'cc': cc,
                            'lat': xl, 'lng': xg, 'imageUrl': x['image'], 'pageUrl': x['url'], 'source': 'earthcam'})

    lines = ['// 자동 생성 — scripts/landmarks/fill-site-landmarks.py (Skyline·EarthCam 랜드마크 카메라)',
             '// 두 사이트는 외부 영상 재생을 막아 정지화면 + 원본 사이트 링크로 넣는다. 직접 고치지 말 것.',
             "import type { CCTVData } from '../providers/CCTVProvider';", '',
             'export const SITE_LANDMARK_CCTVS: CCTVData[] = [']
    for o in out:
        lines.append(f"  {{ id: {ts(o['id'])}, name: {ts(o['name'])}, city: {ts(o['lm'])}, country: {ts(o['cc'])}, "
                     f"lat: {o['lat']:.6f}, lng: {o['lng']:.6f}, embedUrl: '', imageUrl: {ts(o['imageUrl'])}, "
                     f"pageUrl: {ts(o['pageUrl'])}, provider: {ts('SkylineWebcams' if o['source'] == 'skyline' else 'EarthCam')}, type: 'landmark', source: {ts(o['source'])} }},")
    lines += ['];', '']
    OUT.write_text('\n'.join(lines))
    lmset = {o['lm'] for o in out}
    print(f"{len(out)}대 (Skyline {sum(o['source']=='skyline' for o in out)}, EarthCam {sum(o['source']=='earthcam' for o in out)}) / 명소 {len(lmset)}곳")
    for o in out: print(o['lm'], '|', o['source'], '|', o['name'], '|', o['pageUrl'])


if __name__ == '__main__':
    main()
