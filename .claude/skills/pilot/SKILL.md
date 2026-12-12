---
urn: urn:anima:skill:anima:pilot
id: 01KNYHAFPZZ0FPNRZKR2R5794N
name: pilot
description: |
  ⚠️ work_assist 스킬로 통합됨 (2026-07-18). "파일럿", "pilot", "업무 대행해줘", "대신 해줘" 등은
  이제 work_assist가 처리합니다. project_pilot(Python 엔진)의 evolution.py(정량적 자동 폐기)·
  planner.py(앱 키워드 라우팅) 개념은 work_assist SKILL.md에 이식되었습니다.
  이 스킬은 work_assist로 자동 리다이렉트됩니다.
  DO NOT TRIGGER: 항상 work_assist를 대신 호출하세요.
user_invocable: false
---
# ⚠️ pilot → work_assist 통합 완료

이 스킬은 **work_assist**로 통합되었습니다 (2026-07-18, fable 감사 후속 — pilot/work_assist 트리거 중복 정리).

**배경**: pilot(`~/workspace/project_pilot/`, 168개 파일 규모의 독립 Python 엔진 — context.py/planner.py/evolution.py/learner.py/playbook.py)과 work_assist(`~/papyrus/projects/project_view/pc_knowledge/`, 마크다운 지식 기반)가 "회사 업무를 화면 보면서 대신 처리"라는 같은 목적을 서로 다른 백엔드로 구현하고 있었습니다. work_assist가 실제 회사 업무(Outlook/Teams/Jenkins/K8S 등)에 이미 검증된 지식을 갖고 있어 work_assist를 기준으로 통합하기로 사용자가 결정했습니다.

- "파일럿", "pilot", "업무 대행해줘", "대신 해줘" 등의 트리거는 이제 **work_assist** 스킬이 처리합니다.
- project_pilot의 유용한 개념(성공/실패율 기반 워크플로우 자동 폐기, 앱 키워드 라우팅)은 work_assist SKILL.md의 "품질 추적·자동 폐기"/"앱 키워드 라우팅" 절로 이식되었습니다.
- `~/workspace/project_pilot/` 코드 자체는 삭제하지 않고 아카이브 상태로 보존됩니다 (`ARCHIVED.md` 참조).

## Clio 컨텍스트 활용 (L4 원칙)

이 스킬은 L4 Agent Consumption 레이어에 속한다. 작업 시작 시 다음을 따른다.

1. **컨텍스트 로드**: UserPromptSubmit 훅이 주입한 `[Clio Brief]` 블록이 있으면 먼저 읽어 관련 entity/events/reports를 파악한다. 없으면 `curl -s /api/clio/brief?q=<핵심키워드>` 또는 `bash ~/.anima/scripts/clio ask <키워드>` 로 조회.
2. **결과 기록**: 스킬이 만들어내는 주요 산출물(보고서, decision, incident 등)은 Clio에 URN 등록 (clio-postwrite-hook.sh 자동 또는 `clio new --kind=... --urn=...` 명시).
3. **L1/L2 직접 접근 금지**: Shield-DB(intel_items 등), Neo4j, JSONL에 직접 read/write하지 않는다. `/api/clio/*` (L3 intelligence API) 경유.
4. **Clio 없을 때**: graceful degradation (브리프 비어있으면 선행 보고서 scan 등 폴백). 기본 기능은 Clio 의존 없이 돌아가야 하나, Clio 있으면 품질 향상.

상세: persona.md "Clio 기반 에이전트 원칙" 섹션, 아키텍처.md "4계층 레이어 아키텍처" 섹션.
