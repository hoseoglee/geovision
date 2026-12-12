---
urn: urn:anima:skill:anima:screen_agent
id: 01KNYHAFX90YJJK2BJCTXQFBJE
name: screen_agent
description: |
  PC_B의 화면을 보면서 마우스/키보드로 윈도우를 자율 제어하는 스킬.
  트리거: "화면 보면서 ~해줘", "윈도우에서 ~해줘", "screen agent", "메시지 입력해줘"
  DO NOT TRIGGER: 일반적인 "PC에서 ~해줘"/업무 대행 요청 및 회사 업무 앱(Outlook/Teams/Excel) 특화 작업(→ work_assist — 2026-07-18 pilot 흡수 통합 후 이 스킬이 단일 진입점, screen_agent 엔진 위의 특화 스킬), 로컬 파일 작업, 코드 수정 등 라즈베리파이 내부 작업. 브라우저 자동화(→ claude-in-chrome MCP)
user_invocable: true
---
# Screen Agent Skill

## 사용자에게 주는 가치
- **PC 화면을 보면서 마우스/키보드 자율 제어**
- **윈도우 앱(메일/브라우저/문서) 자동 조작**


PC_B의 화면을 보면서 마우스/키보드로 윈도우를 자율 제어하는 스킬.

---

## KVM 서버 접속 · PC_B 환경 · IME 처리 · 기능 확장

> **상세**: `references/kvm_environment.md`(IP 자동감지·엔드포인트·좌표변환식·PC_B 환경정보·업무환경맵 참조), `references/ime_handling.md`(한/영 IME 전환 검증된 처리·한글 입력법), `references/extension_workflow.md`(KVM API 기능 부족 시 developer 스킬로 pi_kvm 자체 확장하는 절차).

- KVM 접속: `for ip in localhost <LAN_IP> <Tailscale_IP>; do curl -s --connect-timeout 2 "http://$ip:8080/snapshot" -o /dev/null && KVM="http://$ip:8080" && break; done` (실패 시 `cd ~/workspace/project_view && bash run.sh &`)
- 좌표 변환: `abs_x = snapshot_x / snapshot_width * 32767`, `abs_y = snapshot_y / snapshot_height * 32767`
- PC_B = Ubuntu GNOME(X11) + ibus-hangul IME. ASCII 타이핑 전 반드시 EN 모드 확인(한글 고착 시 `ibus engine xkb:us::eng` 또는 메뉴바 마우스 클릭 — KVM 키스트로크 토글은 불안정하므로 의존 금지). 상세 절차는 `references/ime_handling.md`.
- 작업 시작 전 `~/papyrus/areas/업무PC_환경맵.md`로 PC_B 상태 파악, 반복 탐색 금지.
- KVM API에 필요한 기능이 없으면 우회 대신 `developer` 스킬로 pi_kvm(`~/workspace/project_view`)에 기능을 추가한다. 상세는 `references/extension_workflow.md`.

---

## 핵심 원칙

### 0. 키보드 우선 — 마우스 좌표 클릭은 최후 수단
PC_B와의 통신은 **HID(키보드/마우스) + HDMI 캡처**만 가능. 네트워크 직접 통신 불가.
마우스 좌표 클릭은 신뢰성이 매우 낮으므로, **키보드만으로 모든 것을 수행**한다.

**조작 우선순위**:
1. **AutoHotkey 단축키** — `Ctrl+Alt+A`(AWS), `Ctrl+Alt+G`(GitHub) 등 커스텀 매크로
2. **Vimium** — 브라우저에서 `f`키 → 힌트 알파벳 입력 → 키보드로 클릭
3. **Windows 키보드 네비게이션** — `Win+숫자`, `Ctrl+L`, `Tab`, `Alt`, `Enter`
4. **click_text (OCR 클릭)** — 클릭 대상에 글자가 있으면 `/api/click_text` 로 글자를 찾아 정확히 클릭 (좌표 추측 X). "화면 인지 보조 API" 참조.
5. **KVM 마우스(좌표)** — 큰 타겟(> 50px)·아이콘 등 글자 없는 타겟만, 위가 모두 불가할 때 최후. 좌표는 OCR/스냅샷으로 확인.

> 1~3순위 각각의 구체적 단축키 목록(AutoHotkey 매크로, Vimium 사용법, Windows 키보드 네비게이션표)과 단축키별 신뢰도 맵은 `references/keyboard_shortcuts.md` 참조.

**마우스 사용 규칙** (불가피할 때만):
- 큰 타겟(창 중앙, 50px+ 버튼)만 클릭
- 작은 요소(북마크, 링크 텍스트)는 절대 마우스 금지 → Vimium/Tab 사용
- 클릭 전 스냅샷으로 타겟 크기 확인

### 1. CLI 우선 (PowerShell First)
GUI 클릭보다 **PowerShell/CMD 명령이 더 빠르고 정확**하다.
- 소프트웨어 설치 → `winget install`
- 시스템 정보 → `systeminfo`, `wsl -l -v`
- 서비스 관리 → `net start/stop`, `Get-Service`
- 환경변수 → `[Environment]::SetEnvironmentVariable()`
- 파일 관리 → `Get-ChildItem`, `Copy-Item`

**판단 흐름**: PowerShell을 먼저 열고 → CLI로 해결 가능한지 판단 → 불가능할 때만 GUI

### 2. 사전 확인 (Pre-Check)
작업 시작 전 **이미 완료된 상태인지 반드시 확인**한다:
```
"WSL 설치해줘"     → 먼저 `wsl -l -v` 실행
"Chrome 설치해줘"  → `winget list Google.Chrome` 또는 작업표시줄 확인
"Docker 설치해줘"  → `docker --version` 실행
"XX 열어줘"        → 스냅샷에서 이미 열려있는지 확인
```

### 3. 키보드 입력 우선
마우스 클릭은 좌표 부정확으로 오동작 가능성이 높다. 가능한 한 키보드 단축키·Tab 이동·Enter를 우선 사용한다.

---

## 키보드 단축키 신뢰도 맵

단축키별 신뢰도(높음/중간/낮음)와 폴백 대안 전체 표는 `references/keyboard_shortcuts.md` 참조.
**폴백 규칙**: 단축키 입력 후 스냅샷으로 확인 → 반응 없으면 즉시 대안으로 전환 (같은 키 재시도 금지)

---

## API 레퍼런스

### 화면 보기
```bash
curl -s $KVM/snapshot -o /tmp/screen.jpg                              # 960×540
curl -s "$KVM/snapshot?width=1920&height=1080" -o /tmp/screen_hd.jpg  # 1920×1080
```

### 마우스 — 절대좌표 (권장)
```bash
curl -s -X POST $KVM/api/mouse -H "Content-Type: application/json" \
  -d '{"action":"move_abs","x":16383,"y":16383}'
```

### 마우스 — 상대좌표 (보조)
```bash
curl -s -X POST $KVM/api/mouse -H "Content-Type: application/json" \
  -d '{"action":"move","dx":100,"dy":50}'
```

### 마우스 클릭
```bash
# 왼쪽/오른쪽 클릭
curl -s -X POST $KVM/api/mouse -H "Content-Type: application/json" \
  -d '{"action":"click","button":"left"}'
curl -s -X POST $KVM/api/mouse -H "Content-Type: application/json" \
  -d '{"action":"click","button":"right"}'
```

### 스크롤
```bash
curl -s -X POST $KVM/api/mouse -H "Content-Type: application/json" \
  -d '{"action":"scroll","direction":"down","amount":3}'
```

### 텍스트 입력
```bash
curl -s -X POST $KVM/api/type -H "Content-Type: application/json" \
  -d '{"text":"hello world"}'
# 기본값 press=0.05/delay=0.08 (BLE HID 신뢰 구간, ~0.13s/char) — 2026-06-12 실측 박제.
# press<0.04 면 BLE 에서 글자 대량 누락(키 down/up 패킷 합쳐짐). 더 안정 원하면:
#   {"text":"...", "press":0.06, "delay":0.12}
# 한글은 to_keystrokes 가 두벌식으로 변환(타깃이 한글 입력모드일 때 IME 가 조합).
```

> **IMPORTANT — 키 입력 누락/깨짐 진단(2026-06-12, IME 부분 2026-06-26 정정)**: ① 영문이 한글 자모로 깨짐 = 타깃 IME(ibus-hangul) 가 한글 모드 → ASCII 타이핑 전 영문(EN)으로 전환. **KVM 키스트로크 토글(Ctrl+Space/Super+Space/HangulMode)은 불안정하니 의존 금지** — 검증된 처리(`ibus engine xkb:us::eng` 명령 또는 메뉴바 마우스 클릭)는 `references/ime_handling.md` 참조. ② 글자 자체가 빠짐 = press 가 너무 짧음(서버 기본값 0.05 로 해소됨). ③ **검은 스냅샷** = (구버전) 캡처 워밍업 아티팩트 — **상시 워밍 백그라운드 캡처(`_capture_loop`)로 서버측 완전 해소**(커밋 ec41b33). 이제 스냅샷은 공유 `latest_frame` 을 즉시(~0.2s) 반환하고 항상 content. `/stream`·snapshot 이 단일 ffmpeg 를 공유(디바이스 단일 소유). 그래도 검정이면 **진짜 HDMI 무신호**(케이블/타깃 전원) 의심. DPMS 가설은 폐기(입력 없이 스냅샷만 반복해도 워밍되어 content = 디스플레이 절전 아님, 캡처 워밍업 문제였음).

### 키보드 단축키
```bash
curl -s -X POST $KVM/api/keyboard -H "Content-Type: application/json" \
  -d '{"keys":["Enter"]}'
curl -s -X POST $KVM/api/keyboard -H "Content-Type: application/json" \
  -d '{"keys":["c"],"modifiers":{"ctrl":true}}'
```

### 모든 키/버튼 해제 (작업 종료 시 필수)
```bash
curl -s -X POST $KVM/api/release
```

---

## 화면 인지 보조 API — 좌표 추측 대신 글자로 클릭 (2026-06-18 추가)

> **핵심: vision 으로 픽셀 좌표를 *추측*하지 말고, 화면 글자를 OCR 로 받아 정확히 클릭한다.**
> tesseract(kor+eng) 기반. 이게 마우스 오클릭(최대 실패원인)을 없앤다.

### OCR — 화면 텍스트 + 좌표 읽기
```bash
# 전체 단어 + 박스 (각 단어에 abs_x/abs_y 절대좌표 포함 → 변환 불필요)
curl -s "$KVM/api/ocr?limit=200"
# 특정 글자만 찾기
curl -s "$KVM/api/ocr?q=확인&match=contains"   # → {"found":true,"match":{abs_x,abs_y,...}}
```

### click_text — 글자를 찾아 바로 클릭 (권장 1순위)
```bash
curl -s -X POST $KVM/api/click_text -H 'Content-Type: application/json' \
  -d '{"text":"확인"}'                                  # "확인" 찾아 클릭
curl -s -X POST $KVM/api/click_text -d '{"text":"파일","double":true}'           # 더블클릭
curl -s -X POST $KVM/api/click_text -d '{"text":"새 탭","modifiers":{"ctrl":true}}'  # Ctrl+클릭
curl -s -X POST $KVM/api/click_text -d '{"text":"확인","dry_run":true}'           # 클릭 안 하고 좌표만
# 못 찾으면 HTTP 404 + {"candidates":[...]} (화면에 보이는 텍스트 후보) → 검색어 보정
# match: contains(부분,기본)|exact, occurrence: 여러 개면 N번째(위→아래, 0=첫)
```

### 영역 크롭 스냅샷 — 작은 텍스트 정밀 판독 (vision 토큰 절약)
```bash
# 원본 1920x1080 픽셀 좌표로 영역만 원본 해상도 크롭
curl -s "$KVM/snapshot?x=800&y=400&w=320&h=200" -o /tmp/region.jpg
```

### 원자적/수식 마우스 (왕복·레이스 감소)
```bash
curl -s -X POST $KVM/api/mouse -d '{"action":"click_abs","x":16383,"y":16383}'   # 이동+클릭 한 번에
curl -s -X POST $KVM/api/mouse -d '{"action":"double_click"}'                     # 더블클릭
curl -s -X POST $KVM/api/mouse -d '{"action":"click_abs","x":100,"y":200,"modifiers":{"ctrl":true}}'  # Ctrl+클릭
```

### 화면 변화 감지 — 액션 효과를 vision 없이 확인
```bash
# 클릭/타이핑 후 화면이 바뀌었는지 (다음 스냅샷/vision 전에 값싸게 확인)
curl -s -X POST $KVM/api/wait_change -d '{"timeout":5,"threshold":0.02}'
# {"changed":true/false,"ratio":0.07,"elapsed":0.4}
# settle_ms>0 면 변화 후 화면이 '안정'될 때까지 추가 대기 (로딩 완료 대기에 유용)
curl -s -X POST $KVM/api/wait_change -d '{"timeout":8,"settle_ms":600}'
```

### 배치 시퀀스 — 여러 액션 한 호출 (Ctrl+L → URL → Enter)
```bash
curl -s -X POST $KVM/api/sequence -H 'Content-Type: application/json' -d '{
  "actions":[
    {"type":"key","keys":["l"],"modifiers":{"ctrl":true}},
    {"type":"type","text":"github.com"},
    {"type":"key","keys":["Enter"]}
  ]}'
# type: key | type | mouse | click_text | sleep | release. stop_on_error 기본 true.
```

**권장 루프 (오클릭 최소화)**:
```
스냅샷 → (텍스트 타깃이면) click_text 로 바로 클릭 → wait_change 로 반응 확인 → 스냅샷 재확인
                            └ 좌표 추측 move_abs/click 은 click_text 가 못 찾을 때만
```

---

## 실행 루프

```
[0] 사전 확인: 이미 완료된 작업인지 CLI로 확인
[1] KVM 접속: IP 자동 감지 → KVM 변수 설정
[2] 스냅샷 촬영 → /tmp/screen.jpg 저장
    - 텍스트 읽기 필요 시: ?width=1920&height=1080 사용
    - UI 조작만 필요 시: 기본 960×540 사용
[3] Read 툴로 이미지 로드 → Vision으로 화면 분석
[4] CLI로 가능한 작업인지 판단
    → 가능: PowerShell 열고 명령 실행
    → 불가능: GUI 조작 진행
[5] 목표 요소 위치 파악 (스냅샷 이미지 좌표)
[6] 절대좌표 변환: abs_x = sx/width*32767, abs_y = sy/height*32767
[7] move_abs로 이동 → click으로 클릭
[8] 스냅샷 다시 촬영 → 결과 확인
[9] 목표 달성 시 /api/release 호출 후 종료
    미달성 시 [2]로 반복
```

---

## 실패 복구 전략

상황별 대응표(클릭 빗나감/단축키 무반응/창 안 보임/입력 안 먹힘/화면 잠김/UAC 팝업/예상치 못한 다이얼로그/KVM 연결 실패)는 `references/troubleshooting.md` 참조.

---

## 작업 유형별 플레이북

작업 유형별(소프트웨어 설치, 설정 변경, 브라우저 작업, 파일 관리, 관리자 PowerShell 열기, 환경 스캔, 셸/터미널 작업, 화면 자료화) 상세 절차는 `references/playbooks.md` 참조.

> **화면 자료화 핵심만 요약**: "캡처해서 문서/HTML로 만들어줘"는 화면 내용을 판독해 시맨틱 문서로 재구성하라는 뜻이지, 스크린샷 이미지를 그대로 붙여넣으라는 뜻이 아니다 (이미지 임베드는 명시 요청 시만). 셸 작업은 vision 왕복 대신 `/api/ocr`로 텍스트를 직접 회수한다.

---

## 한글 입력 방법

`/api/type`은 한글을 `to_keystrokes`로 **두벌식 키스트로크로 변환**해 직접 입력한다(2026-06 커밋 1b14d35). 타깃이 **한글 입력모드(ibus-hangul)일 때만** IME 가 자모를 음절로 조합하므로, 한글 보낼 땐 타깃을 한글 모드로 맞춘다. 클립보드 폴백을 포함한 상세는 `references/ime_handling.md` 참조.

---

## 핵심 규칙 요약

1. **CLI 우선** — PowerShell로 가능한 작업은 GUI 대신 CLI 사용
2. **사전 확인** — 작업 시작 전 이미 완료된 상태인지 확인
3. **매 액션 후 스냅샷** — 클릭/입력 후 반드시 결과 확인
4. **절대좌표(move_abs) 우선** — 스냅샷 좌표를 0~32767로 변환
5. **텍스트 읽기 시 고해상도** — 1920×1080으로 캡처
6. **키보드 입력 우선** — 마우스는 키보드로 불가능할 때만
7. **단축키 실패 시 즉시 폴백** — 같은 키 재시도 금지, 대안 사용
8. **작업 완료 후 `/api/release`** — 키/버튼 눌림 상태 해제
9. **불확실할 때는 스냅샷 먼저** — 추측 클릭 금지
10. **루프 최대 20회** — 미달성 시 사용자에게 보고 후 중단
11. **캡처는 수단, 결과물은 재구성** — "캡처해서 문서/HTML로" = 화면 내용을 판독해 시맨틱 문서로 재현. 스크린샷 이미지 임베드는 명시 요청 시만 ("화면 자료화" 플레이북 참조)

---

## 검증 기준

- [ ] KVM 서버 자동 감지 및 접속 성공
- [ ] 사전 확인(pre-check) 수행 후 불필요한 작업 회피
- [ ] 스냅샷 촬영 및 Vision 분석 성공
- [ ] 마우스 이동/클릭이 목표 위치에 정확히 수행됨
- [ ] 텍스트 입력(영문/한글)이 정상 동작
- [ ] 단축키 실패 시 폴백 대안 사용됨
- [ ] 작업 완료 후 /api/release 호출됨
- [ ] 20회 루프 이내에 목표 달성 또는 사용자에게 보고

## 변경 이력

| 날짜 | 변경 내용 | 트리거 |
|------|----------|--------|
| 2026-03-09 | 초기 생성 | 사용자 요청 |
| 2026-03-10 | 표준 템플릿 준수 (frontmatter, 검증 기준, 변경 이력) | /anima improve |
| 2026-03-11 | 고해상도 스냅샷 지원, 절대좌표(move_abs) 방식 추가, 좌표변환 공식 문서화 | 위키→마크다운 변환 작업 교훈 |
| 2026-03-27 | CLI 우선 원칙, IP 자동 감지, 사전 확인, 단축키 폴백 맵, 실패 복구 전략, 플레이북 추가 | WSL 설치 작업 교훈 |
| 2026-03-28 | 업무 환경맵 참조 규칙, 환경 스캔 플레이북 추가 | 업무 파악 작업 교훈 |
| 2026-06-01 | "화면 자료화 (캡처 → 문서/HTML)" 플레이북 + 핵심 규칙 11번 추가 — 캡처는 수단, 결과물은 콘텐츠 재구성 | BFF 운영구성안 캡처를 이미지로 박아 재작업 교훈 |
| 2026-06-08 | "기능 부족 시 — pi_kvm 자체 확장 (developer 스킬)" 섹션 추가 — HID/캡처 API에 필요 기능 없으면 우회 말고 developer로 project_view에 기능 추가 | 사용자 요청 (Super키 부재 등 KVM 입력 한계 대응) |
| 2026-06-18 | "셸/터미널 작업 (텍스트 무손실)" 플레이북 추가 — 셸 출력은 /api/ocr 로 한 번에 회수(vision 왕복 금지), 입력은 검증+alias로 글자드랍 방지 | clio docker 상태 확인이 스냅샷·페이지나눠읽기로 비효율 교훈 |
| 2026-06-18 | "화면 인지 보조 API" 섹션 추가 — OCR/click_text(글자로 클릭), 영역크롭, double/click_abs/수식클릭, wait_change, sequence. 좌표 추측(최대 실패원인) 제거. 조작 우선순위에 click_text 4순위 삽입 | pi_kvm API 확장 (screen_agent 관점 개선) |
| 2026-06-26 | **IME 정정+검증 처리 추가** — IME 가 Fcitx5 아닌 **ibus-hangul** 임을 실측 정정. "IME 한/영 — 검증된 처리" 블록 신설(KVM 키스트로크 토글 불안정→`ibus engine`/메뉴바 마우스, 영문 기본소스 재발방지, 자동화 원칙). 본문 Fcitx5/Ctrl+Space 잔재 정정. 호스트명 500TGA-500SGA 관측 주석 | clio 백필 모니터가 IME 한글 고착으로 멎고 KVM 키 토글이 안 먹은 사건 |

## Clio 컨텍스트 활용 (L4 원칙)

이 스킬은 L4 Agent Consumption 레이어에 속한다. 작업 시작 시 다음을 따른다.

1. **컨텍스트 로드**: UserPromptSubmit 훅이 주입한 `[Clio Brief]` 블록이 있으면 먼저 읽어 관련 entity/events/reports를 파악한다. 없으면 `curl -s /api/clio/brief?q=<핵심키워드>` 또는 `bash ~/.anima/scripts/clio ask <키워드>` 로 조회.
2. **결과 기록**: 스킬이 만들어내는 주요 산출물(보고서, decision, incident 등)은 Clio에 URN 등록 (clio-postwrite-hook.sh 자동 또는 `clio new --kind=... --urn=...` 명시).
3. **L1/L2 직접 접근 금지**: Shield-DB(intel_items 등), Neo4j, JSONL에 직접 read/write하지 않는다. `/api/clio/*` (L3 intelligence API) 경유.
4. **Clio 없을 때**: graceful degradation (브리프 비어있으면 선행 보고서 scan 등 폴백). 기본 기능은 Clio 의존 없이 돌아가야 하나, Clio 있으면 품질 향상.

상세: persona.md "Clio 기반 에이전트 원칙" 섹션, 아키텍처.md "4계층 레이어 아키텍처" 섹션.
