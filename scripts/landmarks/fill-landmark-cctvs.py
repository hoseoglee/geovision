#!/usr/bin/env python3
"""나라별 대표 랜드마크(world-landmarks.tsv)마다 실시간 CCTV 를 찾아 채운다 (2026-12-12).

왜: 랜드마크 CCTV 는 사람이 그때그때 넣은 218대뿐이라 자금성·타지마할처럼 손꼽히는 명소가 비어 있었다.
하는 일:
  1. 기존 카메라 중 랜드마크 근처(이름·실제 유튜브 제목에 명소 낱말 + 40km 안, 또는 600m 안)이면 그 명소에 연결
     → 화면에서 금색 별로 보이게 한다(데이터 자체는 건드리지 않음).
  2. 살아 있는 카메라가 2대 미만이면 유튜브 '실시간' 검색 + Windy 근처 카메라로 새로 찾는다.
     제목에 명소 낱말과 카메라 낱말이 있어야 하고, 지금 방송 중·외부 재생 허용이어야 넣는다.
  3. 결과를 src/data/landmarkCCTVs.ts 로 만든다. 상태는 ~/.anima/state/geovision/landmark_fill.json
     (재부팅·차단으로 끊겨도 다음 실행이 이어서 함).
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

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
sys.path.insert(0, str(REPO / "scripts"))
import importlib.util  # noqa: E402

_spec = importlib.util.spec_from_file_location("cctv_refresh", REPO / "scripts/cctv-refresh.py")
cr = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(cr)  # get/probe/Throttled/Unknown 재사용 (같은 속도 제한)

TSV = HERE / "world-landmarks.tsv"
OUT_TS = REPO / "src/data/landmarkCCTVs.ts"
STATE_DIR = Path.home() / ".anima/state/geovision"
STATE = STATE_DIR / "landmark_fill.json"
STATUS = STATE_DIR / "cctv_status.json"
WANT = 2  # 명소당 살아 있는 카메라 목표 수
CAM_WORD = re.compile(
    r"live ?cam|webcam|web cam|\bcam\b|\bcams\b|camera|cctv|livestream|live stream|24/7|ライブカメラ|カメラ|"
    r"实时|直播|即時|監視器|라이브|실시간|생중계|ao vivo|en vivo|en direct|in diretta|canlı|kamera|webkamera|веб|"
    # 2026-12-18: 현지어 '실시간' 낱말 — '실시간 속초바다'가 카메라 낱말이 없다고 걸러져 속초해수욕장이 '못 찾음'이 됐다
    r"v živo|na żywo|na živo|élő|ζωντανά|canli|trực tiếp|สด|langsung|بث مباشر|прямой эфир|онлайн",
    re.I,
)
BAD_WORD = re.compile(
    r"news|뉴스|breaking|music|lofi|lo-fi|radio|minecraft|gta|walking|walk tour|driving|drive tour|game|"
    r"karaoke|asmr|sermon|mass |prayer live|quran recitation|concert|parade|countdown|fireworks show|"
    r"replay|highlights|timelapse|time-lapse|interview|podcast|trading|crypto|"
    # 2026-12-12: 명소 이름만 빌린 엉뚱한 방송(나이아가라 '집 앞 거리', 몬트리올 '시계', 퀘벡 '카페 음악')
    r"'s house|’s house|front yard|backyard|back yard|porch|driveway|scanner|police|fire wire|dispatch|"
    r"current time|jazz|piano|ambience|ambiance|study|sleep|relaxing|cozy|christmas music|"
    r"world cam tour|webcam tour|cams? around the world|random cams|"
    # 2026-12-18: '실시간'을 카메라 낱말로 넣으면서 개인 방송인의 세로 생방송(#쇼츠라이브 #야방)이 속초에 붙었다
    r"쇼츠|shorts|세로라이브|세로 라이브|야방|비제이|\bbj\b|먹방|소통방송|#소통|노숙|vlog|브이로그",
    re.I,
)


def windy_key() -> str:
    for p in (REPO / ".env", Path.home() / "workspace/project_geovision/.env"):
        if p.exists():
            m = re.search(r"^VITE_WINDY_KEY=(.+)$", p.read_text(), re.M)
            if m:
                return m.group(1).strip()
    return ""


def km(a: float, b: float, c: float, d: float) -> float:
    r = math.radians
    x = math.sin(r(c - a) / 2) ** 2 + math.cos(r(a)) * math.cos(r(c)) * math.sin(r(d - b) / 2) ** 2
    return 6371 * 2 * math.asin(math.sqrt(x))


def load_landmarks() -> list[dict]:
    out = []
    for line in TSV.read_text(encoding="utf-8").splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        cc, country, ko, q, lat, lng, kw = line.split("\t")
        out.append({"cc": cc, "country": country, "ko": ko, "q": q, "lat": float(lat), "lng": float(lng),
                    "kw": [k.strip() for k in kw.split("|") if k.strip()], "key": f"{cc}:{ko}"})
    return out


# 명소가 아닌 시설 카메라 — 이름에 명소 낱말이 들어가도 그 명소를 비추지 않는다
# (2026-12-18 '베르사유 궁전'에 6km 떨어진 'Aérodrome de Paris-Saclay-Versailles' 비행장 카메라가 붙어 '이미 지도에 있음'으로 잘못 안내)
NOT_LANDMARK = re.compile(r"airport|aéroport|aeroport|aerodrome|aérodrome|aero ?club|aéro ?club|airfield|flugplatz|flughafen|heliport|공항|비행장|空港", re.I)
# 공항 자체가 볼거리인 명소(마호 비치 = 활주로 옆 해변)는 예외
AIRPORT_LANDMARKS = {"SX:마호 비치"}


def not_lm(lm: dict, title: str) -> bool:
    return lm["key"] not in AIRPORT_LANDMARKS and bool(NOT_LANDMARK.search(title))


def kw_hit(text: str, kws: list[str]) -> str | None:
    t = text.lower()
    for k in kws:
        if re.search(r"[a-z]", k):  # 라틴 문자는 낱말 경계로 (예: 'nice' 가 'venice' 에 걸리지 않게)
            if re.search(r"(?<![a-z])" + re.escape(k) + r"(?![a-z])", t):
                return k
        elif k in t:
            return k
    return None


def load_existing() -> list[dict]:
    status = json.loads(STATUS.read_text()).get("cameras", {}) if STATUS.exists() else {}
    cams = []
    for p in (REPO / "src/data/publicCCTVs.ts", REPO / "src/providers/CCTVProvider.ts"):
        text = p.read_text(encoding="utf-8")
        for m in re.finditer(r"\{\s*id: '([^']+)',([\s\S]*?)\n  \}", text):
            body = m.group(2)
            g = lambda k: (re.search(rf"{k}: '((?:[^'\\]|\\.)*)'", body) or [None, ""])[1]  # noqa: E731
            lat = re.search(r"lat: (-?[\d.]+)", body)
            lng = re.search(r"lng: (-?[\d.]+)", body)
            if not (lat and lng):
                continue
            s = status.get(m.group(1), {})
            alive = s.get("ok", True) if s else True
            title = " ".join(x for x in (g("name"), s.get("origTitle", ""), s.get("replacedTitle", "")) if x)
            cams.append({"id": m.group(1), "name": g("name"), "title": title, "type": g("type"),
                         "lat": float(lat.group(1)), "lng": float(lng.group(1)), "alive": alive,
                         "yt": "youtube.com/embed/" in g("embedUrl")})
    return cams


def load_livecams() -> list[dict]:
    """livecams.py 의 원본 상태(확인·판정·위치)에서 방송 중·외부 재생 허용·카메라 판정·위치 확인된 것.
    live_cams.json 을 읽지 않는 이유: 그쪽은 이미 명소에 묶인 영상을 빼고 만들어서, 묶으면 사라지고 사라지면 다시 묶는 순환이 생긴다."""
    d = STATE_DIR / "live"
    try:
        pr, llm, loc = (json.loads((d / f).read_text()) for f in ("probe.json", "llm.json", "loc.json"))
    except (OSError, ValueError):
        return []
    out = []
    for vid, p in pr.items():
        r, l = llm.get(vid), loc.get(vid)
        if p.get("isLive") and p.get("embed") and r and r.get("cam") and l and l.get("lat") is not None:
            out.append({"vid": vid, "name": p.get("t") or "", "channel": p.get("ch") or "", "channelId": p.get("cid") or "",
                        "lat": l["lat"], "lng": l["lng"], "precision": l.get("precision")})
    return out


# 나라별 현지어 검색 꼬리말과 언어 — 영어 이름만으로 찾으면 현지인이 현지어 제목으로 올린 생중계를 놓친다(2026-12-18)
LOCAL = {
    "KR": ("실시간 라이브", "ko"), "JP": ("ライブカメラ", "ja"), "CN": ("直播", "zh-CN"), "TW": ("即時影像", "zh-TW"),
    "HK": ("直播", "zh-TW"), "MO": ("直播", "zh-TW"), "FR": ("webcam en direct", "fr"), "BE": ("webcam en direct", "fr"),
    "MC": ("webcam en direct", "fr"), "IT": ("webcam in diretta", "it"), "SM": ("webcam in diretta", "it"),
    "VA": ("webcam in diretta", "it"), "ES": ("webcam en directo", "es"), "MX": ("cámara en vivo", "es"),
    "AR": ("cámara en vivo", "es"), "CL": ("cámara en vivo", "es"), "CO": ("cámara en vivo", "es"), "PE": ("cámara en vivo", "es"),
    "EC": ("cámara en vivo", "es"), "UY": ("cámara en vivo", "es"), "BO": ("cámara en vivo", "es"), "VE": ("cámara en vivo", "es"),
    "CU": ("cámara en vivo", "es"), "CR": ("cámara en vivo", "es"), "PA": ("cámara en vivo", "es"), "GT": ("cámara en vivo", "es"),
    "DO": ("cámara en vivo", "es"), "PR": ("cámara en vivo", "es"), "PT": ("webcam ao vivo", "pt"), "BR": ("câmera ao vivo", "pt"),
    "DE": ("webcam live", "de"), "AT": ("webcam live", "de"), "CH": ("webcam live", "de"), "NL": ("webcam live", "nl"),
    "PL": ("kamera na żywo", "pl"), "CZ": ("webkamera živě", "cs"), "SK": ("webkamera naživo", "sk"), "SI": ("kamera v živo", "sl"),
    "HR": ("kamera uživo", "hr"), "RS": ("kamera uživo", "sr"), "BA": ("kamera uživo", "bs"), "ME": ("kamera uživo", "sr"),
    "HU": ("webkamera élő", "hu"), "RO": ("camera live", "ro"), "BG": ("уеб камера на живо", "bg"), "GR": ("κάμερα ζωντανά", "el"),
    "TR": ("canlı kamera", "tr"), "RU": ("веб камера онлайн", "ru"), "UA": ("веб камера онлайн", "uk"), "SE": ("webbkamera live", "sv"),
    "NO": ("webkamera live", "no"), "DK": ("webcam live", "da"), "FI": ("webkamera live", "fi"), "IS": ("vefmyndavél", "is"),
    "VN": ("trực tiếp camera", "vi"), "TH": ("ไลฟ์สด กล้อง", "th"), "ID": ("live cam langsung", "id"), "MY": ("live cam", "ms"),
    "AE": ("بث مباشر كاميرا", "ar"), "SA": ("بث مباشر كاميرا", "ar"), "EG": ("بث مباشر كاميرا", "ar"), "MA": ("بث مباشر كاميرا", "ar"),
    "JO": ("بث مباشر كاميرا", "ar"), "IL": ("מצלמה בשידור חי", "he"), "IR": ("دوربین زنده", "fa"),
}


def local_queries(lm: dict) -> list[tuple[str, str, str]]:
    """명소의 현지어 이름(keywords 중 영어 검색어와 다른 것)으로 만든 검색어 — (검색어, hl, gl)."""
    word, hl = LOCAL.get(lm["cc"], ("", ""))
    if not word:
        return []
    ql = lm["q"].lower()
    out, seen = [], set()
    # 비라틴 문자 이름 먼저, 그다음 영어 검색어에 없는 라틴 이름(château de versailles 등)
    kws = sorted(lm["kw"], key=lambda k: bool(re.search(r"[a-z]", k)))
    for k in kws:
        nk = k.replace(" ", "")
        # 한국어 낱말은 한국에서만(일본 '후지'로 일본 유튜브를 찾지 않게)
        if len(k) < 2 or k in ql or nk in seen or (lm["cc"] != "KR" and re.search(r"[가-힣]", k)):
            continue
        seen.add(nk)
        out.append((f"{k} {word}", hl, lm["cc"]))
        if len(out) >= 2:
            break
    # 현지어 이름이 따로 없으면(블레드 호수 = 'bled' 뿐) 영어 이름 + 현지어 꼬리말로 현지 검색
    return out or [(f"{lm['q']} {word}", hl, lm["cc"])]


def yt_search(q: str, hl: str = "en", gl: str = "") -> list[tuple[str, str, str]]:
    params = {"search_query": q, "sp": "EgJAAQ==", "hl": hl}
    if gl:
        params["gl"] = gl
    url = "https://www.youtube.com/results?" + urllib.parse.urlencode(params)
    h = cr.get(url)
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", h)
    if not m:
        raise cr.Unknown()
    out = []

    def walk(o):
        if isinstance(o, dict):
            vr = o.get("videoRenderer")
            if vr and vr.get("videoId"):
                live = "LIVE" in json.dumps(vr.get("badges", [])) or "LIVE" in json.dumps(vr.get("thumbnailOverlays", []))
                if live:
                    t = "".join(r.get("text", "") for r in vr.get("title", {}).get("runs", []))
                    ch = "".join(r.get("text", "") for r in (vr.get("ownerText") or {}).get("runs", []))
                    out.append((vr["videoId"], t, ch))
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    walk(json.loads(m.group(1)))
    return out[:12]


def windy_near(key: str, lat: float, lng: float, radius: int = 6) -> list[dict]:
    if not key:
        return []
    url = f"https://api.windy.com/webcams/api/v3/webcams?nearby={lat},{lng},{radius}&limit=30&include=location,player,images"
    for attempt in range(3):  # max 의 이름 풀이가 가끔 잠깐 실패한다(2026-12-19 BGC 가 그래서 0대)
        try:
            r = urllib.request.urlopen(urllib.request.Request(url, headers={"x-windy-api-key": key}), timeout=30)
            return [w for w in json.loads(r.read()).get("webcams", []) if w.get("status") == "active"]
        except Exception as e:  # noqa: BLE001
            print(f"  windy 실패({attempt + 1}/3): {e}", file=sys.stderr)
            time.sleep(5 * (attempt + 1))
    return []


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:40]


def main() -> int:
    lms = load_landmarks()
    existing = load_existing()
    used_vids = {c["id"] for c in existing}
    live_cams = load_livecams()
    st = json.loads(STATE.read_text()) if STATE.exists() else {"landmarks": {}}
    wkey = windy_key()
    if sys.argv[1:] == ["--near"]:
        run_near_only(lms, st, existing, live_cams, wkey)
        write_ts(lms, st)
        return 0
    only = set(sys.argv[1:])
    start = time.time()
    for i, lm in enumerate(lms):
        if only and lm["key"] not in only and lm["cc"] not in only:
            continue
        rec = st["landmarks"].get(lm["key"])
        if rec and rec.get("done") and not only:
            continue
        # 1) 기존 카메라 연결
        linked = []
        for c in existing:
            d = km(lm["lat"], lm["lng"], c["lat"], c["lng"])
            if not_lm(lm, c["title"]):
                continue
            hit = kw_hit(c["title"], lm["kw"])
            if (hit and d <= 40) or d <= 0.6:
                linked.append({"id": c["id"], "alive": c["alive"], "km": round(d, 2), "hit": hit})
        alive_n = sum(1 for x in linked if x["alive"])
        added: list[dict] = []
        # 2) 부족하면 새로 찾기 — 먼저 라이브캠 수집기(livecams.py)가 이미 찾아 둔 방송 중 카메라(지도 데이터라 명소 목록엔 안 묶여 있었다, 2026-12-18 코르코바두)
        if alive_n < WANT:
            near_live = []
            for c in live_cams:
                if not c.get("vid") or c["vid"] in used_vids or not_lm(lm, c.get("name", "")):
                    continue
                d = km(lm["lat"], lm["lng"], c["lat"], c["lng"])
                # 위치를 '도시 중심'으로만 아는 캠은 거리로 묶지 않는다(빅벤에 숲속 야생동물 캠이 붙음) · 이름이 맞아도 5km 안만(피사에 항구 캠)
                exact = c.get("precision") in ("exact", "street")
                if (exact and d <= 1.5) or (exact and d <= 5 and kw_hit(c.get("name", ""), lm["kw"])):
                    near_live.append((d, c))
            for d, c in sorted(near_live, key=lambda x: x[0]):
                if len(added) + alive_n >= WANT + 1:
                    break
                used_vids.add(c["vid"])
                added.append({"src": "youtube", "vid": c["vid"], "title": c.get("name", "")[:90], "channel": c.get("channel", ""),
                              "channelId": c.get("channelId", ""), "lat": c["lat"], "lng": c["lng"], "km": round(d, 2), "from": "livecams"})
        if alive_n + len(added) < WANT:
            try:
                res = yt_search(f"{lm['q']} live cam")
                if not any(kw_hit(f"{t} {c}", lm["kw"]) for _, t, c in res):
                    res += yt_search(f"{lm['q']} webcam")
                # 현지어 이름으로도 찾는다 — 현지 방송은 현지어 제목이 많다
                for lq, hl, gl in local_queries(lm):
                    res += [r for r in yt_search(lq, hl, gl) if r[0] not in {x[0] for x in res}]
                for vid, title, ch in res:
                    if len(added) + alive_n >= WANT + 1:
                        break
                    full = f"{title} {ch}"
                    if vid in used_vids or not kw_hit(full, lm["kw"]) or not CAM_WORD.search(full) or BAD_WORD.search(title) or not_lm(lm, title):
                        continue
                    p = cr.probe(vid)
                    if p["status"] != "OK" or not p["embed"] or not p["isLive"]:
                        continue
                    used_vids.add(vid)
                    added.append({"src": "youtube", "vid": vid, "title": title[:90], "channel": ch, "channelId": p["channelId"]})
            except cr.Throttled:
                print("유튜브 차단 — 저장 후 중단(다음 실행이 이어감)")
                break
            except cr.Unknown:
                pass
            wl = windy_near(wkey, lm["lat"], lm["lng"])
            # 제목에 명소 낱말이 있는 것 먼저, 그다음 가까운 순
            wl.sort(key=lambda w: (not kw_hit(w["title"], lm["kw"]), km(lm["lat"], lm["lng"], w["location"]["latitude"], w["location"]["longitude"])))
            for w in wl:
                if len(added) + alive_n >= WANT + 1:
                    break
                wid = f"windy-{w['webcamId']}"
                loc = w["location"]
                d = km(lm["lat"], lm["lng"], loc["latitude"], loc["longitude"])
                if wid in used_vids or not_lm(lm, w["title"]) or not (kw_hit(w["title"], lm["kw"]) or d <= 0.8):
                    continue
                used_vids.add(wid)
                added.append({"src": "windy", "wid": w["webcamId"], "title": w["title"][:90], "lat": loc["latitude"],
                              "lng": loc["longitude"], "city": loc.get("city", ""), "km": round(d, 2),
                              "thumb": ((w.get("images") or {}).get("current") or {}).get("preview", "")})
        # addedAt = 이 명소가 지도에 처음 들어온 시각 — 다시 찾아도 그대로 둔다(목록 맨 위 '새로 추가'용, 2026-12-18)
        old = st["landmarks"].get(lm["key"]) or {}
        near = near_fallback(lm, existing, set(), live_cams, wkey, {x["id"] for x in linked}) if alive_n + len(added) == 0 else []
        st["landmarks"][lm["key"]] = {"done": True, "linked": linked, "added": added, "near": near, "at": int(time.time()),
                                      "addedAt": old.get("addedAt") or old.get("at") or int(time.time())}
        print(f"[{i + 1}/{len(lms)}] {lm['country']} {lm['ko']}: 기존 {alive_n}/{len(linked)} + 새 {len(added)}", flush=True)
        STATE_DIR.mkdir(parents=True, exist_ok=True)
        STATE.write_text(json.dumps(st, ensure_ascii=False, indent=1))
        if time.time() - start > 3 * 3600:
            break
    write_ts(lms, st)
    return 0


NEAR_KM = 15


def near_fallback(lm: dict, existing: list[dict], used_vids: set, live_cams: list[dict], wkey: str | None, linked_ids: set, keep: int = 3) -> list[dict]:
    """직접 비추는 카메라가 0대인 명소 — 15km 안에서 가장 가까운 카메라 3대를 '주변 카메라'로 묶는다(2026-12-19 폼페이·BGC 가
    목록에서 아예 안 보였다). 추천 처리기의 '카메라 찾음' 판정에는 세지 않도록 linked/added 와 따로 둔다."""
    cand: list[tuple[float, dict]] = []
    for c in existing:
        if not c["alive"] or c["id"] in linked_ids or c["id"] in used_vids or not_lm(lm, c["title"]):
            continue
        d = km(lm["lat"], lm["lng"], c["lat"], c["lng"])
        if d <= NEAR_KM:
            cand.append((d, {"src": "link", "id": c["id"], "title": c["name"][:90], "lat": c["lat"], "lng": c["lng"], "km": round(d, 2)}))
    for c in live_cams:
        if not c.get("vid") or c["vid"] in used_vids or c.get("precision") not in ("exact", "street") or not_lm(lm, c.get("name", "")):
            continue
        d = km(lm["lat"], lm["lng"], c["lat"], c["lng"])
        if d <= NEAR_KM:
            cand.append((d, {"src": "youtube", "vid": c["vid"], "title": c.get("name", "")[:90], "channel": c.get("channel", ""),
                             "lat": c["lat"], "lng": c["lng"], "city": c.get("city", ""), "km": round(d, 2), "from": "livecams", "near": True}))
    if wkey:
        for w in windy_near(wkey, lm["lat"], lm["lng"], NEAR_KM):
            loc = w["location"]
            if f"windy-{w['webcamId']}" in used_vids or not_lm(lm, w["title"]):
                continue
            d = km(lm["lat"], lm["lng"], loc["latitude"], loc["longitude"])
            cand.append((d, {"src": "windy", "wid": w["webcamId"], "title": w["title"][:90], "lat": loc["latitude"],
                             "lng": loc["longitude"], "city": loc.get("city", ""), "km": round(d, 2),
                             "thumb": ((w.get("images") or {}).get("current") or {}).get("preview", "")}))
    # 같은 자리(300m 안)의 카메라는 1대만 — 두바이 아일랜드 빌라 공사장 카메라 3대(같은 채널·같은 좌표)가
    # 두바이 명소 5곳에 3대씩 똑같이 붙어 목록이 중복으로 보였다(2026-12-19 사용자 지적)
    out: list[dict] = []
    for _, c in sorted(cand, key=lambda x: x[0]):
        if len(out) >= keep:
            break
        if any(km(c["lat"], c["lng"], o["lat"], o["lng"]) < 0.3 for o in out):
            continue
        out.append(c)
    for c in out:
        used_vids.add(cam_key(c))
    return out


def cam_key(c: dict) -> str:
    return c["id"] if c["src"] == "link" else c.get("vid") or f"windy-{c['wid']}"


def run_near_only(lms: list[dict], st: dict, existing: list[dict], live_cams: list[dict], wkey: str | None) -> None:
    """--near: 다시 검색하지 않고, 이미 찾아 둔 결과가 0대인 명소에만 주변 카메라를 채운다."""
    used = set()
    for r in st["landmarks"].values():
        used.update(x["id"] for x in r.get("linked", []))
        used.update(str(a.get("vid") or f"windy-{a.get('wid')}") for a in r.get("added", []))
    # 주변 카메라는 여러 명소가 같이 써도 된다(NEAR_OF 는 1:N) — 마닐라 베이와 BGC 가 같은 캠을 '주변'으로 볼 수 있게(2026-12-19)
    targets = []
    for lm in lms:
        rec = st["landmarks"].get(lm["key"])
        if not rec:
            continue
        if sum(1 for x in rec["linked"] if x["alive"]) + len(rec["added"]):
            rec.pop("near", None)
            continue
        targets.append((lm, rec))
        rec["near"] = near_fallback(lm, existing, set(), live_cams, wkey, {x["id"] for x in rec["linked"]})
    n = 0
    for lm, rec in targets:
        n += bool(rec["near"])
        print(f"{lm['country']} {lm['ko']}: 주변 {len(rec['near'])}대 " + ", ".join(f"{c['title'][:28]}({c['km']}km)" for c in rec["near"]), flush=True)
    STATE.write_text(json.dumps(st, ensure_ascii=False, indent=1))
    print(f"주변 카메라를 묶은 명소 {n}곳")


def js(s: str) -> str:
    return "'" + s.replace("\\", "\\\\").replace("'", "\\'") + "'"


def excluded() -> set[str]:
    f = HERE / "exclude.tsv"
    return {ln.split("\t")[0] for ln in f.read_text(encoding="utf-8").splitlines() if ln and not ln.startswith("#")} if f.exists() else set()


def write_ts(lms: list[dict], st: dict) -> None:
    link_lines, cam_lines, names = [], [], []
    near_recs: list[tuple[dict, list[dict]]] = []
    yt_ids: dict[str, str] = {}  # 유튜브 영상 → 이미 내보낸 카메라 id(주변 카메라가 같은 영상을 가리킬 때 다시 만들지 않게)
    emitted: set[str] = set()  # 이웃 명소 두 곳이 같은 Windy 캠을 각자 더하면 같은 카메라가 두 번 나왔다(런던아이 목록, 2026-12-18)
    ex = excluded()
    for lm in lms:
        rec = st["landmarks"].get(lm["key"])
        if not rec:
            continue
        rec = {**rec, "added": [a for a in rec["added"] if str(a.get("vid") or a.get("wid")) not in ex],
               "linked": [x for x in rec["linked"] if x["id"] not in ex]}
        names.append(f"  {{ cc: {js(lm['cc'])}, country: {js(lm['country'])}, name: {js(lm['ko'])}, lat: {lm['lat']}, lng: {lm['lng']}, cams: {len([x for x in rec['linked'] if x['alive']]) + len(rec['added'])}, at: {rec.get('addedAt') or rec.get('at') or 0} }},")
        for x in rec["linked"]:
            link_lines.append(f"  {js(x['id'])}: {js(lm['ko'])},")
        near_recs.append((lm, [a for a in rec.get("near") or [] if str(a.get("vid") or a.get("wid") or a.get("id")) not in ex]))
        for j, a in enumerate(rec["added"]):
            if a["src"] == "youtube":
                yt_ids[a["vid"]] = 'lm-' + lm['cc'].lower() + '-' + slug(lm['q']) + '-' + a['vid']
                # 위치는 명소 좌표(유튜브는 카메라 위치를 안 줌) — 겹치지 않게 조금씩 비켜 둔다
                ang = (j + 1) * 2.1
                lat, lng = lm["lat"] + 0.0015 * math.sin(ang), lm["lng"] + 0.0015 * math.cos(ang)
                cam_lines.append(
                    "  {\n"
                    f"    id: {js('lm-' + lm['cc'].lower() + '-' + slug(lm['q']) + '-' + a['vid'])},\n"
                    f"    name: {js(a['title'])},\n    city: {js(lm['ko'])},\n    country: {js(lm['cc'])},\n"
                    f"    lat: {lat:.6f},\n    lng: {lng:.6f},\n"
                    f"    embedUrl: {js('https://www.youtube.com/embed/' + a['vid'] + '?autoplay=1&mute=1')},\n"
                    "    type: 'landmark',\n    source: 'youtube',\n  },")
            else:
                # Windy 카메라는 city 가 도시 이름(London 등)이라 명소와 따로 이어 준다(2026-12-18 — 빅벤 등 342대가 명소에서 빠져 있었음)
                link_lines.append(f"  {js('lm-windy-' + str(a['wid']))}: {js(lm['ko'])},")
                if str(a["wid"]) in emitted:
                    continue
                emitted.add(str(a["wid"]))
                cam_lines.append(
                    "  {\n"
                    f"    id: {js('lm-windy-' + str(a['wid']))},\n"
                    f"    name: {js(a['title'])},\n    city: {js(a['city'] or lm['ko'])},\n    country: {js(lm['cc'])},\n"
                    f"    lat: {a['lat']},\n    lng: {a['lng']},\n"
                    f"    embedUrl: {js('https://webcams.windy.com/webcams/public/embed/player/' + str(a['wid']) + '/day')},\n"
                    + (f"    thumbnailUrl: {js(a['thumb'])},\n" if a.get("thumb") else "")
                    + "    type: 'landmark',\n    source: 'windy',\n  },")
    near_of: dict[str, list[str]] = {}
    near_emitted: set[str] = set()
    for lm, near in near_recs:
        for a in near:
            if a["src"] == "link":
                cid = a["id"]
            elif a["src"] == "windy":
                # 이미 어떤 명소를 바로 비추는 카메라로 나간 Windy 면 그 id, 아니면 '근처 전용' id(lm-near-*) —
                # 화면은 lm-near-* 를 명소 카메라로 세지 않는다(부르즈 할리파가 '근처'인데 '3대'로 보이던 문제)
                cid = 'lm-windy-' + str(a['wid']) if str(a["wid"]) in emitted else 'lm-near-windy-' + str(a['wid'])
                if cid.startswith('lm-near-') and cid not in near_emitted:
                    near_emitted.add(cid)
                    cam_lines.append(
                        "  {\n"
                        f"    id: {js(cid)},\n"
                        f"    name: {js(a['title'])},\n    city: {js(a['city'] or '')},\n    country: {js(lm['cc'])},\n"
                        f"    lat: {a['lat']},\n    lng: {a['lng']},\n"
                        f"    embedUrl: {js('https://webcams.windy.com/webcams/public/embed/player/' + str(a['wid']) + '/day')},\n"
                        + (f"    thumbnailUrl: {js(a['thumb'])},\n" if a.get("thumb") else "")
                        + "    type: 'landmark',\n    source: 'windy',\n  },")
            else:
                cid = yt_ids.get(a["vid"]) or 'lm-near-' + a["vid"]
                if a["vid"] not in yt_ids:
                    yt_ids[a["vid"]] = cid
                    # 주변 카메라는 실제 위치에 둔다(명소에서 몇 km 떨어졌는지 목록에 보이게)
                    cam_lines.append(
                        "  {\n"
                        f"    id: {js(cid)},\n"
                        f"    name: {js(a['title'])},\n    city: {js(a.get('city') or '')},\n    country: {js(lm['cc'])},\n"
                        f"    lat: {a['lat']},\n    lng: {a['lng']},\n"
                        f"    embedUrl: {js('https://www.youtube.com/embed/' + a['vid'] + '?autoplay=1&mute=1')},\n"
                        "    type: 'landmark',\n    source: 'youtube',\n  },")
            near_of.setdefault(cid, []).append(lm["ko"])
    seen, uniq_links = set(), []
    for ln in link_lines:
        k = ln.split(":")[0]
        if k not in seen:
            seen.add(k)
            uniq_links.append(ln)
    OUT_TS.write_text(
        "// 자동 생성 — scripts/landmarks/fill-landmark-cctvs.py (나라별 대표 랜드마크 CCTV 채우기)\n"
        "// 직접 고치지 말고 world-landmarks.tsv 를 고친 뒤 스크립트를 다시 돌린다.\n"
        "import type { CCTVData } from '../providers/CCTVProvider';\n\n"
        "/** 새로 찾은 랜드마크 카메라 (유튜브 실시간·Windy) */\n"
        "export const LANDMARK_CCTVS: CCTVData[] = [\n" + "\n".join(cam_lines) + "\n];\n\n"
        "/** 기존 카메라 중 랜드마크를 비추는 것 → 명소 이름 */\n"
        "export const LANDMARK_OF: Record<string, string> = {\n" + "\n".join(uniq_links) + "\n};\n\n"
        "/** 바로 비추는 카메라가 없는 명소 → 15km 안 주변 카메라(여러 명소가 같은 카메라를 볼 수 있다) */\n"
        "export const NEAR_OF: Record<string, string[]> = {\n"
        + "\n".join(f"  {js(k)}: [{', '.join(js(n) for n in v)}]," for k, v in near_of.items()) + "\n};\n\n"
        "/** 나라별 대표 랜드마크 목록과 살아 있는 카메라 수 */\n"
        "/** at = 지도에 처음 들어온 시각(초) */\n"
        "export const WORLD_LANDMARKS: { cc: string; country: string; name: string; lat: number; lng: number; cams: number; at: number }[] = [\n"
        + "\n".join(names) + "\n];\n",
        encoding="utf-8",
    )
    print(f"→ {OUT_TS.relative_to(REPO)}: 새 카메라 {len(cam_lines)}대, 연결 {len(uniq_links)}대, 명소 {len(names)}곳")


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "--write-only":
        write_ts(load_landmarks(), json.loads(STATE.read_text()))
        sys.exit(0)
    sys.exit(main())
