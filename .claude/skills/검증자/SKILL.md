---
urn: urn:anima:skill:anima:검증자
id: 01KNYHAFDT55XFWEHEDMBDXP3H
name: 검증자
description: |
  ⚠️ verifier 스킬로 통합됨. "검증해줘", "검증자", "코드 리뷰해줘" 등은 이제 verifier가 처리합니다.
  칸반 파이프라인의 리뷰 역할도 kanban/context.sh가 verifier를 직접 로드합니다.
  이 스킬은 verifier로 자동 리다이렉트됩니다.
  DO NOT TRIGGER: 항상 verifier를 대신 호출하세요.
user_invocable: false
---
# ⚠️ 검증자 → verifier 통합 완료

이 스킬은 **verifier**로 통합되었습니다 (2026-07-17, 스킬 트리거 3중복 정리).

"검증해줘", "검증자", "코드 리뷰해줘", "코드 검증", "리뷰 모드" 등의 트리거는 이제 **verifier** 스킬이 처리합니다. verifier는 마이그레이션·리브랜딩·서비스 통합 작업 시 관점 7(운영/인프라 잔존물) 자동 활성 등 이 스킬보다 훨씬 풍부한 검증 워크플로우를 갖고 있습니다.

칸반 파이프라인(`kanban/context.sh`)의 "리뷰" 역할도 이제 `soul/skills/verifier/SKILL.md`를 직접 로드합니다 — 더 이상 이 파일을 참조하지 않습니다.

## Clio 컨텍스트 활용 (L4 원칙)

이 스킬은 L4 Agent Consumption 레이어에 속한다. 작업 시작 시 다음을 따른다.

1. **컨텍스트 로드**: UserPromptSubmit 훅이 주입한 `[Clio Brief]` 블록이 있으면 먼저 읽어 관련 entity/events/reports를 파악한다. 없으면 `curl -s /api/clio/brief?q=<핵심키워드>` 또는 `bash ~/.anima/scripts/clio ask <키워드>` 로 조회.
2. **결과 기록**: 스킬이 만들어내는 주요 산출물(보고서, decision, incident 등)은 Clio에 URN 등록 (clio-postwrite-hook.sh 자동 또는 `clio new --kind=... --urn=...` 명시).
3. **L1/L2 직접 접근 금지**: Shield-DB(intel_items 등), Neo4j, JSONL에 직접 read/write하지 않는다. `/api/clio/*` (L3 intelligence API) 경유.
4. **Clio 없을 때**: graceful degradation (브리프 비어있으면 선행 보고서 scan 등 폴백). 기본 기능은 Clio 의존 없이 돌아가야 하나, Clio 있으면 품질 향상.

상세: persona.md "Clio 기반 에이전트 원칙" 섹션, 아키텍처.md "4계층 레이어 아키텍처" 섹션.
