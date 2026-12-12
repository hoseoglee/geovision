import { useMemo, useState, useSyncExternalStore } from 'react';
import { Check, ChevronDown, MapPin, Play, Search } from 'lucide-react';
import type { CCTVData } from '@/providers/CCTVProvider';
import { cleanName } from './common';
import { WORLD_LANDMARKS } from '@/data/landmarkCCTVs';
import { EXTRA_LANDMARKS } from '@/data/officialLandmarkCams';
import { MULTI_MAX, setMultiCCTVs, getMultiCCTVs, subscribeMultiCCTVs, toggleMultiCCTV, camsForLandmark, scenicCities, distanceKm, getAllCCTVs, getSelectedCCTV, setSelectedCCTV, subscribeAllCCTVs, subscribeSelectedCCTV } from '@/providers/CCTVProvider';
import { flyTo, useIntelStore } from '@/store/useIntelStore';
import { useAppStore } from '@/store/useAppStore';
import { MenuCardItem } from './SideCard';

/**
 * '주요 명소' (2026-12-12) — 왼쪽 패널 한 줄 → 누르면 나라별 명소 목록 카드.
 * 명소를 누르면 지도가 그곳으로 가고, 그 명소 카메라 중 바로 재생되는 것을 곧장 띄운다(따로 누를 필요 없음).
 */
type Lm = { cc: string; country: string; name: string; lat: number; lng: number; n: number; cams?: CCTVData[] };
const camsOf = (l: Lm) => l.cams ?? camsForLandmark(l.name);
const regionKo = (() => { try { return new Intl.DisplayNames(['ko'], { type: 'region' }); } catch { return null; } })();
// 2026-12-13: 코드가 아닌 값('South Korea')이 들어오면 Intl 이 예외를 던져 앱 전체가 꺼졌다 → 2글자 코드만, 실패해도 그대로
const countryKo = (cc: string) => { if (!/^[A-Z]{2}$/.test(cc)) return cc; try { return regionKo?.of(cc) ?? cc; } catch { return cc; } };
const CITY_SHOW = 300;

export function LandmarksLauncher() {
  // 카메라 목록(재생 불가로 빠지는 것 포함)이 바뀌면 다시 센다
  const all = useSyncExternalStore(subscribeAllCCTVs, getAllCCTVs);
  const list: Lm[] = useMemo(
    () => [...WORLD_LANDMARKS.map(({ cams: _c, ...l }) => l), ...EXTRA_LANDMARKS.filter((e) => !WORLD_LANDMARKS.some((w) => w.name === e.name))]
      .map((l) => ({ ...l, n: camsForLandmark(l.name).length })).filter((l) => l.n > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all],
  );
  const cities: Lm[] = useMemo(() => {
    const koOf = new Map(WORLD_LANDMARKS.map((l) => [l.cc, l.country]));
    return scenicCities().map((c) => ({
      cc: c.cc, country: koOf.get(c.cc) ?? countryKo(c.cc), name: c.city, lat: c.lat, lng: c.lng, n: c.cams.length, cams: c.cams,
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all]);
  const [tab, setTab] = useState<'landmark' | 'city'>(() => (localStorage.getItem('gv.landmarkTab') === 'city' ? 'city' : 'landmark'));
  const pick = (t: 'landmark' | 'city') => { setTab(t); localStorage.setItem('gv.landmarkTab', t); };
  const countries = new Set(list.map((l) => l.cc)).size;
  return (
    <MenuCardItem
      id="landmarks"
      title="주요 명소"
      badge={<span className="text-amber-200">{list.length}곳</span>}
      line={<>{countries}개 나라 · 도시 전경 {cities.length.toLocaleString()}곳 · 누르면 바로 재생</>}
    >
      <div role="tablist" aria-label="명소 또는 도시 전경" className="grid grid-cols-2 gap-1 p-0.5 mb-2.5 rounded-lg bg-white/[0.04] border border-white/10">
        {([['landmark', `명소 ${list.length}`], ['city', `도시 전경 ${cities.length.toLocaleString()}`]] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => pick(id)}
            className={`py-1 rounded-md text-[12px] transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 ${tab === id ? 'bg-zinc-100 text-zinc-900' : 'text-zinc-400 hover:text-zinc-100'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === 'landmark'
        ? <LandmarkList key="lm" list={list} placeholder="명소·나라 이름으로 찾기 (예: 에펠, 일본)" />
        : <LandmarkList key="city" list={cities} limit={CITY_SHOW} placeholder="도시(영문)·나라 이름으로 찾기 (예: Tokyo, 스위스)" />}
    </MenuCardItem>
  );
}

function LandmarkList({ list, placeholder, limit }: { list: Lm[]; placeholder: string; limit?: number }) {
  const [q, setQ] = useState('');
  // 카드를 다시 열어도 지금 재생 중인 명소가 보이게(기억)
  const [currentName, setCurrentName] = useState<string | null>(() => localStorage.getItem('gv.landmarkPlaying'));
  const setMapFocus = useAppStore((s) => s.setMapFocus);
  const setMobilePanelOpen = useIntelStore((s) => s.setMobilePanelOpen);

  const groups = useMemo(() => {
    const k = q.trim().toLowerCase();
    let hit = k ? list.filter((l) => `${l.name} ${l.country} ${l.cc}`.toLowerCase().includes(k)) : list;
    // 도시 전경은 수천 곳이라 검색 없을 땐 카메라 많은 순으로 앞부분만
    if (limit && hit.length > limit) hit = hit.slice(0, limit);
    const m = new Map<string, Lm[]>();
    for (const l of hit) m.set(l.country, [...(m.get(l.country) ?? []), l]);
    return [...m.entries()];
  }, [list, q, limit]);

  // 카메라가 여러 대인 명소는 펼쳐서 한 대씩 골라 본다(2026-12-12 사용자 요청)
  const [openName, setOpenName] = useState<string | null>(() => localStorage.getItem('gv.landmarkPlaying'));
  const playing = useSyncExternalStore(subscribeSelectedCCTV, getSelectedCCTV);
  const multi = useSyncExternalStore(subscribeMultiCCTVs, getMultiCCTVs);
  const [fullMsg, setFullMsg] = useState(false);

  const play = (l: Lm, cam: CCTVData | undefined) => {
    // 카메라 좌표가 틀린 경우가 있어(예: 타임스스퀘어 '1560 Broadway View'가 브루클린 좌표) 명소에서 1.5km 넘으면 명소로 간다
    const near = cam && distanceKm(l.lat, l.lng, cam.lat, cam.lng) <= 1.5;
    flyTo({ lat: near ? cam!.lat : l.lat, lng: near ? cam!.lng : l.lng, altKm: 4 });
    setMapFocus({ id: `landmark:${l.name}`, lat: l.lat, lng: l.lng, label: l.name });
    if (cam) setMultiCCTVs([cam]);
    setCurrentName(l.name);
    localStorage.setItem('gv.landmarkPlaying', l.name);
  };
  const go = (l: Lm) => {
    play(l, camsOf(l)[0]);
    setOpenName(l.n > 1 ? l.name : null);
    // 폰: 하나뿐이면 지도와 영상이 보이게 서랍을 닫는다(여러 대면 고를 수 있게 둔다)
    if (l.n <= 1 && !window.matchMedia('(min-width: 768px)').matches) setMobilePanelOpen(false);
  };
  const kindOf = (c: CCTVData) => (c.hlsUrl || c.embedUrl?.includes('youtube') ? '실시간' : c.source === 'windy' ? 'Windy' : c.imageUrl || c.videoUrl ? '정지화면' : '공식 페이지');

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
      {groups.length === 0 && <p className="py-4 text-center text-[12.5px] text-zinc-400">{q ? `'${q}'에 맞는 곳이 없습니다` : '카메라 목록을 불러오는 중입니다'}</p>}
      {limit && !q && list.length > limit && <p className="mb-2 text-[11px] text-zinc-500">카메라 많은 {limit}곳만 보여 줍니다 · 나머지 {(list.length - limit).toLocaleString()}곳은 위에서 찾으세요</p>}
      {groups.map(([country, items]) => (
        <section key={country} className="mb-2.5" aria-label={country}>
          <h3 className="text-[11.5px] font-medium text-zinc-400 mb-1">{country}</h3>
          <ul className="space-y-1">
            {items.map((l) => (
              <li key={l.name}>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => go(l)}
                    aria-label={`${l.name}, 카메라 ${l.n}대. 누르면 그곳으로 가서 바로 재생합니다`}
                    className={`flex-1 min-w-0 flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                      ${currentName === l.name ? 'bg-amber-300/15 border-amber-300/50' : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'}`}
                  >
                    {currentName === l.name
                      ? <Play size={12} aria-hidden="true" className="text-amber-300 shrink-0" />
                      : <MapPin size={12} aria-hidden="true" className="text-zinc-400 shrink-0" />}
                    <span className="flex-1 min-w-0 truncate text-[12.5px] text-zinc-100">{l.name}</span>
                    <span className="text-[11px] text-zinc-500 shrink-0">{currentName === l.name ? '재생 중' : `${l.n}대`}</span>
                  </button>
                  {l.n > 1 && (
                    <button
                      type="button"
                      onClick={() => setOpenName(openName === l.name ? null : l.name)}
                      aria-expanded={openName === l.name}
                      aria-label={`${l.name} 카메라 ${l.n}대 ${openName === l.name ? '접기' : '펼쳐서 고르기'}`}
                      className="w-8 shrink-0 flex items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.08] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
                    >
                      <ChevronDown size={14} aria-hidden="true" className={`transition-transform ${openName === l.name ? 'rotate-180' : ''}`} />
                    </button>
                  )}
                </div>
                {openName === l.name && (
                  <ul className="mt-1 ml-4 pl-2 border-l border-white/10 space-y-0.5" aria-label={`${l.name} 카메라`}>
                    <li className="px-1 pb-0.5 text-[10.5px] text-zinc-500">{fullMsg ? `동시 보기는 ${MULTI_MAX}대까지입니다 — 하나를 빼고 고르세요` : `누르면 체크되어 ${window.matchMedia('(min-width: 768px)').matches ? '오른쪽' : '아래'} 창에 더해지고, 다시 누르면 빠집니다`}</li>
                    {camsOf(l).map((c, k) => {
                      const on = playing?.id === c.id;
                      const checked = multi.some((x) => x.id === c.id);
                      return (
                        <li key={c.id} className="flex items-center gap-1">
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            aria-label={`${cleanName(c)} 동시 보기에 ${checked ? '빼기' : '더하기'}`}
                            onClick={() => setFullMsg(!toggleMultiCCTV(c))}
                            className="w-8 h-8 -my-1 shrink-0 flex items-center justify-center rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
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
                            className={`flex-1 min-w-0 flex items-center gap-2 px-2 py-1 rounded-md text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                              ${checked ? 'bg-amber-300/15 text-amber-100' : 'text-zinc-300 hover:bg-white/[0.06]'}`}
                          >
                            <span className="text-[11px] text-zinc-500 w-4 shrink-0 text-right">{k + 1}</span>
                            <span className="flex-1 min-w-0 truncate text-[12px]">{cleanName(c)}</span>
                            <span className={`text-[10.5px] shrink-0 ${checked ? 'text-amber-300' : 'text-zinc-500'}`}>{checked ? '보는 중' : kindOf(c)}</span>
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
