// 전세계 뉴스 라디오 (2026-12-13) — 실시간(라이브) 방송만.
// 출처: Radio Browser(radio-browser.info) — 누구나 쓰는 무료 공개 API, 커뮤니티가 모은 방송국 약 5만~7만 개.
//   (Radio Garden 은 유명하지만 이용약관이 데이터 재사용을 막아 쓰지 않는다)
// 12시간마다: ① 뉴스 태그·주요 공영방송 이름으로 검색 ② 라이브만 남김 ③ 스트림을 직접 한 번 열어 지금 나오는지·
// 파일(다시듣기)이 아닌지 확인 ④ /state/radio.json 저장. 지도는 /api/radio/stations 하나로 전부 받는다(수천 개, gzip).
// 사이트가 https 라 http 소리는 브라우저가 막는다 → https 로 바꿔 열리면 그 주소를, 안 되면 /api/radio/stream 으로
// 흘려 보낸다(쌓아 두지 않고 바로 전달). CORS 를 안 여는 HLS 도 같은 길로.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const STATE_DIR = path.dirname(process.env.CCTV_STATE || '/state/cctv_status.json');
const DB_FILE = path.join(STATE_DIR, 'radio.json');
const REFRESH_MS = 12 * 3600_000;
const UA = 'GeoVision/1.0';
const ORIGIN = 'https://anima-hermes.duckdns.org';
const DIST = process.env.DIST_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');

// 뉴스 태그(부분 일치) — 여러 언어
const NEWS_TAGS = ['news', 'noticia', 'nachricht', 'actualit', 'informaci', 'informazion', 'notizi', 'nieuws', 'nyheter', 'nyheder',
  'uutiset', 'wiadomo', 'zprávy', 'haber', 'новост', 'новин', 'ειδήσ', 'أخبار', 'חדשות', '뉴스', 'ニュース', '新闻', '新聞', 'berita',
  'balita', 'tin tức', 'ข่าว', 'समाचार', 'jornalismo', 'informativ'];
const NEWS_TAG_RE = new RegExp(NEWS_TAGS.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'i');
// 이름으로 찾는 주요 공영·뉴스 방송 — 검색어와, 결과에서 진짜 뉴스 채널만 고르는 규칙
const NAME_QUERIES = ['BBC World Service', 'BBC Radio 4', 'BBC Radio 5', 'BBC News', 'NPR', 'franceinfo', 'France Info', 'Deutsche Welle',
  'Deutschlandfunk', 'KBS', 'NHK', 'YTN', 'TBS eFM', 'Arirang', 'ABC News', 'ABC Radio National', 'CBC Radio', 'ICI Première', 'RNZ',
  'RFI', 'Voice of America', 'Radio Free', 'Radio Liberty', 'CNN', 'Bloomberg', 'Al Jazeera', 'Sky News', 'LBC', 'Times Radio',
  '1010 WINS', 'CGTN', 'China Radio International', 'RTHK', 'Cadena SER', 'Radio Nacional', 'Europe 1', 'WDR 5', 'NDR Info',
  'Inforadio', 'BR24', 'MDR Aktuell', 'Rai Radio 1', 'Radio 24', 'CBN', 'SBS Radio', 'Radio Australia', 'Radio Canada International'];
const BROADCASTER_RE = /bbc world service|bbc radio [45]|bbc news|\bnpr\b|france ?info|deutsche welle|\bdw\b|deutschlandfunk|\bkbs\b.*(1|라디오|news|world|한민족)|kbs ?1|kbs world|\bnhk\b|\bytn\b|tbs efm|arirang|abc news|abc radio national|cbc radio ?(one|1)|ici (radio-canada )?premi[eè]re|\brnz\b|\brfi\b|voice of america|\bvoa\b|radio free (europe|asia)|radio liberty|svoboda|\bcnn\b|bloomberg|al ?jazeera|sky news|\blbc\b|times radio|1010 wins|cgtn|china radio international|rthk|cadena ser|radio nacional|europe 1|wdr ?5|ndr info|inforadio|br24|mdr aktuell|rai radio 1|radio 24|\bcbn\b|sbs radio|radio australia|radio canada international/i;
// 이름이 방송사와 겹치지만 뉴스가 아닌 것(예: Neue Deutsche Welle = 음악 장르)
const NOT_BROADCASTER_RE = /neue deutsche welle|\bndw\b/i;
const isCast = (name) => BROADCASTER_RE.test(name) && !NOT_BROADCASTER_RE.test(name);
// 다시듣기·팟캐스트(라이브 아님)
const ONDEMAND_RE = /podcast|episode|on-?demand|\/archive\/|catchup|replay|aod\b/i;

let db = { updatedAt: 0, counts: {}, stations: [] };
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { /* 첫 실행 */ }
let byId = new Map(db.stations.map((s) => [s.id, s]));
let body = null; // 직렬화 캐시

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Radio Browser 서버 — 목록에서 하나 고르고, 실패하면 다음 서버
async function rbServers() {
  try {
    const r = await fetch('https://all.api.radio-browser.info/json/servers', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
    const list = [...new Set((await r.json()).map((s) => s.name))];
    if (list.length) return list.sort(() => Math.random() - 0.5);
  } catch { /* 아래 기본값 */ }
  return ['de1.api.radio-browser.info', 'fi1.api.radio-browser.info', 'de2.api.radio-browser.info'];
}
async function rbSearch(servers, params) {
  const qs = new URLSearchParams({ hidebroken: 'true', limit: '100000', ...params });
  let last;
  for (const host of servers) {
    try {
      const r = await fetch(`https://${host}/json/stations/search?${qs}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120_000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } catch (e) { last = e; }
  }
  throw last;
}

// 나라 중심 — 지구본 나라 이름표(한국어)를 ISO 코드로 짝지음. 없으면 그 나라 방송국들의 가운데값
export function countryCentroids() {
  const out = {};
  let labels = [];
  for (const f of [path.join(DIST, 'geo/country-labels.json'), path.resolve(DIST, '../public/geo/country-labels.json')]) {
    try { labels = JSON.parse(fs.readFileSync(f, 'utf8')); break; } catch { /* 다음 */ }
  }
  const byName = new Map(labels.map(([n, lng, lat]) => [n, [lat, lng]]));
  const dn = new Intl.DisplayNames(['ko'], { type: 'region' });
  for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
    const cc = String.fromCharCode(a, b);
    let n; try { n = dn.of(cc); } catch { continue; }
    const hit = byName.get(n) || [...byName.keys()].find((k) => k.startsWith(n) || n.startsWith(k));
    if (hit) out[cc] = Array.isArray(hit) ? hit : byName.get(hit);
  }
  return out;
}

export const httpsUrl = (u) => u.replace(/^http:\/\//i, 'https://');

// 스트림을 한 번 열어 본다 — 지금 소리가 나오는 라이브인지(파일·끊김 아님), HLS 면 VOD(#EXT-X-ENDLIST)가 아닌지, CORS 가 열렸는지
export async function probe(url, hls, extra = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 7000);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 GeoVision/1.0', Origin: ORIGIN, 'Icy-MetaData': '0', ...extra }, signal: ctl.signal, redirect: 'follow' });
    if (!r.ok) return { ok: false };
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    const cors = !!r.headers.get('access-control-allow-origin');
    const finalUrl = r.url || url;
    if (hls || /mpegurl/.test(ct) || /\.m3u8(\?|$)/i.test(finalUrl)) {
      const txt = await r.text();
      if (!txt.startsWith('#EXTM3U')) return { ok: false };
      if (/#EXT-X-ENDLIST/.test(txt) || /#EXT-X-PLAYLIST-TYPE:VOD/.test(txt)) return { ok: false, vod: true };
      // 마스터 목록이면 첫 하위 목록까지 확인
      const sub = txt.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
      if (/#EXT-X-STREAM-INF/.test(txt) && sub) {
        const r2 = await fetch(new URL(sub, finalUrl).href, { headers: { 'User-Agent': 'Mozilla/5.0 GeoVision/1.0', Origin: ORIGIN, ...extra }, signal: ctl.signal });
        if (r2.ok) {
          const t2 = await r2.text();
          if (/#EXT-X-ENDLIST/.test(t2) || /#EXT-X-PLAYLIST-TYPE:VOD/.test(t2)) return { ok: false, vod: true };
          return { ok: true, hls: true, cors: cors && !!r2.headers.get('access-control-allow-origin') };
        }
      }
      return { ok: true, hls: true, cors };
    }
    // 소리 스트림: 오디오/스트림 형식이어야 하고, 크기가 정해진 파일(다시듣기 내려받기)이면 라이브가 아니다
    const icy = [...r.headers.keys()].some((k) => k.startsWith('icy-'));
    const len = Number(r.headers.get('content-length') || 0);
    if (/text\/html|json/.test(ct)) { ctl.abort(); return { ok: false }; }
    if (!icy && len > 0 && len < 300_000_000 && r.headers.get('accept-ranges') === 'bytes') { ctl.abort(); return { ok: false, file: true }; }
    if (!/audio|mpeg|ogg|aac|octet-stream|application\/x-|video\/mp2t/.test(ct) && !icy) { ctl.abort(); return { ok: false }; }
    // 첫 조각이 실제로 오는지
    const reader = r.body.getReader();
    const { value } = await reader.read();
    ctl.abort();
    return { ok: !!value && value.length > 0, hls: false, cors };
  } catch { return { ok: false }; } finally { clearTimeout(t); ctl.abort(); } // 끝나면 연결을 꼭 끊는다(라이브는 끝없이 흘러온다)
}

export async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

let running = false;
export async function refreshRadio() {
  if (running) return; running = true;
  const t0 = Date.now();
  try {
    const servers = await rbServers();
    const raw = new Map();
    const tagHit = new Set();
    for (const tag of NEWS_TAGS) {
      try { for (const s of await rbSearch(servers, { tag })) { raw.set(s.stationuuid, s); tagHit.add(s.stationuuid); } }
      catch (e) { console.warn('[radio] tag', tag, e.message); }
      await sleep(1200);
    }
    for (const name of NAME_QUERIES) {
      try { for (const s of await rbSearch(servers, { name })) if (isCast(s.name)) raw.set(s.stationuuid, s); }
      catch (e) { console.warn('[radio] name', name, e.message); }
      await sleep(1200);
    }
    if (!raw.size) throw new Error('Radio Browser 응답 없음');
    console.log(`[radio] 검색 ${raw.size}곳, 스트림 확인 시작`);
    const c = { news: raw.size };
    // 뉴스 태그가 있어도 실제 뉴스 아님이 분명한 것(음악 전문)은 태그에 news 가 있을 때만 둔다 — 여기선 태그 일치/방송사 이름만으로 충분
    let list = [...raw.values()].filter((s) => s.lastcheckok === 1);
    c.checkOk = list.length;
    list = list.filter((s) => !ONDEMAND_RE.test(`${s.url_resolved || s.url} ${s.tags}`) && !/\bpodcast\b/i.test(s.name));
    c.liveCandidates = list.length;
    // 같은 스트림 주소는 하나만(투표 많은 쪽)
    const byUrl = new Map();
    for (const s of list.sort((a, b) => (b.votes || 0) - (a.votes || 0))) {
      const u = (s.url_resolved || s.url || '').trim();
      if (!/^https?:\/\//i.test(u)) continue;
      const k = u.replace(/^https?:\/\//i, '').replace(/\?.*$/, '').toLowerCase();
      if (!byUrl.has(k)) byUrl.set(k, s);
    }
    list = [...byUrl.values()];
    c.unique = list.length;
    c.httpsOriginal = list.filter((s) => /^https:/i.test(s.url_resolved || s.url)).length;
    c.withGeo = list.filter((s) => s.geo_lat != null && s.geo_long != null && !(s.geo_lat === 0 && s.geo_long === 0)).length;

    // 스트림 직접 확인 — https 는 그대로, http 는 https 로 바꿔 먼저 시도하고 안 되면 원래 http 로(서버 경유 재생)
    const checked = [];
    let vod = 0, file = 0, dead = 0, upgraded = 0, proxied = 0;
    let done = 0;
    await pool(list, 24, async (s) => {
      if (++done % 500 === 0) console.log(`[radio] 스트림 확인 ${done}/${list.length}`);
      const u = (s.url_resolved || s.url).trim();
      const isHls = s.hls === 1 || /\.m3u8(\?|$)/i.test(u);
      let url = u, p;
      if (/^http:/i.test(u)) {
        p = await probe(httpsUrl(u), isHls);
        if (p.ok) { url = httpsUrl(u); upgraded++; } else { p = await probe(u, isHls); }
      } else p = await probe(u, isHls);
      if (!p.ok) { if (p.vod) vod++; else if (p.file) file++; else dead++; return; }
      // 서버 경유: http 로만 열리거나, HLS 인데 CORS 가 닫힌 경우
      const px = /^http:/i.test(url) || (p.hls && !p.cors) ? 1 : 0;
      if (px) proxied++;
      checked.push({ s, url, hls: p.hls ? 1 : 0, px });
    });
    Object.assign(c, { vodDropped: vod, fileDropped: file, deadDropped: dead, httpsUpgraded: upgraded, viaServer: proxied, liveVerified: checked.length });

    // 좌표 — 실제 좌표 우선, 없으면 나라 중심 주변에 나선형으로(대략 위치 표시)
    const cents = countryCentroids();
    const med = {};
    for (const { s } of checked) if (s.geo_lat != null && s.geo_long != null) (med[s.countrycode] ||= []).push([s.geo_lat, s.geo_long]);
    const median = (a) => { const x = [...a].sort((p, q) => p - q); return x[Math.floor(x.length / 2)]; };
    const approxN = {};
    const stations = [];
    let approx = 0, noGeo = 0;
    for (const { s, url, hls, px } of checked) {
      let lat = s.geo_lat, lng = s.geo_long, ap = 0;
      if (lat == null || lng == null || (lat === 0 && lng === 0)) {
        const cc = (s.countrycode || '').toUpperCase();
        let base = cents[cc];
        if (!base && med[cc]) base = [median(med[cc].map((p) => p[0])), median(med[cc].map((p) => p[1]))];
        if (!base) { noGeo++; continue; }
        const k = approxN[cc] = (approxN[cc] || 0) + 1;
        const ang = k * 2.399963, rad = 0.25 * Math.sqrt(k); // 해바라기 배치 — 겹치지 않게
        lat = base[0] + rad * Math.sin(ang); lng = base[1] + rad * Math.cos(ang) / Math.max(0.3, Math.cos(base[0] * Math.PI / 180));
        ap = 1; approx++;
      }
      const fav = /^https:\/\//i.test(s.favicon || '') ? s.favicon : '';
      stations.push({
        id: s.stationuuid, n: s.name.trim().replace(/\s+/g, ' ').slice(0, 120), cc: (s.countrycode || '').toUpperCase(), cn: s.country || '',
        st: s.state || '', lang: s.language || '', lat: +(+lat).toFixed(4), lng: +(+lng).toFixed(4), ap,
        u: url, hls, px, hp: /^https?:\/\//i.test(s.homepage || '') ? s.homepage : '', fav, br: s.bitrate || 0, codec: s.codec || '',
        v: s.votes || 0, cast: isCast(s.name) ? 1 : 0,
      });
    }
    Object.assign(c, { approxGeo: approx, droppedNoGeo: noGeo, final: stations.length, tookSec: Math.round((Date.now() - t0) / 1000) });
    db = { updatedAt: Date.now(), source: 'radio-browser.info', counts: c, stations };
    byId = new Map(stations.map((s) => [s.id, s]));
    body = null;
    await fs.promises.writeFile(DB_FILE + '.tmp', JSON.stringify(db));
    await fs.promises.rename(DB_FILE + '.tmp', DB_FILE);
    console.log('[radio] 갱신', JSON.stringify(c));
  } catch (e) { console.error('[radio] 갱신 실패', e.message); }
  finally { running = false; }
}

export function startRadio() {
  // 재부팅·재시작 뒤: 저장본이 12시간 안이면 그대로 쓰고, 오래됐으면 바로 갱신
  const age = Date.now() - (db.updatedAt || 0);
  setTimeout(refreshRadio, age > REFRESH_MS ? 20_000 : REFRESH_MS - age);
  setInterval(() => { if (Date.now() - db.updatedAt >= REFRESH_MS - 60_000) refreshRadio(); }, 3600_000);
}

// HLS 하위 주소 허용 목록 — 방송국 주소의 호스트 + 목록을 다시 쓰며 만난 호스트만(아무 주소나 대신 받아 주지 않게)
const extraHosts = new Set();
const allowed = (host, st) => { try { return new URL(st.u).host === host || extraHosts.has(host); } catch { return false; } };

export async function radioRoute(req, res, url, p, json) {
  if (p === '/api/radio/stations') {
    if (!body) body = JSON.stringify({ updatedAt: db.updatedAt, source: db.source || 'radio-browser.info', counts: db.counts, stations: db.stations });
    json(res, 200, body, { 'Cache-Control': 'public, max-age=600' });
    return true;
  }
  if (p === '/api/radio/stream') {
    const st = byId.get(url.searchParams.get('id') || '');
    if (!st || !st.px) { json(res, 404, { error: 'unknown station' }); return true; }
    return proxyStream(req, res, url, json, st);
  }
  return false;
}

/** 방송 하나를 우리 서버를 거쳐 흘려 보낸다(http 전용·CORS 닫힘·헤더 필요). st = { id, u, ua?, ref? } */
export async function proxyStream(req, res, url, json, st) {
  let target;
  try { target = new URL(url.searchParams.get('u') || st.u); } catch { json(res, 400, { error: 'bad url' }); return true; }
  if (!/^https?:$/.test(target.protocol) || !allowed(target.host, st)) { json(res, 403, { error: 'host not allowed' }); return true; }
  const ctl = new AbortController();
  res.on('close', () => ctl.abort()); // 듣는 사람이 끄면 원 방송 연결도 바로 끊는다
  let r;
  const hd = { 'User-Agent': st.ua || 'Mozilla/5.0 GeoVision/1.0', 'Icy-MetaData': '0' };
  if (st.ref) hd.Referer = st.ref;
  try { r = await fetch(target.href, { headers: hd, signal: ctl.signal }); }
  catch { if (!res.headersSent) json(res, 502, { error: 'upstream' }); return true; }
  if (!r.ok) { json(res, 502, { error: `upstream HTTP ${r.status}` }); return true; }
  const ct = r.headers.get('content-type') || '';
  if (/mpegurl/i.test(ct) || /\.m3u8$/i.test(target.pathname)) {
    const base = r.url || target.href;
    const prox = (u) => { const abs = new URL(u, base); if (extraHosts.size < 2048) extraHosts.add(abs.host); return `stream?id=${encodeURIComponent(st.id)}&u=${encodeURIComponent(abs.href)}`; };
    const txt = (await r.text()).split('\n').map((line) => {
      const L = line.trim(); if (!L) return line;
      return L.startsWith('#') ? line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${prox(u)}"`) : prox(L);
    }).join('\n');
    res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' });
    res.end(txt);
    return true;
  }
  // 소리 조각·연속 스트림 — 쌓지 않고 그대로 흘려 보낸다
  const h = { 'Content-Type': ct || (st.video ? 'video/mp2t' : 'audio/mpeg'), 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' };
  if (r.headers.get('content-length')) h['Content-Length'] = r.headers.get('content-length');
  res.writeHead(200, h);
  Readable.fromWeb(r.body).on('error', () => res.end()).pipe(res);
  return true;
}
