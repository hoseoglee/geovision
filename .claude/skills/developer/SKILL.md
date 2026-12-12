---
urn: urn:anima:skill:anima:developer
id: 01KNYHAF0S5W7J6RE54TJJR3N9
name: developer
description: |
  개발자 스킬 - SDD(스펙 기반 개발) + 테스트 하네스 + Ralph Loop을 통합한 자동화 개발 워크플로우.
  최대 병렬 분업: 독립 모듈을 Agent로 동시 구현, 테스트/Docker/문서를 병렬 생성.
  트리거: "개발해줘", "developer", "개발자 모드", "개발 시작", "기능 만들어줘", "풀 개발", "full dev", "개선해줘", "improve", "우려사항 찾아줘"
  DO NOT TRIGGER: 단순 버그 수정, 코드 리뷰, 리팩터링만 요청, 이미 SDD/하네스를 직접 지정한 경우
user_invocable: true
---
# Developer Skill

## 사용자에게 주는 가치
- **"기능 만들어줘" 한 마디로 스펙→구현→테스트→배포까지 풀오토**
- **스펙이 먼저, 코드가 나중 — 만들고 나서 "이거 아닌데" 방지**
- **병렬 분업으로 2-3배 빠른 구현**


SDD(스펙 기반 개발), 테스트 하네스(TDD 루프), Ralph Loop(자동 반복)을 통합한 풀 개발 워크플로우.
**핵심 원칙: 독립적인 작업은 Agent 도구로 최대한 병렬 실행한다.**

## 코드 작성 원칙 = Ponytail (2026-12-05 연결)

**모든 코드 작성·수정 단계(Phase 0.5·2·3·4)는 `ponytail` 스킬(full 레벨) 규칙을 따른다.** 스킬 시작 시 `~/.claude/skills/ponytail/SKILL.md` 를 읽어 적용한다.
- 요지: 과제를 **완전히** 푸는 가장 작은 변경. 이미 있는 코드·표준 라이브러리·설치된 의존성 우선, 안 시킨 추상화·옵션·"나중을 위한" 코드 금지, 버그는 공유 코드에서 근본 원인 1회 수정.
- 의도적 지름길은 `shortcut: <한계>, <언제 업그레이드>` 주석으로 남긴다 → `/ponytail-debt` 로 추적.
- **절대 줄이지 않는 것**: 신뢰 경계 검증, 데이터 유실 방지 에러 처리, 보안, 접근성, 사용자가 요청한 것, 그리고 이 스킬의 스펙·테스트·검증 단계(작게 만든다 ≠ 검증을 건너뛴다).
- **서브에이전트에도 전파**: Phase 2/3/4 Agent 프롬프트에 "`~/.claude/skills/ponytail/SKILL.md` 규칙(full)을 따를 것" 한 줄을 반드시 포함한다.
- 사용자가 "ponytail ultra/lite" 를 말하면 해당 레벨, "normal mode" 면 해제.

## 사용법

```
/developer <feature_description> [--mode auto|guided] [--skip-spec] [--ralph]
# 기본 모드: auto (Ralph Loop). guided를 원하면 --mode guided 명시

/developer improve [--scope all|code|test|security|performance]
/developer youtube <url> [--name project_name] [--mode auto|guided]
```

- `feature_description`: 개발할 기능 설명
- `--mode auto`: Ralph Loop으로 자동 개발 **(기본값)**
- `--mode guided`: 단계별 사용자 확인 (명시적으로 지정 시)
- `--skip-spec`: 이미 스펙이 있으면 스펙 작성 건너뛰기
- `improve`: 현재 프로젝트를 분석하여 개선 사항을 제안하고, 사용자가 선택한 항목을 개발 프로세스로 실행
- `youtube <url>`: YouTube 영상의 스크립트를 가져와 프로젝트 생성 → 스펙 작성 → 개발까지 자동 실행
- `--name`: 프로젝트명 지정 (미지정 시 영상 제목에서 자동 추출)
- `--ralph`: auto 모드의 별칭

## 워크플로우 (최대 병렬 분업)

```
┌──────────────────────────────────────────────────────────┐
│  Phase 0: LEARN (과거 경험 참조)                          │
│  └─ developer_patterns.md 읽기 → 계획에 반영              │
│                                                          │
│  Phase 1: SPEC (순차 — 후속 작업의 기반)                  │
│  ├─ /sdd spec → 스펙 작성                                │
│  └─ /sdd plan → 구현 계획 + 의존성 그래프 생성            │
│                                                          │
│  Phase 2: SCAFFOLD (병렬 — 독립 산출물 동시 생성)          │
│  ├─ Agent A: 테스트 코드 작성 (Red)                       │
│  ├─ Agent B: 프로젝트 구조/보일러플레이트 생성             │
│  └─ Agent C: (웹) Dockerfile + docker-compose.yml 생성    │
│                                                          │
│  Phase 3: BUILD (최대 병렬 — 독립 모듈 동시 구현)          │
│  ├─ 의존성 그래프에서 병렬 그룹(Parallel Group) 추출       │
│  ├─ Group 1: [독립 모듈들] → 각각 Agent로 동시 구현       │
│  ├─ Group 2: [Group 1에 의존하는 모듈들] → 동시 구현      │
│  ├─ ...반복...                                           │
│  └─ 통합 코드: 모듈 간 연결/글루 코드 작성                 │
│                                                          │
│  Phase 4: HARNESS (순차 루프 — 전체 통합 검증)             │
│  └─ /test_harness → Red-Green 루프 (최대 10회)            │
│                                                          │
│  Phase 5: DEPLOY (웹 프로젝트, 순차)                      │
│  ├─ docker compose up --build -d                         │
│  └─ 헬스체크 + HTTP 200 확인                              │
│                                                          │
│  Phase 6: VERIFY (병렬 — 독립 검증 동시 수행)              │
│  ├─ Agent A: /sdd validate → 스펙 대비 검증               │
│  ├─ Agent B: /reflection → 자기 평가                      │
│  └─ Agent C: (웹) 브라우저/curl 검증                      │
│                                                          │
│  Phase 7: REPORT                                         │
│  └─ work_report → 작업 보고서                             │
│                                                          │
│  Phase 8: META-RETRO (워크플로우 자기 개선)                │
│  └─ developer_patterns.md 갱신 → 다음 개발에 반영          │
└──────────────────────────────────────────────────────────┘
```

## Phase 상세

### Phase 0: LEARN (과거 경험 참조)

**모든 개발 시작 전, 과거 패턴 + clio 그래프 컨텍스트를 읽어 계획에 반영한다.**

1. `~/.anima/soul/memory/developer_patterns.md`를 읽는다
2. **clio 그래프 조회** (자동):
   - `~/.anima/scripts/clio ask "<task 핵심 키워드>"` — 기존 유사 entity 확인 (중복 개발 방지)
   - `~/.anima/scripts/clio refs --ns=<project>` — 해당 프로젝트의 기존 entity map
   - 매칭 entity가 있으면: 기존 확장 vs 신규 개발 **Dedup-First** 판단 근거로 활용
   - 영향 분석이 필요한 경우: `clio neighbors --depth=2 <target_ulid>` — 수정 시 깨질 수 있는 이웃 목록

3. **clio impact (마이그레이션·도메인 분리·API 라우팅 변경 시 의무, 2026-05-13 Phase 2 MVP)**:
   - 작업이 **마이그레이션·도메인 분리·API 라우팅 변경·인프라 변경** 이면 시작 전 1회 실행:
     ```bash
     ~/.anima/scripts/clio impact <변경 대상 urn> --depth=1
     # 예: clio impact urn:api:route:GET:/api/clio/intel
     # 예: clio impact urn:config:caddy_handle:/api/clio/*
     # 예: clio impact urn:infra:container:clio-intel
     ```
   - 결과의 inbound/outbound 노드 list 를 **작업 계획에 반영**. 5+ layer (코드/인프라/UI/모니터링/호출자) enumeration 확인.
   - DEFINES (코드)·ROUTES (Caddy)·CALLS (UI)·HOSTS (컨테이너)·PROXIES_TO 5 종 relation 중 영향받는 것 모두 작업 계획에 등재.
   - 누락 layer 0 확인 후에만 BUILD 단계 진입. <!-- 박제: clio_영향_그래프_MVP_계획서.md 7-1 -->
   - 참고: `clio audit-routes` 는 post-commit hook 으로 자동 실행 (mismatch 발견 시 텔레그램 알림).
4. 현재 프로젝트의 기술 스택과 매칭되는 패턴이 있으면:
   - **최적 병렬 그룹 구조**를 계획에 반영한다
   - **반복되는 실수/함정**을 사전 경고로 plan에 포함한다
   - **기술 스택별 메모**를 constitution.md와 함께 참조한다
5. 매칭되는 패턴이 없으면 기본 워크플로우로 진행한다 (첫 사용 시)
6. clio 서버가 내려가 있거나 `clio ask` 실패 시에는 조용히 건너뛴다 (graceful degradation)

### Phase 0.5: DIAGNOSE (버그/문제 수정 요청 시)

버그 수정, 장애 복구, "안 된다" 류의 요청일 때 **해결책 적용 전에** 반드시 수행한다.

1. **증상 확인**: 에러 메시지, 로그, 스크린샷을 먼저 확인한다. 사용자 보고 = 초기 가설일 뿐
2. **계층 분류**: 네트워크(DNS/프록시) vs 인증(OAuth/Basic Auth/키체인) vs 권한(파일/UID) vs 런타임(코드 버그) 어디인지 구분
3. **근본 원인 파악**: 증상 → 직접 원인 → 근본 원인까지 추적한 후에야 수정 시작
4. **수정 후 검증**: "고쳤다" 선언 전에 동일 조건으로 재현 시도하여 실제 해결됐는지 확인

### Phase 1: SPEC (순차)

스펙과 계획은 후속 모든 작업의 기반이므로 순차 실행한다.

1. **프로젝트 확인**
   - `specs/constitution.md` 존재 확인. 없으면 `/sdd init` 먼저 실행
   - 기존 스펙이 있는지 확인 (`--skip-spec` 시 건너뜀)

2. **스펙 작성** → `/sdd spec <feature_name>`
   - 사용자 요구사항으로부터 기능 스펙 생성
   - 5C 품질 기준 자체 검증

3. **구현 계획** → `/sdd plan <feature_name>`
   - 스펙으로부터 구현 계획 생성
   - **IMPORTANT: 의존성 그래프 필수 포함**
   - 계획의 각 Step에 의존성을 명시하여 병렬 가능 여부를 판단한다:
     ```markdown
     ## 의존성 그래프
     Step 1 (DB 모델)
     ├── Step 2 (API 엔드포인트)  ──┐
     ├── Step 3 (서비스 로직)     ──┼── Step 5 (통합 연결)
     └── Step 4 (유틸리티)        ──┘

     ## 병렬 그룹
     - Group 1 (병렬): Step 1
     - Group 2 (병렬): Step 2, Step 3, Step 4
     - Group 3 (순차): Step 5
     ```

### Phase 2: SCAFFOLD (병렬)

스펙/계획이 확정되면 다음 산출물을 **Agent 도구로 동시 생성**한다:

```
동시에 실행:
├─ Agent A: 테스트 코드 작성
│   - 스펙의 AC-*를 테스트 케이스로 변환
│   - 엣지 케이스(EC-*) 테스트 포함
│   - 이 시점에서 테스트는 반드시 실패해야 함 (Red)
│
├─ Agent B: 프로젝트 구조 생성 (아래 "폴더 구조 표준" 참조)
│   - 필요한 디렉토리/파일 스켈레톤 생성
│   - 의존성 파일(requirements.txt, package.json 등) 업데이트
│   - 공통 인터페이스/타입 정의 (다른 Agent가 참조할 계약)
│   - **표준 로깅 설정**: 아래 "로깅 규약" 참조 — core/logger.py 보일러플레이트 자동 생성
│   - **logs/ 디렉토리** 생성 + .gitignore에 logs/*.log 추가
│
└─ Agent C: (웹 프로젝트만) Docker 설정 생성
    - Dockerfile: 멀티스테이지 빌드, 의존성 캐싱, 비root 사용자
    - docker-compose.yml: 서비스, 포트, 환경변수, 헬스체크
    - .dockerignore
```

**Agent 프롬프트 작성 시 필수 포함 사항:**
- 프로젝트 루트 경로
- **Ponytail 규칙 준수 지시** — "`~/.claude/skills/ponytail/SKILL.md` 를 읽고 full 레벨로 따를 것"
- 스펙 파일 경로 (읽어서 참조하도록)
- 계획 파일 경로 (읽어서 참조하도록)
- constitution.md 경로 (코딩 컨벤션 참조)
- 담당 범위 (어떤 파일을 생성/수정하는지 명확히)
- **다른 Agent가 담당하는 파일은 절대 수정하지 않도록 경고**

#### 폴더 구조 표준 + 로깅 규약

> **상세**: `references/scaffold_details.md` 참조
> - 5가지 폴더 구조 원칙 (Root=Gateway, 관심사 분리, 산출물 비추적, 내부 아키텍처 보존, 도구 설정 숨김)
> - Python/Node 프로젝트 템플릿
> - 로깅 규약 (logs/app.log + logs/error.log, JSON 구조화, log_healer 연동)

### Phase 3: BUILD (최대 병렬)

구현 계획의 의존성 그래프에 따라 **병렬 그룹별로 Agent를 투입**한다. 병렬 그룹 예시, Agent 간 충돌 방지 규칙(담당 파일 명시, 공유 파일은 메인이 통합), 통합 단계 절차는 `references/build_deploy_detail.md` 참조.

### Phase 4: HARNESS (순차 루프)

통합이 완료되면 전체 테스트를 돌린다.

- `/test_harness` 실행: 테스트 실행 → 실패 분석 → 수정 → 재실행
- 모든 테스트 통과할 때까지 반복 (최대 10회)
- 실패 수정 시에도 **독립적인 실패는 Agent로 병렬 수정 가능**:
  ```
  실패 3건 분석:
  ├─ test_user_create: models/user.py 버그 → Agent A 수정
  ├─ test_api_endpoint: api/routes.py 버그 → Agent B 수정
  └─ test_integration: 위 둘 해결 후 재확인 (순차)
  ```

### Phase 5: DEPLOY (웹 프로젝트, 순차)

웹 프로젝트인 경우에만 실행한다. 컨테이너 빌드+헬스체크 → HTTP 확인 → Cloudflare Tunnel 연결 → Telegram(Jarvis) 배포 알림 순으로 진행한다. 구체 명령어/스크립트는 `references/build_deploy_detail.md` 참조.

### Phase 6: VERIFY (병렬)

검증 작업들은 서로 독립적이므로 **Agent로 동시 수행**한다:

```
동시에 실행:
├─ Agent A: /sdd validate <feature_name>
│   - 스펙 대비 구현 검증
│   - 스펙 드리프트 감지
│   - specs/validations/{feature}_validation.md 생성
│
├─ Agent B: /reflection
│   - 5가지 관점 자체 평가
│   - 개선점 도출
│
└─ Agent C: (웹 프로젝트) 브라우저 검증
    - **IMPORTANT — Chrome MCP로 실제 브라우저에서 검증 (필수)**:
      1. `mcp__claude-in-chrome__tabs_context_mcp` → 탭 생성
      2. `mcp__claude-in-chrome__navigate` → localhost URL 접속
      3. `mcp__claude-in-chrome__computer` screenshot → 페이지 렌더링 확인
      4. `mcp__claude-in-chrome__read_page` → 변경된 UI 요소가 존재하는지 확인
      - Chrome MCP 연결 불가 시: `curl` health check + `docker logs` 에러 확인으로 대체
    - **IMPORTANT — public URL이 있으면 반드시 public URL에서도 검증**
      - DuckDNS, Cloudflare Tunnel 등으로 배포된 URL에서 실제 접속 확인
      - Chrome MCP `navigate` 또는 curl로 public URL 접근
      - HTTPS 인증서, 인증, 프록시 경유 동작 확인
    - 에러 발견 시 보고
```

- **Agent D: `ponytail-review`** — 이번 변경의 diff 를 리뷰(정확성→안전→부하→테스트→속도→군더더기). 지적사항 중 정확성·안전 항목은 Phase 4 로 되돌려 수정, 군더더기 항목은 삭제 후 재테스트.

#### 6-Z. **(조건부) athena-impact-check — 멀티 vessel 영향도 체크 (HARD GATE)** <!-- 2026-05-06 추가 -->

컨테이너/도메인/Caddy 라우트/환경변수 prefix/디자인 토큰/심볼 export 이름 변경 등이 있으면 verifier 호출 전 `bash ~/.anima/scripts/athena-impact-check.sh <옛-prefix> --vessels=all` 1회 실행 필수(HARD GATE). 트리거 목록, exit 코드별 처리는 `references/verify_retro_detail.md` 참조.

검증 결과를 종합하여 사용자에게 보고한다.
- 모든 검증 PASS → Phase 7로 진행
- FAIL 항목 → 수정 후 해당 검증만 재실행

### Phase 7: REPORT (파피루스 완료 보고서)

- `work_report` 스킬 실행 → `~/papyrus/records/`에 파피루스 완료 보고서 작성
- 보고서 필수 포함 항목:
  - Vessel ID, 소요시간, 토큰 사용량 (session_stats.py로 수집)
  - AI가 이해한 요청사항, 작업 내용, 작업 결과
  - 관련 문서(wikilink), 참고자료, 후속 작업 제안 5건
  - 회고(잘한 점, 개선할 점, 교훈)
- Papyrus git push로 GitHub 동기화
- 교훈이 있으면 `~/.anima/soul/memory/lessons.md`에 반영
- 병렬 실행 통계 포함 (몇 개의 Agent를 사용했는지, 어떤 그룹으로 분업했는지)

### Phase 8: META-RETROSPECTIVE (워크플로우 자기 개선)

**코드가 아닌 *워크플로우 자체*를 회고하여 `developer_patterns.md`를 업데이트한다.** work_report 작성 후 프로젝트 유형별 전략, 반복 실수, 병렬화 효과, 기술 스택 메모, 워크플로우 개선 이력을 갱신 후 `~/.anima/sync.sh push`로 동기화한다. 질문별 상세 체크리스트는 `references/verify_retro_detail.md` 참조. **IMPORTANT**: SKILL.md 자체는 수정하지 않는다. 개선 제안만 기록하고, 사용자 승인 후 별도로 수정한다.

## YouTube 모드 (/developer youtube)

> **상세**: `references/youtube_mode.md` 참조

YouTube 영상의 스크립트를 소스로 프로젝트 생성→스펙→개발 완료까지 자동 진행.

**Phase**: Y1(FETCH) → Y2(ANALYZE) → Y3(CREATE) → Y4(SPEC) → Phase 0~8(일반 워크플로우)

- Y1: yt-dlp/youtube-transcript-api/WebFetch로 스크립트 추출 (한국어 우선)
- Y2: 스크립트 분석 → 프로젝트 개요, 기능, 스택, MVP 도출 → 사용자 확인
- Y3: `/create_project`로 워크스페이스+papyrus 생성, `docs/youtube_source.md`에 원본 보존
- Y4: 분석 결과를 SDD 스펙으로 변환 → Phase 1(plan)부터 합류

---

## Ralph Loop 모드 (--mode auto / --ralph)

`auto` 모드에서는 ralph-loop 플러그인을 사용하여 전체 워크플로우(스펙→scaffold→병렬 build→하네스→배포→검증→보고)를 `--completion-promise "DEVELOPMENT_COMPLETE" --max-iterations 30`으로 자동 반복 실행한다. 전체 프롬프트 템플릿은 `references/ralph_loop_detail.md` 참조.

**auto 모드 주의사항:**
- 사용자 입력 없이 자동 진행되므로 스펙이 충분히 명확해야 함
- `--max-iterations 30`이 안전 장치 역할
- 중간에 중단: `/cancel-ralph`

## Improve 모드 (/developer improve)

> **상세**: `references/improve_mode.md` 참조

프로젝트 우려 사항을 자동 탐색→심각도별 분류→사용자 선택→개발 프로세스 실행.

**Step**: SCAN(병렬 5 Agent) → PRIORITIZE(심각도 분류) → SELECT(사용자 선택) → EXECUTE(Phase 진입)

- `--scope all|code|test|security|performance`로 탐색 범위 제한 가능
- 소규모(1-2파일) → Phase 3+4, 중/대규모 → Phase 1부터 풀 프로세스
- 독립 항목은 Agent로 병렬 실행, 의존성 있는 항목은 순차

## guided vs auto 선택 기준

| 상황 | 권장 모드 |
|------|----------|
| 요구사항이 명확하고 테스트 가능 | `auto` (Ralph) |
| 요구사항 불명확, 논의 필요 | `guided` |
| 기존 코드 수정이 많은 경우 | `guided` |
| 그린필드 프로젝트 | `auto` (Ralph) |
| 첫 번째 기능 개발 | `guided` |

## 병렬화 요약 (전체 흐름)

Improve(SCAN 병렬→PRIORITIZE 순차→EXECUTE 병렬/순차)와 일반 개발 흐름(Phase 0 LEARN 순차 → Phase 1 SPEC 순차 → Phase 2 SCAFFOLD 병렬 → Phase 3 BUILD 최대 병렬 → Phase 4 HARNESS 순차 루프 → Phase 5 DEPLOY 순차 → Phase 6 VERIFY 병렬 → Phase 7 REPORT 순차 → Phase 8 META-RETRO 순차)를 하나의 다이어그램으로 정리한 전체 요약은 `references/workflow_parallel_summary.md` 참조.

## 스킬 의존성

```
developer
├── sdd (spec, plan, implement, validate)
├── test_harness (TDD 루프)
├── ralph-loop (플러그인, auto 모드)
├── reflection (자기 평가)
├── work_report (보고서)
└── create_project (youtube 모드에서 프로젝트 생성)
```


## 코드 품질 가드 (2026-05-05 verifier 지적 6 패턴 반영)

코드 작성 직전 자문. 작은 비용으로 production-grade 결함 회피. 상세는 `lessons.md` `## pre-check | code-write` 섹션 + `## [process] verifier 지적 6 패턴` 항목.

| # | 패턴 | Bad | Good |
|---|------|-----|------|
| 1 | Shell injection | `exec(\\`bash ${var}\\`)` | `execFile('bash', [arg1, arg2])` |
| 2 | DB schema 가정 | 그냥 SQL 작성 | `\\d table` 확인 + 코드 주석 |
| 3 | ID 자가 구현 | `Math.random()` prefix | `crypto.randomUUID()` |
| 4 | SDD 비기능 누락 | "기능만 구현" | phase 끝 직전 수용 기준 ✅/❌ 표 작성 |
| 5 | 캐시 invalidation | TTL 만 | 5W (When/Where/Why/Who/eXpire) + ?fresh 옵션 |
| 6 | Cross-fs `mv` | `/tmp → /Volumes/` | tmpfile 을 target dir 안에 (`${dir}/.tmp.$$`) |

**적용 시점**:
- 새 함수/스크립트 작성 시 1초 자문 → 6 패턴 중 매치 있나?
- phase 끝 직전 self-verify (verifier 스킬 호출 전)

**자동화** (선택):
```bash
# 워크스페이스에서 자가 점검
grep -rE "exec\(['\"]" workspace/ | grep -v node_modules | head -10
grep -rE "Math\.random\(\)" workspace/ | grep -v node_modules
grep -rE "mv\s+(/tmp/|\$TMP)" workspace/scripts/ ~/.anima/scripts/
```

## 검증 기준

- [ ] SDD 스펙/계획 생성 완료 (의존성 그래프 포함)
- [ ] Phase 2에서 Agent 병렬 생성 실행됨
- [ ] Phase 3에서 의존성 그래프 기반 병렬 그룹별 Agent 구현 실행됨
- [ ] Agent 간 파일 충돌 없음
- [ ] 테스트 작성 및 전체 통과
- [ ] 스펙 검증(validate) PASS
- [ ] Phase 6에서 검증 작업 Agent 병렬 실행됨
- [ ] 웹 프로젝트: Docker Compose로 컨테이너 정상 실행
- [ ] 웹 프로젝트: 브라우저에서 페이지 렌더링 정상
- [ ] 웹 프로젝트: **데이터 바인딩 완전성** — 모든 KPI/차트/리스트에 실제 API 데이터가 표시됨. 하드코딩 값(`"-"`, `"0"`, `"Loading..."`, `"coming soon"`) 잔존 금지. API 응답 키와 프론트 기대 키 대조 완료
- [ ] 웹 프로젝트: Cloudflare Tunnel public URL 생성 및 접속 확인
- [ ] 웹 프로젝트: public URL이 있으면 해당 URL에서 E2E 검증 완료
- [ ] 웹 프로젝트: Telegram Jarvis로 배포 알림 전송 완료
- [ ] 작업 보고서 생성 (분업 현황 포함)
- [ ] Phase 0: 과거 패턴 참조 (있으면 계획에 반영)
- [ ] Phase 8: developer_patterns.md 메타-회고 갱신
- [ ] auto 모드: Ralph Loop 정상 동작
- [ ] improve: 병렬 Agent 스캔 실행됨
- [ ] improve: 심각도별 분류 제안 목록 사용자에게 제시됨
- [ ] improve: 선택 항목이 적절한 Phase부터 실행됨
- [ ] improve: 실행 후 기존 테스트 통과 확인
- [ ] youtube: 스크립트 추출 성공 (3가지 방법 중 1개 이상)
- [ ] youtube: 분석 결과(개요, 기능, 스택, MVP)가 사용자에게 제시됨
- [ ] youtube: /create_project로 프로젝트 생성됨
- [ ] youtube: docs/youtube_source.md에 원본 스크립트 보존됨
- [ ] youtube: SDD 스펙이 스크립트 기반으로 작성됨
- [ ] youtube: 이후 일반 Developer 워크플로우(Phase 0~8) 실행됨

## 변경 이력

| 날짜 | 변경 내용 | 트리거 |
|------|----------|--------|
| 2026-03-10 | YouTube 모드 추가 (Phase Y1~Y4 + 검증 기준) | 사용자 요청 |
