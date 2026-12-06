// 추가 피드 10종을 "지금 중요한 사건" 순위(intel.mjs)와 지역 브리핑에 연결한다.
/* ── 점수 공식(base, 0..100 이전 단계) — intel.mjs 의 recency·교차확인은 그대로 적용 ─────────────
 *  chokepoint : 7일 평균이 직전 90일 대비 25% 이상 감소한 해협만. clamp(30 + (감소%−25), 30, 70)
 *  conflict   : 2°격자(약 200km)로 묶은 최근 7일 교전·폭격·민간인 공격(시위는 사망자 있을 때만)
 *               min(70, 10 + 6·log2(1+사건) + 8·log2(1+사망)) — 사망 5명 이상 또는 사건 10건 이상인 묶음만
 *  airspace   : EASA 분쟁지역 회보 20(상시 상태라 낮게) / FAA 공역 폐쇄·TFR 20
 *  grid       : ENTSO-E 비계획 정지 ≥2GW: min(50, 15 + MW/250) / EIA 수요 편차 ≥10%(2시간 연속): min(40, 10 + |편차|·100)
 *  outbreak   : 고위험 병원체(에볼라·MERS·H5N1 등) 45, 그 외 25, 국가 수 추가 1개당 +5(최대 +10)
 *  food       : IPC 최고 5단계 55 / 4단계 38 / 3단계 22, + min(10, 4단계 지역 + 3×5단계 지역)
 *  bgp        : 국가 단위 트래픽 급감 40(진행 중 +5) / 하이재킹(신뢰도 ≥8) 30 — 경로 누출은 순위 제외(잡음)
 *  tsunami    : 경보 80 / 주의보·위협 60 / 권고 50 — 정보성 회보는 순위 제외
 *  airraid    : 우크라이나 경보 중인 주 N개를 한 사건으로: min(60, 20 + 2.5N) + 공습 외 경보(포격 등) 있으면 10
 *  fx         : 하루 −3% 이상: min(65, 40 + (하락%−3)×5) / 30일 −10% 이상: min(60, 35 + (하락%−10)×1.5)
 *  교차확인: food·airspace 는 배경 상태라 +5(다른 종류는 +10), 합계 최대 +20 (intel.mjs).
 *  ongoing(상태형: 분쟁 묶음·공역·식량·정전·트래픽 이상)은 교차확인 48h 창에서 "지금"으로 간주한다.
 * ─────────────────────────────────────────────────────────────────────────── */
import { feeds } from './feeds.mjs';
import { distKm, isNum } from './geo.mjs';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const F = (n) => feeds[n]?.items || [];
const src = (name, url) => [{ name, url }];

export const EXTRA_LAYER_IDS = ['chokepointFlow', 'conflict', 'notam', 'grid', 'outbreaks', 'food', 'bgp', 'tsunami', 'airraid', 'fx'];
export const EXTRA_KIND_LAYERS = {
  chokepoint: ['chokepointFlow', 'ships'], conflict: ['conflict'], airspace: ['notam'], grid: ['grid'], outbreak: ['outbreaks'],
  food: ['food'], bgp: ['bgp', 'outages'], tsunami: ['tsunami', 'earthquakes'], airraid: ['airraid'], fx: ['fx'],
};
export const EXTRA_KINDS = Object.keys(EXTRA_KIND_LAYERS);

function chokepointEvents() {
  return F('chokepoints').filter((c) => c.drop).map((c) => ({
    id: `chokepoint:${c.portid}:${c.latestDate}`, kind: 'chokepoint', ongoing: true, title: c.title, summary: c.summary, lat: c.lat, lng: c.lng, time: c.time,
    base: clamp(30 + (-c.pctChange * 100 - 25), 30, 70), sources: src('IMF PortWatch', c.url),
  }));
}

let conflictCache = { version: -1, out: [] };
function conflictEvents() {
  const f = feeds.conflict; if (!f) return [];
  if (conflictCache.version === f.version) return conflictCache.out;
  const cells = new Map();
  for (const e of f.items) {
    if (e.type === 'protest' && !e.fatalities) continue;
    const k = `${Math.floor(e.lat / 2)}_${Math.floor(e.lng / 2)}`;
    const c = cells.get(k) || { n: 0, fat: 0, t: 0, top: null, types: {}, srcs: new Set() };
    c.n++; c.fat += e.fatalities || 0; c.t = Math.max(c.t, e.time); c.types[e.typeKo] = (c.types[e.typeKo] || 0) + 1; c.srcs.add(e.source);
    if (!c.top || (e.fatalities || 0) > (c.top.fatalities || 0)) c.top = e;
    cells.set(k, c);
  }
  const out = [];
  for (const [k, c] of cells) {
    if (c.fat < 5 && c.n < 10) continue;
    const place = c.top.details?.장소 || c.top.country || '';
    const types = Object.entries(c.types).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ${n}`).join(', ');
    out.push({
      id: `conflict:${k}:${new Date(c.t).toISOString().slice(0, 10)}`, kind: 'conflict', ongoing: true,
      title: `분쟁 집중 — ${place} 부근 (최근 7일 ${c.n}건, 사망 ${c.fat}명)`, summary: `${types} · 출처 ${[...c.srcs].join('·')}`,
      lat: c.top.lat, lng: c.top.lng, time: c.t, base: Math.min(70, 10 + 6 * Math.log2(1 + c.n) + 8 * Math.log2(1 + c.fat)),
      sources: src(c.top.source || 'ACLED', c.top.url),
    });
  }
  conflictCache = { version: f.version, out };
  return out;
}

function airspaceEvents() {
  // FAA 보안·요인 이동 TFR 은 일상적이라 순위에서 빼고 지도에만 둔다
  return F('notam').filter((a) => a.source === 'EASA' || ['HAZARDS', 'SPACE OPERATIONS'].includes(a.tfrType)).map((a) => ({
    id: `airspace:${a.id}`, kind: 'airspace', ongoing: true, title: a.title, summary: a.summary, lat: a.lat, lng: a.lng, time: a.time,
    base: 20, sources: src(a.source === 'FAA' ? 'FAA NOTAM' : 'EASA CZIB', a.url),
  }));
}

function gridEvents() {
  return F('grid').filter((g) => g.flag).map((g) => ({
    id: `grid:${g.source}:${g.countryCode || g.ba}:${new Date(g.time).toISOString().slice(0, 13)}`, kind: 'grid', ongoing: g.source === 'ENTSO-E',
    title: g.title, summary: g.summary, lat: g.lat, lng: g.lng, time: g.time,
    base: g.source === 'ENTSO-E' ? Math.min(50, 15 + g.unplannedMW / 250) : Math.min(40, 10 + Math.abs(g.deviation) * 100),
    sources: src(g.source, g.url),
  }));
}

function outbreakEvents() {
  return F('outbreaks').map((o) => ({
    id: o.id, kind: 'outbreak', title: o.title, summary: o.summary, lat: o.lat, lng: o.lng, time: o.time,
    base: (o.severe ? 45 : 25) + Math.min(10, (o.countries.length - 1) * 5), sources: src('WHO', o.url),
  }));
}

function foodEvents() {
  return F('food').map((x) => ({
    id: x.id, kind: 'food', ongoing: true, title: x.title, summary: x.summary, lat: x.lat, lng: x.lng, time: x.time,
    base: ({ 5: 55, 4: 38, 3: 22 }[x.maxPhase] || 0) + Math.min(10, x.areasPhase4 + 3 * x.areasPhase5), sources: src('FEWS NET', x.url),
  }));
}

function bgpEvents() {
  const out = [];
  for (const b of F('bgp')) {
    if (b.subtype === 'anomaly' && b.countryLevel) out.push({ id: b.id, kind: 'bgp', ongoing: b.ongoing, title: b.title, summary: b.summary, lat: b.lat, lng: b.lng, time: b.time, base: 40 + (b.ongoing ? 5 : 0), sources: src('Cloudflare Radar', b.url) });
    else if (b.subtype === 'hijack' && b.confidence >= 8) out.push({ id: b.id, kind: 'bgp', title: b.title, summary: b.summary, lat: b.lat, lng: b.lng, time: b.time, base: 30, sources: src('Cloudflare Radar', b.url) });
  }
  return out;
}

function tsunamiEvents() {
  return F('tsunami').filter((t) => t.active).map((t) => ({
    id: t.id, kind: 'tsunami', title: t.title, summary: t.summary, lat: t.lat, lng: t.lng, time: t.time,
    base: { warning: 80, watch: 60, threat: 60, advisory: 50 }[t.category] || 50, sources: src('NOAA tsunami.gov', t.url),
  }));
}

function airraidEvents() {
  const list = F('airraid'); if (!list.length) return [];
  const other = list.some((a) => (a.types || []).some((t) => t !== 'air_raid'));
  const t = Math.max(...list.map((a) => a.since));
  return [{
    id: `airraid:UA:${new Date(t).toISOString().slice(0, 13)}`, kind: 'airraid', ongoing: true,
    title: `우크라이나 경보 — ${list.length}개 주 발령 중`, summary: list.slice(0, 8).map((a) => a.oblast).join(', ') + (list.length > 8 ? ' 등' : ''),
    lat: list.reduce((s, a) => s + a.lat, 0) / list.length, lng: list.reduce((s, a) => s + a.lng, 0) / list.length, time: t,
    base: Math.min(60, 20 + 2.5 * list.length) + (other ? 10 : 0), sources: src('alerts.in.ua', 'https://alerts.in.ua/'),
  }];
}

function fxEvents() {
  return F('fx').filter((x) => x.flag).map((x) => {
    const b1 = x.flag1d ? Math.min(65, 40 + (-x.change1d * 100 - 3) * 5) : 0;
    const b30 = x.flag30d ? Math.min(60, 35 + (-x.change30d * 100 - 10) * 1.5) : 0;
    return { id: x.id, kind: 'fx', title: x.title, summary: x.summary, lat: x.lat, lng: x.lng, time: x.time, base: Math.max(b1, b30), sources: src('환율(ECB·ExchangeRate-API)', x.url) };
  });
}

export function extraEvents() {
  const out = [];
  for (const fn of [chokepointEvents, conflictEvents, airspaceEvents, gridEvents, outbreakEvents, foodEvents, bgpEvents, tsunamiEvents, airraidEvents, fxEvents]) {
    try { out.push(...fn()); } catch (e) { console.log(new Date().toISOString(), '[intel]', fn.name, e.message); }
  }
  return out;
}

// ── 지역 브리핑용 주변 지표 — 순위에 못 든 항목도 "근처에 이런 상태가 있다"는 맥락으로 쓴다 ──
// 나라 중심점에 찍히는 피드(식량·환율·공역·감염병·전력망)는 큰 나라에서 놓치지 않게 반경을 500km 넓힌다.
const NEARBY = [
  ['tsunami', '쓰나미', 0], ['airraid', '공습경보', 0], ['conflict', '분쟁', 0], ['chokepoints', '해협 통항', 0], ['bgp', '인터넷 경로', 500],
  ['notam', '공역 제한', 500], ['grid', '전력망', 500], ['outbreaks', '감염병', 500], ['food', '식량 위기', 500], ['fx', '통화 약세', 500],
];
const LEVEL_RANK = { critical: 0, warning: 1, info: 2 };
export function nearbyContext(lat, lng, radiusKm) {
  const out = [];
  for (const [feed, label, extra] of NEARBY) {
    const list = F(feed).filter((x) => isNum(x.lat) && isNum(x.lng) && distKm(lat, lng, x.lat, x.lng) <= radiusKm + extra);
    if (!list.length) continue;
    list.sort((a, b) => (LEVEL_RANK[a.level] ?? 3) - (LEVEL_RANK[b.level] ?? 3) || b.time - a.time);
    const fatal = feed === 'conflict' ? list.reduce((s, x) => s + (x.fatalities || 0), 0) : null;
    out.push({
      feed, label, count: list.length, ...(fatal !== null ? { fatalities: fatal } : {}),
      items: list.slice(0, 3).map((x) => ({ id: x.id, title: x.title, summary: x.summary, level: x.level, time: x.time, url: x.url })),
    });
  }
  return out;
}
