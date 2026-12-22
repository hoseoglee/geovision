import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from 'react';
import * as Cesium from 'cesium';
import { ChevronDown, Globe2, Menu, X } from 'lucide-react';
import Globe from './components/Globe';
import ControlPanel from './components/ControlPanel';
import ErrorBoundary from './components/ErrorBoundary';
import NearbyCctvButton from './components/NearbyCctvButton';
import SearchRouteButton from './components/SearchRouteButton';
import CctvKindBar from './components/CctvKindBar';
import { closeSideCard, getOpenSideCard, openSideCard, subscribeSideCard } from './components/intel/SideCard';
import { CCTV_KINDS, CCTV_KIND_COLOR, getMultiCCTVs, getSelectedCCTV, setSelectedCCTV, subscribeMultiCCTVs, subscribeSelectedCCTV } from './providers/CCTVProvider';
import { useIntelStore } from './store/useIntelStore';
import { useAppStore } from './store/useAppStore';
import { t, useLang } from './i18n/publicI18n';
import { useRadioStore } from './store/useRadioStore';
import { useNewsTvStore } from './store/useNewsTvStore';
import { startActivity } from './lib/activity';
import { useBackClose } from './lib/backClose';
import { closeFill, useFillOpen } from './lib/fullscreen';
import { openCamFromUrl } from './lib/camLink';

const CCTVViewer = lazy(() => import('./components/CCTVViewer'));
const CCTVWall = lazy(() => import('./components/CCTVWall'));
const NearbyCCTVPanel = lazy(() => import('./components/NearbyCCTVPanel'));
const SearchRoutePanel = lazy(() => import('./components/SearchRoutePanel'));
const NewsRadioCard = lazy(() => import('./components/NewsRadioCard'));
const NewsTvPlayer = lazy(() => import('./components/NewsTvPlayer'));

/** 지도 점 색 — Globe.tsx CCTV 점 색 규칙과 같다 */
const DOTS: { color: string; label: string; star?: boolean }[] = CCTV_KINDS.map((k) => ({ color: CCTV_KIND_COLOR[k.id], label: k.label, star: k.id === 'landmark' }));
const KINDS: [string, string][] = [
  ['실시간', '지금 영상이 그대로 나옵니다'],
  ['정지화면', '30초쯤마다 새 사진으로 바뀝니다'],
  ['짧은 영상', '몇 분마다 바뀌는 몇 초짜리 영상을 반복합니다'],
  ['타임랩스', 'Windy 웹캠 — 하루 사진을 빠르게 넘겨 봅니다'],
];

/** 지도 보는 법(범례) — PC 는 펼친 채, 폰은 접힌 채로 시작 */
function Legend() {
  useLang();
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  return (
    <div className="rounded-xl border border-white/15 bg-zinc-950/90 backdrop-blur-md text-zinc-200 shadow-lg w-[15.5rem] max-w-[calc(100vw-1.5rem)] [word-break:keep-all]">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="public-legend"
        className="w-full flex items-center gap-2 px-3 py-2 text-[12.5px] font-medium focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 rounded-xl">
        <span className="flex-1 text-left">{t('지도 보는 법')}</span>
        <ChevronDown size={14} aria-hidden="true" className={`text-zinc-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id="public-legend" className="px-3 pb-3 space-y-2.5 text-[12px]">
          <ul className="space-y-1">
            {DOTS.map((d) => (
              <li key={d.label} className="flex items-center gap-2">
                {d.star
                  ? <svg width="12" height="12" viewBox="0 0 32 32" aria-hidden="true"><polygon points="16,2 20.2,11.6 30.5,12.4 22.6,19.2 25,29.3 16,23.9 7,29.3 9.4,19.2 1.5,12.4 11.8,11.6" fill={d.color} stroke="#111" strokeWidth="2" /></svg>
                  : <span className="w-2.5 h-2.5 rounded-full border border-black/70" style={{ background: d.color }} aria-hidden="true" />}
                <span className="text-zinc-300">{t(d.label)}</span>
              </li>
            ))}
          </ul>
          <dl className="space-y-1 border-t border-white/10 pt-2">
            {KINDS.map(([k, v]) => (
              <div key={k} className="leading-snug"><dt className="inline text-zinc-100">{t(k)}</dt><dd className="inline text-zinc-400"> — {t(v)}</dd></div>
            ))}
          </dl>
          <p className="text-[11.5px] text-zinc-400 leading-snug border-t border-white/10 pt-2">{t('한 지역 가까이 확대하면 그 지역 카메라가 더 나타납니다. 점을 누르면 바로 재생합니다.')}</p>
        </div>
      )}
    </div>
  );
}

/** 전 세계 보기 — 지금 보는 경도는 그대로 두고 높이 올라간다 */
function flyHome() {
  const v = (window as unknown as { __cesiumViewer?: Cesium.Viewer }).__cesiumViewer;
  if (!v || v.isDestroyed()) return;
  const lng = Cesium.Math.toDegrees(v.camera.positionCartographic.longitude);
  v.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(lng, 25, 20_000_000), duration: 1.6 });
}

/**
 * 공개판(Vercel) 화면 (2026-12-18) — 지구본 + CCTV + 세계 뉴스·라디오.
 * 사건·항공기·AI 분석 등 서버(max)가 있어야 하는 기능은 싣지 않는다. 뉴스·라디오는 정적 목록(data/newstv.json·radio.json).
 */
export default function PublicApp() {
  const lang = useLang();
  // 탭 제목도 고른 언어로(빌드 때 넣은 한국어 제목과 같은 꼴)
  useEffect(() => { document.title = `GeoVision — ${t('전 세계 공개 카메라 지도')}`; }, [lang]);
  // 이용 기록(본 카메라·검색) — 관리자 화면용, 로그인한 사람만(2026-12-18)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { startActivity(lang); }, []);
  const mobileOpen = useIntelStore((s) => s.mobilePanelOpen);
  const setMobileOpen = useIntelStore((s) => s.setMobilePanelOpen);
  const card = useSyncExternalStore(subscribeSideCard, getOpenSideCard);
  // 재생 창이 떠 있으면 범례는 창 뒤에 깔린다(1440 폭 등) → 숨긴다. 창을 닫으면 다시 보임
  const playing = useSyncExternalStore(subscribeMultiCCTVs, getMultiCCTVs).length > 0;
  // 뉴스·라디오 재생 창이 떠 있으면 폰에서는 그 창이 아래 종류 막대 자리를 덮는다 → 막대를 숨긴다
  const radioOn = !!useRadioStore((s) => s.current);
  const tvOn = !!useNewsTvStore((s) => s.current);
  const mediaOn = radioOn || tvOn;
  const single = !!useSyncExternalStore(subscribeSelectedCCTV, getSelectedCCTV);
  const nearbyOpen = useAppStore((s) => s.nearbyCctvOpen);
  const searchOpen = useAppStore((s) => s.searchRouteOpen);
  const panel = nearbyOpen || searchOpen;
  // 폰 뒤로가기: 영상 → 뉴스 → 검색·내 근처 → 메뉴 서랍 → 목록 카드 순으로 하나씩 닫는다
  const fill = useFillOpen();
  useBackClose(Number(fill) + Number(playing || single) + Number(tvOn) + Number(panel) + Number(mobileOpen) + Number(!!card), () => {
    if (fill) closeFill();
    else if (playing || single) setSelectedCCTV(null);
    else if (tvOn) useNewsTvStore.getState().select(null);
    else if (panel) { useAppStore.getState().setNearbyCctvOpen(false); useAppStore.getState().setSearchRouteOpen(false); }
    else if (mobileOpen) setMobileOpen(false);
    else closeSideCard();
  });
  // 공유받은 카메라 주소(?cam=)로 들어온 경우
  const [linkMsg, setLinkMsg] = useState(false);
  useEffect(() => { void openCamFromUrl().then((r) => { if (r === 'missing') setLinkMsg(true); }); }, []);
  // 처음 온 사람은 CCTV 목록 카드를 열어 둔다 — 무엇을 할 수 있는지 바로 보이게
  useEffect(() => {
    try { if (localStorage.getItem('gv.sideCard') === null) openSideCard('landmarks'); } catch { /* 저장소 없음 */ }
  }, []);
  return (
    <main className="gv-public relative h-dvh w-screen overflow-hidden bg-black">
      <Globe />
      <ControlPanel />
      {/* 폰: 왼쪽 메뉴가 서랍이라 사이트 이름이 안 보인다 → 위에 한 줄(카드는 top-16 부터라 그 위 빈 칸에 들어간다) */}
      {!mobileOpen && (
        <div className="md:hidden fixed top-3 left-3 z-30 px-3 py-1.5 rounded-lg bg-zinc-950/85 backdrop-blur-md border border-white/10 pointer-events-none">
          <p className="text-[13px] font-semibold text-zinc-50 leading-tight">GeoVision</p>
          <p className="text-[11px] text-zinc-400 leading-tight">{t('전 세계 공개 카메라 지도')}</p>
        </div>
      )}
      <div className="fixed top-3 right-3 z-30 flex flex-col items-end gap-2">
        <button type="button" onClick={flyHome}
          className="flex items-center gap-1.5 h-9 px-3 rounded-full bg-zinc-950/90 backdrop-blur-md border border-white/15 text-zinc-100 text-[12.5px] shadow-lg hover:bg-zinc-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300"
          aria-label={t('전 세계 보기 — 지구본 전체로 돌아가기')}>
          <Globe2 size={14} aria-hidden="true" />
          {t('전 세계 보기')}
        </button>
        {/* 내 근처 CCTV — 예전엔 왼쪽 메뉴 안(폰은 서랍을 열어야)에 있었다 → 늘 보이게 지도 위로 (2026-12-18). 폰은 아래 오른쪽(위쪽은 카드에 가린다) */}
        <NearbyCctvButton className="max-md:hidden" />
        {/* 장소 검색·길찾기 — 그 주변·경로 위 카메라 목록 (2026-12-18) */}
        <SearchRouteButton className="max-md:hidden" />
        {/* 카드가 열려 있으면 화면이 좁을 때(폰·태블릿, 1280 미만) 범례가 카드와 겹치므로 숨긴다 */}
        {!playing && <div className={card ? 'max-xl:hidden' : ''}><Legend /></div>}
      </div>
      {/* 폰: 왼쪽 메뉴는 서랍 — 여는 버튼. 카드가 열려 있으면 카드 아래쪽을 가리므로 숨긴다(카드의 X 로 닫으면 다시 보임) */}
      {!mobileOpen && !card && (
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="md:hidden fixed left-3 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-40 flex items-center gap-2 h-11 px-4 rounded-full
            bg-zinc-900/90 backdrop-blur-md border border-white/15 text-zinc-100 text-[13px] shadow-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300"
          aria-label={t('CCTV 메뉴 열기 — 카메라 목록·종류·안내')}
        >
          <Menu size={16} aria-hidden="true" />
          {t('CCTV 메뉴')}
        </button>
      )}
      {/* CCTV 종류 토글(2026-12-18) — PC 는 지도 아래 가운데, 폰은 아래 버튼 줄 바로 위(가로로 밀어 봄). 서랍이 열리면 숨긴다 */}
      {!mobileOpen && !panel && (
        <div className={`fixed z-30 left-3 right-3 bottom-[calc(max(1.5rem,env(safe-area-inset-bottom))+3.5rem)] flex justify-center
          md:left-1/2 md:right-auto md:-translate-x-1/2 md:bottom-6 md:max-w-[calc(100vw-2rem)] ${mediaOn || playing || single ? 'max-md:hidden' : ''}`}>
          <CctvKindBar className="max-w-full" />
        </div>
      )}
      {/* 폰: 내 근처 CCTV 는 아래 오른쪽 — 카메라 목록 카드(위쪽)와 겹치지 않고 엄지가 닿는 자리 */}
      {/* 폰: 오른쪽 아래에 검색·길찾기(아이콘)와 내 근처 */}
      {!mobileOpen && (
        <div className="md:hidden fixed right-3 bottom-[max(1.5rem,env(safe-area-inset-bottom))] z-40 flex items-center gap-2">
          {/* 바로 위 줄은 CCTV 종류 막대라 위로 쌓지 않고 옆에 아이콘으로 */}
          <SearchRouteButton big iconOnly />
          <NearbyCctvButton big />
        </div>
      )}
      {linkMsg && (
        <div role="alert" className="fixed z-[60] left-1/2 -translate-x-1/2 top-16 max-w-[calc(100vw-2rem)] flex items-center gap-2 pl-4 pr-1 rounded-xl bg-zinc-100 text-zinc-900 text-[13px] shadow-xl">
          {t('공유된 카메라를 찾지 못했습니다. 방송이 끝났거나 목록에서 빠졌습니다.')}
          <button type="button" onClick={() => setLinkMsg(false)} aria-label={t('닫기')} className="w-10 h-10 shrink-0 flex items-center justify-center rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500"><X size={15} aria-hidden="true" /></button>
        </div>
      )}
      <Suspense fallback={null}>
        <CCTVViewer />
        <ErrorBoundary label={t('카메라 보기')}><CCTVWall /></ErrorBoundary>
        <NearbyCCTVPanel />
        <SearchRoutePanel />
        <ErrorBoundary label={t('뉴스·라디오')}><NewsRadioCard /></ErrorBoundary>
        <ErrorBoundary label={t('뉴스·라디오')}><NewsTvPlayer /></ErrorBoundary>
      </Suspense>
    </main>
  );
}
