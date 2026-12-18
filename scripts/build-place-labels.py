#!/usr/bin/env python3
"""지도 지명 라벨(시·도/주, 도시, 한국 시·군·구) 언어별 파일 생성기 — 2026-12-18.

줌인하면 나라 이름 아래 단계 지명이 보이도록 public/geo/places/<언어>.json 을 만든다.
행: [이름, 경도, 위도, 보이는 최대 카메라 거리(m), 종류(0=시·도/주, 1=도시, 2=시·군·구, 3=구)]
나라 이름도 언어별로 public/geo/countries/<언어>.json (한국어는 기존 country-labels.json 그대로 사용).

원천: Natural Earth 10m populated places / 10m admin-1 / 50m admin-0 (공개 도메인)
  + server/kr-regions.json (한국 시도·시군구, 2026 개편 반영) — 한국어 화면에서만 한국 지명을 이걸로 대체.
사용:
  mkdir -p /tmp/ne && cd /tmp/ne && for f in 10m/cultural/ne_10m_populated_places 10m/cultural/ne_10m_admin_1_states_provinces 50m/cultural/ne_50m_admin_0_countries; do
    curl -sSLO https://naciscdn.org/naturalearth/$f.zip && unzip -oq $(basename $f).zip; done
  python3 -m venv /tmp/ne/v && /tmp/ne/v/bin/pip install pyshp
  /tmp/ne/v/bin/python scripts/build-place-labels.py /tmp/ne
"""
import json
import math
import os
import sys

import shapefile  # pyshp

NE = sys.argv[1] if len(sys.argv) > 1 else '/tmp/ne'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'geo')

LANG_FIELD = {'ko': 'KO', 'en': 'EN', 'ja': 'JA', 'zh-CN': 'ZH', 'zh-TW': 'ZHT',
              'es': 'ES', 'fr': 'FR', 'de': 'DE', 'pt': 'PT', 'vi': 'VI'}


def nm(rec, lang, upper):
    f = LANG_FIELD[lang]
    keys = [f'NAME_{f}', 'NAME_EN', 'NAME'] if upper else [f'name_{f.lower()}', 'name_en', 'name']
    for k in keys:
        try:
            v = (rec[k] or '').strip()
        except (KeyError, IndexError):
            v = ''
        if v:
            return v
    return ''


def km(a, b):
    dx = (a[0] - b[0]) * 111 * math.cos(math.radians((a[1] + b[1]) / 2))
    return math.hypot(dx, (a[1] - b[1]) * 111)


# 큰 지명일수록 멀리서도 — 지구 전체에서 글자가 겹쳐 뭉개지지 않게 등급별로 끊는다
def admin1_dist(labelrank):
    return 3.0e6 if labelrank <= 3 else 2.0e6 if labelrank <= 5 else 1.3e6


def place_dist(scalerank):
    return (7e6 if scalerank <= 1 else 3.5e6 if scalerank <= 3 else 1.8e6 if scalerank <= 4
            else 1.1e6 if scalerank <= 6 else 6e5 if scalerank == 7 else 3.5e5 if scalerank == 8 else 2.2e5)


def r4(x):
    return round(x, 4)


def main():
    places = shapefile.Reader(os.path.join(NE, 'ne_10m_populated_places'), encoding='utf-8').records()
    admin1 = shapefile.Reader(os.path.join(NE, 'ne_10m_admin_1_states_provinces'), encoding='utf-8').records()
    admin0 = shapefile.Reader(os.path.join(NE, 'ne_50m_admin_0_countries'), encoding='utf-8').records()
    kr = json.load(open(os.path.join(ROOT, 'server', 'kr-regions.json'), encoding='utf-8'))

    os.makedirs(os.path.join(OUT, 'places'), exist_ok=True)
    os.makedirs(os.path.join(OUT, 'countries'), exist_ok=True)
    for lang in LANG_FIELD:
        rows = []
        ko_kr = lang == 'ko'
        a1 = []
        for r in admin1:
            if ko_kr and r['iso_a2'] == 'KR':
                continue
            n = nm(r, lang, False)
            if not n or r['latitude'] is None:
                continue
            p = (r['longitude'], r['latitude'])
            a1.append((n, p))
            rows.append([n, r4(p[0]), r4(p[1]), int(admin1_dist(r["labelrank"] or 9)), 0])
        if ko_kr:
            # kr-regions.json 은 재난문자 대조용이라 옛 이름(전라남도·광주광역시)도 같이 있다 → 지도엔 2026 통합 이름만,
            # 광주는 찾기 쉽게 도시 이름표로 남긴다
            merged = '전남광주통합특별시' in kr['sido']
            old_names = {'전라남도', '광주광역시'} if merged else set()
            if merged:
                lat, lng = kr['sido']['광주광역시']
                rows.append(['광주', r4(lng), r4(lat), 1100000, 1])
            for sido, (lat, lng) in kr['sido'].items():
                if sido in old_names:
                    continue
                a1.append((sido, (lng, lat)))
                rows.append([sido, r4(lng), r4(lat), 1600000, 0])
            for sido, sggs in kr['sgg'].items():
                if sido in old_names:
                    continue
                for name, (lat, lng) in sggs.items():
                    # '수원시팔달구' 처럼 일반시 아래 구는 '팔달구'로, 더 가까이 갔을 때만
                    parent = next((q for q in sggs if q != name and name.startswith(q)), None)
                    if parent:
                        rows.append([name[len(parent):], r4(lng), r4(lat), 120000, 3])
                    else:
                        rows.append([name, r4(lng), r4(lat), 400000, 2])
        a1_by_name = {}
        for n, p in a1:
            a1_by_name.setdefault(n, []).append(p)
        for r in places:
            if ko_kr and r['ISO_A2'] == 'KR':
                continue
            n = nm(r, lang, True)
            if not n:
                continue
            p = (r['LONGITUDE'], r['LATITUDE'])
            # '대전광역시'(시·도)와 '대전광역시'(도시)가 한 자리에 겹치지 않게
            if any(km(p, q) < 60 for q in a1_by_name.get(n, [])):
                continue
            rows.append([n, r4(p[0]), r4(p[1]), int(place_dist(r["SCALERANK"])), 1])
        with open(os.path.join(OUT, 'places', f'{lang}.json'), 'w', encoding='utf-8') as f:
            json.dump(rows, f, ensure_ascii=False, separators=(',', ':'))

        if lang != 'ko':  # 한국어 나라 이름은 손본 기존 country-labels.json 을 쓴다
            crow = []
            for r in admin0:
                n = nm(r, lang, True)
                if n and r['LABEL_X'] is not None:
                    crow.append([n, round(r['LABEL_X'], 2), round(r['LABEL_Y'], 2), max(2, min(6, int(r['MIN_LABEL'] or 5)))])
            with open(os.path.join(OUT, 'countries', f'{lang}.json'), 'w', encoding='utf-8') as f:
                json.dump(crow, f, ensure_ascii=False, separators=(',', ':'))
        print(lang, len(rows))


if __name__ == '__main__':
    main()
