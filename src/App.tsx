import { lazy, Suspense, useEffect } from 'react';
import Globe from './components/Globe';
import ControlPanel from './components/ControlPanel';
import NearbyCctvButton from './components/NearbyCctvButton';
import SearchRouteButton from './components/SearchRouteButton';
import CctvKindBar from './components/CctvKindBar';
import ScanLine from './components/ScanLine';
import Crosshair from './components/Crosshair';
import AlertMonitor from './components/AlertMonitor';
import InfoWarfareMonitor from './components/InfoWarfareMonitor';
import { ProviderHealthDots, SimulatedDataBanner } from './components/ProviderHealthPanel';
import { useProviderHealthMonitor } from './hooks/useProviderHealthMonitor';
import { useTimelineStore } from './store/useTimelineStore';
import { useIntelStore } from './store/useIntelStore';
import AskBox from './components/intel/AskBox';
import MobileEventSheet from './components/intel/MobileEventSheet';
import { decodeClip } from './utils/clipUtils';

// Lazy-loaded provider health detail panel
const ProviderHealthDetail = lazy(() =>
  import('./components/ProviderHealthPanel').then((m) => ({ default: m.ProviderHealthDetail }))
);

// Lazy-loaded HUD panels
const DataTicker = lazy(() => import('./components/DataTicker'));
const WorldClock = lazy(() => import('./components/WorldClock'));
const FpsMonitor = lazy(() => import('./components/FpsMonitor'));
const NetworkStatus = lazy(() => import('./components/NetworkStatus'));
const CursorInfo = lazy(() => import('./components/CursorInfo'));
const EntityDetail = lazy(() => import('./components/EntityDetail'));
const EventLog = lazy(() => import('./components/EventLog'));
const SunPositionHUD = lazy(() => import('./components/SunPosition'));
const AlertPanel = lazy(() => import('./components/AlertPanel'));
const CorrelationPanel = lazy(() => import('./components/CorrelationPanel'));
const EventTimeline = lazy(() => import('./components/EventTimeline'));
const TimelineBar = lazy(() => import('./components/TimelineBar'));

// Lazy-loaded modals & overlays
const ISSLiveStream = lazy(() => import('./components/ISSLiveStream'));
const CCTVViewer = lazy(() => import('./components/CCTVViewer'));
const CCTVWall = lazy(() => import('./components/CCTVWall'));
import ErrorBoundary from './components/ErrorBoundary';
const NearbyCCTVPanel = lazy(() => import('./components/NearbyCCTVPanel'));
const SearchRoutePanel = lazy(() => import('./components/SearchRoutePanel'));
const ExposureCheckPanel = lazy(() => import('./components/ExposureCheckPanel'));
const NewsRadioCard = lazy(() => import('./components/NewsRadioCard'));
const NewsTvPlayer = lazy(() => import('./components/NewsTvPlayer'));
const KeyboardShortcuts = lazy(() => import('./components/KeyboardShortcuts'));
const SearchModal = lazy(() => import('./components/SearchModal'));
const ExportModal = lazy(() => import('./components/ExportModal'));
const NewsClusterTimelapse = lazy(() => import('./components/NewsClusterTimelapse'));
const AreaBriefingPanel = lazy(() => import('./components/AreaBriefingPanel'));
const CameraScanPanel = lazy(() => import('./components/CameraScanPanel'));
const SatCompareViewer = lazy(() => import('./components/SatCompareViewer'));
const ViewModeToggle = lazy(() => import('./components/ViewModeToggle'));
const ChokepointAnalyticsPanel = lazy(() => import('./components/ChokepointAnalyticsPanel'));
const DarkVesselPanel = lazy(() => import('./components/DarkVesselPanel'));
const InfoWarfarePanel = lazy(() => import('./components/InfoWarfarePanel'));

// Lazy-loaded named export needs wrapper
const GeofenceEventPanel = lazy(() =>
  import('./components/GeofencePanel').then((m) => ({ default: m.GeofenceEventPanel }))
);

// Financial & Conflict Intelligence
const OilPricePanel = lazy(() =>
  import('./components/OilPricePanel').then((m) => ({ default: m.OilPricePanel }))
);
const HistoryPanel = lazy(() => import('./components/intel/HistoryPanel'));

export default function App() {
  useProviderHealthMonitor();
  // 장식·실험 기능은 기본으로 숨기고 ControlPanel 의 "더 보기"에서 켠다 (2026-12-06)
  const scanLine = useIntelStore((s) => s.scanLine);
  const extras = useIntelStore((s) => s.extrasVisible);
  const lab = useIntelStore((s) => s.labVisible);
  // 예전 PLAYBACK 은 저장된 기록이 없어 빈 화면이었다 → 공유 링크(?clip=)로 들어온 경우에만 보이고, 평소엔 "지난 7일 사건" 패널을 쓴다
  const playback = useTimelineStore((s) => s.mode === 'playback');

  // GEO-003: ?clip= URL 파라미터 감지 → 자동 playback 진입
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const clipParam = params.get('clip');
    if (!clipParam) return;

    decodeClip(clipParam).then((payload) => {
      if (!payload) return;
      useTimelineStore.getState().enterPlaybackWithClip(payload);
      // URL에서 clip 파라미터 제거 (히스토리 클린)
      const url = new URL(window.location.href);
      url.searchParams.delete('clip');
      window.history.replaceState(null, '', url.toString());
    });
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-black">
      <Globe />
      {scanLine && <ScanLine />}
      <Crosshair />
      <ControlPanel />
      <AskBox />
      <MobileEventSheet />
      <ProviderHealthDots />
      {/* 시뮬레이션 안내 배너는 질문창과 겹치지 않게 화면 아래쪽 가운데로 옮긴다 (transform 래퍼 = fixed 기준 상자) */}
      <div className="fixed left-0 right-0 bottom-20 h-12 z-40 pointer-events-none hidden md:block" style={{ transform: 'translateZ(0)' }}>
        <SimulatedDataBanner />
      </div>
      {/* CCTV 종류 토글(2026-12-18) — PC 는 지도 아래 가운데, 폰은 아래 막대(메뉴·CCTV) 바로 위 */}
      <div className="fixed z-30 left-2 right-2 bottom-[6.25rem] flex justify-center md:left-1/2 md:right-auto md:-translate-x-1/2 md:bottom-6 md:max-w-[calc(100vw-2rem)]">
        <CctvKindBar className="max-w-full" />
      </div>
      <AlertMonitor />
      {lab && <InfoWarfareMonitor />}

      <Suspense fallback={null}>
        {/* 시계·FPS·연결 상태 — "더 보기 > 화면 효과"에서 켤 때만, 모바일에서는 숨김 */}
        {extras && (
          <div className="fixed top-28 right-4 z-30 hidden md:flex flex-col items-end gap-2 pointer-events-none max-h-[calc(100vh-27rem)] overflow-hidden">
            <WorldClock />
            <FpsMonitor />
            <NetworkStatus />
          </div>
        )}
        {extras && <div className="hidden md:block"><CursorInfo /></div>}
        <EntityDetail />
        <div className="fixed bottom-10 right-4 z-30 hidden md:flex flex-col items-end gap-2">
          {lab && <CorrelationPanel />}
          {/* 내 근처 CCTV — PC 는 왼쪽 메뉴 안에서 지도 위로 꺼냈다(폰은 아래 막대에 이미 있음) (2026-12-18) */}
          <SearchRouteButton />
          <NearbyCctvButton />
          <ViewModeToggle />
          {extras && <EventLog />}
        </div>
        {extras && <SunPositionHUD />}
        <AlertPanel />
        <EventTimeline />
        {playback && <TimelineBar />}
        <HistoryPanel />
        <GeofenceEventPanel />
        <ProviderHealthDetail />
        {extras && <DataTicker />}
      </Suspense>

      <Suspense fallback={null}>
        <ISSLiveStream />
        <CCTVViewer />
        <ErrorBoundary label="카메라 보기"><CCTVWall /></ErrorBoundary>
        <NearbyCCTVPanel />
        <SearchRoutePanel />
        <ExposureCheckPanel />
        <ErrorBoundary label="뉴스 라디오"><NewsRadioCard /></ErrorBoundary>
        <ErrorBoundary label="뉴스 보기"><NewsTvPlayer /></ErrorBoundary>
        <KeyboardShortcuts />
        <SearchModal />
        <ExportModal />
        <NewsClusterTimelapse />
        <AreaBriefingPanel />
        <CameraScanPanel />
        <SatCompareViewer />
        <ChokepointAnalyticsPanel />
        {lab && <DarkVesselPanel />}
        <OilPricePanel />
        {lab && <InfoWarfarePanel />}
      </Suspense>
    </main>
  );
}
