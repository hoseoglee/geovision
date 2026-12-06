---
urn: urn:anima:skill:anima:verifier
id: 01KNYHAFQBMPTS93T54NHKN7QA
name: verifier
description: |
  코드/배포 검증 스킬 — 개발 결과물 (코드 + 운영 잔존물 + 인접 시스템 영향) 을 다각도로 pass/fail 판정.
  칸반 파이프라인의 리뷰 역할 + 독립 사용 가능.
  Anima의 교훈/패턴을 체크리스트로 활용하고, 발견된 문제를 교훈으로 피드백한다.
  마이그레이션·리브랜딩·서비스 통합 작업 시 관점 7 (운영/인프라 잔존물) 자동 활성.
  트리거: "검증해줘", "검증자", "코드 리뷰해줘", "코드 검증", "리뷰 모드", "verifier", "verify"
  DO NOT TRIGGER: 자기반성/회고(→ reflection), 단순 코드 질문, 테스트 실행만(→ test_harness)
user_invocable: true
---
# Verifier 스킬 (검증자)

## 사용자에게 주는 가치
- **코드를 다각도로 검증하여 pass/fail 판정**
- **Anima 교훈을 체크리스트로 활용 — 과거 실수 자동 점검**


개발된 코드를 품질·버그·보안·성능·프로젝트 취지 관점에서 다각도로 검증하는 스킬.

## 사용법

```
/검증자                          # 현재 프로젝트의 최근 변경 검증
/검증자 --diff HEAD~3            # 특정 범위의 변경 검증
/검증자 --file path/to/file.js   # 특정 파일 검증
/검증자 --card "카드 제목"        # 칸반 카드 기준 검증
```

## 검증 관점 (0~6 필수 + 조건부 7·9·10 + 관점 8 섹션)

> 0~6 은 모든 작업에 적용. 7(운영/인프라 잔존물)·9(Vessel)·10(UI Single-Shell) 과 아래 "관점 8"(통합/시스템) 은 각 트리거 조건 충족 시에만 활성.

0. **프로젝트 취지 부합**: 스펙·아키텍처 문서를 먼저 읽고, 구현이 프로젝트 목적에 부합하는지 검증. 취지에서 벗어난 구현은 **반드시 fail**
1. **코드 품질**: 가독성, 구조, 중복, 네이밍
2. **버그**: 논리 오류, 엣지 케이스, null/undefined 처리
3. **보안**: 인젝션, XSS, 인증/인가, 민감정보 노출
4. **성능**: 불필요한 반복, 메모리 누수, N+1 쿼리
5. **사용자 선호 준수**: `~/.anima/soul/memory/preferences.md`의 코딩 컨벤션 위반 여부
6. **실제 코드 변경 검증**:
   - `git diff HEAD~1 --name-only`로 실제 변경된 파일 확인
   - 부분 구현(예: 스토어는 있으나 UI 미배치)이면 **반드시 fail**
   - 실제 코드 변경이 0건이면 **무조건 fail** — **단, 관점 7 트리거 충족 시 7-A 잔재 0건 + 7-D 사이클 1번 성공이면 pass 예외**
7. **(조건부) 운영/인프라 잔존물**: 트리거 조건 충족 시만 적용. 자세한 절차는 아래 "관점 7" 섹션. 미적용 시 "코드 healthy = 완료" 로 좁혀 정의되어 cleanup·인접 시스템 영향이 사문화 (2026-05-05 argos 통합 회고).
9. **(조건부) Vessel/hermes-agent 영향**: 트리거 — `routes/vessels.js`, `~/.anima/agent/`, `vessel-context.py`, `install-vessel-agent.sh`, `vessels/*.yaml` 변경 시. 점검:
   - **agent 발화 1회 이상 관찰** — 변경 후 `curl /api/vessels/<name>/health` 가 `source:'agent'` + `last_seen_sec < 30` 인지 (배포 후 5초+ 대기 필요). hermes-api 재시작 했으면 재 register 자동 처리됐는지 (token 영속화 덕에 보통 OK).
   - **commands queue/result 사이클 검증** — 임의 action 1개 (예: uptime) → queued → 5초 후 ready → exit 0
   - **임계 알림 dedup 확인** — event push 후 1h 내 같은 dedup_key 추가 push 무시되는지
   - **다른 vessel 영향** — 변경이 1개 vessel 만 영향 vs 모든 vessel. 모든 vessel 영향이면 단계적 배포 권장 (canary)
   - **token 영속화 확인** — register 후 `~/.anima/state/agent_tokens.json` 갱신, hermes-api 재시작 후 재 register 없이도 heartbeat 통과
10. **(조건부) UI 레이아웃 — Single-Shell**: 트리거 — web/·frontend/ 의 `.html`/`.js`/`.css` 변경 + iframe/shell/titlebar/탭 구조 관련. 점검: <!-- 신설 2026-05-24: Hermes "화면 안에 화면 안에 화면" 중첩 chrome 버그 -->
   - **글로벌 chrome 1겹** — titlebar·글로벌 네비·도메인 탭이 (메인 + 모든 iframe 통틀어) 정확히 1개. 모든 탭/뷰를 클릭하며 chrome MCP 스크린샷 → 중첩 0겹 **시각 확인** (boolean check 금지, 시각으로만 확정).
   - **iframe 인벤토리 + 재귀 판정** — 페이지 내 모든 `iframe[src]` 나열 → 각각 〈내부 라우트 / 셸 포함 페이지 / 자기·조상 재귀〉 판정. 전체 앱(`/`)·셸 포함 페이지 embed 발견 시 **fail**.
   - **셸 주입 멱등성** — shell.js 류가 iframe 안에서 주입을 skip 하는가(`window.self !== window.top` 가드), 이미 주입됐으면 skip 하는가. CSS 숨김 미봉책이면 P1 지적.
   - **셸 숨김 CSS 가 자기 셸 미숨김** — 중복 chrome hide-CSS 가 `body > header`/`header`/`nav` 광범위 셀렉터로 자기 titlebar 까지 숨기지 않는가(`:not(#자기셸)`/화이트리스트). hide-CSS 주입 대상이 self-page(`doc=document`)냐 iframe(`contentDocument`)이냐로 갈리므로 **자체 header 보유 sub-page 직접 진입** 시 titlebar 보임 + 자체 header 숨김 **둘 다** chrome MCP 확인 (2026-05-24 "탑 메뉴 사라짐" 사고).
   - **표시/숨김 `!important` 충돌** — 같은 요소군에 강제 표시(`display:flex !important`, 예: skin.css)와 hide-CSS(`display:none !important`)가 공존하면 specificity 로 승자가 갈려 "숨겼는데 안 숨겨짐" 발생. 한쪽(기본 표시)의 `!important` 를 빼 "숨김 우선" 계층인지 확인. chrome MCP 로 mirror 후 원본 탭이 `display:none` 인지 실측 (2026-05-24 athena 상단 탭 중복 사고).
   - 자동 grep #7 로 1차 검출 후 위 시각 검증으로 확정. 상세 원칙: `designer/references/ia_navigation.md` §6.

## 관점 8 — 통합/시스템 구축 작업 시 6차원 매트릭스 (조건부, 2026-05-06 도입)

> 추상 키워드(통합/거듭남/플랫폼/우산/통합 시스템/닫힌 사이클) 가 작업 정의에 들어간 경우만 적용. 상세는 `lessons.md` `## [process] 통합/시스템 구축 시 차원 펼치기 누락` + `## pre-check | integration-work`.

### 트리거 조건 (1개라도 충족 시 활성)

- 작업 정의에 "통합", "거듭남", "플랫폼", "우산", "unify", "integrate", "통합 시스템", "닫힌 사이클" 키워드
- 신규 우산 프로젝트 (project_polis 같은 빈 우산 + 산하 코드)
- 다중 stack/repo 를 단일 entry point 로 묶는 작업
- "사용자 가치 = 닫힌 사이클" 같은 high-level 가치 정의

### 약속 vs 작동 매트릭스 (HARD GATE — 2026-05-06 도입)

> 메타 결함 #3 — 코드 path 만들고 "거듭났다" self-claim. 사용자 가치 e2e 검증 누락 회귀 방지.

작업의 첫 답변/SDD 에 *"~를 할 수 있다"* 약속 N개를 펼쳐서:

| 약속 | 코드 path? | e2e 시연? | 사용자 체감? |
|------|----------|----------|------------|
| ... | ✅/❌ | ✅/❌ | ✅/⚠/❌ |

- *그럴싸한 형용사* (자동·즉시·자가·통합·1클릭) 약속은 chrome MCP 로 시나리오 1개씩 실연
- 1/2 미만 작동 시 fail
- 약속 자체가 첫 답변에 명시되지 않은 작업이면 skip

### 6차원 매트릭스 검증 (모두 ✅이어야 PASS)

| # | 차원 | 검증 명령 | 통과 기준 |
|---|------|---------|---------|
| 1 | 데이터 | sensor 표 → memory graph entity 진입 양방향 grep | ingest 0건 = ❌ |
| 2 | 컨테이너 | `docker ps --format '{{.Label "com.docker.compose.project"}}' \| sort -u` | 통합 멤버가 N개 project 면 마스터 compose 또는 라벨 통합 필요 |
| 3 | UI | grep cross-link 양방향 + 메인 메뉴 (`web/index.html`) 노출 | 단방향만 = ❌ |
| 4 | 운영 | 단일 명령 (`polis.sh up/down/status` 또는 `hermes.sh polis`) 존재 | 없음 = ❌ |
| 5 | 거버넌스 | audit/alert 결과 자동 채널 (텔레그램/email) 연결 | 수동 조회만 = ❌ |
| 6 | 자가 학습 | feedback 데이터 path (lesson → weight 자동 보정 등) 코드 진입 | placeholder 만 = ❌ |

→ 1건이라도 ❌면 "부분 통합" 으로 fail 처리, 보고서에 ❌ 차원과 우선순위 명시.

## 관점 7 — 운영/인프라 잔존물 (조건부)

> 마이그레이션·리브랜딩·서비스 통합 작업 시만 적용. 일반 코드 변경에는 skip.
> 자동화 스크립트: `bash ~/.anima/soul/skills/verifier/scripts/check_cleanup.sh <옛-prefix>` 우선 사용.

### 트리거 조건 (1개라도 충족 시 활성)

- compose project name 변경 (`project_X` → `hermes-X`)
- 컨테이너 이미지 이름 변경
- 디렉토리/repo 이전 (mv, subtree merge, archive)
- 외부 service 가 새 시스템에 통합
- 도메인/포트/네트워크 변경
- 환경변수 prefix 변경

**자동 감지** (verifier 진입 시 가능하면 실행):
```bash
git diff -- '*compose*.yml' | grep -E '^[+-](name:|image:|build:|ports?:|domain|hostname|environment:)' && echo "관점 7 활성화"
```

### 7-A. 옛 자원 cleanup — orphan resource 검증 (14종)

> P0 = 매번 강제 점검 (skip 시 fail). P1 = 통합/리브랜딩 시 권장. P2 = 의심 시 수동.

| 우선 | 자원 종류 | 점검 명령 | 안전 삭제 조건 |
|---|---|---|---|
| **P0** | Docker 이미지 (dangling 포함) | `docker images -a \| grep -i <옛>` | 새 이미지가 모든 컨테이너에 사용 중 |
| **P0** | Docker 볼륨 (사용 중 검증) | `docker volume ls --format '{{.Name}}' \| grep -i <옛>` | 데이터 새 볼륨 복사 완료 + tar 백업 |
| **P0** | Docker 네트워크 (gateway 검증) | `docker network inspect <옛-net> --format '{{range .Containers}}{{.Name}} {{end}}'` | 빈 출력 |
| **P0** | `.env / *.env / secrets` | `find ~/workspace -maxdepth 4 \( -name '.env*' -o -name '*.env' \) -exec grep -l -i '<옛>' {} \;` | 새 prefix 로 갱신 |
| **P0** | Caddyfile / proxy 라우팅 | `grep -rn '<옛-host>\|<옛-port>' ~/workspace/project_hermes/Caddyfile` | 옛 라우팅 0 건 |
| **P0** | Cron + launchd | `crontab -l \| grep -i <옛>` + `launchctl list \| grep -i <옛>` + `ls ~/Library/LaunchAgents/*<옛>*` | 새 시스템으로 이전 |
| **P1** | 로컬 디렉토리 | `ls -d ~/workspace/*<옛>*` | `_archived_<프로젝트>_<YYYYMMDD>/` 로 mv |
| **P1** | GitHub repo | `gh repo view <옛> --json isArchived --jq '.isArchived'` | `true` |
| **P1** | Papyrus 디렉토리 | `ls -d ~/papyrus/projects/*<옛>*` | `archives/` 로 이동 |
| **P1** | 옛 compose 파일 | `find ~/workspace -maxdepth 4 -name '*compose*.yml' -exec grep -l -i '<옛>' {} \;` | archive 또는 삭제 |
| **P1** | GitHub Actions workflow | `find . -path '*/.github/workflows/*.yml' -exec grep -l '<옛>' {} \;` | step·env·deploy target 갱신 |
| **P1** | Telegram source 태그 | `psql ... -tAc "SELECT DISTINCT source FROM telegram_logs WHERE source ILIKE '%<옛>%'"` | 새 source 로 갱신 |
| **P1** | Clio URN prefix | `bash ~/.anima/scripts/clio search '<옛>'` | 새 URN 으로 마이그레이션 또는 archive |
| **P2** | Symlink / alias | `find ~/bin ~/.local/bin -type l -lname '*<옛>*'` + `grep alias.*<옛> ~/.zshrc` | 갱신 |

**변형 매칭**: prefix 그대로 grep 만 하면 `argos` vs `Argos` vs `argos_data` vs `argos-data` 누락. `check_cleanup.sh` 가 `expand_prefix()` 로 4가지 변형(`p / p- → p_ / p_ → p- / p 제거`) 자동 시도.

→ 잔재 발견 시: 작업 보고서에 "옛 자원 N건 잔존" 명시 + 즉시 정리 또는 task 등록.

#### 7-A-X. **멀티 vessel 통합 잔재 검사 (athena-impact-check) — 권장 자동 호출** <!-- 2026-05-06 추가 -->

`check_cleanup.sh` 는 **마스터 단독** grep. vessel 측 `~/.anima/scripts/hermes-health-watch.sh` 같은 cross-vessel 동기화 스크립트의 옛 이름 잔재는 못 잡는다 (2026-05-06 hermes-core-*-1 사고).

따라서 트리거 조건 충족 시 **wrapper 1회 호출**로 마스터 + 등록된 모든 vessel 동시 검사:

```bash
bash ~/.anima/scripts/athena-impact-check.sh <옛-prefix> --vessels=all
# false positive 분리:
bash ~/.anima/scripts/athena-impact-check.sh <옛> --vessels=all --exclude-prefix=<새>
```

- `--vessels=all` — `/api/clio-agent/list` 에서 등록 vessel 자동 발견 → fallback 으로 `~/.anima/vessels/*.yaml` 중 `ssh_alias` 보유한 것
- 각 vessel 에서 동일한 `check_cleanup.sh` 실행 (anima 동기화로 모든 vessel 에 존재)
- exit code: 0=클린, 1=잔재, 2=호출 오류, 3=일부 vessel 응답 없음

**verifier 사용 흐름**: 7-A 단독 grep → 결과 잔재 0건이어도 위 wrapper 1회 추가 → vessel 잔재까지 0건 확인 후에야 PASS.

### 7-B. 인접 시스템 부수 효과 — 응답 가공 + active 인시던트 전수

새 시스템 도입으로 인접 시스템에 (a) 새 인시던트, (b) **응답 가공 로직 결함** (resolved 인시던트 필터링 누락 등), (c) 작업 무관 stale 인시던트가 있는지 확인.

| 우선 | 인접 시스템 | 점검 방법 | 임계값 |
|---|---|---|---|
| **P0** | 모니터링 active 인시던트 (전수) | argos state.json 직접 + `curl /api/.../argos` | 작업 시작 후 새로 생긴 + 작업 영역 내 stale 모두 보고 |
| **P0** | **응답 가공 로직** (server.js 등) | 새 시스템 데이터를 가공·표시하는 인접 코드 grep — `state filter`, `scope filter`, 정렬, 라벨 매칭 | resolved/auto_fixed 누락, 잘못된 라벨 매칭 0건 |
| **P0** | API health | hermes-api / 인접 서비스 health endpoint | 200 OK |
| **P0** | 로그 에러 5분 윈도우 | `docker logs <서비스> --since 5m \| grep -iE "error\|fail\|exception"` | error 0 건 (이전부터 있던 건 제외) |
| **P1** | 시스템 이벤트 | `~/logs/system/docker-events.log` 최근 5분 | 비정상 stop/restart 없음 |
| **P1** | Clio recent | `clio recent --hours=1 \| grep <인접>` | 새 entity 정상 등록 |

→ 새 인시던트/에러 발견 시: (a) 본 작업 직접 원인이면 즉시 수정, (b) 무관해도 보고서에 명시 + task 등록.
→ **응답 가공 로직 결함**은 본 작업 직접 원인 — 즉시 수정 (2026-05-05 server.js incident state filter 사례).

### 7-C. 응답 스키마 사전 확인 — 키 가정 금지 (P0)

외부 시스템 응답을 검증할 때 **키 매칭 전에 전체 페이로드를 먼저 본다**.

```bash
# ❌ 잘못된 패턴 — 키 가정 후 매칭
curl ... | python3 -c "import json,sys; d=json.load(sys.stdin); print(d.get('container',{}).get('State'))"
# → 만약 server 가 'status' (소문자) 반환하면 None 출력. 코드 버그로 오인.

# ✅ 올바른 패턴 — 전체 페이로드 보기
curl ... | python3 -m json.tool | head -40
# 또는: curl ... | jq .
# → 정확한 키 이름 확인 후 매칭
```

**규칙**: None / null / 빈 값이 두 번 이상 반복되면 **응답 스키마부터 의심**, 코드 버그 가설은 후순위. (2026-05-05 task #13 false positive 사례)

### 7-D. 데이터 흐름 끝-끝 1사이클 (P0)

마이그레이션 후 "쓰기 → 저장 → 읽기 → 가공 → 알림" 한 사이클을 직접 확인.

| 단계 | 예시 패턴 (argos 사례) |
|---|---|
| 새 시스템에 데이터 쓰기 | 새 서비스가 입력 1건 처리 (예: argos probe 1회) |
| 영속화 확인 | 새 볼륨/DB 갱신 시각 (예: `/shared/argos-state.json`) |
| 외부 인터페이스 읽기 | API 응답에 그 데이터 노출 (예: `curl /api/system/argos`) |
| 응답 가공 검증 | 가공 코드(server.js 등) 가 정확한 필드 반환 (resolved 필터링 등) |
| 호스트/볼륨 마운트 | 호스트 path 에 파일 생성 (예: `~/logs/app/argos/events-*.jsonl`) |
| 알림 채널 | 텔레그램/email 1건 도달 |

→ 사이클 1번이라도 깨지면 fail.

### 7-E. 의심 가설 검증 순서 — 내 검증 스크립트부터 의심하라

작업 후 응답·상태가 이상하면 다음 순서로 가설 검증:
1. **내 검증 스크립트 자체** — 키/파싱/오타 (`python3 -m json.tool` 로 전체 페이로드 보기)
2. **인접 시스템의 응답 가공** — 우리 변경 정상이지만 표시 시스템(api server 등)이 잘못 가공
3. **race condition / 시작 직후 일시 상태** — 60초 후 재확인
4. **그 이후에야 우리가 만든 변경 자체 의심**

→ 1번을 건너뛰고 4번으로 점프해서 task 잘못 등록한 사례 1건 (2026-05-05 task #13).
이 5단계는 **체크리스트가 아니라 절차 가이드**. 체크박스에 넣지 않는다.

### 7-F. 추가 검증 (회고 보강)

회고에서 미흡했던 메타 관점 4건:

- **롤백 계획**: 옛 자원을 삭제하기 전에 "**복구 가능 윈도우** N일" 명시. 7-A P1·P2 자원은 즉시 삭제 대신 archive 후 N일 보존.
- **외부 API 계약**: 텔레그램 봇·다른 vessel·사용자 북마크 등 외부 caller 가 깨졌나? `tg-log-send.sh --source=` 태그·webhook URL·HERMES_LOG_URL hardcoded 검색.
- **문서 동기화**: `grep -r '<옛-prefix>' ~/papyrus ~/workspace --include='*.md' --include='*.yaml'` — 아키텍처.md / _knowledge.md / README 의 옛 이름 잔존.
- **권한/secrets 이전**: 새 시스템이 옛 시스템의 secret/token 을 제대로 받았나? `secrets.yaml` 의 옛 키 잔존.

## 관점 7 체크리스트 (트리거 충족 시만 펼치기)

<details>
<summary>📋 마이그레이션/통합 작업 체크리스트 (P0 필수 / P1 권장 / P2 의심 시)</summary>

**P0 — 매 마이그레이션·통합 작업 필수 (1건이라도 fail = 작업 fail)**:
- [ ] 7-D 데이터 흐름 끝-끝 1사이클 1번 성공
- [ ] 7-A Docker 볼륨 — 데이터 손실 위험 0
- [ ] 7-B 모니터링 active 인시던트 — 작업 영역 내 stale 모두 보고
- [ ] 7-B 응답 가공 로직 — resolved/auto_fixed 필터, 라벨 매칭 정상
- [ ] 7-C 응답 스키마 — `python3 -m json.tool` / `jq .` 로 전체 페이로드 본 적 있음
- [ ] 7-A Docker 이미지 (dangling 포함) — 새 이미지로 모두 교체
- [ ] 7-A Docker 네트워크 — 미참조
- [ ] 7-A `.env` / secrets — 새 prefix 로 갱신
- [ ] 7-A Caddyfile/proxy — 옛 라우팅 0 건
- [ ] 7-A Cron + launchd plist — 새 시스템으로 이전
- [ ] 7-B API health — 200
- [ ] 7-B 로그 에러 5분 — 0 건

**P1 — 통합/리브랜딩 권장 (보고서 명시 + task 등록 필수, fail 은 아님)**:
- [ ] 7-A 로컬 디렉토리 — `_archived_<프로젝트>_<YYYYMMDD>/` 이동
- [ ] 7-A GitHub repo — `gh repo archive`
- [ ] 7-A Papyrus 디렉토리 — `archives/` 이동
- [ ] 7-A 옛 compose 파일
- [ ] 7-A GitHub Actions workflow
- [ ] 7-A Telegram source / Clio URN prefix
- [ ] 7-B 시스템 이벤트 / Clio recent
- [ ] 7-F 문서 동기화 — `grep -r '<옛>' ~/papyrus ~/workspace --include='*.md'`
- [ ] 7-F 외부 API 계약 — webhook / hardcoded URL
- [ ] 7-F 권한/secrets 이전

**P2 — 의심 시 수동 (skip 시 회고에 기록)**:
- [ ] 7-A Symlink / alias / shell rc
- [ ] 7-F 롤백 계획 — N일 보존 명시
- [ ] (DNS / k8s / terraform / S3 / Redis prefix — 인프라에 해당 시)

**자동화 우선**: 위 항목 대부분은 `bash ~/.anima/soul/skills/verifier/scripts/check_cleanup.sh <옛-prefix>` 가 한 번에 점검.

</details>


## 자동 grep — 7 패턴 1분 점검 (2026-05-05 도입, 2026-05-24 #7 Single-Shell 추가)

verifier 호출 시 첫 단계로 다음 grep 을 실행하여 흔한 7 패턴을 1분 안에 검출. caught 3회+ 누적 시 패턴 졸업·제거.

```bash
# 1. Shell injection 잠재 — exec/system 의 string interpolation
grep -rnE "exec\(['\"\\\`]" workspace/ ~/.anima/scripts/ | grep -v node_modules | grep -v "execFile" | head -10

# 2. ID 약한 RNG
grep -rnE "Math\.random\(\)" workspace/ ~/.anima/scripts/ | grep -v node_modules | head -10

# 3. Cross-fs mv (tmp → 다른 마운트)
grep -rnE "mv\s+/tmp/" workspace/ ~/.anima/scripts/ | head -10

# 4. SQL column type 가정 흔적 (to_timestamp / parseInt 등)
grep -rnE "to_timestamp\(.*/.*1000\)" workspace/ | head -10  # ms epoch 가정
grep -rnE "started_at|created_at" workspace/ --include="*.sql" --include="*.js" | grep -i "parseInt\|Number\(" | head -10

# 5. 캐시 TTL 후 invalidation 미고려
grep -rnE "CACHE_TTL|cache_ttl" workspace/ | head -10  # 캐시 코드 스폿 → 옆에 ?fresh / invalidate 가 있나?

# 6. SDD 비기능 명세 누락 — SDD 의 "수용 기준" 항목 vs 실제 구현 grep
ls ~/papyrus/projects/*/SDD/*.md 2>/dev/null | head -5  # SDD 위치 확인
# 각 SDD 의 ## 수용 기준 항목을 펼쳐 코드에서 grep 해 매치 확인

# 7. Single-Shell 위반 — 셸 포함 페이지를 iframe 으로 재귀 embed (중첩 chrome)
#    셸(titlebar/글로벌 네비/도메인 탭) 가진 페이지를 다른 셸 안에 끼워넣으면 "화면 안에 화면" N겹.
grep -rnE "iframe[^>]*src=[\"'](/|/ui/index|/ui/[^\"']*\.html)" workspace/ --include="*.html" --include="*.js" | grep -v node_modules | head -10  # 전체 앱/셸 포함 페이지 embed 의심
grep -rln "contentDocument\|중복.*chrome\|chrome 중복\|hide-subtabs\|__SHELL_INJECTED\|self !== window.top" workspace/ --include="*.js" | grep -v node_modules | head -10  # 이미 미봉책으로 막고 있는 신호
grep -rn "body > header" workspace/ --include="*.js" --include="*.css" | grep -v ":not" | grep -v node_modules | head -10  # 광범위 셸 숨김 — 자기 titlebar 까지 숨겨 "탑 메뉴 사라짐" (2026-05-24 athena 사고). header/nav element 셀렉터 hide 도 동일 의심.
```

위 7 grep 결과를 종합하여 pattern 별 P0/P1/P2 판정. 결과 0 이면 PASS, 매치 있으면 file:line 인용 + 우선순위.
**7번 매치 시**: grep 만으로 끝내지 말 것 — chrome MCP 로 해당 화면의 모든 탭을 클릭하며 스크린샷 → 글로벌 chrome 이 1겹인지 **시각 확인** (중첩은 시각으로만 확정됨). `document.querySelectorAll('#titlebar, nav.tabs, .domain-bar').length > 1` 이면 fail.

**상세 6 패턴**: `~/.anima/soul/memory/lessons.md` `## [process] verifier 지적 6 패턴 — 코드 작성 시 자동 회피` 항목 참조.

## 과거 교훈 활용 (필수 체크리스트)

- `~/.anima/soul/memory/lessons.md`의 `technical` 항목 = 반드시 확인할 기술적 실수 패턴
- `~/.anima/soul/memory/developer_patterns.md`의 "반복 실수/함정" = 자주 발생하는 문제
- 이 항목들에 해당하는 문제가 코드에 있으면 **반드시 fail**

## 실행 절차

### 1단계: 컨텍스트 수집
- `~/papyrus/projects/{프로젝트}/아키텍처.md` 읽기 (개요, 기술스택, 핵심 모듈)
- `~/papyrus/projects/{프로젝트}/스펙.md` 읽기 (프로젝트 취지)
- `~/papyrus/projects/{프로젝트}/_knowledge.md` 읽기
- `~/.anima/soul/memory/lessons.md` — technical, process, approach 교훈
- `~/.anima/soul/memory/developer_patterns.md` — 함정/패턴
- `~/.anima/soul/memory/preferences.md` — 코딩 컨벤션

### 2단계: 변경사항 분석
- `git diff HEAD~1 --name-only` — 실제 변경 파일
- `git diff HEAD~1 --stat` — 변경 통계
- `git log --oneline -10` — 최근 커밋 이력
- 변경 파일의 코드를 직접 읽고 분석

### 3단계: 검증 관점 적용 — 0~6 은 모두, 7 은 트리거 충족 시
- 0~6 관점: 모든 작업에 적용
- 7 관점: 트리거 조건 (compose name, 이미지, 디렉토리/repo, service 통합, 도메인/포트, env prefix 변경) 1개라도 충족 시 활성. `git diff` 자동 감지 가능하면 사용.
- 각 관점별로 문제 유무 확인
- 과거 교훈의 실수 패턴 반복 체크
- 카드 설명의 수용 기준 충족 여부 확인

### 4단계: 판정
- **pass**: 심각한 문제 없고, 교훈 실수 패턴 반복 없음
- **fail**: 하나라도 심각한 문제 있거나, 교훈 반복

### 5단계: 피드백
- **fail 시**: `lessons.md`에 교훈 기록 (category + title + 상황 + 잘못한 점)
- **fail 2회+ 시**: `developer_patterns.md`에 함정 추가
- **pass 시**: `_knowledge.md`에 설계 결정 기록, /work_report 호출

## 출력 형식

### 독립 사용 시
마크다운으로 리뷰 결과를 직접 표시:
```markdown
## 검증 결과: ✅ Pass / ❌ Fail

### 검증 관점별 결과
| 관점 | 결과 | 비고 |
|------|------|------|
| 프로젝트 취지 | ✅ | ... |
| 코드 품질 | ✅ | ... |
| ... | ... | ... |

### 발견된 이슈
- [이슈 설명]

### 교훈 반영
- [적용한 교훈 / 새로 발견된 교훈]
```

### 칸반 파이프라인 사용 시
반드시 아래 JSON 형식으로만 출력:
```json
{"verdict": "pass 또는 fail", "review_note": "리뷰 상세 내용 (검증 관점별 결과)", "issues": ["이슈1", "이슈2"], "lesson_category": "technical 또는 process 또는 approach", "lesson_title": "교훈 제목"}
```
- pass 시: lesson_category와 lesson_title은 빈 문자열
- fail 시: 반드시 lesson_category와 lesson_title을 채워라

### 작업 완료 전 필수 수행사항
1. **pass 시**: /work_report 스킬을 호출하여 리뷰 통과 보고서를 작성해라
2. **review_note를 상세하게 작성**: 검증 관점별 결과를 구체적으로 기술해라

## 검증 기준
- [ ] 프로젝트 아키텍처와 스펙을 먼저 읽었는가
- [ ] git diff로 실제 변경 파일을 확인했는가
- [ ] 0~6 관점을 모두 확인했는가
- [ ] 관점 7 트리거 조건 1개라도 충족 시 — P0 항목 모두 확인했는가? (`bash scripts/check_cleanup.sh <옛-prefix>` 1회 실행 권장)
- [ ] 과거 교훈(technical)과 함정 목록을 체크했는가
- [ ] fail 시 교훈 카테고리와 제목을 기록했는가
- [ ] pass 시 work_report를 작성했는가

## Clio 컨텍스트 활용 (L4 원칙)

이 스킬은 L4 Agent Consumption 레이어에 속한다. 작업 시작 시 다음을 따른다.

1. **컨텍스트 로드**: UserPromptSubmit 훅이 주입한 `[Clio Brief]` 블록이 있으면 먼저 읽어 관련 entity/events/reports를 파악한다. 없으면 `curl -s /api/clio/brief?q=<핵심키워드>` 또는 `bash ~/.anima/scripts/clio ask <키워드>` 로 조회.
2. **결과 기록**: 스킬이 만들어내는 주요 산출물(보고서, decision, incident 등)은 Clio에 URN 등록 (clio-postwrite-hook.sh 자동 또는 `clio new --kind=... --urn=...` 명시).
3. **L1/L2 직접 접근 금지**: Shield-DB(intel_items 등), Neo4j, JSONL에 직접 read/write하지 않는다. `/api/clio/*` (L3 intelligence API) 경유.
4. **Clio 없을 때**: graceful degradation (브리프 비어있으면 선행 보고서 scan 등 폴백). 기본 기능은 Clio 의존 없이 돌아가야 하나, Clio 있으면 품질 향상.

상세: persona.md "Clio 기반 에이전트 원칙" 섹션, 아키텍처.md "4계층 레이어 아키텍처" 섹션.
