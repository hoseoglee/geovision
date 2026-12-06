// GeoVision 추가 데이터 3종 (2026-12-07)
//  1. 항공기 대체 수집 — OpenSky 가 429·장애로 비거나 45분 넘게 묵으면 adsb.fi(→ adsb.lol) 지역 질의로 채운다
//     · flightsalt 피드: 붐비는 하늘 22곳을 250해리 반경으로 10분마다 훑는다(OpenSky 정상일 땐 대기)
//     · /api/flights/near?lat=&lng= : 사용자가 보고 있는 화면 중심 주변을 즉석 질의(1° 격자 단위 45초 캐시)
//  2. kev — CISA 실제 악용 확인 취약점(KEV) 목록, 최근 7일 추가분(6시간)
//  3. 제재 선박 — OpenSanctions maritime(EU·영국·캐나다·스위스·유엔 등) + 미국 OFAC SDN 선박을 IMO/MMSI 로 모아
//     AIS 실시간 선박과 맞춘다. 일치는 sanctionships 피드(1분)로, 목록 자체는 /api/sanctions/vessels 로.
// 공통 원칙(feeds.mjs 와 동일): 원천 실패 시 마지막 정상 스냅샷 유지, 가짜·자리표시 데이터 금지.
import fs from 'node:fs';
import path from 'node:path';
import { feeds, defFeed, setFeed, failFeed, schedule, fetchRaw, fetchJson, STATE_DIR, MIN, HOUR, log, shipStatic } from './feeds.mjs';
import { validLatLng, isNum } from './geo.mjs';

const DAY = 24 * HOUR;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);

// ═════════════════════════════════════════════════════════════════════════════
// 1. 항공기 대체 수집 (adsb.fi 우선, adsb.lol 은 예비)
// ═════════════════════════════════════════════════════════════════════════════
// adsb.lol 은 IP 당 하루 500회 한도(x-ratelimit-limit: 500;w=86400, 2026-12-07 실측)를 군용기·비상 피드가 이미 다 쓴다
// → 대체 수집은 adsb.fi 오픈데이터(초당 1회, 하루 한도 없음, 비상업 이용 허용)를 먼저 쓰고 adsb.lol 은 마지막 수단.
const OPENSKY_STALE = 45 * MIN;
export function openskyHealthy() {
  const f = feeds.flights;
  return !!f && f.items.length > 0 && Date.now() - f.updatedAt < OPENSKY_STALE;
}

// 호스트별 간격 유지 큐 — 화면 질의(prio)는 정기 훑기보다 앞에 선다
function makePacer(gapMs) {
  const q = []; let busy = false; let lastAt = 0;
  const pump = async () => {
    if (busy) return; busy = true;
    while (q.length) {
      const wait = lastAt + gapMs - Date.now();
      if (wait > 0) await sleep(wait);
      const job = q.shift(); lastAt = Date.now();
      try { job.resolve(await job.fn()); } catch (e) { job.reject(e); }
    }
    busy = false;
  };
  return (fn, prio = false) => new Promise((resolve, reject) => { const j = { fn, resolve, reject }; if (prio) q.unshift(j); else q.push(j); pump(); });
}
const fiPace = makePacer(1100);
const lolPace = makePacer(1500);
let lolBackoffUntil = 0;

function adsbFlight(a, src) {
  if (!validLatLng(a.lat, a.lon)) return null;
  if (isNum(a.seen_pos) && a.seen_pos > 120) return null; // 2분 넘게 위치 갱신이 없으면 버린다
  const ground = a.alt_baro === 'ground';
  const ft = ground ? 0 : (isNum(a.alt_geom) ? a.alt_geom : a.alt_baro);
  return {
    icao24: a.hex, callsign: (a.flight || '').trim(), country: null, lat: a.lat, lng: a.lon,
    alt: isNum(ft) ? Math.round(ft * 0.3048) : null, velocity: isNum(a.gs) ? +(a.gs * 0.514444).toFixed(1) : null,
    heading: a.track ?? a.true_heading ?? null, onGround: ground, src,
    ...(a.t ? { type: a.t } : {}), ...(a.r ? { reg: a.r } : {}),
  };
}
async function aircraftNear(lat, lng, nm = 250, prio = false) {
  let firstErr;
  try {
    const j = await fiPace(() => fetchJson(`https://opendata.adsb.fi/api/v2/lat/${lat}/lon/${lng}/dist/${nm}`, { timeout: 20_000 }), prio);
    return { source: 'adsb.fi', items: (j.aircraft || j.ac || []).map((a) => adsbFlight(a, 'adsb.fi')).filter(Boolean) };
  } catch (e) { firstErr = e; }
  if (Date.now() < lolBackoffUntil) throw firstErr;
  const r = await lolPace(() => fetchRaw(`https://api.adsb.lol/v2/lat/${lat}/lon/${lng}/dist/${nm}`, { timeout: 20_000 }), prio);
  if (r.status === 429) {
    const reset = Number(r.headers.get('x-ratelimit-reset')) || 3600;
    lolBackoffUntil = Date.now() + Math.min(reset, 86400) * 1000;
    throw new Error(`adsb.fi: ${firstErr.message}; adsb.lol: HTTP 429 (하루 한도 소진)`);
  }
  if (!r.ok) throw new Error(`adsb.fi: ${firstErr.message}; adsb.lol: HTTP ${r.status}`);
  const j = await r.json();
  return { source: 'adsb.lol', items: (j.ac || []).map((a) => adsbFlight(a, 'adsb.lol')).filter(Boolean) };
}

// 붐비는 하늘(250해리 원) — 유럽·북미·동아시아·중동·인도·동남아·남미·호주 주요 허브
const REGIONS = [
  [51.5, -0.5], [50.0, 8.5], [48.8, 2.4], [40.5, -3.6], [41.8, 12.3], [41.2, 28.8], [55.7, 37.6],
  [25.2, 55.4], [28.6, 77.1], [19.1, 72.9], [1.4, 103.9], [13.7, 100.7],
  [22.3, 113.9], [31.2, 121.5], [40.1, 116.6], [37.5, 127.0], [35.6, 139.8],
  [40.7, -74.0], [41.9, -87.9], [33.6, -84.4], [32.9, -97.0], [34.0, -118.4],
  [25.8, -80.3], [19.4, -99.1], [-23.4, -46.5], [-33.9, 151.2],
];
defFeed('flightsalt', 'opendata.adsb.fi · api.adsb.lol (OpenSky 대체)', 600);
async function pollFlightsAlt() {
  if (openskyHealthy()) {
    // OpenSky 가 정상이면 업스트림을 두드리지 않고 대기 — 상태만 2분마다 다시 본다
    if (feeds.flightsalt.status !== 'standby') setFeed('flightsalt', [], { active: false }, { status: 'standby', message: 'OpenSky 정상 — 대체 수집 대기' });
    return 2 * MIN;
  }
  const map = new Map(); const sources = new Set(); const errs = [];
  for (const [lat, lng] of REGIONS) {
    try {
      const r = await aircraftNear(lat, lng, 250);
      sources.add(r.source);
      for (const it of r.items) if (it.icao24) map.set(it.icao24, it);
    } catch (e) { errs.push(`${lat},${lng}: ${e.message}`); }
  }
  if (!map.size) throw new Error(`대체 수집 실패 (${errs.length}/${REGIONS.length} 지역) — ${errs[0] || ''}`);
  setFeed('flightsalt', [...map.values()], { active: true, regions: REGIONS.length, failedRegions: errs.length, sources: [...sources] }, {
    status: errs.length ? 'partial' : 'ok',
    message: `OpenSky 대체 — ${[...sources].join('·')} ${REGIONS.length - errs.length}/${REGIONS.length}개 지역`,
  });
  return 10 * MIN;
}

// 화면 중심 질의 — 1° 격자로 묶어 45초 캐시, 동시 질의는 하나로
const nearCache = new Map(); // key → { at, body }
const nearInflight = new Map();
export async function flightsNear(latIn, lngIn) {
  const lat = Math.max(-85, Math.min(85, Math.round(Number(latIn))));
  const lng = ((Math.round(Number(lngIn)) + 540) % 360) - 180;
  const key = `${lat}_${lng}`;
  const hit = nearCache.get(key);
  if (hit && Date.now() - hit.at < 45_000) return hit.body;
  if (nearInflight.has(key)) return nearInflight.get(key);
  const p = (async () => {
    try {
      const r = await aircraftNear(lat, lng, 250, true);
      const body = { updatedAt: Date.now(), source: r.source, ok: true, center: [lat, lng], radiusNm: 250, items: r.items };
      nearCache.set(key, { at: Date.now(), body });
      if (nearCache.size > 300) nearCache.delete(nearCache.keys().next().value);
      return body;
    } finally { nearInflight.delete(key); }
  })();
  nearInflight.set(key, p);
  return p;
}

// ═════════════════════════════════════════════════════════════════════════════
// 2. kev — CISA Known Exploited Vulnerabilities (키 없음, 6시간)
// ═════════════════════════════════════════════════════════════════════════════
// 취약점 종류 → 한국어 (긴/구체적인 표현 먼저)
const VULN_KO = [
  [/remote code execution/i, '원격 코드 실행'], [/os command injection|command injection/i, '명령어 주입'],
  [/sql injection/i, 'SQL 주입'], [/xml injection|xxe|xml external entit/i, 'XML 주입'], [/code injection/i, '코드 주입'], [/server-side request forgery|ssrf/i, '서버 측 요청 위조(SSRF)'],
  [/cross-site request forgery|csrf/i, '요청 위조(CSRF)'], [/cross-site scripting|xss/i, '크로스사이트 스크립팅(XSS)'],
  [/privilege escalation|improper privilege management|elevation of privilege/i, '권한 상승'],
  [/authentication bypass|missing authentication|improper authentication|auth(entication)? bypass/i, '인증 우회'],
  [/missing authorization|incorrect authorization|improper authorization/i, '권한 검증 누락'],
  [/path traversal|directory traversal/i, '경로 조작'], [/deserialization/i, '역직렬화'],
  [/use[- ]after[- ]free/i, '해제 후 메모리 사용'], [/out-of-bounds write/i, '메모리 범위 밖 쓰기'],
  [/out-of-bounds read/i, '메모리 범위 밖 읽기'], [/buffer overflow|buffer overrun/i, '버퍼 오버플로'],
  [/heap.*overflow|stack.*overflow/i, '버퍼 오버플로'], [/integer overflow/i, '정수 오버플로'],
  [/type confusion/i, '타입 혼동'], [/memory corruption/i, '메모리 손상'], [/race condition/i, '경쟁 조건'],
  [/hard-?coded credentials|hard-?coded password/i, '하드코딩된 인증정보'],
  [/unrestricted upload|file upload/i, '위험 파일 업로드'], [/security feature bypass/i, '보안 기능 우회'],
  [/improper access control|access control/i, '접근 통제 미흡'], [/information disclosure|exposure of sensitive/i, '정보 노출'],
  [/improper input validation/i, '입력 검증 미흡'], [/open redirect/i, '오픈 리디렉트'], [/link following/i, '링크 추적 악용'],
  [/denial[- ]of[- ]service/i, '서비스 거부'], [/improper neutralization/i, '입력값 처리 미흡'],
  [/permission assignment|preservation of permissions|incorrect default permissions/i, '권한 설정 오류'],
  [/weak pseudo-random|cryptographically weak|weak encryption|inadequate encryption/i, '약한 암호화·난수'],
  [/weak authentication|weak password/i, '취약한 인증'], [/improper validation/i, '입력 검증 미흡'],
  [/not failing securely|unusual or exceptional conditions|exceptional condition/i, '예외 처리 미흡'],
];
const vulnKo = (name) => (VULN_KO.find(([re]) => re.test(name || '')) || [null, '취약점'])[1];
function kevTitle(v) {
  const vendor = String(v.vendorProject || '').trim(); const product = String(v.product || '').trim();
  const who = product.toLowerCase().startsWith(vendor.toLowerCase()) ? product : `${vendor} ${product}`.trim();
  return `${who} ${vulnKo(v.vulnerabilityName)} (${v.cveID})`;
}
defFeed('kev', 'cisa.gov Known Exploited Vulnerabilities', 21600);
async function pollKev() {
  const j = await fetchJson('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json', { timeout: 60_000 });
  const all = j.vulnerabilities || [];
  if (!all.length) throw new Error('KEV 목록이 비어 있음');
  const cut7 = ymd(Date.now() - 7 * DAY), cut30 = ymd(Date.now() - 30 * DAY);
  const items = all.filter((v) => v.dateAdded >= cut7).map((v) => ({
    id: v.cveID, cve: v.cveID, vendor: v.vendorProject, product: v.product, name: v.vulnerabilityName,
    title: kevTitle(v), typeKo: vulnKo(v.vulnerabilityName), desc: v.shortDescription, dateAdded: v.dateAdded, dueDate: v.dueDate,
    ransomware: v.knownRansomwareCampaignUse === 'Known', action: v.requiredAction, cwes: v.cwes || [],
    url: `https://nvd.nist.gov/vuln/detail/${encodeURIComponent(v.cveID)}`,
  })).sort((a, b) => (b.ransomware - a.ransomware) || b.dateAdded.localeCompare(a.dateAdded));
  setFeed('kev', items, {
    catalogVersion: j.catalogVersion, dateReleased: j.dateReleased, total: all.length,
    last30: all.filter((v) => v.dateAdded >= cut30).length, ransomwareTotal: all.filter((v) => v.knownRansomwareCampaignUse === 'Known').length,
  });
}

// ═════════════════════════════════════════════════════════════════════════════
// 3. 제재 선박 — OpenSanctions maritime + OFAC SDN (하루 1회) × AIS 실시간(1분)
// ═════════════════════════════════════════════════════════════════════════════
// 큰따옴표·줄바꿈을 지원하는 최소 CSV 파서
function parseCsv(text) {
  const rows = []; let row = [], f = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(f); f = ''; }
    else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
    else if (c !== '\r') f += c;
  }
  if (f || row.length) { row.push(f); rows.push(row); }
  return rows;
}
// IMO 번호 검증(7자리, 마지막 자리 = 앞 6자리 × 7..2 합의 일의 자리)
export function validImo(x) {
  const s = String(x ?? '').replace(/^IMO\s*/i, '').trim();
  if (!/^\d{7}$/.test(s) || s === '0000000') return null;
  let sum = 0; for (let i = 0; i < 6; i++) sum += Number(s[i]) * (7 - i);
  return sum % 10 === Number(s[6]) ? s : null;
}
const validMmsi = (x) => { const s = String(x ?? '').trim(); return /^\d{9}$/.test(s) && !/^0+$/.test(s) ? s : null; };
const normName = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

const AUTH_KO = {
  us_ofac_sdn: '미국 OFAC', us_trade_csl: '미국 통합제재목록', eu_journal_sanctions: 'EU', eu_sanctions_map: 'EU', eu_fsf: 'EU',
  gb_fcdo_sanctions: '영국', ca_dfatd_sema_sanctions: '캐나다', ch_seco_sanctions: '스위스', un_1718_vessels: '유엔 안보리(대북 1718)',
  fr_tresor_gels_avoir: '프랑스', mc_fund_freezes: '모나코', be_fod_sanctions: '벨기에', us_cbp_forced_labor: '미국 CBP(강제노동)',
  ae_local_terrorists: 'UAE', au_dfat_sanctions: '호주', jp_mof_sanctions: '일본', nz_russia_sanctions: '뉴질랜드', ua_war_sanctions: '우크라이나',
};
const authKo = (codes) => [...new Set(codes.filter((c) => !(c === 'us_trade_csl' && codes.includes('us_ofac_sdn'))).map((c) => AUTH_KO[c] || c))];
// OFAC 프로그램 코드 → 한국어 (원래 코드는 괄호로 함께)
const PROG_KO = [
  [/^IRAN|^IFSR/, '이란'], [/^RUSSIA|^UKRAINE|^PEESA|^CAATSA - RUSSIA/, '러시아'], [/^DPRK|^NKSPEA/, '북한'], [/^VENEZUELA/, '베네수엘라'],
  [/^SYRIA/, '시리아'], [/^CUBA/, '쿠바'], [/^SDGT|^FTO/, '테러 지원'], [/^NPWMD/, '대량살상무기 확산'], [/^GLOMAG/, '인권침해·부패(마그니츠키)'],
  [/^ILLICIT-DRUGS|^SDNTK/, '마약'], [/^HONG KONG|^CHINA/, '중국'], [/^BELARUS/, '벨라루스'], [/^LIBYA/, '리비아'], [/^YEMEN|^HOUTHI/, '예멘·후티'],
];
// 같은 나라 프로그램은 한 묶음으로: "러시아(UKRAINE-EO13662, RUSSIA-EO14024)"
const progsKo = (list) => {
  const g = new Map();
  for (const p of list) { const k = (PROG_KO.find(([re]) => re.test(p)) || [null, '기타'])[1]; if (!g.has(k)) g.set(k, []); g.get(k).push(p); }
  return [...g].map(([k, ps]) => `${k}(${ps.join(', ')})`);
};

async function loadOpenSanctions() {
  const r = await fetchRaw('https://data.opensanctions.org/datasets/latest/maritime/maritime.csv', { timeout: 120_000 });
  if (!r.ok) throw new Error(`OpenSanctions HTTP ${r.status}`);
  const rows = parseCsv(await r.text());
  const h = rows.shift() || []; const ix = (k) => h.indexOf(k);
  const [iT, iC, iImo, iR, iFlag, iM, iId, iU, iD, iA] = ['type', 'caption', 'imo', 'risk', 'flag', 'mmsi', 'id', 'url', 'datasets', 'aliases'].map(ix);
  if (iT < 0 || iR < 0) throw new Error('OpenSanctions CSV 머리글이 예상과 다름');
  const out = [];
  for (const x of rows) {
    if (x[iT] !== 'VESSEL' || !String(x[iR] || '').split(';').includes('sanction')) continue;
    // 한 선박에 IMO 가 여러 개 붙는 경우(;)도 있다
    const imos = String(x[iImo] || '').split(';').map(validImo).filter(Boolean);
    const mmsis = String(x[iM] || '').split(';').map(validMmsi).filter(Boolean);
    if (!imos.length && !mmsis.length) continue;
    out.push({ imos, mmsis, name: x[iC], aliases: String(x[iA] || '').split(';').filter(Boolean), flag: (x[iFlag] || '').split(';')[0] || '', auth: String(x[iD] || '').split(';').filter(Boolean), prog: [], url: x[iU], osId: x[iId] });
  }
  return out;
}
async function loadOfac() {
  const r = await fetchRaw('https://www.treasury.gov/ofac/downloads/sdn.csv', { timeout: 120_000 });
  if (!r.ok) throw new Error(`OFAC HTTP ${r.status}`);
  const text = Buffer.from(await r.arrayBuffer()).toString('latin1');
  const out = [];
  for (const x of parseCsv(text)) {
    if (String(x[2] || '').trim().toLowerCase() !== 'vessel') continue;
    const rem = x[11] || '';
    const imos = [...rem.matchAll(/IMO\s*(\d{7})/g)].map((m) => validImo(m[1])).filter(Boolean);
    const mmsis = [...rem.matchAll(/MMSI\s*(\d{9})/g)].map((m) => validMmsi(m[1])).filter(Boolean);
    if (!imos.length && !mmsis.length) continue;
    const prog = String(x[3] || '').split(/\]\s*\[/).map((s) => s.replace(/[[\]]/g, '').trim()).filter((s) => s && s !== '-0-');
    const flag = String(x[9] || '').replace(/-0-/, '').trim();
    out.push({ imos, mmsis, name: String(x[1] || '').trim(), aliases: [], flag, auth: ['us_ofac_sdn'], prog, url: `https://sanctionssearch.ofac.treas.gov/Details.aspx?id=${String(x[0]).trim()}` });
  }
  return out;
}

// 목록 → IMO/MMSI 색인 (같은 IMO 는 하나로 합친다)
let sIndex = { byImo: new Map(), byMmsi: new Map(), version: -1 };
function buildIndex(list) {
  const byImo = new Map(), byMmsi = new Map();
  for (const v of list) {
    for (const i of v.imo ? [v.imo] : []) byImo.set(i, v);
    for (const m of v.mmsi || []) if (!byMmsi.has(m)) byMmsi.set(m, v);
  }
  sIndex = { byImo, byMmsi, version: feeds.sanctions.version };
}
function mergeVessels(parts) {
  const byImo = new Map(); const noImo = new Map();
  const add = (v) => {
    const keyImo = v.imos[0];
    let cur = keyImo ? byImo.get(keyImo) : noImo.get(v.mmsis[0]);
    if (!cur) {
      cur = { imo: keyImo || null, mmsi: [], name: v.name, aliases: [], flag: v.flag, auth: [], prog: [], url: v.url };
      if (keyImo) byImo.set(keyImo, cur); else noImo.set(v.mmsis[0], cur);
    }
    for (const m of v.mmsis) if (!cur.mmsi.includes(m)) cur.mmsi.push(m);
    for (const a of [...v.aliases, v.name]) if (a && a !== cur.name && !cur.aliases.includes(a)) cur.aliases.push(a);
    for (const a of v.auth) if (!cur.auth.includes(a)) cur.auth.push(a);
    for (const p of v.prog) if (!cur.prog.includes(p)) cur.prog.push(p);
    if (!cur.flag && v.flag) cur.flag = v.flag;
    if (v.osId && !String(cur.url || '').includes('opensanctions')) cur.url = v.url; // 여러 제재 주체를 함께 보여 주는 OpenSanctions 쪽을 우선
  };
  for (const list of parts) for (const v of list) add(v);
  return [...byImo.values(), ...noImo.values()];
}

defFeed('sanctions', 'opensanctions.org maritime + treasury.gov OFAC SDN', 86400);
async function pollSanctions() {
  const errs = []; const parts = []; const counts = {};
  for (const [name, fn] of [['OpenSanctions', loadOpenSanctions], ['OFAC', loadOfac]]) {
    try { const l = await fn(); parts.push(l); counts[name] = l.length; } catch (e) { errs.push(`${name}: ${e.message}`); }
  }
  if (!parts.length) throw new Error(errs.join('; '));
  const items = mergeVessels(parts);
  setFeed('sanctions', items, {
    counts, withImo: items.filter((v) => v.imo).length, withMmsi: items.filter((v) => v.mmsi.length).length,
  }, errs.length ? { status: 'partial', message: `일부 원천 실패 — ${errs.join('; ')}` } : {});
  buildIndex(items);
  matchSanctioned();
}

// /api/sanctions/vessels — 화면·외부 도구가 직접 맞춰 볼 수 있게 압축 색인 제공
export function sanctionsVessels() {
  const f = feeds.sanctions;
  const imo = {}, mmsi = {};
  f.items.forEach((v, i) => { if (v.imo) imo[v.imo] = i; for (const m of v.mmsi) mmsi[m] = i; });
  return {
    updatedAt: f.updatedAt, source: f.source, ok: f.ok, ...(f.error ? { error: f.error } : {}), meta: f.meta,
    vessels: f.items.map((v) => ({ n: v.name, imo: v.imo, mmsi: v.mmsi, auth: authKo(v.auth), prog: v.prog, flag: v.flag, url: v.url })),
    imo, mmsi,
  };
}

// AIS 정적 정보(IMO) 보존 — 재시작해도 IMO 일치가 바로 되도록 30분마다 저장, 3일 지난 것은 버린다
const STATIC_FILE = path.join(STATE_DIR, 'feeds', 'ship_static.json');
try {
  const s = JSON.parse(fs.readFileSync(STATIC_FILE, 'utf8'));
  for (const [k, v] of Object.entries(s)) if (!shipStatic.has(Number(k))) shipStatic.set(Number(k), v);
} catch { /* 첫 실행 */ }
function saveStatic() {
  const cut = Date.now() - 3 * DAY;
  for (const [k, v] of shipStatic) if (v.t < cut) shipStatic.delete(k);
  const body = JSON.stringify(Object.fromEntries(shipStatic));
  fs.promises.writeFile(STATIC_FILE + '.tmp', body).then(() => fs.promises.rename(STATIC_FILE + '.tmp', STATIC_FILE)).catch((e) => log('ship static', e.message));
}

defFeed('sanctionships', 'AIS × OpenSanctions·OFAC', 60);
function matchSanctioned() {
  if (!feeds.sanctions.items.length) return;
  if (sIndex.version !== feeds.sanctions.version) buildIndex(feeds.sanctions.items);
  const out = [];
  let viaImo = 0, viaMmsi = 0;
  for (const s of feeds.ships.items) {
    const mm = String(s.mmsi);
    const st = shipStatic.get(Number(s.mmsi)) || shipStatic.get(mm);
    const imo = validImo(st?.imo);
    let v = imo ? sIndex.byImo.get(imo) : null; let how = v ? 'imo' : null;
    if (!v) { v = sIndex.byMmsi.get(mm); if (v) how = 'mmsi'; }
    if (!v) continue;
    const aisName = String(s.name || st?.name || '').trim();
    // MMSI 만 같고 AIS 이름이 목록 이름·별칭과 전혀 다르면 번호 재할당일 수 있어 한 단계 낮춘다
    const names = [v.name, ...v.aliases].map(normName).filter(Boolean);
    const nameOk = !aisName || names.some((n) => n === normName(aisName) || n.includes(normName(aisName)) || normName(aisName).includes(n));
    const strong = how === 'imo' || nameOk;
    if (how === 'imo') viaImo++; else viaMmsi++;
    const auth = authKo(v.auth);
    const progs = progsKo(v.prog);
    const label = v.name || aisName || `MMSI ${mm}`;
    out.push({
      id: `sanc:${mm}`, kind: 'sanctionedShip', lat: s.lat, lng: s.lng, time: s.t,
      title: `제재 선박 — ${label}`,
      summary: `${auth.join('·')} 제재${progs.length ? ` · ${progs.slice(0, 3).join(', ')}` : ''}`,
      url: v.url, level: strong ? 'critical' : 'warning', label: `제재 선박 ${label}`,
      details: {
        '목록상 선박명': v.name || '—',
        ...(aisName && normName(aisName) !== normName(v.name) ? { 'AIS 선박명': aisName } : {}),
        ...(v.imo ? { IMO: v.imo } : {}),
        MMSI: mm,
        '제재 주체': auth.join(', ') || '—',
        ...(progs.length ? { '제재 근거 프로그램': progs.join(', ') } : {}),
        ...(v.flag ? { '등록 국적(목록)': v.flag.toUpperCase() } : {}),
        '일치 방식': how === 'imo' ? 'IMO 일치(AIS 정적 정보)' : nameOk ? 'MMSI·이름 일치' : 'MMSI만 일치 — 이름이 달라 번호 재할당 가능성',
        ...(isNum(s.sog) ? { 속력: `${s.sog.toFixed(1)}노트` } : {}),
        '마지막 AIS 수신': new Date(s.t).toISOString().slice(0, 16).replace('T', ' ') + ' UTC',
        출처: 'OpenSanctions(비상업 이용) · 미국 OFAC SDN · AIS(aisstream)',
      },
    });
  }
  out.sort((a, b) => (a.level === b.level ? 0 : a.level === 'critical' ? -1 : 1));
  setFeed('sanctionships', out, { listed: feeds.sanctions.items.length, liveShips: feeds.ships.items.length, viaImo, viaMmsi, staticKnown: shipStatic.size });
}

// ── HTTP 라우트(server.mjs 가 /api/* 처리 전에 부른다). 처리했으면 true ──
const rate = new Map();
function limited(key, n) {
  const now = Date.now(); const ts = (rate.get(key) || []).filter((t) => now - t < 60_000);
  if (ts.length >= n) return true; ts.push(now); rate.set(key, ts);
  if (rate.size > 5000) rate.clear();
  return false;
}
export async function moreRoute(req, res, url, p, json, ip) {
  if (p === '/api/flights/near') {
    const lat = Number(url.searchParams.get('lat')), lng = Number(url.searchParams.get('lng'));
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 360) { json(res, 400, { error: 'lat, lng 필요' }); return true; }
    if (limited('near:' + ip, 20)) { json(res, 429, { error: 'rate limited', items: [] }); return true; }
    try { json(res, 200, await flightsNear(lat, lng), { 'Cache-Control': 'no-cache' }); }
    catch (e) { json(res, 502, { ok: false, error: e.message, items: [] }); }
    return true;
  }
  if (p === '/api/sanctions/vessels') {
    json(res, 200, sanctionsVessels(), { 'Cache-Control': 'public, max-age=3600' });
    return true;
  }
  return false;
}

export const MORE_FEEDS = ['flightsalt', 'kev', 'sanctions', 'sanctionships'];
export function startMoreFeeds() {
  schedule('flightsalt', pollFlightsAlt, 10 * MIN, 60_000); // OpenSky 첫 시도(15초) 결과를 본 뒤
  schedule('kev', pollKev, 6 * HOUR, 37_000);
  schedule('sanctions', pollSanctions, DAY, 39_000);
  setInterval(() => { try { matchSanctioned(); } catch (e) { failFeed('sanctionships', e); } }, MIN).unref();
  setTimeout(() => { try { matchSanctioned(); } catch (e) { failFeed('sanctionships', e); } }, 45_000).unref();
  setInterval(saveStatic, 30 * MIN).unref();
  setTimeout(saveStatic, 5 * MIN).unref();
}
// 점검 스크립트용
export { pollFlightsAlt, pollKev, pollSanctions, matchSanctioned };
