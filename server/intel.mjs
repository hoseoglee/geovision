// GeoVision 인텔 — 피드들을 하나의 "지금 중요한 사건" 순위로 묶고(교차 확인 포함), 지역 브리핑·자연어 질의·이력 재생을 제공한다.
import fs from 'node:fs';
import path from 'node:path';
import { feeds, feedStatus, influxQuery, INFLUX_BUCKET, STATE_DIR } from './feeds.mjs';
import { COUNTRIES, distKm, nearestCountry, cell1, cell5, isNum } from './geo.mjs';
import { cleanPlaceName } from './feeds.mjs';
import { extraEvents, nearbyContext, EXTRA_LAYER_IDS, EXTRA_KIND_LAYERS, EXTRA_KINDS } from './intel-extra.mjs';
import { krEvents, krNearbyContext, KR_LAYER_IDS, KR_KIND_LAYERS, KR_KINDS } from './intel-kr.mjs';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const HIST_DIR = path.join(STATE_DIR, 'history');
fs.mkdirSync(HIST_DIR, { recursive: true });
const log = (...a) => console.log(new Date().toISOString(), '[intel]', ...a);
export const LAYER_IDS = ['earthquakes', 'gdacs', 'outages', 'gpsjam', 'newsSpikes', 'mil', 'emergency', 'flights', 'ships', ...EXTRA_LAYER_IDS, ...KR_LAYER_IDS];
const KIND_LAYERS = {
  quake: ['earthquakes'], disaster: ['gdacs'], outage: ['outages'], gpsjam: ['gpsjam', 'mil'],
  news: ['newsSpikes'], emergency: ['emergency', 'flights'], ...EXTRA_KIND_LAYERS, ...KR_KIND_LAYERS,
};
const BACKGROUND_KINDS = new Set(['food', 'airspace', 'krwarn']);
const KR_KIND_SET = new Set(KR_KINDS);
const ALL_KINDS = ['quake', 'disaster', 'outage', 'gpsjam', 'news', 'emergency', ...EXTRA_KINDS, ...KR_KINDS];

/* ── 점수 공식 (0..100, 설명 가능하게) ─────────────────────────────────────────────
 * final = min(100, round(base × recency + crossBoost))
 *  base(kind별):
 *   quake     : clamp((M − 4.5) × 20, 0, 70)  [M5=10, M6=30, M7=50, M8=70]
 *               + PAGER alert(yellow 10 / orange 20 / red 30) + tsunami 15
 *   disaster  : GDACS Red 70 / Orange 45 / Green(EQ≥M6만) 25, + TC·EQ 등 즉시성 재난 5
 *   outage    : 국가 critical(진행 중) 50 / 지역 critical 35 / 회복됨(warning) 국가 25·지역 15
 *               + (데이터소스 수 − 1) × 5 (최대 +10)
 *   gpsjam    : min(60, 10 + 5 × Σ pctBad)  — 구역(300km 묶음) 내 셀들의 교란 비율 합
 *   news      : min(65, 20 + 10 × log2(ratio)) + 15 × conflict(분쟁 코드 비율)
 *   emergency : 7500(납치) 75 / 7700(비상) 50 / 7600(무선 두절) 30
 *  recency: 사건 시각이 6h 이내 1.0, 이후 48h 까지 선형으로 0.6 까지 감소(그 이상 0.6)
 *  crossBoost: 500km·48h 안의 "다른 종류" 사건 1종류당 +10 (최대 +20) — 서로 다른 출처가 같은 곳을 가리키면 신뢰↑
 *  severity: score ≥ 60 critical, ≥ 35 warning, 그 외 info
 *  추가 피드 10종(해협·분쟁·공역·전력망·감염병·식량·BGP·쓰나미·공습경보·환율)의 base 는 intel-extra.mjs 머리말 참조.
 * ─────────────────────────────────────────────────────────────────────────── */
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
function recency(t) { const ageH = (Date.now() - t) / HOUR; return ageH <= 6 ? 1 : clamp(1 - (ageH - 6) / 42 * 0.4, 0.6, 1); }
const ALERT_PTS = { yellow: 10, orange: 20, red: 30 };

function quakeEvents() {
  return feeds.quakes.items.filter((q) => q.mag >= 5 || q.alert || q.tsunami).map((q) => ({
    id: `quake:${q.id}`, kind: 'quake', title: `M${q.mag?.toFixed(1)} 지진 — ${q.place || '위치 미상'}`,
    summary: `규모 ${q.mag?.toFixed(1)}, 깊이 ${q.depth?.toFixed(0)}km${q.tsunami ? ', 쓰나미 정보 발령' : ''}${q.alert ? `, PAGER ${q.alert}` : ''}`,
    lat: q.lat, lng: q.lng, time: q.time,
    base: clamp((q.mag - 4.5) * 20, 0, 70) + (ALERT_PTS[q.alert] || 0) + (q.tsunami ? 15 : 0),
    sources: [{ name: 'USGS', url: q.url }],
  }));
}
function gdacsEvents() {
  return feeds.gdacs.items.filter((g) => g.alertLevel === 'Red' || g.alertLevel === 'Orange' || (g.alertLevel === 'Green' && g.type === 'EQ' && g.severity >= 6)).map((g) => ({
    id: `gdacs:${g.id}`, kind: 'disaster', title: `${g.alertLevel} ${g.name}`,
    summary: `GDACS ${g.type} ${g.alertLevel}${g.severityText ? ` — ${g.severityText}` : ''}${g.country ? ` (${g.country})` : ''}`,
    lat: g.lat, lng: g.lng, time: g.from || Date.now(),
    base: ({ Red: 70, Orange: 45, Green: 25 }[g.alertLevel] || 0) + (g.type === 'TC' || g.type === 'EQ' ? 5 : 0),
    sources: [{ name: 'GDACS', url: g.url }],
  }));
}
// 같은 나라의 지역 단위 장애는 나라 하나로 묶는다 — 안 묶으면 상위 10건이 한 나라 지역들로 채워진다(2026-12-06 에티오피아 5건).
function groupOutages(items) {
  const countryOf = (o) => (o.entityType === 'country' ? o.name : String(o.name).split(',').pop().trim());
  const groups = new Map();
  for (const o of items) {
    if (o.entityType !== 'country' && o.entityType !== 'region') continue;
    const k = countryOf(o);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(o);
  }
  const out = [];
  for (const [name, list] of groups) {
    const country = list.find((o) => o.entityType === 'country');
    const regions = list.filter((o) => o.entityType === 'region' && o.level === 'critical');
    if (!country && !regions.length) continue;
    const head = country || regions[0];
    const lvl = list.some((o) => o.level === 'critical') ? 'critical' : head.level;
    out.push({ ...head, level: lvl, entityType: country ? 'country' : 'region', name: country ? name : `${name} 일부 지역`,
      regionNames: regions.map((r) => String(r.name).split(',')[0].trim()),
      datasources: [...new Set(list.flatMap((o) => o.datasources || []))],
      since: Math.min(...list.map((o) => o.since)), recovered: list.every((o) => o.recovered) });
  }
  return out;
}
function outageEvents() {
  return groupOutages(feeds.outages.items).map((o) => {
    const country = o.entityType === 'country';
    const base = (o.level === 'critical' ? (country ? 50 : 35) : (country ? 25 : 15)) + Math.min(10, (o.datasources.length - 1) * 5) + Math.min(10, o.regionNames.length * 2);
    return {
      id: `outage:${o.entityType}:${o.code}:${Math.floor(o.since / 1000)}`, kind: 'outage',
      title: `인터넷 장애${o.recovered ? '(회복)' : ''} — ${o.name}`,
      summary: `IODA ${o.level}, 신호: ${o.datasources.join(', ')}, ${new Date(o.since).toISOString().slice(0, 16)}Z 부터`
        + (o.regionNames.length ? ` · 지역 ${o.regionNames.length}곳(${o.regionNames.slice(0, 4).join(', ')}${o.regionNames.length > 4 ? ' 등' : ''})` : ''),
      lat: o.lat, lng: o.lng, time: o.since, base,
      sources: [{ name: 'IODA', url: `https://ioda.inetintel.cc.gatech.edu/${country ? 'country' : 'region'}/${o.code}` }],
    };
  });
}
// gpsjam 셀을 300km 구역으로 묶는다(교란 비율 높은 셀부터 씨앗, 씨앗 300km 안의 셀 흡수)
export function gpsjamZones() {
  const cells = [...feeds.gpsjam.items].sort((a, b) => b.pctBad - a.pctBad);
  const used = new Set(), zones = [];
  for (const s of cells) {
    if (used.has(s.h3)) continue;
    const members = cells.filter((c) => !used.has(c.h3) && distKm(s.lat, s.lng, c.lat, c.lng) <= 300);
    members.forEach((c) => used.add(c.h3));
    const w = members.reduce((a, c) => a + c.pctBad, 0);
    zones.push({
      seed: s.h3, cells: members.length, intensity: w, avgPct: w / members.length,
      lat: members.reduce((a, c) => a + c.lat * c.pctBad, 0) / w, lng: members.reduce((a, c) => a + c.lng * c.pctBad, 0) / w,
    });
  }
  return zones;
}
function gpsjamEvents() {
  const date = feeds.gpsjam.meta?.date;
  const t = date ? Date.parse(date + 'T12:00:00Z') : feeds.gpsjam.updatedAt;
  return gpsjamZones().filter((z) => z.cells >= 2 || z.avgPct >= 0.3).map((z) => {
    const c = nearestCountry(z.lat, z.lng);
    return {
      id: `gpsjam:${date}:${z.seed}`, kind: 'gpsjam', title: `GPS 교란 구역 — ${c?.name || ''} 부근 (${z.cells}셀)`,
      summary: `${date} 항공기 GNSS 품질 저하 셀 ${z.cells}개, 평균 교란 ${(z.avgPct * 100).toFixed(0)}%`,
      lat: z.lat, lng: z.lng, time: t, base: Math.min(60, 10 + 5 * z.intensity),
      sources: [{ name: 'gpsjam.org', url: `https://gpsjam.org/?lat=${z.lat.toFixed(2)}&lon=${z.lng.toFixed(2)}&z=6&date=${date}` }],
    };
  });
}
// ── 보도 급증 '무슨 일인지' 한 줄 — 기사 주소에 든 제목(slug)을 AI 가 한국어 한 줄로 ──
// GDELT 사건 유형 코드만으론 '폭발' 같은 핵심이 안 잡힌다(예: 세르비아 방산공장 폭발 → '성명'). 기사 주소 slug 가 사실상 제목이라
// 상위 사건만 모아 한 번에 묻고(구독 LLM, 2분에 최대 1회) 결과는 디스크에 둔다(재시작 시 재호출 없음). 실패하면 유형·행위자 요약 유지.
const HEADLINE_FILE = path.join(STATE_DIR, 'news_headlines.json');
let headlineKo = new Map(); // key(cell|첫 기사 주소) → { text, at }
try { headlineKo = new Map(Object.entries(JSON.parse(fs.readFileSync(HEADLINE_FILE, 'utf8')))); } catch { /* 첫 실행 */ }
let intelLlm = null, headlineBusy = false, headlineLastRun = 0;
export function setIntelLlm(fn) { intelLlm = fn; }
const headlineKey = (n) => `${n.cell}|${n.topUrls?.[0] || ''}`;
/** 기사 주소 → 제목 비슷한 영어 구절(없으면 null) */
export function slugTitle(u) {
  let segs; try { segs = new URL(u).pathname.split('/'); } catch { return null; }
  let best = null;
  for (const raw of segs) {
    const t = decodeURIComponent(raw).replace(/\.(s?html?|php|aspx?)$/i, '').replace(/[-_+]+/g, ' ')
      .replace(/\b[0-9a-f]{8,}\b/gi, '').replace(/\b\d{4,}\b/g, '').replace(/\s+/g, ' ').trim();
    if (t.split(' ').filter((w) => /\p{L}{2,}/u.test(w)).length >= 4 && (!best || t.length > best.length)) best = t;
  }
  return best ? best.slice(0, 160) : null;
}
function headlineFor(n) { return headlineKo.get(headlineKey(n))?.text || null; }
async function refreshHeadlines(items) {
  if (!intelLlm || headlineBusy || Date.now() - headlineLastRun < 120_000) return;
  const todo = [];
  for (const n of items) {
    if (headlineKo.has(headlineKey(n))) continue;
    const titles = [...new Set((n.topUrls || []).map(slugTitle).filter(Boolean))];
    if (titles.length) todo.push({ n, titles });
    if (todo.length >= 15) break;
  }
  if (!todo.length) return;
  headlineBusy = true; headlineLastRun = Date.now();
  try {
    const lines = todo.map((x, i) => `${i + 1}. 장소: ${cleanPlaceName(x.n.place) || x.n.place}\n   기사 제목: ${x.titles.map((t) => `"${t}"`).join(' / ')}`);
    const prompt = `아래는 세계 각지에서 보도가 갑자기 늘어난 곳과, 그곳 기사들의 제목(영어, 주소에서 뽑아 띄어쓰기만 있음)이다.\n` +
      `각 번호마다 "무슨 일이 있는지"를 한국어 한 줄(30자 안팎, 명사형 종결 예: "방산 공장 대폭발로 수백 명 부상")로 써라.\n` +
      `규칙: 제목에 있는 사실만 쓴다. 제목들이 서로 다른 일이면 가장 중대한 일 하나만. 제목만으로 알 수 없으면 null.\n` +
      `출력은 오직 JSON 객체 {"1": "...", "2": null, ...}.\n\n${lines.join('\n')}`;
    const text = await intelLlm({ system: '너는 뉴스 제목을 한 줄로 옮기는 편집자다. 출력은 오직 JSON.', prompt, timeout: 60 });
    const m = text.match(/\{[\s\S]*\}/);
    const out = m ? JSON.parse(m[0]) : {};
    const now = Date.now();
    todo.forEach((x, i) => {
      const v = out[String(i + 1)];
      // null 도 저장해 같은 기사로 다시 묻지 않는다(유형·행위자 요약을 쓴다)
      headlineKo.set(headlineKey(x.n), { text: typeof v === 'string' && v.trim() ? v.trim().slice(0, 60) : null, at: now });
    });
    for (const [k, v] of headlineKo) if (now - v.at > 3 * DAY) headlineKo.delete(k);
    fs.promises.writeFile(HEADLINE_FILE, JSON.stringify(Object.fromEntries(headlineKo))).catch(() => {});
    log('headlines', `${todo.length}건 요청, ${todo.filter((x) => headlineFor(x.n)).length}건 한 줄 생성`);
    ranked.updatedAt = 0; // 다음 조회 때 새 한 줄 반영
  } catch (e) { log('headlines', e.message); }
  finally { headlineBusy = false; }
}

function newsEvents() {
  const day = new Date().toISOString().slice(0, 10);
  const t = feeds.news.meta?.latestSlot ? feeds.news.meta.latestSlot + 15 * 60_000 : feeds.news.updatedAt;
  return feeds.news.items.filter((n) => n.spike).map((n) => ({
    id: `news:${n.cell}:${day}`, kind: 'news', title: `보도 급증 — ${cleanPlaceName(n.place) || n.place}`,
    // 무슨 일인지 한 줄(카드 제목 아래 상시 표시) — GDELT 사건 유형·행위자 기반
    // topicAuto: AI 한 줄이 아직 없어 유형·행위자로 만든 임시 문구(화면에서 흐리게)
    ...(headlineFor(n) ? { topic: headlineFor(n) } : n.topic ? { topic: n.topic, topicAuto: true } : {}),
    summary: `최근 2시간 보도 ${n.count2h}건(평소 ${n.baseline2h}건, ${n.ratio}배), 분쟁성 ${(n.conflict * 100).toFixed(0)}%`,
    lat: n.lat, lng: n.lng, time: t, base: Math.min(65, 20 + 10 * Math.log2(n.ratio)) + 15 * n.conflict,
    sources: n.topUrls.map((u) => { let h = 'GDELT'; try { h = new URL(u).hostname.replace(/^www\./, ''); } catch { /* */ } return { name: h, url: u }; }),
  }));
}
function emergencyEvents() {
  const day = new Date().toISOString().slice(0, 10);
  return feeds.emergency.items.map((e) => ({
    id: `emergency:${e.hex}:${e.squawk}:${day}`, kind: 'emergency',
    title: `스쿽 ${e.squawk} (${e.meaning || 'emergency'}) — ${e.callsign || e.hex}`,
    summary: `${e.type || '기종 미상'}, 고도 ${e.alt ?? '?'}m`,
    lat: e.lat, lng: e.lng, time: feeds.emergency.updatedAt,
    base: { '7500': 75, '7700': 50, '7600': 30 }[e.squawk] || 30,
    sources: [{ name: 'adsb.lol', url: `https://globe.adsb.lol/?icao=${e.hex}` }],
  }));
}

let ranked = { updatedAt: 0, items: [] };
let seen = new Map(); // id → firstSeen
const SEEN_FILE = path.join(HIST_DIR, 'seen.json');
try { seen = new Map(Object.entries(JSON.parse(fs.readFileSync(SEEN_FILE, 'utf8')))); } catch { /* 첫 실행 */ }

function computeRanking() {
  const all = [...quakeEvents(), ...gdacsEvents(), ...outageEvents(), ...gpsjamEvents(), ...newsEvents(), ...emergencyEvents(), ...extraEvents(), ...krEvents()]
    .filter((e) => isNum(e.lat) && isNum(e.lng));
  // 상태형 사건(진행 중인 분쟁·공역 제한·식량 위기 등)은 시작 시각이 오래돼도 지금 유효하므로 교차확인 시 현재 시각으로 본다
  const now = Date.now();
  const tOf = (x) => (x.ongoing ? now : x.time);
  for (const e of all) {
    e.confirmedBy = [];
    const kinds = new Set();
    for (const o of all) {
      if (o.kind === e.kind || Math.abs(tOf(o) - tOf(e)) > 2 * DAY) continue;
      // 한국 피드끼리는 나라 전체가 500km 안이라 서로 무관한 사건이 '교차 확인'되지 않게 150km 로 좁힌다
      if (distKm(e.lat, e.lng, o.lat, o.lng) > (KR_KIND_SET.has(e.kind) && KR_KIND_SET.has(o.kind) ? 150 : 500)) continue;
      if (e.confirmedBy.length < 5) e.confirmedBy.push({ kind: o.kind, title: o.title, id: o.id });
      kinds.add(o.kind);
    }
    // 식량 위기·분쟁지역 공역 회보는 수개월 지속되는 배경 상태라 확인 가중치를 절반만 준다
    const boost = Math.min(20, [...kinds].reduce((s, k) => s + (BACKGROUND_KINDS.has(k) ? 5 : 10), 0));
    // 상태형(진행 중)은 '지금도 유효'하므로 신선도도 현재 기준 — 1주 늦게 나오는 해협 통계·식량 위기가 묻히지 않게
    e.score = Math.min(100, Math.round(e.base * recency(tOf(e)) + boost));
    e.severity = e.score >= 60 ? 'critical' : e.score >= 35 ? 'warning' : 'info';
    e.layers = [...new Set([...(KIND_LAYERS[e.kind] || []), ...[...kinds].flatMap((k) => KIND_LAYERS[k] || [])])];
    e.lat = +e.lat.toFixed(4); e.lng = +e.lng.toFixed(4);
    // ongoing 은 화면에서 '며칠 전'이 아니라 '언제 자료'로 보여 주는 데 쓰므로 남긴다
    delete e.base; e.ongoing = !!e.ongoing;
  }
  all.sort((a, b) => b.score - a.score || b.time - a.time);
  ranked = { updatedAt: Date.now(), items: all };
  // 화면에 보이는 상위 보도 급증부터 한 줄을 만든다(비동기 — 랭킹은 기다리지 않음)
  const topCells = new Set(all.filter((e) => e.kind === 'news').slice(0, 15).map((e) => e.id.split(':')[1]));
  refreshHeadlines(feeds.news.items.filter((n) => n.spike && topCells.has(String(n.cell))));
  recordHistory(all);
}

// 처음 보는 사건을 월별 jsonl 에 적재(타임라인 재생용)
function recordHistory(items) {
  const now = Date.now(); const lines = {};
  for (const e of items) {
    if (seen.has(e.id)) continue;
    seen.set(e.id, now);
    const f = path.join(HIST_DIR, `events-${new Date(now).toISOString().slice(0, 7)}.jsonl`);
    (lines[f] || (lines[f] = [])).push(JSON.stringify({ firstSeen: now, ...e }));
  }
  for (const [f, ls] of Object.entries(lines)) fs.appendFileSync(f, ls.join('\n') + '\n');
  if (Object.keys(lines).length) {
    for (const [k, t] of seen) if (now - t > 40 * DAY) seen.delete(k);
    fs.promises.writeFile(SEEN_FILE, JSON.stringify(Object.fromEntries(seen))).catch(() => {});
  }
}

export function startIntel() {
  setTimeout(() => { try { computeRanking(); } catch (e) { log('rank', e.message); } }, 30_000);
  setInterval(() => { try { computeRanking(); } catch (e) { log('rank', e.message); } }, 60_000).unref();
}
function getRanked() { if (Date.now() - ranked.updatedAt > 60_000) { try { computeRanking(); } catch (e) { log('rank', e.message); } } return ranked; }

export function topEvents(limit = 10) {
  const r = getRanked();
  // 우리나라 사건은 세계 기준 점수로는 상위 10건에 잘 못 든다(당진 화재 재난문자 55점 = 28위). 사용자 생활권이라 따로 묶어 준다.
  // 같은 제목(같은 문자 재발송)은 한 건만, 최근 것부터 최대 5건
  const since = Date.now() - DAY, seenTitle = new Set(), domestic = [];
  for (const e of [...r.items].filter((x) => KR_KIND_SET.has(x.kind) && x.time >= since).sort((a, b) => b.time - a.time)) {
    if (seenTitle.has(e.title)) continue;
    seenTitle.add(e.title); domestic.push(e);
    if (domestic.length >= 15) break;
  }
  return { updatedAt: r.updatedAt, items: r.items.slice(0, clamp(limit | 0 || 10, 1, 200)), domestic };
}

// ── 이력 ──
export function historyEvents({ from, to, kinds }) {
  from = Number(from) || Date.now() - 7 * DAY; to = Number(to) || Date.now();
  const ks = kinds ? new Set(String(kinds).split(',').filter(Boolean)) : null;
  const months = new Set();
  for (let t = from; t <= to + 31 * DAY; t += 28 * DAY) { const m = new Date(Math.min(t, to)).toISOString().slice(0, 7); months.add(m); }
  months.add(new Date(to).toISOString().slice(0, 7));
  const out = [];
  for (const m of [...months].sort()) {
    let txt; try { txt = fs.readFileSync(path.join(HIST_DIR, `events-${m}.jsonl`), 'utf8'); } catch { continue; }
    for (const ln of txt.split('\n')) {
      if (!ln) continue;
      let e; try { e = JSON.parse(ln); } catch { continue; }
      if (e.firstSeen < from || e.firstSeen > to) continue;
      if (ks && !ks.has(e.kind)) continue;
      out.push(e);
    }
  }
  out.sort((a, b) => a.firstSeen - b.firstSeen);
  return { from, to, count: out.length, items: out.slice(-5000) };
}

const fluxRe = (arr) => arr.map((s) => s.replace(/[^0-9_-]/g, '')).join('|');
function cellsWithin(lat, lng, radiusKm, step) {
  // step 크기 격자 중 반경 안(셀 중심 기준 + 셀 반대각 여유)에 드는 키 목록
  const keyFn = step === 5 ? cell5 : cell1;
  const out = new Set([keyFn(lat, lng)]);
  const dLat = radiusKm / 111 + step, dLng = radiusKm / (111 * Math.max(0.1, Math.cos(lat * Math.PI / 180))) + step;
  for (let a = Math.max(-90, lat - dLat); a <= Math.min(90, lat + dLat); a += step / 2) {
    for (let b = lng - dLng; b <= lng + dLng; b += step / 2) {
      const bb = ((b + 540) % 360) - 180;
      const k = keyFn(a, bb); const [ca, cb] = k.split('_').map(Number);
      const cLat = step === 5 ? ca + 2.5 : ca, cLng = step === 5 ? cb + 2.5 : cb;
      if (distKm(lat, lng, cLat, cLng) <= radiusKm + (step === 5 ? 390 : 80)) out.add(k);
    }
  }
  return [...out].slice(0, 400);
}
// 시간별 합계: 같은 셀의 한 시간 안 10분 스냅샷들은 평균, 셀들끼리는 합
export async function historyCells({ lat, lng, radiusKm = 300, days = 7 }) {
  lat = Number(lat); lng = Number(lng); radiusKm = clamp(Number(radiusKm) || 300, 10, 3000); days = clamp(Number(days) || 7, 1, 90);
  if (!isNum(lat) || !isNum(lng)) throw Object.assign(new Error('lat,lng required'), { status: 400 });
  const cells = cellsWithin(lat, lng, radiusKm, 5);
  const flux = `from(bucket:"${INFLUX_BUCKET}") |> range(start:-${days}d)
 |> filter(fn:(r)=> r._measurement=="gv_cell" and r.cell =~ /^(${fluxRe(cells)})$/)
 |> aggregateWindow(every:1h, fn:mean, createEmpty:false)
 |> group(columns:["_field","_time"]) |> sum() |> group()`;
  const rows = await influxQuery(flux);
  const byT = new Map();
  for (const r of rows) {
    if (!r._time || !r._field) continue;
    const t = Date.parse(r._time); const o = byT.get(t) || { t, ships: 0, flights: 0, mil: 0 };
    o[r._field] = Math.round(Number(r._value) || 0); byT.set(t, o);
  }
  return { lat, lng, radiusKm, days, cells: cells.length, items: [...byT.values()].sort((a, b) => a.t - b.t) };
}
async function newsTrend(lat, lng, radiusKm, days = 7) {
  const cells = cellsWithin(lat, lng, radiusKm, 1);
  const flux = `from(bucket:"${INFLUX_BUCKET}") |> range(start:-${days}d)
 |> filter(fn:(r)=> r._measurement=="gv_news" and r._field=="count" and r.cell =~ /^(${fluxRe(cells)})$/)
 |> group(columns:["_time"]) |> sum() |> group()`;
  const rows = await influxQuery(flux);
  return rows.filter((r) => r._time).map((r) => ({ t: Date.parse(r._time), v: Math.round(Number(r._value) || 0) })).sort((a, b) => a.t - b.t);
}

const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return 'source'; } };
// ── 지역 브리핑 ──
const regionJobs = new Map(); // key → 진행 중 요약 Promise
const regionCache = new Map(); // cellKey → {at, summary, citations} | {pending}
async function weatherAt(lat, lng) {
  const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&current=temperature_2m,wind_speed_10m,weather_code&wind_speed_unit=ms`, { signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`open-meteo ${r.status}`);
  const c = (await r.json()).current || {};
  return { temp: c.temperature_2m ?? null, wind: c.wind_speed_10m ?? null, weather_code: c.weather_code ?? null, time: c.time || null, units: { temp: '°C', wind: 'm/s' } };
}
const countWithin = (list, lat, lng, km) => { let n = 0; for (const x of list) if (Math.abs(x.lat - lat) < km / 100 + 1 && distKm(lat, lng, x.lat, x.lng) <= km) n++; return n; };

// wantSummary: 사용자가 '요약 만들기'를 눌렀을 때만 LLM 을 부른다(지역을 누를 때마다 1분 기다리지 않게).
// 누르지 않아도 10분 안에 만든 요약이 캐시에 있으면 그대로 돌려준다(비용 0).
export async function region({ lat, lng, radiusKm = 300, wantSummary = false }, llm) {
  lat = Number(lat); lng = Number(lng); radiusKm = clamp(Number(radiusKm) || 300, 10, 3000);
  if (!isNum(lat) || !isNum(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw Object.assign(new Error('lat,lng required'), { status: 400 });
  const r = getRanked();
  // 같은 재난문자가 여러 번 발송되면 같은 제목이 겹쳐 보여서 제목 기준으로 한 건만(점수 높은 쪽)
  const seenT = new Set();
  const events = r.items.filter((e) => distKm(lat, lng, e.lat, e.lng) <= radiusKm && !seenT.has(e.title) && seenT.add(e.title)).slice(0, 20);
  const newsNear = feeds.news.items.filter((n) => distKm(lat, lng, n.lat, n.lng) <= radiusKm).sort((a, b) => b.count2h - a.count2h).slice(0, 8)
    .map((n) => ({ place: n.place, count2h: n.count2h, ratio: n.ratio, topUrls: n.topUrls, ...((headlineFor(n) || n.topic) ? { topic: headlineFor(n) || n.topic } : {}) }));
  const nearestNews = feeds.news.items.filter((n) => distKm(lat, lng, n.lat, n.lng) <= Math.min(radiusKm, 150)).sort((a, b) => distKm(lat, lng, a.lat, a.lng) - distKm(lat, lng, b.lat, b.lng))[0];
  const place = nearestNews?.place || nearestCountry(lat, lng)?.name || null;
  const nearby = [...nearbyContext(lat, lng, radiusKm), ...krNearbyContext(lat, lng, radiusKm)];
  const counts = { flights: countWithin(feeds.flights.items, lat, lng, radiusKm), ships: countWithin(feeds.ships.items, lat, lng, radiusKm), mil: countWithin(feeds.mil.items, lat, lng, radiusKm) };
  const [weather, cellsH, newsH] = await Promise.allSettled([weatherAt(lat, lng), historyCells({ lat, lng, radiusKm, days: 7 }), newsTrend(lat, lng, radiusKm)]);
  const trend = {
    ships: cellsH.status === 'fulfilled' ? cellsH.value.items.map((x) => ({ t: x.t, v: x.ships })) : [],
    news: newsH.status === 'fulfilled' ? newsH.value : [],
  };
  // 인용 목록: 사건 출처 + 뉴스 상위 URL
  const citations = [];
  const cite = (name, url) => { if (!url) return null; let c = citations.find((x) => x.url === url); if (!c) { c = { n: citations.length + 1, name, url }; citations.push(c); } return c.n; };
  const evLines = events.slice(0, 8).map((e) => { const n = cite(e.sources[0]?.name || e.kind, e.sources[0]?.url); return `- [${n}] ${e.title} (${e.summary}; score ${e.score}, ${new Date(e.time).toISOString().slice(0, 16)}Z)`; });
  const nearbyLines = nearby.map((g) => {
    const top = g.items[0]; const n = cite(g.label, top?.url);
    return `- [${n}] ${g.label} ${g.count}건${g.fatalities ? `(사망 ${g.fatalities}명)` : ''}: ${top?.title || ''}${top?.summary ? ` — ${String(top.summary).slice(0, 120)}` : ''}`;
  });
  const newsLines = newsNear.slice(0, 5).map((nw) => { const ns = nw.topUrls.slice(0, 2).map((u) => cite(hostOf(u), u)); return `- ${nw.place}: 최근 2h 보도 ${nw.count2h}건 (평소 대비 ${nw.ratio}배)${nw.topic ? ` — ${nw.topic}` : ''} 기사 ${ns.map((n) => `[${n}]`).join('')}`; });
  const key = `${cell1(lat, lng)}:${Math.round(radiusKm / 100)}`;
  let summary = null, cached = regionCache.get(key);
  let summaryAt = null;
  if (wantSummary !== 'force' && cached?.summary && Date.now() - cached.at < 10 * 60_000) { summary = cached.summary; summaryAt = cached.at; citations.length = 0; citations.push(...cached.citations); }
  else if (llm && wantSummary) {
    const w = weather.status === 'fulfilled' ? weather.value : null;
    const prompt = `지역: ${place || ''} (위도 ${lat.toFixed(2)}, 경도 ${lng.toFixed(2)}, 반경 ${radiusKm}km)
현재 관측: 항공기 ${counts.flights}, 선박 ${counts.ships}, 군용기 ${counts.mil}${w ? `, 기온 ${w.temp}°C, 풍속 ${w.wind}m/s, 날씨코드 ${w.weather_code}` : ''}
주요 사건:
${evLines.join('\n') || '- 없음'}
주변 상황 지표(해협 통항·분쟁·공역·전력망·감염병·식량·인터넷 경로·쓰나미·공습경보·환율):
${nearbyLines.join('\n') || '- 없음'}
뉴스 동향:
${newsLines.join('\n') || '- 없음'}

위 자료만 근거로 이 지역의 현재 상황을 한국어 짧은 문장 정확히 3개로 요약하라. 근거가 된 자료의 번호를 [n] 형태로 문장 끝에 붙여라(번호는 위 목록에 있는 것만). 자료가 없으면 "특이 사항 없음"을 분명히 말하라. 요약문만 출력.`;
    // 같은 지역 요약이 이미 만들어지는 중이면 그 작업을 함께 기다린다(연타·여러 기기 → AI 중복 호출 방지)
    let job = regionJobs.get(key);
    if (!job) {
      job = llm({ system: '너는 간결한 상황 분석가다. 주어진 자료 밖의 사실을 지어내지 않는다.', prompt, timeout: 60 })
        .then((text) => { const s = text.replace(/^["'\s]+|["'\s]+$/g, ''); regionCache.set(key, { at: Date.now(), summary: s, citations: [...citations] }); return s; })
        .catch((e) => { log('region llm', e.message); return null; })
        .finally(() => regionJobs.delete(key));
      regionJobs.set(key, job);
    }
    // 최대 45초만 기다리고, 늦으면 summary=null 로 먼저 응답(백그라운드 완료 후 캐시에 저장 → 다음 호출에 반영)
    summary = await Promise.race([job, new Promise((res) => setTimeout(() => res(null), 45_000))]);
    if (summary) { const c = regionCache.get(key); summaryAt = c?.at || Date.now(); if (c?.citations) { citations.length = 0; citations.push(...c.citations); } }
  }
  if (regionCache.size > 500) for (const [k, v] of regionCache) if (Date.now() - v.at > 30 * 60_000) regionCache.delete(k);
  return {
    lat, lng, radiusKm, place,
    weather: weather.status === 'fulfilled' ? weather.value : null,
    counts, events, news: newsNear, nearby, trend,
    summary, summaryAt, citations: summary ? citations : [],
    ...(cellsH.status === 'rejected' ? { trendError: cellsH.reason?.message } : {}),
  };
}

// ── 자연어 질의 ──
function parseJsonLoose(text) {
  const s = text.replace(/```(?:json)?/g, '');
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; }
}
export async function ask(q, llm) {
  q = String(q || '').trim().slice(0, 500);
  if (!q) throw Object.assign(new Error('q required'), { status: 400 });
  const r = getRanked();
  const top = r.items.slice(0, 25);
  const ctx = top.map((e) => `${e.id} | ${e.kind} | ${e.title} | ${e.lat.toFixed(2)},${e.lng.toFixed(2)} | score ${e.score} | ${new Date(e.time).toISOString().slice(0, 16)}Z`).join('\n');
  const st = Object.entries(feedStatus()).map(([k, v]) => `${k}:${v.ok ? 'ok' : 'err'}(${v.count})`).join(', ');
  const prompt = `사용자 질문: ${q}

현재 시각 ${new Date().toISOString().slice(0, 16)}Z. 지금 시스템이 보고 있는 상위 사건(id | 종류 | 제목 | 좌표 | 점수 | 시각):
${ctx || '(없음)'}

피드 상태: ${st}
켤 수 있는 지도 레이어 id: ${LAYER_IDS.join(', ')}

규칙:
- answer: 한국어 4문장 이하. 위 사건 목록을 근거로 답하고, 사건 id 는 answer 본문에 쓰지 말고 eventIds 에만 넣는다(화면이 사건 버튼으로 보여 준다). 피드 이름(flights 등) 같은 내부 용어도 쓰지 않는다. 목록에 없으면 "현재 수집된 사건 중에는 없음"이라고 말하고 일반 지식으로 짧게 보충 가능.
- view: 질문이 특정 장소를 가리키면 그 장소를 보여줄 {"lat":숫자,"lng":숫자,"altKm":카메라고도km}. 목록에 없는 장소라도 네가 아는 좌표를 써도 된다. 장소가 없으면 null.
- layers: 위 레이어 id 중 관련 있는 것만.
- eventIds: 근거로 쓴 사건 id 목록(위 목록에 있는 것만).
반드시 다음 형식의 JSON 객체 하나만 출력(설명·코드블록 금지):
{"answer":"...","view":{"lat":0,"lng":0,"altKm":1500}|null,"layers":[],"eventIds":[]}`;
  const text = await llm({ system: '너는 세계 상황 인식 대시보드의 분석 보조다. 출력은 오직 JSON.', prompt, timeout: 60 });
  const j = parseJsonLoose(text);
  if (!j) return { answer: text.slice(0, 600) || '응답을 해석하지 못했습니다.', view: null, layers: [], eventIds: [], parseError: true };
  const ids = new Set(r.items.map((e) => e.id));
  let view = null;
  if (j.view && isNum(Number(j.view.lat)) && isNum(Number(j.view.lng))) {
    view = { lat: clamp(Number(j.view.lat), -90, 90), lng: clamp(Number(j.view.lng), -180, 180), altKm: clamp(Number(j.view.altKm) || 1500, 1, 40000) };
  }
  return {
    // 모델이 그래도 id 를 괄호로 붙이면 지운다 — 사용자에게는 의미 없는 문자열이다
    answer: String(j.answer || '').replace(new RegExp(`\\s*\\((?:\\s*(?:${ALL_KINDS.join('|')}):[^()]*)\\)`, 'g'), '').slice(0, 1200),
    view,
    layers: (Array.isArray(j.layers) ? j.layers : []).filter((l) => LAYER_IDS.includes(l)),
    eventIds: (Array.isArray(j.eventIds) ? j.eventIds : []).filter((id) => ids.has(id)),
  };
}
export { COUNTRIES };
