#!/usr/bin/env bash
# 매시 카메라 이름 번역 — 언어 묶음 3개를 나란히 돌린다.
# crontab 줄에 직접 쓰면 ${g%%,*} 의 % 를 cron 이 줄바꿈으로 바꿔 명령이 잘린다(2026-12-18~22 번역 멈춤) → 스크립트로 뺐다.
cd "$(dirname "$0")/.." || exit 1
mkdir -p "$HOME/logs/geovision"
for g in ko,ja zh-CN,en,es,fr zh-TW,de,pt,vi; do
  k=${g%%,*}
  (flock -n "/tmp/gv-name-i18n-$k.lock" timeout 55m python3 -u scripts/translate-cam-names.py --max-min 50 --langs "$g" >> "$HOME/logs/geovision/name-i18n-$k.log" 2>&1 &)
done
