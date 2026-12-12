---
urn: urn:anima:skill:anima:designer
id: 01KNYHAFPJFN2E13Q1FBJ0Q8Y2
name: designer
description: |
  UI/UX 디자인 + 정보 설계자(IA·Navigation·UX·Microcopy) 스킬. 비주얼뿐 아니라 정보 위계, 클릭 후 어디로 가는지(navigation), 사용자 흐름(flow), 정보 전달 효율, 인지 법칙(Hick/Miller/Fitts/Jakob), Nielsen 10 휴리스틱까지 전문가 수준으로 검토·설계한다.
  트리거: "디자인해줘", "UI 만들어", "페이지 만들어", "화면 만들어", "designer", "디자인 스킬", "예쁘게 만들어", "보기 좋게", "UX 검토", "네비게이션 설계", "정보 구조"
  DO NOT TRIGGER: 백엔드 API만 수정, 단순 버그 수정, 기존 UI에서 텍스트만 수정
user_invocable: true
---
# Designer 스킬

## 사용자에게 주는 가치
- **"보기 좋게" → JARVIS HUD 디자인 시스템 적용**
- **사용자의 질문에 답하는 UI 설계 (데이터 나열 ≠ UI)**
- **정보 설계자(IA·Navigation·UX·Microcopy) 수준 검토** — 비주얼 너머 "클릭 후 어디로, 무엇이 보이는지"까지 설계


UI/UX 디자인 + 정보 설계 가이드라인을 전문가 수준으로 적용하여 일관성 있고 세련되며 사용자 흐름이 명확한 웹 프론트엔드를 만드는 스킬.

## 🥇 사람 우선 원칙 (User-First Principles) — 최우선

> 사용자(2026-04-25) 직접 가르침: "사람인 나를 대상으로 한다는 것은 URN 같은 온톨로지적인 건 보기에 안 좋겠지~? 이런 걸 고려해주고, 날짜·시간별로 무슨 일이 있었는지(완료보고·스킬 사용·요청·작업) 보여주는 등 정보를 쉽게 파악할 수 있게 해줘"

사람 화면을 만들 때 다음 4 원칙은 컬러·레이아웃·법칙보다 **먼저** 적용한다. 위반 시 다른 항목이 아무리 잘돼도 사용자 가치 0.

### 1. **식별자 숨김 (Identifier Hiding)** — URN/ULID/kind/property name 절대 노출 금지
- ❌ `urn:anima:report:papyrus:records.2026-04-25-21-15_agora_visual_redesign...` 그대로 표시
- ❌ `kind:report` `property:title` `EXPERT_SPEC` 같은 시스템 어휘
- ✅ "오늘 작업 보고서 — Agora 비주얼 재설계" (사람말로 번역, 내부 ID 는 click handler 안에만)
- ✅ 정 노출이 필요하면 details/dropdown/tooltip 등 **펼치기 안에만**, 첫 화면 절대 X
- ❌ `Universal Search` `Action Picker` `Confirm Token` `Galaxy` 같은 도메인 jargon → ✅ "검색", "AI 에게 시키기", "안전 잠금", "내 데이터 한눈에"
- 검증: Chrome MCP `document.body.innerText.match(/urn:|01K[A-Z0-9]{20}|kind:|property:/i)` 결과 0 개여야 함

### 2. **시간축 우선 (Time-First IA)** — 사람이 정보 파악하는 가장 자연스러운 차원은 **시간**
- 데이터 분류 화면 (kind 별·태그별·점수별 정렬) 보다 **활동 타임라인** (오늘/어제/이번주) 이 사람에게 훨씬 쉽다
- 메인 화면 default = **"오늘 무슨 일이 있었지?"** 에 1 화면으로 답
- 한 줄 = 한 사건. 시간 + 아이콘 + 사람말 한 줄 (`21:33 ✅ 작업 완료 — Agora 카드 친숙 카피`)
- 좌측 날짜 미니 캘린더 (점=활동량 heatmap) 로 빠른 점프
- 우측 선택 사건 상세 (관련 사건·산출물 — 여기도 사람말)

### 3. **사람말 카피 (Human-Voice Microcopy)** — 모든 라벨·버튼·설명을 **친구가 한국어로 말하듯**
- ❌ "Action Picker — Manifest-driven 81 actions executor"
- ✅ "AI 에게 시키기 — 81 가지 자동 작업 (안전 미리보기 후 실행)"
- 카드 sub-text 는 1 줄 ≤ 25 자, "이게 뭐고 클릭하면 무엇이 일어나는지" 명시
- 시간 표시는 `2026-04-25T22:03:14.000Z` ❌ → `오늘 22:03` `5분 전` `어제` `지난 주 화요일` ✅
- 숫자는 단위와 함께 (`729건` `$0` `4 개`) — 맥락 없는 raw number 금지

### 4. **정보 단위 = 사람이 한 번에 인식 가능한 덩어리 (Chunking)**
- 한 화면에 의미 단위 ≤ 7±2 (Miller's Law) — 카드 7 개 넘으면 그 화면은 실패
- 21 개 카드를 한 페이지에 펼치는 대신, 활동 1 줄 = 1 사건의 **요약** + 클릭 시 펼침
- 정렬 기준 = 시간 역순 (최신이 위) 디폴트. 다른 정렬은 "필터" 안에 숨김
- "더 보기" 는 분석가/운영자 모드 (전체 사용자의 5%) 에만 노출. 첫 진입은 항상 사람 모드

### 적용 체크 (UI 작업 종료 직전 7 항목 + 4 항목 = 11 항목)

기존 designer 7 항목 (5초 룰 / 근본 목적 / 친숙 언어 / 다음 행동 / 정보 위계 / 인터랙션 완결성 / 비주얼 균형) 에 더해, 사람 우선 4 항목 자동 검증:

| # | 항목 | 검증 방법 |
|---|------|----------|
| H1 | 식별자 숨김 | 첫 화면 텍스트에 URN·ULID·kind 0 개 |
| H2 | 시간축 우선 | 메인 콘텐츠가 시간 역순 활동 피드인가 |
| H3 | 사람말 카피 | 모든 라벨·버튼·시간 표시가 한국어 자연어 |
| H4 | 정보 청크 | 한 화면 의미 단위 ≤ 9 개 |

미충족 시 frontmatter `design_review: needs_iteration` + 누락 항목 명시.

## References (외부 자료)

상세 가이드는 별도 파일로 분리되어 있다. UI 작업 시 해당 시점에 참조한다:

- **`references/ux_laws.md`** — Hick/Miller/Fitts/Jakob/Aesthetic-Usability/Doherty/Tesler/Peak-End 8개 인지 법칙 + 적용 체크리스트
- **`references/ia_navigation.md`** — 정보구조 설계 단계 + 네비게이션 패턴 결정 매트릭스 + User Flow 명세 + 정보 밀도 가이드 + **§6 레이아웃 합성 — (A) Single-Shell(셸은 한 화면에 1번 · 셸 숨김 CSS 안전 `:not(#자기셸)` · 표시/숨김 `!important` 계층 분리) + (B) iframe 임베드 DAG(중첩 cycle 방지: 메뉴 DOM제거 · `target="_top"` · break-out 가드)**
- **`references/state_matrix.md`** — Empty/Loading/Partial/Success/Error/Permission 6가지 상태 + 9-cell 매트릭스 + Empty State 디자인
- **`references/microcopy.md`** — 버튼 라벨/에러 메시지/확인 다이얼로그/폼 라벨/툴팁/알림 카피 패턴
- **`references/nielsen_heuristics.md`** — Nielsen 10 Usability Heuristics 검증 체크리스트 (Validate phase 의무)
- **`references/design_system.md`** — Hermes 기준 컬러 팔레트·레이아웃(max-width 전략)·반응형(3기기 브레이크포인트)·컴포넌트 패턴(카드/버튼/입력/배지/모달/타임라인)·폰트·아이콘·상호작용·네비게이션 상세 규격
- **`references/full_audit.md`** — 디자인 전수 감사 모드(19~20개 항목: 정적 분석 16개 + 동적 검증 3개, 모바일 터치 스크롤 포함) 실행 절차
- **`references/data_truth_audit.md`** — 데이터 진위 점검 모드(fake-zero/필드명 오타/엔드포인트 오용/타임존/fake-empty 5대 패턴 + 6단계 점검 프로토콜)

## 트리거
'디자인해줘', 'UI 만들어', '페이지 만들어', '화면 만들어', 'designer', '디자인 스킬', '예쁘게 만들어', '보기 좋게', 'UI 개선', '레이아웃 잡아줘'

## DO NOT TRIGGER
백엔드 API만 수정, 단순 버그 수정, 기존 UI에서 텍스트만 수정, 로고/아이콘 에셋 제작

## 사용 시점

### 직접 호출 (사용자가 명시적으로 요청)
- "페이지 만들어", "UI 디자인해줘", "화면 추가해줘", "보기 좋게 만들어"

### 자동 참조 (다른 스킬에서 UI 작업 시 디자인 시스템만 참조)
- `developer` 스킬로 프론트엔드 코드를 작성할 때 → 이 스킬의 컬러/컴포넌트 패턴을 적용
- `create_project`로 웹 프로젝트를 생성할 때 → 초기 UI 구조에 디자인 시스템 적용
- 어떤 작업이든 `.tsx`, `.css`, 프론트엔드 컴포넌트를 신규 생성하거나 대폭 수정할 때

### 프로젝트별 확장
- 새 프로젝트에서 UI를 만들 때는 해당 프로젝트의 기존 UI를 먼저 읽고, 없으면 이 디자인 시스템을 기본값으로 사용
- 프로젝트에 디자인 시스템이 이미 있으면 (예: 라이트 테마, 다른 색상) 그것을 우선 따르되, 이 스킬의 레이아웃/컴포넌트 패턴은 참고

## 디자인 시스템 (Hermes 기준)

컬러 팔레트, 컨테이너 max-width 전략, 3기기(갤럭시S26/iPadAir13/PC) 반응형 브레이크포인트, iframe/서드파티 위젯 모바일 터치 스크롤 검증, 컴포넌트 패턴(카드/버튼/입력/배지/모달/타임라인), 폰트, 아이콘, 상호작용, 네비게이션 상세 규격은 **`references/design_system.md`** 참조. 아래 워크플로우 2~4단계("기존 패턴 참조" / "디자인 시스템 적용" / "반응형 확인")에서 이 문서의 값을 그대로 적용한다.

## 워크플로우

1. **대상 파악**: 어떤 페이지/컴포넌트를 만들거나 수정할지 확인
1.4. **IMPORTANT — "왜 이 화면을 여는가" 파노라마 vs 조작대 vs 대화 결정**: <!-- 승격: 2026-04-23 agora UI 5회 재설계 "진짜 똑바로 사용자 관점에서" 교정 -->
   UI 설계 시작 전 첫 화면의 본질 속성을 3가지 중 하나로 명시 결정한다. 혼재하지 않는다.
   - **파노라마 (관제탑)**: "한 눈에 배운다 / 디지털트윈 현황 관조" — 스크롤 없는 한 화면에 다수 셀, 숫자·도넛·게이지·타임라인. 각 셀 클릭 시 드릴다운.
   - **조작대 (AI 명령)**: "실행이 목적" — 자연어 명령창 + 동사형 버튼(발송/생성/처리). plan → confirm → execute 흐름.
   - **대화 (챗)**: "ChatGPT 형 입구" — 단일 채팅 UI, 상황에 맞춰 AI 가 응답.
   기본값은 **파노라마**가 아닐 수 있다. 아키텍처.md 의 "궁극적 목표" 문장에서 동사를 추출해 결정한다 (예: "실행한다" → 조작대, "관조한다/본다" → 파노라마).
   잘못된 혼합 사례: 조회형 버튼 6개만 깔고 Action Layer 가 빠짐 (5회 반복 실수).

1.5. **IMPORTANT — 사용자 가치 정의 (모든 UI 작업 필수)**: <!-- 승격: lessons.md #3D 시각화 효용성 부재 — 3회 반복 승격 -->
   코드를 한 줄도 쓰기 전에 **3가지 질문**에 답한다:
   1. **"사용자가 이 화면에서 해결할 문제는?"** — 문제 식별, 현황 파악, 의사결정 등
   2. **"식별 후 할 수 있는 액션은?"** — 로그 보기, 재시작, 문서 열기, 필터링, 정렬 등
   3. **"기존 2D 테이블보다 이 방식이 더 빠른가?"** — 3D/특수 시각화는 2D보다 인사이트가 빠를 때만
   - **기본 뷰 = 정보 밀도가 높은 2D** (테이블, 바 차트, KPI). 3D/특수 시각화는 보조 토글.
   4. **"데이터 나열이 아니라 사용자의 질문에 답하는가?"** — ID/URN/메타데이터 목록은 카탈로그일 뿐, UI 아님. 사용자가 "그래서 뭐?"라면 설계 실패
   - **5초 규칙**: 화면을 보고 5초 안에 "문제 있음/없음"을 판단할 수 있어야 한다
   - **액션 연결 필수**: 문제 식별 → [로그 보기][재시작][문서 열기] 등 즉시 행동 가능해야 한다
   - **금지**: 예쁘기만 하고 정보 없는 시각화, 조작만 가능하고 결론 없는 3D, 호버해야 보이는 핵심 정보

1.6. **IMPORTANT — 정보구조 + 네비게이션 결정** (코드 작성 전 필수): <!-- 신설 2026-04-25 사용자 요청 "디자이너스킬은 비주얼만이 아니라 네비/UX/정보 효율까지" -->
   비주얼 디자인 전 다음 4단계를 거친다. 상세: `references/ia_navigation.md`.
   1. **정보 항목 카드소팅**: 모든 정보를 Primary(매번 보는 핵심) / Secondary(자주) / Tertiary(드릴다운 시) 3그룹 분류. Primary만 첫 화면 5초 영역에 배치.
   2. **사이트맵 (Mermaid 트리)**: 화면·모달 위계를 그린다. 깊이 4 초과 시 IA 재검토. 각 노드는 화면, 화살표는 navigation.
   3. **네비게이션 패턴 결정**: 메인 섹션 수 → 패턴 매트릭스 (≤3 탭 / 4~6 사이드바 / 7+ 사이드바+그룹). 모바일은 하단 탭 ≤5 또는 햄버거.
   4. **Breadcrumb 의무 조건 확인**: 깊이 ≥3 / 분기에서 진입 / 모달 아닌 페이지 전환 → breadcrumb 필수.

1.7. **IMPORTANT — User Flow 명세** (분기·실패 경로 포함): <!-- 신설 2026-04-25 -->
   시나리오 → 단계별 화면 → 결과를 Mermaid sequence/flow로 그린다. 상세: `references/ia_navigation.md` Section 3.
   - **진입점·종료점 명시**: 어디서 시작 / 어디서 끝
   - **분기 처리**: 알림 있음/없음, 한도 초과/정상, 신규/기존 사용자 — 각 분기마다 시각 차이
   - **실패 경로**: 네트워크 에러, 권한 없음, 데이터 없음 — 모두 처리 (state_matrix.md)
   - **5초 규칙 검증**: 첫 화면 5초 안에 사용자가 "현재 상태 + 다음 액션" 파악 가능?

1.8. **IMPORTANT — 인지 법칙 자체 점검**: <!-- 신설 2026-04-25 -->
   Hick / Miller / Fitts / Jakob / Aesthetic-Usability / Doherty / Tesler / Peak-End 8개 법칙 위반 검사. 상세: `references/ux_laws.md`.
   - **Hick**: 한 화면 클릭 가능 요소 7±2 초과? → 그룹화·검색·progressive disclosure
   - **Miller**: 동급 정보 항목 9+ 노출? → 카테고리·페이지네이션
   - **Fitts**: 모바일(360px)에서 클릭 타겟 < 44×44px? → 키우기 또는 가장자리 활용
   - **Doherty**: 응답 시간별 적절한 피드백? (<100ms 무 / 100~400ms active / 400ms+ spinner / 1s+ progress / 10s+ 백그라운드)
   - **Peak-End**: 첫 화면 + 완료 화면 + 에러 화면이 의도한 인상인가?

1.9. **IMPORTANT — State Matrix 명세** (모든 데이터 컴포넌트): <!-- 신설 2026-04-25 -->
   각 데이터 컴포넌트마다 6가지 상태 (Empty / Loading / Partial / Success / Error / Permission)의 시각·텍스트·액션을 표로 작성한다. 상세: `references/state_matrix.md`.
   - **Empty 3요소**: 왜 비어있는가 + 어떻게 채우는가 + 가이드 액션 버튼
   - **Loading 패턴**: < 400ms = active / 400ms~1s = spinner / 1s~10s = progress / 10s+ = background
   - **Error 4요소**: 무엇이 + 왜 + 어떻게 회복 + 누구에게 (회복 불가 시)
   - **Permission**: "이 정보를 보려면 X 권한 필요" + 권한 요청 액션

1.10. **IMPORTANT — Microcopy 검수**: <!-- 신설 2026-04-25 -->
   모든 텍스트는 디자인이다. 상세: `references/microcopy.md`.
   - **버튼 라벨 = 결과 동사** ("OK/확인" 금지, "저장" / "보내기" / "주문하기")
   - **확인 다이얼로그**: "OK/Cancel" 금지, 결과 명시 ("[삭제] [취소]" 또는 "[저장하고 나가기] [그냥 나가기]")
   - **에러 카피**: HTTP 코드 노출 금지, 사용자 언어로 무엇/왜/어떻게/누구
   - **빈 상태**: 왜·어떻게·액션 3요소
   - **시간/숫자**: 상대 시각 우선 ("3분 전"), 천 단위 콤마, 큰 숫자 축약 (1.2M)
   - **톤**: 진중한 존댓말, 마스코트·게임화·과도 이모지 금지

2. **기존 패턴 참조**: 해당 프로젝트의 기존 UI 컴포넌트/페이지를 읽어서 일관성 유지
3. **디자인 시스템 적용**: 위 가이드라인의 색상, 레이아웃, 컴포넌트 패턴을 적용
4. **반응형 확인**: sm/lg 브레이크포인트에서 레이아웃이 자연스러운지 확인
5. **실시간 연동**: WebSocket이 필요하면 기존 패턴(wsRef, onmessage 핸들러) 따르기
6. **빌드 확인**: Docker 빌드하여 TypeScript 에러 없는지 확인
7. **IMPORTANT — 디자인 일관성 체크 (완료 전 필수)**: <!-- 승격: lessons.md #새 UI 컴포넌트 작성 시 디자인 시스템 미확인 -->
   작업 완료 전 반드시 다음을 수행한다:
   1. **CSS 변수 확인**: 작성한 CSS에 하드코딩 색상(`#xxxxxx`)이 있는지 검사. 프로젝트에 `:root` CSS 변수가 있으면 반드시 `var(--xxx)` 사용
      ```bash
      grep -n '#[0-9a-fA-F]\{6\}' {수정한_CSS_파일} | grep -v '^[[:space:]]*//' | head -10
      ```
   2. **폰트 확인**: 하드코딩 폰트(`'Orbitron'`, `'Rajdhani'` 등) 대신 CSS 변수(`var(--font-tech)` 등) 사용 여부
   3. **기존 페이지와 비교**: 인접 페이지/컴포넌트의 CSS 패턴(배경색, 테두리, 호버 효과, 글로우)이 새 코드와 일치하는지
   4. **JS 인라인 스타일 검사**: `.js` 파일 내 `style.color = '#...'`, `background: '#...'` 패턴도 CSS 변수로 교체
   불일치 발견 시 즉시 수정한 후에만 완료 판정한다.

8. **IMPORTANT — 읽기 수준별 드릴다운 (Progressive Disclosure)**: <!-- 승격: 2026-04-23 "초등→중학→고등→대학→전문가 단계적으로 드릴다운" + "진중하되 알아들을 수준의 언어" 3회차 교정 -->
   **한 화면에 모든 독자 수준을 동시 노출하지 않는다.** 사용자 읽기 수준은 5단계로 구분하고, 기본은 가장 쉬운 수준만 보여준 뒤 "좀 더 자세히 보기" 로 한 단계씩 내려간다.

   | 레벨 | 어휘 원칙 | 설명 밀도 | UI 요소 |
   |------|-----------|-----------|---------|
   | 🐣 **초등** | 순우리말·쉬운 한자어. 영어 금지. | 1~2 문장 | 큰 숫자 + 짧은 한국어 |
   | 🐥 **중학** | 일상 한자어 OK. 영어 여전히 금지. | 3~4 문장 + 비교 | 간단 바차트, 지난 기간 대비 |
   | 🦉 **고등** | 학습 용어(분석/경향/우선순위). 영어 병기 가능. | 한 단락 | 바·파이 차트, 필터, 순위 |
   | 🎓 **대학** | 전공 용어(lineage, schema, ontology) + 한글 주석. | 여러 단락 | 관계도·테이블·뷰 전환 |
   | 🧑‍💻 **전문가** | URN, dry-run, API 경로, 약어. | 밀도 최고 | 전체 기능 UI |

   **드릴다운 규칙**:
   - 같은 주제를 **같은 카드 안에서** accordion 으로 한 단계씩 펼침. 전체 페이지 전환·레벨 점프 금지.
   - "좀 더 자세히 ▼" 로 한 단계 심화, "간단히 보기 ▲" 로 이전 수준 복귀.
   - 상단에 현재 수준 breadcrumb 표시 (예: `초등 › 중학 › 고등`).
   - **전문가 UI 바로가기 버튼을 초보 화면에 두지 않는다** — 드릴다운 마지막 단계에서만 노출.

   **톤 원칙 (모든 레벨 공통)**:
   - 진중하게. 마스코트 캐릭터, 친구 말투, 감탄사("와!/대박!"), 게임화(배지/레벨업) 금지.
   - 존댓말 유지. 단 어휘 난이도만 레벨별로 조정.
   - 이모지 과다 사용 금지 (주제별 1개 이하).
   - **아이콘 원칙 (2026-12-06 사용자 지시 — HARD)**: UI 요소(메뉴·탭·버튼·리스트 머리·빈 상태)에는 이모티콘을 아이콘으로 쓰지 않는다. 디자인 컨셉(예: 다크 글래스)에 맞춘 **한 세트의 단색 선 아이콘**만 쓴다.
     - **표준 세트 = Lucide** (ISC, `~/.local/share/lucide-static/icons/`, 2026-12-06 hey 앱·Hermes 웹 전체 적용). 없는 모양만 같은 24px 격자·선 굵기 2 로 직접 그린다. 한 화면 안에서 세트를 섞지 않는다.
     - 웹: 페이지 `<head>` 맨 앞에 `<script src="icons.js">` → `ic('search')`, 상태 점 `hdot('ok'|'warn'|'bad'|'off'|'info')`, 서버·사용자 데이터 이모지는 `icE(값)`(대응표로 아이콘, 모르면 글자). 아이콘을 새로 쓰면 `python3 ~/.anima/scripts/icons-web-build.py <web 폴더>` 로 icons.js 재생성.
     - Android: `R.drawable.ic_lu_<이름>` 을 코드에 쓰고 빌드 전 `python3 ~/.anima/scripts/icons-android-build.py app/src/main`(쓰는 것만 생성 + 서버 이모지용 `EmojiIcons.kt`). 붙이기는 `ui/Icons.kt` (`Icons.start`·`startDot`·`inline`).
     - 이모지→아이콘 대응표: `~/.local/share/lucide-static/emoji_map.tsv` (웹·앱 공용, 새 이모지는 여기 한 줄 추가). 크기 16~20, 글자와 수직 중앙, 간격 4~6.
     - 색: 기본 = 보조 글자색, 선택 = 강조 위 글자색. 아이콘만 다른 색으로 튀게 하지 않는다.
     - 접근성: 아이콘만 있는 버튼은 `contentDescription`/`aria-label` 필수, 글자와 함께면 아이콘은 장식(`aria-hidden`).
     - 점검: `python3 ~/.anima/scripts/ui-emoji-scan.py <UI 폴더>` 로 이모지 줄을 뽑아 화면 요소에 남은 것은 교체 대상(2026-12-06 전수조사: [[2026-12-06-14-13_UI_이모티콘_아이콘_전수조사]]). 본문 문장(대화 답·알림 문구) 속 이모지는 별개.
     - 예시 구현: hey 앱 `ui/SwipeNav.kt`·`ui/Icons.kt`, Hermes 웹 `web/icons.js`. 버튼 글자를 저장·복원할 때 `textContent` 대신 `innerHTML` (아이콘이 지워짐), 클릭 대상은 `e.currentTarget` (아이콘을 눌러도 버튼).

   **예시** — "이번 달 비용" 주제:
   - 초등: `0.12 달러  ·  이번 달 한도의 1%를 썼어요. 아직 많이 남았어요.`
   - 중학: + `이번 달이 23일째 지났는데, 날짜 기준 예상(77%)보다 76%p 적게 쓰고 있어요.` + 진행률 바
   - 고등: + 지출 스킬별 순위 바차트
   - 대학: + `ai_usage_logs 테이블 7일 세션별 토큰 분해` + 원본 쿼리
   - 전문가: `/api/ai-usage/by-source?days=7` 경로 + curl 예시 + JSON

   **구현 권장**: `openResultModal({ levels: [{key, label, render}] })` 같은 accordion 헬퍼 제공. 레벨 정의가 없으면 "해당 수준은 준비 중이에요" 명시. 참고: `web/agora.html` 의 `LEVEL_META` + `openResultModal`.

9. **IMPORTANT — 인터랙션 완결성 5요소 (모든 버튼/카드/링크 필수)**: <!-- 승격: lessons.md #디자이너야_클릭동작_네비게이션_필수 (2회 반복: 2026-04-22 "json만 보여주는게 의도?" + 2026-04-23 "빠짐없이") -->
   상호작용이 가능한 요소(버튼/카드/링크)를 만들 때, 아래 5가지를 **모두** 명시한다. 하나라도 빠지면 사용자가 "그래서 뭐?" 상태에서 막힌다.

   | # | 요소 | 무엇을 |
   |---|------|--------|
   | 1 | **Action** | 클릭 시 실제 수행할 동작 — 구체적 handler/함수명 (empty `onclick=""` 금지) |
   | 2 | **Visual Feedback** | `loading` · `disabled` · `success` · `error` 4상태 각각의 CSS 스타일 + 텍스트 |
   | 3 | **Navigation Target** | 이동할 목적지 — 같은 페이지 내 섹션(anchor), 다른 모드(`setMode('x')`), 모달, 외부 URL 명시 |
   | 4 | **Arrival State** | 도착 화면이 받는 파라미터 + 초기 포커스/스크롤 위치 (예: `focusUrn`, `scrollTo: 'today-kpis'`) |
   | 5 | **Return Path** | 이전 화면으로 돌아오는 경로 — breadcrumb / back button / ESC 키 / 모달 닫기 |

   **금지 패턴**:
   - `<button>` 이 action 만 있고 navigate/arrival 없음 → "눌렀는데 어디로 갔는지 모르겠음"
   - 클릭되는 `<div class="card">` 인데 hover 표시 없음 → "클릭 가능한지 모름"
   - 카드 클릭 후 loading 표시 없이 화면이 갑자기 바뀜 → "뭔가 잘못됐나?" 오해
   - 네비게이션 후 back 버튼 없음 → 사용자가 뒤로 가려고 브라우저 back 누르면 앱을 벗어남

   **구현 권장**: 프레임워크별로 `Button(spec)` / `Card(spec)` 헬퍼를 만들고 spec 에 5요소를 필수로 받는다. 누락 시 `console.warn` + 시각적 ⚠ 표시로 개발자에게 즉시 경고. 예시: `web/agora.html` 의 `AgoraButton`/`AgoraCard`.

   **검증**: UI 작업 완료 전 DevTools 콘솔에서 완결성 경고가 0건이어야 한다. 스텁/placeholder 화면이라도 "이 공간이 왜 있고 언제 완성되는지" 안내 + 최소 한 개의 Return Path 는 제공한다.

10. **IMPORTANT — Nielsen 10 휴리스틱 Validate** (UI 작업 완료 직전 의무): <!-- 신설 2026-04-25 -->
   `references/nielsen_heuristics.md` 의 10개 휴리스틱을 1~5점 채점한다. 3점 미만 항목은 완료 전 수정 필수.
   1. 시스템 상태 가시성 — 로딩/저장/진행률 표시
   2. 현실 세계 매핑 — 사용자 언어, 친숙한 아이콘
   3. 사용자 통제·자유 — undo, ESC, back 가용
   4. 일관성·표준 — 같은 액션=같은 라벨, 색상 의미 일관
   5. 에러 예방 — 비활성·confirm·자동 mask
   6. 인식 > 회상 — autocomplete, 최근 사용 노출
   7. 유연성·효율성 — 단축키, 즐겨찾기, 일괄 작업
   8. 미니멀리즘 — 핵심만 노출, 시각 노이즈 제거
   9. 에러 회복 — 무엇/왜/어떻게/누구
   10. 도움말·문서 — 인라인 도움말, 빈 상태 안내, 단축키 cheat sheet

11. **IMPORTANT — Single-Shell (레이아웃 합성)**: <!-- 신설 2026-05-24: Hermes "화면 안에 화면 안에 화면" 중첩 chrome 버그 (LIFE 입력 탭이 전체 앱을 iframe 재귀 embed) -->
   **앱 셸(titlebar·글로벌 네비·도메인 탭)은 한 화면에 정확히 한 번.** 셸을 가진 페이지를 다른 셸 안에 콘텐츠로 끼워 넣으면 셸이 N겹으로 쌓인다(중첩 chrome). 상세 원칙(셸/콘텐츠 분리 · 셸 숨김 CSS 안전 · 표시/숨김 !important 계층): `references/ia_navigation.md` §6.
   - **셸/콘텐츠 분리**: 글로벌 chrome 은 최상위에서 한 번만 렌더, 화면 전환은 콘텐츠 영역만 교체.
   - **iframe 은 격리가 본질일 때만** (외부 출처/샌드박스/레거시). 내부 화면 전환에 iframe 금지 — SPA 라우팅 또는 fragment 로드.
   - **embed 하려면 chrome-less 엔드포인트** (`?embed=1`/partial). 전체 앱(`/`)·셸 포함 페이지 embed 금지. 자기·조상 라우트 embed 금지(재귀 차단).
   - **셸 주입 스크립트는 멱등 + 컨텍스트 인지**: 이미 주입됐으면 skip, iframe 안이면 주입 자체 skip(CSS 숨김 미봉책 금지).
   - **레드플래그**: 탭 콘텐츠 = `<iframe src="/">`, hub·sub-page 가 같은 shell.js 로드, shell.js 안 "중복 chrome 숨김" 주석.

12. **IMPORTANT — 다중 차트 비교 = crosshair 연동 + 축 정렬**: <!-- 신설 2026-06-09: plutus 실험 리포트 모달 자산곡선+캔들 두 차트 crosshair 미연동 ("두개 이상 그릴 때 연동해서 비교 가능해야지") -->
   **같은 화면에 시간축을 공유하는 차트를 2개 이상 그리면, crosshair(십자선)를 반드시 연동**한다. 한 차트에 마우스를 올리면 나머지 차트도 같은 시점에 crosshair·값이 떠야 "같은 순간을 비교"할 수 있다. 연동 안 하면 두 차트가 따로 놀아 비교 불가.
   - **언제 트리거**: 한 뷰/모달에서 `createChart`(또는 동급 차트 인스턴스)를 2개 이상 만들 때. 단일 차트의 멀티 패널(캔들+거래량+RSI)은 내부 자동 동기라 예외. **별도 인스턴스 2개+가 핵심 조건**.
   - **필수 3요소**:
     1. **crosshair 양방향 연동** — 각 차트 `subscribeCrosshairMove` → 다른 차트에 `setCrosshairPosition`(시간 키 nearest 매칭). 한쪽만 연동(단방향) 금지.
     2. **시간축 동기** — 한 차트 줌/스크롤 시 나머지도 같은 가시 범위(`subscribeVisibleLogicalRangeChange` 또는 `setVisibleRange`). (비교의 전제)
     3. **플롯 좌측 정렬** — 가격축 라벨 폭이 다르면(예: 자산배수=한자리 vs 가격=억단위) 플롯 시작 X가 어긋나 연동 crosshair가 안 맞음 → 양 차트 `priceScale.minimumWidth`를 **둘 중 max 로 동적 통일**(고정값은 큰 쪽을 못 덮어 불충분). 데이터 변경(페이징/토글) 시 재통일.
   - **검증**: 한 차트 hover → 다른 차트 같은 시점 crosshair 표시 + 두 수직선이 같은 화면 X(가격축 폭 동일). lightweight-charts 라이브러리 기준 canonical 구현: `web/templates/index.html` 의 `_syncCross()` + `_repSyncScaleWidth()` (plutus).
   - **레드플래그**: 한 함수/뷰에 `createChart` 2회+ 인데 `subscribeCrosshairMove` 가 자기 정보표시용으로만 쓰이고 상대 차트 `setCrosshairPosition` 호출이 없음 → 미연동. 두 차트 가격축 폭 불일치 → X 어긋남.

## 디자인 전수 감사 모드 (Full Audit)

사용자가 "디자인 체크해줘", "디자인 감사", "테마 일관성 확인" 등으로 요청하면 **전수 감사 모드**를 실행한다. 감사 항목 20개(정적 분석 16개 + 동적 검증 4개), 결과 형식(✅/🟡/🔴), 감사 후 수정 워크플로우는 **`references/full_audit.md`** 참조.

## 데이터 진위 점검 모드 (Data-Truth Audit) <!-- 승격: 2026-05-02 사용자 직접 가르침 — agora 메인 KPI 4개 중 3개가 0/잘못 표시 (필드명 오타 + brief?q=today 미스매치) -->

> **트리거 문구**: "데이터 진위 점검해줘", "표시값 검증해줘", "유령 0 잡아줘", "KPI 정확한지 확인해줘", "data-truth audit", "fake-zero 검사"

UI 가 "잘 그려지지만 표시값이 거짓" 인 결함을 잡는 전용 점검. 레이아웃 감사(Full Audit)가 못 잡는 **API↔UI 계약 불일치** 와 **0/—/empty 의 fake-success** 를 표적. 발견 대상 5대 패턴(필드명 오타/엔드포인트 오용/타임존 어긋남/fake-empty/stale projection), 적용 시점(사용자 명시 요청 시 + UI 출시 직후 Chrome MCP 검증 단계 3-0-HARD 와 함께 자동 적용), 6단계 점검 프로토콜, 보고 형식, 오류 사례 데이터베이스는 **`references/data_truth_audit.md`** 참조.

## 프로젝트별 적용 노트

### Hermes (project_hermes)
- Vanilla JS + CSS (프레임워크 없음)
- JARVIS HUD 다크 테마 전용 (라이트 모드 없음)
- CSS 변수: `:root`에 정의된 `--bg`, `--surface`, `--accent` 등 사용 필수
- 공통 컴포넌트: `.hud-card`, `.hud-btn`, `.hud-section-title` 등 유틸리티 클래스 정의됨 (style.css 상단)
- WebSocket 실시간 업데이트 필수
- 글로벌 CommandBar가 layout.tsx에 이미 포함됨 — 모든 페이지에 pb-16 필요
- Docker 빌드: `docker compose up -d --build hermes`

## 디자인 토큰·컴포넌트 rename 시 영향도 체크 (HARD GATE — 2026-05-06)

CSS 변수 / 디자인 토큰 / 공통 컴포넌트 클래스 / hui.js 의 export 심볼을 **rename** 한 직후, work_report 직전에 **반드시** 1회 호출:

```bash
# 옛 토큰/심볼이 마스터 + 등록된 모든 vessel 의 web 디렉토리에 잔존하는지 종합 검사
bash ~/.anima/scripts/athena-impact-check.sh <옛-토큰명> --vessels=all
# 예) --accent-old → --accent
bash ~/.anima/scripts/athena-impact-check.sh "--accent-old" --vessels=all --exclude-prefix="--accent"
# 예) HUI.Button → HuiButton
bash ~/.anima/scripts/athena-impact-check.sh "HUI.Button" --vessels=all
```

- **트리거** (1개라도 충족 시 호출 의무): CSS 변수 rename / `.hud-*` 같은 유틸 클래스명 rename / hui.js export 심볼 변경 / hui-tokens.css 변수 정리 / athena-skin alias 추가·정리 / 디자인 시스템 메이저 버전 (예: HUI v1 → v2)
- **결과 처리**:
  - exit 0 (잔재 0건) → 그대로 work_report
  - exit 1 → 옛 토큰을 호출하는 모든 위치 (마스터 + vessel) 즉시 갱신 또는 임시 alias 추가 후 task 등록
  - exit 3 → 부분 결과 + 미검사 vessel 명시 후 진행 (단 보고서 frontmatter `impact_partial: <vessel-list>` 명시)
- **권장**: athena-skin 같은 cross-domain skin alias 가 있으면 wrapper 호출 후 alias 매핑 갱신 동기화. designer 작업의 가장 흔한 사고는 *마스터에서만 토큰 정리 + vessel 측 web 잔존* 패턴.

## 검증 기준
- [ ] **하드코딩 색상 0건**: CSS/JS에 `#xxxxxx` 하드코딩이 없고 모두 CSS 변수(`var(--xxx)`) 사용
- [ ] **폰트 CSS 변수**: 하드코딩 폰트명 대신 `var(--font-tech)`, `var(--font-ui)`, `var(--font-mono)` 사용
- [ ] **기존 페이지와 시각적 일관성**: 인접 페이지와 배경색, 테두리, 호버 효과, 글로우가 동일한 패턴
- [ ] 반응형 레이아웃 — 360px(갤럭시S26), 1024px(iPadAir13), 1920px(PC) 세 뷰포트 확인
- [ ] **서드파티/iframe 위젯 모바일 터치 스크롤** — xterm.js/iframe/PDF/지도 사용 시 폰에서 실제 스와이프 스크롤 동작 확인. PC 마우스 휠 OK ≠ 폰 OK
- [ ] **Single-Shell — 글로벌 chrome 1겹** — titlebar·글로벌 네비·도메인 탭이 (메인 + 모든 iframe 통틀어) 정확히 1개. 셸 포함 페이지(`/`·index)를 iframe 으로 embed 한 곳 0건. `document.querySelectorAll('#titlebar, nav.tabs, .domain-bar').length <= 1`
- [ ] **셸 숨김 CSS 가 자기 셸을 안 숨김** — 중복 chrome hide-CSS 가 `body > header` 같은 광범위 셀렉터로 자기 titlebar 까지 숨기지 않는가(`:not(#titlebar)`/화이트리스트). 자체 header 보유 sub-page **직접 진입** 시 titlebar 보임 + 자체 header 숨김 둘 다 (2026-05-24 "탑 메뉴 사라짐" 사고)
- [ ] **인터랙션 완결성 5요소 (버튼/카드/링크 전수)** — action · states(loading/error) · navigate · arrival · return(back) 모두 명시. DevTools 콘솔 completeness 경고 0건
- [ ] **정보구조 카드소팅 (Primary/Secondary/Tertiary)** — 모든 정보 항목이 위계 명시. 5초 영역에 Primary만
- [ ] **사이트맵 깊이 ≤ 4** — 그 이상이면 IA 재검토
- [ ] **네비게이션 패턴 매트릭스 따름** — 메인 섹션 수에 맞는 패턴 (탭/사이드바/햄버거)
- [ ] **User Flow Mermaid 명세** — 진입점·종료점·분기·실패 경로 모두 그려짐
- [ ] **인지 법칙 8개 자체 점검** — Hick·Miller·Fitts·Jakob·AesUsability·Doherty·Tesler·Peak-End 위반 없음 (또는 의도된 예외 명시)
- [ ] **State Matrix 명세** — 모든 데이터 컴포넌트의 6가지 상태(Empty/Loading/Partial/Success/Error/Permission)에 시각·텍스트·액션 정의
- [ ] **Microcopy 검수** — 버튼 라벨 결과 동사, 에러 4요소(무엇/왜/어떻게/누구), 빈 상태 3요소(왜/어떻게/액션), 톤 진중함
- [ ] **Nielsen 10 휴리스틱 채점** — 모든 항목 3점 이상
- [ ] 다크 테마 일관성
- [ ] 인터랙션 피드백 (호버, 포커스, 로딩, 비활성)
- [ ] TypeScript 빌드 에러 없음
- [ ] WebSocket 실시간 업데이트 연동 (해당 시)

## 사용 도구 (Tier 우선순위)
| Tier | 도구 | 용도 |
|---|---|---|
| T3 | HuggingFace (text2image) | AI 이미지 생성 (FLUX.1, 무료) |

### HuggingFace text2image 사용법
```bash
python3 ~/workspace/project_hermes/scripts/huggingface.py text2image "프롬프트" --output output.png
```

## 변경 이력

| 날짜 | 변경 내용 | 트리거 |
|------|----------|--------|
| 2026-04-15 | HuggingFace Inference API 연동 추가 | 사용자 요청 |
| 2026-04-19 | iframe/xterm 모바일 터치 스크롤 검증 항목 추가 (반응형/검증 기준/감사#20) | Hermes 터미널 폰 스크롤 불가 사건 (tmux mouse off + xterm 터치 미지원) |
| 2026-05-24 | **셸 숨김 CSS 안전 규칙** (§6 원칙 6 + 레드플래그/검증 + verifier grep#7 + 검증기준): hide-CSS 광범위 셀렉터(`body > header`)가 자기 titlebar 까지 숨김 → `:not(#titlebar)`/화이트리스트, self/iframe 두 모드 각각 검증 | ATHENA **탑 메뉴가 sub-page 직접 진입 시 사라짐** (hide-CSS self-page 모드가 athena-shell 의 `#titlebar` 까지 숨김) |
| 2026-05-24 | **§6 원칙 7 (표시·숨김 !important 계층 분리)** + verifier 관점10 보강: skin 의 `display:flex !important` 강제표시가 hide-CSS `display:none !important` 를 specificity 로 이겨 mirror 후에도 탭 잔존 | ATHENA sub-page 상단 탭이 좌측 사이드바 mirror 후에도 안 사라짐 |
| 2026-05-24 | **Single-Shell 원칙 추가**: `references/ia_navigation.md` §6 (레이아웃 합성, 현재 원칙 7개) + 워크플로우 11항 + 검증 기준. 앱 셸은 한 화면에 한 번 — 셸 포함 페이지를 다른 셸 안에 embed 금지 | Hermes "화면 안에 화면 안에 화면" 중첩 chrome 버그 (LIFE 입력 탭 → 전체 앱 iframe 재귀, ATHENA 동일) |
| 2026-04-25 | **정보 설계자 수준 확장**: references/ 디렉토리 신설 (`ux_laws.md`, `ia_navigation.md`, `state_matrix.md`, `microcopy.md`, `nielsen_heuristics.md`). 워크플로우 1.6~1.10 (IA·Nav/Flow/UX-laws/State/Copy) 단계 + 10 (Nielsen Validate) 추가. 검증 기준 8개 신규 항목. description 갱신 — "비주얼만이 아니라 네비게이션·UX·정보 효율까지" | 사용자 요청 "디자이너스킬은 비주얼만이 아니라 클릭 후 어디로 가는지 등 네비게이션과 사용자 경험·정보 전달 효율을 전문가 수준으로 검토·설계" |

## Clio 컨텍스트 활용 (L4 원칙)

이 스킬은 L4 Agent Consumption 레이어에 속한다. 작업 시작 시 다음을 따른다.

1. **컨텍스트 로드**: UserPromptSubmit 훅이 주입한 `[Clio Brief]` 블록이 있으면 먼저 읽어 관련 entity/events/reports를 파악한다. 없으면 `curl -s /api/clio/brief?q=<핵심키워드>` 또는 `bash ~/.anima/scripts/clio ask <키워드>` 로 조회.
2. **결과 기록**: 스킬이 만들어내는 주요 산출물(보고서, decision, incident 등)은 Clio에 URN 등록 (clio-postwrite-hook.sh 자동 또는 `clio new --kind=... --urn=...` 명시).
3. **L1/L2 직접 접근 금지**: Shield-DB(intel_items 등), Neo4j, JSONL에 직접 read/write하지 않는다. `/api/clio/*` (L3 intelligence API) 경유.
4. **Clio 없을 때**: graceful degradation (브리프 비어있으면 선행 보고서 scan 등 폴백). 기본 기능은 Clio 의존 없이 돌아가야 하나, Clio 있으면 품질 향상.

상세: persona.md "Clio 기반 에이전트 원칙" 섹션, 아키텍처.md "4계층 레이어 아키텍처" 섹션.
