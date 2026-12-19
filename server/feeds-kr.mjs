import crypto from 'node:crypto';
// GeoVision 한국 피드 (2026-12-07) — 재난문자·국내 지진·기상특보·국내 CCTV(ITS)·시장 지표(원유·환율·컨테이너 운임).
// 공통 원칙(feeds.mjs·feeds-extra.mjs 와 동일): 원천 실패 시 마지막 정상 스냅샷 유지, 키가 없으면 needs_key + 항목 0개(자리표시 데이터 금지).
// 항목 모양도 feeds-extra 와 같다: { id, kind, lat, lng, title, summary, time, url, level, label, details{한국어 키: 값}, ...점수 입력값 }
// 지역명 → 좌표는 server/kr-regions.json(행정동 경계 면적가중 중심, scripts/build-kr-regions.mjs 로 생성)을 쓴다.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { feeds, defFeed, setFeed, needKey, schedule, fetchRaw, fetchJson, STATE_DIR, MIN, HOUR, log } from './feeds.mjs';
import { distKm, validLatLng } from './geo.mjs';

const DAY = 24 * HOUR;
const env = (k) => (process.env[k] || '').trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (x, n = 3) => +Number(x).toFixed(n);
const decode = (s) => String(s || '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'");
const stripHtml = (s) => decode(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
const kstYmd = (ms) => new Date(ms + 9 * HOUR).toISOString().slice(0, 10);
/** "2026/12/06 21:03:09" · "2026-12-06 21:00" (KST) → epoch ms */
const kst = (s) => { const m = String(s || '').match(/(\d{4})[/.-](\d{2})[/.-](\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?/); return m ? Date.parse(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || '00'}+09:00`) : null; };
function jitter(seed, span) { let h = 0; for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) | 0; return ((Math.abs(h) % 1000) / 1000 - 0.5) * span; }
const pct = (p, d = 1) => `${p < 0 ? '−' : '+'}${Math.abs(p * 100).toFixed(d)}%`;
// 정부 사이트는 기본 UA 를 막거나 다른 페이지로 돌리는 경우가 있어 일반 브라우저 UA 를 쓴다
const BROWSER = { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', 'Accept-Language': 'ko-KR,ko;q=0.9' };
async function fetchText(url, opt = {}) {
  const r = await fetchRaw(url, { ...opt, headers: { ...BROWSER, ...(opt.headers || {}) } });
  if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
  return r.text();
}

// ── 지역명 → 좌표 ────────────────────────────────────────────────────────────
const REGIONS = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'kr-regions.json'), 'utf8'));
// 옛 이름·약칭 → 표의 시도 이름. 전남광주통합특별시(2026)는 표에 합성 구역으로 들어 있다.
const SIDO_ALIAS = {
  서울: '서울특별시', 부산: '부산광역시', 대구: '대구광역시', 인천: '인천광역시', 광주: '광주광역시', 대전: '대전광역시', 울산: '울산광역시',
  세종: '세종특별자치시', 경기: '경기도', 경기도: '경기도', 강원: '강원특별자치도', 강원도: '강원특별자치도', 충북: '충청북도', 충청북도: '충청북도',
  충남: '충청남도', 충청남도: '충청남도', 전북: '전북특별자치도', 전라북도: '전북특별자치도', 전북자치도: '전북특별자치도', 전남: '전라남도', 전라남도: '전라남도',
  경북: '경상북도', 경상북도: '경상북도', 경남: '경상남도', 경상남도: '경상남도', 제주: '제주특별자치도', 제주도: '제주특별자치도',
};
const sidoName = (t) => (REGIONS.sido[t] ? t : SIDO_ALIAS[t] || null);
// 같은 시도 안에서 시군구 이름 찾기 — "청주시 상당구"→"청주시상당구", "수원"→"수원시"
function sggIn(sido, name) {
  const tbl = REGIONS.sgg[sido] || {}; const n = String(name || '').replace(/\s+/g, '');
  if (!n) return null;
  if (tbl[n]) return { ll: tbl[n], name: n };
  const k = Object.keys(tbl).find((x) => x.startsWith(n) && /^(시|군|구)/.test(x.slice(n.length)) && x.length - n.length === 1);
  return k ? { ll: tbl[k], name: k } : null;
}
/** 재난문자 송출지역("충청북도 청주시 상당구", "부산광역시 ") → { lat, lng, level, name } */
export function krLocate(area) {
  const t = String(area || '').trim().split(/\s+/).filter(Boolean);
  const sido = sidoName(t[0]); if (!sido) return null;
  const hit = (t[2] && sggIn(sido, t[1] + t[2])) || (t[1] && sggIn(sido, t[1]));
  if (hit) return { lat: hit.ll[0], lng: hit.ll[1], level: 'sgg', name: `${t[0]} ${t[1]}${t[2] && /구$/.test(t[2]) ? ` ${t[2]}` : ''}` };
  const s = REGIONS.sido[sido];
  return { lat: s[0], lng: s[1], level: 'sido', name: t[0] };
}
const shortSido = (s) => String(s).replace(/특별자치시|특별자치도|특별시|광역시|통합특별시/, '').replace(/^(충청|전라|경상)(북|남)도$/, (_, a, b) => ({ 충청: '충', 전라: '전', 경상: '경' }[a] + b));

// ═════════════════════════════════════════════════════════════════════════════
// 1. kralert — 국민재난안전포털 재난문자(키 없음). 목록 HTML(10건/쪽)을 최근 24시간까지 넘겨 읽는다. 3분.
//    safekorea 는 2026 개편 후 /safekorea-kor/ctim/cmsg/calamitySms.do 로 바뀌었다(옛 DisasterSmsList.do 는 302).
// ═════════════════════════════════════════════════════════════════════════════
defFeed('kralert', 'safekorea.go.kr 재난문자', 180);
const SK = 'https://www.safekorea.go.kr/safekorea-kor/ctim/cmsg/calamitySms.do';
const STEP_LEVEL = { 위급재난: 'critical', 긴급재난: 'warning', 안전안내: 'info' };
function parseSmsPage(html) {
  const out = [];
  for (const tr of html.match(/<tr\s*>[\s\S]*?<\/tr>/g) || []) {
    const id = (tr.match(/onSubmit\('(\d+)'\)/) || [])[1]; if (!id) continue;
    const tds = tr.match(/<td[^>]*>([\s\S]*?)<\/td>/g) || [];
    const type = stripHtml(tds[0] || '');
    const msg = stripHtml((tr.match(/<a [^>]*onSubmit[^>]*>([\s\S]*?)<\/a>/) || [])[1]);
    const meta = stripHtml((tr.match(/<p[^>]*>([\s\S]*?)<\/p>/) || [])[1]);
    const sent = (meta.match(/발송일시\s*:\s*([\d/: ]+)/) || [])[1]?.trim();
    const step = (meta.match(/긴급단계\s*:\s*(\S+)/) || [])[1] || '';
    const areas = ((meta.match(/송출지역\s*:\s*(.*)$/) || [])[1] || '').split(',').map((s) => s.trim()).filter(Boolean);
    out.push({ id, type, msg, sent, time: kst(sent), step, areas });
  }
  return out;
}
async function pollKrAlert() {
  const now = Date.now(); const cut = now - DAY;
  const rows = [];
  for (let p = 1; p <= 12; p++) {
    const html = await fetchText(`${SK}?menuSn=34&currentPage=${p}&startDate=${kstYmd(cut)}&endDate=${kstYmd(now)}&readYn=Y`);
    if (p === 1 && !/재난문자 목록/.test(html)) throw new Error('재난문자 목록 페이지 형식 변경');
    const list = parseSmsPage(html);
    rows.push(...list);
    if (list.length < 10 || list.some((r) => r.time && r.time < cut)) break;
    await sleep(700);
  }
  // 같은 문자를 여러 번 보낸 경우(번호만 다름) 본문+지역으로 한 번만
  const seen = new Set(); const items = []; let unlocated = 0;
  for (const r of rows) {
    if (!r.time || r.time < cut) continue;
    const key = `${r.msg}|${r.areas.join(',')}`; if (seen.has(key)) continue; seen.add(key);
    const locs = r.areas.map(krLocate).filter(Boolean);
    // 송출지역이 비어 있으면(전국·중앙 발송) 본문 머리 [기관명] 으로 시도를 찾아 본다
    if (!locs.length) { const org = (r.msg.match(/^\[([^\]]+)\]/) || [])[1]; const l = org && krLocate(org.replace(/(청|도청|시청|군청|구청)$/, '')); if (l) locs.push(l); }
    if (!locs.length) { unlocated++; continue; }
    const lat = locs.reduce((s, l) => s + l.lat, 0) / locs.length, lng = locs.reduce((s, l) => s + l.lng, 0) / locs.length;
    const evac = /대피/.test(r.msg);
    const level = STEP_LEVEL[r.step] || 'info';
    const nm = (l) => l.name.replace(/^\S+/, (sd) => shortSido(sd));
    const place = locs.length > 1 ? `${nm(locs[0])} 외 ${locs.length - 1}곳` : nm(locs[0]);
    const typeKo = r.type && r.type !== '기타' ? r.type : (r.step || '재난문자');
    items.push({
      id: `kralert:${r.id}`, kind: 'kralert', lat: round(lat + jitter(r.id, 0.04)), lng: round(lng + jitter(r.id + 'x', 0.04)),
      step: r.step, disasterType: r.type, evacuation: evac, areas: r.areas, areaCount: locs.length,
      title: `재난문자 — ${place} (${typeKo})`, summary: r.msg.slice(0, 240), time: r.time,
      url: `https://www.safekorea.go.kr/safekorea-kor/ctim/cmsg/calamitySmsView.do?menuSn=34&smsTrsmSn=${r.id}`,
      level: evac && level === 'info' ? 'warning' : level, label: `${evac ? '대피 ' : ''}${typeKo}`,
      details: { 긴급단계: r.step || '미상', 재해구분: r.type || '미상', 송출지역: r.areas.join(', ') || '미상', 발송일시: r.sent || '', ...(locs[0].level === 'sido' ? { '위치 정확도': '시도 중심' } : {}), 본문: r.msg.slice(0, 400) },
    });
  }
  items.sort((a, b) => b.time - a.time);
  setFeed('kralert', items, { pages: Math.ceil(rows.length / 10), rows: rows.length, unlocated });
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. krquake — 기상청 날씨누리 지진 목록(국내 규모 2.0 이상 + 국외 중 한반도 2,000km 안). 최근 30일, 5분.
//    USGS 지진 레이어와 겹치지 않도록 국외 지진은 지도 표시만 하고 순위(intel-kr)에는 넣지 않는다.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('krquake', 'weather.go.kr 지진 정보', 300);
const KMA_EQK = 'https://www.weather.go.kr/w/earthquake-volcano/search';
const ROMAN = { 'Ⅰ': 1, 'Ⅱ': 2, 'Ⅲ': 3, 'Ⅳ': 4, 'Ⅴ': 5, 'Ⅵ': 6, 'Ⅶ': 7, 'Ⅷ': 8, 'Ⅸ': 9, 'Ⅹ': 10, 'Ⅺ': 11, 'Ⅻ': 12 };
const KOREA_CENTER = [36.5, 127.8];
function parseEqk(html, domestic) {
  const body = (html.match(/<tbody>([\s\S]*?)<\/tbody>/) || [])[1] || '';
  const out = [];
  for (const tr of body.match(/<tr>[\s\S]*?<\/tr>/g) || []) {
    const c = (tr.match(/<td[^>]*>[\s\S]*?<\/td>/g) || []).map(stripHtml);
    if (c.length < 8) continue;
    const off = domestic ? 1 : 0; // 국내 표에는 '최대 진도' 칸이 하나 더 있다
    const [, when, mag, depth] = c;
    const ll = (s) => { const m = s.match(/([\d.]+)\s*([NSEW])/); return m ? Number(m[1]) * (/[SW]/.test(m[2]) ? -1 : 1) : NaN; };
    const lat = ll(c[4 + off]), lng = ll(c[5 + off]);
    if (!validLatLng(lat, lng)) continue;
    const intensityRaw = domestic ? c[4] : '';
    const detail = (tr.match(/href="(https:\/\/www\.weather\.go\.kr\/w\/XML\/INTENSITY\/[^"]+)"/) || [])[1];
    const key = (tr.match(/eqk_img_\d_(\d{14})/) || [])[1] || String(kst(when));
    out.push({ key, time: kst(when), mag: Number(mag), depth: Number(depth) || null, intensity: ROMAN[intensityRaw.replace(/[^Ⅰ-Ⅻ]/g, '').slice(-1)] || null, intensityRaw, lat, lng, place: c[6 + off], detail });
  }
  return out;
}
async function pollKrQuake() {
  const to = kstYmd(Date.now()), from = kstYmd(Date.now() - 30 * DAY);
  const dom = parseEqk(await fetchText(`${KMA_EQK}/korea.do?startTm=${from}&endTm=${to}&dpType=m`), true);
  let intl = [];
  try { intl = parseEqk(await fetchText(`${KMA_EQK}/worldwide.do?startTm=${from}&endTm=${to}`), false).filter((q) => distKm(KOREA_CENTER[0], KOREA_CENTER[1], q.lat, q.lng) <= 2000); }
  catch (e) { log('krquake worldwide', e.message); }
  const items = [];
  for (const [list, domestic] of [[dom, true], [intl, false]]) {
    for (const q of list) {
      if (!q.time || !Number.isFinite(q.mag)) continue;
      const lvl = domestic
        ? (q.mag >= 4 || (q.intensity || 0) >= 5 ? 'critical' : q.mag >= 3 || (q.intensity || 0) >= 3 ? 'warning' : 'info')
        : (q.mag >= 6.5 ? 'warning' : 'info');
      items.push({
        id: `krquake:${domestic ? 'kr' : 'intl'}:${q.key}`, kind: 'krquake', lat: round(q.lat), lng: round(q.lng), domestic, magnitude: q.mag, intensity: q.intensity, depthKm: q.depth,
        title: `${domestic ? '국내' : '국외'} 지진 — ${q.place} 규모 ${q.mag.toFixed(1)}`,
        summary: `${new Date(q.time + 9 * HOUR).toISOString().slice(5, 16).replace('T', ' ')} (한국시각) 규모 ${q.mag.toFixed(1)}${q.depth ? `, 깊이 ${q.depth}km` : ''}${q.intensityRaw && q.intensityRaw !== '-' ? `, 최대 진도 ${q.intensityRaw}` : ''}`,
        time: q.time, url: q.detail || `${KMA_EQK}/${domestic ? 'korea' : 'worldwide'}.do`, level: lvl, label: `규모 ${q.mag.toFixed(1)}`,
        details: { 구분: domestic ? '국내 지진(기상청)' : '국외 지진(기상청, 한반도 2,000km 안)', 진앙: q.place, 규모: q.mag.toFixed(1), ...(q.depth ? { 깊이: `${q.depth}km` } : {}), ...(domestic ? { '최대 진도': q.intensityRaw && q.intensityRaw !== '-' ? q.intensityRaw : '미상' } : {}), 발생시각: new Date(q.time + 9 * HOUR).toISOString().slice(0, 19).replace('T', ' ') + ' KST' },
      });
    }
  }
  items.sort((a, b) => b.time - a.time);
  setFeed('krquake', items, { domestic: dom.length, international: intl.length });
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. krwarn — 기상특보 현황. 키 없이 날씨누리 특보 표(wnuri-fct2021/weather/warning.do)를 먼저 읽고,
//    실패하면 KMA_APIHUB_KEY 가 있을 때 기상청 API허브 wrn_now_data.php 로 대신한다. 10분.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('krwarn', 'weather.go.kr 기상특보', 600);
const WRN_KO = { W: '강풍', R: '호우', C: '한파', D: '건조', O: '해일', N: '지진해일', V: '풍랑', T: '태풍', S: '대설', Y: '황사', H: '폭염', F: '안개' };
const LVL_KO = { 1: '예비특보', 2: '주의보', 3: '경보' };
// 바다 특보구역 대략 중심 — 기상청 해상 예보구역(앞바다=연안 20km 안팎, 먼바다=그 바깥)
const SEA = [
  [/서해중부.*앞바다/, 37.0, 126.1], [/서해중부/, 36.6, 124.9], [/서해남부.*앞바다/, 35.3, 126.1], [/서해남부/, 35.0, 124.8],
  [/남해서부.*앞바다/, 34.3, 126.5], [/남해서부/, 33.9, 125.8], [/남해동부.*앞바다/, 34.8, 128.7], [/남해동부/, 34.2, 128.9],
  [/동해남부.*앞바다/, 36.0, 129.6], [/동해남부/, 35.9, 130.3], [/동해중부.*앞바다/, 37.8, 129.0], [/동해중부/, 37.8, 130.0],
  [/동해.*전해상/, 37.0, 130.2], [/서해.*전해상/, 36.0, 125.0], [/남해.*전해상/, 34.0, 127.6],
  [/제주도.*앞바다/, 33.6, 126.5], [/제주도남서쪽/, 32.9, 125.8], [/제주도남동쪽/, 32.9, 127.2], [/제주도남쪽/, 32.8, 126.5], [/제주도먼바다/, 32.8, 126.5],
];
// 해상 하위 구역(연안 앞바다) — 괄호 안에 오면 이것으로 더 정확히 찍는다
const SEA_SUB = {
  울산앞바다: [35.45, 129.55], 부산앞바다: [35.0, 129.15], 거제시동부앞바다: [34.85, 128.8], 경북남부앞바다: [36.0, 129.6], 경북북부앞바다: [36.75, 129.6],
  강원북부앞바다: [38.3, 128.7], 강원중부앞바다: [37.8, 129.05], 강원남부앞바다: [37.35, 129.35], 인천·경기북부앞바다: [37.6, 126.3], 인천·경기남부앞바다: [37.1, 126.4],
  충남북부앞바다: [36.9, 126.0], 충남남부앞바다: [36.3, 126.4], 전북북부앞바다: [35.9, 126.4], 전북남부앞바다: [35.5, 126.3], 전남북부서해앞바다: [35.1, 126.1],
  전남중부서해앞바다: [34.7, 126.0], 전남남부서해앞바다: [34.4, 125.9], 전남서부남해앞바다: [34.25, 126.6], 전남동부남해앞바다: [34.5, 127.5],
  경남서부남해앞바다: [34.7, 128.1], 제주도북부앞바다: [33.65, 126.5], 제주도남부앞바다: [33.1, 126.5], 제주도동부앞바다: [33.45, 127.0], 제주도서부앞바다: [33.35, 126.0],
};
const ISLAND = { '울릉도.독도': [37.48, 130.9], 울릉도: [37.48, 130.9], 독도: [37.24, 131.87], '흑산도.홍도': [34.68, 125.43], 서해5도: [37.67, 125.7], 제주도산지: [33.36, 126.53] };
/** 특보구역 이름 하나 → 좌표. "경기도(수원, 성남)" 처럼 괄호 안 하위 지역이 있으면 시군구 평균. */
function warnLocate(region) {
  const m = region.match(/^([^(]+)(?:\((.*)\))?$/); if (!m) return null;
  const head = m[1].replace(/\s+/g, ''), subs = (m[2] || '').split(/[,·]/).map((s) => s.trim()).filter(Boolean);
  if (ISLAND[head]) return { ll: ISLAND[head], name: head };
  if (/바다|해상/.test(head)) {
    const subHits = subs.map((x) => SEA_SUB[x.replace(/\s+/g, '')]).filter(Boolean);
    if (subHits.length) return { ll: [subHits.reduce((a, h) => a + h[0], 0) / subHits.length, subHits.reduce((a, h) => a + h[1], 0) / subHits.length], name: head };
    const full = head + subs.join('');
    const s = SEA.find(([re]) => re.test(full)); return s ? { ll: [s[1], s[2]], name: head } : null;
  }
  const sido = sidoName(head);
  if (sido) {
    const hits = subs.map((x) => ISLAND[x.replace(/\s+/g, '')] ? { ll: ISLAND[x.replace(/\s+/g, '')] } : sggIn(sido, x.replace(/(평지|산지|북부|남부|동부|서부|중부|해안)$/, ''))).filter(Boolean);
    if (hits.length) return { ll: [hits.reduce((s, h) => s + h.ll[0], 0) / hits.length, hits.reduce((s, h) => s + h.ll[1], 0) / hits.length], name: head };
    const c = REGIONS.sido[sido]; return { ll: c, name: head };
  }
  // API허브는 "강릉시평지" 같은 하위 구역 이름만 준다 — 전 시도에서 시군구 이름으로 찾는다
  const base = head.replace(/(평지|산지|북부|남부|동부|서부|중부|해안)$/, '');
  for (const sd of Object.keys(REGIONS.sgg)) { const h = sggIn(sd, base); if (h && sd !== '전남광주통합특별시') return { ll: h.ll, name: head }; }
  return null;
}
// 괄호 밖 쉼표로만 나눈다 — "동해중부먼바다(안쪽,바깥),동해중부앞바다(...)"
function splitTop(s) {
  const out = []; let depth = 0, cur = '';
  for (const ch of String(s)) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch; }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
function warnItems(rows, sourceUrl) {
  const items = []; let unlocated = 0; const ids = new Set();
  for (const r of rows) {
    const lvlKo = LVL_KO[r.level] || r.levelKo || '';
    const name = `${r.typeKo}${lvlKo === '예비특보' ? ' 예비특보' : lvlKo}`;
    const regions = splitTop(r.area);
    regions.forEach((reg) => {
      const loc = warnLocate(reg); if (!loc) { unlocated++; log('krwarn 위치 못 찾음', reg); return; }
      let id = `krwarn:${r.type}:${r.level}:${reg.replace(/\s+/g, '')}`; while (ids.has(id)) id += '+'; ids.add(id);
      const t = r.level === 1 ? (r.issued || Date.now()) : (r.effective || r.issued || Date.now());
      items.push({
        id, kind: 'krwarn', lat: round(loc.ll[0]), lng: round(loc.ll[1]), wrnType: r.type, wrnLevel: r.level, row: `${r.type}:${r.level}:${r.issuedRaw || ''}`,
        regionCount: regions.length, ongoing: r.level >= 2, sea: /바다|해상/.test(reg),
        title: `${name} — ${reg.replace(/\(.*$/, '')}`, summary: `${reg}${r.issuedRaw ? ` · 발표 ${r.issuedRaw}` : ''}${r.effectiveRaw ? ` · 발효 ${r.effectiveRaw}` : ''}${r.clearNote ? ` · 해제예고 ${r.clearNote}` : ''}`,
        time: t, url: sourceUrl, level: r.level >= 3 ? 'critical' : r.level === 2 ? 'warning' : 'info', label: name,
        details: { 특보: name, 구역: reg, ...(r.issuedRaw ? { 발표시각: r.issuedRaw } : {}), ...(r.effectiveRaw ? { 발효시각: r.effectiveRaw } : {}), ...(r.clearNote ? { 해제예고: r.clearNote } : {}) },
      });
    });
  }
  return { items, unlocated };
}
async function fetchWarnKeyless() {
  const html = await fetchText('https://www.weather.go.kr/w/wnuri-fct2021/weather/warning.do');
  if (!/특보 상세내역|기상특보 정보/.test(html)) throw new Error('날씨누리 특보 표 형식 변경');
  const tbody = (html.match(/기상특보 정보, 발령중인[\s\S]*?<tbody>([\s\S]*?)<\/tbody>/) || [])[1] || '';
  const rows = [];
  for (const tr of tbody.match(/<tr[^>]*data-type="[A-Z]"[^>]*>[\s\S]*?<\/tr>/g) || []) {
    const type = tr.match(/data-type="([A-Z])"/)[1], level = Number((tr.match(/data-level="(\d)"/) || [])[1]) || 0;
    const c = (tr.match(/<td[^>]*>[\s\S]*?<\/td>/g) || []).map(stripHtml);
    if (c.length < 5) continue;
    const lv = level || ({ 예비: 1, 주의보: 2, 경보: 3 }[c[1]] ?? 0);
    rows.push({ type, typeKo: WRN_KO[type] || c[0], level: lv, area: c[2], issuedRaw: c[3], effectiveRaw: c[4], clearNote: c[5] || '', issued: kst(c[3]), effective: kst(c[4]) });
  }
  return rows;
}
// API허브 wrn_now_data.php (help=1 문서 기준): REG_UP, REG_UP_KO, REG_ID, REG_KO, TM_FC, TM_EF, WRN, LVL, CMD, ED_TM — 쉼표 구분 텍스트
async function fetchWarnApiHub() {
  const txt = await fetchText(`https://apihub.kma.go.kr/api/typ01/url/wrn_now_data.php?fe=f&tm=&disp=1&help=0&authKey=${encodeURIComponent(env('KMA_APIHUB_KEY'))}`);
  if (/인증|auth/i.test(txt) && !/#START7777|\d{12}/.test(txt)) throw new Error('KMA API허브 인증 실패');
  const rows = [];
  for (const line of txt.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    const f = line.split(',').map((s) => s.trim());
    if (f.length < 9) continue;
    const [, , , regKo, tmFc, tmEf, wrn, lvl, cmd] = f;
    if (cmd === '3' || cmd === '해제') continue;
    const fmt = (s) => /^\d{12}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}` : s;
    const level = Number(lvl) || ({ 예비: 1, 주의보: 2, 경보: 3 }[lvl] ?? 0);
    rows.push({ type: wrn, typeKo: WRN_KO[wrn] || wrn, level, area: regKo, issuedRaw: fmt(tmFc), effectiveRaw: fmt(tmEf), issued: kst(fmt(tmFc)), effective: kst(fmt(tmEf)) });
  }
  return rows;
}
async function pollKrWarn() {
  let rows, src = 'keyless', keylessErr = null;
  try { rows = await fetchWarnKeyless(); }
  catch (e) {
    keylessErr = e.message;
    if (!env('KMA_APIHUB_KEY')) { needKey('krwarn', ['KMA_APIHUB_KEY']); feedsMsg('krwarn', `날씨누리 특보 표 읽기 실패(${keylessErr}) — 키 필요: KMA_APIHUB_KEY`); return 30 * MIN; }
    rows = await fetchWarnApiHub(); src = 'apihub';
  }
  const { items, unlocated } = warnItems(rows, 'https://www.weather.go.kr/w/special-report/overall.do');
  items.sort((a, b) => b.wrnLevel - a.wrnLevel || b.time - a.time);
  setFeed('krwarn', items, { rows: rows.length, unlocated, via: src, ...(keylessErr ? { keylessError: keylessErr } : {}) });
}
// needKey 가 쓰는 표준 문구 뒤에 사유를 덧붙인다(키 대기 툴팁에 원인이 보이게)
function feedsMsg(name, message) { const f = feeds[name]; if (f) { f.message = message; f.error = message; } }

// ═════════════════════════════════════════════════════════════════════════════
// 4. krcctv — 국가교통정보센터(ITS) CCTV, 고속도로(ex)+국도(its), 실시간 HLS. ITS_KEY 필요. 20분.
//    국도 영상 주소에는 만료 토큰이 붙어 있어 자주 새로 받는다. 화면은 기존 CCTV 레이어에 합쳐 보여 준다.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('krcctv', 'its.go.kr 국가교통정보센터 CCTV', 1200);
async function pollKrCctv() {
  if (!env('ITS_KEY')) { needKey('krcctv', ['ITS_KEY']); return 6 * HOUR; }
  const items = []; const errs = [];
  for (const [type, ko] of [['ex', '고속도로'], ['its', '국도']]) {
    try {
      const j = await fetchJson(`https://openapi.its.go.kr:9443/cctvInfo?apiKey=${encodeURIComponent(env('ITS_KEY'))}&type=${type}&cctvType=1&minX=124.5&maxX=131.9&minY=33.0&maxY=38.7&getType=json`, { timeout: 45_000 });
      const list = j.response?.data || [];
      if (!Array.isArray(list)) throw new Error(`응답 형식 오류 ${JSON.stringify(j).slice(0, 120)}`);
      for (const c of list) {
        const lat = Number(c.coordy), lng = Number(c.coordx);
        if (!validLatLng(lat, lng) || !/^https?:\/\//.test(c.cctvurl || '')) continue;
        const name = String(c.cctvname || '').trim();
        items.push({
          id: `krcctv:${type}:${name}:${round(lat, 4)},${round(lng, 4)}`, kind: 'krcctv', lat: round(lat, 5), lng: round(lng, 5), road: ko,
          name, streamUrl: c.cctvurl, format: c.cctvformat || 'HLS', title: `${ko} CCTV — ${name}`, summary: `${ko} 실시간 영상`,
          time: Date.now(), url: 'https://www.its.go.kr/', level: 'info', label: name, details: { 구분: `${ko} CCTV (ITS)`, 이름: name },
        });
      }
    } catch (e) { errs.push(`${type}: ${e.message}`); }
  }
  if (errs.length === 2) throw new Error(errs.join('; '));
  setFeed('krcctv', items, undefined, errs.length ? { status: 'partial', message: errs.join('; ') } : {});
}

// ITS 영상은 대개 http(혼합 콘텐츠 차단) + CORS 헤더 없음 → 서버가 대신 받아 준다.
// 열린 프록시가 되지 않도록 현재 krcctv 피드에 있는 영상 호스트와, 그 재생목록이 가리킨 호스트만 허용한다.
const hlsHosts = new Set();
// 국내 기관 사이트 카메라(src/data/krSiteCams.ts)의 원본 주소 — 그 파일에 새 출처를 넣으면 여기도 넣는다
const KR_SITE_HLS_HOSTS = new Set(['59.8.86.94:8080', '123.140.197.51', 'hallacctv.kr', 'kbscctv-cache.loomex.net',
  'muju.cache.cdn.cloudn.co.kr', 'live.yongpyong.co.kr', 'topiscctv.eseoul.go.kr', 'lw.hrfco.go.kr']);
// 원본이 출처 페이지를 검사하는 곳 — KBS 재난 CCTV 는 d.kbs.co.kr 이 아니면 재생목록·조각 모두 403
const refererFor = (host) => (/loomex\.net$/.test(host) ? 'https://d.kbs.co.kr/' : undefined);

// 주소에 기한 있는 토큰이 붙는 카메라 — 클라이언트는 'k=kbs:9989' 처럼 열쇠만 보내고, 서버가 그때그때 새 주소를 받는다(2026-12-19).
//   KBS: 재난 CCTV 목록의 url(kbsapi.loomex.net/…!hls)을 부르면 본문이 새 m3u8 주소 — 토큰은 매일 03:00 KST 까지.
//        목록에 없는 카메라(9953 성산일출봉·9960 격렬비열도)는 공유 팝업의 input#url 에서.
//   무주 덕유산리조트: 웹캠 팝업(cam_num 두 자리)의 <source src> — e=만료 시각(약 9시간).
const siteUrlCache = new Map(); // key → { url, until }
let kbsList = { at: 0, byId: {} };
async function kbsRequestUrl(id) {
  if (Date.now() - kbsList.at > 6 * HOUR) {
    const r = await fetchRaw('https://d.kbs.co.kr/special/cctv/list', { timeout: 20_000, method: 'POST', headers: { ...BROWSER, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'area=&disaster=8' });
    const j = await r.json(); const L = Array.isArray(j) ? j : Object.values(j).find(Array.isArray) || [];
    kbsList = { at: Date.now(), byId: Object.fromEntries(L.filter((c) => c.url).map((c) => [String(c.cctvId), c.url])) };
  }
  if (kbsList.byId[id]) return kbsList.byId[id];
  const h = await (await fetchRaw(`https://d.kbs.co.kr/special/cctv/cctvPopup?type=LIVE&cctvId=${id}&share=Y`, { timeout: 20_000, headers: BROWSER })).text();
  const m = h.match(/id="url"[^>]*value="([^"]+)"/) || h.match(/value="([^"]+)"[^>]*id="url"/);
  if (!m) throw new Error('kbs cctv not found');
  return m[1].replace(/&amp;/g, '&');
}
async function resolveSiteKey(key) {
  const hit = siteUrlCache.get(key);
  if (hit && hit.until > Date.now()) return hit.url;
  const [kind, id] = key.split(':');
  let url, until;
  if (kind === 'kbs' && /^\d+$/.test(id)) {
    url = (await (await fetchRaw(await kbsRequestUrl(id), { timeout: 20_000, headers: BROWSER })).text()).trim();
    const end = Number(new URL(url).searchParams.get('wowzatokenendtime')) * 1000;
    until = (end || Date.now() + 6 * HOUR) - 10 * MIN;
  } else if (kind === 'muju' && /^\d{2}$/.test(id)) {
    const h = await (await fetchRaw(`http://www.mdysresort.com/guide/webcam_popup_jh.asp?cam_num=${id}`, { timeout: 20_000, headers: BROWSER })).text();
    url = (h.match(/https?:\/\/[^"' ]+\.m3u8[^"' ]*/) || [])[0];
    const e = Number(url && new URL(url).searchParams.get('e')) * 1000;
    until = (e || Date.now() + 2 * HOUR) - 10 * MIN;
  } else throw new Error('bad key');
  if (!url || !/^https?:\/\//.test(url)) throw new Error('no stream url');
  siteUrlCache.set(key, { url, until: Math.min(until, Date.now() + 12 * HOUR) });
  return url;
}

const allowedHost = (h) => hlsHosts.has(h) || KR_SITE_HLS_HOSTS.has(h) || (feeds.krcctv?.items || []).some((c) => { try { return new URL(c.streamUrl).host === h; } catch { return false; } });
// ── 공개판(geovision-app.vercel.app) 가입자용 중계 — hermes 로그인 밖(Caddy 가 /geovision/api/pub/* 만 면제).
// 대신 ① 공개판이 로그인한 사람에게만 주는 출입증(GV_RELAY_SECRET 서명, 6시간)을 요구하고
// ② 정해 둔 국내 카메라 원본 주소(KR_SITE_HLS_HOSTS)만 넘기며 ③ 동시 시청자 수에 상한을 둔다(집 업로드 보호).
const PUB_ORIGIN = 'https://geovision-app.vercel.app';
const PUB_MAX_VIEWERS = Number(process.env.GV_RELAY_MAX_VIEWERS || 30);
const pubViewers = new Map(); // 출입증의 시청자 id → 마지막 요청 시각
function verifyTicket(t) {
  const secret = process.env.GV_RELAY_SECRET;
  if (!secret || !t) return null;
  const [exp, vid, sig] = String(t).split('.');
  if (!exp || !vid || !sig || Number(exp) * 1000 < Date.now()) return null;
  const want = crypto.createHmac('sha256', secret).update(`${exp}.${vid}`).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(want);
  return a.length === b.length && crypto.timingSafeEqual(a, b) ? vid : null;
}
export async function krPubHlsProxy(req, res, url) {
  res.setHeader('Access-Control-Allow-Origin', PUB_ORIGIN);
  res.setHeader('Vary', 'Origin');
  if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' }); return res.end(); }
  const ticket = url.searchParams.get('t');
  const vid = verifyTicket(ticket);
  if (!vid) { res.writeHead(401); return res.end('ticket required'); }
  const now = Date.now();
  for (const [k, at] of pubViewers) if (now - at > 60_000) pubViewers.delete(k);
  if (!pubViewers.has(vid) && pubViewers.size >= PUB_MAX_VIEWERS) { res.writeHead(429, { 'Retry-After': '60' }); return res.end('too many viewers'); }
  pubViewers.set(vid, now);
  return krHlsProxy(req, res, url, { pub: true, ticket });
}

export async function krHlsProxy(req, res, url, opt = {}) {
  let t, key = url.searchParams.get('k');
  try { t = new URL(key ? await resolveSiteKey(key) : url.searchParams.get('u') || ''); } catch (e) { if (key) siteUrlCache.delete(key); res.writeHead(key ? 502 : 400); return res.end(key ? `resolve failed: ${e.message}` : 'bad url'); }
  if (!/^https?:$/.test(t.protocol) || !(opt.pub ? KR_SITE_HLS_HOSTS.has(t.host) : allowedHost(t.host))) { res.writeHead(403); return res.end('host not allowed'); }
  const ref = refererFor(t.host);
  const r = await fetchRaw(t.href, { timeout: 20_000, headers: ref ? { ...BROWSER, Referer: ref } : BROWSER });
  if (key && !r.ok) siteUrlCache.delete(key); // 토큰이 일찍 끊기면 다음 요청에서 새로 받는다
  if (!r.ok) { res.writeHead(r.status === 404 ? 404 : 502); return res.end(`upstream HTTP ${r.status}`); }
  const ct = r.headers.get('content-type') || '';
  if (/mpegurl/i.test(ct) || /\.m3u8$/i.test(t.pathname)) {
    const prox = (u) => { const abs = new URL(u, t).href; if (hlsHosts.size < 64) hlsHosts.add(new URL(abs).host); return `hls?u=${encodeURIComponent(abs)}${opt.ticket ? `&t=${encodeURIComponent(opt.ticket)}` : ''}`; };
    const body = (await r.text()).split('\n').map((line) => {
      const L = line.trim(); if (!L) return line;
      return L.startsWith('#') ? line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${prox(u)}"`) : prox(L);
    }).join('\n');
    res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' });
    return res.end(body);
  }
  const buf = Buffer.from(await r.arrayBuffer());
  res.writeHead(200, { 'Content-Type': ct || 'video/mp2t', 'Content-Length': buf.length, 'Cache-Control': 'max-age=10' });
  res.end(buf);
}

// ═════════════════════════════════════════════════════════════════════════════
// 5. market — 지도 점이 아니라 패널용 지표: 브렌트·WTI(EIA 일별 현물, EIA_KEY), 원/달러(Frankfurter·ECB, fx 피드와 같은 원천),
//    컨테이너 운임(Drewry WCI 주간 공개 수치). 6시간. 항목에 lat/lng 없음.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('market', 'api.eia.gov + frankfurter.dev + drewry.co.uk WCI', 21600);
const WCI_HIST = path.join(STATE_DIR, 'feeds', 'wci_history.json');
let wciHist = {}; try { wciHist = JSON.parse(fs.readFileSync(WCI_HIST, 'utf8')); } catch { /* 첫 실행 */ }
const ymdUtc = (ms) => new Date(ms).toISOString().slice(0, 10);
function seriesItem(key, name, unit, hist, src, url, note) {
  hist = hist.filter(([, v]) => Number.isFinite(v)).sort((a, b) => a[0].localeCompare(b[0]));
  if (hist.length < 2) return null;
  const [d, v] = hist[hist.length - 1];
  const back = (days) => { const t = Date.parse(d) - days * DAY; const h = [...hist].reverse().find(([x]) => Date.parse(x) <= t); return h ? v / h[1] - 1 : null; };
  const c1 = v / hist[hist.length - 2][1] - 1, c7 = back(7), c30 = back(30);
  return {
    id: `market:${key}`, kind: 'market', series: key, name, unit, value: round(v, 2), date: d, change1d: round(c1, 4), change7d: c7 === null ? null : round(c7, 4), change30d: c30 === null ? null : round(c30, 4),
    history: hist.slice(-120), title: `${name} ${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}${unit}`, summary: `${d} 기준 · 하루 ${pct(c1)}${c7 !== null ? ` · 7일 ${pct(c7)}` : ''}${c30 !== null ? ` · 30일 ${pct(c30)}` : ''}${note ? ` · ${note}` : ''}`,
    time: Date.parse(d + 'T00:00:00Z'), url, source: src,
  };
}
async function fetchEiaOil() {
  const start = ymdUtc(Date.now() - 130 * DAY);
  const qs = `api_key=${encodeURIComponent(env('EIA_KEY'))}&frequency=daily&data[0]=value&facets[series][]=RBRTE&facets[series][]=RWTC&start=${start}&sort[0][column]=period&sort[0][direction]=desc&length=500`;
  const j = await fetchJson(`https://api.eia.gov/v2/petroleum/pri/spt/data/?${qs}`, { timeout: 45_000 });
  const by = { RBRTE: [], RWTC: [] };
  for (const r of j.response?.data || []) if (by[r.series]) by[r.series].push([r.period, Number(r.value)]);
  return [
    seriesItem('brent', '브렌트유', '$/배럴', by.RBRTE, 'EIA', 'https://www.eia.gov/dnav/pet/hist/RBRTED.htm'),
    seriesItem('wti', 'WTI', '$/배럴', by.RWTC, 'EIA', 'https://www.eia.gov/dnav/pet/hist/RWTCD.htm'),
  ].filter(Boolean);
}
async function fetchKrw() {
  const j = await fetchJson(`https://api.frankfurter.dev/v1/${ymdUtc(Date.now() - 130 * DAY)}..?base=USD&symbols=KRW`);
  const hist = Object.entries(j.rates || {}).map(([d, r]) => [d, Number(r.KRW)]);
  // 원/달러는 값이 오르면 원화 약세
  const it = seriesItem('krw', '원/달러', '원', hist, 'ECB(Frankfurter)', 'https://www.frankfurter.app/', '오르면 원화 약세');
  return it ? [it] : [];
}
const MONTHS = { Jan: '01', Feb: '02', Mar: '03', Apr: '04', May: '05', Jun: '06', Jul: '07', Aug: '08', Sep: '09', Oct: '10', Nov: '11', Dec: '12' };
async function fetchWci() {
  const url = 'https://www.drewry.co.uk/supply-chain-advisors/supply-chain-expertise/world-container-index-assessed-by-drewry';
  const html = await fetchText(url);
  const text = stripHtml(html);
  const dm = text.match(/assessment for \w+,\s*(\d{1,2})\s+(\w{3})\w*\s+(\d{4})/);
  const vm = text.match(/World Container Index \(WCI\)[^.]*?(?:(rose|increased|fell|decreased|dropped|declined|climbed|jumped|slipped)\s+([\d.]+)%\s+to|(?:remained|was)\s+(?:stable|unchanged|flat)\s+at)\s+\$([\d,]+)\s+per\s+40ft/i);
  if (!dm || !vm) throw new Error('Drewry WCI 본문 형식 변경');
  const date = `${dm[3]}-${MONTHS[dm[2]] || '01'}-${dm[1].padStart(2, '0')}`;
  const value = Number(vm[3].replace(/,/g, ''));
  const wk = vm[2] ? Number(vm[2]) / 100 * (/fell|decreased|dropped|declined|slipped/i.test(vm[1]) ? -1 : 1) : 0;
  wciHist[date] = value;
  for (const d of Object.keys(wciHist)) if (d < ymdUtc(Date.now() - 400 * DAY)) delete wciHist[d];
  fs.promises.writeFile(WCI_HIST + '.tmp', JSON.stringify(wciHist)).then(() => fs.promises.rename(WCI_HIST + '.tmp', WCI_HIST)).catch((e) => log('wci hist', e.message));
  return [{
    id: 'market:wci', kind: 'market', series: 'wci', name: '컨테이너 운임(WCI)', unit: '$/40ft', value, date, changeWeek: round(wk, 4),
    history: Object.entries(wciHist).sort((a, b) => a[0].localeCompare(b[0])), title: `컨테이너 운임 WCI $${value.toLocaleString('en-US')}/40ft`,
    summary: `${date} 주간 평가 · 전주 대비 ${pct(wk, 0)} (상하이 출발 8개 항로 종합)`, time: Date.parse(date + 'T00:00:00Z'), url, source: 'Drewry WCI',
  }];
}
async function pollMarket() {
  const parts = {}; const items = [];
  const run = async (name, fn, vars) => {
    if (vars && vars.some((k) => !env(k))) { parts[name] = { status: 'needs_key', message: `키 필요: ${vars.join(', ')}`, count: 0 }; return; }
    try { const l = await fn(); items.push(...l); parts[name] = { status: 'ok', count: l.length }; }
    catch (e) { parts[name] = { status: 'error', message: String(e.message).slice(0, 200), count: 0 }; }
  };
  await run('eia', fetchEiaOil, ['EIA_KEY']);
  await run('krw', fetchKrw);
  await run('wci', fetchWci);
  if (!items.length) throw new Error(Object.entries(parts).map(([k, p]) => `${k}: ${p.message}`).join('; '));
  const bad = Object.entries(parts).filter(([, p]) => p.status !== 'ok');
  setFeed('market', items, undefined, { status: bad.length ? 'partial' : 'ok', message: bad.length ? bad.map(([k, p]) => `${k}: ${p.message}`).join('; ') : undefined, parts });
}

export const KR_FEEDS = ['kralert', 'krquake', 'krwarn', 'krcctv', 'market'];
export function startKrFeeds() {
  schedule('kralert', pollKrAlert, 3 * MIN, 37_000);
  schedule('krquake', pollKrQuake, 5 * MIN, 39_000);
  schedule('krwarn', pollKrWarn, 10 * MIN, 41_000);
  schedule('krcctv', pollKrCctv, 20 * MIN, 43_000);
  schedule('market', pollMarket, 6 * HOUR, 45_000);
  log('kr collectors started');
}
// 검증 스크립트용(수집 함수 단독 실행)
export const _krPollers = { kralert: pollKrAlert, krquake: pollKrQuake, krwarn: pollKrWarn, krcctv: pollKrCctv, market: pollMarket };
