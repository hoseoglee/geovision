import PlaceSearchHint from '../PlaceSearchHint';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Check, ChevronLeft, ChevronRight, MapPin, Play, Search, Sparkles } from 'lucide-react';
import {
  MULTI_MAX, cctvKindOf, getAllCCTVs, getMultiCCTVs, isExtraCamId, isNewCam, setMultiCCTVs, subscribeAllCCTVs, subscribeMultiCCTVs,
  toExtraCCTV, toggleMultiCCTV, type CCTVData, type ExtraCamRow,
} from '@/providers/CCTVProvider';
import { flyTo } from '@/store/useIntelStore';
import { useAppStore } from '@/store/useAppStore';
import { ccOf, countryKo } from '@/utils/country';
import { cleanName } from './common';
import { PUBLIC } from '@/publicMode';
import { publicCatalog } from '@/providers/publicCatalog';
import { dateLocale, t, useLang } from '@/i18n/publicI18n';
import { camNameOrig, camNameSearch, ensureCamNames, ensureCityNames, trName, useCamNames } from '@/i18n/camNames';
import { useTrackTyping } from '@/lib/activity';

/**
 * CCTV 메뉴의 '국가별 관광명소'·'전체 리스트' 탭 (2026-12-13).
 * 나라 → (카메라가 많은 나라는 도시) → 카메라 순으로 내려간다. 카메라를 누르면 지도가 그곳으로 가고 바로 재생한다.
 * 목록은 서버 DB 전체(/api/cctv/catalog — 지도에 아직 안 받은 지역 포함) + 브라우저에만 있는 카메라(유튜브 고정 목록·국내 ITS·Windy)를 합친다.
 */
export type CatalogScope = 'scenic' | 'all';
type CountryRow = { cc: string; n: number; video: number };
type CityRow = { city: string; n: number; video: number; lat: number; lng: number };
type Resp = { total: number; countries?: CountryRow[]; cities?: CityRow[]; items?: ExtraCamRow[] };
/** 새로 추가된 카메라를 맨 위에(최근 것부터), 그다음 영상 되는 것 → 도시 → 이름 */
const byNewThenVideo = (a: CCTVData, b: CCTVData) => (isNewCam(b) ? b.addedAt! : 0) - (isNewCam(a) ? a.addedAt! : 0)
  || Number(hasVideo(b)) - Number(hasVideo(a)) || (a.city || '').localeCompare(b.city || '') || a.name.localeCompare(b.name);
const NEW_SHOW = 5;
/** 들어온 날짜(짧게, 화면 언어) */
const addedDay = (t: number) => new Date(t * 1000).toLocaleDateString(dateLocale(), { month: 'numeric', day: 'numeric' });

const api = (q: string) => PUBLIC
  ? publicCatalog(new URLSearchParams(q)).catch(() => null) as Promise<Resp | null>
  : fetch(`${import.meta.env.BASE_URL}api/cctv/catalog?${q}`).then((r) => (r.ok ? r.json() as Promise<Resp> : null)).catch(() => null);
const SHOW = 200;

/** 브라우저 쪽 카메라 중 이 탭에 들어갈 것 — 관광명소는 명소·전경·항만 */
function localFor(scope: CatalogScope, all: CCTVData[]): CCTVData[] {
  return all.filter((c) => {
    if (isExtraCamId(c.id)) return false; // 서버 목록에 이미 있다
    if (scope === 'all') return true;
    const k = cctvKindOf(c);
    return k === 'landmark' || k === 'scenic' || k === 'port';
  });
}
// 원본 사이트 영상도 서버가 중계해 이 화면에서 바로 재생되므로 '실시간'으로 같이 센다(재생 창 표시와 같은 말)
// 공개판엔 중계 서버가 없어 원본 사이트 영상은 '실시간'이 아니다(원본 링크로 연다)
const relayed = (c: CCTVData) => !PUBLIC && (!!c.sniffOk || c.source === 'skyline' || (c.source === 'earthcam' && /earthcam\.com/.test(c.pageUrl || '')) || /youtu/.test(c.pageUrl || ''));
const hasVideo = (c: CCTVData) => c.source !== 'windy' && !!(c.hlsUrl || c.embedUrl || relayed(c));
const kindLabel = (c: CCTVData) => t(c.source === 'windy' ? '타임랩스' : hasVideo(c) ? '실시간' : c.videoUrl ? '짧은 영상' : c.imageUrl ? '정지화면' : '공식 페이지');
const NO_CITY = '(도시 정보 없음)';
/** CamList 안 '새로 추가' 묶음 표시용 키(도시 이름과 겹치지 않게) */
const NEW_GROUP = '\u0000new';
/** 도시 묶음 이름 — 화면 언어로(사전은 scripts/translate-cam-names.py 가 도시 이름도 옮겨 둔다) */
const cityLabel = (c: string) => (c === NO_CITY ? t(NO_CITY) : trName(c));
/** 도시로 묶었으니 이름 끝의 같은 도시 꼬리(' - Rome')는 뺀다 */
function shortName(c: CCTVData, city: string): string {
  const n = cleanName(c);
  const m = /^(.*\S)\s*[-–,]\s*([^-–,]+)$/.exec(n);
  const tail = m ? m[2].trim().slice(0, 3).toLowerCase() : '';
  // 이름이 번역됐으면 꼬리도 번역된 도시 이름이라 둘 다 견준다
  return m && (tail === city.trim().slice(0, 3).toLowerCase() || tail === trName(city).trim().slice(0, 3).toLowerCase()) ? m[1] : n;
}

export function useCatalogTotal(): number | null {
  const [n, setN] = useState<number | null>(null);
  const all = useSyncExternalStore(subscribeAllCCTVs, getAllCCTVs);
  useEffect(() => { api('scope=all').then((r) => r && setN(r.total)); }, []);
  const local = useMemo(() => localFor('all', all).length, [all]);
  return n === null ? null : n + local;
}

export default function CctvCatalog({ scope }: { scope: CatalogScope }) {
  const lang = useLang();
  useCamNames(); // 도시 이름 사전이 도착하면 다시 그린다
  const all = useSyncExternalStore(subscribeAllCCTVs, getAllCCTVs);
  const local = useMemo(() => localFor(scope, all), [scope, all]);
  const key = `gv.cctvCat.${scope}`;
  const saved = (() => { try { return JSON.parse(localStorage.getItem(key) || '{}') as { cc?: string; city?: string }; } catch { return {}; } })();
  const [cc, setCc] = useState<string | null>(saved.cc ?? null);
  const [city, setCity] = useState<string | null>(saved.city ?? null);
  const [q, setQ] = useState('');
  useTrackTyping(q, 'catalog');
  const [data, setData] = useState<Resp | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [limit, setLimit] = useState(SHOW);
  // 나라 목록은 따로 한 번 받아 둔다 — 검색 중에도 '프랑스'처럼 나라 이름이 맞으면 나라 줄을 같이 보여 주려고
  const [countryData, setCountryData] = useState<CountryRow[] | null>(null);
  useEffect(() => { let alive = true; api(`scope=${scope}`).then((r) => { if (alive && r?.countries) setCountryData(r.countries); }); return () => { alive = false; }; }, [scope]);

  useEffect(() => { ensureCityNames(cc); }, [cc, lang]);
  useEffect(() => { try { localStorage.setItem(key, JSON.stringify({ cc, city })); } catch { /* 저장 못 해도 동작 */ } }, [key, cc, city]);

  // 새로 추가된 카메라(최근 3일) — 나라 목록 맨 위에 따로 묶어 보여 준다(2026-12-18 사용자 요청)
  const [fresh, setFresh] = useState<CCTVData[]>([]);
  const [freshTotal, setFreshTotal] = useState(0);
  const [freshLimit, setFreshLimit] = useState(NEW_SHOW);
  useEffect(() => {
    let alive = true;
    api(`scope=${scope}&new=1`).then((r) => { if (alive && r?.items) { setFresh(r.items.map(toExtraCCTV).filter(isNewCam).sort(byNewThenVideo)); setFreshTotal(r.total); } });
    return () => { alive = false; };
  }, [scope]);

  // 검색어는 잠깐 멈췄을 때만 서버에 묻는다
  const text = q.trim();
  useEffect(() => {
    let alive = true;
    setLoading(true); setFailed(false); setLimit(SHOW);
    const params = new URLSearchParams({ scope });
    if (cc) params.set('cc', cc);
    if (city) params.set('city', city);
    if (text.length >= 2) params.set('q', text);
    const t = setTimeout(() => api(params.toString()).then((r) => { if (!alive) return; setData(r); setFailed(!r); setLoading(false); }), text ? 300 : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [scope, cc, city, text]);

  // 나라 목록 = 서버 나라별 개수 + 브라우저 카메라 개수
  const countries = useMemo(() => {
    const m = new Map<string, CountryRow>();
    for (const r of countryData ?? []) m.set(r.cc, { ...r });
    for (const c of local) {
      const k = ccOf(c.country);
      const e = m.get(k) ?? { cc: k, n: 0, video: 0 };
      e.n++; if (hasVideo(c)) e.video++;
      m.set(k, e);
    }
    let rows = [...m.values()].sort((a, b) => b.n - a.n);
    const k = text.toLowerCase();
    if (k) rows = rows.filter((r) => `${countryKo(r.cc)} ${r.cc}`.toLowerCase().includes(k));
    return rows;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [countryData, local, text, lang]);

  // 카메라 목록 = 서버 결과 + (그 나라·도시·검색어에 맞는) 브라우저 카메라. 영상 되는 것 먼저
  const items = useMemo(() => {
    if (!data?.items && !text && !(cc && !data?.cities)) return [];
    const k = text.toLowerCase();
    const mine = local.filter((c) => (!cc || ccOf(c.country) === cc) && (!city || c.city === city)
      && (!k || `${camNameSearch(c)} ${c.city} ${c.country}`.toLowerCase().includes(k)));
    const seen = new Set<string>();
    const out: CCTVData[] = [];
    for (const c of [...mine, ...(data?.items ?? []).map(toExtraCCTV)]) { if (!seen.has(c.id)) { seen.add(c.id); out.push(c); } }
    return out.sort(byNewThenVideo);
  }, [data, local, cc, city, text]);

  // 도시 목록이 오는 큰 나라(미국 등)에서도 브라우저 카메라(유튜브·국내 ITS)는 도시로 묶어 끼워 넣는다
  const cities = useMemo(() => {
    if (!data?.cities) return null;
    const m = new Map<string, CityRow>(data.cities.map((r) => [r.city, { ...r }]));
    for (const c of local) {
      if (ccOf(c.country) !== cc) continue;
      const k = c.city || '(도시 정보 없음)';
      const e = m.get(k) ?? { city: k, n: 0, video: 0, lat: c.lat, lng: c.lng };
      e.n++; if (hasVideo(c)) e.video++;
      m.set(k, e);
    }
    return [...m.values()].sort((a, b) => b.video - a.video || b.n - a.n);
  }, [data, local, cc]);

  // 나라·도시를 오가면 목록을 맨 위부터 보여 준다
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => { rootRef.current?.closest('.overflow-y-auto')?.scrollTo({ top: 0 }); }, [cc, city]);
  // 나라를 골랐으면 그 나라의 새 카메라만
  const freshHere = useMemo(() => (cc ? fresh.filter((c) => ccOf(c.country) === cc) : fresh), [fresh, cc]);
  const freshBox = freshHere.length > 0 && !text && (
    <section className="mb-3 p-2 rounded-lg border border-sky-300/25 bg-sky-300/[0.05]" aria-label={t('새로 추가된 카메라')}>
      <h3 className="flex flex-wrap items-baseline gap-x-1.5 mb-1 text-[12px] font-medium text-sky-200">
        <span className="inline-flex items-center gap-1.5"><Sparkles size={13} aria-hidden="true" />{t('새로 추가된 카메라')}</span>
        <span className="font-normal text-[11px] text-zinc-400">{t('최근 3일 · {n}대 · 최근 것부터', { n: (cc ? freshHere.length : Math.max(freshTotal, freshHere.length)).toLocaleString() })}</span>
      </h3>
      <CamList items={freshHere} limit={freshLimit} onMore={() => setFreshLimit((n) => n + 20)} loading={false} query="" flat />
    </section>
  );
  const back = () => { if (city) setCity(null); else { setCc(null); } setQ(''); };
  const mode: 'countries' | 'cities' | 'items' = text.length >= 2 ? 'items' : !cc ? 'countries' : !city && cities ? 'cities' : 'items';
  const countryHits = mode === 'items' && !cc ? countries.slice(0, 5) : [];
  const countryRow = (r: CountryRow) => (
    <li key={r.cc}>
      <button type="button" onClick={() => { setCc(r.cc); setCity(null); setQ(''); }}
        aria-label={t('{c}, 카메라 {n}대, 영상 {v}대. 눌러서 목록 보기', { c: countryKo(r.cc), n: r.n, v: r.video })}
        className="w-full flex items-center gap-2 px-2.5 py-1.5 max-md:min-h-[44px] rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
        <span className="flex-1 min-w-0 truncate text-[12.5px] text-zinc-100">{countryKo(r.cc)}</span>
        <span className="text-[11px] text-zinc-400 shrink-0 tabular-nums">{t('{n}대', { n: r.n.toLocaleString() })}{r.video ? <span className="text-emerald-300/80"> · {t('영상 {n}', { n: r.video.toLocaleString() })}</span> : null}</span>
        <ChevronRight size={14} aria-hidden="true" className="text-zinc-500 shrink-0" />
      </button>
    </li>
  );

  return (
    <div ref={rootRef}>
      {cc && (
        <div className="flex items-center gap-1 mb-2">
          <button type="button" onClick={back}
            className="inline-flex items-center gap-0.5 h-8 pl-1 pr-2 rounded-lg text-[12px] text-zinc-300 hover:text-zinc-50 hover:bg-white/[0.08] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
            <ChevronLeft size={14} aria-hidden="true" />{city ? countryKo(cc) : t('나라 목록')}
          </button>
          <span className="flex-1 min-w-0 truncate text-[12.5px] font-medium text-zinc-100 text-right">{city ? cityLabel(city) : countryKo(cc)}</span>
        </div>
      )}
      <label className="relative block mb-2">
        <span className="sr-only">{t('카메라 찾기')}</span>
        <Search size={13} aria-hidden="true" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={cc ? t('{p} 안에서 이름으로 찾기', { p: city ? cityLabel(city) : countryKo(cc) }) : t('나라(한글)·도시·카메라 이름으로 찾기')}
          className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/10 text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
        />
      </label>

      {loading && !data && !countryData && <p className="py-4 text-center text-[12.5px] text-zinc-400" aria-live="polite">{t('목록을 불러오는 중입니다…')}</p>}
      {failed && <p className="py-4 text-center text-[12.5px] text-zinc-400" role="alert">{t('목록을 불러오지 못했습니다 — 잠시 뒤 다시 열어 보세요')}</p>}

      {mode === 'countries' && (
        <>
          {/* 검색어가 나라 이름이면 나라 줄이, 아니면 카메라가 나온다 */}
          {freshBox}
          <p className="mb-1.5 text-[11px] text-zinc-500">{t('{n}개 나라 · 카메라 많은 순', { n: countries.length })} · <span className="text-emerald-300/80">{t('초록 숫자')}</span> = {t('여기서 바로 움직이는 영상으로 볼 수 있는 대수')}</p>
          <ul className="space-y-1">
            {countries.map(countryRow)}
          </ul>
        </>
      )}

      {mode === 'cities' && cities && (
        <>
          {freshBox}
          <p className="mb-1.5 text-[11px] text-zinc-500">{t('카메라가 많아 도시별로 나눴습니다 · 바로 볼 수 있는 곳 먼저')}</p>
          <ul className="space-y-1">
            {cities.slice(0, limit).map((r) => (
              <li key={r.city}>
                <button type="button" onClick={() => { setCity(r.city); setQ(''); }}
                  aria-label={t('{c}, 카메라 {n}대. 눌러서 목록 보기', { c: cityLabel(r.city), n: r.n })}
                  className="w-full flex items-center gap-2 px-2.5 py-1.5 max-md:min-h-[44px] rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.08] text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
                  <MapPin size={12} aria-hidden="true" className="text-zinc-400 shrink-0" />
                  <span className="flex-1 min-w-0 truncate text-[12.5px] text-zinc-100">{cityLabel(r.city)}</span>
                  <span className="text-[11px] text-zinc-400 shrink-0 tabular-nums">{t('{n}대', { n: r.n.toLocaleString() })}{r.video ? <span className="text-emerald-300/80"> · {t('영상 {n}', { n: r.video.toLocaleString() })}</span> : null}</span>
                  <ChevronRight size={14} aria-hidden="true" className="text-zinc-500 shrink-0" />
                </button>
              </li>
            ))}
          </ul>
          {cities.length > limit && <MoreButton left={cities.length - limit} onClick={() => setLimit((n) => n + SHOW)} />}
        </>
      )}

      {countryHits.length > 0 && <ul className="space-y-1 mb-2.5" aria-label={t('이름이 맞는 나라')}>{countryHits.map(countryRow)}</ul>}
      {mode === 'items' && !(countryHits.length && !items.length) && <CamList items={items} limit={limit} onMore={() => setLimit((n) => n + SHOW)} loading={loading} query={text} />}
    </div>
  );
}

function MoreButton({ left, onClick }: { left: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      className="mt-2 w-full py-1.5 max-md:min-h-[44px] rounded-lg border border-white/10 text-[12px] text-zinc-300 hover:bg-white/[0.08] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
      {t('{n}개 더 보기', { n: left.toLocaleString() })}
    </button>
  );
}

/** 카메라 목록 — 도시로 묶어 보여 준다. 이름을 누르면 그곳으로 가서 바로 재생, 네모를 누르면 동시 보기에 더하기 */
function CamList({ items, limit, onMore, loading, query, flat }: { items: CCTVData[]; limit: number; onMore: () => void; loading: boolean; query: string; flat?: boolean }) {
  const multi = useSyncExternalStore(subscribeMultiCCTVs, getMultiCCTVs);
  const setMapFocus = useAppStore((s) => s.setMapFocus);
  const [fullMsg, setFullMsg] = useState(false);
  const shown = items.slice(0, limit);
  useCamNames();
  // 목록에 보이는 카메라의 이름 사전(화면 언어)을 받아 둔다 — 지도에 아직 안 받은 먼 지역 카메라도 있다
  useEffect(() => { ensureCamNames(shown); }, [shown]);
  // 새로 추가된 카메라는 도시로 나누지 않고 맨 위 한 묶음으로(최근 것부터) — 도시로 묶으면 다른 카메라 사이에 흩어진다
  const groups = useMemo(() => {
    const m = new Map<string, CCTVData[]>();
    const fresh = flat ? shown : shown.filter(isNewCam);
    if (fresh.length) m.set(NEW_GROUP, fresh);
    for (const c of shown) { if (fresh.includes(c)) continue; const k = c.city || '(도시 정보 없음)'; m.set(k, [...(m.get(k) ?? []), c]); }
    return [...m.entries()];
  }, [shown, flat]);
  const play = (c: CCTVData) => {
    flyTo({ lat: c.lat, lng: c.lng, altKm: 4 });
    setMapFocus({ id: `cctv:${c.id}`, lat: c.lat, lng: c.lng, label: cleanName(c) });
    setMultiCCTVs([c]);
  };
  if (!items.length) {
    return <>
      <p className="py-4 text-center text-[12.5px] text-zinc-400">{loading ? t('찾는 중입니다…') : query ? t("'{q}'에 맞는 카메라가 없습니다", { q: query }) : t('카메라가 없습니다')}</p>
      {!loading && query.trim().length >= 2 && <PlaceSearchHint q={query.trim()} />}
    </>;
  }
  return (
    <div>
      {/* 새로 추가 묶음(flat)은 위 제목에 대수가 있어 안내 줄을 빼고, 같이 보기 한도 알림만 */}
      {(!flat || fullMsg) && <p className="mb-1.5 text-[11px] text-zinc-500" aria-live="polite">
        {fullMsg ? t('같이 보기는 {n}대까지입니다 — 하나를 빼고 고르세요', { n: MULTI_MAX }) : t('{n}대 · 이름 = 바로 보기 · 네모 = 여러 대 같이 보기', { n: items.length.toLocaleString() })}
      </p>}
      {groups.map(([city, cams]) => (
        <section key={city} className="mb-2" aria-label={city === NEW_GROUP ? t('새로 추가된 카메라') : city}>
          {city === NEW_GROUP
            ? !flat && <h3 className="flex items-center gap-1 text-[11.5px] font-medium text-sky-200 mb-1"><Sparkles size={12} aria-hidden="true" />{t('새로 추가된 카메라')}</h3>
            : <h3 className="text-[11.5px] font-medium text-zinc-400 mb-1">{cityLabel(city)}</h3>}
          <ul className="space-y-0.5">
            {cams.map((c) => {
              const inView = multi.some((x) => x.id === c.id);
              const solo = inView && multi.length === 1;
              // 혼자 보는 중이면 네모는 비워 둔다(이름 누르기 = 바로 보기, 네모 = 같이 보기로 구분)
              const checked = inView && !solo;
              return (
                <li key={c.id} className="flex items-center gap-1">
                  <button type="button" role="checkbox" aria-checked={checked}
                    aria-label={t(checked ? '{name} 동시 보기에 빼기' : '{name} 동시 보기에 더하기', { name: cleanName(c) })}
                    onClick={() => { if (!solo) setFullMsg(!toggleMultiCCTV(c)); }}
                    className="w-8 h-8 max-md:w-10 max-md:h-10 -my-1 shrink-0 flex items-center justify-center rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
                    <span className={`w-5 h-5 flex items-center justify-center rounded border transition-colors
                      ${checked ? 'bg-amber-300 border-amber-300 text-zinc-900' : 'border-white/25 text-transparent hover:border-white/50'}`}>
                      <Check size={12} aria-hidden="true" />
                    </span>
                  </button>
                  <button type="button" onClick={(e) => { play(c); const el = e.currentTarget; setTimeout(() => el.scrollIntoView({ block: 'nearest' }), 400); }} aria-current={inView || undefined}
                    aria-label={t('{name}, {kind}. 누르면 그곳으로 가서 바로 재생합니다', { name: cleanName(c), kind: kindLabel(c) })}
                    className={`flex-1 min-w-0 flex items-center gap-2 px-2 py-1 max-md:min-h-[40px] rounded-md text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                      ${inView ? 'bg-amber-300/15 text-amber-100' : 'text-zinc-200 hover:bg-white/[0.06]'}`}>
                    <span className="flex-1 min-w-0 flex flex-col leading-tight" title={camNameOrig(c) ? `${cleanName(c)}\n${c.name}` : cleanName(c)}>
                      <span className="truncate text-[12.5px]">{city === NEW_GROUP ? cleanName(c) : shortName(c, city)}</span>
                      {/* 새로 추가 묶음은 도시로 안 나눴으니 어디인지·언제 들어왔는지 작게 */}
                      {city === NEW_GROUP && <span className="truncate text-[10.5px] text-zinc-500">{[c.city && trName(c.city), countryKo(ccOf(c.country))].filter(Boolean).join(', ')} · <span className="text-sky-300/80">{t('{d} 추가', { d: addedDay(c.addedAt!) })}</span></span>}
                      {/* 검색 결과에선 원래 이름도 작게 — 원문으로 찾았는데 번역만 보이면 무엇이 맞았는지 모른다 */}
                      {query && camNameOrig(c) && <span className="truncate text-[10.5px] text-zinc-500">{c.name}</span>}
                    </span>
                    <span className={`text-[11px] shrink-0 ${inView ? 'text-amber-300' : hasVideo(c) ? 'text-emerald-300/80' : 'text-zinc-500'}`}>{inView ? `${t('재생 중')} · ${kindLabel(c)}` : kindLabel(c)}</span>
                    <Play size={11} aria-hidden="true" className={`shrink-0 ${inView ? 'text-amber-300' : 'text-zinc-500'}`} />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {items.length > limit && <MoreButton left={items.length - limit} onClick={onMore} />}
    </div>
  );
}
