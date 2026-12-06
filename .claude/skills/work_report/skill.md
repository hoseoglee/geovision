---
urn: urn:anima:skill:anima:work_report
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

같은 프로젝트 직전 보고서의 `## 다음에 하면 좋을 작업` 항목별로 (a) 이번 세션 처리 가능하면 즉시 처리 (b) 무관하면 3-1-TODO로 `~/papyrus/todo/` 등록 (c) 이미 처리됐으면 commit 위치 명시, 를 자가 답변한다. **검증 기준**: (a)인데 처리 안 한 항목 0건이어야 completed. "100% 깨끗/완전 끝" 같은 금지 표현 대신 "추가 점검 권장" 등 안전 마진 명시. 상세 절차·bash 스크립트: **`references/hard-gates-detail.md`** 참조.

#### 3-0-DATASET. 데이터셋 적용비율 게이트 (HARD GATE — 2026-05-31 추가)

> persona.md "Full Scope First" 의 "데이터셋 대비 적용 비율 < 99% 시 status=completed 금지" 규칙을 work_report 스킬에 박제. lessons.md `[approach] 핸드오프 스코프 ≠ 사용자 가치 정의` 참조.

이번 작업이 **"전체 N개 중 M개 처리"** 형태(백필/마이그레이션/배치/일괄 변환/임베딩/스캔 등)면 자동 적용. 처리 건수 M과 전체 N을 절대값+비율로 보고서에 명시, **비율 < 99% 면 status=completed 금지**(자동 in_progress 유지), 미달이 의도적이면 사용자 명시 승인 발화를 직접 인용해야만 completed 가능. frontmatter에 `dataset_coverage`/`dataset_partial` 기록. 상세: **`references/hard-gates-detail.md`** 참조.

### 3-0-HARD. UI 수정 감지 시 Chrome MCP 브라우저 검증 (HARD GATE — 생략 금지)

> 승격된 persona 규칙 "웹 UI 개발 후 브라우저 검증 필수" 가 4회 사문화되어 work_report 스킬의 **hard gate** 로 내장. curl/API 검증으로 대체 금지.

**자동 감지 조건**: `git diff --name-only`로 `.html/.css/.tsx?/.jsx?/.vue/.svelte` 또는 `web/`, `frontend/`, `static/` 변경 감지 시 적용. Chrome MCP 도구(ToolSearch → tabs_context_mcp → navigate → javascript_tool → read_console_messages)로 실제 DOM 렌더/인터랙션/콘솔 에러 0건을 확인한다. X server 없는 prod 호스트는 `~/.anima/scripts/ui-capture.sh` headless 캡처로 1차 폴백, 그래도 불가하면 사용자에게 브라우저 확장 요청 후 `verification_skipped: true` 명시. **pass 기준**: 핵심 요소 렌더 + 콘솔 에러 0건 + 인터랙션 end-to-end 동작. 전체 시퀀스·폴백 절차: **`references/hard-gates-detail.md`** 참조.

### 3-0-HARD-DESIGNER. UI 수정 시 designer 자기 검토 (HARD GATE — 자동 spawn 강제)

> 사용자 2026-04-25 요청. 5회 사문화 후 체크리스트만으로는 부족하다고 판단 — designer agent **자동 spawn** 으로 강제. 응답 받기 전 completed 차단.

**자동 트리거 조건**: 3-0-HARD 와 동일 (`UI_CHANGED`). chrome MCP/ui-capture.sh 로 screenshot 확보 → **Agent 도구로 별도 designer agent spawn**(5초 룰/정보 중복/영역 가려짐/도메인 일관성/다음 행동/인터랙션 완결성/비주얼 균형 7항목 ✅/⚠/❌ 평가) → ⚠/❌ 1건 이상이면 즉시 fix 후 재spawn 루프, 0건일 때만 completed. "screenshot 만 보고 직접 판단"은 금지(5회 사문화 원인). completed 직전 `bash ~/.anima/scripts/check-designer-review.sh "$REPORT_FILE"` 로 미스 자동 검출(exit 1 시 차단). Agent 호출 프롬프트 전문·결과 기록 형식: **`references/hard-gates-detail.md`** 참조.

### 3-0-HARD-E2E. 사용자 시나리오 e2e 검증 (HARD GATE — 생략 금지)

> 2026-05-06 추가 — "CLI 출력 + API 200 응답 = 통합 테스트" 자기 합리화 방지. 단위/시뮬레이션 ≠ e2e.

**자동 트리거 조건**: 새 기능/스킬/엔드포인트 추가, 자동화(cron/hook/워치독/스케줄러) 추가, hooks/SKILL.md/settings.json 수정, "트리거/자동/감지/주입" 키워드, 변경 코드량 > 100줄 중 하나. Caddyfile/api/server.js/web/*.js 변경 시 `clio audit-routes` + 외부 URL curl 검증 추가 의무.

**e2e 정의**: "사용자 환경에서 의도한 시나리오 1개 이상 실제 실행 → 의도한 결과 관찰" (단위 테스트 통과 ≠ e2e). 검증 절차: (1) 시나리오 1줄 정의 (2) 자동화는 실제 발화 1회 관찰(등록 확인만 금지) (3) Skill/Agent는 실제 invoke 1회(SKILL.md 등록만 금지) (4) 데이터 흐름 끝-끝 1사이클 (5) 부정 케이스 1개 (6) 다중 vessel 영향 시 hermes-agent metrics 인용. "통합 테스트 PASS"/"smoke test 완료"/"단위 테스트 통과로 검증 완료" 표현 금지. **pass 기준**: 시나리오 실행(1점)+자동화 발화 관찰(1점, 해당 시)+부정 케이스(1점) 합계 2점 이상. 전체 절차·예시: **`references/hard-gates-detail.md`** 참조.

### 3-1. 보고서 확정

기존 draft/in_progress 보고서를 Edit으로 업데이트한다. 순서: (1) **세션 통계 수집 — HARD GATE** `python3 ~/.anima/soul/skills/work_report/session_stats.py` 로 `total_tokens`(양의 정수 필수, 0/누락 시 `tokens_skipped: <reason>` 명시) 등 확보 (2) frontmatter `status/updated_at/completed_at/duration/tokens` 갱신 (3) 상태 라인 `🟡 진행 중` → `🟢 완료` (4) **clio 그래프 기록 3종**: 3-a `touched_ids`(다룬 entity ULID, `clio touched` CLI) + `caused_by` relation, 3-a-2 스킬 간 `CALLS` relation, 3-a-3 `work-report-clio-link.sh`로 project/tag 엣지 생성(필수, orphan 방지) — 모두 실패해도 try/ignore 로 보고서 저장은 막지 않음, 3-b clio cluster delta 분석 (5) 나머지 본문(작업 내용/결과/배움 노트/회고/교훈/지침 점검) 완성 — 템플릿은 **`references/completed-body-template.md`** 참조. 회고 깊이는 작업 규모별 차등(경량=교훈만, 표준=기본, 중량=5 Whys 필수). **약속 vs 작동 매트릭스 (HARD GATE)**: "~를 할 수 있다" 약속이 있었으면 N개를 코드path/e2e시연/사용자체감 3컬럼 ✅/⚠/❌ 표로 검증, 작동 비율 1/2 미만이면 completed 거부. 전체 bash 스크립트·frontmatter 예시: **`references/completion-steps-detail.md`** 참조.

### 3-1-TODO. 후속 항목 todo/ 반영 (HARD GATE — 2026-05-27 추가)

> 2026-05-27 추가 — 보고서의 `## 다음에 하면 좋을 작업` 항목이 records 에만 남고 `~/papyrus/todo/` 로 이관되지 않아 후속 actionable 항목이 누락됨. **보고서 = 결과 기록, todo = 앞으로 할 일**.

`## 다음에 하면 좋을 작업` 각 항목을 (처리됨/제안성/actionable 후속)으로 분류하고, actionable 후속만 `~/papyrus/todo/` 에 신규 또는 기존 파일 갱신으로 등록(`clio touch` 로 orphan 방지). **검증 기준**: actionable 후속 N개가 todo/ 에 모두 반영되어야 completed. 상세 절차: **`references/hard-gates-detail.md`** 참조.

### 3-2. Papyrus 동기화 (vessel-aware 자동)

```bash
~/.anima/scripts/work-report-sync.sh "${REPORT_FILE}" "report: completed - {작업명}"
```
helper 가 master(직접 git push)/vessel(`clio-agent --report` 위임) 환경을 자동 감지해 정확히 1개 파일만 stage. 상세: **`references/completion-steps-detail.md`** 참조.
helper 는 마지막에 **Clio 등록을 확인**한다(`clio get <urn>`, 없으면 `clio touch` 3회 재시도). 실패해도 보고서는 결국 들어간다 — master(max)가 papyrus 를 15분마다 받아오고(`papyrus-auto-sync`), 매시 + 매일 전체 스캔(`clio-papyrus-scan --full --audit`)으로 넣으며, "Clio 에는 있는데 master 에 파일이 없는" 보고서는 vessel 이름과 함께 텔레그램으로 알린다. 그러니 **보고서는 반드시 helper 로 동기화**하고, helper 출력의 `⚠` 줄은 사용자 보고에 옮긴다.

### 3-2-PR. 코드 리포 push 시 PR 자동 생성 (HARD GATE)

> 2026-05-06 추가 — 사용자 *"풀오토 풀쇼"* 요청. work_report 가 종착점이니 여기서 PR 생성까지 강제.

이번 작업에서 `feature/`, `fix/`, `chore/`, `docs/`, `refactor/` prefix 브랜치로 push 했고 같은 브랜치 PR 이 없으면 `~/.anima/scripts/auto-pr.sh /path/to/repo` 를 리포마다 1회씩 호출(내부적으로 branch 패턴·중복 PR 검사 처리, main 직접 push 는 자동 skip). PR URL 을 보고서에 명시. main 직접 push 후 PR 시도나 `--no-verify` push 후 auto-pr 는 금지. 상세: **`references/completion-steps-detail.md`** 참조.

### 3-3. 아키텍처 문서 연동 + 현행화

관련 프로젝트의 `아키텍처.md` 가 있으면 `## 관련 보고서` 에 옵시디언 링크 추가(중복 방지). 새 기능/시스템 구조 변경/기술적 의사결정/변경 이력이 있으면 아키텍처.md 도 함께 현행화. 해당 없으면 건너뜀. 상세: **`references/completion-steps-detail.md`** 참조.

### 3-4. 교훈 반영 (Lesson Integration) — reflection ↔ work_report 연동 (D41)

completed 확정 시점에 `## 회고` 섹션의 교훈을 `postwrite_lessons_extract.py` 로 자동 추출해 lessons.md 에 append(중복 시 skip, 실패해도 완료는 막지 않음). reflection 스킬이 독립 호출되지 않아도 학습 루프가 끊기지 않는 연동 지점. 기존 교훈을 적용했으면 해당 항목에 적용 확인 기록. 상세: **`references/completion-steps-detail.md`** 참조.

### 3-5. 세션 요약 표시

보고서 저장 경로, 교훈 기록 여부를 알려주고 반드시 세션 요약 테이블(주요 작업/완료보고 파일명/수정 파일/커밋/동기화/후속 제안)을 표시한다. 완료보고 행은 항상 포함하고 파일명을 명시한다(경량 작업이면 "보고서 없음" 명시). 템플릿: **`references/completion-steps-detail.md`** 참조.

### 3-6. 텔레그램 알림 (Telegram Notification)

보고서 확정+동기화 완료 후 `secret.sh get telegram.jarvis`/`telegram.chat_id` 로 시크릿을 조회해 `sendDocument` API 로 보고서 파일 첨부 + 축약 캡션(상태+제목/핵심 정보/후속 작업)을 전송한다. 시크릿 조회/API 실패 시 경고 후 건너뜀(보고서 자체는 저장됨). curl 커맨드 전문: **`references/completion-steps-detail.md`** 참조.

### 3-6-CAL. 구글 캘린더 'AI works' 에 작업 기록 (2026-11-04 사용자 지시 — 작업할 때마다)

> **2026-11-05 자동화**: 3-2 의 `work-report-sync.sh` 가 completed 보고서면 이 기록을 **자동으로** 한다(출력에 `✅ 캘린더 'AI works' 기록`). 아래 수동 호출은 helper 를 안 거친 경우에만. 같은 `--report` 는 갱신이라 중복 안 생김.

completed 확정 직후, 텔레그램과 같은 시점에 작업 1건을 구글 캘린더 **'AI works'** 에 남긴다(2026-11-09 사용자 지시로 '계획'에서 전용 캘린더로 분리. 같은 세션의 Stop 훅 기록과는 자동으로 한 일정으로 합쳐진다). 제목은 자동으로 `[anima] ` 프리픽스가 붙고, 쓰는 즉시 Clio `calendar_event` 로 인입되며 보고서와 `has_calendar_event` 간선으로 연결된다.

```bash
python3 ~/.anima/scripts/worklog-calendar.py --title "{작업명}" --summary "{한두 줄 요약}" \
  --report "${REPORT_FILE}" --project "{프로젝트}"
```
- 시작 시각은 보고서 파일명(`YYYY-MM-DD-HH-MM_`), 종료는 지금(최대 12시간). 같은 `--report` 로 다시 부르면 새로 만들지 않고 갱신(PATCH).
- 보고서 없는 경량 작업도 `--report` 없이 호출해 기록한다("작업할 때마다").
- macmini 에서 불러도 스크립트가 알아서 `ssh max` 로 위임한다. 보고서 Clio 인입 전이면 간선만 경고 — 나중에 `clio relate urn:anima:report:papyrus:records.<파일명> has_calendar_event urn:google:calendar_event:<id>` 로 이으면 된다.
- 실패해도 보고서는 유효 — 경고만 남기고 계속 진행.

### 3-7. 이메일 전송 (Email Notification)

사용자가 명시적으로 요청할 때만("보고서 회사 메일로 보내줘" 등) `send_email.py` 로 발송한다. 수신 주소는 preferences.md "회사 이메일" 기본값, SMTP 설정은 anima secrets. 설정 없으면 안내, 실패 시 에러 출력 후 건너뜀. 상세: **`references/completion-steps-detail.md`** 참조.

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
- [ ] 구글 캘린더 'AI works' 에 `[anima] ` 일정이 기록됨 (3-6-CAL, 경량 작업 포함)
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
| 2026-05-31 | **3-0-DATASET 게이트 추가** (데이터셋 적용비율 < 99% 시 completed 차단) + **3-4 reflection↔work_report 교훈 연동 명문화** | persona "Full Scope First" 박제 + lessons `[approach] 핸드오프 스코프 ≠ 사용자 가치` |
| 2026-07-17 | **references/ 분리** (691줄 → 320줄, 500줄 규칙 준수): HARD GATE 6종 상세 절차를 `references/hard-gates-detail.md`로, 3-1~3-7 완료 확정 단계 상세를 `references/completion-steps-detail.md`로 이동. SKILL.md 본문에는 모든 게이트의 트리거 조건·pass 기준·포인터를 유지 | 500줄 규칙 위반 정리 요청 |
| 2026-11-04 | **3-6-CAL 추가** — 작업 완료마다 구글 캘린더 '계획' 에 `[anima]` 일정 기록 + Clio calendar_event 인입·보고서 연결 | 사용자 "작업할때마다 구글 캘린더에 작업 기록" |
