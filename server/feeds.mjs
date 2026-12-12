// GeoVision 피드 수집기 — 외부 공개 데이터를 주기적으로 받아 메모리 최신 스냅샷으로 들고 있고,
// 각 스냅샷을 /state/feeds/<name>.json 에도 저장해 재시작 시 곧바로 응답(웜 스타트)한다.
// 원칙: 업스트림에 예의(주기 준수·재시작해도 주기 유지), 타임아웃 30s, 실패해도 죽지 않고 status 에 오류 기록,
// 실패 시 마지막 정상 스냅샷은 유지한다.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import dns from 'node:dns';
import { unzipSync, strFromU8 } from 'fflate';
import { cellToLatLng } from 'h3-js';
import { COUNTRIES, cell1, cell5, validLatLng, isNum } from './geo.mjs';

export const STATE_DIR = process.env.STATE_DIR || '/state';
const FEED_DIR = path.join(STATE_DIR, 'feeds');
fs.mkdirSync(FEED_DIR, { recursive: true });

// 컨테이너에 IPv6 경로가 없어 Node 의 happy-eyeballs(250ms) 가 IPv4 연결까지 실패 처리하는 경우가 있다(SatNOGS 등)
// → IPv4 우선 + 패밀리 자동선택 끔
dns.setDefaultResultOrder('ipv4first');
net.setDefaultAutoSelectFamily?.(false);

const UA = 'GeoVision/1.0 (situational-awareness dashboard)';
export const MIN = 60_000, HOUR = 3_600_000;
export const log = (...a) => console.log(new Date().toISOString(), '[feeds]', ...a);

// ── 피드 레지스트리 ──
export const feeds = {};
// 서버 코드가 바뀌면(배포) 저장된 결과를 그대로 믿지 않고 곧바로 다시 받는다 —
// 하루 1회 갱신 피드(식량 등)가 옛 라벨·옛 규칙을 최대 24시간 보여 주던 문제(2026-12-06)
const CODE_REV = (() => {
  try {
    const dir = path.dirname(new URL(import.meta.url).pathname);
    const h = crypto.createHash('sha1');
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.mjs')).sort()) h.update(fs.readFileSync(path.join(dir, f)));
    return h.digest('hex').slice(0, 12);
  } catch { return 'unknown'; }
})();
export function defFeed(name, source, intervalSec) {
  const f = { name, source, intervalSec, ok: false, updatedAt: 0, error: 'not fetched yet', items: [], version: 0, lastAttemptAt: 0 };
  try {
    const s = JSON.parse(fs.readFileSync(path.join(FEED_DIR, `${name}.json`), 'utf8'));
    if (Array.isArray(s.items)) Object.assign(f, { items: s.items, updatedAt: s.updatedAt || 0, ok: !!s.ok, error: s.error, version: 1, lastAttemptAt: s.lastAttemptAt || s.updatedAt || 0, meta: s.meta, status: s.status, message: s.message, parts: s.parts });
    if (!s.ok && !s.error) f.error = 'restored';
    if (s.codeRev !== CODE_REV) f.lastAttemptAt = 0; // 코드가 바뀌었으면 즉시 재수집(표시는 새 결과가 올 때까지 옛 값 유지)
  } catch { /* 첫 실행 */ }
  feeds[name] = f;
  return f;
}
export function persist(f) {
  const file = path.join(FEED_DIR, `${f.name}.json`);
  const body = JSON.stringify({ codeRev: CODE_REV, updatedAt: f.updatedAt, source: f.source, ok: f.ok, error: f.error, status: f.status, message: f.message, parts: f.parts, lastAttemptAt: f.lastAttemptAt, meta: f.meta, items: f.items });
  fs.promises.writeFile(file + '.tmp', body).then(() => fs.promises.rename(file + '.tmp', file)).catch((e) => log('persist', f.name, e.message));
}
// opts.status/message/parts: 여러 원천을 합치는 피드가 "일부 키 대기" 같은 상태를 함께 알리기 위함
export function setFeed(name, items, meta, opts = {}) {
  const f = feeds[name];
  Object.assign(f, { items, ok: true, error: undefined, updatedAt: Date.now(), lastAttemptAt: Date.now(), status: opts.status || 'ok', message: opts.message, parts: opts.parts });
  if (meta !== undefined) f.meta = meta;
  f.version++;
  persist(f);
}
export function failFeed(name, err) {
  const f = feeds[name];
  const cause = err?.cause?.code || err?.cause?.errors?.[0]?.code || err?.cause?.message;
  f.ok = false; f.error = (String(err?.message || err) + (cause ? ` (${cause})` : '')).slice(0, 300); f.lastAttemptAt = Date.now();
  f.status = 'error'; f.message = undefined;
  f.version++;
  persist(f);
  log(name, 'error:', f.error);
}
// 키가 없으면 항목 0개 + needs_key 상태로 둔다 — 자리표시 데이터는 절대 만들지 않는다
export function needKey(name, vars) {
  const f = feeds[name];
  const message = `키 필요: ${vars.join(', ')}`;
  Object.assign(f, { items: [], ok: false, status: 'needs_key', message, error: message, parts: undefined, lastAttemptAt: Date.now() });
  f.version++;
  persist(f);
}
export function feedResponse(name) {
  const f = feeds[name];
  const r = { updatedAt: f.updatedAt, source: f.source, ok: f.ok, items: f.items };
  if (f.error) r.error = f.error;
  if (f.status) r.status = f.status;
  if (f.message) r.message = f.message;
  if (f.parts) r.parts = f.parts;
  return r;
}

// 도커 내장 DNS 가 가끔 EAI_AGAIN 을 내므로 연결 단계 오류는 3초 뒤 1회 재시도
export async function fetchRaw(url, { timeout = 30_000, headers = {}, method, body } = {}) {
  for (let i = 0; ; i++) {
    try { return await fetch(url, { method, body, headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(timeout) }); }
    catch (e) {
      const code = e?.cause?.code || e?.cause?.errors?.[0]?.code;
      if (i >= 1 || !['EAI_AGAIN', 'ENOTFOUND', 'ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT'].includes(code)) throw e;
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}
export async function fetchJson(url, opt) {
  const r = await fetchRaw(url, opt);
  if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
  return r.json();
}

// 주기 실행기 — 재시작 직후에도 마지막 시도 시각 기준으로 다음 실행 시점을 잡아 업스트림을 두드리지 않는다.
// fn 이 숫자(ms)를 반환하면 그만큼 뒤에 다시 실행(백오프·스케줄 조정용).
export function schedule(name, fn, intervalMs, initialDelayMs = 2000) {
  const f = feeds[name];
  const last = f?.lastAttemptAt || 0;
  const backoffUntil = f?.meta?.backoffUntil || 0;
  let first = Math.max(initialDelayMs, last + intervalMs - Date.now(), backoffUntil - Date.now());
  if (f && !f.items.length && !(backoffUntil > Date.now())) first = initialDelayMs; // 데이터가 없으면 바로
  const run = async () => {
    let next = intervalMs;
    try { const r = await fn(); if (typeof r === 'number') next = r; }
    catch (e) { failFeed(name, e); next = Math.min(intervalMs, 10 * MIN); } // 실패는 최대 10분 뒤 재시도
    setTimeout(run, next).unref?.();
  };
  setTimeout(run, first);
}

// ── 1. flights — OpenSky (익명 하루 400 크레딧, 전역 호출 = 4 → 20분 주기, 429 시 60분 백오프) ──
defFeed('flights', 'opensky-network.org', 1200);
async function pollFlights() {
  const r = await fetchRaw('https://opensky-network.org/api/states/all', { timeout: 45_000 });
  if (r.status === 429) {
    const f = feeds.flights; f.meta = { ...(f.meta || {}), backoffUntil: Date.now() + HOUR };
    failFeed('flights', 'HTTP 429 rate limited (anonymous quota) — backing off 60 min, serving last snapshot');
    return HOUR;
  }
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = await r.json();
  const items = [];
  for (const s of j.states || []) {
    const lat = s[6], lng = s[5];
    if (!validLatLng(lat, lng)) continue;
    items.push({
      icao24: s[0], callsign: (s[1] || '').trim(), country: s[2], lat, lng,
      alt: s[13] ?? s[7] ?? null, velocity: s[9] ?? null, heading: s[10] ?? null, onGround: !!s[8],
    });
  }
  setFeed('flights', items, { backoffUntil: 0, dataTime: (j.time || 0) * 1000 });
}

// ── 2/3. mil · emergency — adsb.fi 우선, adsb.lol 예비 ──
// adsb.lol 은 IP당 하루 500회 한도인데 두 피드만으로 하루 2,880회라 상시 429 였다(2026-12-07 실측) — adsb.fi(초당 1회 제한, 일 한도 없음)를 1순위로
async function fetchAdsb(pathPart) {
  try { return await fetchJson(`https://opendata.adsb.fi/api${pathPart}`); }
  catch (e) { return await fetchJson(`https://api.adsb.lol${pathPart}`); }
}
function adsbItem(a) {
  if (!validLatLng(a.lat, a.lon)) return null;
  const ft = a.alt_baro === 'ground' ? 0 : (isNum(a.alt_geom) ? a.alt_geom : a.alt_baro);
  return {
    hex: a.hex, callsign: (a.flight || '').trim(), type: a.t || null, lat: a.lat, lng: a.lon,
    alt: isNum(ft) ? Math.round(ft * 0.3048) : null, heading: a.track ?? a.true_heading ?? null,
    squawk: a.squawk || null,
  };
}
defFeed('mil', 'opendata.adsb.fi/v2/mil', 120);
async function pollMil() {
  const j = await fetchAdsb('/v2/mil');
  setFeed('mil', (j.ac || []).map(adsbItem).filter(Boolean));
}
defFeed('emergency', 'opendata.adsb.fi/v2/sqk', 120);
const SQK_MEANING = { '7500': 'hijack', '7600': 'radio failure', '7700': 'general emergency' };
async function pollEmergency() {
  const out = new Map(); const errs = [];
  for (const sq of ['7700', '7600', '7500']) {
    try {
      const j = await fetchAdsb(`/v2/sqk/${sq}`);
      for (const a of j.ac || []) {
        const it = adsbItem(a); if (!it) continue;
        it.squawk = it.squawk || sq; it.meaning = SQK_MEANING[it.squawk] || a.emergency || null;
        out.set(it.hex, it);
      }
    } catch (e) { errs.push(`${sq}: ${e.message}`); }
    await new Promise((r) => setTimeout(r, 5000)); // 같은 호스트 연속 호출 간격
  }
  if (errs.length === 3) throw new Error(errs.join('; '));
  setFeed('emergency', [...out.values()]);
  if (errs.length) feeds.emergency.error = `partial: ${errs.join('; ')}`;
}

// ── 4. ships — aisstream WebSocket 상시 수집(MMSI 별 최신, 60분 지난 것 제거) ──
defFeed('ships', 'stream.aisstream.io', 30);
const ships = new Map();
// AIS 정적 정보(MMSI → IMO·이름·호출부호) — 제재 선박 IMO 일치용(feeds-more.mjs 가 저장·활용)
export const shipStatic = new Map();
for (const s of feeds.ships.items) if (Date.now() - s.t < HOUR) ships.set(s.mmsi, s);
const ais = { connected: false, lastMsgAt: 0, msgs: 0, reconnects: 0 };
function startAis() {
  const key = process.env.AISSTREAM_KEY || process.env.VITE_AISSTREAM_KEY;
  if (!key) { failFeed('ships', 'AISSTREAM key not configured'); return; }
  if (typeof WebSocket === 'undefined') { failFeed('ships', 'global WebSocket unavailable (need Node ≥22)'); return; }
  let backoff = 5000, ws = null;
  const connect = () => {
    try { ws = new WebSocket('wss://stream.aisstream.io/v0/stream'); } catch (e) { failFeed('ships', e); setTimeout(connect, backoff); return; }
    ws.binaryType = 'arraybuffer';
    const opened = Date.now();
    ws.onopen = () => {
      ws.send(JSON.stringify({ APIKey: key, BoundingBoxes: [[[-90, -180], [90, 180]]], FilterMessageTypes: ['PositionReport', 'ShipStaticData'] }));
      ais.connected = true; log('ais connected');
    };
    ws.onmessage = (ev) => {
      let t = ev.data; if (typeof t !== 'string') t = Buffer.from(t).toString('utf8');
      let m; try { m = JSON.parse(t); } catch { return; }
      if (m.error) { feeds.ships.error = `aisstream: ${m.error}`; return; }
      if (m.MessageType === 'ShipStaticData') {
        const sd = m.Message?.ShipStaticData || {}; const id = m.MetaData?.MMSI ?? sd.UserID;
        if (id) shipStatic.set(id, { imo: sd.ImoNumber || 0, name: String(sd.Name || '').trim(), callsign: String(sd.CallSign || '').trim(), type: sd.Type ?? null, t: Date.now() });
        ais.lastMsgAt = Date.now(); return;
      }
      const md = m.MetaData || {}, p = m.Message?.PositionReport || {};
      const lat = p.Latitude ?? md.latitude, lng = p.Longitude ?? md.longitude;
      const mmsi = md.MMSI ?? p.UserID;
      if (!mmsi || !validLatLng(lat, lng)) return;
      ais.lastMsgAt = Date.now(); ais.msgs++; backoff = 5000;
      const prev = ships.get(mmsi);
      ships.set(mmsi, {
        mmsi, name: String(md.ShipName || prev?.name || '').trim(), lat, lng,
        sog: isNum(p.Sog) && p.Sog < 102.3 ? p.Sog : null, cog: isNum(p.Cog) && p.Cog < 360 ? p.Cog : null,
        heading: isNum(p.TrueHeading) && p.TrueHeading < 360 ? p.TrueHeading : null, t: Date.now(),
      });
    };
    ws.onerror = (e) => { feeds.ships.error = `ws error: ${e?.message || e?.error?.message || 'unknown'}`; log('ais error', feeds.ships.error, e?.error?.cause?.code || ''); };
    ws.onclose = (e) => {
      ais.connected = false; ais.reconnects++;
      if (Date.now() - opened > 5 * MIN) backoff = 5000;
      log(`ais closed code=${e?.code} — reconnect in ${backoff / 1000}s`);
      setTimeout(connect, backoff); backoff = Math.min(backoff * 2, 5 * MIN);
    };
  };
  connect();
  // 2분간 메시지가 없으면 죽은 연결로 보고 재연결
  setInterval(() => { if (ais.connected && Date.now() - ais.lastMsgAt > 2 * MIN && ws) { log('ais stale — reconnect'); try { ws.close(); } catch { /* */ } } }, MIN).unref();
}
let shipsPersistAt = 0;
function snapshotShips() {
  const cut = Date.now() - HOUR;
  for (const [k, s] of ships) if (s.t < cut) ships.delete(k);
  const f = feeds.ships;
  f.items = [...ships.values()]; f.version++;
  const live = ais.connected && Date.now() - ais.lastMsgAt < 2 * MIN;
  if (live) { f.ok = true; f.error = undefined; f.updatedAt = Date.now(); }
  else { f.ok = false; f.error = f.error || (ais.connected ? 'no messages in 2 min' : 'disconnected — reconnecting'); }
  f.lastAttemptAt = Date.now();
  if (Date.now() - shipsPersistAt > 5 * MIN) { shipsPersistAt = Date.now(); persist(f); }
}

// ── 5. tle — SatNOGS (하루 1회) ──
defFeed('tle', 'db.satnogs.org', 86400);
async function pollTle() {
  const j = await fetchJson('https://db.satnogs.org/api/tle/?format=json', { timeout: 60_000 });
  const seen = new Set(), items = [];
  for (const t of j) {
    if (!t.tle1 || !t.tle2 || seen.has(t.norad_cat_id)) continue;
    seen.add(t.norad_cat_id);
    items.push({ noradId: t.norad_cat_id, name: String(t.tle0 || '').replace(/^0\s+/, '').trim(), line1: t.tle1, line2: t.tle2 });
  }
  setFeed('tle', items);
}

// ── 6. quakes — USGS M2.5+ 24h (5분) ──
defFeed('quakes', 'earthquake.usgs.gov', 300);
async function pollQuakes() {
  const j = await fetchJson('https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson');
  setFeed('quakes', (j.features || []).map((x) => {
    const p = x.properties || {}, c = x.geometry?.coordinates || [];
    return { id: x.id, mag: p.mag, place: p.place, lat: c[1], lng: c[0], depth: c[2], time: p.time, url: p.url, tsunami: !!p.tsunami, alert: p.alert || null };
  }).filter((q) => validLatLng(q.lat, q.lng)));
}

// ── 7. gdacs — 현재/최근 재난 (10분) ──
defFeed('gdacs', 'www.gdacs.org', 600);
async function pollGdacs() {
  const j = await fetchJson('https://www.gdacs.org/gdacsapi/api/events/geteventlist/EVENTS4APP');
  const recent = Date.now() - 7 * 24 * HOUR;
  const items = [];
  for (const x of j.features || []) {
    const p = x.properties || {}, c = x.geometry?.coordinates || [];
    const to = p.todate ? Date.parse(p.todate + 'Z') : null, from = p.fromdate ? Date.parse(p.fromdate + 'Z') : null;
    if (p.iscurrent !== 'true' && !(to && to >= recent)) continue;
    if (!validLatLng(c[1], c[0])) continue;
    items.push({
      id: `${p.eventtype}${p.eventid}`, type: p.eventtype, name: p.name || p.eventname, alertLevel: p.alertlevel,
      lat: c[1], lng: c[0], from, to, country: p.country || '', url: p.url?.report || null,
      severity: p.severitydata?.severity ?? null, severityText: (p.severitydata?.severitytext || '').trim(),
      episodeId: p.episodeid,
    });
  }
  setFeed('gdacs', items);
}

// ── 8. outages — IODA 24h 알림을 개체별로 묶음 (10분) ──
defFeed('outages', 'api.ioda.inetintel.cc.gatech.edu', 600);
function jitter(seed, span) { // 같은 나라의 지역 여러 개가 한 점에 겹치지 않도록 코드 해시로 결정적 오프셋
  let h = 0; for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) | 0;
  return ((h % 1000) / 1000) * span;
}
async function pollOutages() {
  const now = Math.floor(Date.now() / 1000);
  const j = await fetchJson(`https://api.ioda.inetintel.cc.gatech.edu/v2/outages/alerts?from=${now - 86400}&until=${now}`, { timeout: 45_000 });
  const ents = new Map();
  for (const a of j.data || []) {
    const e = a.entity || {}; if (e.type !== 'country' && e.type !== 'region') continue;
    const k = `${e.type}:${e.code}`;
    if (!ents.has(k)) ents.set(k, { e, alerts: [] });
    ents.get(k).alerts.push(a);
  }
  const items = [];
  for (const { e, alerts } of ents.values()) {
    const cc = e.type === 'country' ? e.code : e.attrs?.country_code;
    const c = COUNTRIES[cc]; if (!c) continue;
    // 데이터소스별 최신 알림이 비정상이면 진행 중(critical) — 24h 안에 비정상이 있었으나 지금 모두 회복이면 warning
    const byDs = new Map();
    for (const a of alerts.sort((x, y) => x.time - y.time)) byDs.set(a.datasource, a);
    const ongoing = [...byDs.values()].filter((a) => a.level !== 'normal');
    const bad = alerts.filter((a) => a.level !== 'normal');
    if (!bad.length) continue;
    // since = 현재 진행 중인 에피소드의 시작(마지막 normal 이후 첫 비정상), 회복된 경우 첫 비정상 시각
    let since = bad[0].time;
    if (ongoing.length) {
      const lastNormal = Math.max(0, ...alerts.filter((a) => a.level === 'normal' && ongoing.some((o) => o.datasource === a.datasource)).map((a) => a.time));
      since = Math.min(...bad.filter((a) => a.time > lastNormal).map((a) => a.time).concat(ongoing.map((o) => o.time)));
    }
    const isRegion = e.type === 'region';
    items.push({
      code: e.code, name: isRegion ? `${e.name}, ${e.attrs?.country_name || c.name}` : e.name, entityType: e.type,
      level: ongoing.length ? 'critical' : 'warning', since: since * 1000,
      lat: +(c.lat + (isRegion ? jitter(e.code, 3) - 1.5 : 0)).toFixed(3),
      lng: +(c.lng + (isRegion ? jitter(e.code + 'x', 3) - 1.5 : 0)).toFixed(3),
      approxLocation: isRegion, recovered: !ongoing.length,
      datasources: [...new Set(bad.map((a) => a.datasource))],
    });
  }
  items.sort((a, b) => (a.level === b.level ? b.since - a.since : a.level === 'critical' ? -1 : 1));
  setFeed('outages', items);
}

// ── 9. gpsjam — 어제(UTC) 일별 H3 CSV, 없으면 그 전날 (6시간마다 새 날짜 확인) ──
defFeed('gpsjam', 'gpsjam.org', 21600);
async function pollGpsjam() {
  const day = (n) => new Date(Date.now() - n * 86400_000).toISOString().slice(0, 10);
  for (const n of [1, 2]) {
    const d = day(n);
    if (feeds.gpsjam.meta?.date === d && feeds.gpsjam.ok) return; // 이미 최신
    const r = await fetchRaw(`https://gpsjam.org/data/${d}-h3_4.csv`, { timeout: 60_000 });
    if (r.status === 404 || r.status === 403) continue;
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const lines = (await r.text()).split('\n');
    const items = [];
    for (const ln of lines.slice(1)) {
      const [h3, g, b] = ln.split(','); if (!h3 || !b) continue;
      const good = Number(g), bad = Number(b), total = good + bad;
      if (total < 10 || bad / total < 0.1) continue;
      try { const [lat, lng] = cellToLatLng(h3); items.push({ h3, lat: +lat.toFixed(4), lng: +lng.toFixed(4), pctBad: +(bad / total).toFixed(3), total }); } catch { /* 잘못된 셀 */ }
    }
    setFeed('gpsjam', items, { date: d });
    return;
  }
  throw new Error('gpsjam CSV not found for last 2 days');
}

// ── 10. news — GDELT 2.0 이벤트(15분) → 1° 장소별 집계 + 급증 탐지 ──
defFeed('news', 'data.gdeltproject.org', 900);
const NEWS_STATE = path.join(FEED_DIR, 'news_state.json');
// slots: { slotMs: { cell: {n, c(conflict), names:{label:cnt}, urls:[[url,mentions]]} } } — 24h 롤링
// hourly: { hourMs: { cell: count } } — 기준선용 시간별 집계(최대 14일, Influx gv_news 에도 기록)
let news = { slots: {}, hourly: {}, missing: [] };
try { news = { ...news, ...JSON.parse(fs.readFileSync(NEWS_STATE, 'utf8')) }; } catch { /* 첫 실행 */ }
const SLOT = 15 * MIN;
const slotUrl = (ms) => {
  const d = new Date(ms); const p = (n) => String(n).padStart(2, '0');
  return `https://data.gdeltproject.org/gdeltv2/${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}00.export.CSV.zip`;
};
// GDELT 지명은 UTF-8 로 오지만, 원본 단계에서 ASCII 로 못 옮긴 글자(ḥ·ṣ 등)가 '?' 로, 일부 변형 표기에 '*' 가 박혀 온다
// (실측 2026-12-06: "Doha, Ad Daw?ah, Qatar", "Elyakim, Ha?afon, Israel"). 디코딩 문제가 아니라 원본 손상이라
// 손상된 쉼표 구간(대개 주·도 이름)만 빼고 도시·나라를 남긴다 — "Aleppo, ?alab, Syria" → "Aleppo, Syria".
const ORG_NAMES = /^(hezbollah|hizbollah|hamas|taliban|houthis?|isis|isil|al[- ]qaeda|al[- ]shabaab|boko haram|wagner|idf|irgc|nato|un|united nations)$/i;
export function cleanPlaceName(name) {
  // GDELT 지오코더가 붙이는 "(general)" 꼬리·"(ET10)" 같은 행정코드 구간은 사람이 읽기 어렵다
  const segs = String(name || '').normalize('NFC').split(',').map((x) => x.replace(/\s*\(general\)\s*$/i, '').trim())
    .filter((x) => x && !/^\([A-Z0-9]{2,6}\)$/.test(x));
  // GDELT 지오코더가 단체 이름을 지명 구간으로 잘못 붙이는 경우(실측 "Hezbollah, Kerman, Iran")도 뺀다
  const ok = segs.filter((x) => !/[?*\uFFFD]/.test(x) && !ORG_NAMES.test(x));
  const out = (ok.length ? ok : segs.map((x) => x.replace(/[?*\uFFFD]/g, '').trim()).filter(Boolean))
    .filter((x, i, arr) => arr.indexOf(x) === i);
  return out.join(', ');
}
export function parseGdeltExport(csv) {
  const agg = {};
  for (const line of csv.split('\n')) {
    const r = line.split('\t'); if (r.length < 61) continue;
    const lat = Number(r[56]), lng = Number(r[57]);
    if (!r[56] || !validLatLng(lat, lng)) continue;
    const k = cell1(lat, lng);
    const a = agg[k] || (agg[k] = { n: 0, c: 0, names: {}, urls: [], roots: {}, actors: {} });
    a.n++;
    const root = parseInt(r[28], 10); if (root >= 14 && root <= 20) a.c++;
    // '무슨 일인지' 한 줄 요약 재료: 사건 유형(CAMEO 대분류)과 행위자 이름
    const rc = r[28]?.trim(); if (/^\d{2}$/.test(rc)) a.roots[rc] = (a.roots[rc] || 0) + 1;
    for (const an of [r[6], r[16]]) { const s = an?.trim(); if (s) a.actors[s] = (a.actors[s] || 0) + 1; }
    const nm = cleanPlaceName(r[52]); if (nm) a.names[nm] = (a.names[nm] || 0) + 1;
    const url = r[60]?.trim(), men = Number(r[31]) || 0;
    if (url && !a.urls.some((u) => u[0] === url)) { a.urls.push([url, men]); if (a.urls.length > 6) { a.urls.sort((x, y) => y[1] - x[1]); a.urls.length = 3; } }
  }
  for (const a of Object.values(agg)) {
    a.urls.sort((x, y) => y[1] - x[1]); a.urls.length = Math.min(a.urls.length, 3);
    a.names = Object.fromEntries(Object.entries(a.names).sort((x, y) => y[1] - x[1]).slice(0, 3));
    a.actors = Object.fromEntries(Object.entries(a.actors).sort((x, y) => y[1] - x[1]).slice(0, 6));
  }
  return agg;
}

// ── 보도 급증 한 줄 요약 — GDELT 사건 유형(CAMEO)과 행위자로 "누가·어떤 일" 을 만든다(LLM 없이 즉시) ──
// 둘을 '·' 로 잇기 때문에 각 이름은 '·' 없는 한 낱말로
const ROOT_KO = {
  '01': '성명', '02': '요청', '03': '협력 의사', '04': '회담', '05': '외교 협력',
  '06': '실질 협력', '07': '원조', '08': '양보', '09': '조사', '10': '요구', '11': '비난',
  '12': '거부', '13': '위협', '14': '시위', '15': '무력 과시', '16': '제재',
  '17': '체포', '18': '공격', '19': '교전', '20': '대량 폭력',
};
const ROLE_KO = {
  POLICE: '경찰', 'POLICE OFFICER': '경찰', OFFICER: '경찰', GOVERNMENT: '정부', MILITARY: '군', ARMY: '군',
  SOLDIER: '군인', TROOP: '군', 'SECURITY FORCE': '보안군', 'SECURITY FORCES': '보안군', PRESIDENT: '대통령',
  'PRIME MINISTER': '총리', MINISTER: '장관', PROTESTER: '시위대', PROTESTERS: '시위대', STUDENT: '학생',
  STUDENTS: '학생', OPPOSITION: '야권', REBEL: '반군', REBELS: '반군', MILITANT: '무장세력', MILITANTS: '무장세력',
  TERRORIST: '테러범', CIVILIAN: '민간인', COURT: '법원', JUDGE: '판사', PARLIAMENT: '의회', LAWMAKER: '의원',
  CONGRESS: '의회', SENATE: '상원', COMPANY: '기업', BUSINESS: '기업', JOURNALIST: '기자', PRISON: '교도소',
  PRISONER: '수감자', CRIMINAL: '범죄자', SUSPECT: '용의자', ATTACKER: '공격자', GUNMAN: '총격범',
  CHILDREN: '어린이', CHILD: '어린이', WOMEN: '여성', WOMAN: '여성', CITIZEN: '시민', RESIDENTS: '주민',
  RESIDENT: '주민', MAYOR: '시장', OFFICIAL: '관리', OFFICIALS: '관리', AUTHORITIES: '당국',
  FIREFIGHTER: '소방관', FIREFIGHTERS: '소방관', DOCTOR: '의사', HOSPITAL: '병원', TEACHER: '교사',
  WORKER: '노동자', WORKERS: '노동자', UNION: '노조', MIGRANT: '이주민', MIGRANTS: '이주민', REFUGEE: '난민',
  REFUGEES: '난민', VICTIM: '피해자', POLITICIAN: '정치인', ACTIVIST: '활동가', LEADER: '지도자',
  AIRLINE: '항공사', SCHOOL: '학교', UNIVERSITY: '대학', CHURCH: '교회', MOSQUE: '모스크', ISLAMIC: '이슬람',
  MUSLIM: '무슬림', ISLAMIST: '이슬람주의자', POPE: '교황', KING: '국왕', HAMAS: '하마스', HEZBOLLAH: '헤즈볼라',
  TALIBAN: '탈레반', HOUTHI: '후티', HOUTHIS: '후티', NATO: '나토', 'EUROPEAN UNION': '유럽연합',
  'UNITED NATIONS': '유엔', 'THE US': '미국', AMERICAN: '미국', BRITAIN: '영국', BRITISH: '영국', UK: '영국',
  KOREA: '한국', RUSSIAN: '러시아', UKRAINIAN: '우크라이나', CHINESE: '중국', ISRAELI: '이스라엘',
  PALESTINIAN: '팔레스타인', IRANIAN: '이란', 'CZECH REPUBLIC': '체코',
};
// 한 줄 요약에 쓸모없는 행위자(출처 매체 종류 등)
const ACTOR_NOISE = new Set(['BLOG', 'ONLINE', 'INTERNET', 'WEBSITE', 'MEDIA', 'NEWSPAPER', 'COMPANY']);
// 나라 이름(영문 대문자) → 한국어. Node ICU 의 지역 이름표를 그대로 쓴다
const COUNTRY_KO = (() => {
  const m = new Map();
  try {
    const en = new Intl.DisplayNames(['en'], { type: 'region' }), ko = new Intl.DisplayNames(['ko'], { type: 'region' });
    for (let i = 65; i < 91; i++) for (let j = 65; j < 91; j++) {
      const c = String.fromCharCode(i, j); let e, k;
      try { e = en.of(c); k = ko.of(c); } catch { continue; }
      if (e && k && e !== c && k !== c) m.set(e.toUpperCase(), k);
    }
  } catch { /* ICU 없음 — 영문 그대로 */ }
  return m;
})();
function actorKo(name) {
  const u = name.toUpperCase();
  return ROLE_KO[u] || COUNTRY_KO.get(u) || name.toLowerCase().replace(/\b\p{L}/gu, (ch) => ch.toUpperCase());
}
/** roots·actors 집계 → "소방관·경찰 — 교전 관련 보도". 재료가 없으면 null */
export function newsTopic(roots, actors, place = '') {
  const total = Object.values(roots || {}).reduce((s, v) => s + v, 0);
  if (!total) return null;
  // 분쟁성 유형(13~20)은 덜 흔해도 '무슨 일'의 핵심이라 15% 이상이면 앞에 둔다
  const isHot = (rc) => Number(rc) >= 13;
  const picked = Object.entries(roots)
    .filter(([rc, v]) => ROOT_KO[rc] && v / total >= (isHot(rc) ? 0.15 : 0.2))
    .sort((a, b) => (isHot(b[0]) - isHot(a[0])) || b[1] - a[1])
    .slice(0, 2).map(([rc]) => ROOT_KO[rc]);
  if (!picked.length) {
    const top = Object.entries(roots).sort((a, b) => b[1] - a[1])[0];
    if (top && ROOT_KO[top[0]]) picked.push(ROOT_KO[top[0]]);
  }
  // 행위자: 잡음 제외, 제목(장소)에 이미 있는 이름은 다른 행위자가 있으면 뒤로
  const placeU = String(place).toUpperCase();
  const names = [];
  for (const [an] of Object.entries(actors || {}).sort((a, b) => b[1] - a[1])) {
    const u = an.toUpperCase();
    if (ACTOR_NOISE.has(u)) continue;
    const ko = actorKo(an);
    if (!names.some((x) => x.ko === ko)) names.push({ ko, inPlace: placeU.includes(u) });
  }
  names.sort((a, b) => a.inPlace - b.inPlace);
  const who = names.slice(0, 2).map((x) => x.ko).join('·');
  const what = picked.join('·');
  return who ? `${who} — ${what} 관련 보도` : `${what} 관련 보도`;
}
async function fetchSlot(ms) {
  const r = await fetchRaw(slotUrl(ms), { timeout: 60_000 });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const files = unzipSync(new Uint8Array(await r.arrayBuffer()));
  const name = Object.keys(files)[0];
  return parseGdeltExport(strFromU8(files[name]));
}
async function pollNews() {
  const lu = await (await fetchRaw('https://data.gdeltproject.org/gdeltv2/lastupdate.txt')).text();
  const m = lu.match(/(\d{14})\.export\.CSV\.zip/);
  if (!m) throw new Error('lastupdate.txt parse failed');
  const s = m[1];
  const latest = Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12));
  const keep = latest - 24 * HOUR;
  for (const k of Object.keys(news.slots)) if (+k <= keep) delete news.slots[k];
  news.missing = (news.missing || []).filter((k) => k > keep);
  // 최신부터 거꾸로 24h 채움(첫 실행 백필 포함) — 최근 2h 가 먼저 채워지도록, 순차 1개씩
  const todo = [];
  for (let t = latest; t > keep; t -= SLOT) {
    const s = news.slots[t];
    // 최근 2h 슬롯이 유형·행위자 집계 전(옛 형식)이면 한 번 다시 받는다 — 한 줄 요약(topic)이 배포 직후부터 나오도록
    const old = s && t > latest - 2 * HOUR && Object.values(s).length > 0 && !Object.values(s)[0].roots;
    if ((!s || old) && !news.missing.includes(t)) todo.push(t);
  }
  let fetched = 0, errs = 0;
  for (const t of todo) {
    try {
      const agg = await fetchSlot(t);
      if (agg) news.slots[t] = agg; else news.missing.push(t);
      fetched++;
    } catch (e) { errs++; if (errs >= 3) break; }
    if (fetched % 8 === 0) { rollHourly(latest); buildNews(latest); saveNewsState(); }
    if (todo.length > 1) await new Promise((r) => setTimeout(r, 1500));
  }
  rollHourly(latest);
  buildNews(latest);
  saveNewsState();
  if (errs && !fetched) throw new Error(`GDELT export fetch failed (${errs} errors)`);
}
function saveNewsState() {
  const body = JSON.stringify(news);
  fs.promises.writeFile(NEWS_STATE + '.tmp', body).then(() => fs.promises.rename(NEWS_STATE + '.tmp', NEWS_STATE)).catch((e) => log('news state', e.message));
}
// 완결된 시간(4개 슬롯 모두 있거나 누락 확정)을 hourly 로 굳히고 Influx gv_news 에 기록
function rollHourly(latest) {
  const lines = [];
  const firstSlot = Math.min(...Object.keys(news.slots).map(Number));
  for (let h = Math.floor(firstSlot / HOUR) * HOUR; h + HOUR <= latest + SLOT; h += HOUR) {
    if (news.hourly[h]) continue;
    const slots = [0, 1, 2, 3].map((i) => h + i * SLOT);
    if (!slots.every((t) => news.slots[t] || news.missing.includes(t))) continue;
    const counts = {};
    for (const t of slots) for (const [k, a] of Object.entries(news.slots[t] || {})) counts[k] = (counts[k] || 0) + a.n;
    news.hourly[h] = counts;
    for (const [k, n] of Object.entries(counts)) lines.push(`gv_news,cell=${k} count=${n.toFixed(1)} ${h / 1000}`);
  }
  const cut = latest - 14 * 24 * HOUR;
  for (const k of Object.keys(news.hourly)) if (+k < cut) delete news.hourly[k];
  if (lines.length) influxWrite(lines).catch((e) => log('influx gv_news', e.message));
}
// 급증 판정: count2h = 최근 2h(8슬롯) 이벤트 수.
// baseline2h = 그 장소의 시간별 이력 평균 × 2 (이력 ≥ 72h 일 때). 이력이 3일 미만이면 장소 자체 평균(가용 시간)과
// 장소 간 중앙값(cross-place median of count2h) 중 큰 값을 쓴다 — 중앙값 단독은 대도시를 모두 급증으로 만들기 때문.
// ratio = count2h / max(baseline2h, 1), spike = ratio ≥ 3 && count2h ≥ 10.
function buildNews(latest) {
  const winStart = latest - 2 * HOUR + SLOT; // 최신 슬롯 포함 8개
  const cur = {};
  const labels = {};
  for (const [t, cells] of Object.entries(news.slots)) {
    for (const [k, a] of Object.entries(cells)) {
      const L = labels[k] || (labels[k] = {});
      for (const [nm, c] of Object.entries(a.names)) L[nm] = (L[nm] || 0) + c;
      if (+t < winStart) continue;
      const x = cur[k] || (cur[k] = { n: 0, c: 0, urls: [], roots: {}, actors: {} });
      x.n += a.n; x.c += a.c; x.urls.push(...a.urls);
      for (const [rc, v] of Object.entries(a.roots || {})) x.roots[rc] = (x.roots[rc] || 0) + v;
      for (const [an, v] of Object.entries(a.actors || {})) x.actors[an] = (x.actors[an] || 0) + v;
    }
  }
  const hours = Object.keys(news.hourly).map(Number).filter((h) => h < winStart);
  const spanH = hours.length;
  const sums = {};
  for (const h of hours) for (const [k, n] of Object.entries(news.hourly[h])) sums[k] = (sums[k] || 0) + n;
  const counts = Object.values(cur).map((x) => x.n).sort((a, b) => a - b);
  const median = counts.length ? counts[Math.floor(counts.length / 2)] : 0;
  const items = [];
  for (const [k, x] of Object.entries(cur)) {
    if (x.n < 3) continue;
    const own = spanH ? (2 * (sums[k] || 0)) / spanH : 0;
    const baseline = spanH >= 72 ? own : Math.max(own, median);
    const ratio = x.n / Math.max(baseline, 1);
    const [lat, lng] = k.split('_').map(Number);
    const urls = x.urls.sort((a, b) => b[1] - a[1]).map((u) => u[0]).filter((u, i, arr) => arr.indexOf(u) === i).slice(0, 3);
    // 이미 저장된 슬롯(news_state.json)에는 정리 전 이름이 남아 있어 출력 직전에도 한 번 더 정리한다
    const label = cleanPlaceName(Object.entries(labels[k] || {}).sort((a, b) => b[1] - a[1])[0]?.[0] || '') || k;
    // 기준선 이력이 6시간 미만(첫 백필 중)이면 비교가 무의미하므로 spike 판정 보류
    items.push({ place: label, lat, lng, cell: k, count2h: x.n, baseline2h: +baseline.toFixed(2), ratio: +ratio.toFixed(2), conflict: +(x.c / x.n).toFixed(3), topUrls: urls, topic: newsTopic(x.roots, x.actors, label), spike: spanH >= 6 && ratio >= 3 && x.n >= 10 });
  }
  items.sort((a, b) => b.ratio - a.ratio);
  setFeed('news', items.slice(0, 600), { latestSlot: latest, slots: Object.keys(news.slots).length, historyHours: spanH, baselineMode: spanH >= 72 ? 'history' : spanH >= 6 ? 'own-or-median' : 'warming-up', median2h: median });
}

// ── InfluxDB (clio_influx) 쓰기/쿼리 ──
const INFLUX = { url: process.env.INFLUX_URL, org: process.env.INFLUX_ORG || 'anima', bucket: process.env.INFLUX_BUCKET || 'geovision', token: process.env.INFLUX_TOKEN };
export const influxStatus = { lastWriteAt: 0, lastError: null, writes: 0 };
export async function influxWrite(lines) {
  if (!INFLUX.url || !INFLUX.token) throw new Error('influx not configured');
  for (let i = 0; i < lines.length; i += 5000) {
    const r = await fetch(`${INFLUX.url}/api/v2/write?org=${encodeURIComponent(INFLUX.org)}&bucket=${encodeURIComponent(INFLUX.bucket)}&precision=s`, {
      method: 'POST', headers: { Authorization: `Token ${INFLUX.token}`, 'Content-Type': 'text/plain; charset=utf-8' },
      body: lines.slice(i, i + 5000).join('\n'), signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) { influxStatus.lastError = `HTTP ${r.status} ${(await r.text()).slice(0, 200)}`; throw new Error(influxStatus.lastError); }
  }
  influxStatus.lastWriteAt = Date.now(); influxStatus.writes += lines.length; influxStatus.lastError = null;
}
// Flux 쿼리 → 행 배열(annotated CSV 의 단일/다중 테이블을 평탄화)
export async function influxQuery(flux) {
  if (!INFLUX.url || !INFLUX.token) throw new Error('influx not configured');
  const r = await fetch(`${INFLUX.url}/api/v2/query?org=${encodeURIComponent(INFLUX.org)}`, {
    method: 'POST', headers: { Authorization: `Token ${INFLUX.token}`, 'Content-Type': 'application/vnd.flux', Accept: 'application/csv' },
    body: flux, signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`influx query HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  const rows = []; let header = null;
  for (const line of (await r.text()).split(/\r?\n/)) {
    if (!line.trim()) { header = null; continue; }
    const cols = line.split(',');
    if (!header) { header = cols; continue; }
    const o = {}; header.forEach((h, i) => { if (h) o[h] = cols[i]; }); rows.push(o);
  }
  return rows;
}
export const INFLUX_BUCKET = INFLUX.bucket;

// 10분마다 gv_cell(5° 격자별 ships/flights/mil) + gv_feed(피드별 count/ok)
const f1 = (n) => (Number(n) || 0).toFixed(1);
async function writeMetrics() {
  const ts = Math.floor(Date.now() / 1000);
  const cells = {};
  const add = (name, list) => { for (const x of list) { const k = cell5(x.lat, x.lng); (cells[k] || (cells[k] = { ships: 0, flights: 0, mil: 0 }))[name]++; } };
  add('ships', feeds.ships.items); add('flights', feeds.flights.items); add('mil', feeds.mil.items);
  const lines = Object.entries(cells).map(([k, c]) => `gv_cell,cell=${k} ships=${f1(c.ships)},flights=${f1(c.flights)},mil=${f1(c.mil)} ${ts}`);
  for (const f of Object.values(feeds)) lines.push(`gv_feed,feed=${f.name} count=${f1(f.items.length)},ok=${f.ok ? '1.0' : '0.0'} ${ts}`);
  await influxWrite(lines);
}

export function feedStatus() {
  const out = {};
  for (const f of Object.values(feeds)) {
    out[f.name] = { ok: f.ok, updatedAt: f.updatedAt, count: f.items.length, source: f.source, intervalSec: f.intervalSec, status: f.status || (f.ok ? 'ok' : 'error') };
    if (f.error) out[f.name].error = f.error;
    if (f.message) out[f.name].message = f.message;
    if (f.parts) out[f.name].parts = f.parts;
  }
  return out;
}

export function startFeeds() {
  schedule('quakes', pollQuakes, 5 * MIN, 1000);
  schedule('gdacs', pollGdacs, 10 * MIN, 3000);
  schedule('outages', pollOutages, 10 * MIN, 5000);
  schedule('mil', pollMil, 2 * MIN, 7000);
  schedule('emergency', pollEmergency, 2 * MIN, 50_000); // mil 과 엇갈리게
  schedule('tle', pollTle, 24 * HOUR, 9000);
  schedule('gpsjam', pollGpsjam, 6 * HOUR, 11_000);
  schedule('news', pollNews, 15 * MIN, 13_000);
  schedule('flights', pollFlights, 20 * MIN, 15_000);
  startAis();
  setInterval(snapshotShips, 30_000).unref();
  setTimeout(snapshotShips, 20_000).unref();
  setInterval(() => writeMetrics().catch((e) => log('influx gv_cell', e.message)), 10 * MIN).unref();
  setTimeout(() => writeMetrics().catch((e) => log('influx gv_cell', e.message)), 4 * MIN).unref();
  log('collectors started; state dir', FEED_DIR);
}
export const aisStats = ais;
