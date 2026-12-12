// 원본 사이트에서만 보이던 카메라의 실제 영상을 지도 안에서 재생 (2026-12-13)
// SkylineWebcams·EarthCam 등은 자기 사이트 밖 재생(iframe)을 막아 두었지만, 페이지 안에 실제 영상 주소(HLS m3u8)가 있다.
// 사용자가 카메라를 열 때 서버가 그 페이지를 한 번 읽어 영상 주소를 찾고(GET /api/cctv/stream?page=),
// 영상은 서버가 원본 사이트 주소(Referer)를 붙여 대신 받아 넘겨준다(GET /api/cctv/hls?u=).
// 토큰이 붙은 주소는 받은 쪽 IP 에 묶이는 경우가 있어 브라우저가 직접 받지 않고 서버가 끝까지 중계한다.
import dns from 'node:dns/promises';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import net from 'node:net';
import { Readable } from 'node:stream';

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const YT_URL = /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/;
const YT_EMBED = /youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})/;
const M3U8 = /https?:\/\/[^"'\s<>()]+?\.m3u8(?:\?[^"'\s<>()]*)?/g;

// 영상 조각을 받아도 되는 호스트 → 붙일 Referer. 이 서버가 페이지에서 직접 찾은 곳만 들어간다(아무 주소나 중계하지 않게)
const streamHosts = new Map();
const KNOWN = [[/(^|\.)skylinewebcams\.com$/, 'https://www.skylinewebcams.com/'], [/(^|\.)earthcam\.com$/, 'https://www.earthcam.com/']];
function refererFor(host) {
  if (streamHosts.has(host)) return streamHosts.get(host);
  for (const [re, ref] of KNOWN) if (re.test(host)) return ref;
  return null;
}
function allow(host, referer) { if (streamHosts.size > 2000) streamHosts.clear(); streamHosts.set(host, referer); }

// 내부망 주소로 가는 요청은 막는다(페이지 주소를 바깥에서 넣을 수 있으므로)
const PRIVATE = [/^10\./, /^127\./, /^169\.254\./, /^172\.(1[6-9]|2\d|3[01])\./, /^192\.168\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, /^0\./, /^::1$/, /^f[cd]/i, /^fe80/i];
async function publicUrl(u) {
  let t; try { t = new URL(u); } catch { return null; }
  if (!/^https?:$/.test(t.protocol)) return null;
  const ips = net.isIP(t.hostname) ? [t.hostname] : (await dns.lookup(t.hostname, { all: true }).catch(() => [])).map((a) => a.address);
  if (!ips.length || ips.some((ip) => PRIVATE.some((re) => re.test(ip)))) return null;
  return t;
}

// 같은 사이트 페이지는 한 줄로 세워 0.8초 간격으로 읽는다 — 동시 보기로 여러 대를 한꺼번에 열면 Skyline 이 429(너무 많은 요청)로 막았다
const lanes = new Map();
function inLane(host, fn) {
  const prev = lanes.get(host) || Promise.resolve();
  const run = prev.then(fn, fn);
  lanes.set(host, run.catch(() => {}).then(() => new Promise((ok) => setTimeout(ok, 800))));
  return run;
}
async function getText(u, referer, ms = 12_000) {
  const t = await publicUrl(u); if (!t) throw new Error('blocked url');
  return inLane(t.host, async () => {
    for (let i = 0; ; i++) {
      try { return await getTextOnce(t, referer, ms); } catch (e) {
        if (i >= 1 || !/HTTP 429/.test(e.message)) throw e;
        await new Promise((ok) => setTimeout(ok, 2500));
      }
    }
  });
}
async function getTextOnce(t, referer, ms) {
  const r = await fetch(t, { headers: { 'User-Agent': UA, 'Accept-Language': 'en;q=0.9', ...(referer ? { Referer: referer } : {}) }, redirect: 'follow', signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const len = Number(r.headers.get('content-length') || 0);
  if (len > 4_000_000) throw new Error('too big');
  return { text: (await r.text()).slice(0, 3_000_000), url: r.url };
}
const unesc = (s) => s.replace(/\\\//g, '/').replace(/&amp;/g, '&');

/** m3u8 주소가 실제로 재생 목록을 주는지(그리고 저작권 경고 화면이 아닌지) 확인 */
async function playable(u, referer) {
  try {
    const { text } = await getText(u, referer, 8000);
    return text.startsWith('#EXTM3U') && !/copyright_violation|forbidden/i.test(text);
  } catch { return false; }
}
const proxied = (u) => `hls?u=${encodeURIComponent(u)}`;
function hlsResult(u, referer) {
  allow(new URL(u).host, referer);
  return { type: 'hls', url: `api/cctv/${proxied(u)}` }; // BASE_URL 기준 상대 주소
}

/** HTML 한 장에서 영상 찾기 — m3u8 우선, 그다음 유튜브 '끼워넣기' 주소 */
async function scan(html, pageUrl) {
  const referer = new URL(pageUrl).origin + '/';
  const seen = new Set();
  for (const m of unesc(html).matchAll(M3U8)) {
    const u = m[0];
    if (seen.has(u) || seen.size >= 4) continue;
    seen.add(u);
    if (await playable(u, referer)) return hlsResult(u, referer);
  }
  const y = YT_EMBED.exec(html);
  return y ? { type: 'youtube', id: y[1] } : null;
}

async function resolve(page) {
  const y = YT_URL.exec(page);
  if (y) return { type: 'youtube', id: y[1] };
  const host = new URL(page).host;
  const { text: html, url: finalUrl } = await getText(page);

  if (/skylinewebcams\.com$/.test(host)) {
    // 플레이어 설정 source:'livee.m3u8?a=토큰' — livee 는 사이트 밖에서 저작권 경고 화면을 주고, live 가 실제 영상이다
    const m = /source\s*:\s*['"]livee?\.m3u8\?a=([a-z0-9]+)['"]/i.exec(html);
    if (m) {
      const u = `https://hd-auth.skylinewebcams.com/live.m3u8?a=${m[1]}`;
      if (await playable(u, 'https://www.skylinewebcams.com/')) return hlsResult(u, 'https://www.skylinewebcams.com/');
    }
    const v = /videoId\s*:\s*['"]([A-Za-z0-9_-]{11})['"]/.exec(html) || YT_EMBED.exec(html);
    if (v) return { type: 'youtube', id: v[1] };
    return { type: 'none', reason: 'skyline: 영상 주소 없음' };
  }

  if (/earthcam\.com$/.test(host)) {
    const dom = /"html5_streamingdomain"\s*:\s*"([^"]+)"/.exec(html);
    const pth = /"html5_streampath"\s*:\s*"([^"]+)"/.exec(html);
    if (dom && pth) {
      const u = unesc(dom[1]) + unesc(pth[1]);
      if (await playable(u, 'https://www.earthcam.com/')) return hlsResult(u, 'https://www.earthcam.com/');
    }
    const v = /"youtube_?(?:id|video_?id)"\s*:\s*"([A-Za-z0-9_-]{11})"/i.exec(html) || YT_EMBED.exec(html);
    if (v) return { type: 'youtube', id: v[1] };
    return { type: 'none', reason: 'earthcam: 영상 주소 없음' };
  }

  // 그 밖의 웹캠 사이트 — 페이지에서 직접, 없으면 페이지 안 플레이어(iframe) 최대 3개를 한 단계만 따라 들어가 찾는다
  const direct = await scan(html, finalUrl);
  if (direct) return direct;
  const frames = [...html.matchAll(/<iframe[^>]+src=["']([^"']+)["']/gi)].map((m) => { try { return new URL(unesc(m[1]), finalUrl).href; } catch { return null; } })
    .filter((u) => u && /^https?:/.test(u) && !/facebook|twitter|google|doubleclick|ads|disqus|instagram/i.test(u)).slice(0, 3);
  for (const f of frames) {
    const fy = YT_URL.exec(f);
    if (fy) return { type: 'youtube', id: fy[1] };
    try { const { text, url } = await getText(f, finalUrl, 8000); const r = await scan(text, url); if (r) return r; } catch { /* 다음 후보 */ }
  }
  return { type: 'none', reason: '영상 주소를 찾지 못함' };
}

// ── 실제 브라우저로 찾기(2026-12-13) ──
// 자바스크립트 플레이어가 그려야 영상 주소가 생기는 사이트는 위 글자 읽기로 못 찾는다. 호스트의 scripts/cam-sniff.mjs(tsb Chrome)가
// 같은 /state 폴더로 요청을 받아(sniff_queue.json) 결과를 남긴다(cam_sniff.json). 야간 일괄로 미리 찾아 둔 결과도 같은 파일.
const ST = path.dirname(process.env.CCTV_STATE || '/state/cctv_status.json');
const SNIFF_FILE = path.join(ST, 'cam_sniff.json');
const QUEUE_FILE = path.join(ST, 'sniff_queue.json');
const SHOTS = path.join(ST, 'sniff_shots');
let sniffDb = { pages: {} }, sniffMtime = 0, sniffCheck = 0;
function sniffGet(page) {
  if (Date.now() - sniffCheck > 1500) {
    sniffCheck = Date.now();
    try { const m = fs.statSync(SNIFF_FILE).mtimeMs; if (m !== sniffMtime) { sniffDb = JSON.parse(fs.readFileSync(SNIFF_FILE, 'utf8')); sniffMtime = m; } } catch { /* 아직 없음 */ }
  }
  return sniffDb.pages?.[page];
}
function enqueue(page, shot = false) {
  let q = { reqs: [] };
  try { q = JSON.parse(fs.readFileSync(QUEUE_FILE, 'utf8')); } catch { /* 처음 */ }
  const now = Date.now();
  const reqs = (q.reqs || []).filter((r) => now - r.at < 180_000 && !(r.page === page && !!r.shot === shot));
  reqs.push({ page, at: now, ...(shot ? { shot: true } : {}) });
  try { fs.writeFileSync(QUEUE_FILE + '.tmp', JSON.stringify({ reqs: reqs.slice(-60) })); fs.renameSync(QUEUE_FILE + '.tmp', QUEUE_FILE); } catch (e) { console.warn('[camstream] queue', e.message); }
}
const shotFile = (page) => path.join(SHOTS, crypto.createHash('sha1').update(page).digest('hex').slice(0, 16) + '.jpg');

/** 브라우저가 찾아 둔 결과 → 재생 정보. 토큰이 만료됐을 수 있는 영상은 다시 확인하고, 안 되면 새로 찾게 한다 */
async function fromSniff(page, s) {
  if (!s) return null;
  if (s.type === 'youtube') return { type: 'youtube', id: s.id, via: 'browser' };
  if (s.type === 'hls') {
    if (await playable(s.url, s.referer)) return { ...hlsResult(s.url, s.referer), via: 'browser' };
    return null;
  }
  if (s.type === 'mp4' || s.type === 'image' || s.type === 'mjpeg') {
    allow(new URL(s.url).host, s.referer || new URL(page).origin + '/');
    return { type: s.type, url: `api/cctv/${proxied(s.url)}`, via: 'browser' };
  }
  return null;
}

// 같은 페이지를 여러 칸에서 동시에 열어도 한 번만 읽는다. 토큰 주소는 짧게, 못 찾은 결과는 길게 기억
const cache = new Map();
async function resolveWithBrowser(page) {
  const r = await resolve(page).catch((e) => ({ type: 'none', reason: e.message }));
  if (r.type !== 'none') return r;
  const s = sniffGet(page);
  const fresh = s && Date.now() - s.at < 7 * 86400_000;
  const got = fresh ? await fromSniff(page, s) : null;
  if (got) return got;
  // 브라우저도 영상 주소를 못 찾았던 페이지(10분 안) → 화면 중계. 아니면 브라우저에 새로 찾아 달라고 하고 '찾는 중'
  if (s && s.type === 'none' && Date.now() - s.at < 600_000) return { type: 'shot', url: `api/cctv/shot?page=${encodeURIComponent(page)}`, reason: s.reason };
  enqueue(page);
  return { type: 'pending', reason: r.reason };
}
async function resolveCached(page) {
  const hit = cache.get(page);
  if (hit && Date.now() < hit.until) return hit.p;
  const p = resolveWithBrowser(page);
  cache.set(page, { p, until: Date.now() + 60_000 });
  const r = await p;
  cache.set(page, { p: Promise.resolve(r), until: Date.now() + (r.type === 'pending' ? 2_000 : r.type === 'hls' ? 90_000 : r.type === 'youtube' ? 6 * 3600_000 : r.type === 'shot' ? 60_000 : 30 * 60_000) });
  if (cache.size > 3000) cache.delete(cache.keys().next().value);
  return r;
}

export async function camStreamRoute(req, res, url, p, json) {
  if (p === '/api/cctv/stream') {
    const page = url.searchParams.get('page') || '';
    if (!(await publicUrl(page))) return json(res, 400, { type: 'none', reason: 'bad page url' }), true;
    const r = await resolveCached(page);
    json(res, 200, r, { 'Cache-Control': 'no-cache' });
    return true;
  }
  if (p === '/api/cctv/shot') {
    // 화면 중계 — 보는 동안 브라우저가 플레이어 부분을 몇 초마다 찍는다. 이 요청 자체가 '아직 보고 있음' 신호(45초)
    const page = url.searchParams.get('page') || '';
    if (!(await publicUrl(page))) { res.writeHead(400); res.end('bad page'); return true; }
    enqueue(page, true);
    try {
      const f = shotFile(page); const st = fs.statSync(f);
      if (Date.now() - st.mtimeMs > 60_000) throw new Error('old');
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store', 'X-Shot-Age': String(Math.round((Date.now() - st.mtimeMs) / 1000)) });
      fs.createReadStream(f).pipe(res);
    } catch { res.writeHead(202, { 'Cache-Control': 'no-store' }); res.end('starting'); }
    return true;
  }
  if (p === '/api/cctv/hls') {
    let t; try { t = new URL(url.searchParams.get('u') || ''); } catch { res.writeHead(400); res.end('bad url'); return true; }
    const referer = refererFor(t.host);
    if (!/^https?:$/.test(t.protocol) || !referer) { res.writeHead(403); res.end('host not allowed'); return true; }
    // 시간 제한은 응답 머리까지만 — 끝없이 이어지는 MJPEG·긴 mp4 는 보는 동안 계속 받아야 한다. 창을 닫으면 원본 연결도 끊는다
    const ac = new AbortController(); const tm = setTimeout(() => ac.abort(), 20_000);
    res.on('close', () => ac.abort());
    const r = await fetch(t, { headers: { 'User-Agent': UA, Referer: referer, Origin: referer.replace(/\/$/, ''), ...(req.headers.range ? { Range: req.headers.range } : {}) }, signal: ac.signal })
      .finally(() => clearTimeout(tm));
    if (!r.ok) { res.writeHead(r.status === 404 ? 404 : 502); res.end(`upstream HTTP ${r.status}`); return true; }
    const ct = r.headers.get('content-type') || '';
    if (/mpegurl/i.test(ct) || /\.m3u8$/i.test(t.pathname)) {
      // 재생 목록 안의 주소(하위 목록·영상 조각·암호 키)를 모두 이 중계 주소로 바꾼다
      const prox = (u) => { const abs = new URL(u, r.url || t).href; allow(new URL(abs).host, referer); return proxied(abs); };
      const body = (await r.text()).split('\n').map((line) => {
        const L = line.trim(); if (!L) return line;
        return L.startsWith('#') ? line.replace(/URI="([^"]+)"/g, (_, u) => `URI="${prox(u)}"`) : prox(L);
      }).join('\n');
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl', 'Cache-Control': 'no-cache' });
      res.end(body);
      return true;
    }
    const pass = Object.fromEntries(['content-length', 'content-range', 'accept-ranges'].map((h) => [h, r.headers.get(h)]).filter(([, v]) => v));
    res.writeHead(r.status === 206 ? 206 : 200, { 'Content-Type': ct || 'video/mp2t', ...pass, 'Cache-Control': /image/.test(ct) ? 'no-store' : 'max-age=30' });
    Readable.fromWeb(r.body).on('error', () => res.destroy()).pipe(res);
    return true;
  }
  return false;
}
