#!/usr/bin/env python3
"""GeoVision CCTV 위치 재산정 (max 에서 실행).

왜: 2026-03 목록 생성 스크립트가 제목의 도시 이름만 보고 '도시 중심 + 무작위 1~2km' 좌표를 넣었다.
그래서 서울역 카메라가 종로에, 플로리다 해변 카메라가 뉴욕에 찍혔다(2026-12-06 사용자 지적).

절차 (단계별 결과를 STATE_DIR 에 저장 → 끊겨도 이어서 함):
  1. meta    : YouTube oEmbed 로 제목·채널명 (cctv_status.json 의 원 제목도 함께 사용)
  2. llm     : 구독 LLM(hermes /api/llm/complete)이 제목에서 지도 검색어 + 정밀도 + 추정 좌표를 뽑음
  3. geocode : OpenStreetMap Nominatim(초당 1회)으로 실제 좌표 조회
  4. decide  : Nominatim 결과와 LLM 추정 교차 확인 → cctv_locations.json
적용은 로컬에서 `cctv-geolocate.py apply <cctv_locations.json>` (src/data 의 TS 파일 좌표를 고침).
"""
from __future__ import annotations

import json
import math
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SOURCES = [REPO / "src/data/publicCCTVs.ts", REPO / "src/providers/CCTVProvider.ts"]
STATE_DIR = Path(os.environ.get("GV_STATE_DIR", Path.home() / ".anima/state/geovision"))
LLM_URL = os.environ.get("HERMES_LLM_URL", "http://localhost:3001/api/llm/complete")
UA = {"User-Agent": "geovision-cctv-geocoder/1.0"}
ENTRY_RE = re.compile(
    r"\{\s*id: '(?P<id>[^']+)',\s*name: '(?P<name>(?:[^'\\]|\\.)*)',\s*city: '(?P<city>(?:[^'\\]|\\.)*)',\s*"
    r"country: '(?P<country>[^']*)',\s*lat: (?P<lat>[-\d.]+),\s*lng: (?P<lng>[-\d.]+),\s*"
    r"embedUrl: '(?P<embed>[^']+)'")


def load(name: str, default):
    p = STATE_DIR / name
    return json.loads(p.read_text()) if p.exists() else default


def save(name: str, data) -> None:
    STATE_DIR.mkdir(parents=True, exist_ok=True)
    tmp = STATE_DIR / (name + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=1))
    tmp.replace(STATE_DIR / name)


def cameras() -> list[dict]:
    out = []
    for p in SOURCES:
        for m in ENTRY_RE.finditer(p.read_text(encoding="utf-8")):
            d = m.groupdict()
            vm = re.search(r"embed/([A-Za-z0-9_-]{11})", d["embed"])
            d["vid"] = vm.group(1) if vm else None
            d["name"] = d["name"].replace("\\'", "'")
            d["city"] = d["city"].replace("\\'", "'")
            out.append(d)
    return out


def http_json(url: str, data: dict | None = None, timeout: int = 30):
    req = urllib.request.Request(url, headers={**UA, "Content-Type": "application/json"},
                                 data=json.dumps(data).encode() if data else None)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


def step_meta(cams: list[dict]) -> dict:
    meta = load("cctv_meta.json", {})
    status = load("cctv_status.json", {}).get("cameras", {})
    for i, c in enumerate(cams):
        if c["id"] in meta:
            continue
        st = status.get(c["id"], {})
        rec = {"origTitle": st.get("origTitle") or "", "liveTitle": st.get("replacedTitle") or ""}
        for vid in filter(None, {c["vid"], st.get("useId")}):
            try:
                j = http_json("https://www.youtube.com/oembed?format=json&url=" +
                              urllib.parse.quote(f"https://www.youtube.com/watch?v={vid}"), timeout=15)
                rec.setdefault("oembedTitle", j.get("title", ""))
                rec["channel"] = j.get("author_name", "")
                break
            except Exception:
                pass
            finally:
                time.sleep(0.5)
        meta[c["id"]] = rec
        if i % 50 == 0:
            save("cctv_meta.json", meta)
            print(f"[meta] {i}/{len(cams)}", flush=True)
    save("cctv_meta.json", meta)
    return meta


LLM_SYSTEM = "너는 웹캠 위치 식별 전문가다. 출력은 오직 JSON 배열. 모르면 모른다고(level none) 한다. 지어내지 않는다."
LLM_PROMPT = """아래는 YouTube 라이브 웹캠 목록이다. 각 카메라가 실제로 비추는 장소를 제목·채널명으로 판단하라.
주의: 'label' 의 도시/국가는 예전에 자동으로 붙인 값이라 틀린 경우가 많다. 제목·채널을 우선하라.

각 항목마다 출력:
{"id": "...",
 "query": "OpenStreetMap 검색용 가장 구체적인 장소 (영문, '장소, 도시, 국가' 형식. 예: 'Seoul Station, Seoul, South Korea')",
 "fallback": "한 단계 넓은 검색어 (도시/마을, 국가)",
 "level": "poi(특정 건물·광장·해변·다리 등) | street(거리·교차로) | town(도시·마을만 알 수 있음) | region(지역·섬·산맥 정도) | none(장소 특정 불가)",
 "lat": 추정 위도(소수 4자리, none 이면 null), "lng": 추정 경도,
 "city": "도시 또는 가장 가까운 지명(영문)", "country": "ISO 2자리 국가코드"}

목록:
"""


def _llm_batch(batch: list[dict], meta: dict, slot: int) -> list[dict]:
    lines = []
    for c in batch:
        m = meta.get(c["id"], {})
        titles = list(dict.fromkeys(t for t in [m.get("origTitle"), m.get("oembedTitle"), m.get("liveTitle"), c["name"]] if t))
        lines.append(json.dumps({"id": c["id"], "titles": titles[:3], "channel": m.get("channel", ""),
                                 "label": f"{c['city']}, {c['country']}"}, ensure_ascii=False))
    for attempt in range(3):
        try:
            j = http_json(LLM_URL, {"prompt": LLM_PROMPT + "\n".join(lines), "system": LLM_SYSTEM, "timeout": 240,
                                    "session_key": f"geovision-geo-{slot}", "fresh_context": True}, timeout=300)
            text = str(j.get("text", ""))
            arr = json.loads(text[text.index("["): text.rindex("]") + 1])
            ids = {c["id"] for c in batch}
            return [r for r in arr if isinstance(r, dict) and r.get("id") in ids]
        except Exception as e:
            print(f"[llm] 묶음 실패 {attempt + 1}/3: {e}", flush=True)
            time.sleep(15)
    return []


def step_llm(cams: list[dict], meta: dict) -> dict:
    """25개씩 묶어 동시 3묶음(구독 세션 3개) — 끊기면 다음 실행이 남은 것만 이어서 함."""
    from concurrent.futures import ThreadPoolExecutor
    res = load("cctv_llm.json", {})
    for rnd in range(2):  # 실패 묶음은 한 번 더
        todo = [c for c in cams if c["id"] not in res]
        if not todo:
            break
        B, W = 25, int(os.environ.get("GV_LLM_WORKERS", "3"))
        batches = [todo[k:k + B] for k in range(0, len(todo), B)]
        with ThreadPoolExecutor(W) as ex:
            for n, rows in enumerate(ex.map(lambda ib: _llm_batch(ib[1], meta, ib[0] % W), enumerate(batches))):
                for r in rows:
                    res[r["id"]] = r
                save("cctv_llm.json", res)
                print(f"[llm] {len(res)}/{len(cams)}", flush=True)
    return res


def nominatim(q: str) -> dict | None:
    cache = load("geocode_cache.json", {})
    if q in cache:
        return cache[q]
    time.sleep(1.1)  # Nominatim 이용 정책: 초당 1회
    try:
        arr = http_json("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&addressdetails=1&q=" +
                        urllib.parse.quote(q), timeout=30)
        r = arr[0] if arr else None
        hit = {"lat": float(r["lat"]), "lng": float(r["lon"]), "name": r.get("display_name", "")[:160],
               "cc": (r.get("address") or {}).get("country_code", "").upper(), "type": r.get("addresstype")} if r else None
    except Exception as e:
        print(f"[geo] 오류 {q}: {e}", flush=True)
        return None  # 캐시하지 않음 → 다음 실행에서 재시도
    cache[q] = hit
    save("geocode_cache.json", cache)
    return hit


def km(a, b, c, d) -> float:
    p1, p2 = math.radians(a), math.radians(c)
    h = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(d - b) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(h))


# 정밀도별로 LLM 추정과 지오코딩 결과가 이만큼 안에 있어야 '일치'
AGREE_KM = {"poi": 15, "street": 15, "town": 40, "region": 150}


def step_decide(cams: list[dict], llm: dict) -> dict:
    out = {}
    for i, c in enumerate(cams):
        r = llm.get(c["id"])
        if not r:
            continue
        level = r.get("level") or "none"
        rec = {"level": level, "city": r.get("city") or c["city"], "country": (r.get("country") or c["country"]).upper()[:2],
               "query": r.get("query"), "old": [float(c["lat"]), float(c["lng"])]}
        if level == "none" or r.get("lat") is None:
            rec["action"] = "hide"
            out[c["id"]] = rec
            continue
        est = (float(r["lat"]), float(r["lng"]))
        chosen = None
        for q in [r.get("query"), r.get("fallback")]:
            if not q:
                continue
            hit = nominatim(q)
            if hit and km(est[0], est[1], hit["lat"], hit["lng"]) <= AGREE_KM.get(level, 40):
                chosen = (hit["lat"], hit["lng"], "osm" if q == r.get("query") else "osm-fallback", hit["name"])
                break
        if chosen and chosen[2] == "osm-fallback" and level in ("poi", "street"):
            # 구체 장소는 못 찾고 도시만 찾음 → 도시 중심보다 LLM 의 구체 추정이 더 가깝다
            chosen = (est[0], est[1], "llm", chosen[3])
        if not chosen:
            chosen = (est[0], est[1], "llm", "")
        rec.update(lat=round(chosen[0], 6), lng=round(chosen[1], 6), src=chosen[2], osmName=chosen[3], action="move",
                   movedKm=round(km(rec["old"][0], rec["old"][1], chosen[0], chosen[1]), 2))
        out[c["id"]] = rec
        if i % 100 == 0:
            print(f"[decide] {i}/{len(cams)}", flush=True)
    save("cctv_locations.json", out)
    return out


def ts_str(s: str) -> str:
    return s.replace("\\", "\\\\").replace("'", "\\'")


def apply(loc_path: str, meta_path: str | None = None) -> None:
    """로컬 repo 의 TS 파일에 새 좌표 반영. 장소 특정 불가(hide)는 목록에서 빼고 scripts/cctv-unlocated.json 에 남김."""
    locs = json.loads(Path(loc_path).read_text())
    meta = json.loads(Path(meta_path).read_text()) if meta_path else {}
    # 같은 지점에 여러 대면 25m 간격으로 살짝 벌려 클릭할 수 있게
    seen: dict[tuple, int] = {}
    hidden, moved = [], 0
    for p in SOURCES:
        text = p.read_text(encoding="utf-8")

        def repl(m):
            nonlocal moved
            d = m.groupdict()
            r = locs.get(d["id"])
            if not r:
                return m.group(0)
            if r["action"] == "hide":
                hidden.append({"id": d["id"], "name": d["name"], "embed": d["embed"]})
                return "{ __REMOVE__"
            key = (round(r["lat"], 4), round(r["lng"], 4))
            n = seen.get(key, 0)
            seen[key] = n + 1
            lat, lng = r["lat"], r["lng"]
            if n:
                ang = n * 2.4
                lat += 0.000225 * math.sin(ang) * math.ceil(n / 6)
                lng += 0.000225 * math.cos(ang) * math.ceil(n / 6) / max(0.2, math.cos(math.radians(lat)))
            moved += 1
            name = d["name"]
            # 50km 넘게 옮겨진 것 = 예전 라벨(이름)부터 틀린 경우 → 실제 영상 제목으로
            real = (meta.get(d["id"]) or {}).get("origTitle") or ""
            if real and r.get("movedKm", 0) > 50:
                name = real.strip()[:90]
            return (f"{{\n    id: '{d['id']}',\n    name: '{ts_str(name)}',\n    city: '{ts_str(r['city'])}',\n"
                    f"    country: '{r['country']}',\n    lat: {round(lat, 6)},\n    lng: {round(lng, 6)},\n"
                    f"    embedUrl: '{d['embed']}'")

        text = ENTRY_RE.sub(repl, text)
        # 숨길 항목: '{ __REMOVE__' 부터 그 객체의 닫는 '},' 까지 삭제
        text = re.sub(r"\s*\{ __REMOVE__[\s\S]*?\n  \},", "", text)
        p.write_text(text, encoding="utf-8")
    (REPO / "scripts/cctv-unlocated.json").write_text(json.dumps(hidden, ensure_ascii=False, indent=1))
    print(f"[apply] 좌표 갱신 {moved} · 위치 불명으로 제외 {len(hidden)}")


def main() -> int:
    if len(sys.argv) > 2 and sys.argv[1] == "apply":
        apply(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None)
        return 0
    cams = cameras()
    print(f"카메라 {len(cams)}대", flush=True)
    meta = step_meta(cams)
    llm = step_llm(cams, meta)
    locs = step_decide(cams, llm)
    by = {}
    for r in locs.values():
        by[r.get("src", r["action"])] = by.get(r.get("src", r["action"]), 0) + 1
    lv = {}
    for r in locs.values():
        lv[r["level"]] = lv.get(r["level"], 0) + 1
    print(f"[done] {len(locs)}/{len(cams)} · 출처 {by} · 정밀도 {lv}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
