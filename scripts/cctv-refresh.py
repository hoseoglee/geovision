#!/usr/bin/env python3
"""GeoVision CCTV(YouTube 라이브) 재생 가능 여부 점검 + 끝난 라이브 자동 교체.

왜: CCTV 목록(src/data/publicCCTVs.ts, 2026-03 생성)은 YouTube 영상 ID 고정이다. 라이브는 재시작할 때마다
ID 가 바뀌어 시간이 지나면 '실시간 스트림 녹화를 볼 수 없습니다'가 쌓인다(2026-12-06 측정: 확인분의 59% 재생 불가).

하는 일 (max cron, 매일):
  1. 각 CCTV 의 YouTube 시청 페이지에서 재생 상태(playabilityStatus)·라이브 여부를 읽는다.
  2. 끝난 라이브면 그 채널의 '라이브' 탭에서 지금 방송 중인 영상 중 옛 제목과 가장 비슷한 것으로 교체한다.
  3. 결과를 ~/.anima/state/geovision_cctv_status.json 에 저장 → 컨테이너가 /geovision/api/cctv/status 로 제공.

재부팅·차단 대비: 항목별 checkedAt 을 저장하며 진행(중간에 끊겨도 다음 실행이 이어서 함).
YouTube 가 429(요청 과다)를 주면 쉬었다가 재시도, 계속되면 이번 실행을 멈추고 다음 실행으로 넘긴다.
"""
from __future__ import annotations

import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from difflib import SequenceMatcher
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
SOURCES = [REPO / "src/data/publicCCTVs.ts", REPO / "src/providers/CCTVProvider.ts"]
STATE = Path(os.environ.get("GV_CCTV_STATE", Path.home() / ".anima/state/geovision/cctv_status.json"))
RECHECK_SEC = float(os.environ.get("GV_CCTV_RECHECK_H", "20")) * 3600
GAP_SEC = float(os.environ.get("GV_CCTV_GAP", "3"))
MAX_RUN_SEC = float(os.environ.get("GV_CCTV_MAX_RUN_MIN", "150")) * 60
UA = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    "Accept-Language": "en-US,en;q=0.8",
    "Cookie": "CONSENT=YES+1; SOCS=CAI",
}


class Throttled(Exception):
    """YouTube/Google 이 막음(429 또는 google.com/sorry 확인 페이지) — 이번 실행 중단, 다음 실행이 이어감."""


class Unknown(Exception):
    """응답에서 재생 정보를 못 읽음 — '죽음'으로 기록하지 않고 다음에 다시 본다."""


def load_cameras() -> list[tuple[str, str]]:
    cams = []
    for p in SOURCES:
        text = p.read_text(encoding="utf-8")
        for m in re.finditer(r"id: '([^']+)'[\s\S]*?embedUrl: '([^']+)'", text):
            vm = re.search(r"youtube\.com/embed/([A-Za-z0-9_-]{11})", m.group(2))
            if vm:
                cams.append((m.group(1), vm.group(1)))
    return cams


_last_req = 0.0


def get(url: str) -> str:
    """천천히, 429 면 쉬었다 재시도(최대 3회) — 그래도 막히면 Throttled."""
    global _last_req
    for attempt in range(2):
        wait = GAP_SEC - (time.time() - _last_req)
        if wait > 0:
            time.sleep(wait)
        _last_req = time.time()
        try:
            resp = urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30)
            if "/sorry/" in resp.geturl():
                raise Throttled()
            body = resp.read().decode("utf-8", "replace")
            if "unusual traffic" in body[:20000]:
                raise Throttled()
            return body
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt == 0:
                time.sleep(60)
                continue
            if e.code == 429 or "/sorry/" in (e.geturl() or ""):
                raise Throttled() from e
            raise Unknown() from e
        except (urllib.error.URLError, TimeoutError) as e:
            raise Unknown() from e
    raise Throttled()


def probe(video_id: str) -> dict:
    h = get(f"https://www.youtube.com/watch?v={video_id}&hl=en")
    i = h.find('"playabilityStatus":{')
    if i < 0:
        raise Unknown()
    ps = h[i:i + 1500]
    st = re.search(r'"status":"([A-Z_]+)"', ps)
    rs = re.search(r'"reason":"([^"]{0,160})"', ps) or re.search(r'"simpleText":"([^"]{0,160})"', ps)
    ch = re.search(r'"channelId":"(UC[A-Za-z0-9_-]{22})"', h)
    ti = re.search(r'"title":"([^"]{0,160})","lengthSeconds"', h) or re.search(r'<meta name="title" content="([^"]{0,160})"', h)
    return {
        "status": st.group(1) if st else "NO_PLAYER",
        "reason": rs.group(1) if rs else "",
        "isLive": '"isLive":true' in h,
        "embed": '"playableInEmbed":true' in ps,
        "channelId": ch.group(1) if ch else None,
        "title": ti.group(1) if ti else "",
    }


def channel_lives(cid: str) -> list[tuple[str, str]]:
    """채널 '라이브' 탭에서 지금 방송 중(LIVE 배지)인 영상 (id, 제목)."""
    h = get(f"https://www.youtube.com/channel/{cid}/streams")
    m = re.search(r"var ytInitialData = (\{.*?\});</script>", h)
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

    if not m:
        raise Unknown()
    walk(json.loads(m.group(1)))
    seen, uniq = set(), []
    for vid, t in out:
        if vid not in seen:
            seen.add(vid)
            uniq.append((vid, t))
    return uniq


_NOISE = re.compile(r"\b(live|en vivo|ao vivo|webcam|cam|camera|stream|24/7|4k|hd|uhd|view|views|cctv)\b", re.I)


def norm(t: str) -> str:
    t = re.sub(r"[^\w\s]", " ", t.lower())
    return re.sub(r"\s+", " ", _NOISE.sub(" ", t)).strip()


def similarity(a: str, b: str) -> float:
    na, nb = norm(a), norm(b)
    if not na or not nb:
        return 0.0
    ta, tb = set(na.split()), set(nb.split())
    jac = len(ta & tb) / len(ta | tb)
    return max(jac, SequenceMatcher(None, na, nb).ratio())


def pick_replacement(old_title: str, lives: list[tuple[str, str]], taken: set[str]) -> tuple[str, str, float] | None:
    """제목이 충분히 비슷할 때만 교체 — 엉뚱한 장소 영상이 그 위치에 꽂히는 것을 막는다."""
    cands = [(vid, t, similarity(old_title, t)) for vid, t in lives if vid not in taken]
    if not cands:
        return None
    vid, t, s = max(cands, key=lambda c: c[2])
    threshold = 0.45 if len(lives) == 1 else 0.6
    return (vid, t, round(s, 2)) if s >= threshold else None


def main() -> int:
    started = time.time()
    cams = load_cameras()
    state = json.loads(STATE.read_text()) if STATE.exists() else {}
    entries: dict = state.get("cameras", {})
    now = time.time()
    # 오래 안 본 것부터, 최근(RECHECK_SEC 안)에 본 것은 건너뜀
    todo = sorted(cams, key=lambda c: entries.get(c[0], {}).get("checkedAt", 0))
    todo = [c for c in todo if now - entries.get(c[0], {}).get("checkedAt", 0) > RECHECK_SEC]
    channel_cache: dict[str, list[tuple[str, str]]] = {}
    taken = {e.get("useId") for e in entries.values() if e.get("useId") and e.get("useId") != e.get("origId")}

    def save() -> dict:
        summary = {
            "total": len(cams),
            "checked": len(entries),
            "ok": sum(1 for e in entries.values() if e.get("ok")),
            "live": sum(1 for e in entries.values() if e.get("ok") and e.get("live")),
            "replaced": sum(1 for e in entries.values() if e.get("ok") and e.get("useId") != e.get("origId")),
            "dead": sum(1 for e in entries.values() if not e.get("ok")),
        }
        state.update({"updatedAt": int(time.time()), "summary": summary, "cameras": entries})
        STATE.parent.mkdir(parents=True, exist_ok=True)
        tmp = STATE.with_suffix(".tmp")
        tmp.write_text(json.dumps(state, ensure_ascii=False))
        tmp.replace(STATE)
        return summary

    def check_one(cam_id: str, orig: str) -> None:
        prev = entries.get(cam_id, {})
        # 이전에 교체한 영상이 아직 라이브면 그대로 (요청 1번으로 끝)
        first = prev["useId"] if prev.get("useId") and prev.get("origId") == orig else orig
        r = probe(first)
        orig_title = prev.get("origTitle") or (r["title"] if first == orig else "")
        rec = {"origId": orig, "useId": first, "checkedAt": int(time.time()), "status": r["status"],
               "reason": r["reason"][:120], "origTitle": orig_title,
               "channelId": r["channelId"] or prev.get("channelId")}
        if r["status"] == "OK" and r["embed"]:
            rec.update(ok=True, live=r["isLive"])
            if first != orig:
                rec.update(replacedTitle=prev.get("replacedTitle"), match=prev.get("match"))
        else:
            rep = None
            cid = rec["channelId"]
            if cid and orig_title:
                if cid not in channel_cache:
                    channel_cache[cid] = channel_lives(cid)
                rep = pick_replacement(orig_title, channel_cache[cid], taken - {first})
            if rep:
                vid, t, sim = rep
                taken.add(vid)
                rec.update(ok=True, live=True, useId=vid, replacedTitle=t, match=sim)
            else:
                rec.update(ok=False, live=False, useId=orig)
        entries[cam_id] = rec

    done = 0
    throttled = False
    try:
        for cam_id, orig in todo:
            if time.time() - started > MAX_RUN_SEC:
                break
            try:
                check_one(cam_id, orig)
            except Unknown:
                continue
            done += 1
            if done % 25 == 0:
                save()
    except Throttled:
        throttled = True
    s = save()
    print(f"[cctv-refresh] 이번 실행 {done}건 확인{' (YouTube 차단으로 중단 — 다음 실행에서 이어감)' if throttled else ''} | "
          f"전체 {s['total']} · 확인 {s['checked']} · 재생 가능 {s['ok']}(교체 {s['replaced']}) · 불가 {s['dead']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
