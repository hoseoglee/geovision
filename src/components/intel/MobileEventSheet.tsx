import { ChevronUp, History, Layers, List, LocateFixed, Search, Video } from 'lucide-react';
import { closeSideCard, openSideCard } from './SideCard';
import { useAppStore } from '@/store/useAppStore';
import { useIntelStore } from '@/store/useIntelStore';
import TopEventsPanel from './TopEventsPanel';

/** 모바일(<768px) 전용 — 사건 목록을 아래쪽 시트로 */
export default function MobileEventSheet() {
  const open = useIntelStore((s) => s.mobileSheetOpen);
  const setOpen = useIntelStore((s) => s.setMobileSheetOpen);
  const events = useIntelStore((s) => s.events);
  const setHistoryOpen = useIntelStore((s) => s.setHistoryOpen);
  const historyOpen = useIntelStore((s) => s.historyOpen);
  const regionOpen = useAppStore((s) => !!s.areaBriefingTarget);
  const panelOpen = useIntelStore((s) => s.mobilePanelOpen);
  const layersOn = useAppStore((s) => s.activeLayers.length);
  const setPanelOpen = useIntelStore((s) => s.setMobilePanelOpen);
  const cctvOn = useAppStore((s) => s.activeOverlays.includes('cctv'));
  const toggleOverlay = useAppStore((s) => s.toggleOverlay);
  const nearbyOpen = useAppStore((s) => s.nearbyCctvOpen);
  const setNearbyOpen = useAppStore((s) => s.setNearbyCctvOpen);
  const searchOpen = useAppStore((s) => s.searchRouteOpen);
  const setSearchOpen = useAppStore((s) => s.setSearchRouteOpen);
  // 내 근처 CCTV·검색 창이 같은 자리(화면 아래)에 뜨므로 그동안은 숨긴다
  if (regionOpen || historyOpen || panelOpen || nearbyOpen || searchOpen) return null;

  const top = events[0];
  const critical = events.filter((e) => e.severity === 'critical').length;

  return (
    <div className="md:hidden fixed inset-x-0 bottom-0 z-50">
      <div className={`mx-2 mb-2 rounded-2xl bg-zinc-900/92 backdrop-blur-md border border-white/10 shadow-2xl flex flex-col
        ${open ? 'max-h-[70vh]' : ''}`}>
        <span className="mx-auto mt-2 w-9 h-1 rounded-full bg-white/20" aria-hidden="true" />
        <div className="flex items-stretch">
        {/* 폰에서 레이어(지진·항공·선박·CCTV…)·범례·도구를 여는 유일한 입구 */}
        <button
          type="button"
          onClick={() => setPanelOpen(true)}
          aria-label={`지도 메뉴 열기 — 레이어·범례·도구${layersOn ? ` (${layersOn}개 켜짐)` : ''}`}
          className="relative ml-2 my-1.5 px-3 flex flex-col items-center justify-center gap-0.5 rounded-xl border border-white/10 bg-white/[0.06]
            text-zinc-200 active:bg-white/[0.14] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          <Layers size={17} aria-hidden="true" />
          <span className="text-[10.5px] leading-none">메뉴</span>
          {layersOn > 0 && (
            <span aria-hidden="true" className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-zinc-100 text-zinc-900 text-[10.5px] font-semibold leading-[18px] text-center">
              {layersOn}
            </span>
          )}
        </button>
        {/* CCTV 한 번에 켜고 끄기 — 예전엔 레이어 > 더 보기 > 전체 레이어 세 단계 안쪽이었다(2026-12-12) */}
        <button
          type="button"
          aria-pressed={cctvOn}
          onClick={() => toggleOverlay('cctv')}
          aria-label={cctvOn ? 'CCTV 끄기' : 'CCTV 켜기 — 지도에 실시간 카메라 표시'}
          className={`ml-1.5 my-1.5 px-3 flex flex-col items-center justify-center gap-0.5 rounded-xl border
            focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
            ${cctvOn ? 'relative bg-emerald-500/20 text-emerald-300 border-emerald-400/70' : 'border-white/10 bg-white/[0.06] text-zinc-200 active:bg-white/[0.14]'}`}
        >
          {/* 켜짐 표시는 흰 바탕 대신 초록 강조 — 폰 브라우저 강제 다크모드에서 흰 바탕이 지워져 켜졌는지 안 보였다 */}
          {cctvOn && <span aria-hidden="true" className="absolute top-1 right-1 w-2 h-2 rounded-full bg-emerald-400" />}
          <Video size={17} aria-hidden="true" />
          <span className="text-[10.5px] leading-none">{cctvOn ? 'CCTV 켜짐' : 'CCTV'}</span>
        </button>
        {/* CCTV 목록 카드 열기 — 2026-12-13 명소 → CCTV 메뉴(랜드마크·관광명소·전체). (2026-12-12 디자인 검토 — 예전 '랜드마크'는 CCTV 필터라 명소 목록·동시 보기에 닿지 못했다. 필터는 '지도에 표시' 카드에) */}
        <button
          type="button"
          onClick={() => openSideCard('landmarks')}
          aria-label="CCTV 열기 — 랜드마크·나라별 관광명소·전체 카메라 목록"
          className="relative ml-1.5 my-1.5 px-2.5 flex flex-col items-center justify-center gap-0.5 rounded-xl border border-amber-300/40 bg-white/[0.06]
            text-amber-200 active:bg-white/[0.14] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          <List size={17} aria-hidden="true" />
          <span className="text-[10.5px] leading-none whitespace-nowrap">CCTV 목록</span>
        </button>
        {/* 내 근처 CCTV(2026-12-12) — 내 위치를 찾아 가까운 카메라 목록을 띄우고 가장 가까운 영상을 바로 연다 */}
        <button
          type="button"
          onClick={() => setNearbyOpen(true)}
          aria-label="내 근처 CCTV 찾기 — 내 위치에서 가까운 카메라 영상 보기"
          className="ml-1.5 my-1.5 px-2.5 flex flex-col items-center justify-center gap-0.5 rounded-xl border border-sky-300/40 bg-white/[0.06]
            text-sky-200 active:bg-white/[0.14] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          <LocateFixed size={17} aria-hidden="true" />
          <span className="text-[10.5px] leading-none whitespace-nowrap">내 근처</span>
        </button>
        {/* 장소 검색·길찾기(2026-12-18) — 그 주변이나 경로 위 카메라 목록 */}
        <button
          type="button"
          onClick={() => { closeSideCard(); setSearchOpen(true); }}
          aria-label="장소 검색·길찾기 — 그 주변이나 경로 위 CCTV 보기"
          className="ml-1.5 my-1.5 px-2.5 flex flex-col items-center justify-center gap-0.5 rounded-xl border border-sky-300/40 bg-white/[0.06]
            text-sky-200 active:bg-white/[0.14] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          <Search size={17} aria-hidden="true" />
          <span className="text-[10.5px] leading-none whitespace-nowrap">길찾기</span>
        </button>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex-1 min-w-0 flex items-center gap-2 px-4 py-3 text-left focus:outline-none"
        >
          <span className="flex-1 min-w-0">
            <span className="block text-[13px] font-semibold text-zinc-50 truncate">
              사건 {events.length > 0 && `${events.length}`}
              {critical > 0 && <span className="ml-1.5 text-[#ff453a] font-normal text-[12px]">심각 {critical}</span>}
            </span>
            {!open && top && <span className="block text-[11.5px] text-zinc-400 truncate">1위 · {top.topic && !top.topicAuto ? top.topic : top.title}</span>}
          </span>
          <ChevronUp size={16} aria-hidden="true" className={`text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
        </div>
        {open && (
          <div className="overflow-y-auto px-4 pb-3 space-y-3">
            <TopEventsPanel compact />
            <button
              type="button"
              onClick={() => { setOpen(false); setHistoryOpen(true); }}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-white/10 bg-white/[0.04] text-[12.5px] text-zinc-200"
            >
              <History size={14} aria-hidden="true" /> 지난 7일 사건 다시 보기 <span className="ml-auto text-zinc-500">›</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
