// 외부 공개 CCTV DB (2026-12-12)
// 정부·도로청이 공개 API 로 내놓은 카메라를 모아 /state/extcams.json 에 저장하고,
// 지도가 보고 있는 범위(bbox) 안의 카메라만 돌려준다 — 전부 보내면 수만 개라 폰이 버틴다.
// 영상 대신 몇 분마다 바뀌는 사진이 대부분(TfL 은 10초 영상 조각도 있음).
// 출처 목록에 Insecam 같은 '보안 설정 안 된 개인 카메라 모음'은 넣지 않는다(사생활·무단 접근).
import fs from 'node:fs';
import path from 'node:path';

const STATE_DIR = path.dirname(process.env.CCTV_STATE || '/state/cctv_status.json');
const DB_FILE = path.join(STATE_DIR, 'extcams.json');
const REFRESH_MS = 12 * 3600_000;
const UA = 'GeoVision/1.0 (personal map viewer)';

let db = { updatedAt: 0, sources: {}, cams: [] };
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { /* 첫 실행 */ }

async function getJson(url, opts = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip', ...(opts.headers || {}) }, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`${url} HTTP ${r.status}`);
  return opts.text ? r.text() : r.json();
}
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const ok = (lat, lng) => lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

// 각 수집기는 { id, name, city, country, lat, lng, imageUrl?, videoUrl?, pageUrl?, src } 배열을 돌려준다
const COLLECTORS = {
  // 런던 교통국 JamCams — 약 900대, 사진 + 10초 영상 조각, 키 불필요
  async tfl() {
    const d = await getJson('https://api.tfl.gov.uk/Place/Type/JamCam');
    return d.map((x) => {
      const p = Object.fromEntries((x.additionalProperties || []).map((a) => [a.key, a.value]));
      if (p.available === 'false') return null;
      return { id: `tfl-${x.id.replace('JamCams_', '')}`, name: x.commonName, city: 'London', country: 'GB', lat: num(x.lat), lng: num(x.lon), imageUrl: p.imageUrl, videoUrl: p.videoUrl, src: 'tfl' };
    });
  },
  // 싱가포르 LTA — 사진 주소가 1분마다 바뀌므로 /api/cctv/img 가 최신 주소로 넘겨준다
  async sg() {
    const d = await getJson('https://api.data.gov.sg/v1/transport/traffic-images');
    return (d.items?.[0]?.cameras || []).map((c) => ({ id: `sg-${c.camera_id}`, name: `Singapore Traffic ${c.camera_id}`, city: 'Singapore', country: 'SG', lat: num(c.location?.latitude), lng: num(c.location?.longitude), imageUrl: `@sg:${c.camera_id}`, src: 'sg' }));
  },
  // 홍콩 운수서 — CSV(UTF-16)
  async hk() {
    const r = await fetch('https://static.data.gov.hk/td/traffic-snapshot-images/code/Traffic_Camera_Locations_En.csv', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) });
    const text = new TextDecoder('utf-16le').decode(await r.arrayBuffer()).replace(/^﻿/, '');
    return text.split(/\r?\n/).slice(1).map((line) => {
      const [key, , district, desc, , , lat, lng, url] = line.split('\t');
      if (!key || !url) return null;
      return { id: `hk-${key}`, name: desc.replace(/\s*\[[^\]]*\]$/, ''), city: `Hong Kong ${district}`, country: 'HK', lat: num(lat), lng: num(lng), imageUrl: url.trim(), src: 'hk' };
    });
  },
  // 핀란드 Digitraffic 도로 날씨 카메라 — 역마다 방향(preset) 여러 개
  async fi() {
    const d = await getJson('https://tie.digitraffic.fi/api/weathercam/v1/stations');
    const out = [];
    for (const f of d.features || []) {
      const [lng, lat] = f.geometry?.coordinates || [];
      const presets = (f.properties?.presets || []).filter((p) => p.inCollection);
      if (!presets.length) continue;
      out.push({ id: `fi-${f.id}`, name: f.properties.name.replace(/_/g, ' '), city: 'Finland', country: 'FI', lat: num(lat), lng: num(lng), imageUrl: `https://weathercam.digitraffic.fi/${presets[0].id}.jpg`, src: 'fi' });
    }
    return out;
  },
  // 미국 캘리포니아 교통국(Caltrans) — 12개 지구
  async caltrans() {
    const out = [];
    for (let d = 1; d <= 12; d++) {
      const dd = String(d).padStart(2, '0');
      try {
        const j = await getJson(`https://cwwp2.dot.ca.gov/data/d${d}/cctv/cctvStatusD${dd}.json`);
        for (const x of j.data || []) {
          const c = x.cctv; if (c.inService !== 'true') continue;
          const img = c.imageData?.static?.currentImageURL; if (!img) continue;
          out.push({ id: `ct-${d}-${c.index}`, name: c.location.locationName, city: c.location.nearbyPlace || c.location.county, country: 'US', lat: num(c.location.latitude), lng: num(c.location.longitude), imageUrl: img, src: 'caltrans' });
        }
      } catch (e) { console.warn('[extcams] caltrans d' + d, e.message); }
    }
    return out;
  },
  // EarthCam — 영상은 광고·토큰으로 막혀 있어(외부 재생 시 404) 몇 분마다 바뀌는 정지화면 + 원본 페이지 링크로 넣는다
  async earthcam() {
    const d = await getJson('https://www.earthcam.com/api/mapsearch/get_locations_network.php?r=ecn&a=fetch', { headers: { Referer: 'https://www.earthcam.com/network/' } });
    return (d.data?.[0]?.places || []).map((x) => ({
      id: `ec-${x.id}`, name: x.name.replace(/\s*Cam$/, ''), city: x.city || x.location, country: x.country, lat: num(x.posn?.[0]), lng: num(x.posn?.[1]),
      imageUrl: x.image, pageUrl: x.url, src: 'earthcam',
    }));
  },
};

let running = false;
export async function refreshExtCams() {
  if (running) return; running = true;
  const sources = { ...db.sources };
  const byId = new Map(db.cams.map((c) => [c.id, c]));
  for (const [name, fn] of Object.entries(COLLECTORS)) {
    try {
      const list = (await fn()).filter((c) => c && ok(c.lat, c.lng));
      // 이 출처의 옛 항목을 지우고 새로 넣는다 — 실패한 출처는 지난번 것을 그대로 둔다
      for (const [id, c] of byId) if (c.src === name) byId.delete(id);
      for (const c of list) byId.set(c.id, c);
      sources[name] = { count: list.length, at: Date.now() };
    } catch (e) {
      sources[name] = { ...(sources[name] || {}), error: e.message, errorAt: Date.now() };
      console.warn('[extcams]', name, e.message);
    }
  }
  db = { updatedAt: Date.now(), sources, cams: [...byId.values()] };
  try {
    await fs.promises.writeFile(DB_FILE + '.tmp', JSON.stringify(db));
    await fs.promises.rename(DB_FILE + '.tmp', DB_FILE);
  } catch (e) { console.error('[extcams] 저장 실패', e.message); }
  console.log(`[extcams] ${db.cams.length}대`, JSON.stringify(Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, v.count]))));
  running = false;
}

export function startExtCams() {
  // 재부팅 뒤에도 파일이 남아 있으니 12시간 안 지났으면 바로 쓰고, 지났으면 새로 받는다
  const age = Date.now() - (db.updatedAt || 0);
  setTimeout(refreshExtCams, age > REFRESH_MS ? 5_000 : REFRESH_MS - age);
  setInterval(refreshExtCams, REFRESH_MS);
}

// 싱가포르 최신 사진 주소 — 1분 캐시
let sgCache = { at: 0, map: {} };
async function sgImage(id) {
  if (Date.now() - sgCache.at > 60_000) {
    const d = await getJson('https://api.data.gov.sg/v1/transport/traffic-images');
    sgCache = { at: Date.now(), map: Object.fromEntries((d.items?.[0]?.cameras || []).map((c) => [c.camera_id, c.image])) };
  }
  return sgCache.map[id];
}

export async function extCamsRoute(req, res, url, p, json) {
  if (p === '/api/cctv/extra') {
    const [w, s, e, n] = (url.searchParams.get('bbox') || '').split(',').map(Number);
    const limit = Math.min(Number(url.searchParams.get('limit') || 800), 2000);
    if (![w, s, e, n].every(Number.isFinite)) return json(res, 200, { updatedAt: db.updatedAt, sources: db.sources, total: db.cams.length }), true;
    const inLng = w <= e ? (x) => x >= w && x <= e : (x) => x >= w || x <= e; // 날짜변경선 넘는 범위
    const items = [];
    for (const c of db.cams) {
      if (c.lat >= s && c.lat <= n && inLng(c.lng)) { items.push(c); if (items.length >= limit) break; }
    }
    json(res, 200, { updatedAt: db.updatedAt, total: db.cams.length, items }, { 'Cache-Control': 'max-age=300' });
    return true;
  }
  if (p === '/api/cctv/img') {
    const id = url.searchParams.get('sg') || '';
    try {
      const u = /^\d+$/.test(id) ? await sgImage(id) : null;
      if (!u) return json(res, 404, { error: 'no image' }), true;
      res.writeHead(302, { Location: u, 'Cache-Control': 'no-cache' }); res.end();
    } catch (e) { json(res, 502, { error: e.message }); }
    return true;
  }
  return false;
}
