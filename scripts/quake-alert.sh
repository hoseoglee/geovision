#!/usr/bin/env bash
# GeoVision M6+ 지진 텔레그램 알림 (max cron, 매시) — Vercel Cron(api/cron/monitor) 대체.
# 이미 보낸 지진은 상태 파일(재부팅에도 유지되는 ~/.anima/state)로 걸러 중복 발송을 막는다.
set -euo pipefail
STATE="$HOME/.anima/state/geovision_quake_sent.txt"
mkdir -p "$(dirname "$STATE")"; touch "$STATE"
# 3시간 창: cron 한두 번 놓쳐도 빠뜨리지 않게(중복은 상태 파일이 거른다)
resp=$(curl -sf -m 30 "http://172.17.0.1:8420/geovision/api/alerts/critical?hours=3") || exit 0
echo "$resp" | python3 -c '
import json,sys
sent=set(open(sys.argv[1]).read().split())
for q in json.load(sys.stdin).get("quakes",[]):
    if q["id"] in sent: continue
    t=" [쓰나미]" if q["tsunami"] else ""
    print(q["id"]+"\t"+"GeoVision 강진 알림: M%.1f %s (%s)%s" % (q["mag"], q["place"], q["time"], t))
' "$STATE" | while IFS=$'\t' read -r id msg; do
  bash "$HOME/.anima/scripts/tg-log-send.sh" text "$msg" --source=geovision && echo "$id" >> "$STATE"
done
tail -n 500 "$STATE" > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"
