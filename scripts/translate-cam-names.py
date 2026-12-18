#!/usr/bin/env python3
"""카메라 이름 번역 사전 만들기 (2026-12-18).

화면 언어(공개판 10개, hermes 는 한국어)로 카메라 이름을 보여 주려고, 모든 카메라 이름을 미리 번역해 둔다.
- 읽는 곳: 상태 폴더 extcams.json·live_cams.json + 코드에 박힌 고정 목록·명소 이름(src/data/*.ts, CCTVProvider.ts)
- 쓰는 곳: <상태>/name_i18n/<언어>.jsonl  한 줄 = {"s": 원래 이름, "t": 번역}  (덧붙이기만 → 중간에 끊겨도 이어서)
- 번역기: 구글 번역 무료 주소(translate.googleapis.com, 키 없음). 같은 문자·나라끼리 묶어 보낸다
  (한 묶음에 여러 언어가 섞이면 자동 감지가 하나로 정해져 나머지가 번역되지 않는다).
- 어느 언어로 옮기나: 한글·한자·가나·타이 등 라틴 문자가 아닌 이름 → 나머지 9개 언어 전부.
  라틴 문자 이름 → 10개 언어 전부(같은 언어면 번역기가 그대로 돌려줘 버린다). 도시 이름도 같이 옮긴다(목록의 도시 묶음 제목).
  숫자·기호뿐인 이름(도로 번호 등)은 옮기지 않는다.
- 나눠 담기(--build): <상태>/name_i18n/blocks/<언어>/<위도10칸>_<경도10칸>.json.gz (그 지역 카메라 이름 → 번역)
  + _static.json.gz(코드에 박힌 고정 목록·명소). 화면(src/i18n/camNames.ts)이 지역별로 받는다.
  공개판은 export-public-cctv 뒤 data/names/ 로 복사, hermes 는 서버 /api/cctv/names/ 가 내준다.
사용: python3 scripts/translate-cam-names.py [--max-min 50] [--langs ko,en] [--dry] [--build | --build-only]
"""
import argparse, gzip, json, math, os, re, sys, time, urllib.parse, urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
STATE = Path(os.environ.get('GV_STATE_DIR') or Path.home() / '.anima/state/geovision')
OUT = STATE / 'name_i18n'
LANGS = ['ko', 'en', 'ja', 'zh-CN', 'zh-TW', 'es', 'fr', 'de', 'pt', 'vi']
CJK_TARGETS = ['ko', 'ja', 'zh-CN', 'zh-TW']

HANGUL = re.compile(r'[가-힣ㄱ-ㆎ]')
KANA = re.compile(r'[぀-ヿ]')
HAN = re.compile(r'[一-鿿㐀-䶿]')
NONLATIN = re.compile(r'[^\x00-ɏḀ-ỿ -⯿\s]')  # 라틴·기호 밖의 글자(타이·키릴·아랍 등)
LETTER = re.compile(r'[^\W\d_]{2,}')  # 두 글자 이상 이어진 낱말이 있어야 번역할 가치가 있다
TW_CC = {'TW', 'HK', 'MO'}


def source_of(name: str, cc: str) -> str:
    """이름의 원래 언어(묶음 기준). 라틴 문자는 'latin'"""
    if HANGUL.search(name): return 'ko'
    if KANA.search(name): return 'ja'
    if HAN.search(name): return 'ja' if cc == 'JP' else 'zh-TW' if cc in TW_CC else 'zh-CN'
    if NONLATIN.search(name): return 'other'
    return 'latin'


def targets_of(src: str) -> list[str]:
    # 라틴 이름도 전 언어로(2026-12-18 사용자: 화면 언어가 프랑스어면 영어 이름도 프랑스어로). 이미 그 언어면 번역기가 그대로 돌려준다
    if src == 'latin': return LANGS
    return [l for l in LANGS if l != src]


def collect() -> dict[str, str]:
    """이름 → 나라 코드(묶음용). 같은 이름이 여러 나라에 있으면 처음 것"""
    names: dict[str, str] = {}
    def add(n, cc):
        n = (n or '').strip()
        if n and '\n' not in n and len(n) <= 300 and n not in names: names[n] = (cc or '').upper()[:2]
    for f in ('extcams.json', 'live_cams.json'):
        try:
            for c in json.loads((STATE / f).read_text()).get('cams', []): add(c.get('name'), c.get('country'))
        except FileNotFoundError: pass
    for n, cc in collect_static().items(): add(n, cc)
    return names


def collect_cities() -> dict[str, str]:
    """도시 이름 → 나라 코드"""
    out: dict[str, str] = {}
    for f in ('extcams.json', 'live_cams.json'):
        try:
            for c in json.loads((STATE / f).read_text()).get('cams', []):
                n = (c.get('city') or '').strip()
                if n and '\n' not in n and len(n) <= 120 and n not in out: out[n] = (c.get('country') or '').upper()[:2]
        except FileNotFoundError: pass
    return out


def collect_static() -> dict[str, str]:
    """코드에 박힌 카메라·명소 이름 → 나라 코드"""
    names: dict[str, str] = {}
    def add(n, cc):
        n = (n or '').strip()
        if n and '\n' not in n and len(n) <= 300 and n not in names: names[n] = (cc or '').upper()[:2]
    # 코드에 박힌 카메라 — `name: '...'` 과 명소 카메라의 `city: '...'`(지도 ★ 이름표에 쓰임)
    pat = re.compile(r"""\b(name|city|country):\s*(['"])((?:\\.|(?!\2).)*)\2""")
    for f in ['src/data/publicCCTVs.ts', 'src/data/landmarkCCTVs.ts', 'src/data/siteLandmarkCams.ts', 'src/data/officialLandmarkCams.ts', 'src/providers/CCTVProvider.ts']:
        p = REPO / f
        if not p.exists(): continue
        for line in p.read_text().splitlines():
            found = {k: v.replace("\\'", "'") for k, _, v in pat.findall(line)}
            cc = found.get('country', '')
            if 'name' in found: add(found['name'], cc)
            if 'city' in found and 'landmark' in f.lower(): add(found['city'], cc)
    lm = REPO / 'scripts/landmarks/world-landmarks.tsv'
    if lm.exists():
        for line in lm.read_text().splitlines():
            if line.startswith('#') or not line.strip(): continue
            cols = line.split('\t')
            if len(cols) > 2: add(cols[2], cols[0])
    return names


def _read_jsonl(p: Path) -> dict[str, str]:
    d = {}
    if p.exists():
        for line in p.read_text().splitlines():
            try:
                r = json.loads(line); d[r['s']] = r['t']
            except Exception: pass
    return d


def load_done(lang: str) -> dict[str, str]:
    """카메라·명소 이름 사전 + 도시 이름 사전(도시 쪽이 우선 — 나라 이름을 붙여 옮겨 더 정확하다)"""
    d = _read_jsonl(OUT / f'{lang}.jsonl')
    d.update(_read_jsonl(OUT / f'cities_{lang}.jsonl'))
    return d


def country_names_en(codes) -> dict[str, str]:
    """나라 코드 → 영어 이름(node 의 Intl.DisplayNames)"""
    import subprocess
    codes = sorted(c for c in set(codes) if re.fullmatch(r'[A-Z]{2}', c or ''))
    js = "const d=new Intl.DisplayNames(['en'],{type:'region'});const o={};for(const c of JSON.parse(process.argv[1])){try{o[c]=d.of(c)}catch{}}console.log(JSON.stringify(o))"
    try: return json.loads(subprocess.run(['node', '-e', js, json.dumps(codes)], capture_output=True, text=True, timeout=30).stdout)
    except Exception: return {}


def strip_country(out: str, country_t: str, city: str) -> str:
    """'베리, 영국'·'영국 웨이머스'·'イギリス、ベリー' → 도시 이름만"""
    r = out
    if country_t and country_t in r: r = r.replace(country_t, '')
    elif re.search(r'[,，、]', r): r = re.split(r'[,，、]', r)[0]
    r = r.strip(' ,，、·-–()（）.。')
    return r if r and len(r) <= max(40, len(city) * 4) else city


def translate_cities(a, deadline):
    """도시 이름 — 낱말 하나짜리 도시(Bury·Reading·Nice)가 일반 낱말로 옮겨지지 않게 '도시, 나라'로 보내고 나라를 떼어 낸다"""
    cities = {n: cc for n, cc in collect_cities().items() if LETTER.search(n)}
    en = country_names_en(cities.values())
    for tl in [l for l in LANGS if l in a.langs.split(',')]:
        done = _read_jsonl(OUT / f'cities_{tl}.jsonl')
        groups: dict[str, list[str]] = {}
        for n, cc in cities.items():
            if n in done or cc not in en: continue
            if source_of(n, cc) == tl: continue
            groups.setdefault(cc, []).append(n)
        todo = sum(len(v) for v in groups.values())
        print(f'[{tl}] 도시 남은 {todo} (이미 {len(done)})', flush=True)
        if a.dry or not todo: continue
        ccs = sorted(groups)
        try: ct = dict(zip(ccs, translate([en[c] for c in ccs], 'en', tl)))
        except Blocked: print(f'[{tl}] 번역 주소 막힘 — 다음 실행이 이어감', flush=True); return False
        with open(OUT / f'cities_{tl}.jsonl', 'a') as fp:
            n_done = 0
            for cc in sorted(groups, key=lambda c: -len(groups[c])):
                items = groups[cc]; i = 0
                while i < len(items):
                    if time.time() > deadline:
                        print(f'[{tl}] 도시 시간 다 됨 — {n_done}개 했음', flush=True); return False
                    batch, size = [], 0
                    while i < len(items) and len(batch) < 100 and size + len(items[i]) < 3500:
                        batch.append(items[i]); size += len(items[i]) + len(en[cc]) + 3; i += 1
                    try: out = translate([f'{b}, {en[cc]}' for b in batch], 'auto', tl)
                    except Blocked: print(f'[{tl}] 번역 주소 막힘 — 다음 실행이 이어감', flush=True); return False
                    for s_, t_ in zip(batch, out):
                        fp.write(json.dumps({'s': s_, 't': strip_country(t_, ct.get(cc, ''), s_)}, ensure_ascii=False) + '\n')
                    fp.flush(); n_done += len(batch)
                    if n_done % 2000 < len(batch): print(f'[{tl}] 도시 {n_done}/{todo}', flush=True)
                    time.sleep(0.2)
            print(f'[{tl}] 도시 끝 {n_done}개', flush=True)
    return True


class Blocked(Exception): pass


def google(lines: list[str], sl: str, tl: str) -> list[str]:
    """한 묶음 번역 — translate_a/t 는 q 를 여러 개 받아 항목마다 따로 번역·언어 감지해 배열로 돌려준다"""
    data = urllib.parse.urlencode([('q', x) for x in lines]).encode()
    url = f'https://translate.googleapis.com/translate_a/t?client=gtx&sl={sl}&tl={tl}'
    for attempt in range(6):
        try:
            req = urllib.request.Request(url, data=data, headers={'User-Agent': 'Mozilla/5.0', 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8'})
            r = json.load(urllib.request.urlopen(req, timeout=40))
            if len(lines) == 1 and not isinstance(r, list): r = [r]
            out = [(x[0] if isinstance(x, list) else x) for x in r]
            if len(out) != len(lines): raise ValueError(f'개수 어긋남 {len(out)}/{len(lines)}')
            return [str(o or '').strip() for o in out]
        except urllib.error.HTTPError as e:
            if e.code in (429, 503):
                wait = min(600, 30 * 2 ** attempt)
                print(f'  차단({e.code}) — {wait}s 쉬고 다시', flush=True); time.sleep(wait); continue
            print(f'  HTTP {e.code}', flush=True); time.sleep(5)
        except Exception as e:
            print(f'  오류 {e!r}', flush=True); time.sleep(10)
    raise Blocked()


def translate(lines, sl, tl) -> list[str]:
    return google(lines, sl, tl)


def good(src: str, t: str) -> str:
    """번역이 비었거나 터무니없이 길어지면 원문"""
    t = (t or '').strip()
    if not t or len(t) > max(40, len(src) * 4): return src
    return t


BLOCK = 10  # src/i18n/camNames.ts BLOCK 과 같아야 한다


def build_blocks():
    """번역 사전을 지역별 압축 파일로 나눠 담는다(바뀐 파일만 다시 쓴다)"""
    pos: dict[str, set[str]] = {}
    for f in ('extcams.json', 'live_cams.json'):
        try: cams = json.loads((STATE / f).read_text()).get('cams', [])
        except FileNotFoundError: continue
        for c in cams:
            n, lat, lng = (c.get('name') or '').strip(), c.get('lat'), c.get('lng')
            if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)): continue
            b = f'{math.floor(lat / BLOCK)}_{math.floor(lng / BLOCK)}'
            if n: pos.setdefault(n, set()).add(b)
            city, cc = (c.get('city') or '').strip(), (c.get('country') or '').upper()[:2]
            if city:
                pos.setdefault(city, set()).add(b)
                # 나라 고르면 나오는 도시 목록은 위치가 없어 나라별 조각으로 받는다
                if re.fullmatch(r'[A-Z]{2}', cc): pos[city].add(f'_city_{cc}')
    static_names = set(collect_static())
    root = OUT / 'blocks'
    total = 0
    for lang in LANGS:
        d = load_done(lang)
        blocks: dict[str, dict[str, str]] = {}
        for src, t in d.items():
            if not t or t == src: continue
            if t[0].isascii() and t[0].islower() and not src[0].islower(): t = t[0].upper() + t[1:]  # 'eiffel tower' → 'Eiffel tower'
            for b in pos.get(src, ()): blocks.setdefault(b, {})[src] = t
            if src in static_names: blocks.setdefault('_static', {})[src] = t
        out = root / lang
        out.mkdir(parents=True, exist_ok=True)
        keep = set()
        for b, m in blocks.items():
            fn = out / f'{b}.json.gz'
            keep.add(fn.name)
            data = gzip.compress(json.dumps(m, ensure_ascii=False, separators=(',', ':'), sort_keys=True).encode(), mtime=0)
            if not fn.exists() or fn.read_bytes() != data:
                tmp = fn.with_suffix('.tmp'); tmp.write_bytes(data); tmp.replace(fn)
        for old in out.glob('*.json.gz'):
            if old.name not in keep: old.unlink()
        total += sum(len(m) for m in blocks.values())
        print(f'[나눠 담기] {lang}: 지역 {len(blocks)}개', flush=True)
    print(f'[나눠 담기] 끝 — 항목 {total}개 → {root}', flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--max-min', type=float, default=50, help='이 분만큼 하고 멈춤(다음 실행이 이어감)')
    ap.add_argument('--langs', default=','.join(LANGS))
    ap.add_argument('--dry', action='store_true')
    ap.add_argument('--build', action='store_true', help='번역 뒤 지역별 파일로 나눠 담기')
    ap.add_argument('--build-only', action='store_true', help='번역 없이 나눠 담기만')
    ap.add_argument('--cities-only', action='store_true', help='도시 이름만 옮기기')
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    if a.build_only:
        build_blocks(); return
    try:
        translate_all(a)
    finally:
        if a.build: build_blocks()


def translate_all(a):
    names = collect()
    deadline = time.time() + a.max_min * 60
    # 도시 이름 먼저 — 목록의 도시 묶음 제목이라 화면에 가장 많이 보인다
    if not translate_cities(a, deadline) or a.cities_only: return
    print(time.strftime('%F %T'), f'이름 {len(names)}개', flush=True)
    # 한국어(hermes 화면) → 영어 → 나머지 순으로 채운다
    for tl in [l for l in LANGS if l in a.langs.split(',')]:
        done = load_done(tl)
        groups: dict[tuple[str, str], list[str]] = {}
        for n, cc in names.items():
            if n in done or not LETTER.search(n): continue
            src = source_of(n, cc)
            if tl not in targets_of(src): continue
            sl = 'auto' if src in ('latin', 'other') else src
            groups.setdefault((sl, cc if src in ('latin', 'other') else ''), []).append(n)
        todo = sum(len(v) for v in groups.values())
        print(f'[{tl}] 남은 이름 {todo} (이미 {len(done)})', flush=True)
        if a.dry or not todo: continue
        with open(OUT / f'{tl}.jsonl', 'a') as fp:
            n_done = 0
            for (sl, _cc), items in sorted(groups.items(), key=lambda kv: -len(kv[1])):
                i = 0
                while i < len(items):
                    if time.time() > deadline:
                        print(f'[{tl}] 시간 다 됨 — {n_done}개 했음, 다음 실행이 이어감', flush=True); return
                    batch, size = [], 0
                    while i < len(items) and len(batch) < 100 and size + len(items[i]) < 4000:
                        batch.append(items[i]); size += len(items[i]) + 1; i += 1
                    try:
                        out = translate(batch, sl, tl)
                    except Blocked:
                        print(f'[{tl}] 번역 주소가 계속 막혀 멈춤 — 다음 실행이 이어감', flush=True); return
                    for s, t in zip(batch, out):
                        fp.write(json.dumps({'s': s, 't': good(s, t)}, ensure_ascii=False) + '\n')
                    fp.flush()
                    n_done += len(batch)
                    if n_done % 2000 < len(batch): print(f'[{tl}] {n_done}/{todo}', flush=True)
                    time.sleep(0.2)
            print(f'[{tl}] 끝 {n_done}개', flush=True)
    print(time.strftime('%F %T'), '전체 끝', flush=True)


if __name__ == '__main__':
    main()
