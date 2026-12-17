import { lazy, Suspense, useEffect } from 'react';
import { Menu } from 'lucide-react';
import Globe from './components/Globe';
import ControlPanel from './components/ControlPanel';
import ErrorBoundary from './components/ErrorBoundary';
import { openSideCard } from './components/intel/SideCard';
import { useIntelStore } from './store/useIntelStore';

const CCTVViewer = lazy(() => import('./components/CCTVViewer'));
const CCTVWall = lazy(() => import('./components/CCTVWall'));
const NearbyCCTVPanel = lazy(() => import('./components/NearbyCCTVPanel'));

/**
 * 공개판(Vercel) 화면 (2026-12-18) — 지구본 + CCTV 만.
 * 사건·항공기·뉴스 등 서버(max)가 있어야 하는 기능은 싣지 않는다.
 */
export default function PublicApp() {
  const mobileOpen = useIntelStore((s) => s.mobilePanelOpen);
  const setMobileOpen = useIntelStore((s) => s.setMobilePanelOpen);
  // 처음 온 사람(PC)은 CCTV 목록 카드를 열어 둔다 — 무엇을 할 수 있는지 바로 보이게
  useEffect(() => {
    try {
      if (localStorage.getItem('gv.sideCard') === null && window.matchMedia('(min-width: 768px)').matches) openSideCard('landmarks');
    } catch { /* 저장소 없음 */ }
  }, []);
  return (
    <main className="relative h-screen w-screen overflow-hidden bg-black">
      <Globe />
      <ControlPanel />
      {/* 폰: 왼쪽 메뉴는 서랍 — 여는 버튼 */}
      {!mobileOpen && (
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="md:hidden fixed left-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 flex items-center gap-2 h-11 px-4 rounded-full
            bg-zinc-900/90 backdrop-blur-md border border-white/15 text-zinc-100 text-[13px] shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300"
          aria-label="CCTV 메뉴 열기 — 카메라 목록·종류·안내"
        >
          <Menu size={16} aria-hidden="true" />
          CCTV 메뉴
        </button>
      )}
      <Suspense fallback={null}>
        <CCTVViewer />
        <ErrorBoundary label="카메라 보기"><CCTVWall /></ErrorBoundary>
        <NearbyCCTVPanel />
      </Suspense>
    </main>
  );
}
