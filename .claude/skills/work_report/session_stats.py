#!/usr/bin/env python3
"""현재 Claude Code 세션의 토큰 사용량과 소요시간을 추출한다.

Usage:
    python3 session_stats.py [session_id]

session_id 생략 시 탐지 순서:
  1. CLAUDE_CODE_SESSION_ID 환경변수 (authoritative — 추측 없음)
  2. ~/.claude/history.jsonl 최근 항목 중 배치 워커 cwd 를 제외한 것

출력: JSON 형식 (duration_min, input_tokens, output_tokens, cache_creation, cache_read, total_tokens)
"""
import json
import sys
import os
from datetime import datetime
from pathlib import Path

CLAUDE_HOME = Path(os.environ.get("CLAUDE_HOME", Path.home() / ".claude"))

# 배치 LLM 워커의 cwd — 이 project 의 세션은 "내 세션"이 아니다.
# 2026-07-15: history.jsonl 마지막 줄을 그대로 집던 탓에 배치 워커 세션(17215cd2)을
# 내 세션으로 오인해 work_report 의 tokens 필드에 엉뚱한 값이 들어갔다.
# 워커는 하루 1,000건 이상 돌아 마지막 줄을 점유할 확률이 매우 높다.
WORKER_PROJECTS = (
    os.environ.get("BGWORKER_CWD") or str(Path.home() / ".hermes-llm-cwd"),
)


def get_latest_session_id():
    # 1순위 — Claude Code 가 주입하는 환경변수. 가장 정확하고 경합이 없다.
    env_sid = os.environ.get("CLAUDE_CODE_SESSION_ID")
    if env_sid:
        return env_sid

    # 2순위 — history.jsonl 역순 스캔. 배치 워커 cwd 의 항목은 건너뛴다.
    history = CLAUDE_HOME / "history.jsonl"
    if not history.exists():
        return None
    try:
        with open(history, encoding="utf-8") as f:
            lines = f.readlines()
    except OSError:
        return None
    for line in reversed(lines):
        try:
            d = json.loads(line.strip())
        except (json.JSONDecodeError, ValueError):
            continue
        if d.get("project") in WORKER_PROJECTS:
            continue
        sid = d.get("sessionId")
        if sid:
            return sid
    return None


def find_session_file(session_id):
    projects_dir = CLAUDE_HOME / "projects"
    if not projects_dir.exists():
        return None
    for proj_dir in projects_dir.iterdir():
        candidate = proj_dir / f"{session_id}.jsonl"
        if candidate.exists():
            return candidate
    return None


def parse_ts(ts_str):
    return datetime.fromisoformat(ts_str.replace("Z", "+00:00"))


def get_stats(session_id=None):
    if session_id is None:
        session_id = get_latest_session_id()
    if not session_id:
        return {"error": "세션 ID를 찾을 수 없음"}

    session_file = find_session_file(session_id)
    if not session_file:
        return {"error": f"세션 파일 없음: {session_id}"}

    total_input = 0
    total_output = 0
    total_cache_creation = 0
    total_cache_read = 0
    first_ts = None
    last_ts = None

    with open(session_file, encoding="utf-8") as f:
        for line in f:
            d = json.loads(line.strip())
            ts = d.get("timestamp")
            if ts and isinstance(ts, str):
                if first_ts is None:
                    first_ts = ts
                last_ts = ts
            if "message" in d and isinstance(d["message"], dict):
                u = d["message"].get("usage")
                if u:
                    total_input += u.get("input_tokens", 0)
                    total_output += u.get("output_tokens", 0)
                    total_cache_creation += u.get("cache_creation_input_tokens", 0)
                    total_cache_read += u.get("cache_read_input_tokens", 0)

    duration_min = 0
    if first_ts and last_ts:
        start = parse_ts(first_ts)
        end = parse_ts(last_ts)
        duration_min = round((end - start).total_seconds() / 60)

    return {
        "session_id": session_id,
        "duration_min": duration_min,
        "input_tokens": total_input,
        "output_tokens": total_output,
        "cache_creation": total_cache_creation,
        "cache_read": total_cache_read,
        "total_tokens": total_input + total_output,
    }


if __name__ == "__main__":
    sid = sys.argv[1] if len(sys.argv) > 1 else None
    result = get_stats(sid)
    print(json.dumps(result, ensure_ascii=False))
