#!/bin/bash
# GeoVision 라이브 카메라 주기 작업 (max crontab).
#   refresh : 6시간마다 — 방송 중인지 재점검, 끝난 방송은 같은 채널의 새 방송으로 교체, 없으면 지도에서 뺌
#   discover: 매주 — 검색어·채널을 다시 돌려 새 라이브 카메라 발굴 → 확인 → LLM 판정 → 지도 검색 → 출력
# 상태는 ~/.anima/state/geovision/live/ (재부팅해도 남음, 다음 실행이 이어서 함). 동시 실행은 flock 으로 막는다.
set -u
cd "$(dirname "$0")/.."
export GV_REPO="$PWD"
L=~/.anima/state/geovision/live/livecams.lock
mkdir -p ~/.anima/state/geovision/live
exec 9>"$L"
flock -n 9 || { echo "$(date '+%F %T') 다른 실행 중 — 건너뜀"; exit 0; }
# 처음 대량 수집(state/live/run-yt.sh·run-post.sh)이 도는 동안은 같은 상태 파일을 쓰므로 건너뜀
if pgrep -f 'run-(yt|post)\.sh' >/dev/null; then echo "$(date '+%F %T') 초기 수집 중 — 건너뜀"; exit 0; fi
echo "$(date '+%F %T') 시작 $1"
case "$1" in
  refresh)
    timeout 30m python3 -u scripts/livecams.py hls
    timeout 330m python3 -u scripts/livecams.py refresh --max-min 300 ;;
  discover)
    timeout 190m python3 -u scripts/livecams.py search --stale-days 6 --max-min 180
    timeout 130m python3 -u scripts/livecams.py channels --stale-days 6 --max-min 120
    timeout 250m python3 -u scripts/livecams.py probe --max-min 240
    timeout 250m python3 -u scripts/livecams.py llm --max-min 240
    timeout 250m python3 -u scripts/livecams.py geo --max-min 240
    python3 -u scripts/livecams.py build ;;
  *) echo "사용법: $0 refresh|discover"; exit 2 ;;
esac
echo "$(date '+%F %T') 끝 $1 rc=$?"
