---
urn: urn:anima:skill:anima:선생님
id: 01KNYHAF66C12H26AMHPK2EC0H
name: 선생님
description: |
  ⚠️ teacher 스킬로 통합됨. "설명해줘", "알려줘", "가르쳐줘" 등은 이제 teacher가 처리합니다.
  이 스킬은 teacher로 자동 리다이렉트됩니다.
  DO NOT TRIGGER: 항상 teacher를 대신 호출하세요.
user_invocable: false
---
# ⚠️ 선생님 → teacher 통합 완료

이 스킬은 **teacher**로 통합되었습니다 (2026-07-17, 스킬 트리거 3중복 정리).

"설명해줘", "알려줘", "가르쳐줘", "이해가 안돼", "어떻게 하는거야" 등의 트리거와 work_report의 "배움 노트" 섹션 생성은 이제 **teacher** 스킬이 처리합니다.

## Clio 컨텍스트 활용 (L4 원칙)

이 스킬은 L4 Agent Consumption 레이어에 속한다. 작업 시작 시 다음을 따른다.

1. **컨텍스트 로드**: UserPromptSubmit 훅이 주입한 `[Clio Brief]` 블록이 있으면 먼저 읽어 관련 entity/events/reports를 파악한다. 없으면 `curl -s /api/clio/brief?q=<핵심키워드>` 또는 `bash ~/.anima/scripts/clio ask <키워드>` 로 조회.
2. **결과 기록**: 스킬이 만들어내는 주요 산출물(보고서, decision, incident 등)은 Clio에 URN 등록 (clio-postwrite-hook.sh 자동 또는 `clio new --kind=... --urn=...` 명시).
3. **L1/L2 직접 접근 금지**: Shield-DB(intel_items 등), Neo4j, JSONL에 직접 read/write하지 않는다. `/api/clio/*` (L3 intelligence API) 경유.
4. **Clio 없을 때**: graceful degradation (브리프 비어있으면 선행 보고서 scan 등 폴백). 기본 기능은 Clio 의존 없이 돌아가야 하나, Clio 있으면 품질 향상.

상세: persona.md "Clio 기반 에이전트 원칙" 섹션, 아키텍처.md "4계층 레이어 아키텍처" 섹션.
