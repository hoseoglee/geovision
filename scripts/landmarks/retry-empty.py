"""빈 명소만 다른 검색어(명소 낱말별 'live webcam'·'24/7 live')와 넓은 Windy(15km, 제목 일치만)로 다시 찾는다."""
import importlib.util, json, sys, time
from pathlib import Path
s = importlib.util.spec_from_file_location("f", Path(__file__).with_name("fill-landmark-cctvs.py")); f = importlib.util.module_from_spec(s); sys.argv = ["x"]; s.loader.exec_module(f)
st = json.loads(f.STATE.read_text()); ex = f.excluded(); wkey = f.windy_key()
used = {c["id"] for c in f.load_existing()} | {str(a.get("vid") or a.get("wid")) for r in st["landmarks"].values() for a in r["added"]}
for lm in f.load_landmarks():
    rec = st["landmarks"][lm["key"]]
    n = sum(x["alive"] for x in rec["linked"] if x["id"] not in ex) + sum(str(a.get("vid") or a.get("wid")) not in ex for a in rec["added"])
    # --again: 예전에 다시 찾아도 없던 곳도 한 번 더(검색어를 넓혔으므로)
    if n > 0 or (rec.get("retried") and "--again" not in sys.argv) or rec.get("retried2"):
        continue
    found = []
    # 현지어 이름(매칭 낱말)마다 + 현지어 '실시간' 표현까지 (2026-12-12 — 예수상 'cristo redentor ao vivo' 같은 것)
    qs = [f"{lm['kw'][0]} live webcam", f"{lm['q']} 24/7 live"] + [f"{k} live cam" for k in lm["kw"][1:3]] + [
        f"{lm['kw'][0]} {w}" for w in ("ao vivo", "en vivo", "ライブカメラ", "直播", "실시간")]
    try:
        for q in qs:
            for vid, title, ch in f.yt_search(q):
                full = f"{title} {ch}"
                if len(found) >= 2 or vid in used or vid in ex or not f.kw_hit(full, lm["kw"]) or not f.CAM_WORD.search(full) or f.BAD_WORD.search(title):
                    continue
                p = f.cr.probe(vid)
                if p["status"] == "OK" and p["embed"] and p["isLive"]:
                    used.add(vid); found.append({"src": "youtube", "vid": vid, "title": title[:90], "channel": ch, "channelId": p["channelId"]})
            if found:
                break
    except f.cr.Throttled:
        print("유튜브 차단 — 중단"); break
    except f.cr.Unknown:
        pass
    for w in f.windy_near(wkey, lm["lat"], lm["lng"], 15):
        if len(found) >= 2:
            break
        if str(w["webcamId"]) in used or not f.kw_hit(w["title"], lm["kw"]):
            continue
        loc = w["location"]; used.add(str(w["webcamId"]))
        found.append({"src": "windy", "wid": w["webcamId"], "title": w["title"][:90], "lat": loc["latitude"], "lng": loc["longitude"],
                      "city": loc.get("city", ""), "km": round(f.km(lm["lat"], lm["lng"], loc["latitude"], loc["longitude"]), 2),
                      "thumb": ((w.get("images") or {}).get("current") or {}).get("preview", "")})
    rec["added"] += found; rec["retried"] = True
    if "--again" in sys.argv: rec["retried2"] = True
    print(f"{lm['ko']}: +{len(found)} " + " / ".join(a["title"][:50] for a in found), flush=True)
    f.STATE.write_text(json.dumps(st, ensure_ascii=False, indent=1))
