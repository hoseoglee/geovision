import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Check, ChevronDown, Play, Search, Sparkles } from 'lucide-react';
import type { CCTVData } from '@/providers/CCTVProvider';
import { cleanName } from './common';
import { WORLD_LANDMARKS } from '@/data/landmarkCCTVs';
import { EXTRA_LANDMARKS } from '@/data/officialLandmarkCams';
import { MULTI_MAX, isNewAt, landmarkNameOf, setMultiCCTVs, viewingCCTVs, getMultiCCTVs, subscribeMultiCCTVs, toggleMultiCCTV, camsForLandmark, distanceKm, getAllCCTVs, getSelectedCCTV, setSelectedCCTV, subscribeAllCCTVs, subscribeSelectedCCTV } from '@/providers/CCTVProvider';
import { flyTo, useIntelStore } from '@/store/useIntelStore';
import { useAppStore } from '@/store/useAppStore';
import { MenuCardItem } from './SideCard';
import CctvCatalog, { useCatalogTotal } from './CctvCatalog';
import { PUBLIC } from '@/publicMode';
import { t, useLang } from '@/i18n/publicI18n';
import { englishName, loadEnglishNames, trName, useCamNames } from '@/i18n/camNames';
import PlaceSearchHint from '../PlaceSearchHint';
import { countryKo } from '@/utils/country';
import { useTrackTyping } from '@/lib/activity';

/**
 * '주요 명소' (2026-12-12) — 왼쪽 패널 한 줄 → 누르면 나라별 명소 목록 카드.
 * 명소를 누르면 지도가 그곳으로 가고, 그 명소 카메라 중 바로 재생되는 것을 곧장 띄운다(따로 누를 필요 없음).
 */
type Lm = { cc: string; country: string; name: string; lat: number; lng: number; n: number; cams?: CCTVData[]; at?: number; far?: boolean };
/** 명소에서 이만큼 넘게 떨어진 카메라는 거리를 밝힌다 — 명소 자체는 안 보일 수 있다(2026-12-19) */
const FAR_KM = 1.5;
/** 목록 맨 위 '새로 추가된 명소' 묶음 키(나라 이름과 겹치지 않게) */
const NEW_GROUP = '\u0000new';
const camsOf = (l: Lm) => l.cams ?? camsForLandmark(l.name);

export function LandmarksLauncher() {
  useLang();
  useCamNames();
  // 카메라 목록(재생 불가로 빠지는 것 포함)이 바뀌면 다시 센다
  const all = useSyncExternalStore(subscribeAllCCTVs, getAllCCTVs);
  const list: Lm[] = useMemo(
    () => [...WORLD_LANDMARKS.map(({ cams: _c, ...l }) => l), ...EXTRA_LANDMARKS.filter((e) => !WORLD_LANDMARKS.some((w) => w.name === e.name))]
      // far = 바로 비추는 카메라가 없어 근처 카메라로 대신 보여 주는 명소(후지산처럼 멀리서 비추는 '직접' 카메라와 구분)
      .map((l) => { const cs = camsForLandmark(l.name); return { ...l, n: cs.length, far: cs.length > 0 && cs.every((c) => landmarkNameOf(c) !== l.name) }; })
      .filter((l) => l.n > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all],
  );
  // 2026-12-13: '주요 명소' → 'CCTV' 메뉴. 위 탭 [랜드마크 | 국가별 관광명소 | 전체 리스트], 아래 목록
  type Tab = 'landmark' | 'scenic' | 'all';
  const [tab, setTab] = useState<Tab>(() => { const v = localStorage.getItem('gv.cctvTab'); return v === 'scenic' || v === 'all' ? v : 'landmark'; });
  const pick = (t: Tab) => { setTab(t); localStorage.setItem('gv.cctvTab', t); };
  const total = useCatalogTotal();
  const TABS: [Tab, string][] = [['landmark', t('랜드마크')], ['scenic', t('나라별 관광명소')], ['all', t('전체 목록')]];
  return (
    <MenuCardItem
      id="landmarks"
      title={PUBLIC ? t('카메라 목록') : 'CCTV'}
      badge={<span className="text-amber-200">{total === null ? t('명소 {n}곳', { n: list.length }) : t('{n}대', { n: total.toLocaleString() })}</span>}
      line={t('랜드마크 {n}곳 · 나라별 관광명소 · 전체 목록 — 누르면 바로 재생', { n: list.length })}
    >
      <div role="tablist" aria-label={t('CCTV 목록 종류')} className="grid grid-cols-3 gap-1 p-0.5 mb-2.5 rounded-lg bg-white/[0.04] border border-white/10">
        {TABS.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => pick(id)}
            className={`py-1.5 max-md:min-h-[40px] rounded-md text-[12px] whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 ${tab === id ? 'bg-zinc-100 text-zinc-900 font-medium' : 'text-zinc-400 hover:text-zinc-100'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'landmark' && <LandmarkList key="lm" list={list} placeholder={t('명소·나라 이름으로 찾기 (예: 에펠, 일본)')} />}
      {tab === 'scenic' && <CctvCatalog key="scenic" scope="scenic" />}
      {tab === 'all' && <CctvCatalog key="all" scope="all" />}
    </MenuCardItem>
  );
}

function LandmarkList({ list, placeholder, limit }: { list: Lm[]; placeholder: string; limit?: number }) {
  const lang = useLang();
  const namesVer = useCamNames();
  // 공개판: 나라 이름은 고른 언어로(코드가 있을 때) — 데이터의 country 는 한국어
  const countryOf = (l: Lm) => (PUBLIC && lang !== 'ko' && /^[A-Z]{2}$/.test(l.cc) ? countryKo(l.cc) : l.country);
  const [q, setQ] = useState('');
  useTrackTyping(q, 'landmarks');
  useEffect(() => { if (q.trim()) loadEnglishNames(); }, [q]);
  // 카드를 다시 열어도 지금 재생 중인 명소가 보이게(기억)
  const [lastName, setLastName] = useState<string | null>(() => localStorage.getItem('gv.landmarkPlaying'));
  const setMapFocus = useAppStore((s) => s.setMapFocus);
  const setMobilePanelOpen = useIntelStore((s) => s.setMobilePanelOpen);

  const groups = useMemo(() => {
    // 띄어쓰기는 무시한다('에펠 탑' = '에펠탑')
    const flat = (s: string) => s.toLowerCase().replace(/\s+/g, '');
    const k = flat(q);
    let hit = k ? list.filter((l) => flat(`${l.name}|${trName(l.name)}|${englishName(l.name)}|${l.country}|${l.cc}|${PUBLIC ? countryOf(l) : ''}`).includes(k)) : list;
    // 도시 전경은 수천 곳이라 검색 없을 땐 카메라 많은 순으로 앞부분만
    if (limit && hit.length > limit) hit = hit.slice(0, limit);
    const m = new Map<string, Lm[]>();
    // 최근 3일 안에 새로 들어온 명소(장소 추천 등)는 나라와 상관없이 맨 위에, 최근 것부터(2026-12-18 사용자 요청)
    const fresh = hit.filter((l) => isNewAt(l.at)).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
    if (fresh.length) m.set(NEW_GROUP, fresh);
    for (const l of hit) { if (fresh.includes(l)) continue; const c = countryOf(l); m.set(c, [...(m.get(c) ?? []), l]); }
    return [...m.entries()];
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, q, limit, lang, namesVer]);

  // 카메라가 여러 대인 명소는 펼쳐서 한 대씩 골라 본다(2026-12-12 사용자 요청)
  const [openName, setOpenName] = useState<string | null>(() => (viewingCCTVs().length ? localStorage.getItem('gv.landmarkPlaying') : null));
  const playing = useSyncExternalStore(subscribeSelectedCCTV, getSelectedCCTV);
  const multi = useSyncExternalStore(subscribeMultiCCTVs, getMultiCCTVs);
  const [fullMsg, setFullMsg] = useState(false);
  // 마지막에 누른 명소의 카메라가 실제로 떠 있을 때만 '재생 중' — 새로고침하거나 창을 닫아도 그대로 남아 있었다(2026-12-23)
  const currentName = useMemo(() => {
    const l = lastName ? list.find((x) => x.name === lastName) : undefined;
    if (!l) return null;
    const ids = new Set(camsOf(l).map((c) => c.id));
    return viewingCCTVs().some((c) => ids.has(c.id)) ? l.name : null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastName, list, multi, playing]);

  const play = (l: Lm, cam: CCTVData | undefined) => {
    // 카메라 좌표가 틀린 경우가 있어(예: 타임스스퀘어 '1560 Broadway View'가 브루클린 좌표) 명소에서 1.5km 넘으면 명소로 간다
    const near = cam && distanceKm(l.lat, l.lng, cam.lat, cam.lng) <= 1.5;
    flyTo({ lat: near ? cam!.lat : l.lat, lng: near ? cam!.lng : l.lng, altKm: 4 });
    setMapFocus({ id: `landmark:${l.name}`, lat: l.lat, lng: l.lng, label: trName(l.name) });
    if (cam) setMultiCCTVs([cam]);
    setLastName(l.name);
    localStorage.setItem('gv.landmarkPlaying', l.name);
  };
  const go = (l: Lm) => {
    play(l, camsOf(l)[0]);
    setOpenName(l.n > 1 ? l.name : null);
    // 폰: 하나뿐이면 지도와 영상이 보이게 서랍을 닫는다(여러 대면 고를 수 있게 둔다)
    if (l.n <= 1 && !window.matchMedia('(min-width: 768px)').matches) setMobilePanelOpen(false);
  };
  const kindOf = (c: CCTVData) => (c.hlsUrl || c.knpsAlias || c.embedUrl?.includes('youtube') ? t('실시간') : c.source === 'windy' ? 'Windy' : c.imageUrl || c.videoUrl ? t('정지화면') : t('공식 페이지'));

  return (
    <div>
      <label className="relative block mb-2.5">
        <span className="sr-only">{placeholder}</span>
        <Search size={13} aria-hidden="true" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={placeholder}
          className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/10 text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
        />
      </label>
      {groups.length === 0 && <p className="py-4 text-center text-[12.5px] text-zinc-400">{q ? t("'{q}'에 맞는 곳이 없습니다", { q }) : t('카메라 목록을 불러오는 중입니다')}</p>}
      {groups.length === 0 && q.trim().length >= 2 && <PlaceSearchHint q={q.trim()} />}
      {limit && !q && list.length > limit && <p className="mb-2 text-[11px] text-zinc-500">{t('카메라 많은 {n}곳만 보여 줍니다 · 나머지 {m}곳은 위에서 찾으세요', { n: limit, m: (list.length - limit).toLocaleString() })}</p>}
      {groups.map(([country, items]) => (
        <section key={country} className="mb-2.5" aria-label={country === NEW_GROUP ? t('새로 추가된 명소') : country}>
          {country === NEW_GROUP
            ? <h3 className="flex items-center gap-1 text-[11.5px] font-medium text-sky-200 mb-1"><Sparkles size={12} aria-hidden="true" />{t('새로 추가된 명소')}</h3>
            : <h3 className="text-[11.5px] font-medium text-zinc-400 mb-1">{country}</h3>}
          <ul className="space-y-1">
            {items.map((l) => (
              <li key={l.name}>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => go(l)}
                    aria-label={t(l.far ? '{name}, 바로 비추는 카메라는 없고 주변 카메라 {n}대. 누르면 그곳으로 가서 바로 재생합니다' : '{name}, 카메라 {n}대. 누르면 그곳으로 가서 바로 재생합니다', { name: trName(l.name), n: l.n })}
                    className={`flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 max-md:min-h-[44px] rounded-lg border text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                      ${currentName === l.name ? 'bg-amber-300/15 border-amber-300/50' : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'}`}
                  >
                    {currentName === l.name
                      ? <Play size={12} aria-hidden="true" className="text-amber-300 shrink-0" />
                      : <Play size={12} aria-hidden="true" className="text-zinc-400 shrink-0" />}
                    <span className="flex-1 min-w-0 truncate text-[12.5px] text-zinc-100">{trName(l.name)}{country === NEW_GROUP && <span className="text-[11px] text-zinc-500"> · {countryOf(l)}</span>}</span>
                    <span className={`text-[11px] shrink-0 ${l.far && currentName !== l.name ? 'text-sky-300/80' : 'text-zinc-500'}`}>{currentName === l.name ? t('재생 중') : t(l.far ? '근처 {n}대' : '{n}대', { n: l.n })}</span>
                  </button>
                  {l.n > 1 && (
                    <button
                      type="button"
                      onClick={() => setOpenName(openName === l.name ? null : l.name)}
                      aria-expanded={openName === l.name}
                      aria-label={t(openName === l.name ? '{name} 카메라 {n}대 접기' : '{name} 카메라 {n}대 펼쳐서 고르기', { name: trName(l.name), n: l.n })}
                      className="w-8 max-md:w-11 shrink-0 flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
                    >
                      <ChevronDown size={14} aria-hidden="true" className={`transition-transform ${openName === l.name ? 'rotate-180' : ''}`} />
                    </button>
                  )}
                </div>
                {openName === l.name && (
                  <ul className="mt-1 ml-4 pl-2 border-l border-white/10 space-y-0.5" aria-label={t('{name} 카메라', { name: trName(l.name) })}>
                    {l.far && <li className="px-1 pb-0.5 text-[11px] text-sky-200/90 [text-wrap:pretty]">{t('바로 비추는 카메라가 없어 근처 카메라 {n}대를 보여 드립니다', { n: l.n })}</li>}
                    {/* 근처 명소는 안내가 두 줄이 되어 무거웠다 — 체크 상자 안내는 동시 보기가 꽉 찼을 때만 */}
                    {(!l.far || fullMsg) && <li className="px-1 pb-0.5 text-[10.5px] text-zinc-500">{fullMsg ? t('동시 보기는 {n}대까지입니다 — 하나를 빼고 고르세요', { n: MULTI_MAX }) : window.matchMedia('(min-width: 768px)').matches ? t('누르면 체크되어 오른쪽 창에 더해지고, 다시 누르면 빠집니다') : t('누르면 체크되어 아래 창에 더해지고, 다시 누르면 빠집니다')}</li>}
                    {camsOf(l).map((c, k) => {
                      const on = playing?.id === c.id;
                      const dk = distanceKm(l.lat, l.lng, c.lat, c.lng);
                      const far = dk > FAR_KM ? `${dk < 10 ? dk.toFixed(1) : Math.round(dk)}km` : '';
                      const kind = far ? `${kindOf(c)} · ${far}` : kindOf(c);
                      const checked = multi.some((x) => x.id === c.id);
                      return (
                        <li key={c.id} className="flex items-center gap-1">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            aria-label={t(checked ? '{name} 동시 보기에 빼기' : '{name} 동시 보기에 더하기', { name: cleanName(c) })}
                            onClick={() => setFullMsg(!toggleMultiCCTV(c))}
                            className="w-8 h-8 max-md:w-10 max-md:h-10 -my-1 shrink-0 flex items-center justify-center rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
                          >
                            {/* 보이는 네모는 작게, 누르는 영역은 넓게(폰 손가락) */}
                            <span className={`w-5 h-5 flex items-center justify-center rounded border transition-colors
                              ${checked ? 'bg-amber-300 border-amber-300 text-zinc-900' : 'border-white/25 text-transparent hover:border-white/50'}`}>
                              <Check size={12} aria-hidden="true" />
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setFullMsg(!toggleMultiCCTV(c))}
                            aria-current={checked || undefined}
                            className={`flex-1 min-w-0 flex items-center gap-2 px-2 py-1 max-md:min-h-[40px] rounded-md text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                              ${checked ? 'bg-amber-300/15 text-amber-100' : 'text-zinc-300 hover:bg-white/[0.06]'}`}
                          >
                            <span className="text-[11px] text-zinc-500 w-4 shrink-0 text-right">{k + 1}</span>
                            <span className="flex-1 min-w-0 truncate text-[12px]">{cleanName(c)}</span>
                            <span className={`text-[10.5px] shrink-0 ${checked ? 'text-amber-300' : 'text-zinc-500'}`}>{checked ? `${t('재생 중')} · ${far || kindOf(c)}` : kind}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
