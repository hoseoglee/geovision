---
urn: urn:anima:skill:anima:knowledge_map
id: 01KNYHAF5EAXYTFA900A3M88G6
name: knowledge_map
description: "지식 맵/문서 관계 분석 스킬. '지식 맵 만들어', '문서 관계 분석', 'knowledge map', 'papyrus 지식 그래프', '문서 맵' 등 요청 시 트리거. papyrus 문서의 wikilink를 분석하여 관계 맵을 생성한다. DO NOT TRIGGER: 단순 문서 검색, 파일 찾기, 코드/커뮤니티 탐지용 범용 지식그래프(→ graphify)."
user_invocable: true
---
# knowledge_map — 프로젝트별 지식 그래프

## 사용자에게 주는 가치
- **papyrus 문서의 wikilink 관계를 분석하여 지식 맵 생성**


papyrus 문서들의 wikilink 관계를 분석하여 프로젝트 지식 맵을 생성하는 스킬.

## 워크플로우

1. `~/papyrus/` 내 모든 `.md` 파일을 스캔한다.
2. 각 파일에서 `[[wikilink]]` 패턴을 정규식으로 추출한다.
3. 파일 간 링크 관계를 adjacency list로 정리한다.
   - `{ "파일A": ["파일B", "파일C"], "파일B": ["파일D"] }` 형태
4. **고아 문서(orphan)** 식별: 어디서도 링크되지 않고, 다른 문서를 링크하지도 않는 문서를 찾는다.
5. **허브 문서** 식별: 가장 많이 참조(백링크)되는 상위 문서를 찾는다.
6. **Mermaid 다이어그램** 형식으로 시각화 코드를 생성한다.
   - 노드가 너무 많으면 상위 N개 허브 중심으로 서브그래프를 그린다.
7. 결과를 `~/papyrus/resources/지식맵_{날짜}.md`에 저장한다.

## 출력 형식

```markdown
---
tags: [knowledge-map, graph]
date: {날짜}
---

# 지식 맵 — {날짜}

## 요약
- 총 문서 수: N
- 링크 수: M
- 고아 문서 수: K
- 허브 문서 상위 5개: ...

## 허브 문서 (가장 많이 참조됨)
| 순위 | 문서 | 백링크 수 |
|------|------|-----------|
| 1    | ... | ... |

## 고아 문서
- ...

## 관계 그래프 (Mermaid)
```mermaid
graph LR
  A[문서A] --> B[문서B]
  ...
```

## 참고자료 (References)
없음
```

## 주의사항
- `.obsidian/` 폴더는 스캔에서 제외한다.
- `attachments/` 폴더 내 비-md 파일은 제외한다.
- wikilink에서 `|alias` 부분은 제거하고 실제 문서명만 추출한다 (예: `[[문서|별칭]]` → `문서`).

## 검증 기준

- [ ] papyrus 문서의 wikilink가 분석됨
- [ ] 관계 맵이 시각적으로 제시됨
- [ ] 고립된 문서(링크 없음)가 식별됨

## 변경 이력

| 날짜 | 변경 내용 | 트리거 |
|------|----------|--------|
| 2026-03-07 | 초기 생성 | 사용자 요청 |
| 2026-03-10 | 검증 기준, 변경 이력 추가 | /anima improve |

## Clio 컨텍스트 활용 (L4 원칙)

이 스킬은 L4 Agent Consumption 레이어에 속한다. 작업 시작 시 다음을 따른다.

1. **컨텍스트 로드**: UserPromptSubmit 훅이 주입한 `[Clio Brief]` 블록이 있으면 먼저 읽어 관련 entity/events/reports를 파악한다. 없으면 `curl -s /api/clio/brief?q=<핵심키워드>` 또는 `bash ~/.anima/scripts/clio ask <키워드>` 로 조회.
2. **결과 기록**: 스킬이 만들어내는 주요 산출물(보고서, decision, incident 등)은 Clio에 URN 등록 (clio-postwrite-hook.sh 자동 또는 `clio new --kind=... --urn=...` 명시).
3. **L1/L2 직접 접근 금지**: Shield-DB(intel_items 등), Neo4j, JSONL에 직접 read/write하지 않는다. `/api/clio/*` (L3 intelligence API) 경유.
4. **Clio 없을 때**: graceful degradation (브리프 비어있으면 선행 보고서 scan 등 폴백). 기본 기능은 Clio 의존 없이 돌아가야 하나, Clio 있으면 품질 향상.

상세: persona.md "Clio 기반 에이전트 원칙" 섹션, 아키텍처.md "4계층 레이어 아키텍처" 섹션.
