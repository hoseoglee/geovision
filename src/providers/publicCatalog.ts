// 공개판 카메라 목록 (2026-12-18) — 서버 /api/cctv/catalog 와 같은 응답을 브라우저에서 만든다.
// 나라 목록·전체 대수는 작은 요약(data/catalog.json)만으로 보여 주고(2026-12-23 — 첫 화면에서 색인 3MB 를 받느라 5초 걸렸다),
// 나라를 고르거나 검색할 때 색인(data/index.json.gz, 이름·도시·나라·좌표만)을 한 번 받고,
// 카메라 줄이 필요할 때만 그 카메라가 있는 지역 조각에서 재생 정보를 찾아 붙인다(server/extcams.mjs catalog() 와 같은 규칙).
import { PUBLIC_DATA } from '@/publicMode';
import { fetchGzJson } from '@/lib/gz';
import { isNewAt, resolvePublicCams, type ExtraCamRow } from './CCTVProvider';

/** [id, 이름, 도시, 나라, 나라코드, 위도, 경도, 표시(1=관광 전경, 2=실시간 영상), 들어온 시각(초, 최근 3일 안에 새로 추가된 것만)] */
type IndexRow = [string, string, string, string, string, number, number, number, number?];
const SCENIC = 1, VIDEO = 2;
let indexP: Promise<IndexRow[]> | null = null;
function loadIndex(): Promise<IndexRow[]> {
  if (!indexP) {
    indexP = fetchGzJson<{ rows?: IndexRow[] }>(`${PUBLIC_DATA}index.json.gz`)
      .then((b) => { if (!b?.rows) throw new Error('색인 없음'); return b.rows; })
      .catch(() => { indexP = null; return []; });
  }
  return indexP;
}

type CountryRow = { cc: string; n: number; video: number };
type CityRow = { city: string; n: number; video: number; lat: number; lng: number };
export type CatalogResp = { total: number; countries?: CountryRow[]; cities?: CityRow[]; items?: ExtraCamRow[] };

const CAT_DIRECT = 400;
const hasVideo = (r: IndexRow) => (r[7] & VIDEO) !== 0;
/** 새로 추가된 카메라면 들어온 시각(초), 아니면 0 — 색인을 만든 뒤 시간이 지났을 수 있어 여기서 다시 따진다 */
const addedOf = (r: IndexRow) => (r[8] && isNewAt(r[8]) ? r[8] : 0);
async function itemsOf(rows: IndexRow[], max: number): Promise<ExtraCamRow[]> {
  // 새로 추가된 카메라를 맨 위에(최근 것부터), 그다음 영상 되는 것 → 도시 → 이름 (server/extcams.mjs catalog() 와 같은 순서)
  const sorted = [...rows].sort((a, b) => addedOf(b) - addedOf(a) || Number(hasVideo(b)) - Number(hasVideo(a)) || a[2].localeCompare(b[2]) || a[1].localeCompare(b[1])).slice(0, max);
  const full = await resolvePublicCams(sorted.map((r) => ({ id: r[0], lat: r[5], lng: r[6] })));
  const byId = new Map(full.map((c) => [c.id, c]));
  return sorted.map((r) => { const c = byId.get(r[0]); const t = addedOf(r); return c && t ? { ...c, addedAt: t } : c; }).filter((c): c is ExtraCamRow => !!c);
}

type Summary = Record<'all' | 'scenic', { total: number; countries: CountryRow[] }>;
let summaryP: Promise<Summary | null> | null = null;
function loadSummary(): Promise<Summary | null> {
  summaryP ??= fetch(`${PUBLIC_DATA}catalog.json`).then((r) => (r.ok ? r.json() as Promise<Summary> : null)).catch(() => null)
    .then((s) => { if (!s) summaryP = null; return s; });
  return summaryP;
}

export async function publicCatalog(q: URLSearchParams): Promise<CatalogResp | null> {
  if (!q.get('cc') && !q.get('city') && !q.get('new') && !(q.get('q') || '').trim()) {
    const s = (await loadSummary())?.[q.get('scope') === 'scenic' ? 'scenic' : 'all'];
    if (s) return s;
  }
  let list = await loadIndex();
  if (!list.length) return null;
  if (q.get('scope') === 'scenic') list = list.filter((r) => (r[7] & SCENIC) !== 0);
  const cc = (q.get('cc') || '').toUpperCase();
  const city = q.get('city');
  const text = (q.get('q') || '').trim().toLowerCase();
  if (q.get('new') === '1') {
    const hit = list.filter((r) => (!cc || r[4] === cc) && addedOf(r) > 0);
    return { total: hit.length, items: await itemsOf(hit, 500) };
  }
  if (text) {
    const hit = list.filter((r) => (!cc || r[4] === cc) && `${r[1]} ${r[2]} ${r[3]}`.toLowerCase().includes(text));
    // 검색 결과는 여러 지역에 흩어져 있어 앞쪽 120대만 재생 정보를 받아 온다(나머지는 범위를 좁히면 보임)
    return { total: hit.length, items: await itemsOf(hit, 120) };
  }
  if (!cc) {
    const m = new Map<string, CountryRow>();
    for (const r of list) { const e = m.get(r[4]) || { cc: r[4], n: 0, video: 0 }; e.n++; if (hasVideo(r)) e.video++; m.set(r[4], e); }
    return { total: list.length, countries: [...m.values()].sort((a, b) => b.n - a.n) };
  }
  const inCc = list.filter((r) => r[4] === cc);
  if (city) { const hit = inCc.filter((r) => r[2] === city); return { total: hit.length, items: await itemsOf(hit, 1500) }; }
  if (inCc.length <= CAT_DIRECT) return { total: inCc.length, items: await itemsOf(inCc, CAT_DIRECT) };
  const m = new Map<string, CityRow>();
  for (const r of inCc) { const k = r[2] || '(도시 정보 없음)'; const e = m.get(k) || { city: k, n: 0, video: 0, lat: r[5], lng: r[6] }; e.n++; if (hasVideo(r)) e.video++; m.set(k, e); }
  return { total: inCc.length, cities: [...m.values()].sort((a, b) => b.video - a.video || b.n - a.n) };
}
