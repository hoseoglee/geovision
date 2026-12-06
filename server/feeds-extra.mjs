// GeoVision 추가 피드 10종 (2026-12-06) — 해협 통항·분쟁·공역 제한·전력망·감염병·식량위기·BGP·쓰나미·우크라이나 공습경보·환율 스트레스.
// 공통 원칙(feeds.mjs 와 동일): 원천 실패 시 마지막 정상 스냅샷 유지, 키가 없으면 needs_key 상태 + 항목 0개(자리표시 데이터 금지).
// 신규 피드 항목은 화면이 하나의 렌더러로 그릴 수 있게 공통 모양을 따른다:
//   { id, kind, lat, lng, title, summary, time, url, level('critical'|'warning'|'info'), label(지도 표식 짧은 글), details{한국어 키: 값}, ...점수 입력값 }
import fs from 'node:fs';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { feeds, defFeed, setFeed, failFeed, needKey, schedule, fetchRaw, fetchJson, STATE_DIR, MIN, HOUR, log } from './feeds.mjs';
import { COUNTRIES, distKm, isNum, validLatLng } from './geo.mjs';

const DAY = 24 * HOUR;
const env = (k) => (process.env[k] || '').trim();
const missing = (...ks) => ks.filter((k) => !env(k));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (x, n = 3) => +Number(x).toFixed(n);
const stripHtml = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;|&#8217;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);
// 같은 나라 중심점에 여러 항목이 겹치지 않도록 id 해시로 결정적 오프셋(°)
function jitter(seed, span) { let h = 0; for (const ch of String(seed)) h = (h * 31 + ch.charCodeAt(0)) | 0; return ((Math.abs(h) % 1000) / 1000 - 0.5) * span; }
const pctKo = (p) => `${p < 0 ? '−' : '+'}${Math.abs(p * 100).toFixed(0)}%`;

// ── 나라 이름 → ISO2 (원천마다 표기가 달라 별칭을 둔다) ──
const ALIASES = {
  'united states of america': 'US', usa: 'US', 'democratic republic of the congo': 'CD', 'dr congo': 'CD', 'republic of the congo': 'CG',
  'republic of korea': 'KR', 'south korea': 'KR', "democratic people's republic of korea": 'KP', 'kingdom of saudi arabia': 'SA',
  'united republic of tanzania': 'TZ', "côte d'ivoire": 'CI', "cote d'ivoire": 'CI', 'ivory coast': 'CI', 'viet nam': 'VN', türkiye: 'TR', turkiye: 'TR',
  'iran (islamic republic of)': 'IR', 'bolivia (plurinational state of)': 'BO', 'venezuela (bolivarian republic of)': 'VE',
  "lao people's democratic republic": 'LA', 'syrian arab republic': 'SY', 'russian federation': 'RU', 'the russian federation': 'RU',
  'united kingdom of great britain and northern ireland': 'GB', 'republic of moldova': 'MD', 'czech republic': 'CZ', 'cabo verde': 'CV',
  'the gambia': 'GM', 'occupied palestinian territory': 'PS', 'state of palestine': 'PS', 'netherlands (kingdom of the)': 'NL', 'burma': 'MM',
  'swaziland': 'SZ', 'east timor': 'TL', 'uae': 'AE', 'congo-brazzaville': 'CG', 'congo-kinshasa': 'CD',
};
const NAME_INDEX = (() => {
  const m = new Map();
  for (const c of Object.values(COUNTRIES)) m.set(c.name.toLowerCase(), c.code);
  for (const [k, v] of Object.entries(ALIASES)) m.set(k, v);
  return [...m.entries()].sort((a, b) => b[0].length - a[0].length);
})();
export function countryByName(name) {
  const n = stripHtml(name).toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ').trim();
  for (const [k, v] of NAME_INDEX) if (n === k) return COUNTRIES[v];
  return null;
}
// 문장 안의 나라 이름을 모두 찾는다(긴 이름 먼저 — "Democratic Republic of the Congo" 가 "Congo" 로 잘못 잡히지 않게)
function countriesIn(text) {
  let t = ` ${stripHtml(text).toLowerCase().replace(/[’`]/g, "'")} `;
  const out = [];
  for (const [k, v] of NAME_INDEX) {
    const re = new RegExp(`(^|[^a-z])${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=[^a-z]|$)`);
    if (re.test(t)) { if (!out.includes(v)) out.push(v); t = t.replace(re, '$1 '); }
  }
  return out.map((c) => COUNTRIES[c]).filter(Boolean);
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. chokepoints — IMF PortWatch 일별 해협 통항 수(ArcGIS FeatureServer, 키 없음, 12시간)
// ═════════════════════════════════════════════════════════════════════════════
const PW = 'https://services9.arcgis.com/weJ1QsnbMYJlCHdG/arcgis/rest/services';
const CHOKE_KO = {
  'Suez Canal': '수에즈 운하', 'Panama Canal': '파나마 운하', 'Bosporus Strait': '보스포루스 해협', 'Bab el-Mandeb Strait': '바브엘만데브 해협',
  'Malacca Strait': '말라카 해협', 'Strait of Hormuz': '호르무즈 해협', 'Cape of Good Hope': '희망봉 항로', 'Gibraltar Strait': '지브롤터 해협',
  'Dover Strait': '도버 해협', 'Oresund Strait': '외레순 해협', 'Taiwan Strait': '대만 해협', 'Korea Strait': '대한해협', 'Tsugaru Strait': '쓰가루 해협',
  'Luzon Strait': '루손 해협', 'Lombok Strait': '롬복 해협', 'Ombai Strait': '옴바이 해협', 'Bohai Strait': '보하이 해협', 'Torres Strait': '토레스 해협',
  'Sunda Strait': '순다 해협', 'Makassar Strait': '마카사르 해협', 'Magellan Strait': '마젤란 해협', 'Yucatan Channel': '유카탄 해협',
  'Windward Passage': '윈드워드 해협', 'Mona Passage': '모나 해협', 'Balabac Strait': '발라박 해협', 'Bering Strait': '베링 해협',
  'Mindoro Strait': '민도로 해협', 'Kerch Strait': '케르치 해협',
};
const SEASONAL_ICE = new Set(['Bering Strait']);
// 지도에 이미 있는 해협 관문 표식(src/darkvessel/ChokepointGateManager.ts)과 IMF 측정 지점이 수십 km 어긋나
// 같은 해협이 점 두 개로 보이던 문제 — 120km 안이면 관문 좌표로 맞춘다 (호르무즈 실측 약 65km 차이)
const GATES = [[26.56, 56.25], [2.5, 101.0], [30.43, 32.34], [12.58, 43.33], [41.12, 29.05], [35.96, -5.35]];
function snapGate(lat, lng) {
  for (const [glat, glng] of GATES) {
    const dy = (lat - glat) * 111, dx = (lng - glng) * 111 * Math.cos((glat * Math.PI) / 180);
    if (Math.hypot(dx, dy) <= 120) return { lat: glat, lng: glng };
  }
  return { lat: round(lat), lng: round(lng) };
}
defFeed('chokepoints', 'portwatch.imf.org (IMF PortWatch)', 43200);
async function pollChokepoints() {
  const loc = await fetchJson(`${PW}/PortWatch_chokepoints_database/FeatureServer/0/query?where=1%3D1&outFields=portid,portname,lat,lon&returnGeometry=false&f=json`);
  if (loc.error) throw new Error(`PortWatch locations: ${loc.error.message || JSON.stringify(loc.error)}`);
  const since = ymd(Date.now() - 110 * DAY);
  const rows = [];
  for (let offset = 0; offset < 20000; offset += 5000) {
    const j = await fetchJson(`${PW}/Daily_Chokepoints_Data/FeatureServer/0/query?where=${encodeURIComponent(`date>=DATE '${since}'`)}&outFields=date,portid,n_total,n_tanker&returnGeometry=false&resultOffset=${offset}&resultRecordCount=5000&orderByFields=ObjectId&f=json`, { timeout: 60_000 });
    if (j.error) throw new Error(`PortWatch daily: ${j.error.message || JSON.stringify(j.error)}`);
    rows.push(...(j.features || []).map((f) => f.attributes));
    if (!j.exceededTransferLimit) break;
  }
  const by = new Map();
  for (const r of rows) { if (!r.portid || !r.date) continue; (by.get(r.portid) || by.set(r.portid, []).get(r.portid)).push(r); }
  const items = [];
  for (const f of loc.features || []) {
    const { portid, portname, lat, lon } = f.attributes || {};
    const list = (by.get(portid) || []).sort((a, b) => a.date.localeCompare(b.date));
    if (!list.length || !validLatLng(lat, lon)) continue;
    const latest = list[list.length - 1].date;
    const lt = Date.parse(latest + 'T00:00:00Z');
    const win = list.filter((r) => Date.parse(r.date + 'T00:00:00Z') > lt - 7 * DAY);
    const base = list.filter((r) => { const t = Date.parse(r.date + 'T00:00:00Z'); return t <= lt - 7 * DAY && t > lt - 97 * DAY; });
    if (win.length < 4 || base.length < 30) continue;
    const avg = (a, k) => a.reduce((s, r) => s + (Number(r[k]) || 0), 0) / a.length;
    const avg7 = avg(win, 'n_total'), base90 = avg(base, 'n_total');
    const tank7 = avg(win, 'n_tanker'), tank90 = avg(base, 'n_tanker');
    const pct = base90 > 0 ? avg7 / base90 - 1 : 0;
    const tankPct = tank90 > 0 ? tank7 / tank90 - 1 : null;
    // 평소 하루 3척 미만인 해협은 몇 척 차이로도 %가 크게 흔들리므로 경보 판정에서 뺀다
    const lowTraffic = base90 < 3;
    // 베링 해협은 겨울 해빙으로 해마다 통항이 거의 멈춘다 — 90일 기준선으로는 계절 변화와 이상을 구분할 수 없어 경보 제외
    const seasonal = SEASONAL_ICE.has(portname);
    const drop = !lowTraffic && !seasonal && pct <= -0.25;
    const ko = CHOKE_KO[portname] || portname;
    items.push({
      id: `chokepoint:${portid}`, kind: 'chokepoint', ...snapGate(lat, lon), portid, name: portname, nameKo: ko,
      title: `${ko} 통항 ${pctKo(pct)}`,
      summary: `최근 7일 하루 평균 ${avg7.toFixed(1)}척 (직전 90일 평균 ${base90.toFixed(1)}척 대비 ${pctKo(pct)})${tankPct !== null && tank90 >= 1 ? `, 유조선 ${pctKo(tankPct)}` : ''} · ${latest} 기준`,
      time: Date.parse(latest + 'T12:00:00Z'), url: 'https://portwatch.imf.org/',
      level: drop ? (pct <= -0.5 ? 'critical' : 'warning') : 'info',
      label: `${ko} ${pctKo(pct)}`,
      latestDate: latest, latestTransits: Number(list[list.length - 1].n_total) || 0, avg7: round(avg7, 1), base90: round(base90, 1),
      pctChange: round(pct, 3), tankerPctChange: tankPct === null ? null : round(tankPct, 3), lowTraffic, seasonal, drop,
      details: {
        '최근 하루 통항': `${Number(list[list.length - 1].n_total) || 0}척 (${latest})`, '7일 평균': `${avg7.toFixed(1)}척/일`,
        '직전 90일 평균': `${base90.toFixed(1)}척/일`, 변화: pctKo(pct), ...(tankPct !== null && tank90 >= 1 ? { '유조선 변화': pctKo(tankPct) } : {}),
        ...(lowTraffic ? { 참고: '평소 통항이 적어 경보 판정 제외' } : seasonal ? { 참고: '겨울 해빙으로 계절적 감소 — 경보 판정 제외' } : {}),
      },
    });
  }
  items.sort((a, b) => a.pctChange - b.pctChange);
  if (!items.length) throw new Error('PortWatch: 계산 가능한 해협 없음');
  setFeed('chokepoints', items, { rows: rows.length });
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. conflict — ACLED(OAuth 비밀번호 방식) + UCDP 후보 사건(GED Candidate, 토큰 헤더). 3시간.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('conflict', 'acleddata.com + ucdpapi.pcr.uu.se', 10800);
const ACLED_TYPE = {
  Battles: ['battle', '교전'], 'Explosions/Remote violence': ['explosion', '폭격·포격'], Protests: ['protest', '시위'],
  Riots: ['protest', '시위'], 'Violence against civilians': ['civilians', '민간인 공격'],
};
const UCDP_TYPE = { 1: ['battle', '교전'], 2: ['battle', '교전'], 3: ['civilians', '민간인 공격'] };
let acledTok = null; // { access, refresh, exp }
async function acledToken() {
  if (acledTok && acledTok.exp > Date.now() + 5 * MIN) return acledTok.access;
  const form = (o) => new URLSearchParams(o).toString();
  const post = (body) => fetchRaw('https://acleddata.com/oauth/token', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  let r = acledTok?.refresh ? await post(form({ refresh_token: acledTok.refresh, grant_type: 'refresh_token', client_id: 'acled' })) : null;
  if (!r || !r.ok) r = await post(form({ username: env('ACLED_USERNAME'), password: env('ACLED_PASSWORD'), grant_type: 'password', client_id: 'acled' }));
  if (!r.ok) throw new Error(`ACLED 인증 실패 HTTP ${r.status}`);
  const j = await r.json();
  acledTok = { access: j.access_token, refresh: j.refresh_token, exp: Date.now() + (Number(j.expires_in) || 86400) * 1000 };
  return acledTok.access;
}
async function fetchAcled() {
  const tok = await acledToken();
  // ACLED 는 주 단위로 늦게 공개되므로 14일을 받아 가장 최근 사건일 기준 7일만 남긴다
  const to = ymd(Date.now()), from = ymd(Date.now() - 14 * DAY);
  const fields = 'event_id_cnty|event_date|event_type|sub_event_type|actor1|actor2|country|iso|admin1|location|latitude|longitude|fatalities|notes|source';
  const out = [];
  for (let page = 1; page <= 8; page++) {
    const j = await fetchJson(`https://acleddata.com/api/acled/read?_format=json&event_date=${from}|${to}&event_date_where=BETWEEN&fields=${encodeURIComponent(fields)}&limit=5000&page=${page}`, { timeout: 90_000, headers: { Authorization: `Bearer ${tok}` } });
    const data = Array.isArray(j.data) ? j.data : [];
    out.push(...data);
    if (data.length < 5000) break;
    await sleep(2000);
  }
  return out.map((e) => {
    const t = ACLED_TYPE[e.event_type]; if (!t) return null;
    const lat = Number(e.latitude), lng = Number(e.longitude); if (!validLatLng(lat, lng)) return null;
    const fat = Number(e.fatalities) || 0;
    return {
      id: `acled:${e.event_id_cnty}`, kind: 'conflict', lat, lng, type: t[0], typeKo: t[1], fatalities: fat, country: e.country || '',
      title: `${t[1]} — ${[e.location, e.country].filter(Boolean).join(', ')}`,
      summary: `${e.sub_event_type || e.event_type}${fat ? `, 사망 ${fat}명` : ''}${e.actor1 ? ` · ${e.actor1}${e.actor2 ? ` vs ${e.actor2}` : ''}` : ''}`,
      time: Date.parse(e.event_date + 'T12:00:00Z'), url: 'https://acleddata.com/', source: 'ACLED',
      level: fat >= 10 ? 'critical' : fat > 0 || t[0] !== 'protest' ? 'warning' : 'info', label: t[1],
      details: { 유형: `${t[1]} (${e.sub_event_type || e.event_type})`, 날짜: e.event_date, 장소: [e.location, e.admin1, e.country].filter(Boolean).join(', '), 사망: fat, ...(e.actor1 ? { 행위자: [e.actor1, e.actor2].filter(Boolean).join(' / ') } : {}), ...(e.source ? { '원 보도': String(e.source).slice(0, 120) } : {}) },
    };
  }).filter(Boolean);
}
let ucdpVersion = env('UCDP_VERSION') || null;
async function fetchUcdp() {
  const headers = { 'x-ucdp-access-token': env('UCDP_TOKEN') };
  // 후보 사건 데이터셋은 매달 새 버전(YY.0.M)으로 나온다 — UCDP_VERSION 이 없으면 최근 버전부터 찾아 쓴다
  if (!ucdpVersion) {
    const now = new Date(); const yy = now.getUTCFullYear() % 100; const cands = [];
    for (let m = now.getUTCMonth() + 1; m >= 1; m--) cands.push(`${yy}.0.${m}`);
    for (let m = 12; m >= 9; m--) cands.push(`${yy - 1}.0.${m}`);
    for (const v of cands) {
      const r = await fetchRaw(`https://ucdpapi.pcr.uu.se/api/gedevents/${v}?pagesize=1`, { headers });
      if (r.status === 401 || r.status === 403) throw new Error(`UCDP 인증 실패 HTTP ${r.status}`);
      if (r.ok) { const j = await r.json().catch(() => null); if (j && Array.isArray(j.Result)) { ucdpVersion = v; break; } }
      await sleep(800);
    }
    if (!ucdpVersion) throw new Error('UCDP 후보 사건 버전을 찾지 못함 (UCDP_VERSION 으로 지정 가능)');
  }
  const start = ymd(Date.now() - 45 * DAY);
  const out = [];
  let url = `https://ucdpapi.pcr.uu.se/api/gedevents/${ucdpVersion}?pagesize=1000&StartDate=${start}`;
  for (let i = 0; i < 10 && url; i++) {
    const j = await fetchJson(url, { headers, timeout: 60_000 });
    out.push(...(j.Result || []));
    url = j.NextPageUrl || null;
    if (url) await sleep(1000);
  }
  return out.map((e) => {
    const t = UCDP_TYPE[e.type_of_violence]; if (!t) return null;
    const lat = Number(e.latitude), lng = Number(e.longitude); if (!validLatLng(lat, lng)) return null;
    const fat = Number(e.best) || 0;
    const day = String(e.date_start || '').slice(0, 10);
    return {
      id: `ucdp:${e.id}`, kind: 'conflict', lat, lng, type: t[0], typeKo: t[1], fatalities: fat, country: e.country || '',
      title: `${t[1]} — ${[e.where_coordinates, e.country].filter(Boolean).join(', ')}`,
      summary: `${e.dyad_name || ''}${fat ? `, 사망 추정 ${fat}명` : ''}`.replace(/^, /, ''),
      time: Date.parse(day + 'T12:00:00Z'), url: 'https://ucdp.uu.se/', source: 'UCDP',
      level: fat >= 10 ? 'critical' : 'warning', label: t[1],
      details: { 유형: t[1], 날짜: day, 장소: [e.where_coordinates, e.country].filter(Boolean).join(', '), '사망(추정)': fat, ...(e.dyad_name ? { 당사자: e.dyad_name } : {}) },
    };
  }).filter(Boolean);
}
// 최신 사건일 기준 7일 창 — 공개 지연이 있는 원천도 "가장 최근 1주"를 보여 주기 위함
const lastWeek = (list) => { const mx = Math.max(0, ...list.map((e) => e.time)); return list.filter((e) => e.time > mx - 7 * DAY); };
async function pollConflict() {
  const hasAcled = !missing('ACLED_USERNAME', 'ACLED_PASSWORD').length, hasUcdp = !!env('UCDP_TOKEN');
  if (!hasAcled && !hasUcdp) { needKey('conflict', ['ACLED_USERNAME', 'ACLED_PASSWORD', 'UCDP_TOKEN']); return 6 * HOUR; }
  const parts = {}; let items = [];
  for (const [name, has, fn, vars] of [['acled', hasAcled, fetchAcled, ['ACLED_USERNAME', 'ACLED_PASSWORD']], ['ucdp', hasUcdp, fetchUcdp, ['UCDP_TOKEN']]]) {
    if (!has) { parts[name] = { status: 'needs_key', message: `키 필요: ${vars.join(', ')}`, count: 0 }; continue; }
    try { const l = lastWeek(await fn()); items.push(...l); parts[name] = { status: 'ok', count: l.length }; }
    catch (e) { parts[name] = { status: 'error', message: String(e.message).slice(0, 200), count: 0 }; }
  }
  if (!items.length && Object.values(parts).every((p) => p.status !== 'ok')) throw new Error(Object.entries(parts).map(([k, p]) => `${k}: ${p.message}`).join('; '));
  // 지도 부담을 줄이려 사망자·최신순 상위 8000건만
  items.sort((a, b) => b.fatalities - a.fatalities || b.time - a.time);
  items = items.slice(0, 8000);
  const st = Object.values(parts).some((p) => p.status !== 'ok') ? 'partial' : 'ok';
  setFeed('conflict', items, undefined, { status: st, message: st === 'partial' ? Object.entries(parts).filter(([, p]) => p.status !== 'ok').map(([k, p]) => `${k}: ${p.message}`).join('; ') : undefined, parts });
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. notam — EASA 분쟁지역 정보 회보(CZIB, 키 없음) + FAA 임시 비행제한(TFR, tfr.faa.gov 공개 목록·WFS, 키 없음)
//    + (선택) FAA NOTAM API(client_id/secret) — FAA 포털 키는 MyAccess 신원 인증이 필요해 기본 경로로 삼지 않는다.
//    notams.aim.faa.gov 공개 검색은 자동 요청을 Akamai 가 403 으로 막아(2026-12-06 확인) 쓰지 않는다. 1시간.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('notam', 'easa.europa.eu CZIB + tfr.faa.gov', 3600);
// EASA 사이트는 봇 차단 챌린지가 있어 일반 브라우저와 같은 요청 헤더가 필요하다
const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8', 'Accept-Language': 'en-US,en;q=0.9',
  'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Site': 'none', 'Sec-Fetch-Dest': 'document',
};
const EASA = 'https://www.easa.europa.eu/en/domains/air-operations/czibs';
const dmy = (s) => { const m = String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? Date.parse(`${m[3]}-${m[2]}-${m[1]}T00:00:00Z`) : null; };
async function fetchEasa() {
  const jr = await fetchRaw(`${EASA}/export-json?page&_format=json`, { headers: BROWSER_HEADERS });
  const jt = await jr.text();
  if (!jr.ok || /Client Challenge/.test(jt)) throw new Error(`EASA JSON 차단/실패 HTTP ${jr.status}`);
  const zones = (JSON.parse(jt).conflict_zones || []).filter((z) => z.status === 'Active');
  // 목록 HTML 에서 CZIB 번호·개정일·링크를 보탠다(JSON 에는 없음). 실패해도 JSON 만으로 진행.
  const meta = new Map();
  try {
    const hr = await fetchRaw(EASA, { headers: BROWSER_HEADERS });
    const html = await hr.text();
    for (const row of html.match(/<tr[\s\S]*?<\/tr>/g) || []) {
      const cells = (row.match(/<td[\s\S]*?<\/td>/g) || []).map(stripHtml);
      const href = row.match(/href="(\/en\/domains\/air-operations\/czibs\/[^"]+)"/);
      if (cells.length < 4 || !href) continue;
      const m = cells[3].match(/^(.*?)\s+((?:CZIB-|SIB )?\d{4}-?\d{2}[\s-]*R?\d*)\s+(Active|Withdrawn)$/);
      if (!m || m[3] !== 'Active') continue;
      meta.set(m[1].trim(), { number: m[2].trim(), issued: dmy(cells[0]), revised: dmy(cells[1]), validUntil: cells[2], url: `https://www.easa.europa.eu${href[1]}` });
    }
  } catch (e) { log('easa html', e.message); }
  const items = [];
  for (const z of zones) {
    const name = stripHtml(z.name);
    const md = meta.get(name) || {};
    const cs = String(stripHtml(z.country)).split(',').map((s) => countryByName(s)).filter(Boolean);
    const issued = md.issued || Date.parse(String(z.issued_date || '').slice(0, 10) + 'T00:00:00Z') || null;
    const updated = (String(z.updated || '').match(/datetime="([^"]+)"/) || [])[1];
    const t = md.revised || (updated ? Date.parse(updated) : issued) || Date.now();
    for (const c of cs) {
      items.push({
        id: `easa:${z.Nid}:${c.code}`, kind: 'airspace', source: 'EASA', lat: round(c.lat + (cs.length > 1 ? jitter(c.code, 0.6) : 0)), lng: round(c.lng + (cs.length > 1 ? jitter(c.code + 'x', 0.6) : 0)),
        country: c.name, countryCode: c.code, czib: md.number || null, closure: false, ongoing: true,
        title: `공역 제한 — ${name}`, summary: `EASA 분쟁지역 정보 회보${md.number ? ` ${md.number}` : ''} (유효 ${md.validUntil || z.valid_until_date || '미상'})`,
        time: t, url: md.url || EASA, level: 'warning', label: '공역 제한',
        details: { 구분: 'EASA 분쟁지역 회보(CZIB)', 대상: name, 국가: c.name, ...(md.number ? { 회보번호: md.number } : {}), ...(issued ? { 최초발행: ymd(issued) } : {}), ...(md.revised ? { 개정: ymd(md.revised) } : {}), '유효 기한': md.validUntil || z.valid_until_date || '미상' },
      });
    }
  }
  return items;
}
// FAA NOTAM: 공역 관련 NOTAM 중 폐쇄·비행제한(TFR) 문구가 있는 것만
const CLOSURE_RE = /TEMPORARY FLIGHT RESTRICTION|AIRSPACE (?:IS )?CLOSED|AIRSPACE CLSD|\bCLSD\b|PROHIBITED|NO PILOTS MAY OPERATE|FLIGHT RESTRICTIONS/i;
function parseNotamCoord(s) {
  const m = String(s || '').match(/(\d{2})(\d{2})(\d{2})?([NS])\s*(\d{3})(\d{2})(\d{2})?([EW])/);
  if (!m) return null;
  const lat = (+m[1] + +m[2] / 60 + (+m[3] || 0) / 3600) * (m[4] === 'S' ? -1 : 1);
  const lng = (+m[5] + +m[6] / 60 + (+m[7] || 0) / 3600) * (m[8] === 'W' ? -1 : 1);
  return validLatLng(lat, lng) ? { lat, lng } : null;
}
function geomCenter(g) {
  if (!g) return null;
  if (g.type === 'Point') return { lng: g.coordinates[0], lat: g.coordinates[1] };
  const pts = []; const walk = (c) => { if (typeof c?.[0] === 'number') pts.push(c); else for (const x of c || []) walk(x); };
  walk(g.coordinates || g.geometries?.map((x) => x.coordinates));
  if (!pts.length) return null;
  return { lng: pts.reduce((a, p) => a + p[0], 0) / pts.length, lat: pts.reduce((a, p) => a + p[1], 0) / pts.length };
}
async function fetchFaa() {
  const headers = { client_id: env('FAA_CLIENT_ID'), client_secret: env('FAA_CLIENT_SECRET') };
  const items = [];
  for (let page = 1; page <= 5; page++) {
    const j = await fetchJson(`https://external-api.faa.gov/notamapi/v1/notams?responseFormat=geoJson&featureType=AIRSPACE&sortBy=effectiveStartDate&sortOrder=Desc&pageSize=1000&pageNum=${page}`, { headers, timeout: 60_000 });
    const list = j.items || [];
    for (const it of list) {
      const n = it.properties?.coreNOTAMData?.notam || {};
      const text = n.text || '';
      if (!CLOSURE_RE.test(text)) continue;
      const end = n.effectiveEnd && n.effectiveEnd !== 'PERM' ? Date.parse(n.effectiveEnd) : null;
      if (end && end < Date.now()) continue;
      const c = geomCenter(it.geometry) || parseNotamCoord(n.coordinates) || parseNotamCoord(text);
      if (!c || !validLatLng(c.lat, c.lng)) continue;
      const tfr = /TEMPORARY FLIGHT RESTRICTION/i.test(text);
      items.push({
        id: `faa:${n.id || n.number}`, kind: 'airspace', source: 'FAA', lat: round(c.lat), lng: round(c.lng), closure: true, ongoing: true,
        title: `공역 제한 — ${n.location || n.icaoLocation || ''} ${tfr ? '임시 비행제한(TFR)' : '공역 폐쇄'}`.trim(),
        summary: text.replace(/\s+/g, ' ').slice(0, 220), time: Date.parse(n.effectiveStart || n.issued) || Date.now(),
        url: 'https://notams.aim.faa.gov/notamSearch/', level: 'warning', label: '공역 제한',
        details: { 구분: tfr ? 'FAA 임시 비행제한(TFR)' : 'FAA 공역 NOTAM', 번호: n.number || n.id || '', 위치: n.location || n.icaoLocation || '', 시작: n.effectiveStart || '', 종료: n.effectiveEnd || '', 본문: text.replace(/\s+/g, ' ').slice(0, 300) },
      });
    }
    if (list.length < 1000) break;
    await sleep(1500);
  }
  return items;
}
// FAA TFR: 현재 목록(exportTfrList) 에 있는 NOTAM 만 WFS 도형과 이어 붙인다 — WFS 에는 만료된 도형도 남아 있다
const TFR_TYPE_KO = { SECURITY: '보안', HAZARDS: '위험', VIP: '요인 이동', SPECIAL: '특별 행사', 'SPACE OPERATIONS': '우주 발사' };
async function fetchFaaTfr() {
  const list = await fetchJson('https://tfr.faa.gov/tfrapi/exportTfrList', { headers: { 'User-Agent': BROWSER_HEADERS['User-Agent'] } });
  const wfs = await fetchJson('https://tfr.faa.gov/geoserver/TFR/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=TFR:V_TFR_LOC&maxFeatures=1000&outputFormat=application/json&srsname=EPSG:4326', { headers: { 'User-Agent': BROWSER_HEADERS['User-Agent'] }, timeout: 60_000 });
  const geo = new Map();
  for (const f of wfs.features || []) {
    const key = String(f.properties?.NOTAM_KEY || '').split('-')[0];
    const c = geomCenter(f.geometry); if (key && c && !geo.has(key)) geo.set(key, c);
  }
  const items = [];
  for (const t of Array.isArray(list) ? list : []) {
    const c = geo.get(t.notam_id); if (!c || !validLatLng(c.lat, c.lng)) continue;
    const typeKo = TFR_TYPE_KO[t.type] || t.type;
    const created = Date.parse(String(t.creation_date || '').replace(/(\d{2})\/(\d{2})\/(\d{4})/, '$3-$1-$2') + 'T00:00:00Z') || Date.now();
    items.push({
      id: `faa-tfr:${t.notam_id}`, kind: 'airspace', source: 'FAA', lat: round(c.lat), lng: round(c.lng), closure: true, ongoing: true, tfrType: t.type,
      title: `공역 제한 — 미국 임시 비행제한(${typeKo}) ${t.state || ''}`.trim(), summary: stripHtml(t.description).slice(0, 220),
      time: created, url: `https://tfr.faa.gov/tfr3/?page=detail_${String(t.notam_id).replace('/', '_')}`, level: t.type === 'HAZARDS' || t.type === 'SPACE OPERATIONS' ? 'warning' : 'info', label: '공역 제한',
      details: { 구분: `FAA 임시 비행제한(TFR) · ${typeKo}`, NOTAM: t.notam_id, 관제센터: t.facility || '', 주: t.state || '', 내용: stripHtml(t.description).slice(0, 300), 등록일: t.creation_date || '' },
    });
  }
  return items;
}
async function pollNotam() {
  const parts = {}; const items = [];
  try { const l = await fetchEasa(); items.push(...l); parts.easa = { status: 'ok', count: l.length }; }
  catch (e) { parts.easa = { status: 'error', message: String(e.message).slice(0, 200), count: 0 }; }
  try { const l = await fetchFaaTfr(); items.push(...l); parts.faaTfr = { status: 'ok', count: l.length }; }
  catch (e) { parts.faaTfr = { status: 'error', message: String(e.message).slice(0, 200), count: 0 }; }
  // FAA NOTAM API 는 키가 있을 때만 — 없으면 상태에서 빼서 "일부 키 대기"로 보이지 않게 한다(기본 경로가 아니므로)
  if (!missing('FAA_CLIENT_ID', 'FAA_CLIENT_SECRET').length) {
    try { const seen = new Set(items.map((x) => x.id)); const l = (await fetchFaa()).filter((x) => !seen.has(x.id)); items.push(...l); parts.faa = { status: 'ok', count: l.length }; }
    catch (e) { parts.faa = { status: 'error', message: String(e.message).slice(0, 200), count: 0 }; }
  }
  if (Object.values(parts).every((p) => p.status !== 'ok')) throw new Error(Object.entries(parts).map(([k, p]) => `${k}: ${p.message}`).join('; '));
  const bad = Object.entries(parts).filter(([, p]) => p.status !== 'ok');
  setFeed('notam', items, undefined, { status: bad.length ? 'partial' : 'ok', message: bad.length ? bad.map(([k, p]) => `${k.toUpperCase()}: ${p.message}`).join('; ') : undefined, parts });
}

// ═════════════════════════════════════════════════════════════════════════════
// 4. grid — ENTSO-E 발전설비 비계획 정지(유럽, securityToken) + EIA 시간별 수요 vs 예측(미국, api_key). 30분.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('grid', 'transparency.entsoe.eu + api.eia.gov', 1800);
// 입찰구역/제어구역 EIC — 국가 단위로 묶어 본다(독일은 DE-LU 구역)
const ENTSOE_ZONES = {
  DE: '10Y1001A1001A82H', FR: '10YFR-RTE------C', ES: '10YES-REE------0', PT: '10YPT-REN------W', NL: '10YNL----------L', BE: '10YBE----------2',
  AT: '10YAT-APG------L', CH: '10YCH-SWISSGRIDZ', CZ: '10YCZ-CEPS-----N', PL: '10YPL-AREA-----S', SK: '10YSK-SEPS-----K', HU: '10YHU-MAVIR----U',
  SI: '10YSI-ELES-----O', HR: '10YHR-HEP------M', RO: '10YRO-TEL------P', BG: '10YCA-BULGARIA-R', GR: '10YGR-HTSO-----Y', RS: '10YCS-SERBIATSOV',
  FI: '10YFI-1--------U', EE: '10Y1001A1001A39I', LV: '10YLV-1001A00074', LT: '10YLT-1001A0008Q', IE: '10Y1001A1001A59C', IT: '10Y1001A1001A73I',
  NO: '10YNO-1--------2', SE: '10Y1001A1001A46L', DK: '10YDK-1--------W',
};
const entsoeTime = (ms) => new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 10) + '00';
const xmlTag = (s, tag) => { const m = s.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`)); return m ? m[1].trim() : null; };
function parseUnavailability(xml, now) {
  if (/<docStatus>\s*<value>A09<\/value>/.test(xml)) return []; // 취소된 통지
  const out = [];
  for (const ts of xml.match(/<TimeSeries>[\s\S]*?<\/TimeSeries>/g) || []) {
    const nominal = Number(xmlTag(ts, 'production_RegisteredResource.pSRType.powerSystemResources.nominalP'));
    const name = xmlTag(ts, 'production_RegisteredResource.pSRType.powerSystemResources.name') || xmlTag(ts, 'production_RegisteredResource.name') || '설비';
    let avail = null;
    for (const per of ts.match(/<Available_Period>[\s\S]*?<\/Available_Period>/g) || []) {
      const st = Date.parse(xmlTag(per, 'start')), en = Date.parse(xmlTag(per, 'end'));
      if (!(st <= now && now < en)) continue;
      const q = Number(xmlTag(per, 'quantity')); if (isNum(q)) avail = q;
    }
    if (avail === null || !isNum(nominal) || nominal <= 0) continue;
    const lost = Math.max(0, nominal - avail);
    if (lost > 0) out.push({ name, nominal, lost });
  }
  return out;
}
async function fetchEntsoe() {
  const tok = env('ENTSOE_TOKEN'); const now = Date.now(); const items = []; const errs = [];
  for (const [cc, eic] of Object.entries(ENTSOE_ZONES)) {
    try {
      const r = await fetchRaw(`https://web-api.tp.entsoe.eu/api?securityToken=${encodeURIComponent(tok)}&documentType=A77&businessType=A54&BiddingZone_Domain=${eic}&periodStart=${entsoeTime(now - DAY)}&periodEnd=${entsoeTime(now + DAY)}`, { timeout: 60_000 });
      const buf = new Uint8Array(await r.arrayBuffer());
      const docs = buf[0] === 0x50 && buf[1] === 0x4b ? Object.values(unzipSync(buf)).map((u) => strFromU8(u)) : [strFromU8(buf)];
      if (!r.ok) {
        // 데이터 없음은 Acknowledgement 문서(사유 999)로 온다 — 오류가 아니라 정지 0건
        if (/Acknowledgement_MarketDocument/.test(docs[0]) && /No matching data/i.test(docs[0])) continue;
        if (r.status === 401) throw new Error('ENTSO-E 인증 실패 HTTP 401');
        errs.push(`${cc}: HTTP ${r.status}`); continue;
      }
      const units = docs.flatMap((d) => parseUnavailability(d, now));
      const lostMW = units.reduce((a, u) => a + u.lost, 0);
      if (!units.length) continue;
      const c = COUNTRIES[cc];
      const top = units.sort((a, b) => b.lost - a.lost).slice(0, 3);
      const flag = lostMW >= 2000;
      items.push({
        id: `grid:entsoe:${cc}`, kind: 'grid', source: 'ENTSO-E', lat: c.lat, lng: c.lng, country: c.name, countryCode: cc,
        unplannedMW: Math.round(lostMW), units: units.length, flag, ongoing: true,
        title: `발전설비 비계획 정지 — ${c.name} ${Math.round(lostMW).toLocaleString()}MW`,
        summary: `현재 비계획 정지 ${units.length}기, 합계 ${Math.round(lostMW).toLocaleString()}MW (큰 것: ${top.map((u) => `${u.name} ${Math.round(u.lost)}MW`).join(', ')})`,
        time: now, url: 'https://transparency.entsoe.eu/outage-domain/r2/unavailabilityOfProductionAndGenerationUnits/show',
        level: lostMW >= 5000 ? 'critical' : flag ? 'warning' : 'info', label: `정지 ${(lostMW / 1000).toFixed(1)}GW`,
        details: { 구분: '유럽 발전설비 비계획 정지(ENTSO-E)', 국가: c.name, '정지 설비 수': units.length, '정지 용량': `${Math.round(lostMW).toLocaleString()} MW`, '주요 설비': top.map((u) => `${u.name} (${Math.round(u.lost)}MW)`).join(', ') },
      });
    } catch (e) { if (/401/.test(e.message)) throw e; errs.push(`${cc}: ${e.message}`); }
    await sleep(400);
  }
  if (errs.length === Object.keys(ENTSOE_ZONES).length) throw new Error(errs.slice(0, 3).join('; '));
  return { items, errs };
}
// 미국 주요 전력 관할(BA) 대략 중심 — EIA 응답의 지역 합계(US48·CAL 등)는 지도에 찍지 않는다
const EIA_BA = {
  CISO: [36.8, -119.4, 'California ISO'], ERCO: [31.0, -99.0, 'ERCOT (Texas)'], PJM: [39.9, -77.5, 'PJM'], MISO: [41.5, -90.0, 'MISO'],
  NYIS: [42.9, -75.5, 'New York ISO'], ISNE: [43.5, -71.5, 'ISO New England'], SWPP: [38.0, -98.5, 'Southwest Power Pool'], SOCO: [32.8, -85.5, 'Southern Company'],
  TVA: [35.8, -86.5, 'Tennessee Valley Authority'], BPAT: [46.0, -120.5, 'Bonneville Power'], FPL: [27.0, -81.0, 'Florida Power & Light'],
  DUK: [35.5, -80.0, 'Duke Energy Carolinas'], CPLE: [35.5, -78.5, 'Duke Energy Progress East'], PACE: [41.5, -111.5, 'PacifiCorp East'],
  PACW: [44.5, -122.5, 'PacifiCorp West'], AZPS: [33.8, -112.0, 'Arizona Public Service'], SRP: [33.4, -111.8, 'Salt River Project'],
  NEVP: [36.5, -115.5, 'NV Energy'], PNM: [34.5, -106.5, 'PNM'], LDWP: [34.2, -118.4, 'LA Dept. of Water & Power'], FPC: [28.8, -82.0, 'Duke Energy Florida'],
  SCEG: [33.9, -81.0, 'Dominion SC'], SC: [33.3, -80.0, 'Santee Cooper'], PSCO: [39.7, -104.9, 'Public Service Co. of Colorado'],
  WACM: [40.5, -106.0, 'WAPA Rocky Mountain'], IPCO: [43.6, -115.5, 'Idaho Power'], NWMT: [46.8, -110.0, 'NorthWestern Energy'],
  AVA: [47.6, -117.4, 'Avista'], PSEI: [47.5, -122.2, 'Puget Sound Energy'], TEPC: [32.2, -110.9, 'Tucson Electric'], EPE: [31.8, -106.4, 'El Paso Electric'],
  BANC: [38.6, -121.4, 'BANC (Sacramento)'], LGEE: [37.9, -85.5, 'LG&E/KU'], AECI: [37.5, -93.0, 'Associated Electric Coop'], JEA: [30.3, -81.7, 'JEA'],
  TAL: [30.4, -84.3, 'Tallahassee'], SEC: [29.5, -82.0, 'Seminole Electric'], FMPP: [28.5, -81.4, 'Florida Municipal Power Pool'],
  PGE: [45.4, -122.7, 'Portland General Electric'], WALC: [34.5, -114.3, 'WAPA Desert Southwest'], IID: [32.8, -115.5, 'Imperial Irrigation District'],
};
async function fetchEia() {
  const start = new Date(Date.now() - 30 * HOUR).toISOString().slice(0, 13);
  const qs = `api_key=${encodeURIComponent(env('EIA_KEY'))}&frequency=hourly&data[0]=value&facets[type][]=D&facets[type][]=DF&start=${start}&sort[0][column]=period&sort[0][direction]=desc&offset=0&length=5000`;
  const j = await fetchJson(`https://api.eia.gov/v2/electricity/rto/region-data/data/?${qs}`, { timeout: 60_000 });
  const rows = j.response?.data || [];
  const by = new Map();
  for (const r of rows) {
    if (!EIA_BA[r.respondent]) continue;
    const k = `${r.respondent}|${r.period}`; const o = by.get(k) || { ba: r.respondent, period: r.period };
    o[r.type] = Number(r.value); by.set(k, o);
  }
  // 가장 최근 시간대는 보고가 덜 들어와 수요가 0 이나 일부만 찍히는 일이 잦다(2026-12-06 관찰: 여러 BA −100%)
  // → 수요 0 이하는 버리고, 같은 방향 편차가 연속 2시간일 때만 경보
  const series = new Map();
  for (const o of by.values()) {
    if (!isNum(o.D) || !isNum(o.DF) || o.DF <= 0 || o.D <= 0) continue;
    (series.get(o.ba) || series.set(o.ba, []).get(o.ba)).push(o);
  }
  const items = [];
  for (const list of series.values()) {
    list.sort((a, b) => b.period.localeCompare(a.period));
    const o = list[0], prev = list[1];
    const [lat, lng, nm] = EIA_BA[o.ba];
    const dev = o.D / o.DF - 1;
    const prevDev = prev ? prev.D / prev.DF - 1 : 0;
    // 작은 관할은 수치 흔들림이 커서 예측 1GW 이상만 경보
    const t = Date.parse(o.period + ':00:00Z');
    // 6시간보다 오래된 값밖에 없으면(최근 보고 누락) 현재 상태로 보기 어려워 경보하지 않는다
    // 편차 ±60% 넘는 값은 실제 수요 변화가 아니라 보고 누락(일부 발전소·구역 미집계)인 경우가 대부분 — 경보에서 뺀다
    const flag = Math.abs(dev) >= 0.1 && Math.abs(dev) <= 0.6 && Math.abs(prevDev) >= 0.1 && Math.sign(dev) === Math.sign(prevDev) && o.DF >= 1000 && Date.now() - t < 6 * HOUR;
    items.push({
      id: `grid:eia:${o.ba}`, kind: 'grid', source: 'EIA', lat, lng, ba: o.ba, baName: nm, demandMW: Math.round(o.D), forecastMW: Math.round(o.DF),
      deviation: round(dev, 3), flag,
      title: `전력 수요 ${dev >= 0 ? '초과' : '미달'} — ${nm} 예측 대비 ${pctKo(dev)}`,
      summary: `${o.period}시(UTC) 실제 수요 ${Math.round(o.D).toLocaleString()}MW, 하루 전 예측 ${Math.round(o.DF).toLocaleString()}MW`,
      time: t, url: `https://www.eia.gov/electricity/gridmonitor/dashboard/electric_overview/balancing_authority/${o.ba}`,
      level: flag ? (Math.abs(dev) >= 0.2 ? 'critical' : 'warning') : 'info', label: `${o.ba} ${pctKo(dev)}`,
      details: { 구분: '미국 전력 수요 vs 예측(EIA)', 관할: `${nm} (${o.ba})`, 시각: `${o.period}시 UTC`, '실제 수요': `${Math.round(o.D).toLocaleString()} MW`, '예측 수요': `${Math.round(o.DF).toLocaleString()} MW`, 편차: pctKo(dev), ...(prev ? { '한 시간 전 편차': pctKo(prevDev) } : {}) },
    });
  }
  return items;
}
async function pollGrid() {
  const hasE = !!env('ENTSOE_TOKEN'), hasU = !!env('EIA_KEY');
  if (!hasE && !hasU) { needKey('grid', ['ENTSOE_TOKEN', 'EIA_KEY']); return 6 * HOUR; }
  const parts = {}; const items = [];
  if (!hasE) parts.entsoe = { status: 'needs_key', message: '키 필요: ENTSOE_TOKEN', count: 0 };
  else try { const { items: l, errs } = await fetchEntsoe(); items.push(...l); parts.entsoe = { status: errs.length ? 'partial' : 'ok', count: l.length, ...(errs.length ? { message: errs.slice(0, 5).join('; ') } : {}) }; }
  catch (e) { parts.entsoe = { status: 'error', message: String(e.message).slice(0, 200), count: 0 }; }
  if (!hasU) parts.eia = { status: 'needs_key', message: '키 필요: EIA_KEY', count: 0 };
  else try { const l = await fetchEia(); items.push(...l); parts.eia = { status: 'ok', count: l.length }; }
  catch (e) { parts.eia = { status: 'error', message: String(e.message).slice(0, 200), count: 0 }; }
  if (Object.values(parts).every((p) => p.status === 'error' || p.status === 'needs_key')) throw new Error(Object.entries(parts).map(([k, p]) => `${k}: ${p.message}`).join('; '));
  const bad = Object.entries(parts).filter(([, p]) => p.status !== 'ok');
  setFeed('grid', items, undefined, { status: bad.length ? 'partial' : 'ok', message: bad.length ? bad.map(([k, p]) => `${k}: ${p.message}`).join('; ') : undefined, parts });
}

// ═════════════════════════════════════════════════════════════════════════════
// 5. outbreaks — WHO 질병 발생 소식(Disease Outbreak News, 공개 API). 최근 60일, 6시간.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('outbreaks', 'who.int Disease Outbreak News', 21600);
const SEVERE_DISEASE = /ebola|marburg|bundibugyo|plague|mers|middle east respiratory|h5n1|h7n9|novel|nipah|lassa|crimean|smallpox|mpox|undetermined|unknown|cholera|yellow fever/i;
// 지도 라벨은 12자 안의 한국어여야 읽힌다 — WHO 영문 질병명을 흔한 것부터 매핑, 모르면 '감염병 발생'.
// 순서가 중요: 더 구체적인 패턴(조류인플루엔자 아형, 출혈열 종류)이 일반 패턴보다 먼저 와야 한다.
const DISEASE_KO = [
  [/ebola|bundibugyo|sudan virus/i, '에볼라'],
  [/marburg/i, '마버그열'],
  [/mers|middle east respiratory/i, '중동호흡기증후군'],
  [/h5n1/i, '조류인플루엔자(H5N1)'],
  [/h5n\d|h7n\d|h9n\d|h10n\d|avian influenza/i, '조류인플루엔자'],
  [/h1n1|h3n2|swine|variant influenza|novel influenza|influenza/i, '인플루엔자'],
  [/cholera/i, '콜레라'],
  [/dengue/i, '뎅기열'],
  [/mpox|monkeypox/i, '엠폭스'],
  [/measles/i, '홍역'],
  [/plague/i, '페스트'],
  [/nipah/i, '니파바이러스'],
  [/lassa/i, '라싸열'],
  [/yellow fever/i, '황열'],
  [/polio/i, '소아마비'],
  [/anthrax/i, '탄저'],
  [/diphtheria/i, '디프테리아'],
  [/rift valley/i, '리프트밸리열'],
  [/crimean|cchf/i, '크림콩고출혈열'],
  [/zika/i, '지카바이러스'],
  [/chikungunya/i, '치쿤구니야'],
  [/oropouche/i, '오로푸체열'],
  [/meningit|meningococcal/i, '수막구균 감염'],
  [/hepatitis/i, '간염'],
  [/covid|sars-cov|coronavirus/i, '코로나19'],
  [/smallpox/i, '천연두'],
  [/typhoid/i, '장티푸스'],
  [/leptospir/i, '렙토스피라증'],
  [/hantavirus/i, '한타바이러스'],
  [/west nile/i, '웨스트나일열'],
  [/japanese encephalitis/i, '일본뇌염'],
  [/legionell/i, '레지오넬라증'],
  [/botulism/i, '보툴리눔 중독'],
  [/rabies/i, '광견병'],
  [/malaria/i, '말라리아'],
  [/pertussis|whooping/i, '백일해'],
  [/undiagnosed|undetermined|unknown/i, '원인 미상 질환'],
];
const diseaseKo = (en) => { for (const [re, ko] of DISEASE_KO) if (re.test(en)) return ko; return '감염병 발생'; };
async function pollOutbreaks() {
  const sel = 'Id,Title,OverrideTitle,UseOverrideTitle,PublicationDateAndTime,UrlName,Summary';
  const j = await fetchJson(`https://www.who.int/api/news/diseaseoutbreaknews?sf_culture=en&$orderby=PublicationDateAndTime%20desc&$top=60&$select=${sel}`, { timeout: 45_000 });
  const cut = Date.now() - 60 * DAY;
  const items = []; let unlocated = 0;
  for (const v of j.value || []) {
    const t = Date.parse(v.PublicationDateAndTime); if (!(t >= cut)) continue;
    const title = stripHtml(v.UseOverrideTitle && v.OverrideTitle ? v.OverrideTitle : v.Title);
    // "질병 - 나라" / "질병– 나라" / "질병, 나라1, 나라2 and 나라3" 세 가지 표기를 모두 다룬다
    const dm = title.match(/^(.*?)\s*[-–—]\s+(.+)$/) || title.match(/^(.*?)\s*[-–—](\s*[A-Z].+)$/) || title.match(/^(.*?),\s*(.+)$/);
    const disease = (dm ? dm[1] : title).trim(), place = dm ? dm[2].trim() : '';
    const cs = countriesIn(place);
    if (!cs.length) { unlocated++; continue; }
    const severe = SEVERE_DISEASE.test(title);
    const c = cs[0];
    const ko = diseaseKo(disease);
    const summary = stripHtml(v.Summary).slice(0, 240);
    items.push({
      id: `outbreak:${v.UrlName || v.Id}`, kind: 'outbreak', lat: round(c.lat), lng: round(c.lng), disease, countries: cs.map((x) => x.name), countryCodes: cs.map((x) => x.code), severe,
      title: `감염병 — ${ko} (${cs.map((x) => x.name).join(', ')})`,
      summary: summary || 'WHO 질병 발생 소식', time: t, url: `https://www.who.int/emergencies/disease-outbreak-news/item/${v.UrlName}`,
      level: severe ? 'warning' : 'info', label: ko,
      details: { 질병: ko === '감염병 발생' ? disease : `${ko} (${disease})`, 국가: cs.map((x) => x.name).join(', '), 발표일: ymd(t), 'WHO 문서': v.UrlName || '', ...(summary ? { 요약: summary } : {}) },
    });
  }
  setFeed('outbreaks', items, { unlocated });
}

// ═════════════════════════════════════════════════════════════════════════════
// 6. food — FEWS NET IPC 단계(공개 API). 나라별 최신 "현재 상황"에서 3단계 이상 지역 수 집계. 24시간.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('food', 'fdw.fews.net (FEWS NET IPC)', 86400);
const IPC_KO = { 3: '위기', 4: '비상', 5: '기근' };
async function pollFood() {
  const start = ymd(Date.now() - 200 * DAY);
  const rows = await fetchJson(`https://fdw.fews.net/api/ipcphase/?format=json&start_date=${start}&scenario=CS&fields=simple`, { timeout: 180_000 });
  if (!Array.isArray(rows)) throw new Error('FEWS NET 응답 형식 오류');
  const byC = new Map();
  for (const r of rows) { if (!r.country_code) continue; (byC.get(r.country_code) || byC.set(r.country_code, []).get(r.country_code)).push(r); }
  const items = [];
  for (const [cc, list] of byC) {
    const c = COUNTRIES[cc]; if (!c) continue;
    const units = list.filter((r) => /^IPC 3/.test(r.classification_scale || ''));
    const hh = list.filter((r) => r.classification_scale === 'IPC Highest Household').sort((a, b) => b.projection_start.localeCompare(a.projection_start))[0];
    const latest = units.reduce((m, r) => (r.projection_start > m ? r.projection_start : m), '');
    const cur = units.filter((r) => r.projection_start === latest && isNum(r.value) && r.value >= 1 && r.value <= 5);
    const phaseOf = new Map(); // 같은 지역이 생계구역·행정구역으로 겹쳐 나올 수 있어 이름 기준 최고 단계
    for (const r of cur) phaseOf.set(r.geographic_unit_name, Math.max(phaseOf.get(r.geographic_unit_name) || 0, r.value));
    const counts = { 3: 0, 4: 0, 5: 0 };
    for (const p of phaseOf.values()) if (p >= 3) counts[p]++;
    const maxPhase = Math.max(0, ...phaseOf.values(), isNum(hh?.value) && hh.value <= 5 ? hh.value : 0);
    if (maxPhase < 3) continue;
    const worst = [...phaseOf.entries()].filter(([, p]) => p === Math.max(...phaseOf.values())).map(([n]) => n).slice(0, 4);
    const n3 = counts[3] + counts[4] + counts[5];
    const date = latest || hh?.projection_start;
    items.push({
      id: `food:${cc}:${date}`, kind: 'food', lat: c.lat, lng: c.lng, country: c.name, countryCode: cc, maxPhase, ongoing: true,
      areasPhase3: counts[3], areasPhase4: counts[4], areasPhase5: counts[5], areasTotal: phaseOf.size, areaShare: phaseOf.size ? round(n3 / phaseOf.size, 3) : null,
      title: `식량 ${IPC_KO[maxPhase]} — ${c.name} (IPC ${maxPhase}단계)`,
      summary: `${date} 현재 상황: 3단계 이상 ${n3}곳${phaseOf.size ? `/${phaseOf.size}곳` : ''} (기근 ${counts[5]}, 비상 ${counts[4]}, 위기 ${counts[3]})${worst.length ? ` · 최악: ${worst.join(', ')}` : ''}`,
      time: Date.parse(date + 'T00:00:00Z'), url: 'https://fews.net/',
      level: maxPhase >= 5 ? 'critical' : maxPhase >= 4 ? 'warning' : 'info', label: maxPhase >= 5 ? '기근(IPC 5단계)' : `식량 ${IPC_KO[maxPhase]}(IPC ${maxPhase}단계)`,
      details: { 국가: c.name, '최고 단계': `${maxPhase}단계 (${IPC_KO[maxPhase]})`, '기근(5)': counts[5], '비상(4)': counts[4], '위기(3)': counts[3], '분석 지역 수': phaseOf.size, 기준월: date, ...(worst.length ? { '최악 지역': worst.join(', ') } : {}) },
    });
  }
  items.sort((a, b) => b.maxPhase - a.maxPhase || (b.areasPhase4 + b.areasPhase5) - (a.areasPhase4 + a.areasPhase5));
  setFeed('food', items, { rows: rows.length });
}

// ═════════════════════════════════════════════════════════════════════════════
// 7. bgp — Cloudflare Radar: BGP 하이재킹·경로 누출 사건 + 트래픽 이상(최근 7일, 나라 단위). 1시간.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('bgp', 'radar.cloudflare.com', 3600);
async function pollBgp() {
  if (!env('CLOUDFLARE_API_TOKEN')) { needKey('bgp', ['CLOUDFLARE_API_TOKEN']); return 6 * HOUR; }
  const headers = { Authorization: `Bearer ${env('CLOUDFLARE_API_TOKEN')}` };
  const api = (p) => fetchJson(`https://api.cloudflare.com/client/v4/radar/${p}`, { headers, timeout: 45_000 });
  const items = []; const errs = [];
  const at = (cc, seed) => { const c = COUNTRIES[String(cc || '').toUpperCase()]; return c ? { c, lat: round(c.lat + jitter(seed, 1.2)), lng: round(c.lng + jitter(seed + 'y', 1.2)) } : null; };
  try {
    const j = await api('bgp/hijacks/events?dateRange=7d&per_page=100&format=json');
    for (const e of j.result?.events || []) {
      const cc = (e.victim_countries || [])[0] || e.hijacker_country; const p = at(cc, `h${e.id}`); if (!p) continue;
      const conf = Number(e.confidence_score) || 0;
      const t = Date.parse(e.min_hijack_ts || e.max_hijack_ts) || Date.now();
      items.push({
        id: `bgp:hijack:${e.id}`, kind: 'bgp', subtype: 'hijack', lat: p.lat, lng: p.lng, country: p.c.name, countryCode: p.c.code, confidence: conf,
        title: `BGP 하이재킹 — ${p.c.name} (AS${(e.victim_asns || [])[0] ?? '?'})`, summary: `가로챈 AS${e.hijacker_asn} → 피해 AS ${(e.victim_asns || []).slice(0, 3).join(', ')}, 프리픽스 ${(e.prefixes || []).length}개, 신뢰도 ${conf}`,
        time: t, url: `https://radar.cloudflare.com/routing/hijacks/${e.id}`, level: conf >= 8 ? 'warning' : 'info', label: 'BGP 하이재킹',
        details: { 구분: 'BGP 경로 하이재킹', 피해국: p.c.name, '가로챈 AS': `AS${e.hijacker_asn}`, '피해 AS': (e.victim_asns || []).slice(0, 5).map((a) => `AS${a}`).join(', '), 프리픽스: (e.prefixes || []).slice(0, 4).join(', '), 신뢰도: conf, 시작: new Date(t).toISOString().slice(0, 16) + 'Z' },
      });
    }
  } catch (e) { errs.push(`hijacks: ${e.message}`); }
  try {
    const j = await api('bgp/leaks/events?dateRange=7d&per_page=100&format=json');
    for (const e of j.result?.events || []) {
      const p = at((e.countries || [])[0], `l${e.id}`); if (!p) continue;
      const t = Date.parse(e.min_ts || e.detected_ts) || Date.now();
      items.push({
        id: `bgp:leak:${e.id}`, kind: 'bgp', subtype: 'leak', lat: p.lat, lng: p.lng, country: p.c.name, countryCode: p.c.code, leakCount: Number(e.leak_count) || 0,
        title: `BGP 경로 누출 — ${p.c.name} (AS${e.leak_asn})`, summary: `누출 ${e.leak_count ?? '?'}건, 프리픽스 ${e.prefix_count ?? '?'}개, 관측 피어 ${e.peer_count ?? '?'}`,
        time: t, url: `https://radar.cloudflare.com/routing/leaks/${e.id}`, level: 'info', label: 'BGP 누출',
        details: { 구분: 'BGP 경로 누출', 국가: (e.countries || []).join(', '), '누출 AS': `AS${e.leak_asn}`, '누출 건수': e.leak_count ?? '', 프리픽스: e.prefix_count ?? '', 시작: new Date(t).toISOString().slice(0, 16) + 'Z' },
      });
    }
  } catch (e) { errs.push(`leaks: ${e.message}`); }
  try {
    const j = await api('traffic_anomalies?dateRange=7d&limit=100&format=json');
    for (const a of j.result?.trafficAnomalies || []) {
      const loc = a.locationDetails || a.asnDetails?.location || {};
      const p = at(loc.code, `a${a.uuid}`); if (!p) continue;
      const t = Date.parse(a.startDate) || Date.now();
      const isLoc = a.type === 'LOCATION';
      items.push({
        id: `bgp:anomaly:${a.uuid}`, kind: 'bgp', subtype: 'anomaly', lat: p.lat, lng: p.lng, country: p.c.name, countryCode: p.c.code, countryLevel: isLoc, ongoing: !a.endDate,
        title: `트래픽 이상 — ${p.c.name}${isLoc ? '' : ` ${a.asnDetails?.name || ''} (AS${a.asnDetails?.asn})`}`, summary: `${isLoc ? '국가 단위' : '통신망 단위'} 인터넷 트래픽 급감${a.endDate ? `, ${a.endDate.slice(0, 16)}Z 종료` : ', 진행 중'}`,
        time: t, url: 'https://radar.cloudflare.com/traffic-anomalies', level: isLoc ? 'warning' : 'info', label: '트래픽 이상',
        details: { 구분: 'Cloudflare 트래픽 이상', 단위: isLoc ? '국가' : '통신망(AS)', 국가: p.c.name, ...(a.asnDetails ? { 통신망: `${a.asnDetails.name || ''} AS${a.asnDetails.asn}` } : {}), 시작: (a.startDate || '').slice(0, 16), 종료: a.endDate ? a.endDate.slice(0, 16) : '진행 중', 상태: a.status || '' },
      });
    }
  } catch (e) { errs.push(`anomalies: ${e.message}`); }
  if (errs.length === 3) throw new Error(errs.join('; '));
  setFeed('bgp', items, undefined, errs.length ? { status: 'partial', message: errs.join('; ') } : {});
}

// ═════════════════════════════════════════════════════════════════════════════
// 8. tsunami — NOAA tsunami.gov Atom(NTWC=PAAQ, PTWC=PHEB, 키 없음). 최근 72시간 회보, 3분.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('tsunami', 'tsunami.gov (NTWC/PTWC)', 180);
const TSU_KO = { warning: '쓰나미 경보', watch: '쓰나미 주의보', advisory: '쓰나미 권고', threat: '쓰나미 위협', information: '쓰나미 정보', cancellation: '쓰나미 해제' };
async function pollTsunami() {
  const items = []; const errs = [];
  for (const [center, ko] of [['PAAQ', '미국 국립쓰나미경보센터(NTWC)'], ['PHEB', '태평양쓰나미경보센터(PTWC)']]) {
    try {
      const r = await fetchRaw(`https://www.tsunami.gov/events/xml/${center}Atom.xml`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const xml = await r.text();
      for (const e of xml.match(/<entry>[\s\S]*?<\/entry>/g) || []) {
        const lat = Number(xmlTag(e, 'geo:lat')), lng = Number(xmlTag(e, 'geo:long'));
        if (!validLatLng(lat, lng)) continue;
        const sum = stripHtml(xmlTag(e, 'summary'));
        const cat = ((sum.match(/Category:\s*([A-Za-z]+)/) || [])[1] || 'Information').toLowerCase();
        const mag = (sum.match(/Preliminary Magnitude:\s*([\d.]+)/) || [])[1];
        const t = Date.parse(xmlTag(e, 'updated')) || Date.now();
        if (Date.now() - t > 72 * HOUR) continue;
        const place = stripHtml(xmlTag(e, 'title')).replace(/\s+/g, ' ');
        const bulletin = (e.match(/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/) || [])[1];
        const active = ['warning', 'watch', 'advisory', 'threat'].includes(cat);
        const note = (sum.match(/Note:\s*(.*?)(?:Definition:|$)/) || [])[1]?.trim();
        items.push({
          id: `tsunami:${center}:${(xmlTag(e, 'id') || '').replace(/^urn:uuid:/, '')}`, kind: 'tsunami', lat: round(lat), lng: round(lng), category: cat, active, center, magnitude: mag ? Number(mag) : null,
          title: `${TSU_KO[cat] || '쓰나미 회보'} — ${place}`, summary: `${ko} 발표${mag ? `, 예비 규모 ${mag}` : ''}${note ? ` · ${note}` : ''}`,
          time: t, url: bulletin || 'https://www.tsunami.gov/', level: cat === 'warning' ? 'critical' : active ? 'warning' : 'info', label: TSU_KO[cat] || '쓰나미 회보',
          details: { 구분: TSU_KO[cat] || cat, 발표기관: ko, 지역: place, ...(mag ? { '예비 규모': mag } : {}), 발표시각: new Date(t).toISOString().slice(0, 16) + 'Z', ...(note ? { 비고: note } : {}) },
        });
      }
    } catch (e) { errs.push(`${center}: ${e.message}`); }
  }
  if (errs.length === 2) throw new Error(errs.join('; '));
  setFeed('tsunami', items, undefined, errs.length ? { status: 'partial', message: errs.join('; ') } : {});
}

// ═════════════════════════════════════════════════════════════════════════════
// 9. airraid — alerts.in.ua 우크라이나 실시간 경보(토큰). 주(州) 단위로 묶음, 1분.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('airraid', 'alerts.in.ua', 60);
// 주 중심 대신 주도(州都) 좌표 — 경보 단위 식별용이라 이 정도 근사로 충분
const OBLASTS = [
  ['м. Київ', 50.45, 30.52, '키이우시'], ['Київськ', 50.3, 30.9, '키이우주'], ['Вінниц', 49.23, 28.47, '빈니차주'], ['Волин', 50.75, 25.33, '볼린주'],
  ['Дніпропетровськ', 48.46, 35.04, '드니프로페트로우스크주'], ['Донецьк', 48.0, 37.8, '도네츠크주'], ['Житомир', 50.25, 28.66, '지토미르주'],
  ['Закарпат', 48.62, 22.29, '자카르파탸주'], ['Запоріз', 47.84, 35.14, '자포리자주'], ['Івано-Франків', 48.92, 24.71, '이바노프란키우스크주'],
  ['Кіровоград', 48.51, 32.26, '키로보흐라드주'], ['Луганськ', 48.57, 39.31, '루한스크주'], ['Львів', 49.84, 24.03, '르비우주'], ['Миколаїв', 46.97, 32.0, '미콜라이우주'],
  ['Одеськ', 46.48, 30.73, '오데사주'], ['Полтав', 49.59, 34.55, '폴타바주'], ['Рівненськ', 50.62, 26.25, '리우네주'], ['Сумськ', 50.91, 34.8, '수미주'],
  ['Тернопіл', 49.55, 25.59, '테르노필주'], ['Харківськ', 49.99, 36.23, '하르키우주'], ['Херсонськ', 46.64, 32.61, '헤르손주'], ['Хмельницьк', 49.42, 26.99, '흐멜니츠키주'],
  ['Черкаськ', 49.44, 32.06, '체르카시주'], ['Чернівецьк', 48.29, 25.94, '체르니우치주'], ['Чернігівськ', 51.5, 31.29, '체르니히우주'],
  ['Крим', 45.0, 34.1, '크림'], ['Севастопол', 44.6, 33.5, '세바스토폴'],
];
const ALERT_KO = { air_raid: '공습', artillery_shelling: '포격', urban_fights: '시가전', chemical: '화학', nuclear: '핵' };
const oblastOf = (s) => OBLASTS.find(([k]) => String(s || '').includes(k));
async function pollAirraid() {
  if (!env('ALERTS_IN_UA_TOKEN')) { needKey('airraid', ['ALERTS_IN_UA_TOKEN']); return 6 * HOUR; }
  const r = await fetchRaw('https://api.alerts.in.ua/v1/alerts/active.json', { headers: { Authorization: `Bearer ${env('ALERTS_IN_UA_TOKEN')}` } });
  if (r.status === 429) return 3 * MIN; // 분당 요청 제한 — 잠시 쉬고 마지막 스냅샷 유지
  if (r.status === 401 || r.status === 403) throw new Error(`alerts.in.ua 인증 실패 HTTP ${r.status}`);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  const groups = new Map();
  for (const a of j.alerts || []) {
    if (a.finished_at) continue;
    const ob = oblastOf(a.location_oblast) || oblastOf(a.location_title); if (!ob) continue;
    const g = groups.get(ob[0]) || { ob, alerts: [] }; g.alerts.push(a); groups.set(ob[0], g);
  }
  const items = [];
  for (const { ob, alerts } of groups.values()) {
    const [, lat, lng, ko] = ob;
    const types = [...new Set(alerts.map((a) => a.alert_type))];
    const since = Math.min(...alerts.map((a) => Date.parse(a.started_at) || Date.now()));
    const whole = alerts.some((a) => a.location_type === 'oblast' || a.location_type === 'city' && /м\. Київ/.test(a.location_title || ''));
    const typesKo = types.map((t) => ALERT_KO[t] || t);
    items.push({
      id: `airraid:${ob[0]}:${Math.floor(since / 60000)}`, kind: 'airraid', lat, lng, oblast: ko, oblastUa: alerts[0].location_oblast || alerts[0].location_title, types, wholeOblast: whole, areas: alerts.length, since,
      title: `우크라이나 ${typesKo.join('·')} 경보 — ${ko}`, summary: `${whole ? '주 전체' : `${alerts.length}개 지역`} 경보 발령 중, ${new Date(since).toISOString().slice(11, 16)}Z 부터`,
      time: since, url: 'https://alerts.in.ua/', level: types.some((t) => t !== 'air_raid') ? 'critical' : 'warning', label: `${typesKo[0]} 경보`,
      details: { 지역: `${ko} (${alerts[0].location_oblast || alerts[0].location_title})`, 종류: typesKo.join(', '), 범위: whole ? '주 전체' : `${alerts.length}개 하위 지역`, 시작: new Date(since).toISOString().slice(0, 16) + 'Z', 하위지역: alerts.slice(0, 6).map((a) => a.location_title).join(', ') },
    });
  }
  setFeed('airraid', items);
}

// ═════════════════════════════════════════════════════════════════════════════
// 10. fx — 통화 스트레스: Frankfurter(ECB 기준환율, 30일 이력) + open.er-api.com(약 160개 통화, 이력은 직접 저장). 6시간.
// ═════════════════════════════════════════════════════════════════════════════
defFeed('fx', 'frankfurter.dev (ECB) + open.er-api.com', 21600);
const FX_HIST = path.join(STATE_DIR, 'feeds', 'fx_history.json');
let fxHist = {}; // { 'YYYY-MM-DD': { CUR: unitsPerUSD } } — er-api 는 무료 이력이 없어 날마다 직접 쌓는다
try { fxHist = JSON.parse(fs.readFileSync(FX_HIST, 'utf8')); } catch { /* 첫 실행 */ }
// 통화 → 표시 위치(대부분 통화코드 앞 두 글자가 ISO2). 공동 통화는 발권 중앙은행 소재지.
const FX_PLACE = {
  EUR: [50.11, 8.68, '유로존(ECB)'], XOF: [14.69, -17.44, '서아프리카 CFA(BCEAO)'], XAF: [3.87, 11.52, '중앙아프리카 CFA(BEAC)'],
  XCD: [17.3, -62.72, '동카리브(ECCB)'], XPF: [-17.53, -149.57, '태평양 프랑'], ANG: [12.11, -68.93, '네덜란드령 안틸레스'],
};
const fxPct = (p) => `${p < 0 ? '−' : '+'}${Math.abs(p * 100).toFixed(1)}%`;
const FX_SKIP = new Set(['USD', 'XDR', 'CNH', 'CUC', 'XAG', 'XAU', 'BTC']);
function fxPlace(cur) {
  if (FX_PLACE[cur]) { const [lat, lng, name] = FX_PLACE[cur]; return { lat, lng, name, code: null }; }
  const alias = { SLE: 'SL', SLL: 'SL', VES: 'VE', ZWL: 'ZW', ZWG: 'ZW', STN: 'ST', MRU: 'MR', SSP: 'SS', BYN: 'BY', FOK: 'FO', GGP: 'GG', IMP: 'IM', JEP: 'JE', KID: 'KI', TVD: 'TV' }[cur];
  const c = COUNTRIES[alias || cur.slice(0, 2)];
  return c ? { lat: c.lat, lng: c.lng, name: c.name, code: c.code } : null;
}
async function pollFx() {
  const errs = [];
  // er-api: 최신 1건을 그날 날짜로 저장
  try {
    const j = await fetchJson('https://open.er-api.com/v6/latest/USD');
    if (j.result !== 'success' || !j.rates) throw new Error(`er-api result=${j.result}`);
    const d = ymd((Number(j.time_last_update_unix) || Date.now() / 1000) * 1000);
    fxHist[d] = { ...(fxHist[d] || {}), ...j.rates };
  } catch (e) { errs.push(`open.er-api: ${e.message}`); }
  // Frankfurter: ECB 통화는 40일 이력을 바로 채운다(재시작·첫 실행에도 30일 비교 가능)
  try {
    const fr = await fetchJson(`https://api.frankfurter.dev/v1/${ymd(Date.now() - 40 * DAY)}..?base=USD`);
    for (const [d, rates] of Object.entries(fr.rates || {})) fxHist[d] = { ...rates, ...(fxHist[d] || {}) };
  } catch (e) { errs.push(`frankfurter: ${e.message}`); }
  if (errs.length === 2) throw new Error(errs.join('; '));
  const days = Object.keys(fxHist).sort();
  for (const d of days) if (d < ymd(Date.now() - 60 * DAY)) delete fxHist[d];
  fs.promises.writeFile(FX_HIST + '.tmp', JSON.stringify(fxHist)).then(() => fs.promises.rename(FX_HIST + '.tmp', FX_HIST)).catch((e) => log('fx hist', e.message));
  const ds = Object.keys(fxHist).sort();
  const today = ds[ds.length - 1];
  const items = [];
  for (const [cur, rate] of Object.entries(fxHist[today] || {})) {
    if (FX_SKIP.has(cur) || !(rate > 0)) continue;
    const prevDay = [...ds].reverse().find((d) => d < today && fxHist[d][cur] > 0);
    const base30 = ds.find((d) => d >= ymd(Date.parse(today) - 30 * DAY) && fxHist[d][cur] > 0);
    // 환율은 "1달러당 통화 단위" — 값이 오르면 통화 가치가 떨어진 것
    const ch1 = prevDay ? fxHist[prevDay][cur] / rate - 1 : null;
    const ch30 = base30 && base30 < today ? fxHist[base30][cur] / rate - 1 : null;
    const span30 = base30 ? Math.round((Date.parse(today) - Date.parse(base30)) / DAY) : 0;
    const flag1 = ch1 !== null && ch1 <= -0.03, flag30 = ch30 !== null && span30 >= 20 && ch30 <= -0.1;
    const watch = flag1 || flag30 || (ch1 !== null && ch1 <= -0.01) || (ch30 !== null && span30 >= 20 && ch30 <= -0.05);
    if (!watch) continue;
    const p = fxPlace(cur); if (!p) continue;
    items.push({
      id: `fx:${cur}:${today}`, kind: 'fx', lat: p.lat, lng: p.lng, currency: cur, place: p.name, countryCode: p.code, rate, date: today,
      change1d: ch1 === null ? null : round(ch1, 4), change30d: ch30 === null ? null : round(ch30, 4), span30d: span30, flag: flag1 || flag30, flag1d: flag1, flag30d: flag30,
      title: `통화 약세 — ${cur} (${p.name})`,
      summary: [ch1 !== null ? `하루 ${fxPct(ch1)}` : null, ch30 !== null && span30 >= 20 ? `${span30}일 ${fxPct(ch30)}` : null].filter(Boolean).join(', ') + ` (달러 대비, ${today})`,
      time: Date.parse(today + 'T16:00:00Z'), url: `https://www.exchangerate-api.com/`,
      level: flag1 || flag30 ? ((ch1 ?? 0) <= -0.08 || (ch30 ?? 0) <= -0.25 ? 'critical' : 'warning') : 'info',
      label: `${cur} ${fxPct(Math.min(ch1 ?? 0, ch30 !== null && span30 >= 20 ? ch30 : 0))}`,
      details: { 통화: cur, 지역: p.name, '1달러당': rate, ...(ch1 !== null ? { '하루 변화(통화 가치)': fxPct(ch1) } : {}), ...(ch30 !== null && span30 >= 20 ? { [`${span30}일 변화`]: fxPct(ch30) } : {}), 기준일: today, '이력 일수': ds.length },
    });
  }
  items.sort((a, b) => Math.min(a.change1d ?? 0, a.change30d ?? 0) - Math.min(b.change1d ?? 0, b.change30d ?? 0));
  setFeed('fx', items, { historyDays: ds.length, latest: today }, errs.length ? { status: 'partial', message: errs.join('; ') } : {});
}

export const EXTRA_FEEDS = ['chokepoints', 'conflict', 'notam', 'grid', 'outbreaks', 'food', 'bgp', 'tsunami', 'airraid', 'fx'];
export function startExtraFeeds() {
  schedule('tsunami', pollTsunami, 3 * MIN, 17_000);
  schedule('outbreaks', pollOutbreaks, 6 * HOUR, 19_000);
  schedule('chokepoints', pollChokepoints, 12 * HOUR, 21_000);
  schedule('notam', pollNotam, HOUR, 23_000);
  schedule('fx', pollFx, 6 * HOUR, 25_000);
  schedule('food', pollFood, 24 * HOUR, 27_000);
  schedule('conflict', pollConflict, 3 * HOUR, 29_000);
  schedule('grid', pollGrid, 30 * MIN, 31_000);
  schedule('bgp', pollBgp, HOUR, 33_000);
  schedule('airraid', pollAirraid, MIN, 35_000);
  log('extra collectors started');
}
export { countriesIn };
