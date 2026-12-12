import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Search, Star } from 'lucide-react';
import { WORLD_LANDMARKS } from '@/data/landmarkCCTVs';
import { camsForLandmark, getAllCCTVs, setSelectedCCTV, subscribeAllCCTVs } from '@/providers/CCTVProvider';
import { flyTo, useIntelStore } from '@/store/useIntelStore';
import { useAppStore } from '@/store/useAppStore';
import { SideCard, SideCardButton, useSideCard } from './SideCard';

/**
 * '주요 명소' (2026-12-12) — 왼쪽 패널 한 줄 → 누르면 나라별 명소 목록 카드.
 * 명소를 누르면 지도가 그곳으로 가고, 그 명소 카메라 중 바로 재생되는 것을 곧장 띄운다(따로 누를 필요 없음).
 */
type Lm = (typeof WORLD_LANDMARKS)[number] & { n: number };

export function LandmarksLauncher() {
  const [open, setOpen] = useSideCard('landmarks');
  const btnRef = useRef<HTMLButtonElement>(null);
  // 카메라 목록(재생 불가로 빠지는 것 포함)이 바뀌면 다시 센다
  const all = useSyncExternalStore(subscribeAllCCTVs, getAllCCTVs);
  const list: Lm[] = useMemo(
    () => WORLD_LANDMARKS.map((l) => ({ ...l, n: camsForLandmark(l.name).length })).filter((l) => l.n > 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all],
  );
  const countries = new Set(list.map((l) => l.cc)).size;
  const close = () => { setOpen(false); requestAnimationFrame(() => btnRef.current?.focus()); };
  return (
    <>
      <SideCardButton
        btnRef={btnRef} open={open} onClick={() => (open ? close() : setOpen(true))} controls="landmarks-card"
        title="주요 명소"
        badge={<span className="text-amber-200">{list.length}곳</span>}
        line={<>{countries}개 나라 · 누르면 그곳 CCTV 가 바로 재생됩니다</>}
      />
      {open && (
        <SideCard id="landmarks-card" title="주요 명소" anchorRef={btnRef} onClose={close}>
          <LandmarkList list={list} />
        </SideCard>
      )}
    </>
  );
}

function LandmarkList({ list }: { list: Lm[] }) {
  const [q, setQ] = useState('');
  const [currentName, setCurrentName] = useState<string | null>(null);
  const setMapFocus = useAppStore((s) => s.setMapFocus);
  const setMobilePanelOpen = useIntelStore((s) => s.setMobilePanelOpen);

  const groups = useMemo(() => {
    const k = q.trim().toLowerCase();
    const hit = k ? list.filter((l) => `${l.name} ${l.country}`.toLowerCase().includes(k)) : list;
    const m = new Map<string, Lm[]>();
    for (const l of hit) m.set(l.country, [...(m.get(l.country) ?? []), l]);
    return [...m.entries()];
  }, [list, q]);

  const go = (l: Lm) => {
    const cams = camsForLandmark(l.name);
    flyTo({ lat: l.lat, lng: l.lng, altKm: 4 });
    setMapFocus({ id: `landmark:${l.name}`, lat: l.lat, lng: l.lng, label: l.name });
    if (cams[0]) setSelectedCCTV(cams[0]);
    setCurrentName(l.name);
    // 폰: 지도와 영상이 보이게 메뉴 서랍을 닫는다
    if (!window.matchMedia('(min-width: 768px)').matches) setMobilePanelOpen(false);
  };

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
                <button
                  type="button"
                  onClick={() => go(l)}
                  aria-label={`${l.name}, 카메라 ${l.n}대. 누르면 그곳으로 가서 바로 재생합니다`}
                  className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                    ${currentName === l.name ? 'bg-amber-300/15 border-amber-300/50' : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'}`}
                >
                  <Star size={12} aria-hidden="true" className="text-amber-300 shrink-0" />
                  <span className="flex-1 min-w-0 truncate text-[12.5px] text-zinc-100">{l.name}</span>
                  <span className="text-[11px] text-zinc-500 shrink-0">{currentName === l.name ? '재생 중' : `${l.n}대`}</span>
                  <svg aria-hidden="true" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-zinc-500 shrink-0"><path d="m9 18 6-6-6-6" /></svg>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
