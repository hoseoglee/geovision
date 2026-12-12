import { useMemo, useState, useSyncExternalStore } from 'react';
import { ChevronDown, MapPin, Play, Search } from 'lucide-react';
import type { CCTVData } from '@/providers/CCTVProvider';
import { cleanName } from './common';
import { WORLD_LANDMARKS } from '@/data/landmarkCCTVs';
import { camsForLandmark, distanceKm, getAllCCTVs, getSelectedCCTV, setSelectedCCTV, subscribeAllCCTVs, subscribeSelectedCCTV } from '@/providers/CCTVProvider';
import { flyTo, useIntelStore } from '@/store/useIntelStore';
import { useAppStore } from '@/store/useAppStore';
import { MenuCardItem } from './SideCard';

/**
 * '주요 명소' (2026-12-12) — 왼쪽 패널 한 줄 → 누르면 나라별 명소 목록 카드.
 * 명소를 누르면 지도가 그곳으로 가고, 그 명소 카메라 중 바로 재생되는 것을 곧장 띄운다(따로 누를 필요 없음).
 */
type Lm = (typeof WORLD_LANDMARKS)[number] & { n: number };

export function LandmarksLauncher() {
  // 카메라 목록(재생 불가로 빠지는 것 포함)이 바뀌면 다시 센다
  const all = useSyncExternalStore(subscribeAllCCTVs, getAllCCTVs);
  const list: Lm[] = useMemo(
    () => WORLD_LANDMARKS.map((l) => ({ ...l, n: camsForLandmark(l.name).length })).filter((l) => l.n > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all],
  );
  const countries = new Set(list.map((l) => l.cc)).size;
  return (
    <MenuCardItem
      id="landmarks"
      title="주요 명소"
      badge={<span className="text-amber-200">{list.length}곳</span>}
      line={<>{countries}개 나라 · 누르면 그곳 CCTV 가 바로 재생됩니다</>}
    >
      <LandmarkList list={list} />
    </MenuCardItem>
  );
}

function LandmarkList({ list }: { list: Lm[] }) {
  const [q, setQ] = useState('');
  // 카드를 다시 열어도 지금 재생 중인 명소가 보이게(기억)
  const [currentName, setCurrentName] = useState<string | null>(() => localStorage.getItem('gv.landmarkPlaying'));
  const setMapFocus = useAppStore((s) => s.setMapFocus);
  const setMobilePanelOpen = useIntelStore((s) => s.setMobilePanelOpen);

  const groups = useMemo(() => {
    const k = q.trim().toLowerCase();
    const hit = k ? list.filter((l) => `${l.name} ${l.country}`.toLowerCase().includes(k)) : list;
    const m = new Map<string, Lm[]>();
    for (const l of hit) m.set(l.country, [...(m.get(l.country) ?? []), l]);
    return [...m.entries()];
  }, [list, q]);

  // 카메라가 여러 대인 명소는 펼쳐서 한 대씩 골라 본다(2026-12-12 사용자 요청)
  const [openName, setOpenName] = useState<string | null>(() => localStorage.getItem('gv.landmarkPlaying'));
  const playing = useSyncExternalStore(subscribeSelectedCCTV, getSelectedCCTV);

  const play = (l: Lm, cam: CCTVData | undefined) => {
    // 카메라 좌표가 틀린 경우가 있어(예: 타임스스퀘어 '1560 Broadway View'가 브루클린 좌표) 명소에서 1.5km 넘으면 명소로 간다
    const near = cam && distanceKm(l.lat, l.lng, cam.lat, cam.lng) <= 1.5;
    flyTo({ lat: near ? cam!.lat : l.lat, lng: near ? cam!.lng : l.lng, altKm: 4 });
    setMapFocus({ id: `landmark:${l.name}`, lat: l.lat, lng: l.lng, label: l.name });
    if (cam) setSelectedCCTV(cam);
    setCurrentName(l.name);
    localStorage.setItem('gv.landmarkPlaying', l.name);
  };
  const go = (l: Lm) => {
    play(l, camsForLandmark(l.name)[0]);
    setOpenName(l.n > 1 ? l.name : null);
    // 폰: 하나뿐이면 지도와 영상이 보이게 서랍을 닫는다(여러 대면 고를 수 있게 둔다)
    if (l.n <= 1 && !window.matchMedia('(min-width: 768px)').matches) setMobilePanelOpen(false);
  };
  const kindOf = (c: CCTVData) => (c.hlsUrl || c.embedUrl?.includes('youtube') ? '실시간' : c.source === 'windy' ? 'Windy' : c.imageUrl || c.videoUrl ? '정지화면' : '공식 페이지');

  return (
    <div>
      <label className="relative block mb-2.5">
        <span className="sr-only">명소·나라 이름으로 찾기</span>
        <Search size={13} aria-hidden="true" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="명소·나라 이름으로 찾기 (예: 에펠, 일본)"
          className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/10 text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
        />
      </label>
      {groups.length === 0 && <p className="py-4 text-center text-[12.5px] text-zinc-400">'{q}'에 맞는 명소가 없습니다</p>}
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
                    {camsForLandmark(l.name).map((c, k) => {
                      const on = playing?.id === c.id;
                      return (
                        <li key={c.id}>
                          <button
                            type="button"
                            onClick={() => play(l, c)}
                            aria-current={on || undefined}
                            className={`w-full flex items-center gap-2 px-2 py-1 rounded-md text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                              ${on ? 'bg-amber-300/15 text-amber-100' : 'text-zinc-300 hover:bg-white/[0.06]'}`}
                          >
                            <span className="text-[11px] text-zinc-500 w-4 shrink-0 text-right">{k + 1}</span>
                            <span className="flex-1 min-w-0 truncate text-[12px]">{cleanName(c)}</span>
                            <span className={`text-[10.5px] shrink-0 ${on ? 'text-amber-300' : 'text-zinc-500'}`}>{on ? '재생 중' : kindOf(c)}</span>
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
