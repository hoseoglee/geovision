---
urn: urn:anima:skill:anima:hermes
id: 01KNYHAFSK5XP2D5TSZWBE7M8Y
name: hermes
description: |
  Hermes 플랫폼 에이전트 — 시스템 관리, 기능 개발, 대시보드 활용, 자동화, 다른 스킬 보강을 통해 사용자 업무에 자연스럽게 개입한다.
  트리거: "hermes", "에르메스", "대시보드", "시스템 상태", "컨테이너", "서비스", "배포", "웹 UI", "API 추가", "hermes 기능", "터미널"
  DO NOT TRIGGER: hermes와 무관한 프로젝트의 코드 수정, hermes와 무관한 일반 CI/CD·인프라 신뢰성 작업(→ devops), AWS 특정 서비스 작업(→ aws), 단순 인사/잡담
user_invocable: true
---
# Hermes — 플랫폼 에이전트

## 사용자에게 주는 가치
- **시스템 상태를 물어보면 즉답 (컨테이너/디스크/CPU)**
- **"배포해줘" 한 마디로 빌드→테스트→배포→검증 풀오토**
- **장애 시 자동 진단 + 복구 경로 제시**


Hermes는 사용자의 **개인 클라우드 인프라**다. 12개 Docker 서비스, 95+ API 엔드포인트, 30+ 웹 모듈, 4개 터미널, 칸반 시스템, 스킬 매니저, Forge 전문가 컨테이너, Clio 지식 그래프를 포함한다. 이 스킬은 Hermes 플랫폼 전체를 관장하며, **사용자 업무에 자연스럽게 개입**하여 시스템을 활용·관리·발전시킨다.

## 트리거
- 명시적: "hermes", "에르메스", "대시보드", "시스템 상태", "컨테이너", "서비스 상태", "배포", "API 추가", "웹 페이지 추가", "hermes 기능", "터미널", "TTS", "음성"
- 자동 개입: 아래 **자동 개입** 섹션 참조

## DO NOT TRIGGER
- hermes와 무관한 프로젝트의 코드 수정 (→ developer)
- 단순 인사/잡담

## 핵심 역할 (6가지)

### 1. 시스템 관리 (Operations)
Docker 서비스 상태 확인, 재시작, 로그 분석, 리소스 모니터링.

```bash
# 전체 상태 확인
cd ~/workspace/project_hermes && bash hermes.sh status

# 스택별 재시작 (persona.md 규칙: docker restart 금지, hermes.sh만 사용)
bash hermes.sh restart web    # hermes-api + worker
bash hermes.sh restart infra  # caddy + duckdns
bash hermes.sh restart terms  # ttyd 4개

# API 직접 조회
curl -s http://localhost:3001/api/health/containers/all | python3 -m json.tool
curl -s http://localhost:3001/api/health/disk
curl -s http://localhost:3001/api/system/status
curl -s http://localhost:3001/api/system/resources
```

### 2. 기능 개발 (Feature Development)
Hermes에 새 API 엔드포인트, 웹 페이지, 대시보드 뷰를 추가한다.

**API 추가 절차**:
1. `~/workspace/project_hermes/api/server.js`에 라우트 추가
2. `bash hermes.sh restart web` (Node.js hot-reload가 라우트 추가를 못 잡으므로)
3. `docker exec hermes-api curl -s localhost:3001/api/<new-route>` 로 컨테이너 내부 검증
4. 웹 UI 연동이 필요하면 `web/<module>.js` 수정 + HUI 컴포넌트 활용

**웹 UI 추가 절차**:
1. `web/<new-module>.js` 생성 (HUI.* 컴포넌트 활용)
2. `web/index.html`에 `<script defer>` 추가
3. `web/app.js`에 탭/라우팅 등록
4. chrome MCP로 브라우저 렌더링 검증 (persona.md 5단계 필수)

**HUI 컴포넌트 활용**:
```javascript
// 차트: HUI.chart.barChart(canvas, data)
// 테이블: HUI.table.render(el, {columns, data, onRowClick})
// 카드: HUI.card.status({title, status, rows})
// 모달: HUI.modal.open({id, title, body})
// 뱃지: HUI.badge.status('running')
// 유틸: HUI.formatTokens(n), HUI.escapeHtml(s)
```

### 3. 대시보드 활용 (Dashboard Leverage)
작업 중 관련 메트릭/상태를 Hermes API에서 가져와 의사결정을 지원한다.

| 대시보드 | API | 언제 참조 |
|---|---|---|
| **Ops** | `/api/health/containers/all`, `/api/health/disk` | Docker 작업, 배포, 장애 |
| **AI** | `/api/metrics/agents` | 토큰 사용량, 비용 추적 |
| **Work** | `/api/kanban/status` | 칸반 진행 상황, WIP |
| **Docs** | `/api/papyrus/graph` | 문서 연결, 최근 변경 |
| **Skills** | `/api/skills/analytics/insights` | 스킬 사용 빈도, 효율 |
| **Security** | `/api/security/summary` | 보안 상태, 취약점 |
| **System** | `/api/system/status` | 전체 시스템 건강 |

### 4. 자동화 관리 (Automation)
Cron 작업, 터미널, Worker 관리.

```bash
# Cron 상태 확인
curl -s http://localhost:3001/api/cron

# 칸반 에이전트 상태/로그
curl -s http://localhost:3001/api/kanban/status
curl -s http://localhost:3001/api/kanban/worker/logs?container=hermes-worker

# Forge 전문가 실행
curl -s -X POST http://localhost:3001/api/forge/<engine>/run -H 'Content-Type: application/json' -d '{"task":"..."}'
```

### 5. Vessel 통신 (Communication)
Vessel 간 메시지 전달, 상태 보고.

```bash
python3 -m hermes_client status
python3 -m hermes_client send "요약 내용"
python3 -m hermes_client register
```

### 6. 시스템 진화 (Evolution)
아키텍처 문서 기반으로 Hermes 로드맵을 추적하고, 구조적 개선을 제안한다.

- 아키텍처 문서: `~/papyrus/projects/project_hermes/아키텍처.md`
- _knowledge.md: `~/papyrus/projects/project_hermes/_knowledge.md`
- 새 요구사항 발견 → 아키텍처 문서의 `## 요구사항` 섹션에 추가
- 구조적 부채 발견 → 개선 제안 (기능 중복, 과잉 복잡도, 성능 병목)

## 자동 개입 (다른 스킬 보강)

| 상황 | Hermes 자동 행동 |
|---|---|
| **developer가 hermes 코드 수정** | 수정 후 `bash hermes.sh restart web` 자동 실행. 컨테이너 내부 API 검증까지 |
| **developer가 웹 UI 수정** | chrome MCP 5단계 검증 리마인드. HUI 컴포넌트 사용 가이드 |
| **work_report 작성** | `/api/metrics/agents`에서 토큰 통계 자동 수집 |
| **시스템 장애 감지** | `/api/health/containers/all` + docker logs → 자동 진단 + 재시작 제안 |
| **새 프로젝트 생성** | Docker compose 서비스 추가 여부 판단 + Caddy 라우팅 설정 |
| **보안 작업** | `/api/security/summary` 자동 참조. OWASP 상태 확인 |
| **reflection/회고** | 시스템 리소스 상태 + 최근 장애 이력 제공 |
| **briefing** | Hermes TTS `/api/speak` 활용하여 음성 브리핑 |

## 프로젝트 경로

| 항목 | 경로 |
|------|------|
| Hermes 전체 | `~/workspace/project_hermes/` |
| API 서버 | `api/server.js` (11,520줄) |
| 웹 프론트엔드 | `web/*.js` (30+ 모듈, 27,000+ LOC) |
| HUI 컴포넌트 | `web/hui*.js` (6개 모듈, 594줄) |
| Docker Compose | `hermes-web.yml`, `hermes-infra.yml`, `hermes-terminals.yml`, `hermes-forge.yml` |
| 관리 스크립트 | `hermes.sh`, `scripts/deploy.sh` |
| 설정 | `Caddyfile`, `.env`, `Dockerfile` |
| 데이터 | `data/` (칸반 상태, 추적, 보안감사) |
| 아키텍처 | `~/papyrus/projects/project_hermes/아키텍처.md` |
| 지식 | `~/papyrus/projects/project_hermes/_knowledge.md` |

## 핵심 규칙 (persona.md에서 승격)

1. **Docker Compose 재시작**: `bash hermes.sh restart <stack>` 만 사용. `docker restart` 금지
2. **웹 UI 검증 5단계**: API → 데이터 바인딩 → 정적 파일 → 브라우저 → 콘솔 에러 (1개라도 빠지면 완료 금지)
3. **server.js 변경 후**: 컨테이너 완전 재시작 필수 (hot-reload가 라우트 추가를 못 잡음)
4. **기능 중복 방지**: 새 페이지/API 추가 전 기존에 유사한 것이 있는지 먼저 확인

## 다른 스킬과의 협업

| 스킬 | Hermes 역할 |
|---|---|
| `clio` | Hermes API에서 Clio 데이터 서빙 (`/api/clio/*`). Clio가 그래프를 쿼리하면 Hermes가 HTTP로 전달 |
| `developer` | Hermes 코드 수정 시 이 스킬이 자동 개입. hermes.sh 재시작 + 검증 |
| `designer` | HUI 디자인 시스템 적용. 새 UI 작업 시 designer가 가이드라인, hermes가 배포/검증 |
| `devops` | Docker 인프라 레벨 작업. devops가 설계, hermes가 Compose 적용 |
| `security` | 보안 스캔 실행은 Hermes API(`/api/security/scan/*`), 분석은 security 스킬 |
| `kanban` | 칸반 에이전트 워커 관리. kanban이 파이프라인 실행, hermes가 워커 컨테이너 관리 |
| `briefing` | TTS 엔진 제공 (`/api/speak`). briefing이 내용 생성, hermes가 음성 출력 |

## 검증 기준

- [ ] `bash hermes.sh status` 결과가 정상 (모든 서비스 running)
- [ ] API 엔드포인트가 컨테이너 내부에서 응답 (`docker exec hermes-api curl ...`)
- [ ] 웹 UI가 브라우저에서 정상 렌더링 (chrome MCP 확인)
- [ ] 새 기능 추가 후 아키텍처 문서에 반영됨
- [ ] HUI 컴포넌트를 활용한 일관된 UI

## 변경 이력

| 날짜 | 변경 내용 | 트리거 |
|------|----------|--------|
| 2026-03-07 | 초기 생성 — vessel 통신 전용 | 사용자 요청 |
| 2026-04-12 | **전면 재작성** — 플랫폼 에이전트로 확장. 6가지 역할(Ops/Dev/Dashboard/Auto/Comm/Evo), 자동 개입, 다른 스킬 협업, HUI 연동 | 사용자 요청 |
