// 원본 사이트 카메라 영상 찾기 — 실제 브라우저(tsb)로 (2026-12-13)
// 서버(camstream.mjs)는 페이지 글자만 읽어 영상 주소를 찾는다. 자바스크립트가 플레이어를 그려야 주소가 생기는 사이트
// (myearthcam·feratel·joada·viewsurf 등)는 거기서 못 찾는다 → 이 스크립트가 진짜 Chrome 으로 페이지를 열고
// 브라우저가 실제로 받아 간 영상 주소(m3u8·mp4·mjpeg·유튜브)를 기록한다. 그것도 없으면 '화면 중계'(플레이어 부분 화면을 몇 초마다 찍어 보냄).
//
// 실행:  MODE=watch tsb nodejs < scripts/cam-sniff.mjs   — 상시(systemd user 서비스). 서버가 넣은 요청을 바로 처리 + 화면 중계
//        MODE=batch MAX_MIN=240 tsb nodejs < scripts/cam-sniff.mjs — 야간 일괄. 페이지만 있는 카메라 전부를 미리 점검(7일 지난 것만)
// 주고받는 파일(컨테이너 /state = 호스트 GV_STATE_DIR):
//   cam_sniff.json   { pages: { <페이지>: { type, url?, id?, referer?, at, w?, h? } } }  ← 이 스크립트가 씀
//   sniff_queue.json { reqs: [{ page, at, shot? }] }                                  ← 서버가 씀(요청), 이 스크립트는 읽기만
//   sniff_shots/<해시>.jpg                                                            ← 화면 중계 사진
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ST = process.env.GV_STATE_DIR || `${process.env.HOME}/.anima/state/geovision`;
const OUT = path.join(ST, 'cam_sniff.json');
const QUEUE = path.join(ST, 'sniff_queue.json');
const SHOTS = path.join(ST, 'sniff_shots');
const MODE = process.env.MODE || 'watch';
const MAX_MIN = Number(process.env.MAX_MIN || 240);
const STALE_DAYS = Number(process.env.STALE_DAYS || 7);
fs.mkdirSync(SHOTS, { recursive: true });

let TASK = null; // 지금 쓰는 task space — 누르기로 뜬 새 창(광고)을 닫는 데 쓴다
const log = (...a) => console.log(new Date().toISOString().slice(0, 19), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
function writeJson(f, v) { fs.writeFileSync(f + '.tmp', JSON.stringify(v)); fs.renameSync(f + '.tmp', f); }

// 결과 저장 — 일괄·상시 두 프로세스가 같은 파일을 쓰므로 쓰기 직전에 다시 읽어 합친다
function saveResult(page, r) {
  const db = readJson(OUT, { pages: {} });
  db.pages[page] = { ...r, at: Date.now() };
  db.updatedAt = Date.now();
  writeJson(OUT, db);
}

const AD = /doubleclick|googlesyndication|googletagmanager|google-analytics|facebook|twitter|disqus|instagram|adservice|adnxs|criteo|taboola|outbrain|amazon-adsystem|2mdn\.net|imasdk|recaptcha|cookie|consent|about:blank|addthis|sharethis|hotjar|clarity\.ms/i;
const YT = /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/;

/** 지금 열린 탭이 받아 간 자원·화면 요소에서 영상 후보를 모은다 */
async function collect(page) {
  return page.evaluate(() => {
    const res = performance.getEntriesByType('resource').map((e) => e.name);
    const vids = [...document.querySelectorAll('video')].map((v) => ({ src: v.currentSrc || v.src || '', w: v.videoWidth, h: v.videoHeight }));
    const frames = [...document.querySelectorAll('iframe')].map((f) => ({ src: f.src, a: f.getBoundingClientRect().width * f.getBoundingClientRect().height })).filter((f) => f.src);
    // 큰 사진 중 '웹캠 사진'으로 보이는 것(주소에 cam·webcam·snapshot 등) — 사진형 웹캠은 이게 실물이다
    const imgs = [...document.querySelectorAll('img')].filter((i) => i.naturalWidth >= 480 && i.naturalHeight >= 270)
      .map((i) => ({ src: i.currentSrc || i.src, w: i.naturalWidth, h: i.naturalHeight }));
    const html = document.documentElement.outerHTML.slice(0, 2_000_000);
    return { res, vids, frames, imgs, url: location.href, html };
  });
}

/** 화면에서 '플레이어'로 보이는 요소 하나를 골라 화면 안으로 가져오고, 화면 기준 위치를 돌려준다.
 *  video > (광고 아닌) iframe > canvas > 사진 순, 16:9 근처 비율·큰 것 우선. data: 자리표시 사진·광고는 뺀다 */
async function pickPlayer(page) {
  const AD_SRC = AD.source;
  return page.evaluate((adSrc) => {
    const ad = new RegExp(adSrc, 'i');
    const rank = { VIDEO: 4, IFRAME: 3, CANVAS: 2, IMG: 1 };
    const els = [...document.querySelectorAll('video,iframe,canvas,img')].filter((e) => {
      const src = e.currentSrc || e.src || '';
      if (/^data:/.test(src) || ad.test(src)) return false;
      const b = e.getBoundingClientRect(); const r = b.width / Math.max(b.height, 1);
      const st = getComputedStyle(e);
      return b.width >= 320 && b.height >= 180 && r > 1.1 && r < 2.6 && st.visibility !== 'hidden' && st.display !== 'none';
    }).map((e) => { const b = e.getBoundingClientRect(); return { e, score: rank[e.tagName] * 1e7 + b.width * b.height }; }).sort((a, b) => b.score - a.score);
    if (!els.length) return null;
    const el = els[0].e;
    el.scrollIntoView({ block: 'center' });
    const b = el.getBoundingClientRect();
    // x·y = 화면 기준(누르기용), px·py = 문서 기준(화면 찍기 clip 용 — CDP 는 스크롤을 더한 좌표를 쓴다)
    const x = Math.max(0, b.x), y = Math.max(0, b.y);
    return { x, y, px: x + scrollX, py: y + scrollY, width: Math.min(b.width, innerWidth), height: Math.min(b.height, innerHeight), tag: el.tagName };
  }, AD_SRC);
}

/** 플레이어 위의 '재생' 버튼 요소를 직접 누른다(가운데 누르기가 겉 그림에 막히는 경우) */
async function pressPlay(page) {
  return page.evaluate(() => {
    const c = [...document.querySelectorAll('button,[role=button],a,div,span,svg')].filter((e) => {
      const t = `${e.className?.baseVal ?? e.className ?? ''} ${e.getAttribute('aria-label') || ''} ${e.title || ''} ${e.id || ''}`;
      const b = e.getBoundingClientRect();
      return /play|start|lecture|abspielen|reproducir|riproduci|再生/i.test(t) && !/playlist|display|replay|autoplay/i.test(t) && b.width >= 20 && b.width <= 400 && b.height >= 20;
    });
    const el = c[0]; if (!el) return false;
    el.scrollIntoView({ block: 'center' });
    (el.closest('button,[role=button],a') || el).dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    return true;
  });
}

async function playlistOk(u, referer) {
  try {
    const r = await fetch(u, { headers: { Referer: referer, Origin: new URL(referer).origin, 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/131.0' }, signal: AbortSignal.timeout(8000) });
    if (!r.ok) return false;
    const t = (await r.text()).slice(0, 4000);
    return t.startsWith('#EXTM3U') && !/copyright_violation|forbidden/i.test(t);
  } catch { return false; }
}

/** 페이지 한 장(과 그 안의 플레이어 iframe 2단계까지)에서 영상 찾기 */
async function sniff(page, url, depth = 0, referer = null) {
  await page.goto(url, { timeout: 25_000, waitUntil: 'domcontentloaded', ...(referer ? { referer } : {}) });
  await page.waitForTimeout(depth ? 5000 : 6000);
  let c = await collect(page);
  const anyMedia = (x) => x.res.some((n) => /\.m3u8|\.mp4|\.webm|mjpe?g/i.test(n) && !AD.test(n)) || x.vids.some((v) => v.w > 0);
  if (!anyMedia(c)) {
    // '눌러야 재생되는' 플레이어(재생 버튼 겹침) — 가운데를 한 번 누르고 다시 본다. 새 창(광고)이 뜨면 닫는다
    try {
      const pl = await pickPlayer(page);
      if (pl) {
        const rc = await page.mouse.click(pl.x + pl.width / 2, pl.y + pl.height / 2);
        for (const pop of rc?.popups || []) { try { await TASK.page(typeof pop === 'string' ? pop : pop.label).close(); } catch { /* 무시 */ } }
        await page.waitForTimeout(3000);
        c = await collect(page);
        if (!anyMedia(c)) { await pressPlay(page); await page.waitForTimeout(4000); c = await collect(page); }
      }
    } catch { /* 누르기 실패 — 그대로 */ }
  }
  const ref = new URL(c.url).origin + '/';
  const m3u8 = [...new Set(c.res.filter((n) => /\.m3u8(\?|$)/i.test(n) && !AD.test(n)))];
  // 하위 목록(chunklist)보다 상위 목록(playlist/master)을 먼저
  m3u8.sort((a, b) => (/chunklist|media_|_\d+\.m3u8/i.test(a) ? 1 : 0) - (/chunklist|media_|_\d+\.m3u8/i.test(b) ? 1 : 0));
  for (const u of m3u8.slice(0, 4)) if (await playlistOk(u, ref)) return { type: 'hls', url: u, referer: ref };
  const v = c.vids.find((x) => /^https?:/.test(x.src) && x.w > 0);
  if (v) return { type: /\.m3u8/i.test(v.src) ? 'hls' : 'mp4', url: v.src, referer: ref, w: v.w, h: v.h };
  const mp4 = c.res.find((n) => /\.(mp4|webm)(\?|$)/i.test(n) && !AD.test(n));
  if (mp4 && c.vids.some((x) => x.w > 0)) return { type: 'mp4', url: mp4, referer: ref };
  const mj = c.res.find((n) => /mjpe?g|faststream|video\.cgi|nphMotionJpeg/i.test(n) && !AD.test(n));
  if (mj) return { type: 'mjpeg', url: mj, referer: ref };
  const yt = YT.exec(c.frames.map((f) => f.src).join(' ')) || YT.exec(c.html);
  if (yt) return { type: 'youtube', id: yt[1] };
  // 플레이어 iframe 안으로(광고 제외, 큰 것부터) — 그 iframe 주소를 직접 열면 같은 방법으로 찾을 수 있다
  if (depth < 2) {
    const fr = c.frames.filter((f) => /^https?:/.test(f.src) && !AD.test(f.src)).sort((a, b) => b.a - a.a).slice(0, 2);
    for (const f of fr) {
      try { const r = await sniff(page, f.src, depth + 1, c.url); if (r.type !== 'none' && r.type !== 'image') return r; } catch { /* 다음 */ }
    }
  }
  // 사진형 웹캠 — 주소에 웹캠다운 말이 있는 큰 사진
  const img = c.imgs.filter((i) => /cam|snap|live|image\.jpg|current|latest|bild|kamera|camera/i.test(i.src) && !/logo|banner|header|heads|background|thumb/i.test(i.src))
    .sort((a, b) => b.w * b.h - a.w * a.h)[0];
  if (img) return { type: 'image', url: img.src, referer: ref, w: img.w, h: img.h };
  return { type: 'none', reason: depth ? 'iframe 안에도 영상 없음' : '영상 없음' };
}

// ── 화면 중계: 찾지 못한 페이지는 플레이어 부분을 몇 초마다 찍어 보낸다 ──
const shotTabs = new Map(); // page → { label, until, clip, next }
async function shotLoop(task) {
  const q = readJson(QUEUE, { reqs: [] });
  const want = q.reqs.filter((r) => r.shot && Date.now() - r.at < 45_000);
  for (const r of want) {
    if (shotTabs.has(r.page)) { shotTabs.get(r.page).until = r.at + 45_000; continue; }
    if (shotTabs.size >= 3) continue; // 동시에 3곳까지
    let tab, label;
    try {
      tab = await task.newPage(); // 새 탭(p2, p3 …) — 이름을 붙여 열 수는 없고 다음 빈 번호가 붙는다
      label = 'shot';
      await tab.goto(r.page, { timeout: 25_000, waitUntil: 'domcontentloaded' });
      await tab.waitForTimeout(5000);
      const pl = await pickPlayer(tab);
      if (pl) { try { await tab.mouse.click(pl.x + pl.width / 2, pl.y + pl.height / 2); await tab.waitForTimeout(1500); await pressPlay(tab); await tab.waitForTimeout(1500); } catch { /* 무시 */ } }
      const clip = pl;
      shotTabs.set(r.page, { tab, label, until: r.at + 45_000, clip, file: path.join(SHOTS, `${hash(r.page)}.jpg`) });
      log('[shot] 시작', r.page);
    } catch (e) { log('[shot] 실패', r.page, e.message); try { await tab?.close(); } catch { /* 무시 */ } }
  }
  for (const [pg, s] of shotTabs) {
    if (Date.now() > s.until) { try { await s.tab.close(); } catch { /* 이미 닫힘 */ } shotTabs.delete(pg); log('[shot] 끝', pg); continue; }
    try {
      const vis = await pickPlayer(s.tab);
      const clip = vis ? { x: vis.px, y: vis.py, width: vis.width, height: vis.height, scale: Math.min(1, 960 / vis.width) } : undefined;
      const r = await s.tab.cdp('Page.captureScreenshot', { format: 'jpeg', quality: 62, ...(clip ? { clip } : {}) });
      fs.writeFileSync(s.file + '.tmp', Buffer.from(r.data, 'base64')); fs.renameSync(s.file + '.tmp', s.file);
    } catch (e) { log('[shot] 찍기 실패', e.message); }
  }
}

async function watch() {
  const task = await taskSpace('gv-cam-sniff'); TASK = task;
  const page = task.page('p1');
  const doneAt = new Map(); // 같은 요청을 짧은 시간에 반복 처리하지 않게
  log('[watch] 시작');
  for (;;) {
    const q = readJson(QUEUE, { reqs: [] });
    const todo = q.reqs.filter((r) => !r.shot && Date.now() - r.at < 120_000 && (doneAt.get(r.page) || 0) < r.at).sort((a, b) => b.at - a.at)[0];
    if (todo) {
      const t0 = Date.now();
      let r;
      // 한 건이 75초를 넘기면 브라우저 연결이 꼬인 것 — 프로세스를 끝내 systemd 가 새로 띄우게 한다(12/13 첫 요청에서 멈춘 적 있음)
      const guard = setTimeout(() => { log('[watch] 75초 초과 — 재시작'); saveResult(todo.page, { type: 'none', reason: '시간 초과' }); process.exit(3); }, 75_000);
      try { r = await sniff(page, todo.page); } catch (e) { r = { type: 'none', reason: e.message.slice(0, 120) }; }
      clearTimeout(guard);
      saveResult(todo.page, r);
      doneAt.set(todo.page, Date.now());
      log('[watch]', r.type, `${Date.now() - t0}ms`, todo.page);
      try { await page.goto('about:blank'); } catch { /* 무시 */ }
    }
    await shotLoop(task);
    if (doneAt.size > 2000) doneAt.clear();
    if (Date.now() - (globalThis.__beat || 0) > 600_000) { globalThis.__beat = Date.now(); log('[watch] 대기 중'); }
    await sleep(todo ? 200 : 1500);
  }
}

async function batch() {
  const ext = readJson(path.join(ST, 'extcams.json'), { cams: [] });
  const db = readJson(OUT, { pages: {} });
  // 페이지만 있고 영상(hls·유튜브·영상 조각)이 없는 관광·웹캠 카메라 — 도로청 사진 카메라(imageUrl 이 실물)는 뺀다
  const SKIP_SRC = new Set(['skyline', 'earthcam']); // 이 둘은 서버가 페이지 글자만으로 이미 찾는다(20/20, 18/20)
  const pages = [...new Set(ext.cams.filter((c) => c.pageUrl && !c.embedUrl && !c.hlsUrl && !c.videoUrl && !SKIP_SRC.has(c.src) && (!c.imageUrl || c.src === 'earthcamdir'))
    .map((c) => c.pageUrl))].filter((p) => !YT.test(p));
  const stale = pages.filter((p) => !db.pages[p] || Date.now() - db.pages[p].at > STALE_DAYS * 86400_000);
  log(`[batch] 대상 ${pages.length} · 점검 필요 ${stale.length}`);
  const task = await taskSpace('gv-cam-sniff-batch'); TASK = task;
  let page = task.page('p1');
  const t0 = Date.now(); const cnt = {};
  for (const [i, p] of stale.entries()) {
    if (Date.now() - t0 > MAX_MIN * 60_000) { log('[batch] 시간 끝 — 다음 실행이 이어감'); break; }
    let r;
    // 한 페이지가 90초를 넘기면 그 탭을 버리고 새 탭으로 계속
    const late = new Promise((_, no) => setTimeout(() => no(new Error('시간 초과')), 90_000));
    try { r = await Promise.race([sniff(page, p), late]); } catch (e) {
      r = { type: 'none', reason: e.message.slice(0, 120) };
      if (e.message === '시간 초과') { try { await page.close(); } catch { /* 무시 */ } page = await task.newPage(); }
    }
    saveResult(p, r);
    cnt[r.type] = (cnt[r.type] || 0) + 1;
    if (i % 25 === 0) log(`[batch] ${i}/${stale.length}`, JSON.stringify(cnt));
  }
  log('[batch] 끝', JSON.stringify(cnt));
  await task.finish({ keep: [] });
}

if (MODE === 'batch') await batch();
else if (MODE === 'one') { const task = await taskSpace('gv-cam-sniff-one'); TASK = task; const r = await sniff(task.page('p1'), process.env.PAGE); console.log(JSON.stringify(r)); await task.finish({ keep: [] }); }
else await watch();
