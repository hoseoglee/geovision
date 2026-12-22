// GeoVision 서버 (max) — Vercel(정적 호스팅 + api/*.ts 서버리스)을 대체한다.
// caddy 가 https://<hermes>/geovision/* 를 hermes 로그인(forward_auth) 뒤에서 이리로 넘긴다.
// 피드 수집(feeds.mjs)·인텔(intel.mjs)은 h3-js·fflate 를 쓴다(server/package.json).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { startFeeds, feeds, feedResponse, feedStatus } from './feeds.mjs';
import { startExtraFeeds, EXTRA_FEEDS } from './feeds-extra.mjs';
import { pubStoreRoute } from './pubstore.mjs';
import { startKrFeeds, KR_FEEDS, krHlsProxy, krPubHlsProxy } from './feeds-kr.mjs';
import { startIntel, setIntelLlm, topEvents, region, ask, historyEvents, historyCells } from './intel.mjs';
import { imageryCompare, imageryImage } from './imagery.mjs';
import { startExtCams, extCamsRoute } from './extcams.mjs';
import { camStreamRoute } from './camstream.mjs';
import { startMoreFeeds, MORE_FEEDS, moreRoute } from './feeds-more.mjs';
import { exposureRoute } from './exposure.mjs';
import { startRadio, radioRoute } from './radio.mjs';
import { startNewsTv, newsTvRoute } from './newstv.mjs';
import { suggestRoute } from './suggest.mjs';
import { favoritesRoute } from './favorites.mjs';

const PORT = Number(process.env.PORT || 8420);
const BASE = '/geovision';
const DIST = process.env.DIST_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const WINDY_KEY = process.env.VITE_WINDY_KEY || '';
// LLM 은 hermes 구독 경로(/api/llm/complete)만 사용 — api.anthropic.com 직접 호출 금지(Anima 규칙)
const LLM_URL = process.env.HERMES_LLM_URL || 'http://host.docker.internal:3001/api/llm/complete';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.xml': 'application/xml',
  '.ktx2': 'image/ktx2', '.txt': 'text/plain; charset=utf-8',
};

// JSON 응답 — 8KB 이상이고 클라이언트가 gzip 을 받으면 압축(선박 수만 척 응답 대비)
function json(res, status, body, extra = {}) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  const gz = raw.length >= 8192 && /\bgzip\b/.test(String(res.req?.headers['accept-encoding'] || ''));
  const headers = { 'Content-Type': 'application/json; charset=utf-8', Vary: 'Accept-Encoding', ...extra };
  if (!gz) { res.writeHead(status, headers); return res.end(raw); }
  res.writeHead(status, { ...headers, 'Content-Encoding': 'gzip' });
  res.end(zlib.gzipSync(raw, { level: 5 }));
}

// ── /api/feeds/* — 수집기 최신 스냅샷. 전체 응답(bbox 없음)은 피드 버전별로 직렬화 결과를 캐시 ──
const FEED_NAMES = ['flights', 'mil', 'emergency', 'ships', 'tle', 'quakes', 'gdacs', 'outages', 'gpsjam', 'news', ...EXTRA_FEEDS, ...KR_FEEDS, ...MORE_FEEDS];
const feedCache = new Map(); // name → {version, raw}
// limit: 지도가 지금 보는 만큼만 받게(2026-12-12) — 넘치면 고르게 솎는다(한 지역에 몰리지 않게 등간격). total 에 원래 개수
function thin(r, limit) {
  r.total = r.items.length;
  if (limit > 0 && r.items.length > limit) {
    const step = r.items.length / limit, out = [];
    for (let i = 0; i < limit; i++) out.push(r.items[Math.floor(i * step)]);
    r.items = out;
  }
  return r;
}
function feedRoute(req, res, url, name) {
  const bbox = url.searchParams.get('bbox');
  const limit = Math.max(0, Math.min(50_000, Number(url.searchParams.get('limit')) || 0));
  let raw;
  if (bbox) {
    const b = bbox.split(',').map(Number);
    if (b.length !== 4 || b.some((x) => !Number.isFinite(x))) return json(res, 400, { error: 'bbox=minLat,minLng,maxLat,maxLng' });
    const [a, c, d, e] = b; const wrap = c > e; // 날짜변경선 걸친 bbox 허용
    const r = feedResponse(name);
    r.items = r.items.filter((x) => x.lat >= a && x.lat <= d && (wrap ? (x.lng >= c || x.lng <= e) : (x.lng >= c && x.lng <= e)));
    raw = JSON.stringify(thin(r, limit));
  } else {
    const f = feeds[name]; const key = `${name}|${limit}`; const c = feedCache.get(key);
    if (c && c.version === f.version) raw = c.raw;
    else { raw = JSON.stringify(thin(feedResponse(name), limit)); feedCache.set(key, { version: f.version, raw }); }
  }
  return json(res, 200, raw, { 'Cache-Control': 'no-cache' });
}
const askRate = new Map();
function askLimited(ip, n = 12) {
  const now = Date.now(); const ts = (askRate.get(ip) || []).filter((t) => now - t < 60_000);
  if (ts.length >= n) return true; ts.push(now); askRate.set(ip, ts); return false;
}
const clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown';
async function apiIntel(req, res, url, p) {
  const q = url.searchParams;
  if (p === '/api/feeds/status') return json(res, 200, { feeds: feedStatus() });
  if (p.startsWith('/api/feeds/')) {
    const name = p.slice('/api/feeds/'.length);
    if (FEED_NAMES.includes(name)) return feedRoute(req, res, url, name);
    return json(res, 404, { error: 'unknown feed' });
  }
  if (p === '/api/events/top') return json(res, 200, topEvents(Number(q.get('limit') || 10)));
  if (p === '/api/region') {
    if (askLimited('region:' + clientIp(req), 30)) return json(res, 429, { error: 'rate limited' });
    return json(res, 200, await region({ lat: q.get('lat'), lng: q.get('lng'), radiusKm: q.get('radiusKm') || 300, wantSummary: q.get('summary') === 'force' ? 'force' : q.get('summary') === '1' }, llm));
  }
  if (p === '/api/ask') {
    if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
    let body; try { body = JSON.parse(await readBody(req, 20_000) || '{}'); } catch { return json(res, 400, { error: 'invalid JSON' }); }
    if (askLimited('ask:' + clientIp(req))) return json(res, 429, { error: 'rate limited' });
    try { return json(res, 200, await ask(body.q, llm)); }
    catch (e) { return json(res, e.status || 502, { error: e.message, answer: null, view: null, layers: [], eventIds: [] }); }
  }
  if (p === '/api/history/events') return json(res, 200, historyEvents({ from: q.get('from'), to: q.get('to'), kinds: q.get('kinds') }));
  if (p === '/api/history/cells') return json(res, 200, await historyCells({ lat: q.get('lat'), lng: q.get('lng'), radiusKm: q.get('radiusKm'), days: q.get('days') }));
  return undefined;
}

function readBody(req, limit = 1_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });
}

async function llm({ prompt, system, images, timeout = 90 }) {
  const r = await fetch(LLM_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-source': 'geovision' },
    body: JSON.stringify({ prompt, system, images, timeout, session_key: 'geovision', fresh_context: true }),
    signal: AbortSignal.timeout((timeout + 30) * 1000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || `LLM HTTP ${r.status}`);
  return String(j.text || '').trim();
}

// ── api/windy/webcams — Windy Webcams 프록시(CORS 회피) ──
async function windyWebcams(req, res, url) {
  if (!WINDY_KEY) return json(res, 500, { error: 'VITE_WINDY_KEY not configured' });
  try {
    const r = await fetch(`https://api.windy.com/webcams/api/v3/webcams?${url.searchParams}`, { headers: { 'x-windy-api-key': WINDY_KEY } });
    if (!r.ok) return json(res, r.status, { error: `Windy API: ${r.statusText}` });
    return json(res, 200, await r.json(), { 'Cache-Control': 'max-age=300' });
  } catch (e) { return json(res, 500, { error: e.message }); }
}

// ── /api/osm/cameras — 특정 지점 반경의 OSM 감시카메라(man_made=surveillance) ──
// 피하기용 "이 주변 카메라" 패널 전용. 위치·향한 방향만 제공(영상 없음).
// 지구본에 전수 렌더하지 않으므로(우클릭한 지점 반경만) 성능 부담이 없다.
// overpass-api.de 본진은 집 IP 가 영구 차단되어 미러를 쓴다(2026-12-12 확인).
const OVERPASS_MIRRORS = [
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.osm.jp/api/interpreter',
  'https://overpass.osm.ch/api/interpreter',
];
const osmCamCache = new Map(); // key → { ts, data }
const OSM_CAM_TTL = 86_400_000; // 1일 (OSM 변경 느림)
function osmNum(v) { const n = Number(v); return Number.isFinite(n) ? n : undefined; }
async function osmCameras(req, res, url) {
  if (askLimited('osmcam:' + clientIp(req), 30)) return json(res, 429, { error: 'rate limited' });
  const lat = Number(url.searchParams.get('lat'));
  const lng = Number(url.searchParams.get('lng'));
  let r = Number(url.searchParams.get('r') || 1500);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180)
    return json(res, 400, { error: 'lat,lng required' });
  if (!Number.isFinite(r) || r < 100) r = 1500;
  r = Math.min(r, 5000); // 상한
  const key = `${lat.toFixed(3)},${lng.toFixed(3)},${Math.round(r)}`;
  const hit = osmCamCache.get(key);
  if (hit && Date.now() - hit.ts < OSM_CAM_TTL)
    return json(res, 200, hit.data, { 'Cache-Control': 'max-age=3600' });
  const query = `[out:json][timeout:25];node(around:${Math.round(r)},${lat},${lng})[man_made=surveillance];out body 250;`;
  for (const mirror of OVERPASS_MIRRORS) {
    try {
      const ctl = AbortSignal.timeout(20_000);
      const resp = await fetch(mirror, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(query),
        signal: ctl,
      });
      if (!resp.ok) continue;
      const body = await resp.json();
      const cams = (body.elements || []).filter((e) => e.type === 'node' && e.lat != null).map((e) => {
        const t = e.tags || {};
        return {
          id: `osm-${e.id}`,
          lat: e.lat,
          lng: e.lon,
          dir: osmNum(t['camera:direction'] ?? t.direction), // 향한 방향(0=북,90=동)
          camType: t['camera:type'] || undefined,            // fixed / dome / panning
          mount: t['camera:mount'] || undefined,             // pole / wall / ceiling
          zone: t['surveillance:zone'] || t.surveillance || undefined, // public / outdoor / indoor / traffic
          kind: t['surveillance:type'] || undefined,         // camera / guard / ALPR
          operator: t.operator || undefined,
          desc: t.description || t.name || undefined,
        };
      });
      const data = { lat, lng, r: Math.round(r), count: cams.length, cameras: cams };
      osmCamCache.set(key, { ts: Date.now(), data });
      return json(res, 200, data, { 'Cache-Control': 'max-age=3600' });
    } catch { /* 다음 미러 시도 */ }
  }
  return json(res, 502, { error: 'overpass unavailable', lat, lng, r: Math.round(r), count: 0, cameras: [] });
}

// ── api/ai/analyze-cctv — CCTV 정지화면 분석(구독 LLM, 이미지 1장) ──
const rate = new Map();
function limited(ip) {
  const now = Date.now(); const ts = (rate.get(ip) || []).filter((t) => now - t < 60_000);
  if (ts.length >= 10) return true; ts.push(now); rate.set(ip, ts); return false;
}
async function analyzeCctv(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  let body; try { body = JSON.parse(await readBody(req) || '{}'); } catch { return json(res, 400, { error: 'invalid JSON' }); }
  const { imageUrl, cameraName = 'Unknown Camera', location = 'Unknown' } = body;
  if (!imageUrl || typeof imageUrl !== 'string' || !/^https?:\/\//.test(imageUrl)) return json(res, 400, { error: 'imageUrl is required' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (limited(ip)) return json(res, 429, { error: 'Rate limit exceeded. Max 10 requests per minute.' });
  try {
    const img = await fetch(imageUrl, { signal: AbortSignal.timeout(15000) });
    if (!img.ok) return json(res, 502, { error: `Failed to fetch image: ${img.status}` });
    const buf = Buffer.from(await img.arrayBuffer());
    if (buf.length > 6_000_000) return json(res, 413, { error: 'image too large' });
    const text = await llm({
      system: 'You are a CCTV surveillance analyst. Analyze the image concisely.',
      prompt: `Analyze this CCTV feed from ${cameraName} at ${location}. Answer in English, under 100 words, using exactly these four lines:\n` +
        `Crowd density: <low|medium|high>\nTraffic: <light|normal|moderate|heavy|congested>\nWeather: <clear|sunny|partly cloudy|cloudy|overcast|rainy|foggy|snowy>\nNotes: <one or two sentences>`,
      images: [buf.toString('base64')],
    });
    const pick = (re) => text.match(re)?.[1]?.toLowerCase() ?? 'unknown';
    return json(res, 200, {
      analysis: text || 'No analysis returned.',
      crowdDensity: pick(/crowd\s*density[:\s*]*(low|medium|high)/i),
      trafficLevel: pick(/traffic[^:]*[:\s*]*(low|light|normal|moderate|heavy|high|congested)/i),
      weather: pick(/weather[^:]*[:\s*]*(clear|cloudy|overcast|rainy|foggy|snowy|sunny|partly\s*cloudy)/i),
      timestamp: Date.now(), simulated: false,
    });
  } catch (e) { return json(res, 502, { error: `분석 실패: ${e.message}` }); }
}

// ── api/ai/daily-brief — USGS 지진(24h) 기반 브리핑 + 구독 LLM 요약(1시간 캐시) ──
async function usgs(hours, minMag, limit) {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  const r = await fetch(`https://earthquake.usgs.gov/fdsnws/event/1/query?format=geojson&minmagnitude=${minMag}&orderby=magnitude&limit=${limit}&starttime=${since}`, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`USGS ${r.status}`);
  return (await r.json()).features ?? [];
}
function fallbackSummary(c, w, t) {
  if (c > 0) return `ELEVATED ALERT: ${c} critical seismic event(s) detected. ${t} total M4+ events in 24h. Enhanced monitoring active.`;
  if (w > 3) return `Moderate seismic activity: ${w} significant events (M5+) and ${t} total M4+ events in 24h. Standard monitoring continues.`;
  return `Global situation normal. ${t} seismic events (M4+) recorded in 24h. No immediate threats detected.`;
}
let briefCache = null;
async function dailyBrief(req, res) {
  if (req.method !== 'GET') return json(res, 405, { error: 'Method not allowed' });
  if (briefCache && Date.now() - briefCache.timestamp < 3600_000) return json(res, 200, briefCache);
  let f;
  try { f = await usgs(24, 4, 50); } catch (e) { return json(res, 502, { error: `USGS 조회 실패: ${e.message}` }); }
  const mag = (x) => x.properties.mag;
  const critical = f.filter((x) => mag(x) >= 6), warning = f.filter((x) => mag(x) >= 5 && mag(x) < 6);
  const sections = [
    { level: 'critical', items: critical.length ? critical.map((x) => `M${mag(x).toFixed(1)} — ${x.properties.place} (${new Date(x.properties.time).toISOString().slice(0, 16)}Z)${x.properties.tsunami ? ' [TSUNAMI WARNING]' : ''}`) : ['No critical seismic events (M6.0+) in the last 24 hours.'] },
    { level: 'warning', items: warning.length ? warning.slice(0, 5).map((x) => `M${mag(x).toFixed(1)} — ${x.properties.place}`) : ['No significant seismic events (M5.0-5.9) in the last 24 hours.'] },
    { level: 'info', items: [`${f.length} seismic events (M4.0+) recorded in last 24h.`] },
  ];
  let summary = fallbackSummary(critical.length, warning.length, f.length);
  if (f.length) {
    try {
      summary = await llm({
        system: 'You are a global intelligence analyst. Write a concise 1-2 sentence summary. Reply with the summary only.',
        prompt: `Summarize today's global situation based on seismic activity: ${f.slice(0, 10).map((x) => `M${mag(x).toFixed(1)} at ${x.properties.place}`).join('; ')}. Total M4+ events: ${f.length}. Critical (M6+): ${critical.length}. Notable warnings (M5-5.9): ${warning.length}.`,
        timeout: 60,
      }) || summary;
    } catch { /* 요약 실패 시 규칙 기반 문장 유지 */ }
  }
  briefCache = { timestamp: Date.now(), sections, summary, simulated: false };
  return json(res, 200, briefCache);
}

// ── api/alerts/critical — 최근 N시간 M6+ 지진(호스트 cron 이 텔레그램 발송에 사용) ──
// CCTV 재생 가능 상태 — max cron(scripts/cctv-refresh.py)이 쓰는 파일을 읽어 { id: [ok, useId, live] } 로 압축 제공
const CCTV_STATE = process.env.CCTV_STATE || '/state/cctv_status.json';
// 사용자 브라우저가 겪은 YouTube 재생 실패 신고 (2026-12-12).
// 왜: 점검(scripts/cctv-refresh.py)은 몇 시간 간격이라 그 사이 끝난 라이브가 화면에 남는다.
// 신고된 것은 다음 점검이 먼저 다시 보고, 확실한 실패(영상 없음·임베드 금지)는 그때까지 목록에서 뺀다.
const CCTV_REPORTS = process.env.CCTV_REPORTS || path.join(path.dirname(CCTV_STATE), 'cctv_reports.json');
const HIDE_CODES = new Set([100, 101, 150]); // 100=영상 없음/비공개, 101·150=다른 사이트 재생 금지(끝난 라이브 포함)
let cctvReports = null; // id → { videoId, code, at, n }
function loadReports() {
  if (cctvReports) return cctvReports;
  try { cctvReports = JSON.parse(fs.readFileSync(CCTV_REPORTS, 'utf8')); } catch { cctvReports = {}; }
  return cctvReports;
}
let cctvCache = { mtime: 0, rver: -1, body: null };
let reportsVer = 0;
async function cctvStatus(req, res) {
  let st;
  try { st = await fs.promises.stat(CCTV_STATE); } catch { return json(res, 200, { updatedAt: 0, cameras: {} }); }
  if (st.mtimeMs !== cctvCache.mtime || cctvCache.rver !== reportsVer) {
    const raw = JSON.parse(await fs.promises.readFile(CCTV_STATE, 'utf8'));
    const reports = loadReports();
    const cameras = {};
    let hidden = 0;
    for (const [id, e] of Object.entries(raw.cameras || {})) {
      const r = reports[id];
      // 마지막 점검 이후에 같은 영상으로 확실한 실패가 신고됐으면 다음 점검까지 숨김
      const dead = r && r.videoId === e.useId && HIDE_CODES.has(r.code) && r.at > (e.checkedAt || 0) * 1000;
      if (dead && e.ok) hidden++;
      cameras[id] = [e.ok && !dead ? 1 : 0, e.useId, e.live ? 1 : 0];
    }
    cctvCache = { mtime: st.mtimeMs, rver: reportsVer, body: { updatedAt: raw.updatedAt || 0, summary: { ...(raw.summary || {}), reportedHidden: hidden }, cameras } };
  }
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=120' });
  res.end(JSON.stringify(cctvCache.body));
}

async function cctvReport(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  if (askLimited('cctvreport:' + clientIp(req), 60)) return json(res, 429, { error: 'rate limited' });
  let b; try { b = JSON.parse(await readBody(req, 2_000) || '{}'); } catch { return json(res, 400, { error: 'invalid JSON' }); }
  const id = String(b.id || ''); const videoId = String(b.videoId || ''); const code = Number(b.code);
  if (!/^[\w.:-]{1,120}$/.test(id) || !/^[A-Za-z0-9_-]{11}$/.test(videoId) || !Number.isInteger(code)) return json(res, 400, { error: 'id, videoId, code' });
  const reports = loadReports();
  const prev = reports[id];
  reports[id] = { videoId, code, at: Date.now(), n: (prev && prev.videoId === videoId ? prev.n : 0) + 1 };
  const keys = Object.keys(reports);
  if (keys.length > 3000) for (const k of keys.sort((a, c) => reports[a].at - reports[c].at).slice(0, keys.length - 3000)) delete reports[k];
  try {
    await fs.promises.writeFile(CCTV_REPORTS + '.tmp', JSON.stringify(reports));
    await fs.promises.rename(CCTV_REPORTS + '.tmp', CCTV_REPORTS);
  } catch (e) { console.error('[geovision] cctv report 저장 실패', e.message); }
  reportsVer++;
  return json(res, 200, { ok: true, hidden: HIDE_CODES.has(code) });
}

async function criticalAlerts(req, res, url) {
  const hours = Math.min(Number(url.searchParams.get('hours') || 2), 48);
  try {
    const f = (await usgs(hours, 6, 20)).map((x) => ({
      id: x.id, mag: x.properties.mag, place: x.properties.place,
      time: new Date(x.properties.time).toISOString().slice(0, 16) + 'Z', tsunami: !!x.properties.tsunami,
    }));
    return json(res, 200, { ok: true, quakes: f });
  } catch (e) { return json(res, 502, { ok: false, error: e.message }); }
}

// ── 정적 파일 + SPA 폴백 ──
function serveStatic(req, res, rel) {
  const file = path.normalize(path.join(DIST, rel));
  if (!file.startsWith(DIST)) { res.writeHead(403); return res.end(); }
  fs.stat(file, (err, st) => {
    if (!err && st.isFile()) {
      const ext = path.extname(file).toLowerCase();
      // 해시가 붙은 빌드 산출물만 길게 캐시, index.html 은 매번 새로
      const cache = rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : (ext === '.html' ? 'no-cache' : 'public, max-age=3600');
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': cache });
      if (req.method === 'HEAD') return res.end();
      return fs.createReadStream(file).pipe(res);
    }
    if (path.extname(rel)) { res.writeHead(404); return res.end('not found'); }
    serveStatic(req, res, '/index.html');
  });
}

// 카메라 이름 번역 사전(2026-12-18) — scripts/translate-cam-names.py --build 가 만든 지역별 압축 파일을 그대로 내준다.
// 화면(src/i18n/camNames.ts)이 gzip 을 직접 푼다(Content-Encoding 을 붙이지 않음)
const NAMES_DIR = path.join(process.env.STATE_DIR || '/state', 'name_i18n', 'blocks');
function camNamesFile(res, p) {
  const m = /^\/api\/cctv\/names\/([A-Za-z-]{2,5})\/(_static|_city_[A-Z]{2}|-?\d{1,2}_-?\d{1,2})\.json\.gz$/.exec(p);
  const file = m && path.join(NAMES_DIR, m[1], `${m[2]}.json.gz`);
  if (!file || !fs.existsSync(file)) { res.writeHead(404, { 'Cache-Control': 'max-age=600' }); return res.end(); }
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'max-age=3600' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = url.pathname;
  if (p === '/healthz') return json(res, 200, { ok: true });
  if (p === BASE) { res.writeHead(301, { Location: `${BASE}/` }); return res.end(); }
  if (!p.startsWith(`${BASE}/`)) { res.writeHead(404); return res.end('not found'); }
  p = p.slice(BASE.length);
  try {
    if (p === '/api/windy/webcams') return await windyWebcams(req, res, url);
    if (p === '/api/ai/analyze-cctv') return await analyzeCctv(req, res);
    if (p === '/api/ai/daily-brief') return await dailyBrief(req, res);
    if (p === '/api/alerts/critical') return await criticalAlerts(req, res, url);
    if (p === '/api/cctv/status') return await cctvStatus(req, res);
    if (p === '/api/cctv/report') return await cctvReport(req, res);
    if (p === '/api/osm/cameras') return await osmCameras(req, res, url);
    if (p === '/api/imagery/compare') { const [st, body] = await imageryCompare(url); return json(res, st, body, { 'Cache-Control': 'no-cache' }); }
    if (p === '/api/imagery/img') return await imageryImage(req, res, url);
    if (p === '/api/kr/hls') return await krHlsProxy(req, res, url);
    if (p === '/api/pub/hls') return await krPubHlsProxy(req, res, url);
    if (p === '/api/pub/store') return await pubStoreRoute(req, res, json, readBody);
    if (p.startsWith('/api/cctv/names/')) return camNamesFile(res, p);
    if (p.startsWith('/api/cctv/') && await camStreamRoute(req, res, url, p, json)) return;
    if (p.startsWith('/api/cctv/') && await extCamsRoute(req, res, url, p, json)) return;
    if (p.startsWith('/api/radio/') && await radioRoute(req, res, url, p, json)) return;
    if (p.startsWith('/api/newstv/') && await newsTvRoute(req, res, url, p, json)) return;
    if ((p === '/api/suggest' || p === '/api/audit') && await suggestRoute(req, res, url, p, json, clientIp(req))) return;
    if (await favoritesRoute(req, res, p, json)) return;
    if (await exposureRoute(req, res, url, p, json, clientIp(req))) return;
    if (p.startsWith('/api/feeds/') || p.startsWith('/api/events/') || p.startsWith('/api/history/') || p === '/api/region' || p === '/api/ask') {
      const r = await apiIntel(req, res, url, p); if (r !== undefined || res.headersSent) return;
    }
    if (await moreRoute(req, res, url, p, json, clientIp(req))) return;
    if (p.startsWith('/api/')) return json(res, 404, { error: 'unknown api' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
    return serveStatic(req, res, decodeURIComponent(p));
  } catch (e) {
    if (!res.headersSent) json(res, e.status || 500, { error: e.message }); else res.end();
  }
});
server.listen(PORT, () => console.log(`[geovision] :${PORT}${BASE}/ dist=${DIST}`));
// 수집기·인텔 루프 — 업스트림 오류로 프로세스가 죽지 않도록 전역 안전망
process.on('unhandledRejection', (e) => console.error('[geovision] unhandledRejection', e?.message || e));
process.on('uncaughtException', (e) => console.error('[geovision] uncaughtException', e?.stack || e));
if (process.env.FEEDS_DISABLED !== '1') { startFeeds(); startExtraFeeds(); startKrFeeds(); startMoreFeeds(); setIntelLlm(llm); startIntel(); startExtCams(); startRadio(); startNewsTv(); }
