// 전세계 뉴스 TV 실시간 방송 (2026-12-13) — 왼쪽 메뉴 [뉴스·라디오] 카드의 '뉴스' 탭.
// 출처: iptv-org(github.com/iptv-org) 공개 채널 DB — 누구나 쓰는 무료 목록(퍼블릭 도메인), 방송사가 공개한 HLS 주소만 모은다.
// 12시간마다: ① 뉴스 분류 채널 + 이름으로 고른 주요 뉴스 채널(YTN 처럼 '종합'으로 분류된 것) ② 스트림을 한 번 열어
// 지금 나오는 라이브인지 확인(VOD·끊김 제외) ③ 채널당 하나만 남겨 /state/news_tv.json 저장.
// 서버가 한국(max)에 있어 '국가 제한' 방송도 여기서 열리면 사용자도 열린다고 본다.
// http 전용·CORS 닫힘·특정 헤더가 필요한 방송은 radio.mjs 의 중계(proxyStream)로 흘려 보낸다.
import fs from 'node:fs';
import path from 'node:path';
import { probe, pool, countryCentroids, httpsUrl, proxyStream } from './radio.mjs';

const STATE_DIR = path.dirname(process.env.CCTV_STATE || '/state/cctv_status.json');
const DB_FILE = path.join(STATE_DIR, 'news_tv.json');
const REFRESH_MS = 12 * 3600_000;
const API = 'https://iptv-org.github.io/api';
const UA = 'GeoVision/1.0';

// '종합'으로 분류돼 있어도 사실상 뉴스 채널인 것 + 주요 국제 뉴스 — 목록 맨 위(major)에 둔다
const MAJOR_RE = /\b(ytn|연합뉴스|yonhap|kbs news|mbc news|sbs news|jtbc|채널a|mbn|tv ?chosun|arirang|al ?jazeera|bbc (world )?news|sky news|dw\b|deutsche welle|france ?24|euronews|cnn|cnbc|bloomberg|abc news|cbs news|nbc news|msnbc|fox news|newsmax|cgtn|nhk world|trt world|wion|ndtv|rt news|cna\b|channel newsasia|abc australia|9news|7news|cbc news|ctv news|global news|tagesschau|welt\b|n-tv|phoenix|rai ?news|tg24|sky tg24|bfm ?tv|franceinfo|lci\b|cnews|i24|kan news|al arabiya|asharq|sky news arabia|ntv\b|haberturk|tvn24|ct24|24h\b|telemundo|univision|teleSUR|globonews|cnn brasil|record news|n\+|milenio|tvn chile|24 horas|tv5monde|press tv|geo news|ary news|dunya news|samaa|berita|metro ?tv|tvone|kompas|abs-cbn news|anc\b|gma news|vtv|thai pbs|nbt|tvbs|ebc|setn|cti|ftv news|phoenix info|now news|rthk|i-cable|nhk|tbs news|fnn|ann news|ntv news|tv asahi)\b/i;
const NOT_NEWS_RE = /\b(shop|music|kids|sport|movie|cinema|religio|church|gospel|quran|bible)\b/i;

let db = { updatedAt: 0, counts: {}, channels: [] };
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { /* 첫 실행 */ }
let byId = new Map(db.channels.map((c) => [c.id, c]));
let body = null;

async function getJson(name) {
  const r = await fetch(`${API}/${name}.json`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120_000) });
  if (!r.ok) throw new Error(`${name} HTTP ${r.status}`);
  return r.json();
}

// iptv-org 는 영국을 UK 로 쓴다
const ccFix = (cc) => { const c = (cc || '').toUpperCase(); return c === 'UK' ? 'GB' : c; };
const QUAL = (q) => Number(String(q || '').replace(/\D/g, '')) || 0;

let running = false;
export async function refreshNewsTv() {
  if (running) return; running = true;
  const t0 = Date.now();
  try {
    const [channels, streams] = await Promise.all([getJson('channels'), getJson('streams')]);
    let logos = [];
    try { logos = await getJson('logos'); } catch { /* 로고 없이도 동작 */ }
    const logoOf = new Map();
    for (const l of logos) if (l.channel && /^https:/i.test(l.url || '') && !logoOf.has(l.channel)) logoOf.set(l.channel, l.url);

    const pick = new Map();
    for (const c of channels) {
      if (c.closed || c.is_nsfw) continue;
      const isNews = (c.categories || []).includes('news');
      const major = MAJOR_RE.test(c.name) && !NOT_NEWS_RE.test(c.name);
      if (isNews || major) pick.set(c.id, { c, major });
    }
    // 채널마다 후보 스트림(좋은 것부터) — https·높은 화질 우선
    const cand = new Map();
    for (const s of streams) {
      if (!s.channel || !pick.has(s.channel) || !/^https?:\/\//i.test(s.url || '')) continue;
      (cand.get(s.channel) || cand.set(s.channel, []).get(s.channel)).push(s);
    }
    for (const arr of cand.values()) arr.sort((a, b) => (/^https:/i.test(b.url) - /^https:/i.test(a.url)) || QUAL(b.quality) - QUAL(a.quality));
    const c = { candidates: pick.size, withStream: cand.size };
    console.log(`[newstv] 뉴스 채널 ${pick.size}개 중 스트림 있는 ${cand.size}개 확인 시작`);

    const ok = [];
    let done = 0, dead = 0, vod = 0, proxied = 0;
    await pool([...cand.entries()], 20, async ([id, arr]) => {
      if (++done % 200 === 0) console.log(`[newstv] 확인 ${done}/${cand.size}`);
      for (const s of arr.slice(0, 3)) {
        const extra = {};
        if (s.user_agent) extra['User-Agent'] = s.user_agent;
        if (s.referrer) extra.Referer = s.referrer;
        let url = s.url, p;
        if (/^http:/i.test(url)) {
          p = await probe(httpsUrl(url), true, extra);
          if (p.ok) url = httpsUrl(url); else p = await probe(url, true, extra);
        } else p = await probe(url, true, extra);
        if (!p.ok) { if (p.vod) vod++; continue; }
        if (!p.hls) continue; // 영상은 HLS 만(브라우저 재생)
        const px = /^http:/i.test(url) || !p.cors || s.user_agent || s.referrer ? 1 : 0;
        if (px) proxied++;
        ok.push({ id, s, url, px });
        return;
      }
      dead++;
    });
    Object.assign(c, { liveVerified: ok.length, deadDropped: dead, vodDropped: vod, viaServer: proxied });

    // 위치 — 채널에는 나라만 있다 → 나라 중심 주변에 해바라기 배치(대략 위치)
    const cents = countryCentroids();
    const n = {};
    const out = [];
    for (const { id, s, url, px } of ok) {
      const { c: ch, major } = pick.get(id);
      const cc = ccFix(ch.country);
      const base = cents[cc];
      let lat = null, lng = null;
      if (base) {
        const k = n[cc] = (n[cc] || 0) + 1;
        const ang = k * 2.399963, rad = 0.3 * Math.sqrt(k);
        lat = +(base[0] + rad * Math.sin(ang)).toFixed(4);
        lng = +(base[1] + rad * Math.cos(ang) / Math.max(0.3, Math.cos(base[0] * Math.PI / 180))).toFixed(4);
      }
      const row = {
        id, n: ch.name, cc, lat, lng, u: url, px, q: s.quality || '', lb: (s.labels || []).join(','),
        hp: /^https?:\/\//i.test(ch.website || '') ? ch.website : '', logo: logoOf.get(id) || '', major: major ? 1 : 0, video: 1,
      };
      if (s.user_agent) row.ua = s.user_agent;
      if (s.referrer) row.ref = s.referrer;
      out.push(row);
    }
    out.sort((a, b) => b.major - a.major || a.n.localeCompare(b.n));
    Object.assign(c, { final: out.length, tookSec: Math.round((Date.now() - t0) / 1000) });
    db = { ...db, updatedAt: Date.now(), source: 'iptv-org', counts: { ...c, youtubeLive: db.yt?.length || 0 }, channels: out };
    byId = new Map(out.map((x) => [x.id, x]));
    body = null;
    await fs.promises.writeFile(DB_FILE + '.tmp', JSON.stringify(db));
    await fs.promises.rename(DB_FILE + '.tmp', DB_FILE);
    console.log('[newstv] 갱신', JSON.stringify(c));
  } catch (e) { console.error('[newstv] 갱신 실패', e.message); }
  finally { running = false; }
}

// ── 유튜브 공식 24시간 뉴스 생방송 (2026-12-13) ─────────────────────────────
// iptv-org 에 없는 한국 뉴스(YTN·연합뉴스TV·지상파 뉴스)와 주요 국제 뉴스는 방송사가 유튜브에 공식으로 24시간 생중계한다.
// 생방송 영상 주소(videoId)는 방송이 다시 시작되면 바뀌므로 3시간마다 채널의 /live 페이지에서 지금 영상을 다시 찾는다.
// 지금 생방송이 아니거나 다른 사이트 재생을 막은 채널은 목록에서 뺀다.
const YT_CHANNELS = [
  // [유튜브 핸들, 보여 줄 이름, 나라]
  ['ytnnews24', 'YTN', 'KR'], ['yonhapnewstv23', '연합뉴스TV', 'KR'], ['MBCNEWS11', 'MBC 뉴스', 'KR'], ['sbsnews8', 'SBS 뉴스', 'KR'],
  ['KBSnews', 'KBS 뉴스', 'KR'], ['jtbc_news', 'JTBC 뉴스', 'KR'], ['tvchosunnews', 'TV조선 뉴스', 'KR'], ['channelA-news', '채널A 뉴스', 'KR'],
  ['MBN_News', 'MBN 뉴스', 'KR'], ['arirangnews', '아리랑 뉴스', 'KR'],
  ['tbsnewsdig', 'TBS NEWS DIG', 'JP'], ['ANNnewsCH', 'ANN ニュース', 'JP'], ['ntvnews', '日テレNEWS', 'JP'], ['FNNnewsCH', 'FNN プライムオンライン', 'JP'],
  ['weathernews', 'ウェザーニュース', 'JP'], ['NHKWORLDJAPAN', 'NHK WORLD-JAPAN', 'JP'],
  ['ABCNews', 'ABC News', 'US'], ['NBCNews', 'NBC News', 'US'], ['CBSNews', 'CBS News', 'US'], ['LiveNOWfromFOX', 'LiveNOW from FOX', 'US'],
  ['CNBCtelevision', 'CNBC', 'US'], ['markets', 'Bloomberg', 'US'],
  ['SkyNews', 'Sky News', 'GB'], ['GBNewsOnline', 'GB News', 'GB'],
  ['aljazeeraenglish', 'Al Jazeera English', 'QA'], ['aljazeera', 'الجزيرة', 'QA'],
  ['dwnews', 'DW News', 'DE'], ['WELTNachrichtensender', 'WELT', 'DE'],
  ['France24_en', 'France 24 English', 'FR'], ['FRANCE24', 'France 24', 'FR'], ['euronews', 'Euronews', 'FR'],
  ['channelnewsasia', 'CNA', 'SG'], ['WION', 'WION', 'IN'], ['NDTV', 'NDTV', 'IN'], ['IndiaToday', 'India Today', 'IN'],
  ['abcnewsaustralia', 'ABC News Australia', 'AU'], ['trtworld', 'TRT World', 'TR'], ['CGTNOfficial', 'CGTN', 'CN'],
  ['TVBSNEWS01', 'TVBS 新聞', 'TW'], ['i24NEWS_EN', 'i24NEWS', 'IL'],
  // 싱가포르 (2026-12-31 사용자 요청) — 네 번째 값 1 = 행사 방송 채널(아래 ytEventLive)
  ['MediacorpEntertainment', 'Mediacorp Entertainment', 'SG', 1], ['marinabaysg', 'Marina Bay Singapore', 'SG', 1],
];
// 다른 사이트 안에서 재생하는 것을 막아 둔 공식 생방송 — 우회하지 않고 누르면 그 사이트가 열린다(ext)
const EXT_CHANNELS = [
  ['mewatch-ch5', 'Channel 5 (mewatch)', 'SG', 'https://www.mewatch.sg/channels/Channel-5-97098'],
  ['mewatch-live', 'mewatch (Channel 5 · 8 · U · CNA · Suria · Vasantham)', 'SG', 'https://www.mewatch.sg/list/Watch-Live-202470'],
].map(([id, n, cc, ext]) => ({ id: `ext:${id}`, n, cc, lat: null, lng: null, u: '', ext, px: 0, q: '', lb: '', hp: ext, logo: '', major: 1, video: 1 }));
const YT_REFRESH_MS = 3 * 3600_000;

async function ytLive(handle) {
  const r = await fetch(`https://www.youtube.com/@${encodeURIComponent(handle)}/live`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36', 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) return null;
  const html = await r.text();
  const vid = html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/)?.[1];
  if (!vid || !/"isLiveNow":true/.test(html)) return null;
  if (/"playableInEmbed":false/.test(html)) return null;
  return vid;
}

// 24시간 방송을 늘 켜 두고 행사 때만 따로 생중계하는 채널 — /live 는 24시간 방송 쪽을 주므로
// 라이브 탭에서 지금 방송 중인 것 가운데 '24/7' 이 아닌 것을 먼저 고른다. 없으면 /live 그대로.
async function ytEventLive(handle) {
  const r = await fetch(`https://www.youtube.com/@${encodeURIComponent(handle)}/streams`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36', 'Accept-Language': 'en' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!r.ok) return null;
  const ids = [...new Set([...(await r.text()).matchAll(/"videoId":"([\w-]{11})"/g)].map((m) => m[1]))].slice(0, 4);
  for (const id of ids) {
    const w = await fetch(`https://www.youtube.com/watch?v=${id}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36', 'Accept-Language': 'en' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!w.ok) continue;
    const html = await w.text();
    const title = html.match(/<title>([^<]*)<\/title>/)?.[1] || '';
    if (/"isLiveNow":true/.test(html) && !/"playableInEmbed":false/.test(html) && !/24\s*\/\s*7/.test(title)) return id;
  }
  return null;
}

let ytRunning = false;
export async function refreshNewsYt() {
  if (ytRunning) return; ytRunning = true;
  try {
    const cents = countryCentroids();
    const n = {};
    const out = [];
    let miss = 0;
    await pool(YT_CHANNELS, 4, async ([handle, name, cc, event]) => {
      let vid = null;
      try { vid = (event && await ytEventLive(handle)) || await ytLive(handle); } catch { /* 아래에서 빠짐 */ }
      if (!vid) { miss++; return; }
      const base = cents[cc];
      let lat = null, lng = null;
      if (base) {
        const k = n[cc] = (n[cc] || 0) + 1;
        const ang = k * 2.399963 + 1.2, rad = 0.35 * Math.sqrt(k);
        lat = +(base[0] + rad * Math.sin(ang)).toFixed(4);
        lng = +(base[1] + rad * Math.cos(ang) / Math.max(0.3, Math.cos(base[0] * Math.PI / 180))).toFixed(4);
      }
      out.push({ id: `yt:${handle}`, n: name, cc, lat, lng, u: '', yt: vid, px: 0, q: 'YouTube', lb: '', hp: `https://www.youtube.com/@${handle}`, logo: '', major: 1, video: 1 });
    });
    const order = new Map(YT_CHANNELS.map(([h], i) => [`yt:${h}`, i]));
    out.sort((a, b) => order.get(a.id) - order.get(b.id));
    db.yt = [...out, ...EXT_CHANNELS]; db.ytUpdatedAt = Date.now(); db.counts = { ...(db.counts || {}), youtubeLive: out.length, youtubeNotLive: miss };
    body = null;
    await fs.promises.writeFile(DB_FILE + '.tmp', JSON.stringify(db));
    await fs.promises.rename(DB_FILE + '.tmp', DB_FILE);
    console.log(`[newstv] 유튜브 생방송 ${out.length}개 (생방송 아님·재생 막힘 ${miss})`);
  } catch (e) { console.error('[newstv] 유튜브 갱신 실패', e.message); }
  finally { ytRunning = false; }
}

export function startNewsTv() {
  // 재시작 뒤: 저장본이 12시간 안이면 그대로, 오래됐으면 바로 갱신(라디오와 겹치지 않게 조금 늦게)
  const age = Date.now() - (db.updatedAt || 0);
  setTimeout(refreshNewsTv, age > REFRESH_MS ? 90_000 : REFRESH_MS - age);
  setInterval(() => { if (Date.now() - db.updatedAt >= REFRESH_MS - 60_000) refreshNewsTv(); }, 3600_000);
  const ytAge = Date.now() - (db.ytUpdatedAt || 0);
  setTimeout(refreshNewsYt, ytAge > YT_REFRESH_MS ? 15_000 : YT_REFRESH_MS - ytAge);
  setInterval(() => { if (Date.now() - (db.ytUpdatedAt || 0) >= YT_REFRESH_MS - 60_000) refreshNewsYt(); }, 1800_000);
}

export async function newsTvRoute(req, res, url, p, json) {
  if (p === '/api/newstv/channels') {
    // 요청 헤더(ua/ref)는 서버만 쓰므로 내보내지 않는다
    if (!body) body = JSON.stringify({ updatedAt: db.updatedAt, source: 'iptv-org + YouTube', counts: db.counts,
      channels: [...(db.yt || []), ...db.channels.map(({ ua, ref, ...rest }) => rest)] });
    json(res, 200, body, { 'Cache-Control': 'public, max-age=600' });
    return true;
  }
  if (p === '/api/newstv/stream') {
    const st = byId.get(url.searchParams.get('id') || '');
    if (!st || !st.px) { json(res, 404, { error: 'unknown channel' }); return true; }
    return proxyStream(req, res, url, json, st);
  }
  return false;
}
