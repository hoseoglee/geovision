#!/usr/bin/env bash
# GeoVision 두 곳에 함께 내보내기 (2026-12-18) — max 에서 실행.
#   1) main 최신 코드 받기
#   2) hermes 쪽: geovision 컨테이너 다시 빌드·재시작 (https://anima-hermes.duckdns.org/geovision/)
#   3) 공개판: scripts/deploy-public.sh (https://geovision-app.vercel.app)
# "geovision아 ~ 추가해" 같은 코드 변경은 main 에 합친 뒤 이 한 줄로 두 곳에 반영한다:
#   ssh max 'bash ~/workspace/project_geovision/scripts/release.sh'
# 장소 추천 처리기(scripts/suggest-worker.mjs)도 명소를 더한 뒤 이걸 부른다.
set -uo pipefail
REPO="${GV_REPO:-$HOME/workspace/project_geovision}"
cd "$REPO"
log() { echo "[$(date '+%F %T')] $*"; }
exec 9>/tmp/gv-release.lock
flock -w 1800 9 || { log "다른 배포가 30분 넘게 진행 중 — 중단"; exit 1; }

if [ "$(git rev-parse --abbrev-ref HEAD)" = main ] && [ -z "${GV_REEXEC:-}" ]; then
  BEFORE=$(git rev-parse HEAD)
  git pull -q --ff-only origin main || log "git pull 실패 — 지금 코드로 진행"
  # 받은 코드에 이 스크립트도 바뀌었으면 새 내용으로 처음부터 다시 실행(실행 중인 파일이 바뀌면 bash 가 엉뚱한 줄을 읽는다)
  if [ "$(git rev-parse HEAD)" != "$BEFORE" ] && [ -z "${GV_REEXEC:-}" ]; then GV_REEXEC=1 exec bash "$0" "$@"; fi
fi
log "코드 $(git log --oneline -1)"

rc=0
log "hermes 쪽 다시 빌드"
if docker compose up -d --build geovision >/tmp/gv-release-hermes.log 2>&1; then
  for i in $(seq 1 30); do
    [ "$(docker inspect -f '{{.State.Health.Status}}' geovision 2>/dev/null)" = healthy ] && break; sleep 4
  done
  log "hermes 쪽 $(docker inspect -f '{{.State.Health.Status}}' geovision 2>/dev/null)"
else
  rc=1; log "hermes 쪽 빌드 실패: $(tail -3 /tmp/gv-release-hermes.log | tr '\n' ' ')"
fi

log "공개판 배포"
if flock -w 1800 /tmp/gv-public-deploy.lock bash scripts/deploy-public.sh; then log "공개판 완료"; else rc=1; log "공개판 실패"; fi

if [ $rc -ne 0 ]; then
  bash "$HOME/.anima/scripts/tg-log-send.sh" text "❌ GeoVision 배포(release.sh) 일부 실패 — 로그 확인" --source=geovision_release || true
fi
exit $rc
