#!/usr/bin/env bash
# 공개판(Vercel) 배포 (2026-12-18) — max cron 이 6시간마다 돌린다.
#  1) 코드가 바뀌었으면 공개판 다시 빌드 (vite --mode public → dist-public)
#  2) 최신 카메라 목록을 정적 파일로 내보내기 (scripts/export-public-cctv.mjs)
#  3) git 저장소 밖 폴더에서 vercel deploy --prod (--archive=tgz: 파일 4천 개+ 를 하나씩 올리면 "Upload aborted" — 2026-12-18)
#     (저장소 안에서 배포하면 Vercel Hobby 가 커밋 작성자를 검사해 막는다 — lessons 2026-11-22)
# 상태는 재부팅에도 남도록 ~/.anima/state/geovision-public/ 에 둔다. 매번 처음부터 다시 만들어도 되는 구조(진행 기록 없음).
set -euo pipefail

REPO="${GV_REPO:-$HOME/workspace/project_geovision}"
STATE="${GV_STATE_DIR:-$HOME/.anima/state/geovision}"
WORK="$HOME/.anima/state/geovision-public"
SITE="$WORK/site"
PROJECT_ID="${GV_VERCEL_PROJECT_ID:-prj_h7wnyO5bXKwLwcFySIZeq0yskj84}"   # Vercel 프로젝트 geovision (hoho's projects) — https://geovision-app.vercel.app
SECRET="$HOME/.anima/scripts/secret.sh"
LIMIT_MB=90   # Vercel Hobby CLI 업로드 한도(약 100MB)에 닿기 전에 알린다
log() { echo "[$(date '+%F %T')] $*"; }

mkdir -p "$WORK"
cd "$REPO"

# 1) 빌드 — 마지막으로 빌드한 커밋과 같으면 건너뛴다
# main 의 최신 코드로 — 로컬 수정이 있거나 다른 브랜치면 건너뛰고 지금 코드로 배포한다
if [ "$(git rev-parse --abbrev-ref HEAD)" = main ] && [ -z "${GV_REEXEC:-}" ]; then
  BEFORE=$(git rev-parse HEAD)
  git pull -q --ff-only origin main 2>/dev/null || log "코드 갱신 건너뜀(git pull 실패) — 지금 코드로 진행"
  # 받은 코드에 이 스크립트도 바뀌었으면 새 내용으로 처음부터 다시 실행(실행 중인 파일이 바뀌면 bash 가 엉뚱한 줄을 읽는다)
  if [ "$(git rev-parse HEAD)" != "$BEFORE" ] && [ -z "${GV_REEXEC:-}" ]; then GV_REEXEC=1 exec bash "$0" "$@"; fi
fi
HEAD_SHA=$(git rev-parse HEAD)
if [ ! -f "$WORK/built_sha" ] || [ "$(cat "$WORK/built_sha")" != "$HEAD_SHA" ] || [ ! -f "$WORK/build/index.html" ]; then
  log "빌드 시작 ($HEAD_SHA)"
  npx vite build --mode public --outDir "$WORK/build" --emptyOutDir >/dev/null
  echo "$HEAD_SHA" > "$WORK/built_sha"
fi

# 2) 배포 폴더 구성 (2026-12-18 가입제)
#    /            첫 화면(가입·로그인, 10개 언어)  ← public-site/landing
#    /app/        지도 앱 (vite base /app/)         ← 빌드 결과
#    /app/data/   카메라 데이터                      ← export-public-cctv.mjs
#    /api/*, middleware.js  로그인·추천·감사 기록, /app 은 로그인한 사람만  ← public-site
mkdir -p "$SITE/app"
rsync -a --delete --exclude data/ "$WORK/build/" "$SITE/app/"
# vite-plugin-cesium 은 base(/app/) 를 한 번 더 붙여 build/app/cesium 에 둔다 → /app/cesium 으로 옮긴다
if [ -d "$WORK/build/app/cesium" ]; then rsync -a --delete "$WORK/build/app/cesium/" "$SITE/app/cesium/"; rm -rf "$SITE/app/app"; fi
rsync -a public-site/landing/ "$SITE/"
rsync -a --delete public-site/api/ "$SITE/api/"
rsync -a --delete public-site/lib/ "$SITE/lib/"
cp server/favs-clean.mjs "$SITE/lib/favs.js"  # 즐겨찾기 검사 — hermes 서버와 같은 원본
cp public-site/middleware.js public-site/package.json public-site/vercel.json "$SITE/"
# 옛 구조(루트에 지도 앱)의 남은 파일 정리
rm -rf "$SITE/assets" "$SITE/cesium" "$SITE/data" "$SITE/manifest.json" 2>/dev/null || true
node scripts/export-public-cctv.mjs "$STATE" "$SITE/app"
# 카메라 이름 번역 사전(화면 언어별, 2026-12-18) — 번역은 cron 이 따로 채우고, 여기선 지역별 파일로 나눠 담아 복사만 한다
GV_STATE_DIR="$STATE" python3 scripts/translate-cam-names.py --build-only >/dev/null 2>&1 || log "이름 사전 나눠 담기 실패 — 지난 파일로 진행"
if [ -d "$STATE/name_i18n/blocks" ]; then rsync -a --delete "$STATE/name_i18n/blocks/" "$SITE/app/data/names/"; fi

SIZE_MB=$(du -sb "$SITE" | awk '{printf "%d", $1/1e6}')
FILES=$(find "$SITE" -type f -not -path "*/node_modules/*" | wc -l)
log "배포 폴더 ${SIZE_MB}MB · 파일 ${FILES}개"
if [ "$SIZE_MB" -gt "$LIMIT_MB" ]; then
  bash "$HOME/.anima/scripts/tg-log-send.sh" text "⚠️ GeoVision 공개판 배포 폴더가 ${SIZE_MB}MB — Vercel 무료 한도(약 100MB)에 가까움. 데이터 조각 줄이기 필요" --source=geovision_public || true
fi

# 3) 배포
TOKEN=$(bash "$SECRET" get vercel.token 2>/dev/null)
TEAM=$(bash "$SECRET" get vercel.team_id 2>/dev/null)
[ -n "$TOKEN" ] && [ -n "$TEAM" ] || { log "금고에 vercel.token/team_id 없음"; exit 1; }
URL=$(cd "$WORK" && VERCEL_ORG_ID="$TEAM" VERCEL_PROJECT_ID="$PROJECT_ID" \
  npx --yes vercel@latest deploy "$SITE" --prod --yes --archive=tgz --token "$TOKEN" 2>"$WORK/deploy.err" | tail -1) || {
  log "배포 실패: $(tail -5 "$WORK/deploy.err")"
  bash "$HOME/.anima/scripts/tg-log-send.sh" text "❌ GeoVision 공개판 Vercel 배포 실패: $(tail -2 "$WORK/deploy.err" | tr '\n' ' ')" --source=geovision_public || true
  exit 1
}
date +%s > "$WORK/last_ok"
log "배포 완료: $URL"
