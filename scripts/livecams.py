#!/usr/bin/env python3
"""전 세계 '지금 방송 중'인 라이브 카메라(YouTube 라이브) 수집 → 위치 특정 → GeoVision 카메라 DB.

왜: 외부 카메라 DB(extcams.json) 2.6만 대는 대부분 몇 분마다 바뀌는 정지 사진이다. 사용자는 '라이브만'을 원했다.
YouTube 에는 관광청·호텔·도시·개인이 일부러 공개한 24시간 라이브 카메라가 수만 개 있다 → 실시간 검색 필터로 모으고,
지금 방송 중 + 외부 재생 허용을 직접 확인한 것만 남긴다. (노출된 사설 IP 카메라 색인은 쓰지 않는다)

단계 (max 에서 실행, 모든 상태는 ~/.anima/state/geovision/live/ — 끊겨도 다음 실행이 이어서 함):
  search   : YouTube 검색(실시간 필터, yt-dlp) — 언어·종류·국가·도시 조합 검색어 → cand.json
  channels : 후보가 나온 채널의 '라이브' 탭에서 지금 방송 중인 것 전부 → cand.json
  probe    : 시청 페이지로 방송 중(isLive)·외부 재생 허용(playableInEmbed)·설명 확인 → probe.json
  llm      : 구독 LLM(hermes)이 진짜 고정 카메라인지 판정 + 지도 검색어(구체→넓게)·종류·국가 추출 → llm.json
  geo      : 지도 검색(Nominatim 우선, 안 되면 Photon)으로 좌표 — LLM 좌표는 쓰지 않는다 → loc.json
  build    : 라이브 확인 + 위치 확인된 것만 ../live_cams.json (서버 extcams 'livecams' 수집기가 읽음)
  refresh  : (cron 6시간) 채널 라이브 탭/개별 확인으로 다시 점검 — 끝난 방송은 같은 채널의 새 방송으로 교체, 없으면 뺌
  stats    : 현황
"""
from __future__ import annotations

import argparse
import json
import math
import os
import re
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from difflib import SequenceMatcher
from pathlib import Path

REPO = Path(os.environ.get("GV_REPO", Path(__file__).resolve().parent.parent))
GV = Path(os.environ.get("GV_STATE_DIR", Path.home() / ".anima/state/geovision"))
ST = GV / "live"
OUT = GV / "live_cams.json"
LLM_URL = os.environ.get("HERMES_LLM_URL", "http://localhost:3001/api/llm/complete")
YT_GAP = float(os.environ.get("GV_LIVE_YT_GAP", "1.2"))
GEO_UA = {"User-Agent": "GeoVision/1.0", "Accept-Language": "en"}
YT_UA = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    "Accept-Language": "en-US,en;q=0.8",
    "Cookie": "CONSENT=YES+1; SOCS=CAI",
}


def now() -> int:
    return int(time.time())


def load(name: str, default):
    p = ST / name
    try:
        return json.loads(p.read_text()) if p.exists() else default
    except json.JSONDecodeError:
        return default


_save_lock = threading.Lock()


def save(name: str, data, path: Path | None = None) -> None:
    with _save_lock:
        p = path or ST / name
        p.parent.mkdir(parents=True, exist_ok=True)
        tmp = p.with_suffix(p.suffix + ".tmp")
        tmp.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
        tmp.replace(p)


def log(*a) -> None:
    print(time.strftime("%H:%M:%S"), *a, flush=True)


# ── 거르기 ───────────────────────────────────────────────
CAM_WORD = re.compile(
    r"live ?cam|webcam|web cam|\bcam\b|\bcams\b|camera|cctv|skycam|surfcam|24/7|ライブカメラ|ライブ配信|カメラ|"
    r"实时|直播|即時影像|即時|監視器|攝影機|摄像|라이브캠|라이브 캠|실시간|ao vivo|en vivo|en direct|in diretta|canlı|kamera|"
    r"webkamera|веб|камера|онлайн|na żywo|trực tiếp|กล้อง|live view|livestream|live stream|\blive\b",
    re.I,
)
# 카메라 화면이 아닌 방송(뉴스·음악 전용·게임·순회 모음·걷기/운전 방송 등) — 판정은 LLM 이 다시 하지만 먼저 걸러 LLM 부담을 줄인다
HARD_BAD = re.compile(
    r"breaking news|newscast|news ?now|news live:|anchor|minecraft|\bgta\b|fortnite|roblox|gameplay|gaming|"
    r"karaoke|asmr|sermon|church service|worship|quran|prayer time|podcast|interview|trading|crypto|bitcoin|forex|"
    r"walking tour|walk tour|\bwalking\b|driving tour|\bdriving\b|dashcam|bike ride|\birl\b|"
    r"replay|highlights|timelapse|time-lapse|compilation|webcam tour|world cam tour|cams? around the world|random cams|"
    r"scanner|police radio|fire wire|dispatch|\bradio\b(?! city)|music video|full album|\bconcert\b|\bdj set\b|"
    r"current time|countdown|election|parliament|press conference|talk show|reaction|unboxing|"
    r"baby monitor|my room|bedroom|\bpets? cam\b|puppy|kitten|hamster",
    re.I,
)
# 음악·휴식 방송 표현 — 실제 카메라 화면 위에 음악을 깐 24시간 도시 전경(예: 'Downtown Chicago Live Stream | Relaxing music
# & City View')은 사용자가 원하는 것이므로, 카메라·장소 신호가 함께 있으면 남긴다(2026-12-13 사용자 정정). 신호가 없으면 뺀다.
SOFT_BAD = re.compile(
    # 방송사(ABC7·NHK·KBS 등)가 돌리는 24시간 고정 카메라는 포함, 뉴스 '프로그램'은 제외 (2026-12-13 사용자 정정)
    r"\bnews\b|뉴스|ニュース|新闻|新聞|noticias|notícias|nachrichten|screensaver|fireplace|sleep music|study music|white noise|rain sounds|nature sounds|ambience|ambiance|lofi girl|"
    r"lo-?fi hip ?hop|beats to (?:relax|study)|piano music|jazz music|meditation|healing music|aquarium screensaver",
    re.I,
)
PLACE_SIGNAL = re.compile(
    r"live ?cam|webcam|web cam|\bcam\b|camera|cctv|skycam|city ?view|skyline|downtown|street|\bview of\b|\bview\b|"
    r"ライブカメラ|カメラ|ライブ配信|실시간|라이브캠|直播|实时|即時|實景|实景|ao vivo|en vivo|en direct|in diretta|canlı|kamera|"
    r"beach|harbou?r|port\b|bay\b|river|bridge|tower|square|station|airport|city|town|night ?view|夜景|東京|tokyo|seoul|서울|한강",
    re.I,
)


def prefilter(title: str) -> bool:
    if not title or HARD_BAD.search(title):
        return False
    return not SOFT_BAD.search(title) or bool(PLACE_SIGNAL.search(title))


# ── YouTube 요청 (천천히, 막히면 쉼) ──────────────────────
class Throttled(Exception):
    pass


class Unknown(Exception):
    pass


_yt_lock = threading.Lock()
_yt_last = [0.0]


def yt_wait() -> None:
    with _yt_lock:
        w = YT_GAP - (time.time() - _yt_last[0])
        if w > 0:
            time.sleep(w)
        _yt_last[0] = time.time()


def yt_get(url: str) -> str:
    for attempt in range(2):
        yt_wait()
        try:
            r = urllib.request.urlopen(urllib.request.Request(url, headers=YT_UA), timeout=30)
            if "/sorry/" in r.geturl():
                raise Throttled()
            body = r.read().decode("utf-8", "replace")
            if "unusual traffic" in body[:20000]:
                raise Throttled()
            return body
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt == 0:
                time.sleep(60)
                continue
            if e.code == 429:
                raise Throttled() from e
            raise Unknown(f"http {e.code}") from e
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            raise Unknown(str(e)) from e
    raise Throttled()


def throttle_pause(where: str, n: list[int]) -> bool:
    """막히면 10분·20분·40분 쉬고 계속. 세 번 연속이면 이번 실행 종료(다음 실행이 이어감)."""
    n[0] += 1
    if n[0] > 3:
        log(f"[{where}] 계속 막힘 → 이번 실행 종료")
        return False
    w = 600 * 2 ** (n[0] - 1)
    log(f"[{where}] YouTube 요청 제한 — {w // 60}분 쉼 ({n[0]}/3)")
    time.sleep(w)
    return True


# ── 검색어 만들기 ─────────────────────────────────────────
TERMS_EN = ["live cam", "webcam live", "live camera 24/7"]
KINDS_EN = ["beach", "harbor", "port", "marina", "ski resort", "airport", "traffic", "city", "town square", "train station",
            "railway", "volcano", "wildlife", "bird nest", "eagle nest", "waterhole africa", "river", "lake", "mountain",
            "bridge", "pier", "surf", "zoo", "skyline", "canal", "ship", "cruise port", "weather", "snow", "boardwalk",
            "old town", "cathedral", "castle", "waterfall", "glacier", "northern lights", "island", "bay", "promenade",
            "intersection", "highway", "main street", "downtown", "village", "resort", "golf course", "ferry", "lighthouse"]
LOCAL_TERMS = {  # 언어별 '라이브 카메라' 표현 (국가 검색에 붙임)
    "ja": ["ライブカメラ", "ライブカメラ 海", "ライブカメラ 道路", "ライブカメラ 駅", "ライブカメラ 港", "ライブカメラ スキー場", "ライブカメラ 富士山",
           "ライブカメラ 川", "ライブカメラ 空港", "ライブカメラ 鉄道", "ライブカメラ 桜", "ライブカメラ 温泉"],
    "ko": ["실시간 라이브캠", "라이브캠", "실시간 CCTV", "실시간 해변", "실시간 바다", "실시간 스키장"],
    "zh": ["实时直播 摄像头", "直播 实景", "即時影像", "即時 直播 攝影機", "24小時 直播 景觀", "即時影像 直播", "實況 直播"],
    "es": ["cámara en vivo", "webcam en vivo", "en vivo playa", "en vivo puerto", "cámara tráfico en vivo", "en directo webcam", "cámara en directo"],
    "pt": ["câmera ao vivo", "ao vivo praia", "webcam ao vivo", "câmara em direto", "ao vivo 24 horas"],
    "fr": ["webcam en direct", "en direct plage", "webcam live station de ski", "caméra en direct", "webcam port en direct"],
    "it": ["webcam in diretta", "diretta live webcam", "webcam live spiaggia", "telecamera in diretta", "webcam porto live"],
    "de": ["live webcam", "webcam live stream", "webcam skigebiet live", "Livecam", "Panorama Webcam live", "Webcam Hafen live"],
    "nl": ["webcam live", "livecam haven"],
    "tr": ["canlı kamera", "canlı yayın kamera", "canlı mobese"],
    "pl": ["kamera na żywo", "kamera live"],
    "ru": ["веб камера онлайн", "камера онлайн трансляция"],
    "uk": ["веб камера онлайн", "камера наживо"],
    "cs": ["webkamera živě", "kamera živě"],
    "sv": ["webbkamera live"],
    "no": ["webkamera direkte"],
    "fi": ["web kamera live"],
    "el": ["κάμερα live", "webcam live"],
    "th": ["กล้องสด", "ไลฟ์สด กล้อง"],
    "vi": ["camera trực tiếp", "live cam"],
    "id": ["live cam", "cctv live"],
    "hu": ["élő webkamera"],
    "ro": ["camera live", "webcam live"],
    "hr": ["kamera uživo"],
    # 2026-12-13 확대 — 각국 현지어로 직접 검색 (사용자 지시 "각국 현지 인터넷을 직접 검색")
    "ar": ["بث مباشر كاميرا", "كاميرا مباشرة", "بث مباشر من"],
    "he": ["מצלמה חיה", "שידור חי מצלמה"],
    "fa": ["دوربین زنده", "پخش زنده دوربین"],
    "hi": ["लाइव कैमरा", "लाइव दर्शन"],
    "ms": ["kamera langsung", "siaran langsung kamera"],
    "tl": ["live cam", "live camera ngayon"],
    "bg": ["камера на живо", "уеб камера на живо"],
    "sr": ["kamera uživo", "камера уживо"],
    "sk": ["webkamera naživo", "kamera naživo"],
    "da": ["webcam live", "live kamera"],
    "is": ["vefmyndavél", "bein útsending"],
    "et": ["veebikaamera otse"],
    "lv": ["tiešraides kamera"],
    "lt": ["kamera tiesiogiai"],
    "sq": ["kamera live", "kamera drejtpërdrejt"],
    "ka": ["ლაივ კამერა", "ვებკამერა"],
    "hy": ["ուղիղ տեսախցիկ"],
    "az": ["canlı kamera"],
    "kk": ["тікелей эфир камера", "веб камера онлайн"],
    "sw": ["kamera mubashara"],
    "bn": ["লাইভ ক্যামেরা"],
    "ur": ["لائیو کیمرہ"],
    "mn": ["шууд камер"],
    "ne": ["लाइभ क्यामेरा"],
}
COUNTRY_LANG = {"JP": "ja", "KR": "ko", "CN": "zh", "TW": "zh", "HK": "zh", "ES": "es", "MX": "es", "AR": "es", "CL": "es",
                "CO": "es", "PE": "es", "UY": "es", "CR": "es", "PA": "es", "BR": "pt", "PT": "pt", "FR": "fr", "BE": "fr",
                "CH": "de", "IT": "it", "DE": "de", "AT": "de", "NL": "nl", "TR": "tr", "PL": "pl", "RU": "ru", "UA": "uk",
                "CZ": "cs", "SE": "sv", "NO": "no", "FI": "fi", "GR": "el", "TH": "th", "VN": "vi", "ID": "id", "HU": "hu",
                "RO": "ro", "HR": "hr", "SI": "hr", "DO": "es", "EC": "es", "VE": "es", "CU": "es", "BO": "es", "PY": "es",
                "SA": "ar", "AE": "ar", "EG": "ar", "MA": "ar", "JO": "ar", "QA": "ar", "KW": "ar", "OM": "ar", "BH": "ar", "LB": "ar",
                "TN": "ar", "DZ": "ar", "IQ": "ar", "IL": "he", "IR": "fa", "IN": "hi", "MY": "ms", "PH": "tl", "BG": "bg", "RS": "sr",
                "BA": "sr", "ME": "sr", "SK": "sk", "DK": "da", "IS": "is", "EE": "et", "LV": "lv", "LT": "lt", "AL": "sq", "XK": "sq",
                "GE": "ka", "AM": "hy", "AZ": "az", "KZ": "kk", "BY": "ru", "KE": "sw", "TZ": "sw", "BD": "bn", "PK": "ur", "MN": "mn",
                "NP": "ne", "LU": "fr", "MC": "fr", "SG": "zh", "MO": "zh", "GT": "es", "HN": "es", "SV": "es", "NI": "es"}
US_STATES = ["Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "Florida", "Georgia",
             "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland",
             "Massachusetts", "Michigan", "Minnesota", "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire",
             "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania",
             "Rhode Island", "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington",
             "West Virginia", "Wisconsin", "Wyoming", "Puerto Rico", "Outer Banks", "Cape Cod", "Florida Keys", "Lake Tahoe"]


def cities() -> list[dict]:
    """GeoNames cities15000 (인구 1.5만+ 도시 3.4만 곳) — 인구순."""
    out = []
    p = ST / "cities15000.txt"
    for line in p.read_text(encoding="utf-8").splitlines():
        f = line.split("\t")
        if len(f) < 15:
            continue
        alts = f[3].split(",") if f[3] else []
        out.append({"name": f[2] or f[1], "cc": f[8], "pop": int(f[14] or 0), "alts": alts, "fcode": f[7]})
    out.sort(key=lambda c: -c["pop"])
    return out


def country_names() -> dict[str, str]:
    p = ST / "countries.json"
    if p.exists():
        return json.loads(p.read_text())
    names = {}
    try:
        txt = urllib.request.urlopen(urllib.request.Request("https://download.geonames.org/export/dump/countryInfo.txt",
                                                            headers=GEO_UA), timeout=60).read().decode()
        for line in txt.splitlines():
            if line.startswith("#"):
                continue
            f = line.split("\t")
            if len(f) > 4:
                names[f[0]] = f[4]
    except Exception as e:
        log("국가 목록 실패", e)
    save("countries.json", names)
    return names


def local_name(c: dict, lang: str) -> str | None:
    rx = {"ja": r"[぀-ヿ一-鿿]", "zh": r"[一-鿿]", "ko": r"[가-힯]", "ru": r"[Ѐ-ӿ]",
          "uk": r"[Ѐ-ӿ]", "el": r"[Ͱ-Ͽ]", "th": r"[฀-๿]", "ar": r"[؀-ۿ]", "fa": r"[؀-ۿ]",
          "ur": r"[؀-ۿ]", "he": r"[֐-׿]", "hi": r"[ऀ-ॿ]", "ne": r"[ऀ-ॿ]", "bn": r"[ঀ-৿]", "ka": r"[Ⴀ-ჿ]", "hy": r"[԰-֏]",
          "bg": r"[Ѐ-ӿ]", "kk": r"[Ѐ-ӿ]", "mn": r"[Ѐ-ӿ]"}.get(lang)
    if not rx:
        return None
    for a in c["alts"]:
        if re.search(rx, a) and len(a) <= 12:
            if lang == "ja" and not re.search(r"[぀-ヿ]", a) and not a.endswith(("市", "町", "村")):
                continue
            return a
    return None


def build_queries() -> list[tuple[str, int]]:
    """(검색어, 최대 결과 수) — 수확이 많을 순서대로."""
    qs: list[tuple[str, int]] = []
    # 주력: '24/7 live city view' 계열 (사용자 팁 — 결과가 아주 많음). 'nf:' = 실시간 필터 없이 검색해 방송 중인 것만(제목에만 라이브 표시된 것 포함)
    for t in ["24/7 live city view", "24/7 live view", "24/7 live stream city", "24/7 live cam", "live city view 4K", "24/7 live skyline",
              "24/7 live street view", "24/7 live beach view", "24/7 live harbor view", "24時間 ライブ 街", "24小时 直播 城市", "24시간 라이브 도시"]:
        qs.append((t, 600))
        qs.append(("nf:" + t, 300))
    for t in TERMS_EN + ["live webcam", "live cam 4k", "24/7 live cam", "live stream camera", "cctv live", "skycam live"]:
        qs.append((t, 300))
    # 음악 + 실제 도시 전경 24시간 방송 (2026-12-13 사용자 지정 장르) — 장르 검색어와 대표 채널 이름
    for t in ["24/7 live stream city view relaxing music", "downtown live stream music", "city view lofi live camera",
              "skyline live 24/7 music", "city view live jazz", "live cam jazz", "night city view live music", "city live stream chill music",
              "東京 ライブカメラ BGM", "ライブカメラ 作業用 BGM", "ライブカメラ lofi", "夜景 ライブカメラ BGM", "实时 城市 直播 音乐", "城市夜景 直播 音乐",
              "실시간 도시 뷰 로파이", "실시간 한강 라이브", "서울 실시간 라이브 음악", "city view live 4k music", "harbor view live music",
              "ChicagoLoopLive", "Tokyo Views LIVE", "ODAIBA TOKYO LIVE", "Hokkaido Kurashi no Yomimono", "Seoul Vibes live",
              "RIVERWORKER live", "湾岸Go ライブ", "DDP Live Seoul", "Watchers Club live",
              # 한국식 (KT GiGAeyes 등 — 제목에 정확한 지점명이 들어 있음, 2026-12-13 사용자 지정)
              "실시간 해변 live cam", "강원도 실시간", "강릉 실시간 바다", "속초 실시간 바다", "양양 실시간 바다", "동해 실시간 바다",
              "제주 실시간 캠", "제주 실시간 바다", "부산 해운대 실시간", "부산 실시간 바다", "일출 실시간", "스키장 실시간",
              "실시간 날씨 캠", "실시간 바다", "실시간 계곡", "실시간 산 정상", "실시간 항구", "여수 실시간", "통영 실시간", "포항 실시간",
              "울릉도 실시간", "GiGAeyes Live", "실시간 도로 cctv", "실시간 서울 야경",
              # '키워드 없는' 개인 창가 카메라 — 제목이 'Hudson River from 17th Street, New York' 처럼 장소만 말함 (사용자 지정 예시)
              "river from street", "view from my window live", "view from apartment live", "harbor from", "bridge from street live",
              "view of the river live", "view of the bay live", "view of the harbor live", "view of the city live", "skyline from",
              "river view live", "harbour view live", "lake view live", "mountain view live", "ocean view live", "street view live",
              "window view live 24/7", "balcony view live", "rooftop view live", "from my balcony live",
              # 방송사·신문사 고정 카메라 (예: ABC7 'Bay Bridge Live Camera | 24/7 Stream')
              "live camera 24/7 stream abc7", "live camera 24/7 stream nbc", "live camera 24/7 stream cbs", "fox live camera 24/7",
              "tower cam live", "skyline cam live news", "ktla live camera", "wgn live camera", "station tower camera live",
              "ライブカメラ ニュース", "NHK ライブカメラ", "FNN ライブカメラ", "TBS ライブカメラ", "日テレ ライブカメラ", "ANN ライブカメラ",
              "KBS 실시간 카메라", "YTN 실시간 카메라", "뉴스 실시간 카메라", "live cam news 24/7 city", "weather cam live station",
              # 항구·크루즈 (예: @VancouverCityViews 'Cruise Ship LiveStream 24/7')
              "cruise ship live cam", "port live 24/7", "harbour cam live", "ship spotting live", "cruise terminal live cam",
              "container port live cam", "ferry terminal live cam", "canal ship live cam"] + [
              f"{c} port live cam" for c in ("Vancouver", "Miami", "Seattle", "Southampton", "Barcelona", "Singapore", "Sydney", "Hamburg",
                                             "Rotterdam", "Busan", "Yokohama", "Fort Lauderdale", "Port Canaveral", "Galveston", "Copenhagen",
                                             "Kiel", "Genoa", "Marseille", "Piraeus", "Istanbul Bosphorus", "Antwerp", "Le Havre", "Lisbon",
                                             "Valletta", "Dubrovnik", "Juneau", "Ketchikan", "Halifax", "New York", "Los Angeles", "Kobe",
                                             "Hong Kong", "Auckland", "Cape Town", "Gibraltar", "Panama Canal", "Suez Canal", "Kiel Canal")]:
        qs.append((t, 200))
    for k in KINDS_EN:
        qs.append((f"{k} live cam", 200))
        qs.append((f"{k} webcam live", 100))
    for lang, terms in LOCAL_TERMS.items():
        for t in terms:
            qs.append((t, 200))
    names = country_names()
    cs = cities()
    by_cc: dict[str, int] = {}
    for c in cs:
        by_cc[c["cc"]] = by_cc.get(c["cc"], 0) + c["pop"]
    countries = sorted(by_cc, key=lambda cc: -by_cc[cc])
    for cc in countries:
        n = names.get(cc)
        if not n:
            continue
        qs.append((f"{n} live cam", 150))
        qs.append((f"{n} webcam", 100))
        lang = COUNTRY_LANG.get(cc)
        if lang:
            for t in LOCAL_TERMS[lang][:2]:
                qs.append((f"{n} {t}", 80))
    for s in US_STATES:
        qs.append((f"{s} live cam", 150))
        for k in ("beach", "traffic", "ski", "harbor", "lake", "downtown"):
            qs.append((f"{s} {k} live cam", 60))
    for cc in countries[:40]:
        n = names.get(cc)
        if not n:
            continue
        for k in ("beach", "city", "harbor", "ski", "traffic", "mountain", "airport", "wildlife"):
            qs.append((f"{n} {k} live cam", 60))
    for c in cs[:500]:
        qs.append((f"24/7 live city view {c['name']}", 60))
        qs.append((f"24/7 live {c['name']}", 60))
    for c in cs[:1500]:
        qs.append((f"{c['name']} live cam", 60))
        if c["cc"] == "US" and c["pop"] > 300_000:
            qs.append((f"{c['name']} live camera 24/7 stream", 40))
        if c["pop"] > 2_500_000:
            qs.append((f"view of {c['name']} live", 40))
        if c["pop"] > 1_500_000:
            qs.append((f"{c['name']} city view live stream music", 40))
        lang = COUNTRY_LANG.get(c["cc"])
        ln = local_name(c, lang) if lang else None
        if ln and lang:
            qs.append((f"{ln} {LOCAL_TERMS[lang][0]}", 60))
    # 2026-12-13 3배 확대: 도시 이름(현지 표기, 없으면 영문) + 그 나라 말 '라이브 카메라' 표현 — 현지 채널은 영어 제목을 안 쓴다
    for c in cs[:4000]:
        lang = COUNTRY_LANG.get(c["cc"])
        if not lang:
            continue
        nm = local_name(c, lang) or c["name"]
        for t in LOCAL_TERMS[lang][:2]:
            qs.append((f"{nm} {t}", 50))
    for cc in countries:
        lang = COUNTRY_LANG.get(cc)
        n = names.get(cc)
        if lang and n:
            for t in LOCAL_TERMS[lang][2:]:
                qs.append((f"{n} {t}", 80))
    seen, out = set(), []
    for q, n in qs:
        if q.lower() not in seen:
            seen.add(q.lower())
            out.append((q, n))
    return out


def ytdlp_search(q: str, n: int) -> list[dict]:
    nofilter = q.startswith("nf:")
    q = q[3:] if nofilter else q
    url = "https://www.youtube.com/results?" + urllib.parse.urlencode({"search_query": q, **({} if nofilter else {"sp": "EgJAAQ=="})})
    yt_wait()
    p = subprocess.run([sys.executable, "-m", "yt_dlp", "--no-update", "--flat-playlist", "-J", "--playlist-end", str(n), url],
                       capture_output=True, text=True, timeout=180)
    if p.returncode != 0:
        err = p.stderr[-400:]
        if re.search(r"429|Sign in to confirm|not a bot|Too Many Requests", err):
            raise Throttled()
        raise Unknown(err.strip().splitlines()[-1] if err.strip() else f"rc={p.returncode}")
    d = json.loads(p.stdout)
    ok = ("is_live",) if nofilter else (None, "is_live")
    return [e for e in d.get("entries") or [] if e.get("id") and e.get("live_status") in ok]


def existing_ids() -> set[str]:
    """이미 GeoVision 에 있는 유튜브 영상(명소·공개 CCTV·EarthCam 색인) — 중복 제외용."""
    ids: set[str] = set()
    for p in list((REPO / "src/data").glob("*.ts")) + [REPO / "src/providers/CCTVProvider.ts"]:
        ids.update(re.findall(r"youtube(?:-nocookie)?\.com/embed/([A-Za-z0-9_-]{11})", p.read_text(encoding="utf-8", errors="replace")))
    for name, key in (("cctv_status.json", "cameras"), ("landmark_fill.json", None)):
        p = GV / name
        if p.exists():
            ids.update(re.findall(r'"(?:useId|vid|videoId)":\s*"([A-Za-z0-9_-]{11})"', p.read_text()))
    p = GV / "earthcam_dir.json"
    if p.exists():
        ids.update(re.findall(r"embed/([A-Za-z0-9_-]{11})", p.read_text()))
    return ids


def cmd_search(args) -> int:
    cand = load("cand.json", {})
    done = load("queries.json", {})
    qs = build_queries()
    log(f"[search] 검색어 {len(qs)}개 · 완료 {sum(1 for q, _ in qs if q in done)} · 후보 {len(cand)}")
    t0, thr = time.time(), [0]
    i = 0
    while i < len(qs):
        q, n = qs[i]
        fresh = q in done and (not args.stale_days or now() - done[q].get("at", 0) < args.stale_days * 86400)
        if fresh or (args.max_min and time.time() - t0 > args.max_min * 60):
            i += 1
            continue
        try:
            ents = ytdlp_search(q, n)
            thr[0] = 0
        except Throttled:
            if not throttle_pause("search", thr):
                break
            continue
        except Exception as e:
            log(f"[search] 실패 {q}: {e}")
            done[q] = {"at": now(), "err": str(e)[:120]}
            i += 1
            continue
        new = 0
        for e in ents:
            vid = e["id"]
            if vid in cand:
                cand[vid].setdefault("qs", [])
                if len(cand[vid]["qs"]) < 3 and q not in cand[vid]["qs"]:
                    cand[vid]["qs"].append(q)
                continue
            cand[vid] = {"t": (e.get("title") or "")[:200], "ch": e.get("channel") or e.get("uploader") or "",
                         "cid": e.get("channel_id") or "", "d": (e.get("description") or "")[:300],
                         "v": e.get("concurrent_view_count"), "qs": [q], "at": now(), "via": "search"}
            new += 1
        done[q] = {"at": now(), "n": len(ents), "new": new}
        i += 1
        if i % 10 == 0:
            save("cand.json", cand)
            save("queries.json", done)
            log(f"[search] {i}/{len(qs)} 후보 {len(cand)} (방금 '{q}' {len(ents)}건 새 {new})")
    save("cand.json", cand)
    save("queries.json", done)
    log(f"[search] 끝 · 후보 {len(cand)}")
    return 0


# 여러 지점을 돌리는 대표 채널 — 검색 결과와 무관하게 먼저 라이브 탭 전체를 받는다 (사용자 지정 예시 포함)
SEED_CHANNELS = ["@ChicagoLoopLive", "@GiGAeyesLiveTV", "@Tokyo_Views", "@SkylineWebcams", "@EarthCam", "@webcamsdeitalia",
                 "@LiveCamsPro", "@SeoulVibes", "@ddplive", "@WatchersClub", "@RIVERWORKER", "@HokkaidoKurashi", "@craignm", "@VancouverCityViews", "@abc7news"]


def channel_lives(cid: str) -> list[tuple[str, str]]:
    base = f"https://www.youtube.com/{cid}" if cid.startswith("@") else f"https://www.youtube.com/channel/{cid}"
    h = yt_get(f"{base}/streams?hl=en")
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", h)
    if not m:
        raise Unknown("no initial data")
    out: list[tuple[str, str]] = []

    def walk(o):
        if isinstance(o, dict):
            lv = o.get("lockupViewModel")
            if lv and lv.get("contentId") and "THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE" in json.dumps(lv.get("contentImage", {})):
                t = (((lv.get("metadata") or {}).get("lockupMetadataViewModel") or {}).get("title") or {}).get("content", "")
                out.append((lv["contentId"], t))
            vr = o.get("videoRenderer")
            if vr and "BADGE_STYLE_TYPE_LIVE_NOW" in json.dumps(vr.get("badges", [])):
                out.append((vr["videoId"], "".join(r.get("text", "") for r in vr.get("title", {}).get("runs", []))))
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    walk(json.loads(m.group(1)))
    return list(dict(out).items())


def cmd_channels(args) -> int:
    """후보 채널의 '라이브' 탭 — 카메라를 여러 대 돌리는 채널(SkylineWebcams·관광청 등)은 검색보다 여기서 대부분 나온다."""
    cand = load("cand.json", {})
    chs = load("channels.json", {})
    count: dict[str, int] = {}
    names: dict[str, str] = {}
    for c in cand.values():
        if c.get("cid") and prefilter(c["t"]):
            count[c["cid"]] = count.get(c["cid"], 0) + 1
            names[c["cid"]] = c.get("ch", "")
    stale = lambda k: k not in chs or (args.stale_days and now() - chs[k].get("at", 0) > args.stale_days * 86400)
    todo = [h for h in SEED_CHANNELS if stale(h)] + sorted((cid for cid in count if stale(cid)), key=lambda x: -count[x])
    log(f"[channels] 채널 {len(count)} · 남은 {len(todo)} · 후보 {len(cand)}")
    t0, thr = time.time(), [0]
    i = 0
    while i < len(todo):
        if args.max_min and time.time() - t0 > args.max_min * 60:
            break
        cid = todo[i]
        try:
            lives = channel_lives(cid)
            thr[0] = 0
        except Throttled:
            if not throttle_pause("channels", thr):
                break
            continue
        except Exception as e:
            chs[cid] = {"at": now(), "err": str(e)[:100]}
            i += 1
            continue
        new = 0
        for vid, t in lives:
            if vid not in cand:
                cand[vid] = {"t": t[:200], "ch": names.get(cid, ""), "cid": cid, "d": "", "v": None, "qs": [], "at": now(),
                             "via": "channel"}
                new += 1
        chs[cid] = {"at": now(), "n": len(lives), "new": new}
        i += 1
        if i % 20 == 0:
            save("cand.json", cand)
            save("channels.json", chs)
            log(f"[channels] {i}/{len(todo)} 후보 {len(cand)}")
    save("cand.json", cand)
    save("channels.json", chs)
    log(f"[channels] 끝 · 후보 {len(cand)}")
    return 0


# ── 방송 확인 ─────────────────────────────────────────────
def _js_str(h: str, key: str, maxlen: int) -> str:
    m = re.search(r'"' + key + r'":"((?:[^"\\]|\\.)*)"', h)
    if not m:
        return ""
    try:
        return json.loads('"' + m.group(1) + '"')[:maxlen]
    except Exception:
        return m.group(1)[:maxlen]


def probe(vid: str) -> dict:
    h = yt_get(f"https://www.youtube.com/watch?v={vid}&hl=en")
    i = h.find('"playabilityStatus":{')
    if i < 0:
        raise Unknown("no player")
    ps = h[i:i + 1500]
    st = re.search(r'"status":"([A-Z_]+)"', ps)
    vd = h.find('"videoDetails":{')
    vdt = h[vd:vd + 40000] if vd >= 0 else ""
    viewers = None
    vm = re.search(r'"text":"([\d,]+)"\},\{"text":" watching(?: now)?"', h)
    if vm:
        viewers = int(vm.group(1).replace(",", ""))
    ch = re.search(r'"channelId":"(UC[A-Za-z0-9_-]{22})"', vdt or h)
    # 옆 추천 목록에서 지금 방송 중(LIVE 배지)인 영상 — 눈덩이 수집
    rel = []
    for m in re.finditer(r'"badgeStyle":"THUMBNAIL_OVERLAY_BADGE_STYLE_LIVE","animationActivationTargetId":"([A-Za-z0-9_-]{11})"', h):
        t = re.search(r'"lockupMetadataViewModel":\{"title":\{"content":"((?:[^"\\]|\\.){0,200})"', h[m.end(): m.end() + 8000])
        if m.group(1) != vid:
            rel.append((m.group(1), t.group(1) if t else ""))
    return {
        "rel": list(dict(rel).items())[:20],
        "status": st.group(1) if st else "NO_PLAYER",
        "isLive": '"isLive":true' in h,
        "embed": '"playableInEmbed":true' in ps,
        "t": _js_str(vdt, "title", 200),
        "ch": _js_str(vdt, "author", 120),
        "cid": ch.group(1) if ch else "",
        "desc": _js_str(vdt, "shortDescription", 1200),
        "v": viewers,
        "at": now(),
    }


def cmd_probe(args) -> int:
    cand = load("cand.json", {})
    pr = load("probe.json", {})
    have = existing_ids()
    todo = [v for v, c in cand.items() if v not in pr and v not in have and prefilter(c["t"])]
    log(f"[probe] 후보 {len(cand)} · 기존과 겹침 {sum(1 for v in cand if v in have)} · 남은 {len(todo)}")
    t0, thr, i = time.time(), [0], 0
    lock = threading.Lock()

    def one(vid):
        try:
            return vid, probe(vid), None
        except Exception as e:
            return vid, None, e

    added = [0]
    W = int(os.environ.get("GV_LIVE_PROBE_WORKERS", "2"))
    with ThreadPoolExecutor(W) as ex:
        while i < len(todo):
            if args.max_min and time.time() - t0 > args.max_min * 60:
                break
            chunk = todo[i:i + W * 10]
            throttled = False
            for vid, r, e in ex.map(one, chunk):
                if isinstance(e, Throttled):
                    throttled = True
                    continue
                with lock:
                    if r:
                        for rv, rt in r.pop("rel", []):
                            if rv not in cand:
                                cand[rv] = {"t": rt, "ch": "", "cid": "", "d": "", "v": None, "qs": [], "at": now(), "via": "related"}
                                added[0] += 1
                    pr[vid] = r if r else {"status": "UNKNOWN", "err": str(e)[:80], "at": now()}
            if throttled:
                for vid in chunk:
                    if pr.get(vid, {}).get("status") == "UNKNOWN":
                        pr.pop(vid, None)
                save("probe.json", pr)
                if not throttle_pause("probe", thr):
                    break
                continue
            thr[0] = 0
            i += len(chunk)
            save("probe.json", pr)
            if added[0]:
                save("cand.json", cand)
            if (i // len(chunk)) % 5 == 0:
                ok = sum(1 for r in pr.values() if r.get("isLive") and r.get("embed"))
                log(f"[probe] {i}/{len(todo)} · 라이브+재생허용 누적 {ok}")
    save("probe.json", pr)
    save("cand.json", cand)
    log(f"[probe] 끝 · 추천 목록에서 새 후보 {added[0]}")
    return 0


# ── LLM 판정 + 지도 검색어 ────────────────────────────────
LLM_SYSTEM = "You identify live webcams and where they point. Output only a JSON array. Never invent places; if unknown say so."
LLM_PROMPT = """Below are YouTube live streams. For each, decide whether it is a REAL CAMERA showing a real place live right now
(fixed or PTZ webcam, traffic cam, beach/harbor/ski/wildlife/nest cam, city view, railway cam). IMPORTANT: 24/7 streams of a real
city/skyline/street/harbor view WITH background music (relaxing, lofi, jazz, BGM, 作業用, 로파이) ARE cameras -> cam=true, kind="city_music"
(e.g. "24/7 Downtown Chicago Live Stream | Relaxing music & City View"). A fixed 24/7 camera run by a TV station or newspaper (ABC7/NBC/CBS/FOX affiliates, KTLA, WGN, NHK, FNN, KBS, YTN...)
IS a camera (e.g. "San Francisco-Oakland Bay Bridge Live Camera | 24/7 Stream" by ABC7 News). NOT a camera: music-only/lofi with an
anime/drawn illustration or no real place, news PROGRAMS (anchors, newscasts, press conferences), games,
radio/scanners, walking/driving/IRL streams, webcam-tour compilations, screensavers, studio shows, religious services,
relaxing loops of an ocean/fireplace without a real location, multi-city mosaic tours.

For each item output:
{"id": "...",
 "cam": true|false,
 "kind": "city_music|traffic|city|street|beach|harbor|ski|mountain|wildlife|nest|airport|railway|river|lake|landmark|volcano|weather|construction|other",
 "lang": "ISO 639-1 of the title text",
 "places": ["map search queries, MOST SPECIFIC FIRST, then broader. Use the most specific place phrase from title/description/channel
             (landmark, beach, harbor, ski resort, street/intersection, building, village) + city/region + country, e.g.
             'Odaiba Seaside Park, Minato, Tokyo, Japan'. If the title uses local script (Japanese/Korean/Chinese/...), ALSO add a
             local-script variant like 'お台場海浜公園 東京' / '강문해변 강릉'. If the title is "X from Y" (e.g. "Hudson River from 17th Street,
             New York"), the CAMERA is at Y: put 'Y, City, Country' FIRST (e.g. 'West 17th Street, Manhattan, New York, USA'), never X alone.
             End with 'City, Country'. Max 5. Empty if nothing identifiable."],
 "from": "title|description|channel" (where the place came from),
 "city": "city/town/village in English or ''", "region": "state/province or ''", "country": "ISO2 or ''"}

Items:
"""


def _llm_batch(batch: list[dict], slot: int) -> list[dict]:
    lines = [json.dumps(b, ensure_ascii=False) for b in batch]
    for attempt in range(3):
        try:
            req = urllib.request.Request(LLM_URL, headers={"Content-Type": "application/json"}, data=json.dumps(
                {"prompt": LLM_PROMPT + "\n".join(lines), "system": LLM_SYSTEM, "timeout": 300,
                 "session_key": f"geovision-live-{slot}", "fresh_context": True}).encode())
            with urllib.request.urlopen(req, timeout=360) as r:
                text = str(json.loads(r.read().decode()).get("text", ""))
            arr = json.loads(text[text.index("["): text.rindex("]") + 1])
            ids = {b["id"] for b in batch}
            return [x for x in arr if isinstance(x, dict) and x.get("id") in ids]
        except Exception as e:
            log(f"[llm] 묶음 실패 {attempt + 1}/3: {str(e)[:120]}")
            time.sleep(20)
    return []


def llm_input(vid: str, c: dict, p: dict) -> dict:
    return {"id": vid, "title": p.get("t") or c.get("t"), "channel": p.get("ch") or c.get("ch"),
            "desc": re.sub(r"\s+", " ", (p.get("desc") or c.get("d") or ""))[:450], "found_by": (c.get("qs") or [""])[0]}


def cmd_llm(args) -> int:
    res = load("llm.json", {})
    B, W = int(os.environ.get("GV_LIVE_LLM_BATCH", "30")), int(os.environ.get("GV_LIVE_LLM_WORKERS", "3"))
    t0 = time.time()
    while True:
        cand, pr = load("cand.json", {}), load("probe.json", {})
        todo = [v for v, p in pr.items() if p.get("isLive") and p.get("embed") and v not in res]
        if not todo:
            if args.follow and time.time() - t0 < (args.max_min or 600) * 60:
                time.sleep(120)
                continue
            break
        if args.max_min and time.time() - t0 > args.max_min * 60:
            break
        todo = todo[:B * W * 4]
        batches = [[llm_input(v, cand.get(v, {}), pr[v]) for v in todo[k:k + B]] for k in range(0, len(todo), B)]
        with ThreadPoolExecutor(W) as ex:
            for rows in ex.map(lambda ib: _llm_batch(ib[1], ib[0] % W), enumerate(batches)):
                for r in rows:
                    res[r["id"]] = {k: r.get(k) for k in ("cam", "kind", "lang", "places", "from", "city", "region", "country")}
                    res[r["id"]]["at"] = now()
                save("llm.json", res)
        log(f"[llm] 판정 {len(res)} (카메라 {sum(1 for r in res.values() if r.get('cam'))})")
    return 0


# ── 지도 검색 ─────────────────────────────────────────────
_geo_lock = threading.Lock()
_geo_last = {"nom": 0.0, "photon": 0.0}


def _geo_wait(which: str, gap: float) -> None:
    with _geo_lock:
        w = gap - (time.time() - _geo_last[which])
        if w > 0:
            time.sleep(w)
        _geo_last[which] = time.time()


def _http_json(url: str, timeout: int = 30):
    with urllib.request.urlopen(urllib.request.Request(url, headers=GEO_UA), timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8", "replace"))


GEO_CACHE: dict = {}
# 속령은 OSM 에서 본국 코드로 나오는 경우가 많다(미국령 버진아일랜드 → us, 퀴라소·신트마르턴 → nl) → 둘 다 허용
PARENT_CC = {**dict.fromkeys(["VI", "PR", "GU", "AS", "MP", "UM"], "US"), **dict.fromkeys(["CW", "SX", "AW", "BQ"], "NL"),
             **dict.fromkeys(["GP", "MQ", "RE", "YT", "GF", "PF", "NC", "BL", "MF", "PM", "WF"], "FR"),
             **dict.fromkeys(["GI", "BM", "KY", "VG", "TC", "AI", "MS", "FK", "GG", "JE", "IM"], "GB"),
             **dict.fromkeys(["FO", "GL"], "DK"), "AX": "FI", "HK": "CN", "MO": "CN", "SJ": "NO"}


def cc_set(cc: str) -> set[str]:
    cc = cc.upper()
    return {c for c in (cc, PARENT_CC.get(cc)) if c}


def nominatim(q: str, cc: str) -> list[dict] | None:
    key = f"nom|{q}|{cc}" if cc.upper() not in PARENT_CC else f"nom|{q}|{cc}+"
    if key in GEO_CACHE:
        return GEO_CACHE[key]
    _geo_wait("nom", 1.1)  # Nominatim 이용 정책: 초당 1회
    params = {"format": "jsonv2", "limit": 5, "addressdetails": 1, "q": q, "accept-language": "en"}
    if cc:
        params["countrycodes"] = ",".join(sorted(c.lower() for c in cc_set(cc)))
    try:
        arr = _http_json("https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(params))
    except Exception as e:
        log(f"[geo] nominatim 오류 {q}: {e}")
        return None
    hits = [{"lat": float(r["lat"]), "lng": float(r["lon"]), "name": r.get("display_name", "")[:160], "cls": r.get("category") or r.get("class"),
             "type": r.get("type"), "atype": r.get("addresstype"), "rank": r.get("place_rank"),
             "cc": (r.get("address") or {}).get("country_code", "").upper(),
             "city": next(((r.get("address") or {}).get(k) for k in ("city", "town", "village", "municipality", "county") if (r.get("address") or {}).get(k)), "")}
            for r in arr]
    GEO_CACHE[key] = hits
    return hits


def photon(q: str, cc: str) -> list[dict] | None:
    key = f"photon|{q}|{cc}" if cc.upper() not in PARENT_CC else f"photon|{q}|{cc}+"
    if key in GEO_CACHE:
        return GEO_CACHE[key]
    _geo_wait("photon", 1.0)
    try:
        d = _http_json("https://photon.komoot.io/api/?" + urllib.parse.urlencode({"q": q, "limit": 5}))
    except Exception as e:
        log(f"[geo] photon 오류 {q}: {e}")
        return None
    hits = []
    for f in d.get("features") or []:
        p, (lng, lat) = f.get("properties") or {}, f["geometry"]["coordinates"]
        ptype = p.get("type")
        rank = {"house": 30, "street": 26, "locality": 22, "district": 20, "city": 16, "county": 12, "state": 8, "country": 4}.get(ptype, 28)
        hits.append({"lat": float(lat), "lng": float(lng), "name": ", ".join(str(p[k]) for k in ("name", "city", "state", "country") if p.get(k))[:160],
                     "cls": p.get("osm_key"), "type": p.get("osm_value"), "atype": ptype, "rank": rank,
                     "ctx": " ".join(str(p.get(k) or "") for k in ("city", "locality", "district", "county", "state")).lower(),
                     "cc": (p.get("countrycode") or "").upper(), "city": p.get("city") or p.get("locality") or p.get("name") if ptype == "city" else p.get("city", "")})
    if cc:
        hits = [h for h in hits if h["cc"] in cc_set(cc)]
    GEO_CACHE[key] = hits
    return hits


KIND_MATCH = {
    "beach": {"beach", "coastline", "bay"}, "harbor": {"harbour", "marina", "port", "pier", "ferry_terminal", "bay", "dock"},
    "ski": {"winter_sports", "ski", "piste", "resort", "peak", "aerialway"}, "airport": {"aerodrome", "airport", "terminal"},
    "railway": {"station", "rail", "halt", "railway"}, "traffic": {"motorway", "trunk", "primary", "secondary", "junction", "road"},
    "mountain": {"peak", "volcano", "mountain_range", "ridge"}, "volcano": {"volcano", "peak"}, "lake": {"water", "lake"},
    "river": {"river", "water", "bridge"}, "landmark": {"attraction", "monument", "castle", "cathedral", "viewpoint", "tower", "square"},
}
POI_CLS = {"tourism", "historic", "amenity", "aeroway", "leisure", "natural", "man_made", "building", "waterway", "railway",
           "harbour", "bridge", "shop", "office", "aerialway"}


def precision(h: dict) -> str:
    rank = int(h.get("rank") or 0)
    if h.get("atype") in ("country",) or rank <= 4:
        return "country"
    if rank <= 12:
        return "region"
    if rank >= 26 and h.get("cls") == "highway":
        return "street"
    if h.get("cls") in POI_CLS and rank >= 18 or rank >= 28:
        return "exact"
    if rank >= 26:
        return "street"
    return "city"


PREC_ORDER = {"exact": 0, "street": 1, "city": 2, "region": 3, "country": 4}


STREET_WORD = re.compile(r"\b(street|st\.?|road|rd|avenue|ave|boulevard|blvd|highway|hwy|route|lane|drive|way|interstate|i-\d+|"
                         r"calle|rua|via|strasse|straße|rue|ulica|caddesi)\b|거리|로\b|길\b|通り|街道|路|道路|国道|高速", re.I)


def pick(hits: list[dict], kind: str, cc: str, q: str = "") -> dict | None:
    if not hits:
        return None
    # 'Maunakea' 가 호놀룰루의 'Maunakea Street' 로 잡히는 식의 오인 방지 — 거리·교통 카메라가 아니고 검색어에 도로 단어도 없으면 도로 결과는 버린다
    if kind not in ("traffic", "street") and not STREET_WORD.search(q):
        hits = [h for h in hits if h.get("cls") != "highway" and h.get("atype") != "street" and h.get("type") not in ("residential", "primary", "secondary", "tertiary", "motorway", "trunk")]
        if not hits:
            return None
    if cc:
        hits = [h for h in hits if not h["cc"] or h["cc"] in cc_set(cc)]
    if not hits:
        return None
    want = KIND_MATCH.get(kind, set())
    for h in hits:
        if want and (h.get("type") in want or h.get("atype") in want):
            return h
    return hits[0]


def photon_ok(h: dict, q: str) -> bool:
    """Photon 은 느슨하게 맞춘다(일부 단어만 같아도 나옴) → 검색어의 앞부분(장소 이름)과 뒷부분(도시·지역) 단어가 결과에 다 있어야 채택."""
    parts = [x.strip().lower() for x in q.split(",") if x.strip()]
    if len(parts) <= 1:
        return True
    words = lambda s: {w for w in re.findall(r"\w{3,}", s)}
    name, ctx = h["name"].lower(), h.get("ctx", "") + " " + h["name"].lower()
    if not (words(parts[0]) & words(name)) and parts[0] not in name:
        return False
    rest = [p for p in parts[1:-1]] if len(parts) > 2 else parts[1:]
    return not rest or any(words(p) & words(ctx) for p in rest)


def locate(vid: str, r: dict) -> dict:
    """구체 → 넓은 순서로 지도 검색(Nominatim, 안 되면 Photon). 도시 수준 이상 첫 적중을 채택(국가 일치 확인).
    LLM 이 추정한 좌표는 쓰지 않는다 — 지도에서 찾은 좌표만."""
    cc = (r.get("country") or "").upper()[:2]
    kind = r.get("kind") or "other"
    places = [p for p in (r.get("places") or []) if isinstance(p, str) and p.strip()][:5]
    extra = [", ".join(x for x in (r.get("city") or "", r.get("region") or "") if x), r.get("region") or ""]
    best = None
    for q in list(dict.fromkeys(p for p in places + extra if p)):
        for geocoder, fn in (("nominatim", nominatim), ("photon", photon)):
            hits = fn(q, cc)
            if hits is None:
                return {"retry": True}
            if geocoder == "photon":
                hits = [h for h in hits if photon_ok(h, q)]
            h = pick(hits, kind, cc, q)
            if not h:
                continue
            prec = precision(h)
            hit = {"lat": round(h["lat"], 6), "lng": round(h["lng"], 6), "precision": prec, "locSource": "map_search",
                   "locQuery": q, "locGeocoder": geocoder, "osmName": h["name"], "city": h.get("city") or r.get("city") or "",
                   "country": cc or h.get("cc")}
            if best is None or PREC_ORDER[prec] < PREC_ORDER[best["precision"]]:
                best = hit
            break
        if best and best["precision"] in ("exact", "street", "city"):
            break
    return best or {"precision": "unlocated", "country": cc, "city": r.get("city") or ""}


def cmd_geo(args) -> int:
    global GEO_CACHE
    GEO_CACHE = load("geo_cache.json", {})
    loc = load("loc.json", {})
    t0, n = time.time(), 0
    while True:
        llm = load("llm.json", {})
        todo = [v for v, r in llm.items() if r.get("cam") and v not in loc]
        if not todo:
            if args.follow and time.time() - t0 < (args.max_min or 600) * 60:
                time.sleep(120)
                continue
            break
        for vid in todo:
            if args.max_min and time.time() - t0 > args.max_min * 60:
                break
            res = locate(vid, llm[vid])
            if res.get("retry"):
                time.sleep(30)
                continue
            res["at"] = now()
            loc[vid] = res
            n += 1
            if n % 25 == 0:
                save("loc.json", loc)
                save("geo_cache.json", GEO_CACHE)
                from collections import Counter
                log(f"[geo] {len(loc)} · {dict(Counter(x['precision'] for x in loc.values()))}")
        save("loc.json", loc)
        save("geo_cache.json", GEO_CACHE)
        if args.max_min and time.time() - t0 > args.max_min * 60:
            break
    return 0


# ── 공공 기관 HLS 실시간 영상 (미국 주 교통국) ─────────────────
# 뉴욕주(NYSDOT)·미네소타(MnDOT) 511 지도가 쓰는 공개 목록(키 없음). 영상 주소가 CORS '*' 로 열려 있어 브라우저가 바로 재생한다.
# 조지아·펜실베이니아 511 은 영상에 인증 토큰이 필요해(isVideoAuthRequired) 넣지 않는다.
CARS = [("ny511", "https://api-511x-nysdot.carsprogram.org/cameras/map-features", "New York", "https://511ny.org", "511NY"),
        ("mn511", "https://api-511x-mn.carsprogram.org/cameras/map-features", "Minnesota", "https://511mn.org", "511MN")]


def hls_alive(url: str) -> bool:
    """마스터 → 첫 화질 목록까지 받아 영상 조각(#EXTINF)이 있고 끝 표시(#EXT-X-ENDLIST)가 없으면 '지금 방송 중'."""
    try:
        body = urllib.request.urlopen(urllib.request.Request(url, headers=GEO_UA), timeout=8).read(200_000).decode("utf-8", "replace")
        if "#EXT-X-STREAM-INF" in body:
            var = next(l for l in body.splitlines() if l and not l.startswith("#"))
            body = urllib.request.urlopen(urllib.request.Request(urllib.parse.urljoin(url, var), headers=GEO_UA), timeout=8).read(200_000).decode("utf-8", "replace")
        return "#EXTINF" in body and "#EXT-X-ENDLIST" not in body
    except Exception:
        return False


def cmd_hls(args) -> int:
    res = {}
    for src, api, state, site, label in CARS:
        try:
            d = _http_json(api, timeout=90)
        except Exception as e:
            log(f"[hls] {src} 목록 실패: {e} — 지난 결과 유지")
            res.update({k: v for k, v in load("hls.json", {}).items() if v.get("src") == src})
            continue
        items = []
        for f in d.get("features") or []:
            pp = f.get("properties") or {}
            if pp.get("public") is False:
                continue
            lng, lat = (f.get("geometry") or {}).get("coordinates") or [None, None]
            for i, v in enumerate(pp.get("views") or []):
                u = v.get("url") or ""
                if v.get("broken") or ".m3u8" not in u or not isinstance(lat, (int, float)):
                    continue
                city = re.sub(r"^(in|near)\s+", "", (pp.get("location") or {}).get("cityReference") or "", flags=re.I)
                items.append({"id": f"hls-{src}-{pp.get('id')}-{i}", "dupOf": f"{src}-{pp.get('id')}-{i}", "name": v.get("name") or pp.get("name") or "",
                              "city": city, "region": state, "country": "US", "lat": round(lat + i * 0.0002, 6), "lng": round(lng, 6),
                              "hlsUrl": u, "pageUrl": f"{site}/camera/{pp.get('id')}", "provider": f"{label} 실시간 영상", "src": src})
        with ThreadPoolExecutor(8) as ex:
            for it, ok in zip(items, ex.map(lambda it: hls_alive(it["hlsUrl"]), items)):
                it.update(alive=ok, checkedAt=now())
                res[it["id"]] = it
        log(f"[hls] {src} 영상 카메라 {len(items)} · 방송 중 {sum(1 for it in items if it['alive'])}")
        save("hls.json", {**load("hls.json", {}), **res})
    save("hls.json", res)
    return 0


# ── 출력 ─────────────────────────────────────────────────
KIND_LABEL = {"city_music": "도시 전경(음악)", "traffic": "교통", "city": "도시", "street": "거리", "beach": "해변", "harbor": "항구", "ski": "스키장", "mountain": "산",
              "wildlife": "야생동물", "nest": "둥지", "airport": "공항", "railway": "철도", "river": "강", "lake": "호수",
              "landmark": "명소", "volcano": "화산", "weather": "날씨", "construction": "공사장", "other": "기타"}


def cmd_build(args) -> int:
    cand, pr, llm, loc = load("cand.json", {}), load("probe.json", {}), load("llm.json", {}), load("loc.json", {})
    prev = {c["vid"]: c for c in (json.loads(OUT.read_text()).get("cams", []) if OUT.exists() else []) if c.get("vid")}  # 교통 HLS 항목엔 vid 가 없다
    have = existing_ids()
    cams, unlocated = [], []
    seen_key: set[str] = set()
    for vid, p in pr.items():
        r, l = llm.get(vid), loc.get(vid)
        if not (p.get("isLive") and p.get("embed") and r and r.get("cam") and l) or vid in have:
            continue
        c = cand.get(vid, {})
        title = p.get("t") or c.get("t") or ""
        # 같은 채널이 같은 화면을 화질별로 두 번 돌리는 경우 한 대로
        key = (p.get("cid") or c.get("cid") or "") + "|" + re.sub(r"\W+|4k|hd|uhd|1080p|720p", "", title.lower())[:60]
        if key in seen_key:
            continue
        seen_key.add(key)
        rec = {"id": f"yl-{vid}", "vid": vid, "name": title, "channel": p.get("ch") or c.get("ch") or "",
               "channelId": p.get("cid") or c.get("cid") or "", "embedUrl": f"https://www.youtube.com/embed/{vid}",
               "pageUrl": f"https://www.youtube.com/watch?v={vid}", "kind": r.get("kind") or "other", "lang": r.get("lang") or "",
               "viewers": p.get("v") if p.get("v") is not None else c.get("v"), "checkedAt": p.get("at"),
               "lastLiveAt": p.get("at") if p.get("isLive") else (prev.get(vid) or {}).get("lastLiveAt"),
               "source": f"youtube-{c.get('via', 'search')}", "foundBy": (c.get("qs") or [""])[0],
               "city": l.get("city") or r.get("city") or "", "region": r.get("region") or "", "country": l.get("country") or r.get("country") or "",
               "place": (r.get("places") or [""])[0] if r.get("places") else "", "precision": l.get("precision"),
               "locSource": l.get("locSource"), "locFrom": r.get("from") or "", "locQuery": l.get("locQuery"),
               "locGeocoder": l.get("locGeocoder"), "osmName": l.get("osmName"), "lat": l.get("lat"), "lng": l.get("lng")}
        if l.get("precision") in ("exact", "street", "city", "region"):
            cams.append(rec)
        else:
            unlocated.append(rec)
    for h in load("hls.json", {}).values():
        if h.get("alive"):
            cams.append({**{k: h[k] for k in ("id", "dupOf", "name", "city", "region", "country", "lat", "lng", "hlsUrl", "pageUrl", "provider", "checkedAt")},
                         "kind": "traffic", "source": f"dot-hls-{h['src']}", "precision": "exact", "locSource": "operator",
                         "lastLiveAt": h["checkedAt"], "channel": "", "lang": "en"})
    from collections import Counter
    out = {"updatedAt": int(time.time() * 1000), "count": len(cams), "bySource": dict(Counter(c["source"] for c in cams)), "unlocatedCount": len(unlocated),
           "precision": dict(Counter(c["precision"] for c in cams)), "cams": cams, "unlocated": unlocated}
    save("", out, OUT)
    log(f"[build] 지도에 올림 {len(cams)} · 위치 못 찾음 {len(unlocated)} · {out['precision']}")
    return 0


# ── 주기 점검 (cron) ──────────────────────────────────────
def norm(t: str) -> str:
    t = re.sub(r"[^\w\s]", " ", (t or "").lower())
    return re.sub(r"\b(live|cam|webcam|camera|stream|24 7|4k|hd|uhd|ライブカメラ)\b", " ", t).strip()


def cmd_refresh(args) -> int:
    """채널별로 라이브 탭을 한 번 보고(카메라 여러 대를 한 요청으로), 목록에 없는 것만 개별 확인.
    끝난 방송: 같은 채널에서 지금 방송 중이고 제목이 비슷한 것(0.6+)으로 교체(위치 승계). 없으면 isLive=false → build 가 뺀다."""
    pr, llm, loc, cand = load("probe.json", {}), load("llm.json", {}), load("loc.json", {}), load("cand.json", {})
    active = [v for v, p in pr.items() if llm.get(v, {}).get("cam") and loc.get(v) and p.get("embed") and
              (p.get("isLive") or now() - (p.get("lastLiveAt") or p.get("at", 0)) < 3 * 86400)]
    by_ch: dict[str, list[str]] = {}
    for v in active:
        by_ch.setdefault(pr[v].get("cid") or "?", []).append(v)
    used = set(active)
    t0, thr, stat = time.time(), [0], {"still": 0, "probed_live": 0, "replaced": 0, "dead": 0}
    order = sorted(by_ch, key=lambda c: min(pr[v].get("at", 0) for v in by_ch[c]))
    for cid in order:
        if time.time() - t0 > args.max_min * 60:
            break
        vids = by_ch[cid]
        lives: list[tuple[str, str]] = []
        if cid != "?":
            try:
                lives = channel_lives(cid)
                thr[0] = 0
            except Throttled:
                if not throttle_pause("refresh", thr):
                    break
                continue
            except Exception:
                lives = []
        live_ids = {v for v, _ in lives}
        for v in vids:
            p = pr[v]
            if v in live_ids:
                p.update(isLive=True, at=now(), lastLiveAt=now())
                stat["still"] += 1
                continue
            try:
                q = probe(v)
            except Throttled:
                if not throttle_pause("refresh", thr):
                    save("probe.json", pr)
                    return cmd_build(args)
                continue
            except Exception:
                continue
            if q["isLive"] and q["embed"]:
                q["lastLiveAt"] = now()
                pr[v] = {**p, **q}
                stat["probed_live"] += 1
                continue
            p.update(isLive=False, status=q["status"], at=now())
            best, score = None, 0.0
            for nv, nt in lives:
                if nv in used or nv in pr:
                    continue
                s = SequenceMatcher(None, norm(p.get("t", "")), norm(nt)).ratio()
                if s > score:
                    best, score = nv, s
            if best and score >= 0.6:
                try:
                    q2 = probe(best)
                except Exception:
                    q2 = None
                if q2 and q2["isLive"] and q2["embed"]:
                    q2["lastLiveAt"] = now()
                    q2["replaces"] = v
                    pr[best] = q2
                    llm[best] = {**llm[v], "at": now(), "inherited": v}
                    loc[best] = {**loc[v], "at": now(), "inherited": v}
                    cand[best] = {**cand.get(v, {}), "t": q2["t"], "at": now(), "via": "replace"}
                    used.add(best)
                    stat["replaced"] += 1
                    continue
            stat["dead"] += 1
        save("probe.json", pr)
    for name, d in (("llm.json", llm), ("loc.json", loc), ("cand.json", cand)):
        save(name, d)
    log(f"[refresh] {stat}")
    return cmd_build(args)


def cmd_stats(args) -> int:
    from collections import Counter
    cand, pr, llm, loc = load("cand.json", {}), load("probe.json", {}), load("llm.json", {}), load("loc.json", {})
    q = load("queries.json", {})
    print(f"검색어 완료 {len(q)} · 후보 {len(cand)} · 확인 {len(pr)} · 라이브+재생허용 {sum(1 for p in pr.values() if p.get('isLive') and p.get('embed'))}")
    print("확인 결과", Counter((p.get('isLive'), p.get('embed'), p.get('status')) for p in pr.values()).most_common(6))
    print(f"LLM {len(llm)} · 카메라 {sum(1 for r in llm.values() if r.get('cam'))} · 위치 {len(loc)} {dict(Counter(x['precision'] for x in loc.values()))}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["search", "channels", "probe", "llm", "geo", "hls", "build", "refresh", "stats"])
    ap.add_argument("--max-min", type=float, default=0, help="이 분 수가 지나면 저장하고 멈춤(다음 실행이 이어감)")
    ap.add_argument("--stale-days", type=float, default=0, help="search/channels: 이 일수보다 오래된 검색어·채널은 다시 봄(주간 신규 발굴)")
    ap.add_argument("--follow", action="store_true", help="llm/geo: 앞 단계 결과가 계속 들어오는 동안 기다리며 처리")
    a = ap.parse_args()
    if a.cmd == "refresh" and not a.max_min:
        a.max_min = 300
    ST.mkdir(parents=True, exist_ok=True)
    return globals()[f"cmd_{a.cmd}"](a)


if __name__ == "__main__":
    sys.exit(main())
