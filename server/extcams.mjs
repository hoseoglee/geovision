// 외부 공개 CCTV DB (2026-12-12)
// 정부·도로청이 공개 API 로 내놓은 카메라를 모아 /state/extcams.json 에 저장하고,
// 지도가 보고 있는 범위(bbox) 안의 카메라만 돌려준다 — 전부 보내면 수만 개라 폰이 버틴다.
// 영상 대신 몇 분마다 바뀌는 사진이 대부분(TfL 은 10초 영상 조각도 있음).
// 출처 목록에 Insecam 같은 '보안 설정 안 된 개인 카메라 모음'은 넣지 않는다(사생활·무단 접근).
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { markSeen, addedAt, isNew, NEW_SEC } from './firstSeen.mjs';

// max 는 IPv6 경로가 없어 Node 가 v6 → v4 로 넘어가는데, 기본 대기 250ms 안에 먼 나라(노르웨이 등) 서버 연결이
// 안 끝나면 v4 시도까지 끊어 ETIMEDOUT 이 난다(curl 은 됨). 넘어가는 대기를 늘린다 — 프로세스 전체에 적용되나 연결 성공에만 관여.
net.setDefaultAutoSelectFamilyAttemptTimeout(2000);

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
export const COLLECTORS = {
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
  // 노르웨이 도로청(Statens vegvesen) — vegvesen.no/trafikk 지도가 쓰는 공개 API. 키 없음, X-System-ID 는 호출자 이름표라 우리 이름을 쓴다.
  // (옛 webkamera.atlas 앱은 폐쇄, DATEX 는 가입 필요 401) 영상은 HLS(m3u8)라 mp4 재생기에 안 맞아 정지화면만.
  async no() {
    const d = await getJson('https://road-weather-and-view.atlas.vegvesen.no/weather-information/measurement-sites', {
      headers: { 'X-System-ID': 'geovision', Accept: 'application/vnd.svv.v1+json; charset=utf-8' },
    });
    const out = [];
    for (const s of d.measurementSites || []) {
      const [lng, lat] = s.location?.geometry?.coordinates || [];
      const cams = (s.cameras || []).filter((c) => c.status === 'OK' && c.stillImageUrl);
      cams.forEach((c, i) => out.push({
        id: `no-${c.id}`, name: c.orientationDescription ? `${s.name} → ${c.orientationDescription}` : s.name,
        city: s.location?.county?.name || 'Norway', country: 'NO',
        // 한 측정소의 방향별 카메라가 한 점에 겹치지 않게 살짝 벌린다(약 20m)
        lat: num(lat) === null ? null : num(lat) + i * 0.0002, lng: num(lng),
        imageUrl: c.stillImageUrl, pageUrl: `https://www.vegvesen.no/trafikk/vaerveikamera/${s.id}`, src: 'no',
      }));
    }
    return out;
  },
  // 뉴욕주 교통국 511NY — 511ny.org 지도가 쓰는 공개 목록(키 없음).
  // NYC DOT 카메라(nyctmc.org, 약 1,000대)는 이 서버에서 연결이 안 돼(시간 초과) 뺀다.
  // NYSDOT 고속도로 카메라 대부분은 HLS 영상뿐이고 미리보기 사진이 며칠 묵어 있어 뺀다 → 살아 있는 정지화면만.
  async ny511() { return cars('https://api-511x-nysdot.carsprogram.org/cameras', 'ny511', 'https://511ny.org', 'New York'); },
  // 미네소타 교통국 511MN — 같은 플랫폼, 영상 카메라도 몇 분마다 새 미리보기 사진이 있어 대부분 들어간다
  async mn511() { return cars('https://api-511x-mn.carsprogram.org/cameras', 'mn511', 'https://511mn.org', 'Minnesota'); },
  // 캐나다 브리티시컬럼비아 DriveBC — 공개 JSON, 약 15분마다 새 사진
  async drivebc() {
    const d = await getJson('https://www.drivebc.ca/api/webcams/');
    return d.filter((x) => x.is_on && x.should_appear !== false).map((x) => ({
      id: `bc-${x.id}`, name: x.name_override || x.name, city: x.region_name ? `${x.region_name} BC` : 'British Columbia', country: 'CA',
      lat: num(x.location?.coordinates?.[1]), lng: num(x.location?.coordinates?.[0]),
      imageUrl: `https://www.drivebc.ca/images/${x.id}.jpg`, pageUrl: `https://www.drivebc.ca/cameras/${x.id}`, src: 'drivebc',
    }));
  },
  // IBI 511 플랫폼(캐나다 온타리오·앨버타, 미국 여러 주) — 사이트 '카메라 목록' 화면이 쓰는 공개 목록(키 없음, 100개씩)
  async on511() { return ibi511('511on.ca', 'on511', 'CA'); },
  async ab511() { return ibi511('511.alberta.ca', 'ab511', 'CA'); },
  async ga511() { return ibi511('511ga.org', 'ga511', 'US'); },
  async az511() { return ibi511('az511.gov', 'az511', 'US'); },
  async ct511() { return ibi511('ctroads.org', 'ct511', 'US'); },
  async id511() { return ibi511('511.idaho.gov', 'id511', 'US'); },
  async pa511() { return ibi511('511pa.com', 'pa511', 'US'); },
  // SkylineWebcams 전체(켜진 카메라 약 2,600대) — 좌표는 사이트가 안 줘서 scripts/skyline-catalog.py 가
  // 도시 이름을 지오코딩해 /state/skyline_cams.json 으로 만들어 둔다. 여기서는 그 파일만 읽는다(지오코딩 안 함).
  // 영상은 사이트가 외부 재생을 막으므로(copyright_violation) 정지화면 + 원본 링크만. id 는 랜드마크 목록과 같은 sk-<번호>.
  // EarthCam 지도 검색의 '색인 카메라'(제3자 웹캠 수천 대) — scripts/earthcam-catalog.py 가 칸을 나눠 받고 죽은 링크를 걸러
  // /state/earthcam_dir.json 으로 만들어 둔다. 썸네일은 색인 당시 옛 사진이라 안 쓴다 → 유튜브는 재생, 나머지는 원본 링크만.
  async earthcamdir() {
    const d = JSON.parse(await fs.promises.readFile(path.join(STATE_DIR, 'earthcam_dir.json'), 'utf8'));
    // 출처는 실제 영상이 있는 원본 사이트 이름으로 보여 준다(예: 'steyr.at · EarthCam 색인')
    const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
    return (d.cams || []).map((c) => ({ ...c, provider: `${c.embedUrl ? 'YouTube' : host(c.pageUrl) || 'EarthCam'} · EarthCam 색인` }));
  },
  // 전 세계 YouTube 라이브 카메라 — scripts/livecams.py 가 '지금 방송 중 + 외부 재생 허용'을 확인하고 지도 검색으로 위치를 찾아
  // /state/live_cams.json 으로 만든다(6시간마다 재점검). 끝난 방송은 그 파일에서 빠지므로 여기서는 읽기만 한다.
  async livecams() { return liveFromFile(); },
  // Windy Webcams(전 세계 약 6.7만 대, 대부분 관광·산·해변 웹캠) — 무료 키는 한 번에 50개·offset 1000 까지라 지도를 4등분해 가며 모두 받는다.
  // 분당 300회 제한 → 0.25초 간격, 전체 약 2,000회(10분). 목록은 천천히 바뀌므로 7일에 한 번만 새로 받고 나머지는 /state/windy_cams.json.
  // 재생은 Windy 공식 플레이어(오늘 하루 타임랩스, iframe 허용) — 지도 안에서 바로 본다.
  async windy() {
    const file = path.join(STATE_DIR, 'windy_cams.json');
    try { const c = JSON.parse(await fs.promises.readFile(file, 'utf8')); if (Date.now() - c.at < 7 * 86400_000 && c.cams?.length) return c.cams; } catch { /* 처음 */ }
    const key = process.env.VITE_WINDY_KEY || process.env.WINDY_KEY;
    if (!key) throw new Error('no windy key');
    const out = new Map();
    let calls = 0;
    const get = async (bbox, offset) => {
      await new Promise((r) => setTimeout(r, 250)); calls++;
      const u = `https://api.windy.com/webcams/api/v3/webcams?limit=50&offset=${offset}&bbox=${bbox.join(',')}&include=location,images,player,urls`;
      for (let i = 0; ; i++) {
        const r = await fetch(u, { headers: { 'x-windy-api-key': key }, signal: AbortSignal.timeout(30_000) });
        if (r.status === 429 && i < 3) { await new Promise((ok) => setTimeout(ok, 30_000)); continue; }
        if (!r.ok) throw new Error(`windy HTTP ${r.status}`);
        return r.json();
      }
    };
    const take = (w) => {
      const L = w.location || {};
      if (w.status !== 'active') return;
      out.set(w.webcamId, { id: `windy-${w.webcamId}`, name: w.title, city: L.city || L.region || '', country: L.country_code || L.country || '',
        lat: num(L.latitude), lng: num(L.longitude), embedUrl: w.player?.day || '', thumbnailUrl: w.images?.current?.preview || '', pageUrl: w.urls?.detail, src: 'windy' });
    };
    // bbox = [북, 동, 남, 서]
    const walk = async (n, e, s, w, depth = 0) => {
      const first = await get([n, e, s, w], 0);
      const total = first.total || 0;
      (first.webcams || []).forEach(take);
      if (total <= 50) return;
      if (total <= 1000 || depth >= 12) {
        for (let off = 50; off < Math.min(total, 1000); off += 50) (await get([n, e, s, w], off)).webcams?.forEach(take);
        return;
      }
      const mn = (n + s) / 2, me = (e + w) / 2;
      await walk(n, me, mn, w, depth + 1); await walk(n, e, mn, me, depth + 1);
      await walk(mn, me, s, w, depth + 1); await walk(mn, e, s, me, depth + 1);
    };
    for (const [w, e] of [[-180, -90], [-90, 0], [0, 90], [90, 180]]) await walk(90, e, -90, w);
    const cams = [...out.values()];
    console.log(`[extcams] windy ${cams.length}대 (요청 ${calls}회)`);
    await fs.promises.writeFile(file, JSON.stringify({ at: Date.now(), cams }));
    return cams;
  },
  async skyline() {
    const d = JSON.parse(await fs.promises.readFile(path.join(STATE_DIR, 'skyline_cams.json'), 'utf8'));
    return (d.cams || []).map(({ geo, ...c }) => c);
  },
};

// 지역별 수집기 묶음(2026-12-13 3배 확대) — 각국 도로청·관광 웹캠 공개 목록. 파일이 없거나 깨져도 나머지는 돈다.
// 각 모듈은 COLLECTORS(이름 → 함수)와 선택적으로 PROVIDERS(이름 → 화면에 보일 출처 이름)를 내보낸다.
export const PROVIDERS = { windy: 'Windy Webcams' };
let resolveAsiaImage = null;
for (const f of ['extcams-americas.mjs', 'extcams-europe.mjs', 'extcams-asia.mjs']) {
  try {
    const m = await import(`./${f}`);
    for (const [k, fn] of Object.entries(m.COLLECTORS || {})) if (!COLLECTORS[k]) COLLECTORS[k] = fn;
    Object.assign(PROVIDERS, m.PROVIDERS || {});
    if (m.resolveAsiaImage) resolveAsiaImage = m.resolveAsiaImage;
  } catch (e) { if (e.code !== 'ERR_MODULE_NOT_FOUND') console.warn('[extcams] 모듈', f, e.message); }
}

const LIVE_FILE = path.join(STATE_DIR, 'live_cams.json');
const LIVE_KIND = { city_music: '도시 전경(음악)', traffic: '교통', city: '도시', street: '거리', beach: '해변', harbor: '항구', ski: '스키장',
  mountain: '산', wildlife: '야생동물', nest: '둥지', airport: '공항', railway: '철도', river: '강', lake: '호수', landmark: '명소',
  volcano: '화산', weather: '날씨', construction: '공사장' };
async function liveFromFile() {
  const d = JSON.parse(await fs.promises.readFile(LIVE_FILE, 'utf8'));
  return (d.cams || []).map((c) => ({
    id: c.id, name: c.name, city: c.city, country: c.country, lat: c.lat, lng: c.lng, embedUrl: c.embedUrl, hlsUrl: c.hlsUrl, pageUrl: c.pageUrl,
    // hlsUrl = 주 교통국 공개 실시간 영상(511NY·511MN) — 같은 카메라의 정지화면 판(dupOf)은 범위 조회에서 뺀다
    provider: c.hlsUrl ? c.provider : ['YouTube 라이브', LIVE_KIND[c.kind], c.channel].filter(Boolean).join(' · '), src: 'livecams',
    kind: c.kind, precision: c.precision, checkedAt: c.checkedAt, live: true, dupOf: c.dupOf,
  }));
}
// 라이브 목록은 재점검(6시간)마다 바뀐다 → 12시간 전체 갱신을 기다리지 않고 파일이 바뀌면 그 출처만 바로 갈아 끼운다
let liveMtime = 0, liveCheckAt = 0;
async function syncLive() {
  if (Date.now() - liveCheckAt < 60_000 || running) return;
  liveCheckAt = Date.now();
  try {
    const m = (await fs.promises.stat(LIVE_FILE)).mtimeMs;
    if (m === liveMtime) return;
    const list = (await liveFromFile()).filter((c) => ok(c.lat, c.lng));
    liveMtime = m;
    db = { ...db, cams: [...db.cams.filter((c) => c.src !== 'livecams'), ...list], sources: { ...db.sources, livecams: { count: list.length, at: Date.now() } } };
    markSeen(list);
  } catch { /* 파일 없음 — 수집 전 */ }
}

// CARS 511 플랫폼(뉴욕·미네소타) — 지도용 GeoJSON. 정지화면이 있거나, 영상 카메라라도 최근(하루 안) 미리보기 사진이 있는 것만.
async function cars(api, src, site, state) {
  const d = await getJson(`${api}/map-features`);
  const out = [];
  for (const f of d.features || []) {
    const p = f.properties || {};
    if (p.public === false) continue;
    const [lng, lat] = f.geometry?.coordinates || [];
    (p.views || []).forEach((v, i) => {
      if (v.broken) return;
      let img = null;
      if (v.type === 'STILL_IMAGE' && v.url && !v.url.includes('nyctmc.org')) img = v.url;
      else if (v.videoPreviewUrl && v.imageTimestamp && Date.now() - v.imageTimestamp < 86_400_000) img = v.videoPreviewUrl;
      if (!img) return;
      const city = (p.location?.cityReference || '').replace(/^(in|near)\s+/i, '');
      out.push({
        id: `${src}-${p.id}-${i}`, name: v.name || p.name, city: city ? `${city}, ${state}` : state, country: 'US',
        lat: num(lat) === null ? null : num(lat) + i * 0.0002, lng: num(lng), imageUrl: img, pageUrl: `${site}/camera/${p.id}`, src,
      });
    });
  }
  return out;
}

async function ibi511(host, src, country) {
  const out = [];
  for (let start = 0, total = Infinity; start < total && start < 20_000; start += 100) {
    const q = { columns: [{ data: null, name: '' }, { name: 'sortOrder', s: true }], order: [{ column: 1, dir: 'asc' }], start, length: 100, search: { value: '' } };
    const d = await getJson(`https://${host}/List/GetData/Cameras?query=${encodeURIComponent(JSON.stringify(q))}&lang=en`);
    total = d.recordsTotal || 0;
    if (!d.data?.length) break;
    for (const x of d.data) {
      const m = /POINT \(([-\d.]+) ([-\d.]+)\)/.exec(x.latLng?.geography?.wellKnownText || '');
      if (!m) continue;
      (x.images || []).filter((im) => !im.disabled && !im.blocked && im.imageUrl).forEach((im, i) => out.push({
        id: `${src}-${im.id}`, name: [...new Set([x.location || x.roadway, im.description].filter(Boolean))].join(' — '),
        city: [x.city || x.county, x.state].filter(Boolean).join(', '), country,
        lat: num(m[2]) + i * 0.0002, lng: num(m[1]),
        imageUrl: im.imageUrl.startsWith('http') ? im.imageUrl : `https://${host}${im.imageUrl}`, pageUrl: `https://${host}/cctv`, src,
      }));
    }
  }
  return out;
}

let running = false;
export async function refreshExtCams() {
  if (running) return; running = true;
  const sources = { ...db.sources };
  const byId = new Map(db.cams.map((c) => [c.id, c]));
  for (const [name, fn] of Object.entries(COLLECTORS)) {
    try {
      const list = (await fn()).filter((c) => c && ok(c.lat, c.lng)).map((c) => (c.provider || !PROVIDERS[name] ? c : { ...c, provider: PROVIDERS[name] }));
      // 이 출처의 옛 항목을 지우고 새로 넣는다 — 실패한 출처는 지난번 것을 그대로 둔다
      for (const [id, c] of byId) if (c.src === name) byId.delete(id);
      for (const c of list) byId.set(c.id, c);
      sources[name] = { count: list.length, at: Date.now() };
    } catch (e) {
      sources[name] = { ...(sources[name] || {}), error: e.message, errorAt: Date.now() };
      console.warn('[extcams]', name, e.message);
    }
  }
  // Windy 는 도로청 카메라를 다시 모아 둔 것이 많다(미국 2.9만 대 중 상당수) — 다른 출처 카메라 약 100m 안에 있는 Windy 항목은 뺀다
  const cell = (la, lo) => `${Math.round(la * 1000)},${Math.round(lo * 1000)}`;
  const taken = new Set();
  for (const c of byId.values()) if (c.src !== 'windy') taken.add(cell(c.lat, c.lng));
  let windyDup = 0;
  for (const [id, c] of byId) {
    if (c.src !== 'windy') continue;
    const la = Math.round(c.lat * 1000), lo = Math.round(c.lng * 1000);
    let hit = false;
    for (let a = -1; a <= 1 && !hit; a++) for (let b = -1; b <= 1 && !hit; b++) hit = taken.has(`${la + a},${lo + b}`);
    if (hit) { byId.delete(id); windyDup++; }
  }
  if (sources.windy) sources.windy = { ...sources.windy, dupDropped: windyDup, count: (sources.windy.count || 0) - windyDup };
  db = { updatedAt: Date.now(), sources, cams: [...byId.values()] };
  markSeen(db.cams);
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


// ── 전체 목록(/api/cctv/catalog, 2026-12-13) — 지도 범위와 상관없이 나라 → (도시) → 카메라로 훑어보기 ──
// 출처마다 나라를 'US'·'United States'·'England' 처럼 제각각 적어 와서 2글자 코드로 맞춘다
const OLD_CC = new Set(['DD', 'FX', 'YU', 'ZR', 'TP', 'BU', 'CS', 'SU', 'NT', 'AN', 'EU', 'EZ', 'UN', 'QO', 'XA', 'XB', 'ZZ', 'UK', 'DY', 'HV', 'NH', 'RH', 'VD', 'YD', 'AC', 'CP', 'DG', 'EA', 'IC', 'TA', 'CQ', 'XK']);
const CC_BY_NAME = (() => {
  const m = new Map([['england', 'GB'], ['scotland', 'GB'], ['wales', 'GB'], ['northern ireland', 'GB'], ['uk', 'GB'], ['usa', 'US'], ['u.s.a.', 'US'],
    ['czech republic', 'CZ'], ['south korea', 'KR'], ['korea', 'KR'], ['russia', 'RU'], ['vietnam', 'VN'], ['turkey', 'TR'], ['holland', 'NL'], ['antarctica', 'AQ'],
    ['russian federation', 'RU'], ['turkiye', 'TR'], ['great britain', 'GB'], ['virgin islands, u.s.', 'VI'], ['virgin islands, british', 'VG'], ['bosnia and herzegovina', 'BA'],
    ['bosnia-herzegovina', 'BA'], ['turks and caicos islands', 'TC'], ['macedonia', 'MK'], ['trinidad and tobago', 'TT'], ['reunion', 'RE'], ['bonaire', 'BQ'], ['myanmar', 'MM'], ['hong kong', 'HK'], ['canary islands', 'ES'], ['macau', 'MO'], ['macao', 'MO']]);
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const cc = String.fromCharCode(a, b);
      if (OLD_CC.has(cc)) continue; // 없어진 나라 코드(동독 DD·옛 프랑스 FX …)가 현재 나라 이름을 가로채지 않게
      try { const n = dn.of(cc)?.toLowerCase(); if (n && n !== cc.toLowerCase() && !m.has(n)) m.set(n, cc); } catch { /* 없는 코드 */ } // 먼저 나온 코드 우선(FR 이 옛 코드 FX 에 덮이지 않게)
    }
  } catch { /* Intl 없음 */ }
  return m;
})();
export function ccOf(country) {
  const c = String(country || '').trim();
  if (/^[A-Za-z]{2}$/.test(c)) return c.toUpperCase();
  return CC_BY_NAME.get(c.toLowerCase()) || c || '??';
}
const SCENIC_SRC = new Set(['skyline', 'earthcam', 'earthcamdir', 'windy']);
// 관광명소 = 경치·명소 장면만(2026-12-18 사용자 지적: '명소라면서 주소가 나옴' — 태양광 발전소 감시·하천 감시국·공사·날씨·공항 카메라가 섞여 있었다).
// 화면 쪽 LIVE_SCENIC(src/providers/CCTVProvider.ts)+항구와 같은 장면 목록, 이름이 감시·발전소면 빼고
const LIVE_SCENIC = new Set(['city_music', 'city', 'street', 'beach', 'ski', 'mountain', 'river', 'lake', 'landmark', 'volcano', 'harbor']);
const NOT_SIGHT_RE = /監視局|監視カメラ|태양광|발전소|solar (farm|plant|park)/i;
const isScenic = (c) => SCENIC_SRC.has(c.src) || (c.src === 'livecams' && LIVE_SCENIC.has(c.kind) && !NOT_SIGHT_RE.test(c.name || ''));
// sniffOk = 실제 브라우저(scripts/cam-sniff.mjs 야간 일괄)가 원본 페이지에서 영상을 찾은 카메라 — '실시간' 표시를 추정이 아닌 확인으로
const hasVideo = (c) => !!(c.hlsUrl || (c.embedUrl && c.src !== 'windy') || /youtu/.test(c.pageUrl || '') || c.src === 'skyline' || c.src === 'earthcam' || c.sniffOk);
const SNIFF_FILE = path.join(STATE_DIR, 'cam_sniff.json');
let catFor = null, catAll = [], sniffAt = 0, sniffCheckAt = 0;
function sniffChanged() {
  if (Date.now() - sniffCheckAt < 60_000) return false;
  sniffCheckAt = Date.now();
  try { const m = fs.statSync(SNIFF_FILE).mtimeMs; if (m !== sniffAt) { sniffAt = m; return true; } } catch { /* 없음 */ }
  return false;
}
function catalogBase() {
  if (catFor === db.cams && !sniffChanged()) return catAll;
  let ok = new Set();
  try { const sn = JSON.parse(fs.readFileSync(SNIFF_FILE, 'utf8')).pages || {}; ok = new Set(Object.keys(sn).filter((k) => ['hls', 'mp4', 'youtube', 'mjpeg'].includes(sn[k].type))); } catch { /* 없음 */ }
  const dup = new Set(db.cams.map((c) => c.dupOf).filter(Boolean));
  catAll = db.cams.filter((c) => !dup.has(c.id)).map((c) => ({ ...c, cc: ccOf(c.country), ...(c.pageUrl && ok.has(c.pageUrl) ? { sniffOk: true } : {}) }));
  catFor = db.cams;
  return catAll;
}
const CAT_DIRECT = 400; // 이보다 적은 나라는 카메라를 바로, 많은 나라는 도시 목록부터
function catalog(q) {
  const scope = q.get('scope') === 'scenic' ? 'scenic' : 'all';
  const cc = (q.get('cc') || '').toUpperCase();
  const city = q.get('city');
  const text = (q.get('q') || '').trim().toLowerCase();
  let list = catalogBase();
  if (scope === 'scenic') list = list.filter(isScenic);
  // 새로 추가된 카메라(최근 3일)를 맨 위에, 최근 것부터. 그다음은 영상 되는 것 → 도시 → 이름 순
  const now = Date.now() / 1000;
  const pack = (arr, max = Infinity) => arr.map((c) => ({ c, t: addedAt(c.id), nw: isNew(c.id, now) }))
    .sort((a, b) => Number(b.nw) - Number(a.nw) || (a.nw ? b.t - a.t : 0) || Number(hasVideo(b.c)) - Number(hasVideo(a.c)) || String(a.c.city).localeCompare(String(b.c.city)) || String(a.c.name).localeCompare(String(b.c.name)))
    .slice(0, max)
    .map(({ c: { cc: _c, checkedAt: _k, precision: _p, dupOf: _d, ...c }, t, nw }) => (nw ? { ...c, addedAt: t } : c));
  // 새로 추가된 카메라만(전체 목록 맨 위 '새로 추가' 묶음)
  if (q.get('new') === '1') {
    const hit = list.filter((c) => (!cc || c.cc === cc) && isNew(c.id, now));
    return { scope, total: hit.length, newSec: NEW_SEC, items: pack(hit, 500) };
  }
  if (text) {
    const hit = list.filter((c) => (!cc || c.cc === cc) && `${c.name} ${c.city} ${c.country}`.toLowerCase().includes(text));
    return { scope, q: text, total: hit.length, items: pack(hit, 300) };
  }
  if (!cc) {
    const m = new Map();
    for (const c of list) { const e = m.get(c.cc) || { cc: c.cc, n: 0, video: 0 }; e.n++; if (hasVideo(c)) e.video++; m.set(c.cc, e); }
    return { scope, total: list.length, countries: [...m.values()].sort((a, b) => b.n - a.n) };
  }
  const inCc = list.filter((c) => c.cc === cc);
  if (city) { const hit = inCc.filter((c) => c.city === city); return { scope, cc, city, total: hit.length, items: pack(hit, 1500) }; }
  if (inCc.length <= CAT_DIRECT) return { scope, cc, total: inCc.length, items: pack(inCc) };
  const m = new Map();
  for (const c of inCc) { const k = c.city || '(도시 정보 없음)'; const e = m.get(k) || { city: k, n: 0, video: 0, lat: c.lat, lng: c.lng }; e.n++; if (hasVideo(c)) e.video++; m.set(k, e); }
  return { scope, cc, total: inCc.length, cities: [...m.values()].sort((a, b) => b.video - a.video || b.n - a.n) };
}

export async function extCamsRoute(req, res, url, p, json) {
  if (p === '/api/cctv/extra') {
    await syncLive();
    const [w, s, e, n] = (url.searchParams.get('bbox') || '').split(',').map(Number);
    const limit = Math.min(Number(url.searchParams.get('limit') || 2000), 3000);
    if (![w, s, e, n].every(Number.isFinite)) return json(res, 200, { updatedAt: db.updatedAt, sources: db.sources, total: db.cams.length }), true;
    const inLng = w <= e ? (x) => x >= w && x <= e : (x) => x >= w || x <= e; // 날짜변경선 넘는 범위
    const all = db.cams.filter((c) => c.lat >= s && c.lat <= n && inLng(c.lng));
    // 실시간 영상(라이브)은 먼저 다 담고, 남은 자리를 정지화면 카메라로 채운다 — 교통 카메라 수천 대 칸에서 라이브가 밀려나지 않게
    const live = all.filter((c) => c.src === 'livecams').slice(0, limit);
    const dup = new Set(live.map((c) => c.dupOf).filter(Boolean));
    const hit = all.filter((c) => c.src !== 'livecams' && !dup.has(c.id));
    const room = limit - live.length;
    // 한도를 넘으면 앞쪽 출처만 나오지 않게 칸 전체에서 고르게 뽑는다(애틀랜타처럼 한 칸에 수천 대)
    const step = hit.length / Math.max(room, 1);
    const items = [...live, ...(hit.length <= room ? hit : Array.from({ length: room }, (_, i) => hit[Math.floor(i * step)]))];
    json(res, 200, { updatedAt: db.updatedAt, total: db.cams.length, items }, { 'Cache-Control': 'max-age=300' });
    return true;
  }
  if (p === '/api/cctv/catalog') {
    await syncLive();
    json(res, 200, catalog(url.searchParams), { 'Cache-Control': 'max-age=120' });
    return true;
  }
  if (p === '/api/cctv/img') {
    const id = url.searchParams.get('sg') || '';
    const asia = url.searchParams.get('asia') || '';
    try {
      // '@asia:<src>:<id>' — 사진 주소가 몇 분마다 바뀌는 아시아 출처(일본 국토교통성·싱가포르 OneMotoring)
      const u = asia ? (resolveAsiaImage ? await resolveAsiaImage(asia) : null) : /^\d+$/.test(id) ? await sgImage(id) : null;
      if (!u) return json(res, 404, { error: 'no image' }), true;
      res.writeHead(302, { Location: u, 'Cache-Control': 'no-cache' }); res.end();
    } catch (e) { json(res, 502, { error: e.message }); }
    return true;
  }
  return false;
}
