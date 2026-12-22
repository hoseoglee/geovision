#!/usr/bin/env node
// 공개판(Vercel) 카메라 데이터 내보내기 (2026-12-18)
// max 의 GeoVision 상태 폴더(extcams.json·live_cams.json·cam_sniff.json·cctv_status.json)를 읽어
// 서버 없이 브라우저가 바로 읽는 정적 파일로 만든다.
//   <out>/data/cams/{위도칸}_{경도칸}.json.gz  2°×2° 지역 조각 — 그 안의 모든 카메라(재생 주소 포함)
//   <out>/data/index.json.gz                목록·검색용 색인(이름·도시·나라·좌표만)
//   <out>/data/catalog.json                 나라별 대수 요약(첫 화면·나라 목록용, 몇 KB)
//   <out>/data/status.json                  유튜브 재생 점검 결과(끝난 라이브 교체·재생 불가 숨김)
//   <out>/data/meta.json                    갱신 시각·개수
// 서버 중계가 있어야만 재생되는 것(원본 사이트 HLS 토큰·서버가 주소를 새로 받는 사진)은 원본 링크만 남긴다.
// 사용: node scripts/export-public-cctv.mjs <상태폴더> <출력폴더>
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const STATE = process.argv[2] || process.env.GV_STATE_DIR || path.join(process.env.HOME, '.anima/state/geovision');
const OUT = process.argv[3];
if (!OUT) { console.error('사용: export-public-cctv.mjs <상태폴더> <출력폴더>'); process.exit(2); }
const TILE = 2; // src/publicMode.ts PUBLIC_TILE_DEG 와 같아야 한다
const read = (f, dflt) => { try { return JSON.parse(fs.readFileSync(path.join(STATE, f), 'utf8')); } catch { return dflt; } };

// 나라 이름 → 코드 (server/extcams.mjs ccOf 와 같은 규칙 — 그 모듈은 서버 시작 코드가 딸려 있어 여기서 다시 만든다)
const OLD_CC = new Set(['DD', 'FX', 'YU', 'ZR', 'TP', 'BU', 'CS', 'SU', 'AN', 'NT', 'QU']);
const CC_BY_NAME = (() => {
  const m = new Map();
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const cc = String.fromCharCode(a, b);
      if (OLD_CC.has(cc)) continue;
      try { const n = dn.of(cc)?.toLowerCase(); if (n && n !== cc.toLowerCase() && !m.has(n)) m.set(n, cc); } catch { /* 없는 코드 */ }
    }
  } catch { /* Intl 없음 */ }
  return m;
})();
const ccOf = (country) => {
  const c = String(country || '').trim();
  if (/^[A-Za-z]{2}$/.test(c)) return c.toUpperCase();
  return CC_BY_NAME.get(c.toLowerCase()) || c || '??';
};

const LIVE_KIND = { city_music: '도시 전경(음악)', traffic: '교통', city: '도시', street: '거리', beach: '해변', harbor: '항구', ski: '스키장',
  mountain: '산', wildlife: '야생동물', nest: '둥지', airport: '공항', railway: '철도', river: '강', lake: '호수', landmark: '명소',
  volcano: '화산', weather: '날씨', construction: '공사장' };

const db = read('extcams.json', { cams: [] });
const liveFile = read('live_cams.json', null);
let cams = db.cams || [];
// 라이브 목록은 extcams 보다 자주 바뀐다 → 서버 syncLive() 처럼 최신 live_cams.json 으로 갈아 끼운다
if (liveFile?.cams?.length) {
  const live = liveFile.cams.map((c) => ({
    id: c.id, name: c.name, city: c.city, country: c.country, lat: c.lat, lng: c.lng, embedUrl: c.embedUrl, hlsUrl: c.hlsUrl, pageUrl: c.pageUrl,
    provider: c.hlsUrl ? c.provider : ['YouTube 라이브', LIVE_KIND[c.kind], c.channel].filter(Boolean).join(' · '), src: 'livecams',
    kind: c.kind, dupOf: c.dupOf,
  }));
  cams = [...cams.filter((c) => c.src !== 'livecams'), ...live];
}
const okPos = (c) => Number.isFinite(c.lat) && Number.isFinite(c.lng) && Math.abs(c.lat) <= 90 && Math.abs(c.lng) <= 180 && !(c.lat === 0 && c.lng === 0);
const dup = new Set(cams.map((c) => c.dupOf).filter(Boolean));
const sniff = read('cam_sniff.json', { pages: {} }).pages || {};
const YT = /(?:youtube(?:-nocookie)?\.com\/(?:embed\/|watch\?v=|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/;

const KEEP = ['id', 'name', 'city', 'country', 'lat', 'lng', 'imageUrl', 'videoUrl', 'pageUrl', 'embedUrl', 'hlsUrl', 'thumbnailUrl', 'provider', 'src', 'kind'];
const SCENIC_SRC = new Set(['skyline', 'earthcam', 'earthcamdir', 'windy']);
const stats = { in: cams.length, dupDropped: 0, badPos: 0, ytFromPage: 0, ytFromSniff: 0, imageDropped: 0 };
const rows = [];
for (const c of cams) {
  if (dup.has(c.id)) { stats.dupDropped++; continue; }
  if (!okPos(c)) { stats.badPos++; continue; }
  const r = {};
  for (const k of KEEP) if (c[k] !== undefined && c[k] !== null && c[k] !== '') r[k] = c[k];
  r.lat = Math.round(c.lat * 1e5) / 1e5; r.lng = Math.round(c.lng * 1e5) / 1e5;
  // '@sg:'·'@asia:' 사진은 서버가 매번 새 주소를 받아 넘겨준다 → 공개판에선 원본 페이지 링크만
  if (r.imageUrl?.startsWith('@')) { delete r.imageUrl; stats.imageDropped++; }
  // 유튜브는 브라우저가 바로 재생한다 — 페이지 주소가 유튜브거나, 야간 탐색이 원본 페이지에서 유튜브 영상을 찾은 경우
  if (!r.embedUrl) {
    const m = YT.exec(r.pageUrl || '');
    const sn = r.pageUrl ? sniff[r.pageUrl] : null;
    const id = m?.[1] || (sn?.type === 'youtube' ? sn.id : null);
    if (id) { r.embedUrl = `https://www.youtube.com/embed/${id}?autoplay=1&mute=1`; if (m) stats.ytFromPage++; else stats.ytFromSniff++; }
  }
  rows.push(r);
}

const hasVideo = (r) => !!(r.hlsUrl || (r.embedUrl && r.src !== 'windy'));
// 관광명소 = 경치·명소 장면만(2026-12-18 사용자 지적: '명소라면서 주소가 나옴' — 태양광 발전소 감시·하천 감시국·공사·날씨·공항 카메라가 섞여 있었다).
// 화면 쪽 LIVE_SCENIC(src/providers/CCTVProvider.ts)+항구와 같은 장면 목록, 이름이 감시·발전소면 빼고
const LIVE_SCENIC = new Set(['city_music', 'city', 'street', 'beach', 'ski', 'mountain', 'river', 'lake', 'landmark', 'volcano', 'harbor']);
const NOT_SIGHT_RE = /監視局|監視カメラ|태양광|발전소|solar (farm|plant|park)/i;
const isScenic = (r) => SCENIC_SRC.has(r.src) || (r.src === 'livecams' && LIVE_SCENIC.has(r.kind) && !NOT_SIGHT_RE.test(r.name || ''));
const tileOf = (r) => `${Math.floor(r.lat / TILE)}_${Math.floor(r.lng / TILE)}`;

// 조각·색인은 gzip 으로(2026-12-23) — 배포 폴더가 97MB 로 무료 한도 100MB 에 거의 닿았다. 브라우저가 푼다(src/lib/gz.ts)
const writeGz = (f, obj) => fs.writeFileSync(f, zlib.gzipSync(JSON.stringify(obj), { level: 9 }));
const dataDir = path.join(OUT, 'data');
const camsDir = path.join(dataDir, 'cams');
fs.rmSync(camsDir, { recursive: true, force: true });
fs.mkdirSync(camsDir, { recursive: true });

const tiles = new Map();
for (const r of rows) { const k = tileOf(r); if (!tiles.has(k)) tiles.set(k, []); tiles.get(k).push(r); }
for (const [k, list] of tiles) {
  // 라이브(영상) 먼저 — 브라우저가 지도에 일부만 올릴 때 영상이 밀려나지 않게
  list.sort((a, b) => Number(hasVideo(b)) - Number(hasVideo(a)));
  writeGz(path.join(camsDir, `${k}.json.gz`), { items: list });
}

// 새로 추가된 카메라(최근 3일, server/firstSeen.mjs 와 같은 기준)만 9번째 칸에 들어온 시각(초) — 목록 맨 위 '새로 추가'용.
// 전부 적으면 색인이 1MB 넘게 커져서 최근 것만. 기록에 아직 없는 카메라 = 서버가 아직 못 본 새것 → 지금 시각
const NEW_SEC = 3 * 86400;
const firstSeen = read('cam_first_seen.json', { ids: null }).ids;
const nowSec = Math.floor(Date.now() / 1000);
const addedOf = (id) => { if (!firstSeen) return 0; const t = id in firstSeen ? firstSeen[id] : nowSec; return t && nowSec - t < NEW_SEC ? t : 0; };
const index = rows.map((r) => {
  const row = [r.id, r.name || '', r.city || '', r.country || '', ccOf(r.country), Math.round(r.lat * 1e3) / 1e3, Math.round(r.lng * 1e3) / 1e3,
    (isScenic(r) ? 1 : 0) | (hasVideo(r) ? 2 : 0)];
  const t = addedOf(r.id); if (t) row.push(t);
  return row;
});
stats.newCams = index.filter((r) => r.length > 8).length;
// 색인 좌표를 반올림하면 조각 경계에서 다른 조각을 가리킬 수 있다 → 반올림한 좌표가 같은 조각인지 확인하고, 아니면 원래 좌표를 쓴다
for (let i = 0; i < index.length; i++) {
  const r = rows[i], ix = index[i];
  if (`${Math.floor(ix[5] / TILE)}_${Math.floor(ix[6] / TILE)}` !== tileOf(r)) { ix[5] = r.lat; ix[6] = r.lng; }
}
writeGz(path.join(dataDir, 'index.json.gz'), { rows: index });
fs.rmSync(path.join(dataDir, 'index.json'), { force: true }); // 예전 형식
const summary = (list) => {
  const m = new Map();
  for (const r of list) { const e = m.get(r[4]) || { cc: r[4], n: 0, video: 0 }; e.n++; if (r[7] & 2) e.video++; m.set(r[4], e); }
  return { total: list.length, countries: [...m.values()].sort((a, b) => b.n - a.n) };
};
fs.writeFileSync(path.join(dataDir, 'catalog.json'), JSON.stringify({ all: summary(index), scenic: summary(index.filter((r) => r[7] & 1)) }));

// 유튜브 재생 점검 결과 — server.mjs cctvStatus() 와 같은 규칙(확실한 실패 신고는 다음 점검까지 숨김)
const HIDE_CODES = new Set([100, 101, 150]);
const st = read('cctv_status.json', { cameras: {} });
const reports = read('cctv_reports.json', {});
const status = {};
let hidden = 0;
for (const [id, e] of Object.entries(st.cameras || {})) {
  const r = reports[id];
  const dead = r && r.videoId === e.useId && HIDE_CODES.has(r.code) && r.at > (e.checkedAt || 0) * 1000;
  if (dead && e.ok) hidden++;
  status[id] = [e.ok && !dead ? 1 : 0, e.useId, e.live ? 1 : 0];
}
fs.writeFileSync(path.join(dataDir, 'status.json'), JSON.stringify({ updatedAt: st.updatedAt || 0, summary: { ...(st.summary || {}), reportedHidden: hidden }, cameras: status }));

// 가입 전 첫 화면 '지금 이곳'(2026-12-23) — 점검에서 살아 있는 유명한 곳만. 곳마다 앞에서부터 되는 것 하나. 이름은 landing/i18n.js 의 pv_<key>
const PREVIEW = {
  gwangan: ['busan-gwangandaegyo-1', 'busan-gwangandaegyo-4'],
  times: ['nyc-1560-broadway', 'nyc-1540-broadway', 'nyc-times-square-express'],
  fuji: ['jp-mt-fuji'],
  niagara: ['niagara-falls-earthcam-live-niagara-falls'], // '…live-cam-2' 는 바뀐 방송이 폭포가 아니라 주택가를 비춘다
  asakusa: ['tokyo-asakusa'],
};
const preview = Object.entries(PREVIEW).map(([key, ids]) => {
  const id = ids.find((i) => { const e = st.cameras?.[i]; return e && status[i][0] && e.live && (e.useId === e.origId || (e.match ?? 0) >= 0.5); });
  return id && { key, v: status[id][1] };
}).filter(Boolean).slice(0, 4);
fs.writeFileSync(path.join(OUT, '..', 'preview.json'), JSON.stringify({ items: preview }));
stats.preview = preview.length;

// 뉴스·라디오 (2026-12-18) — 서버 중계(px=1: http 주소·CORS 막힌 HLS·UA/리퍼러 필요)가 없어도 브라우저가 바로 여는 것만
const radioDb = read('radio.json', { stations: [] });
const radio = (radioDb.stations || []).filter((s) => !s.px);
fs.writeFileSync(path.join(dataDir, 'radio.json'), JSON.stringify({ updatedAt: radioDb.updatedAt || 0, source: radioDb.source || 'radio-browser.info', stations: radio }));
const tvDb = read('news_tv.json', { channels: [] });
const tv = [...(tvDb.yt || []), ...(tvDb.channels || [])].filter((c) => !c.px).map(({ ua, ref, ...rest }) => rest);
fs.writeFileSync(path.join(dataDir, 'newstv.json'), JSON.stringify({ updatedAt: tvDb.updatedAt || 0, source: tvDb.source || 'iptv-org', channels: tv }));
stats.radio = radio.length; stats.newsTv = tv.length;

const bySrc = {};
for (const r of rows) bySrc[r.src] = (bySrc[r.src] || 0) + 1;
const meta = { updatedAt: Date.now(), total: rows.length, video: rows.filter(hasVideo).length, tiles: tiles.size, sources: bySrc, stats };
fs.writeFileSync(path.join(dataDir, 'meta.json'), JSON.stringify(meta));
console.log(JSON.stringify({ total: meta.total, video: meta.video, tiles: meta.tiles, ...stats }));
