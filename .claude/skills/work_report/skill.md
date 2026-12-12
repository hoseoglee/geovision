---
urn: urn:anima:doc:anima:skill
id: 01KNYHAFGWS4J6064TTXZV7XM7
name: work_report
description: |
  작업 결과 보고서를 마크다운 형식으로 생성하여 ~/papyrus/records/에 저장하고 텔레그램으로 알림을 전송한다.
  보고서는 라이프사이클(draft → in_progress → completed)을 따르며, 작업 시작 시 draft를 생성하고 중간 업데이트를 거쳐 완료 시 최종 확정한다.
  트리거: "작업 보고서 작성", "보고서 작성해", "work report", "완료보고", "완료보고서", "작업 결과 정리", "보고서 써줘"
  이메일 트리거: "보고서 회사 메일로 보내줘", "메일로 보내", "이메일로 보내줘", "보고서 메일"
  DO NOT TRIGGER: 단순 작업 요약 질문("뭐 했어?"), 주간 보고서(→ weekly_report), 핸드오프(→ handoff), 반성/리뷰/개선점(→ reflection)
user_invocable: true
---
# Work Report Skill — 라이프사이클 기반

## 사용자에게 주는 가치
- **세션이 끊겨도 작업 기록이 남는다 (draft 라이프사이클)**
- **텔레그램으로 완료 알림 — 보고서+요약이 폰에 자동 도착**
- **회고가 교훈이 되어 같은 실수 반복 방지**


보고서는 **작업 시작 시 생성**되고, **중간에 업데이트**되며, **완료 시 확정**된다.
세션이 중간에 끊겨도 draft/in_progress 상태의 보고서가 papyrus에 남아 기록이 유실되지 않는다.

## 보고서 상태 (status)

| status | 의미 | 텔레그램 알림 |
|--------|------|-------------|
| `draft` | 작업 착수, 요청사항+계획만 기록 | 없음 |
| `in_progress` | 주요 마일스톤 달성 시 업데이트 | 없음 |
| `completed` | 작업 완료, 회고/통계 포함 | 보고서 첨부 전송 |
| `abandoned` | 중단/포기된 작업 | 없음 |

## 자동 트리거 규칙

| 이벤트 | 동작 |
|--------|------|
| 사용자가 작업 요청 (코드 수정, 기능 개발 등) | **draft 생성** |
| 주요 마일스톤 (브랜치 머지, 빌드 성공, 주요 기능 구현) | **in_progress 업데이트** |
| 주제 전환 감지 | 현재 보고서 **completed** → 새 주제 **draft** |
| "끝", "완료", "done" 선언 | **completed** 처리 |
| 배포/커밋 완료 (코드 작업) | **completed** 처리 |
| 세션 종료 감지 (컨텍스트 한계 등) | 현재 상태 그대로 유지 (draft/in_progress) |

## 경량 작업 예외 (draft 생성 안 함)

다음은 보고서를 생성하지 않는다:
- 파일 변경 0개인 단순 대화/질문
- 코드 수정 없이 정보만 제공
- 5분 이내 소작업 (설정 변경, 단순 조회)
- 사용자가 명시적으로 보고서 불필요 표시

## 세션 시작 시 미완료 보고서 확인

새 세션 시작 시 `~/papyrus/records/`에서 `status: draft` 또는 `status: in_progress`인 보고서를 검색한다:
```bash
grep -rl "^status: \(draft\|in_progress\)" ~/papyrus/records/*.md 2>/dev/null | head -5
```
- 미완료 보고서가 있으면: "미완료 보고서가 있습니다: {파일명} ({status})" 알림
- 이어서 작업하면 해당 보고서를 업데이트
- 포기하면 `status: abandoned`로 변경

---

## Phase 1: Draft (작업 시작)

작업 착수 시 즉시 실행한다. 빠르게 기록만 남기는 것이 목적이므로 **최소한의 정보만** 작성한다.

1. **Vessel ID 확인**:
   - `~/.anima/vessels/local/{adapter}.yaml`에서 location, machine, tool을 읽는다.
   - `python3 -m hermes_client instance get`을 실행하여 동적 인스턴스 번호를 가져온다 (Hermes 우선, 로컬 폴백). Vessel 파일의 instance 값은 사용하지 않는다.

2. **현재 시각 확인**:
   ```bash
   date "+%Y-%m-%d %H:%M"
   ```

3. **clio 상태 표시** (선택, 실패해도 무시):
   ```bash
   ~/.anima/scripts/clio self 2>/dev/null || true
   ```
   - 현재 vessel의 entity 통계를 한 줄로 출력 (예: `📊 clio: 보유 entity N개 (skill X, doc Y, report Z)`).
   - clio CLI가 없거나 실패하면 조용히 건너뛴다.
   - **vessel 환경 (clio-agent-config.env 존재)**: silent skip. graph-only 명령이라 의미 없음. 호환됨.

4. **선행 보고서 미완료 항목 자동 로드** (2026-04-17 신설 — "선행 보고서 우선 스캔" persona 규칙 이행):

   프로젝트 관련 작업이면 같은 프로젝트의 최근 보고서 3개를 스캔하여 **사용자 가치 정의**와 **미완료/다음에 할 일** 섹션을 읽어 현재 요청과의 연결성을 확인한다. 같은 실수 반복(연쇄 사고) 예방.
   ```bash
   PROJECT="{프로젝트명}"   # 예: project_hermes. 일반 작업이면 건너뛴다
   if [ -n "$PROJECT" ]; then
     RECENT=$(ls -t "$HOME"/papyrus/records/*"${PROJECT}"*.md 2>/dev/null | head -3)
     for f in $RECENT; do
       echo "=== $(basename "$f") ==="
       # AI가 이해한 요청사항 (사용자 가치 힌트)
       awk '/^## AI가 이해한 요청사항/{p=1;next} /^##[^#]/{p=0} p' "$f" | head -5
       # 다음에 하면 좋을 작업
       awk '/^## 다음에 하면 좋을 작업/{p=1;next} /^##[^#]/{p=0} p' "$f" | head -8
       # 미검증 섹션이 있으면
       awk '/^### 미검증|^## 미완료|^### 미수정/{p=1;next} /^##[^#]/{p=0} p' "$f" | head -5
     done
   fi
   ```
   - 발견된 미완료 항목이 현재 요청과 **같은 주제**면: draft의 "작업 계획"에 "선행 보고서 N의 항목 M 연결" 명시
   - 사용자 가치 정의가 선행 보고서에 이미 있으면 draft의 "AI가 이해한 요청사항"에 **그 정의를 인용**하고 현재 요청이 그 가치의 어느 부분인지 명시
   - 선행 보고서가 전혀 없으면 건너뛴다

5. **Draft 보고서 생성**:
   - 작업명을 한글로 간결하게 정한다.
   - 파일명: `yyyy-mm-dd-hh-mm_{작업명}.md`
   - 저장: `~/papyrus/records/`

   ```markdown
   ---
   tags: [report]
   date: yyyy-mm-dd
   status: draft
   started_at: "yyyy-mm-dd HH:MM"
   updated_at: "yyyy-mm-dd HH:MM"
   vessel: [vessel ID]
   project: [관련 프로젝트명 또는 생략]
   ---
   # 작업 결과 보고서

   **상태**: 🟡 진행 중
   **Vessel**: [vessel ID] @ [hostname]
   **프로젝트**: [프로젝트명 또는 "일반"]
   **시작**: yyyy-mm-dd HH:MM

   ## AI가 이해한 요청사항
   [사용자 요청 요약]

   ## 작업 계획
   1. [계획 1]
   2. [계획 2]

   ## 작업 내용
   (진행 중...)

   ## 작업 결과
   (진행 중...)
   ```

6. **Git 커밋** (push 안 함, 로컬 기록만):
   ```bash
   cd ~/papyrus && git add records/{파일명} && git commit -m "report: draft - {작업명}"
   ```

7. **Clio 컨텍스트 자동 로드** (B8 — clio 통합):
   ```bash
   ~/.anima/scripts/clio recent --hours=6 | head -30        # 최근 작업 인지
   ~/.anima/scripts/clio touch ~/papyrus/records/{파일명}    # 새 보고서를 그래프에 등록
   ```
   draft 생성 직후 위 두 명령을 실행. 최근 6시간 내 다른 작업과 중복/연관 가능성을 즉시 인지하고, 새 보고서를 clio registry에 등록한다 (orphan 방지).

---

## Phase 2: In-Progress Update (중간 업데이트)

주요 마일스톤 달성 시 기존 보고서를 업데이트한다.

**트리거 시점**:
- 브랜치 머지 완료
- 빌드/테스트 통과
- 주요 기능 구현 단위 완료
- 에러 해결 후 정상 동작 확인
- 작업 방향이 크게 변경된 경우

**업데이트 내용**:
1. `status: in_progress` (draft에서 첫 업데이트 시 변경)
2. `updated_at` 갱신
3. `## 작업 내용` 섹션에 완료된 항목 추가
4. `## 작업 결과` 섹션에 중간 결과 기록

**Git 커밋**:
```bash
cd ~/papyrus && git add records/{파일명} && git commit -m "report: update - {작업명}"
```

---

## Phase 3: Completed (작업 완료)

작업 종료 시 보고서를 최종 확정한다. 기존 work_report의 전체 절차를 실행한다.

### 3-0. 완료 후 검증 (Post-Completion Verification)

보고서 확정 전에 수행:
- **작업 유형 판정**: 마이그레이션, 장애복구, 배포/릴리즈, 일반 개발 중 어디에 해당하는지 판단
- **마이그레이션**: 감시 시스템 자체 정상 동작 확인 → 인시던트 0개 확인 → 외부 API 연동 확인 → 환경 차이 전수 점검
- **장애복구**: 원래 실패 기능 정상 확인 → 인접 기능 사이드이펙트 확인 → 모니터링 5분 관찰
- **배포/릴리즈**: 핵심 API 정상 → UI 렌더링 확인 → 로그 에러 없는지
- **Docker 빌드 포함 시**: `docker run --rm --entrypoint cat <image> <변경파일>`로 실제 반영 확인
- **일반 개발**: 테스트 통과 → 빌드 성공 (해당 시)
- 검증에서 문제 발견 시 **먼저 수정 후** 보고서를 확정한다
- 검증 결과를 보고서의 "작업 결과" 섹션에 포함

#### 3-0-FOLLOWUP. 직전 보고서 후속 처리 자가 점검 (HARD GATE)

> 2026-05-06 추가 — 같은 패턴 2회 반복 후 hard gate. lessons.md `[process] 정리 점검은 1차 + 2차 두 번 돌려야 한다` 참조.

같은 프로젝트의 직전 보고서 (가장 최근 1건) 의 `## 다음에 하면 좋을 작업` 섹션을 읽고, 항목별로 다음을 자가 답변 + 보고서에 명시:

```bash
PROJECT="{이번 프로젝트명}"
PREV=$(ls -t "$HOME"/papyrus/records/*"${PROJECT}"*.md 2>/dev/null | head -1)
if [ -n "$PREV" ] && [ "$PREV" != "$REPORT_FILE" ]; then
  awk '/^## 다음에 하면 좋을 작업/{p=1;next} /^##[^#]/{p=0} p' "$PREV"
fi
```

각 후속 항목에 대해:
- (a) **이번 세션 처리 가능?** (작은 수정·1줄 추가·기존 도구 호출 = YES) — YES 면 **즉시 처리** 후 commit. "보고서 등록만" 금지
- (b) **이번 세션 무관?** — 명시적 분리 (다음 세션 또는 별도 작업 단위) → **3-1-TODO 에서 `~/papyrus/todo/` 에 등록** (보고서에만 남기지 않음)
- (c) **이미 처리됨** — 보고서에 처리 위치 (commit hash) 명시

**검증 기준**: 후속 N개 중 (a) 처리 가능했는데 처리 안 한 항목 0건 이어야 completed. 1건이라도 있으면 처리 후에만 completed.

**금지 표현**: "100% 깨끗", "100% 성공", "완전 끝" — 사용자 점검 시 거짓일 가능성 높음. 대신 "추가 점검 권장" / "후속 N건 별도 작업으로 분리" 같이 안전 마진 명시.

### 3-0-HARD. UI 수정 감지 시 Chrome MCP 브라우저 검증 (HARD GATE — 생략 금지)

> 승격된 persona 규칙 "웹 UI 개발 후 브라우저 검증 필수" 가 2026-04-09, 2026-04-10, 2026-04-22, 2026-04-24 4회 사문화되어 work_report 스킬의 **hard gate** 로 내장. curl/API 검증으로 대체 금지.

**자동 감지 조건** — 아래 중 하나라도 해당하면 이 gate 가 적용된다:
```bash
CHANGED=$(cd <해당 repo> && git diff --name-only HEAD~1 HEAD 2>/dev/null; git diff --name-only HEAD 2>/dev/null)
UI_CHANGED=$(echo "$CHANGED" | grep -E '\.(html|css|tsx?|jsx?|vue|svelte)$|web/|frontend/|static/' | head -1)
```
`UI_CHANGED` 가 비어있지 않으면 반드시 다음 시퀀스를 실행한 뒤에만 completed 선언:

1. **ToolSearch** 로 chrome MCP 도구 로드:
   `select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__tabs_create_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__javascript_tool,mcp__claude-in-chrome__read_console_messages`
2. **tabs_context_mcp** (createIfEmpty:true) → 탭 ID 확보
3. **navigate** 로 수정된 페이지 URL 이동 (사용자에게 URL 이 불명확하면 물어봄)
4. **javascript_tool** 으로 주요 인터랙션 시뮬레이션:
   - 새로 추가/수정한 요소의 DOM 존재 여부 확인
   - 클릭/입력 등 핵심 사용자 동작 자동 실행
   - 렌더 결과(텍스트, 테이블 행 수, 에러 배너) 캡처
5. **read_console_messages** `onlyErrors:true` 로 Uncaught 에러 확인 — **0건** 이어야 pass
6. **재현 버그 발견 시** 보고서 확정 전에 **수정 + 재검증** 루프. skip 금지.

**Chrome MCP 불가능한 상황** (연결 실패, 사용자가 브라우저 안 띄운 상태 등):
- 사용자에게 1회 *"브라우저 검증을 위해 Chrome MCP 확장을 켜주세요"* 요청
- 응답 대기 없이 curl 검증만 했다면 보고서에 `⚠ 브라우저 검증 미수행` 배지를 반드시 frontmatter `verification_skipped: true` 로 명시
- 사용자가 "그래도 확정해" 라고 명시적으로 말했을 때만 skip 인정. 그 외엔 draft/in_progress 상태로 남겨둔다.

**pass 기준**:
- 수정한 핵심 요소가 실제 DOM 에 렌더됨
- 콘솔 에러 0건 (이전 세션부터 있던 기존 에러는 기록하되 pass 가능)
- 상호작용이 의도대로 동작 (클릭 → fetch → 결과 렌더 등 end-to-end)

**결과 기록**: 보고서 "검증 (Chrome MCP 실 브라우저)" 섹션에 표/JSON 으로 포함. 이 섹션 없이 completed 선언 금지.

### 3-0-HARD-DESIGNER. UI 수정 시 designer 자기 검토 (HARD GATE — 자동 spawn 강제)

> 사용자 2026-04-25: "설계 구현 검증단계에서 디자이너가 검토 하고 있는지 확인해줘"
> **2026-05-06 강화 (5회차 사문화 후)**: 체크리스트만으로는 매번 잊음 (2026-04-09, 04-10, 04-22, 04-24, 04-25, 05-06). designer agent 를 **자동 spawn** 하여 사용자 관점 평가 강제. 응답 받기 전 completed 차단.

**자동 트리거 조건**: 3-0-HARD 의 `UI_CHANGED` 와 동일.

**자동 강제 단계** (생략 시 work_report completed 차단):

1. **chrome MCP screenshot** 핵심 페이지 1-3장 확보 (`save_to_disk: true`)

2. **designer agent 자동 spawn** (Agent 도구로 호출, 응답 받기 전 completed 차단):
   ```
   Agent({
     description: "designer 자기 검토 — 사용자 관점 자동 평가",
     subagent_type: "general-purpose",
     prompt: `너는 디자이너다. 다음 페이지의 screenshot 들을 사용자 관점으로 평가하라.
     screenshot 경로: <save_to_disk 결과 경로들>
     평가 항목 (각 항목에 ✅/⚠/❌ + 한 줄 근거):
     1. 5초 룰 — 처음 본 사용자가 "이 페이지가 뭐 하는 곳인지" 5초 안에 이해?
     2. 정보 중복 — 다른 영역과 같은 메뉴/링크 중복 노출 없나?
     3. 영역 가려짐 — 어느 컴포넌트가 다른 위에 겹쳐 가려지나?
     4. 도메인 일관성 — hermes/athena 가 같은 디자인 언어를 쓰나?
     5. 다음 행동 명확 — 사용자가 다음에 뭘 해야 할지 명확한가?
     6. 인터랙션 완결성 5요소 — 클릭 요소에 action/state/navigate/arrival/back 다 있나?
     7. 비주얼 균형 — hero/카드/표/여백·타이포 위계 시선 흐름 자연스러운가?
     절대 금지: '잘 됐다' 일반론. 모든 평가에 구체적 위치 + 권장 변경 1줄.`
   })
   ```

3. **응답 분석**: ⚠/❌ 1건 이상이면 **즉시 fix** 후 재 spawn 루프. 0건일 때만 completed.

4. **결과 기록**: 보고서의 `## 검증 (designer 자동 자기 검토)` 섹션에 agent 응답 전문 + 적용한 fix 명시.

**자동화 우회 금지**: "screenshot 만 보고 직접 판단" 패턴 = 5회 사문화 원인. 반드시 별도 agent 호출.

**미스 자동 검출**: completed 직전 `bash ~/.anima/scripts/check-designer-review.sh "$REPORT_FILE"` 실행. exit 1 이면 차단.

### 3-0-HARD-E2E. 사용자 시나리오 e2e 검증 (HARD GATE — 생략 금지)

> 2026-05-06 추가 — 멀티 터미널 세션 시스템 구축 후 *"e2e 테스트 함?"* 사용자 지적. CLI 출력 + API 200 응답 = "통합 테스트" 자기 합리화 후 work_report completed. 단위/시뮬레이션 ≠ e2e. lessons.md `[process] e2e 테스트 누락 — 단위 테스트로 자기 합리화` 참조.

**자동 트리거 조건** — 아래 중 하나라도 해당하면 적용:
- 새 기능/스킬/엔드포인트 추가
- 자동화 추가 (cron, hook, 워치독, 스케줄러)
- hooks/SKILL.md/settings.json 수정
- "트리거", "자동", "감지", "주입" 류 키워드가 작업 설명에 있음
- 변경 코드량 > 100줄

**자동 조건 — Caddyfile / api/server.js / web/*.js 변경 시 추가 검증 (2026-05-13 Phase 2)**:
- `git diff --name-only HEAD~1 HEAD | grep -E 'Caddyfile|api/server\.js|^web/.*\.js$'` 결과가 비어있지 않으면 **자동 적용**.
- 추가 의무:
  1. **`clio audit-routes` exit 0 확인** (mismatch 0 건). 0 이 아니면 보고서에 `routing_mismatch: <건수>` 명시 + 후속 fix task 등록.
  2. **외부 URL 1회 e2e** — Caddy 경유 응답 200 확인 (`curl -sf https://anima-hermes.duckdns.org/api/<변경된 path>`). 컨테이너 직접 응답으론 PASS 금지.
- 박제 근거: `~/papyrus/projects/project_hermes/clio_영향_그래프_MVP_계획서.md` Phase 3 (7-2).

**e2e 정의** (좁게 해석 금지):
> "단위 테스트가 OK"가 아니라 "**사용자 환경에서 의도한 시나리오 1개 이상 실제 실행 → 의도한 결과 관찰**"

**검증 절차**:

1. **시나리오 정의** — 사용자가 이 기능을 어떻게 쓸지 1줄 시나리오. 예:
   - "다른 터미널에서 'sessions 뭐해' 라고 묻는다 → 스킬 트리거 → 응답 받는다"
   - "AskUserQuestion 발동 세션 생기면 다른 세션에서 '결정 필요?' 시 잡힌다"
   - "1분 지나면 cron 이 sessions-cleanup.sh 를 실제 발화한다"

2. **자동화 검증 — 발화 1회 이상 관찰 필수**:
   - cron: `tail -f $LOG` 또는 `mtime > 등록 시각` 으로 실제 발화 1회 확인
   - hook: 실제 이벤트 발생 후 결과 파일/stderr 변화 관찰
   - watchdog: kill 후 자동 재시작 1회 관찰
   - **등록만 확인 금지** (`crontab -l | grep` 으로 끝내지 말 것)

3. **Skill/Agent 트리거 검증 — 실제 invoke 1회 이상**:
   - Skill 도구로 직접 invoke (`Skill(skill="<name>", args="<test>")`) 호출 → 응답 관찰
   - 트리거 키워드 매칭 시 자동 활성화 되는지 (가능하면 실제 다음 turn 에 사용자 발화 시뮬)
   - **SKILL.md 등록만 확인 금지** (`ls ~/.claude/skills/` 만으로 끝내지 말 것)

4. **데이터 흐름 — 끝-끝 1 사이클**:
   - 입력 → 처리 → 저장 → 조회 → 출력 의 **모든 단계** 1회 통과
   - 중간 단계만 확인 (DB 저장만, API 응답만) 금지
   - 예: 메시지 시스템이면 "보내기 → 파일 생성 → 받는 측에서 자동 주입 또는 직접 조회 → 표시" 까지

5. **부정 케이스 1개**:
   - 의도한 실패 시나리오 1개 — 잘못된 입력, 빈 데이터, race condition 등 — 도 1회 시도하고 graceful 한지 확인

6. **(다중 vessel 영향 시) hermes-agent metrics 인용**:
   - 작업이 여러 vessel 의 시스템 자원(disk/cpu/mem)·서비스에 영향이면 보고서에 변경 전·후 metrics 인용
   - `curl /api/vessels/<name>/health` 또는 `/api/vessels/events?since=<작업 시작 ts>` 결과 캡처
   - 영향 vessel 명시 (예: "claude-code, 집-900X5T-claude-1 양쪽에 hermes-agent 재배포 → 양쪽 last_seen<10s 확인")
   - **e2e 시나리오 = 사용자가 한 vessel 에서 시작, 다른 vessel 에서 결과 확인** — 같은 머신만 검증하면 멀티 머신 영향 누락 위험

**보고서 기록**:
- 보고서에 `## E2E 검증` 섹션 (Chrome MCP/UI 가 아닌 일반 e2e). 시나리오·실행 명령·관찰 결과를 표 또는 박스로.
- 미수행/부분 수행 시 frontmatter `e2e_skipped: true` 또는 `e2e_partial: true` 명시 + 누락 항목 나열

**금지 표현** (이번 lessons 추가):
- "통합 테스트 PASS" — 통합과 e2e 구분 필수. 통합 = 컴포넌트 간 호출, e2e = 사용자 시나리오
- "smoke test 완료" — smoke 는 시작점이지 종료점 아님
- "단위 테스트 통과로 검증 완료" — 단위 ≠ e2e. 자기 합리화 의심.

**pass 기준**:
- 시나리오 1개 이상 실제 실행 + 의도한 결과 관찰 = 1점
- 자동화 1개 이상 실제 발화 관찰 = 1점 (해당 시)
- 부정 케이스 1개 시도 = 1점
- 합계 2점 이상이어야 pass (자동화 없는 단순 기능은 자동화 점수 면제)

**Chrome MCP/UI gate 와 차이**: UI gate 는 시각/DOM, e2e gate 는 **사용자 시나리오 흐름**. 둘 다 적용 가능 (예: 새 UI 추가 시 둘 다 통과).

### 3-1. 보고서 확정

기존 draft/in_progress 보고서를 Edit으로 업데이트한다:

1. **세션 통계 수집 — HARD GATE (생략 금지)**:
   <!-- 승격: 2026-05-03 lessons.md #process work_report tokens 사문화 — 53건 보고서 중 2건만 tokens 기록.
        agora 일별 토큰 차트 14일 0 표시 root cause. tokens 미기록 시 보고서 confirm 거부. -->
   ```bash
   STATS=$(python3 ~/.anima/soul/skills/work_report/session_stats.py 2>/dev/null)
   echo "$STATS"
   ```
   출력은 JSON: `duration_min`, `input_tokens`, `output_tokens`, `total_tokens`, `cache_creation`, `cache_read`.
   **검증 기준**: `total_tokens` 가 양의 정수여야 한다. 0 이거나 출력이 비어있으면 반드시 사용자에게 알리고 보고서 frontmatter 에 `tokens_skipped: <reason>` 으로 명시 (silent skip 금지).

2. **Frontmatter 업데이트** (위 STATS 결과 사용):
   ```yaml
   status: completed
   updated_at: "yyyy-mm-dd HH:MM"
   completed_at: "yyyy-mm-dd HH:MM"
   duration: [STATS.duration_min]
   tokens: [STATS.total_tokens]   # 정수값. 미수집 시 0 대신 frontmatter 에서 키 제외 + tokens_skipped 사유 명시
   ```
   `duration` 도 STATS 결과를 1차 신뢰 (started_at 계산은 fallback).

3. **상태 라인 변경**: `🟡 진행 중` → `🟢 완료`

3-a. **clio touched_ids 자동 기록** (ID 그래프 인과 추적):
   - 이번 작업에서 다룬 entity ID들을 frontmatter `touched_ids` 필드에 기록한다.
   - **1순위 — `clio touched` CLI 사용** (파일 path → ULID 자동 변환):
     ```bash
     # 변경 파일 목록 수집 (git diff 우선, 없으면 세션에서 Edit/Write한 파일)
     CHANGED_FILES=$(cd ~/papyrus && git diff --name-only HEAD 2>/dev/null)
     CHANGED_FILES="$CHANGED_FILES $(cd ~/.anima && git diff --name-only HEAD 2>/dev/null)"
     # 세션에서 다룬 파일도 추가 (AI가 수동으로 보강)

     # clio touched로 ID 목록 추출
     TOUCHED_IDS=$(~/.anima/scripts/clio touched $CHANGED_FILES 2>/dev/null || true)
     ```
   - **폴백 — grep으로 frontmatter id 추출**:
     ```bash
     for f in $CHANGED_FILES; do
       grep -m1 "^id:" "$f" 2>/dev/null | awk '{print $2}'
     done
     ```
   - frontmatter에 주입:
     ```yaml
     touched_ids:
       - 01KNYH...  # 다룬 ID 1
       - 01KNYH...  # 다룬 ID 2
     ```
   - 보고서 자체의 ULID와 다룬 ID들 사이에 `caused_by` 관계 자동 기록:
     ```bash
     REPORT_ID=$(grep -m1 "^id:" "$REPORT_FILE" | awk '{print $2}')
     for tid in $TOUCHED_IDS; do
       ~/.anima/scripts/clio link "$REPORT_ID" "$tid" --type=caused_by --context="touched in work_report" 2>/dev/null || true
     done
     ```
   - clio CLI가 없거나 실패해도 work_report 작성은 계속 진행한다 (try/except 패턴, 보고서 저장을 막지 않음).

3-a-2. **스킬 간 CALLS relation 자동 기록** (B7 — 스킬 의존 그래프):
   - 이번 세션에서 호출된 스킬 목록을 수집하여 skill→skill CALLS relation을 clio에 기록한다.
   - **세션 내 호출 스킬 추출**: 이 작업(work_report)을 트리거한 상위 스킬 + 작업 중 호출한 하위 스킬들을 목록화 (예: `work_report` was called by `developer`, and `work_report` calls `clio`).
   - 각 스킬 쌍에 대해:
     ```bash
     # 스킬 URN 패턴: urn:anima:skill:anima:<name>
     CALLER_URN="urn:anima:skill:anima:<caller>"
     CALLEE_URN="urn:anima:skill:anima:<callee>"
     ~/.anima/scripts/clio link "$CALLER_URN" "$CALLEE_URN" \
       --type=CALLS \
       --provenance=INFERRED \
       --confidence=0.9 \
       --context="session:$(date +%Y-%m-%d)" 2>/dev/null || true
     ```
   - 실패해도 무시. 이미 같은 relation이 있어도 MERGE 동작이라 중복 X.
   - **효과**: 시간이 지남에 따라 "어떤 스킬이 어떤 스킬을 자주 호출하는가" 그래프가 축적되어 스킬 의존성 분석이 가능해진다.

3-a-3. **보고서 → 프로젝트/태그 엣지 자동 생성** (필수, 실패 시에도 보고서는 확정):
   ```bash
   bash ~/.anima/scripts/work-report-clio-link.sh "$REPORT_FILE"
   ```
   - `frontmatter.project` → `(:Entity {kind:"project"}) -[:ABOUT]->` 엣지
   - `frontmatter.tags` → `(:Entity {kind:"tag"}) -[:TAGGED_WITH]->` 엣지 (각 태그별)
   - 이게 있어야 보고서가 지식 그래프 내에서 orphan이 아님. completed 시 **반드시** 수행

3-b. **clio cluster delta 자동 분석** (E23):
   ```bash
   # 이번 작업에서 다룬 hub의 멤버십 변화 (이전 stats vs 현재)
   ~/.anima/scripts/clio centrality --top=10 > /tmp/clio-cent-after.txt
   diff /tmp/clio-cent-before.txt /tmp/clio-cent-after.txt 2>/dev/null > /tmp/clio-cent-delta.txt
   ```
   - 만약 새 hub가 진입했으면 보고서의 `## 작업 결과`에 "**그래프 영향**: hub X가 새로 등장 (centrality N)" 한 줄 추가
   - 만약 cluster가 분리됐거나 합쳐졌으면 명시
   - delta가 0이면 생략

4. **나머지 섹션 완성**:
   ```markdown
   **상태**: 🟢 완료
   **소요시간**: [started_at → completed_at 계산]분
   **토큰**: input: X + output: Y = total: Z (cache: W)

   ## 작업 내용
   [최종 정리 — 이미 누적된 내용 + 마지막 작업]

   ## 작업 결과
   [최종 결과 — 검증 결과 포함]

   ## 🎓 배움 노트
   이번 작업에서 사용한 기술과 방법을 정리합니다. 다음에 직접 해볼 수 있도록 단계별로 설명합니다.

   #### 1. {기술/도구/명령어}
   **한줄 요약**: {무엇인지 한 문장으로}
   **왜 사용했나**: {이번 작업에서 왜 필요했는지}
   **직접 해보기**:
   ```bash
   # 단계별 명령어
   ```
   **더 알아보기**: {공식 문서 URL 또는 추천 자료}

   [선생님 스킬 형식을 따른다]
   [포함 기준: 새로운 기술, 처음 사용한 도구, 사용자가 직접 활용 가능한 명령어/패턴]
   [제외 기준: AI 내부 로직, 사용자가 이미 잘 아는 기본 명령어, 단순 조회]
   [배울 내용이 없는 단순 작업이면 이 섹션 생략]

   ## 관련 문서
   - [[관련_papyrus_문서]] (있으면 wikilink로 연결)

   ## 참고자료 (References)
   - [제목](URL) — 인터넷 자료
   - [[내부문서제목]] — 내부 문서
   - 참고자료가 없으면 "없음"으로 표기

   ## 다음에 하면 좋을 작업
   <!-- actionable 후속(별도 세션 필요)은 3-1-TODO 에서 ~/papyrus/todo/ 로도 등록 — records 에만 남기면 누락됨 -->
   1. [후속 작업 5가지 제안]
   2. [...]
   3. [...]
   4. [...]
   5. [...]

   ## 회고 (Retrospective)

   [작업 규모에 따라 깊이가 달라진다]
   [경량(30분 미만): 교훈 있으면만 기록, 잘한 점/개선점 생략 가능]
   [표준(30분~3시간): 아래 기본 템플릿 사용]
   [중량(3시간+ 또는 마이그레이션/장애복구): 5 Whys 필수 추가]

   ### 잘한 점
   - [효과적이었던 접근법, 도구 사용, 판단]

   ### 개선할 점
   - [비효율적이었던 부분, 실수, 사용자 교정]
   - [최소 1개 이상. 완벽한 작업이면 "향후 리스크: ..."로 잠재 위험 식별]

   ### 근본 원인 분석 (5 Whys) — 중량 작업 시 필수
   **문제**: [무엇이 잘못되었는가]
   1. **왜?** [직접 원인]
   2. **왜?** [그 원인의 원인]
   3. **왜?** [더 깊은 원인]
   4. **왜?** [구조적/시스템적 원인]
   5. **왜?** [근본 원인]
   → **근본 원인**: [한 문장 요약]
   → **재발 방지**: [구체적 조치]

   ### 재발방지 체크리스트 — 중량 작업 시 필수
   - [ ] [다음에 같은 유형의 작업 시 확인할 항목 1]
   - [ ] [확인할 항목 2]
   - [ ] [확인할 항목 3]

   ### 약속 vs 작동 매트릭스 (HARD GATE — 2026-05-06 도입)

> 메타 결함 #3 박제. 첫 답변/SDD 에 *"~를 할 수 있다"* 약속 했으면 N개 펼쳐서 ✅/⚠/❌ 표 작성 의무.

| 약속 | 코드 path? | e2e 클릭 시연? | 사용자 체감? |
|------|----------|------------|------------|
| (약속 1줄) | ✅/❌ | ✅/❌ | ✅/⚠/❌ |

- 3 컬럼 모두 ✅ 만 진짜 작동
- *그럴싸한 형용사*("자동"·"즉시"·"자가"·"통합"·"1클릭") 가 약속에 있으면 e2e chrome MCP 시연 의무
- 작동 비율 1/2 미만이면 completed 거부 + 미작동 약속별 후속 task 등록 + 보고서 frontmatter `promises_runtime: partial`
- 5 약속 모두 ✅ 면 frontmatter `promises_runtime: full_e2e`

상세: `lessons.md` `## pre-check | promise-vs-runtime` + `## [process] 약속한 사용자 가치 vs 실제 작동 검증 누락`.

### 교훈 기록
   - [새로 배운 것, lessons.md에 추가할 항목]
   - 교훈이 없으면 "없음"

   ### 지침 점검
   - [우회/폴백 사용 → 지침에 문서화?]
   - [새 도구/패턴 발견 → 반복 사용 가능성?]
   - [사용자가 해결 방법 알려줌 → 지침 누락 신호?]
   - 추가할 내용이 없으면 "없음"
   ```

### 3-1-TODO. 후속 항목 todo/ 반영 (HARD GATE — 2026-05-27 추가)

> 2026-05-27 추가 — 보고서의 `## 다음에 하면 좋을 작업` 항목이 records 에만 남고 `~/papyrus/todo/` 로 이관되지 않아 후속 actionable 항목이 누락됨 (사용자 "이것들 어디 저장됐냐" 지적). **보고서 = 결과 기록, todo = 앞으로 할 일**. 후속 항목은 양쪽에 반영되어야 추적된다. (`todo/README.md` line 20 자동 등록 트리거 규칙의 실 구현)

방금 작성한 `## 다음에 하면 좋을 작업` 의 각 항목을 분류:
- **(처리됨)** 이번 세션에 이미 한 항목 → todo 불필요
- **(제안성)** "~하면 좋을 수도" 류 막연한 아이디어 → todo 불필요 (보고서에만)
- **(actionable 후속)** 별도 세션/작업으로 해야 할 구체적 미완료 항목 → **todo/ 등록 의무**

actionable 후속 항목 처리 (주제별):
```bash
ls ~/papyrus/todo/*{주제키워드}*.md 2>/dev/null   # 같은 주제 기존 todo 탐색
```
- **기존 todo 존재**: 해당 파일 "할 일" 섹션에 `- [ ]` 추가 + frontmatter `last_updated` 갱신 + 항목에 출처 보고서 wikilink
- **없음**: `~/papyrus/todo/yyyy-mm-dd-hh-mm_{주제}.md` 신규 생성 (frontmatter `status/priority/project/date/last_updated` + 본문 `- [ ]` + `## 참고자료` 에 출처 wikilink) → `todo/README.md` 색인에 priority 별 1줄 추가 → `~/.anima/scripts/clio touch <파일>` 1회 (orphan 방지)

**검증 기준**: actionable 후속 N개가 todo/ (신규 또는 기존)에 모두 반영되어야 completed. 보고서에만 있고 todo 미반영인 actionable 항목 0건.

### 3-2. Papyrus 동기화 (vessel-aware 자동)

```bash
~/.anima/scripts/work-report-sync.sh "${REPORT_FILE}" "report: completed - {작업명}"
```

helper 가 환경 자동 감지:
- **master**: `cd ~/papyrus && git add + commit + push` (기존 동작 동일)
- **vessel** (`~/.anima/agent/clio-agent-config.env` 존재): `clio-agent --report` 통해 master papyrus 에 보고서 + git push 위임. 응답 `pushed:true` 면 완전 완료.

helper 가 commit_msg 미명시 시 frontmatter 의 `status` 와 파일명에서 자동 생성. 정확히 1개 파일만 stage (다른 변경 휩쓸지 않음).

### 3-2-PR. 코드 리포 push 시 PR 자동 생성 (HARD GATE)

> 2026-05-06 추가 — 사용자 *"풀오토 풀쇼"* 요청. 작업 중 코드 변경이 있는 리포에서 feature/* 브랜치를 push 했으면 PR 까지 자동 생성. work_report 가 종착점이니 여기서 강제.

**자동 트리거 조건**:
- 이번 작업에서 git commit + push 한 리포가 있음
- 현재 브랜치가 `feature/`, `fix/`, `chore/`, `docs/`, `refactor/` prefix
- 같은 브랜치 PR 이 아직 없음

**동작**:
```bash
# 작업 중 push 한 모든 리포에 대해 1회씩 호출
~/.anima/scripts/auto-pr.sh /path/to/repo
```
- 단순 호출만 — auto-pr.sh 가 내부적으로 branch 패턴 검사 / commit 차이 검사 / 중복 PR 검사 모두 처리
- 이미 main 직접 push 하거나 feature 패턴 아니면 자동 skip
- PR 생성 시 텔레그램 알림 + URL 보고서에 명시

**보고서 기록**:
- 보고서 frontmatter 또는 본문에 PR URL 포함 (생성됐다면)
- 생성 안 된 경우 (main 직접 push 등) 명시 — "main 직접 push, PR 미생성" 또는 "PR 이미 존재"

**금지**:
- main/master 브랜치 직접 commit 후 PR 시도 — auto-pr.sh 가 거부
- `--no-verify` push 후 auto-pr — pre-push hook 결과 무시

### 3-3. 아키텍처 문서 연동 + 현행화

- 관련 프로젝트가 있고, `~/papyrus/projects/{프로젝트}/아키텍처.md`가 존재하면:
  - `## 관련 보고서` 섹션에 `- [[보고서파일명(확장자 제외)]]` 옵시디언 링크 추가 (섹션 없으면 생성)
  - 이미 링크가 있으면 중복 추가하지 않음
- **아키텍처 현행화 체크**: 이번 작업에서 다음 중 하나라도 해당하면 아키텍처.md를 현행화:
  - 새 기능(FR-) 구현 → 요구사항 테이블에 추가
  - 시스템 구조 변경 → 구성도 업데이트
  - 기술적 의사결정 → 의사결정 기록 추가
  - 변경 이력 → 변경 이력 테이블에 추가
- 해당 없으면 건너뜀

### 3-4. 교훈 반영 (Lesson Integration)

- 회고의 "개선할 점"에서 교훈으로 남길 항목 → `~/.anima/soul/memory/lessons.md`에 추가
- 기존 교훈과 중복이면 추가하지 않음
- 교훈 추가 후 `~/.anima/sync.sh push`로 동기화
- 기존 교훈을 이번 작업에서 적용했으면 해당 항목에 `- **적용 확인**: yyyy-mm-dd 적용 성공` 추가

### 3-5. 세션 요약 표시

보고서 저장 경로, 교훈 기록 여부를 알려주고 반드시 세션 요약 테이블을 표시한다.

**완료보고 행은 항상 포함 — 보고서 파일명을 명시한다** (2026-05-15 사용자 *"여기에 항상 완료보고 항목 추가하고 파일명도 추가해줘"*). 여러 보고서가 작성됐으면 모두 나열:

```markdown
### 세션 요약

| 항목 | 내용 |
|---|---|
| 주요 작업 | [핵심 작업 1줄 요약] |
| 완료보고 | [작성된 보고서 파일명, 여러 개면 줄바꿈으로 나열. ~/papyrus/records/yyyy-mm-dd-hh-mm_{작업명}.md 형식] |
| 수정 파일 | [변경된 주요 파일/모듈 나열] |
| 커밋 | [N건 push 완료 / 커밋 없음] |
| 동기화 | [anima/papyrus push 상태] |
| 후속 제안 | [가장 중요한 다음 작업 1개] |
```

**완료보고 행 작성 규칙**:
- 파일명만 (전체 경로 없이) — 단, 파일명에 작업명과 시각이 포함되어 식별 가능해야 함
- 여러 보고서: 줄바꿈(`<br>`) 또는 두 행으로 나열
- 보고서 작성 안 한 경량 작업: `(보고서 없음 — 경량 작업)` 명시

### 3-6. 텔레그램 알림 (Telegram Notification)

보고서 확정 및 동기화 완료 후 텔레그램으로 전송한다.

**시크릿 조회**:
```bash
TOKEN=$(~/.anima/scripts/secret.sh get telegram.jarvis)
CHAT_ID=$(~/.anima/scripts/secret.sh get telegram.chat_id)
```

**보고서 파일 첨부 + 축약 요약 전송** (`sendDocument` API):
```bash
curl -s -X POST "https://api.telegram.org/bot${TOKEN}/sendDocument" \
  -F chat_id="${CHAT_ID}" \
  -F document=@"${REPORT_FILE_PATH}" \
  -F parse_mode="Markdown" \
  -F caption="$(cat <<'CAPTION'
✅ *작업 완료* — {작업명}

📂 {프로젝트명 또는 "일반"}
🔧 {주요 변경 1-2개, 간결하게}
⏱ {소요시간}분 · 🪙 {토큰 요약}

💡 *다음*: {후속 작업 1순위}
CAPTION
)"
```

**캡션 규칙**: 1행 상태+제목, 3~5행 핵심 정보, 7행 후속 작업
**전송 실패 처리**: 시크릿 조회/API 실패 시 경고 출력 후 건너뜀 (보고서 자체는 저장됨)

### 3-7. 이메일 전송 (Email Notification)

사용자가 명시적으로 요청할 때만 실행한다 ("보고서 회사 메일로 보내줘" 등).

- **수신 주소**: "회사 메일" → preferences.md의 "회사 이메일" (기본: hoseog.lee@samsung.com), 직접 지정 시 해당 주소
- **발송**:
  ```bash
  python3 ~/.anima/soul/skills/work_report/send_email.py \
    "${REPORT_FILE_PATH}" \
    "hoseog.lee@samsung.com" \
    "[작업보고서] ${WORK_NAME}"
  ```
- SMTP 설정: anima secrets (`smtp.host`, `smtp.port`, `smtp.user`, `smtp.password`)
- 설정 없으면 안내 메시지, 발송 실패 시 에러 출력 후 건너뜀

---

## 보고서 분리 규칙

- **분리 기준**: 작업의 **성격(목적)** 또는 **프로젝트**가 달라지면 보고서를 분리한다.
- **같은 보고서로 유지**: 같은 프로젝트 + 같은 성격의 연속 작업 → 기존 보고서에 누적 업데이트
  - 예: "hermes 버그 수정해줘" → "hermes 테스트해줘" → "hermes 배포해줘" = 모두 같은 보고서 (hermes 개발의 연속 흐름)
- **별도 보고서로 분리**:
  - 프로젝트가 다름: hermes 작업 → anima 작업
  - 성격이 다름: 개발 → 리서치, 개발 → 시스템 설정, 코딩 → 문서 정리
  - 예: "hermes API 수정해줘" → "투자 종목 분석해줘" = 분리 (프로젝트+성격 모두 다름)
- **분리 시 동작**: 현재 보고서를 completed 처리 → 새 주제의 draft 생성

---

## 검증 기준

- [ ] 작업 시작 시 draft 보고서가 생성되어 papyrus에 저장됨
- [ ] frontmatter에 status, started_at, updated_at 필드가 포함됨
- [ ] 주요 마일스톤 시 보고서가 in_progress로 업데이트됨
- [ ] 완료 시 status: completed, completed_at, duration, tokens가 채워짐
- [ ] 보고서에 Vessel ID, 소요시간, 토큰 정보, 관련 프로젝트가 포함됨
- [ ] 관련 프로젝트가 있으면 아키텍처 문서에 보고서 옵시디언 링크가 추가됨
- [ ] "회고" 섹션에 잘한 점/개선할 점/교훈 기록이 포함됨
- [ ] "배움 노트" 섹션이 포함됨 (새 기술/도구 사용 시, 단순 작업이면 생략 가능)
- [ ] papyrus git push 완료
- [ ] 교훈이 있으면 lessons.md에 반영됨
- [ ] 세션 요약 테이블이 사용자에게 표시됨
- [ ] 텔레그램 알림이 전송됨 (completed 시에만)
- [ ] 세션 중단 시에도 draft/in_progress 보고서가 papyrus에 남아있음
- [ ] **UI 파일 (html/css/tsx/jsx/vue/svelte, web/, frontend/) 변경이 감지되면 3-0-HARD 섹션의 Chrome MCP 브라우저 검증 시퀀스를 수행하고 결과가 보고서에 기록되었는가?** — curl/API 검증으로 대체 금지. 미수행 시 `verification_skipped: true` 명시 + 사용자 확인
- [ ] **UI 파일 변경 시 3-0-HARD-DESIGNER 의 7 항목 자기 검토를 보고서에 명시했는가?** — 5초 룰 / 근본 목적 / 친숙한 언어 / 다음 행동 / 정보 위계 / 인터랙션 완결성 / 비주얼 균형. Chrome MCP 동작 검증만으로는 사용자 가치/시각 품질을 못 잡음.

## 변경 이력

| 날짜 | 변경 내용 | 트리거 |
|------|----------|--------|
| 2026-03-07 | 초기 생성 | 사용자 요청 |
| 2026-03-10 | 텔레그램 알림 단계 추가 | 사용자 요청 |
| 2026-03-10 | 표준 템플릿 준수 | /anima improve |
| 2026-03-11 | 이메일 전송 기능 추가 | 사용자 요청 |
| 2026-03-12 | "배움 노트" 섹션 추가 | 사용자 요청 |
| 2026-03-15 | 관련 프로젝트 명시, 아키텍처 문서 연동 | 사용자 요청 |
| 2026-04-10 | **라이프사이클 기반 리팩토링** (draft→in_progress→completed), 세션 중단 시 기록 유실 방지 | 사용자 요청 |
| 2026-04-10 | clio 통합 — Phase 1 `clio self` 상태 표시, Phase 3 `clio touched` 기반 touched_ids 자동 주입 | 사용자 요청 |
| 2026-04-24 | **3-0-HARD 섹션 추가** — UI 파일 변경 감지 시 Chrome MCP 브라우저 검증을 hard gate 로 강제. 같은 교훈 4회 반복 후 사문화 방지 | lessons.md #process "UI 작업 검증은 chrome MCP screenshot까지" 4회 반복 |
| 2026-05-06 | **3-0-HARD-E2E 섹션 추가** — 새 기능/스킬/자동화 추가 시 사용자 시나리오 e2e 검증을 hard gate 로 강제. 단위 테스트/시뮬레이션을 "통합 테스트" 라 자칭하는 사고 방지 | lessons.md #process e2e 누락 — 단위 테스트로 자기 합리화 |
| 2026-05-06 | **3-2-PR 섹션 추가** — feature/fix/chore 브랜치 push 시 `auto-pr.sh` 자동 호출로 PR 생성 강제. 풀오토 풀쇼 | 사용자 "풀오토 풀쇼" |
