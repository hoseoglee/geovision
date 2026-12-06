// 한국 피드(feeds-kr.mjs)를 "지금 중요한 사건" 순위(intel.mjs)와 지역 브리핑에 연결한다.
/* ── 점수 공식(base) — intel.mjs 의 recency·교차확인은 그대로 적용 ─────────────────────────────
 *  kralert : 위급재난 75 / 긴급재난 55 / 본문에 '대피'가 있으면 최소 55 / 안전안내 15
 *            안전안내 중 실종자 찾기·교통 통제 해제 같은 생활 안내(재해구분 '기타'·'실종' 등)는 순위 제외(지도에는 표시)
 *  krquake : 국내(기상청 국내 목록)만 — clamp(20 + (규모−2)×15, 20, 80) + 최대진도 Ⅴ 이상 +10
 *            국외 지진은 USGS 지진 레이어와 겹치므로 순위에서 뺀다(지도 표시만)
 *  krwarn  : 같은 특보(종류·수준·발표시각) 한 줄을 한 사건으로 — 경보 45 / 주의보 20 (+태풍 15), 예비특보는 순위 제외. 상태형(ongoing)
 * ─────────────────────────────────────────────────────────────────────────── */
import { feeds } from './feeds.mjs';
import { distKm, isNum } from './geo.mjs';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const F = (n) => feeds[n]?.items || [];
const src = (name, url) => [{ name, url }];

export const KR_LAYER_IDS = ['kralert', 'krwarn', 'krquake'];
export const KR_KIND_LAYERS = { kralert: ['kralert'], krwarn: ['krwarn'], krquake: ['krquake', 'earthquakes'] };
export const KR_KINDS = Object.keys(KR_KIND_LAYERS);

const ALERT_SKIP_TYPES = /^(기타|실종|교통|감염병|기타재난)?$/;
function alertEvents() {
  const out = [];
  for (const a of F('kralert')) {
    const base = a.step === '위급재난' ? 75 : a.step === '긴급재난' ? 55 : a.evacuation ? 55 : 15;
    if (base === 15 && ALERT_SKIP_TYPES.test(a.disasterType || '')) continue;
    out.push({ id: a.id, kind: 'kralert', title: a.title, summary: a.summary, lat: a.lat, lng: a.lng, time: a.time, base, sources: src('국민재난안전포털', a.url) });
  }
  return out;
}

function quakeEvents() {
  return F('krquake').filter((q) => q.domestic).map((q) => ({
    id: q.id, kind: 'krquake', title: q.title, summary: q.summary, lat: q.lat, lng: q.lng, time: q.time,
    base: clamp(20 + (q.magnitude - 2) * 15, 20, 80) + ((q.intensity || 0) >= 5 ? 10 : 0), sources: src('기상청', q.url),
  }));
}

function warnEvents() {
  // 한 특보 줄이 여러 구역 점으로 나뉘어 있으므로 다시 묶는다
  const rows = new Map();
  for (const w of F('krwarn')) {
    if (w.wrnLevel < 2) continue;
    const g = rows.get(w.row) || []; g.push(w); rows.set(w.row, g);
  }
  const out = [];
  for (const [row, list] of rows) {
    const w = list[0];
    const names = list.map((x) => x.details?.구역?.replace(/\(.*$/, '') || x.title.replace(/^[^—]*—\s*/, ''));
    out.push({
      id: `krwarn:${row}`, kind: 'krwarn', ongoing: true,
      title: `${w.label} — ${names[0]}${names.length > 1 ? ` 외 ${names.length - 1}곳` : ''}`, summary: names.join(', '),
      lat: list.reduce((s, x) => s + x.lat, 0) / list.length, lng: list.reduce((s, x) => s + x.lng, 0) / list.length, time: w.time,
      base: (w.wrnLevel >= 3 ? 45 : 20) + (w.wrnType === 'T' ? 15 : 0), sources: src('기상청 날씨누리', w.url),
    });
  }
  return out;
}

export function krEvents() {
  const out = [];
  for (const fn of [alertEvents, quakeEvents, warnEvents]) {
    try { out.push(...fn()); } catch (e) { console.log(new Date().toISOString(), '[intel]', fn.name, e.message); }
  }
  return out;
}

// 지역 브리핑 맥락 — 반경 안의 재난문자·특보·국내 지진
const NEARBY = [['kralert', '재난문자'], ['krwarn', '기상특보'], ['krquake', '국내 지진']];
const LEVEL_RANK = { critical: 0, warning: 1, info: 2 };
export function krNearbyContext(lat, lng, radiusKm) {
  const out = [];
  for (const [feed, label] of NEARBY) {
    const list = F(feed).filter((x) => isNum(x.lat) && isNum(x.lng) && distKm(lat, lng, x.lat, x.lng) <= radiusKm);
    if (!list.length) continue;
    list.sort((a, b) => (LEVEL_RANK[a.level] ?? 3) - (LEVEL_RANK[b.level] ?? 3) || b.time - a.time);
    out.push({ feed, label, count: list.length, items: list.slice(0, 3).map((x) => ({ id: x.id, title: x.title, summary: x.summary, level: x.level, time: x.time, url: x.url })) });
  }
  return out;
}
