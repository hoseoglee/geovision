#!/usr/bin/env python3
"""보고서를 이메일로 발송 + shield-db `email_logs` 자동 기록 (agora 표시용).

Usage:
    python3 send_email.py <report_file> <to_email> [subject] [--source=<src>]

SMTP 설정은 anima secrets에서 읽음:
    smtp.host, smtp.port, smtp.user, smtp.password

secrets 조회 실패 시 환경변수 사용:
    SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD

logging:
    모든 발송 (성공/실패) 을 shield-db `email_logs` 에 INSERT.
    --source=<id> 또는 EMAIL_SOURCE env 로 호출자 식별 (기본: "unknown").
    실패해도 이메일 발송 자체는 막지 않음.
"""
import sys
import os
import subprocess
import smtplib
import json
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.mime.base import MIMEBase
from email import encoders
from pathlib import Path


def get_secret(key: str) -> str:
    script = os.path.expanduser("~/.anima/scripts/secret.sh")
    try:
        result = subprocess.run(
            [script, "get", key],
            capture_output=True, text=True, timeout=10
        )
        if result.returncode == 0 and result.stdout.strip():
            return result.stdout.strip()
    except Exception:
        pass
    return ""


def get_smtp_config() -> dict:
    return {
        "host": get_secret("smtp.host") or os.environ.get("SMTP_HOST", ""),
        "port": int(get_secret("smtp.port") or os.environ.get("SMTP_PORT", "587")),
        "user": get_secret("smtp.user") or os.environ.get("SMTP_USER", ""),
        "password": get_secret("smtp.password") or os.environ.get("SMTP_PASSWORD", ""),
    }


def log_to_shield_db(*, source, to_addr, from_addr, subject, body_preview,
                      attachment_path, attachment_name, success, error,
                      smtp_message_id, meta=None):
    """shield-db.email_logs INSERT. 실패해도 무시 (best-effort)."""
    try:
        sql = """
INSERT INTO email_logs
  (source, to_addr, from_addr, subject, body_preview, attachment_path,
   attachment_name, success, error, smtp_message_id, meta)
VALUES
  ($$%s$$, $$%s$$, $$%s$$, $$%s$$, $$%s$$, $$%s$$,
   $$%s$$, %s, $$%s$$, $$%s$$, $$%s$$::jsonb)
RETURNING id;
""" % (
            (source or "unknown").replace("$", ""),
            (to_addr or "").replace("$", ""),
            (from_addr or "").replace("$", ""),
            (subject or "").replace("$", "")[:1000],
            (body_preview or "").replace("$", "")[:2000],
            (attachment_path or "").replace("$", ""),
            (attachment_name or "").replace("$", ""),
            "TRUE" if success else "FALSE",
            (error or "").replace("$", "")[:1000],
            (smtp_message_id or "").replace("$", "")[:500],
            json.dumps(meta or {}).replace("$", ""),
        )
        # docker 권한은 호스트마다 다름 (mac: sudo 불필요, Linux prod: sudo 필요)
        # → docker 직접 시도 후 실패하면 sudo -n 으로 폴백.
        base = ["exec", "-i", "shield-db", "psql", "-U", "shield",
                "-d", "shield", "-tAc", sql]
        for cmd in (["docker"] + base, ["sudo", "-n", "docker"] + base):
            proc = subprocess.run(cmd, capture_output=True, text=True, timeout=10)
            if proc.returncode == 0:
                out = proc.stdout.strip()
                return int(out) if out.isdigit() else None
    except Exception:
        pass
    return None


def send_report(report_path: str, to_email: str, subject: str = "",
                 source: str = "") -> dict:
    """보고서를 이메일로 발송 + email_logs 자동 기록."""
    report = Path(report_path)
    source = source or os.environ.get("EMAIL_SOURCE", "") or "unknown"

    if not report.exists():
        log_to_shield_db(
            source=source, to_addr=to_email, from_addr="",
            subject=subject or "", body_preview="",
            attachment_path=str(report), attachment_name=report.name,
            success=False, error=f"파일 없음: {report_path}",
            smtp_message_id="",
        )
        return {"ok": False, "error": f"파일 없음: {report_path}"}

    config = get_smtp_config()
    if not config["host"] or not config["user"] or not config["password"]:
        log_to_shield_db(
            source=source, to_addr=to_email, from_addr=config.get("user") or "",
            subject=subject or "", body_preview="",
            attachment_path=str(report), attachment_name=report.name,
            success=False, error="SMTP 설정 없음",
            smtp_message_id="",
        )
        return {"ok": False, "error": "SMTP 설정 없음 (smtp.host/user/password in secrets)"}

    if not subject:
        name = report.stem
        parts = name.split("_", 1)
        work_name = parts[1] if len(parts) > 1 else name
        subject = f"[작업보고서] {work_name}"

    msg = MIMEMultipart()
    msg["From"] = config["user"]
    msg["To"] = to_email
    msg["Subject"] = subject

    body = f"작업 보고서가 첨부되어 있습니다.\n\n파일명: {report.name}"
    msg.attach(MIMEText(body, "plain", "utf-8"))

    attachment = MIMEBase("application", "octet-stream")
    attachment.set_payload(report.read_bytes())
    encoders.encode_base64(attachment)
    attachment.add_header(
        "Content-Disposition", "attachment",
        filename=("utf-8", "", report.name),
    )
    msg.attach(attachment)

    try:
        with smtplib.SMTP(config["host"], config["port"], timeout=30) as server:
            server.starttls()
            server.login(config["user"], config["password"])
            server.send_message(msg)
        log_id = log_to_shield_db(
            source=source, to_addr=to_email, from_addr=config["user"],
            subject=subject, body_preview=body[:500],
            attachment_path=str(report), attachment_name=report.name,
            success=True, error="",
            smtp_message_id=msg.get("Message-ID", ""),
            meta={"vessel": os.environ.get("VESSEL", "")},
        )
        return {"ok": True, "to": to_email, "subject": subject, "log_id": log_id}
    except Exception as e:
        log_to_shield_db(
            source=source, to_addr=to_email, from_addr=config["user"],
            subject=subject, body_preview=body[:500],
            attachment_path=str(report), attachment_name=report.name,
            success=False, error=str(e),
            smtp_message_id="",
        )
        return {"ok": False, "error": str(e)}


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--source=")]
    src_args = [a for a in sys.argv[1:] if a.startswith("--source=")]
    source = src_args[0].split("=", 1)[1] if src_args else ""

    if len(args) < 2:
        print(json.dumps({"ok": False, "error": "Usage: send_email.py <file> <to> [subject] [--source=X]"}))
        sys.exit(1)

    report_file = args[0]
    to_email = args[1]
    subject = args[2] if len(args) > 2 else ""

    result = send_report(report_file, to_email, subject, source=source)
    print(json.dumps(result, ensure_ascii=False))
    sys.exit(0 if result["ok"] else 1)
