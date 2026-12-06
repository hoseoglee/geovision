// 위성사진 전후 비교 — NASA GIBS(키 불필요) WMS 스냅샷.
// HLS(Sentinel-2/Landsat, 30m)는 2~5일마다·구름 많음 → 후보 날짜를 작은 썸네일(PNG)로 받아
// "비어 있지 않고 구름 없는 픽셀 비율"을 계산해 가장 맑은 날을 고른다. HLS 가 없으면 매일 찍는 VIIRS/MODIS(250~375m)로 대체.
// 실제 이미지는 서버가 받아 STATE_DIR/imagery 에 캐시해서 내준다(CORS 회피 + GIBS 재요청 방지).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const STATE_DIR = process.env.STATE_DIR || '/state';
const CACHE_DIR = path.join(STATE_DIR, 'imagery');
const WMS = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi';
const DAY = 86400_000;

// GIBS GetCapabilities(2026-12) 기준 레이어 id
export const LAYERS = {
  HLS_S30_Nadir_BRDF_Adjusted_Reflectance: { sensor: 'Sentinel-2', group: 'hls', resM: 30 },
  HLS_L30_Nadir_BRDF_Adjusted_Reflectance: { sensor: 'Landsat 8·9', group: 'hls', resM: 30 },
  VIIRS_NOAA20_CorrectedReflectance_TrueColor: { sensor: 'VIIRS (NOAA-20)', group: 'daily', resM: 375 },
  VIIRS_NOAA21_CorrectedReflectance_TrueColor: { sensor: 'VIIRS (NOAA-21)', group: 'daily', resM: 375 },
  MODIS_Terra_CorrectedReflectance_TrueColor: { sensor: 'MODIS (Terra)', group: 'daily', resM: 250 },
};
const HLS = ['HLS_S30_Nadir_BRDF_Adjusted_Reflectance', 'HLS_L30_Nadir_BRDF_Adjusted_Reflectance'];
const DAILY = ['VIIRS_NOAA20_CorrectedReflectance_TrueColor', 'VIIRS_NOAA21_CorrectedReflectance_TrueColor', 'MODIS_Terra_CorrectedReflectance_TrueColor'];

const HLS_WINDOW_DAYS = 24; // HLS 재방문 2~5일 + 구름 → 3주 남짓 뒤져야 맑은 날이 하나쯤 나온다
const DAILY_WINDOW_DAYS = 7;
// "맑은 사진" 기준 — 점수(coverage×(1−cloud)) 하나로 보면 구름 30%·전부 촬영 같은 사진이 통과해 비교가 안 된다.
// 구름과 촬영 범위를 따로 본다. 기준을 넘는 가장 가까운 날을 쓰고, 없으면 창 끝까지 뒤진 뒤 가장 나은 것으로 대체.
const CLEAR_MAX_CLOUD = 0.25;
const CLEAR_MIN_COVERAGE = 0.9;
const isClear = (r) => r.cloud <= CLEAR_MAX_CLOUD && r.coverage >= CLEAR_MIN_COVERAGE;
const MIN_SCORE = 0.3; // 대체 후보도 이 아래면 "구름 없는 영상 없음"
const THUMB = 96;

const ymd = (t) => new Date(t).toISOString().slice(0, 10);
const parseYmd = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s || '') ? Date.parse(`${s}T00:00:00Z`) : NaN);

// ── 최소 PNG 디코더(8bit, 비인터레이스, RGBA/RGB/팔레트/그레이) — 의존성 추가 없이 썸네일 통계만 낸다 ──
export function decodePng(buf) {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not png');
  let off = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0, plte = null, trns = null;
  const idat = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off); const type = buf.toString('latin1', off + 4, off + 8);
    const data = buf.subarray(off + 8, off + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; ctype = data[9]; interlace = data[12]; }
    else if (type === 'PLTE') plte = data;
    else if (type === 'tRNS') trns = data;
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (depth !== 8 || interlace) throw new Error(`png depth ${depth}/interlace ${interlace} 미지원`);
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[ctype];
  if (!ch) throw new Error(`png colortype ${ctype} 미지원`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * ch; const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]; const src = y * (stride + 1) + 1; const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? out[dst + x - ch] : 0; const b = y ? out[dst - stride + x] : 0;
      const c = x >= ch && y ? out[dst - stride + x - ch] : 0; let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : (pb <= pc ? b : c); }
      out[dst + x] = v & 255;
    }
  }
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const s = i * ch; let r, g, bl, al = 255;
    if (ctype === 6) { r = out[s]; g = out[s + 1]; bl = out[s + 2]; al = out[s + 3]; }
    else if (ctype === 2) { r = out[s]; g = out[s + 1]; bl = out[s + 2]; }
    else if (ctype === 3) { const k = out[s]; r = plte[k * 3]; g = plte[k * 3 + 1]; bl = plte[k * 3 + 2]; al = trns && k < trns.length ? trns[k] : 255; }
    else if (ctype === 4) { r = g = bl = out[s]; al = out[s + 1]; }
    else { r = g = bl = out[s]; }
    rgba[i * 4] = r; rgba[i * 4 + 1] = g; rgba[i * 4 + 2] = bl; rgba[i * 4 + 3] = al;
  }
  return { w, h, rgba };
}

/** 썸네일 통계 — coverage: 촬영된 픽셀 비율, cloud: 촬영된 것 중 밝고 무채색(구름·짙은 안개) 비율, score = coverage×(1−cloud) */
export function imageStats({ w, h, rgba }) {
  let valid = 0, cloud = 0;
  const isValid = new Uint8Array(w * h); const isCloud = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2], a = rgba[i * 4 + 3];
    if (a < 128 || (r | g | b) === 0) continue; // 투명=촬영 범위 밖·결측(바다는 어두워도 유효)
    isValid[i] = 1;
    const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
    if ((mn >= 150 && mx - mn <= 45) || mn >= 210) isCloud[i] = 1; // 구름·옅은 구름(무채색으로 밝음). 눈·흰 지붕도 섞일 수 있다
  }
  // 구름 가장자리(Sentinel-2 시차로 생기는 갈색 테두리·그림자)까지 가려진 것으로 — 구름 마스크를 2픽셀 넓힌다
  const R = 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; if (!isValid[i]) continue;
    valid++;
    let c = 0;
    for (let dy = -R; dy <= R && !c; dy++) for (let dx = -R; dx <= R; dx++) {
      const yy = y + dy, xx = x + dx;
      if (yy >= 0 && yy < h && xx >= 0 && xx < w && isCloud[yy * w + xx]) { c = 1; break; }
    }
    cloud += c;
  }
  const n = w * h; const coverage = valid / n; const cloudFrac = valid ? cloud / valid : 0;
  return { coverage: +coverage.toFixed(3), cloud: +cloudFrac.toFixed(3), score: +(coverage * (1 - cloudFrac)).toFixed(3) };
}

export function bboxFor(lat, lng, km) {
  const dLat = km / 2 / 111.32; const dLng = km / 2 / (111.32 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
  const r = (v) => +v.toFixed(4);
  return [r(lat - dLat), r(lng - dLng), r(lat + dLat), r(lng + dLng)]; // WMS 1.3.0 EPSG:4326 = 위도,경도 순
}

function wmsUrl(layer, date, bbox, size, format) {
  // 정사각형 km 영역을 정사각형 픽셀로 요청 — WMS 가 경도 방향 늘어짐을 보정해 준다
  const q = new URLSearchParams({
    SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: layer, STYLES: '', CRS: 'EPSG:4326',
    BBOX: bbox.join(','), WIDTH: String(size), HEIGHT: String(size), FORMAT: format, TIME: date,
  });
  if (format === 'image/png') q.set('TRANSPARENT', 'TRUE');
  return `${WMS}?${q}`;
}

async function fetchBuf(url, timeoutMs = 20000) {
  let lastErr;
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { 'User-Agent': 'GeoVision/1.0' } });
      if (!r.ok) throw new Error(`GIBS ${r.status}`);
      const ct = r.headers.get('content-type') || '';
      const buf = Buffer.from(await r.arrayBuffer());
      if (!ct.startsWith('image/')) throw new Error(`GIBS 응답이 이미지가 아님: ${buf.toString('utf8', 0, 160)}`);
      return buf;
    } catch (e) { lastErr = e; }
  }
  throw lastErr;
}

// ── 썸네일 점수 캐시: 지난 날짜는 거의 불변 → 메모리 + 디스크. 최근 5일은 처리 지연으로 나중에 채워질 수 있어 6시간만 ──
const scoreCache = new Map();
const SCORE_FILE = path.join(CACHE_DIR, 'scores.json');
let scoreDirty = false;
try { for (const [k, v] of Object.entries(JSON.parse(fs.readFileSync(SCORE_FILE, 'utf8')))) scoreCache.set(k, v); } catch { /* 첫 실행 */ }
setInterval(() => {
  if (!scoreDirty) return; scoreDirty = false;
  if (scoreCache.size > 20000) for (const k of [...scoreCache.keys()].slice(0, scoreCache.size - 15000)) scoreCache.delete(k);
  fs.promises.mkdir(CACHE_DIR, { recursive: true })
    .then(() => fs.promises.writeFile(SCORE_FILE + '.tmp', JSON.stringify(Object.fromEntries(scoreCache))))
    .then(() => fs.promises.rename(SCORE_FILE + '.tmp', SCORE_FILE))
    .catch((e) => console.error('[imagery] score cache write', e.message));
}, 60_000).unref();

async function probe(layer, date, bbox) {
  const key = `${layer}|${date}|${bbox.join(',')}`;
  const c = scoreCache.get(key);
  if (c && (c.final || Date.now() - c.at < 6 * 3600_000)) return c;
  const png = await fetchBuf(wmsUrl(layer, date, bbox, THUMB, 'image/png'), 15000);
  const st = imageStats(decodePng(png));
  const v = { ...st, at: Date.now(), final: Date.now() - parseYmd(date) > 5 * DAY };
  scoreCache.set(key, v); scoreDirty = true;
  return v;
}

/** to 부터 거꾸로 from 까지 날짜를 훑어 가장 가까운 맑은 날(isClear)을 찾는다 — 없으면 pick 은 비우고 best 만 */
async function pickBest(layers, fromT, toT, bbox) {
  const dates = [];
  for (let t = toT; t >= fromT; t -= DAY) dates.push(ymd(t));
  let best = null; let probes = 0; let errors = 0;
  const BATCH = 3; // 날짜 3개 × 레이어 = 동시 요청 최대 6~9
  for (let i = 0; i < dates.length; i += BATCH) {
    const jobs = [];
    for (const date of dates.slice(i, i + BATCH)) for (const layer of layers) {
      jobs.push(probe(layer, date, bbox).then((s) => ({ layer, date, ...s })).catch(() => { errors++; return null; }));
    }
    const rs = (await Promise.all(jobs)).filter(Boolean);
    probes += jobs.length;
    for (const r of rs) if (!best || r.score > best.score) best = r;
    // 이번 묶음에서 기준을 넘는 것 중 가장 최근(가까운) 날 채택
    const ok = rs.filter(isClear).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.score - a.score));
    if (ok.length) return { pick: { ...ok[0], clear: true }, probes, errors, best };
  }
  return { pick: null, probes, errors, best: best && best.score >= MIN_SCORE ? { ...best, clear: false } : null };
}

function describe(p, bbox, size) {
  if (!p) return null;
  const meta = LAYERS[p.layer];
  const q = new URLSearchParams({ layer: p.layer, date: p.date, bbox: bbox.join(','), size: String(size) });
  return {
    date: p.date, layer: p.layer, sensor: meta.sensor, resM: meta.resM, group: meta.group,
    coverage: p.coverage, cloud: p.cloud, score: p.score, clear: !!p.clear, path: `imagery/img?${q}`,
  };
}

/** 우선순위: HLS 맑은 날 → 매일 영상 맑은 날 → (맑은 날이 없으면) HLS 가장 나은 날 → 매일 영상 가장 나은 날.
 *  구름 낀 30m 사진보다 맑은 375m 사진이 비교에 쓸모 있어서 맑음을 해상도보다 먼저 본다. */
async function pickSide(fromT, toT, bbox) {
  const tried = [];
  const h = await pickBest(HLS, Math.max(fromT, toT - (HLS_WINDOW_DAYS - 1) * DAY), toT, bbox);
  tried.push({ group: 'hls', probes: h.probes, errors: h.errors, best: h.best?.score ?? 0, clear: !!h.pick });
  if (h.pick) return { pick: h.pick, tried };
  const d = await pickBest(DAILY, Math.max(fromT, toT - (DAILY_WINDOW_DAYS - 1) * DAY), toT, bbox);
  tried.push({ group: 'daily', probes: d.probes, errors: d.errors, best: d.best?.score ?? 0, clear: !!d.pick });
  const allFailed = h.errors >= h.probes && d.errors >= d.probes;
  return { pick: d.pick ?? h.best ?? d.best, tried, allFailed };
}

const compareCache = new Map(); // key → {at, body}

/** GET api/imagery/compare?lat=&lng=&before=YYYY-MM-DD&km=&event=YYYY-MM-DD&size= */
export async function imageryCompare(url) {
  const lat = Number(url.searchParams.get('lat')); const lng = Number(url.searchParams.get('lng'));
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85 || Math.abs(lng) > 180) return [400, { error: 'lat/lng 가 올바르지 않습니다' }];
  const km = Math.min(100, Math.max(5, Number(url.searchParams.get('km')) || 30));
  const size = Math.min(1024, Math.max(256, Number(url.searchParams.get('size')) || 640));
  const today = parseYmd(ymd(Date.now()));
  let beforeT = parseYmd(url.searchParams.get('before'));
  if (!Number.isFinite(beforeT)) beforeT = today - 7 * DAY;
  beforeT = Math.min(beforeT, today - DAY);
  const eventT = parseYmd(url.searchParams.get('event'));
  // "이후" 는 사건 다음 날부터 오늘까지(사건일이 없으면 기준일 다음 날부터)
  const afterFrom = Number.isFinite(eventT) ? Math.min(today, eventT) : beforeT + DAY;
  const bbox = bboxFor(lat, lng, km);
  const key = `${bbox.join(',')}|${ymd(beforeT)}|${ymd(afterFrom)}|${ymd(today)}|${size}`;
  const c = compareCache.get(key);
  if (c && Date.now() - c.at < 3600_000) return [200, c.body];

  const [b, a] = await Promise.all([
    pickSide(beforeT - 60 * DAY, beforeT, bbox),
    pickSide(afterFrom, today, bbox),
  ]);
  if (b.allFailed && a.allFailed) return [502, { error: 'NASA GIBS 에 연결하지 못했습니다' }];
  const body = {
    ok: true, lat, lng, km, bbox, size,
    requested: { before: ymd(beforeT), afterFrom: ymd(afterFrom), today: ymd(today) },
    before: describe(b.pick, bbox, size), after: describe(a.pick, bbox, size),
    tried: { before: b.tried, after: a.tried },
    credit: 'NASA GIBS · HLS(Sentinel-2/Landsat)',
  };
  if (compareCache.size > 300) compareCache.clear();
  compareCache.set(key, { at: Date.now(), body });
  return [200, body];
}

// ── 이미지 프록시 + 디스크 캐시 ──
let writes = 0;
async function pruneCache() {
  try {
    const names = (await fs.promises.readdir(CACHE_DIR)).filter((n) => n.endsWith('.jpg'));
    if (names.length <= 2000) return;
    const st = await Promise.all(names.map(async (n) => ({ n, t: (await fs.promises.stat(path.join(CACHE_DIR, n))).mtimeMs })));
    st.sort((x, y) => x.t - y.t);
    for (const { n } of st.slice(0, st.length - 1500)) await fs.promises.unlink(path.join(CACHE_DIR, n)).catch(() => {});
  } catch { /* 캐시 정리 실패는 무시 */ }
}

/** GET api/imagery/img?layer=&date=&bbox=s,w,n,e&size= → image/jpeg */
export async function imageryImage(req, res, url) {
  const layer = url.searchParams.get('layer') || ''; const date = url.searchParams.get('date') || '';
  const bbox = (url.searchParams.get('bbox') || '').split(',').map(Number);
  const size = Math.min(1024, Math.max(64, Number(url.searchParams.get('size')) || 640));
  if (!LAYERS[layer] || !Number.isFinite(parseYmd(date)) || bbox.length !== 4 || bbox.some((x) => !Number.isFinite(x))
    || bbox[2] - bbox[0] <= 0 || bbox[2] - bbox[0] > 2 || bbox[3] - bbox[1] <= 0 || bbox[3] - bbox[1] > 12) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('bad params');
  }
  const file = path.join(CACHE_DIR, crypto.createHash('sha1').update(`${layer}|${date}|${bbox.join(',')}|${size}`).digest('hex') + '.jpg');
  let buf;
  try { buf = await fs.promises.readFile(file); } catch {
    buf = await fetchBuf(wmsUrl(layer, date, bbox, size, 'image/jpeg'), 40000);
    await fs.promises.mkdir(CACHE_DIR, { recursive: true });
    await fs.promises.writeFile(file, buf).catch((e) => console.error('[imagery] cache write', e.message));
    if (++writes % 50 === 0) pruneCache();
  }
  res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': buf.length, 'Cache-Control': 'public, max-age=2592000, immutable' });
  res.end(buf);
}
