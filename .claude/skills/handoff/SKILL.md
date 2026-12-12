---
urn: urn:anima:skill:anima:handoff
id: 01KNYHAF7Q2ZVP653WAY81DWE9
name: handoff
description: "세션 종료 시 현재 작업 상태 스냅샷을 저장하여 다음 세션이 이어받을 수 있게 하는 스킬. 트리거: '핸드오프', '인수인계', '작업 넘기기', '다음 세션에 전달', 'handoff', '세션 넘기기', '세션 마무리하고 넘겨줘', '이어서 할 수 있게 저장해줘'. DO NOT TRIGGER: 일반 작업 중, 보고서 작성 요청 (work_report 스킬 사용), 단순 작업 요약 요청."
user_invocable: true
---
# Handoff Skill (세션 핸드오프)

## 사용자에게 주는 가치
- **세션이 바뀌어도 맥락이 이어진다 — 처음부터 설명 안 해도 됨**
- **다른 vessel에서도 이어받기 가능**
- **clio 컨텍스트 자동 첨부**


세션 종료 시 현재 작업 상태를 스냅샷으로 저장하여 다음 세션이 끊김 없이 이어받을 수 있게 한다.

## 세션 시작 시 (자동)

1. `~/papyrus/handoffs/` 디렉토리에서 가장 최근 핸드오프 파일을 확인한다.
2. 최근 핸드오프가 존재하면 사용자에게 안내한다:
   - "이전 핸드오프가 있습니다: {파일명}. 내용을 확인하시겠습니까?"
3. 사용자가 확인을 요청하면 핸드오프 내용을 읽고 컨텍스트를 복원한다.
4. **핸드오프를 받아서 작업을 시작하면 반드시 수령 기록을 남긴다** (아래 "핸드오프 수령 워크플로우" 참조).

## 핸드오프 수령 워크플로우

핸드오프를 확인하고 작업을 이어받을 때 반드시 수행한다:

### 1. 수령 기록

원본 핸드오프 문서의 하단에 `## 수령 기록` 섹션을 추가한다:

```markdown
## 수령 기록

| 일시 | Vessel | 처리 내용 | 보고서 |
|------|--------|----------|--------|
| yyyy-mm-dd hh:mm | {vessel ID} | 미완료 항목 N건 중 M건 처리 | [[보고서_파일명]] |
```

### 2. 미완료 항목 체크박스 갱신

작업 완료 시마다 원본 핸드오프의 `## 미완료 작업` 체크박스를 즉시 업데이트한다:
- `- [ ]` → `- [x]` 로 변경
- 항목 뒤에 `(완료: yyyy-mm-dd, [[보고서]])` 추가

### 3. 핸드오프 frontmatter 상태 갱신

- 모든 미완료 항목이 처리되면: frontmatter에 `status: completed`, `completed_at: "yyyy-mm-dd hh:mm"`, `completed_by: {vessel ID}` 추가
- 일부만 처리되면: `status: in_progress`, `picked_up_at: "yyyy-mm-dd hh:mm"`, `picked_up_by: {vessel ID}` 추가
- 원본 상태 없는 핸드오프는 `status: open`으로 간주

### 4. 타이밍

- **수령 즉시**: frontmatter에 `picked_up_at/by` 기록
- **항목 완료 시마다**: 체크박스 갱신
- **보고서 작성 시**: 수령 기록 테이블에 행 추가
- **모든 항목 완료 시**: `status: completed` 갱신

## 핸드오프 생성 워크플로우

사용자가 핸드오프를 요청하면 다음 단계를 수행한다:

### 1. 정보 수집

- 현재 세션의 대화 히스토리와 코드 변경사항을 리뷰한다.
- `~/.anima/vessels/local/{adapter}.yaml`에서 vessel 정보를 읽고, `python3 -m hermes_client instance get`으로 인스턴스 번호를 가져온다.

### 2. 핸드오프 문서 생성

다음 구조의 마크다운 문서를 작성한다:

```markdown
---
tags: [handoff]
date: yyyy-mm-dd
status: open
vessel: [vessel ID]
project: [프로젝트명]
---
# 세션 핸드오프

**Vessel**: [vessel ID]
**일시**: yyyy-mm-dd hh:mm
**프로젝트**: [프로젝트명 또는 작업 컨텍스트]

## 수행한 작업 요약
- [이번 세션에서 수행한 작업을 간결하게 요약]

## 미완료 작업
- [ ] [진행 중이었던 작업 1]
- [ ] [진행 중이었던 작업 2]
- [x] [완료된 작업 (참고용)]

## 중요 컨텍스트
- **발견한 이슈**: [디버깅 중 발견한 문제, 예상치 못한 동작 등]
- **주의사항**: [다음 세션에서 주의해야 할 점]
- **결정 사항**: [이번 세션에서 내린 기술적/설계적 결정]

## 다음 세션 우선순위
1. [가장 먼저 해야 할 작업]
2. [그 다음 작업]
3. [후순위 작업]

## 관련 파일
- `/absolute/path/to/file1`
- `/absolute/path/to/file2`

## Vessel 상태 스냅샷 (다중 머신 작업 시)
> 트리거: 작업이 여러 vessel 에 영향 또는 vessel 자체(routes/vessels.js, agent, install-vessel-agent.sh) 변경

```bash
# 핸드오프 작성 직전 1회 캡처
curl -sf http://localhost:3001/api/vessels | jq -c '.vessels[] | {name,type,meta:{remote:.meta.remote.host}}' > /tmp/vessel-snap.json
curl -sf http://localhost:3001/api/vessels/events?limit=10 | jq '.events[] | {ts,vessel,type,severity,value}' >> /tmp/vessel-snap.json
```

- **활성 vessel 목록** (count + 각 vessel name + agent fresh 여부)
- **최근 임계 알림** (events endpoint 결과 5건+)
- **agent fresh 인 vessel** vs **stale/없음** — 다음 세션이 SSH fallback 필요한지 결정
- **진행 중 commands queue** — 미처리 명령 있으면 다음 세션이 결과 폴링해야

## 참고자료 (References)
- [[관련_papyrus_문서]]
- 없음
```

### 3. 파일 저장

- 프로젝트명을 파악한다 (현재 작업 디렉토리, 대화 내용 등에서 추론).
- 파일명 형식: `yyyy-mm-dd-hh-mm_핸드오프_{프로젝트명}.md`
- 저장 경로: `~/papyrus/handoffs/`
- 디렉토리가 없으면 `mkdir -p ~/papyrus/handoffs/`로 생성한다.

### 3.5. Clio 컨텍스트 자동 첨부 (B9)

핸드오프 본문에 다음을 자동 첨부한다 (다음 세션이 작업을 빠르게 이해하기 위함):

```bash
~/.anima/scripts/clio recent --hours=12        # 최근 12시간 활동 entity
~/.anima/scripts/clio touched                  # 현재 세션이 다룬 ULID 목록
```

위 출력을 핸드오프 문서의 `## clio 컨텍스트` 섹션에 그대로 붙인다. 다음 세션이 시작 시 이 섹션을 읽고 `clio neighbors <ulid>` / `clio path` 등으로 컨텍스트를 확장할 수 있다.

### 4. 최근 핸드오프 링크 갱신

- `~/.anima/soul/memory/` 디렉토리가 없으면 생성한다.
- 저장한 핸드오프 파일을 `~/.anima/soul/memory/last_handoff.md`에 복사한다.
  - `cp ~/papyrus/handoffs/{파일명} ~/.anima/soul/memory/last_handoff.md`
- 이를 통해 다음 세션 시작 시 자동으로 최근 핸드오프를 로드할 수 있다.

### 5. 동기화

- Papyrus 동기화: `cd ~/papyrus && git add -A && git commit -m "handoff: {프로젝트명}" && git push origin main`
- Anima 동기화: `~/.anima/sync.sh push`

### 6. 확인

- 사용자에게 핸드오프 저장 완료를 알리고, 파일 경로를 제공한다.
- 다음 세션에서 자동으로 안내될 것임을 알린다.

## 검증 기준

### 생성 시
- [ ] 현재 작업 상태 스냅샷이 저장됨
- [ ] 다음 세션이 컨텍스트를 이어받을 수 있는 충분한 정보 포함
- [ ] 미완료 작업 목록이 명시됨
- [ ] frontmatter에 `status: open` 포함

### 수령 시
- [ ] 원본 핸드오프 frontmatter에 `picked_up_at/by` 기록됨
- [ ] 처리한 항목의 체크박스가 `[x]`로 갱신됨
- [ ] `## 수령 기록` 테이블에 처리 내역 추가됨
- [ ] 모든 항목 완료 시 `status: completed` 갱신됨

## 변경 이력

| 날짜 | 변경 내용 | 트리거 |
|------|----------|--------|
| 2026-03-07 | 초기 생성 | 사용자 요청 |
| 2026-03-10 | 검증 기준, 변경 이력 추가 | /anima improve |
