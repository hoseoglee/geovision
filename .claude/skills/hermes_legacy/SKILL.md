---
id: 01KSZC2KQT8E8TE72QNRKJBF72
urn: urn:anima:skill:anima:hermes_legacy
name: hermes_legacy
description: |
  Hermes Legacy (아카이브됨) — 레거시 Hermes vessel 통신 (아카이브됨)
  트리거: "hermes legacy", "hermes_legacy", "레거시 hermes"
  DO NOT TRIGGER: 다른 전문가 영역의 작업, 단순 인사/잡담, 이미 다른 스킬이 처리 중인 경우
user_invocable: false
---

# 🗄️ Hermes Legacy (아카이브됨)

> **아카이브됨 — 호출 불가.** 이 스킬은 비활성화되었으며 직접 호출할 수 없습니다. 새 작업에는 `hermes` 스킬을 사용하세요.

> hermes Skill Manager에서 자동 생성. 데이터: `~/papyrus/projects/project_hermes/skill-manager.json`

## 도메인
레거시 Hermes vessel 통신 (아카이브됨)

## 핵심 책임
- 레거시 Hermes 서버 제어 (현재 서버 없음)
- vessel 관리 및 응답 요약 전송
- 기존 통신 시스템 문서화

## 디자인 철학
- 아카이브됨 — 새 작업에는 hermes 스킬 사용
- 현재 서버 없으므로 기능 제한됨

## 사용 도구
_(도구 없음)_

## 작업 예시
- 레거시 Hermes 서버 상태 확인
- vessel 목록 조회

## 자기 papyrus
- 누적 지식: `~/papyrus/projects/project_hermes/experts/hermes_legacy/_knowledge.md`
- 교훈: `~/papyrus/projects/project_hermes/experts/hermes_legacy/lessons.md`
- 온톨로지: `~/papyrus/projects/project_hermes/experts/hermes_legacy/ontology.md`
- entities: `~/papyrus/projects/project_hermes/experts/hermes_legacy/entities/`
- timeline: `~/papyrus/projects/project_hermes/experts/hermes_legacy/timeline/`

## 검증 기준
- [ ] 응답이 도메인 책임 범위 내에 있음
- [ ] 디자인 철학을 위반하지 않음
- [ ] 새 발견/교훈을 papyrus에 기록함
- [ ] T1→T4 자원 우선순위 위반 없음

## 변경 이력
| 날짜 | 변경 내용 | 트리거 |
|------|----------|--------|
| 2026-04-17 | hermes Skill Manager에서 자동 생성 | 사용자 요청 |

## Clio 컨텍스트 활용 (L4 원칙)

이 스킬은 L4 Agent Consumption 레이어에 속한다. 작업 시작 시 다음을 따른다.

1. **컨텍스트 로드**: UserPromptSubmit 훅이 주입한 `[Clio Brief]` 블록이 있으면 먼저 읽어 관련 entity/events/reports를 파악한다. 없으면 `curl -s /api/clio/brief?q=<핵심키워드>` 또는 `bash ~/.anima/scripts/clio ask <키워드>` 로 조회.
2. **결과 기록**: 스킬이 만들어내는 주요 산출물(보고서, decision, incident 등)은 Clio에 URN 등록 (clio-postwrite-hook.sh 자동 또는 `clio new --kind=... --urn=...` 명시).
3. **L1/L2 직접 접근 금지**: Shield-DB(intel_items 등), Neo4j, JSONL에 직접 read/write하지 않는다. `/api/clio/*` (L3 intelligence API) 경유.
4. **Clio 없을 때**: graceful degradation (브리프 비어있으면 선행 보고서 scan 등 폴백). 기본 기능은 Clio 의존 없이 돌아가야 하나, Clio 있으면 품질 향상.

상세: persona.md "Clio 기반 에이전트 원칙" 섹션, 아키텍처.md "4계층 레이어 아키텍처" 섹션.
