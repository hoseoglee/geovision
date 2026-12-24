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
SOURCES = [REPO / "src/data/publicCCTVs.ts", REPO / "src/providers/CCTVProvider.ts", REPO / "src/data/landmarkCCTVs.ts"]
STATE = Path(os.environ.get("GV_CCTV_STATE", Path.home() / ".anima/state/geovision/cctv_status.json"))
RECHECK_SEC = float(os.environ.get("GV_CCTV_RECHECK_H", "20")) * 3600
# 라이브는 몇 시간 만에 끝나고 영상 ID 가 바뀐다 → 재생 가능(라이브)인 것은 더 자주 본다 (2026-12-12: 20h 묵은 판정이 화면에 남던 문제)
RECHECK_LIVE_SEC = float(os.environ.get("GV_CCTV_RECHECK_LIVE_H", "5")) * 3600
# 사용자 브라우저가 겪은 재생 실패 신고(server.mjs /api/cctv/report 가 씀) — 신고된 것은 주기와 무관하게 먼저 확인
REPORTS = Path(os.environ.get("GV_CCTV_REPORTS", STATE.parent / "cctv_reports.json"))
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


LLM_URL = os.environ.get("HERMES_LLM_URL", "http://localhost:3001/api/llm/complete")


# 판정 기억 — 같은 제목 쌍을 점검 때마다 다시 물어, 337번 중 서로 다른 질문은 134개뿐이었다(2026-12-24).
VERDICTS = Path(os.environ.get("GV_CCTV_VERDICTS", STATE.parent / "cctv_same_place.json"))


def _norm(t: str) -> str:
    return " ".join((t or "").split()).casefold()


def same_place(pairs: list[tuple[str, str]]) -> list[bool | None]:
    """두 영상 제목이 같은 장소를 비추는 카메라인지 판정 (None = 판정 실패).
    왜: 같은 채널(EXPLORE.org 등)은 제목 형식이 비슷해 '박쥐 캠 → 독수리 캠' 같은 엉뚱한 교체가 생겼다(2026-12-06).
    제목이 똑같으면 묻지 않고(표본 56쌍 모두 같은 장소), 한 번 받은 답은 다시 쓴다. 판정 실패는 기억하지 않는다."""
    try:
        memo = json.loads(VERDICTS.read_text())
    except (OSError, ValueError):
        memo = {}
    keys = [json.dumps([_norm(a), _norm(b)], ensure_ascii=False) for a, b in pairs]
    out = [True if _norm(a) and _norm(a) == _norm(b) else memo.get(k) for (a, b), k in zip(pairs, keys)]
    ask = [i for i, v in enumerate(out) if v is None]
    if not ask:
        return out
    fresh = {}
    for i, v in zip(ask, _ask_same_place([pairs[i] for i in ask])):
        out[i] = v
        if v is not None:
            fresh[keys[i]] = v
    if fresh:
        memo.update(fresh)
        try:
            tmp = VERDICTS.with_suffix(".tmp")
            tmp.write_text(json.dumps(memo, ensure_ascii=False))
            tmp.replace(VERDICTS)
        except OSError as e:
            print(f"[cctv-refresh] 판정 기억 저장 실패: {e}")
    return out


def _ask_same_place(pairs: list[tuple[str, str]]) -> list[bool | None]:
    """구독 LLM 에 묻는다. 가벼운 모델은 다른 장소를 같다고 답해(78쌍 중 6쌍 틀림) 기본 모델을 쓴다."""
    prompt = ("각 줄은 [번호, 옛 영상 제목, 새 영상 제목] 이다. 두 영상이 같은 장소(같은 도시의 같은 지점·시설)를 비추는 "
              "웹캠이면 true, 다른 장소·다른 동물 서식지·다른 시설이면 false. 출력은 오직 JSON 배열 [true,false,...] (순서 유지).\n"
              + "\n".join(json.dumps([i, a, b], ensure_ascii=False) for i, (a, b) in enumerate(pairs)))
    try:
        req = urllib.request.Request(LLM_URL, headers={"Content-Type": "application/json", "x-source": "geovision-cctv"}, data=json.dumps(
            {"prompt": prompt, "system": "출력은 오직 JSON.", "timeout": 180, "session_key": "geovision-cctv",
             "fresh_context": True}).encode())
        text = json.loads(urllib.request.urlopen(req, timeout=240).read().decode()).get("text", "")
        arr = json.loads(text[text.index("["): text.rindex("]") + 1])
        return [bool(x) if isinstance(x, bool) else None for x in arr][:len(pairs)] + [None] * (len(pairs) - len(arr))
    except Exception as e:
        print(f"[cctv-refresh] 같은 장소 판정 실패: {e}")
        return [None] * len(pairs)


def verify_all() -> int:
    """이미 교체된 항목 전수 재확인 — 다른 장소로 교체된 것은 되돌리고 다시 고르지 않게 rejected 에 기록."""
    state = json.loads(STATE.read_text())
    ents = state["cameras"]
    rep = [(k, e) for k, e in ents.items() if e.get("ok") and e.get("useId") != e.get("origId")]
    bad = 0
    for i in range(0, len(rep), 30):
        chunk = rep[i:i + 30]
        verdict = same_place([(e.get("origTitle", ""), e.get("replacedTitle") or "") for _, e in chunk])
        for (k, e), v in zip(chunk, verdict):
            if v is False:
                e.setdefault("rejected", []).append(e["useId"])
                e.update(ok=False, live=False, useId=e["origId"], replacedTitle=None, match=None)
                bad += 1
        print(f"[verify] {min(i + 30, len(rep))}/{len(rep)} · 되돌림 {bad}", flush=True)
    STATE.write_text(json.dumps(state, ensure_ascii=False))
    print(f"[verify] 교체 {len(rep)}건 중 다른 장소 {bad}건 되돌림")
    return 0


def main() -> int:
    if len(sys.argv) > 1 and sys.argv[1] == "verify":
        return verify_all()
    started = time.time()
    cams = load_cameras()
    state = json.loads(STATE.read_text()) if STATE.exists() else {}
    entries: dict = state.get("cameras", {})
    now = time.time()
    try:
        reports = json.loads(REPORTS.read_text())
    except (OSError, ValueError):
        reports = {}

    def reported(cam_id: str) -> bool:
        r = reports.get(cam_id)
        return bool(r) and r.get("at", 0) / 1000 > entries.get(cam_id, {}).get("checkedAt", 0)

    def due(cam_id: str) -> bool:
        e = entries.get(cam_id, {})
        age = now - e.get("checkedAt", 0)
        return reported(cam_id) or age > (RECHECK_LIVE_SEC if e.get("ok") and e.get("live") else RECHECK_SEC)

    # 신고된 것 먼저, 그다음 오래 안 본 것부터. 아직 볼 때가 안 된 것은 건너뜀
    only = {x for x in os.environ.get("GV_REFRESH_ONLY", "").split(",") if x}  # 특정 카메라만 바로 다시 보기(수동)
    todo = sorted((c for c in cams if (c[0] in only if only else due(c[0]))),
                  key=lambda c: (not reported(c[0]), entries.get(c[0], {}).get("checkedAt", 0)))
    print(f"[cctv-refresh] 확인 대상 {len(todo)}건 (신고 {sum(1 for c in todo if reported(c[0]))}건)", flush=True)
    channel_cache: dict[str, list[tuple[str, str]]] = {}
    taken = {e.get("useId") for e in entries.values() if e.get("useId") and e.get("useId") != e.get("origId")}
    # 명소 채우기가 따로 넣은 유튜브 영상 — 같은 영상으로 바꾸면 한 명소에 같은 화면이 두 번 나온다
    lm_ts = REPO / "src/data/landmarkCCTVs.ts"
    lm_vids = set(re.findall(r"youtube\.com/embed/([A-Za-z0-9_-]{11})", lm_ts.read_text(encoding="utf-8"))) if lm_ts.exists() else set()
    taken |= lm_vids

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
        # 재생은 되지만 방송이 끝난 영상(지난 방송)은 같은 채널의 지금 방송으로 바꿔 본다 — 전엔 '정상'으로 남아
        # 리우 예수상 캠이 끝난 방송을 계속 가리켰다(2026-12-18, 86대). 바꿀 방송이 없으면 그대로 둔다(녹화본을 계속 트는 채널).
        if r["status"] == "OK" and r["embed"] and r["isLive"]:
            rec.update(ok=True, live=True)
            if first != orig:
                rec.update(replacedTitle=prev.get("replacedTitle"), match=prev.get("match"))
        else:
            rep = None
            cid = rec["channelId"]
            if cid and orig_title:
                if cid not in channel_cache:
                    channel_cache[cid] = channel_lives(cid)
                rejected = set(prev.get("rejected") or [])
                rep = pick_replacement(orig_title, channel_cache[cid], (taken - {first}) | rejected)
                if rep and same_place([(orig_title, rep[1])])[0] is not True and rep[2] < 0.9:
                    rec["rejected"] = sorted(rejected | {rep[0]})
                    rep = None
            if prev.get("rejected"):
                rec.setdefault("rejected", prev["rejected"])
            if rep:
                vid, t, sim = rep
                taken.add(vid)
                rec.update(ok=True, live=True, useId=vid, replacedTitle=t, match=sim)
            elif cid and any(v in lm_vids for v, _ in channel_cache.get(cid, [])):
                rec.update(ok=False, live=False, useId=orig, reason="같은 채널의 지금 방송이 이미 명소 카메라로 지도에 있음")
            elif r["status"] == "OK" and r["embed"]:
                rec.update(ok=True, live=False)  # 지난 방송이지만 재생은 됨 — 바꿀 새 방송이 없어서 그대로
                if first != orig:
                    rec.update(replacedTitle=prev.get("replacedTitle"), match=prev.get("match"))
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
