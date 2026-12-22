import { useState, useRef, useCallback, useEffect, useSyncExternalStore } from 'react';
import { Minus, Square, Star, X, Maximize2 } from 'lucide-react';
import { useFullscreen } from '@/lib/fullscreen';
import FullscreenExit from './FullscreenExit';
import SunBadge from './SunBadge';
import {
  getSelectedCCTV,
  subscribeSelectedCCTV,
  setSelectedCCTV,
  reportYtFailure,
  youtubeIdOf,
  windyPlayerUrl,
  type CCTVData,
  withSound,
} from '@/providers/CCTVProvider';
import CCTVAnalysis from './CCTVAnalysis';
import { PUBLIC } from '@/publicMode';
import CamActions from './CamActions';
import { t, useLang } from '@/i18n/publicI18n';
import { camName, camNameOrig, trName, useCamNames } from '@/i18n/camNames';
import HlsVideo from './HlsVideo';
import KnpsVideo from './KnpsVideo';
import YouTubeLive from './YouTubeLive';
import SnapshotView from './SnapshotView';
import { closeSideCard, subscribeSideCard } from './intel/SideCard';
import { getFavVer, isFav, subscribeFavs, toggleFav } from '@/providers/favorites';

const TYPE_LABELS: Record<CCTVData['type'], string> = {
  traffic: '교통',
  city: '도시',
  port: '항구',
  landmark: '명소',
  webcam: '웹캠',
};

const TYPE_COLORS: Record<CCTVData['type'], string> = {
  traffic: 'text-amber-400',
  city: 'text-emerald-400',
  port: 'text-cyan-400',
  landmark: 'text-green-300',
  webcam: 'text-purple-400',
};


const isPhone = () => window.innerWidth < 768;
/** 창 폭 — 폰은 좌우 8px 여백만 남기고 꽉 채움, PC 는 최대 520px */
const panelWidth = () => (isPhone() ? window.innerWidth - 16 : Math.min(window.innerWidth - 32, 520));
/** 처음 위치 — 폰: 가운데·위쪽 질문창(높이 ≈64px) 바로 아래, PC: 예전 자리(왼쪽 메뉴 옆) */
const initialPos = (w: number) => (isPhone() ? { x: Math.round((window.innerWidth - w) / 2), y: 72 } : clampPos({ x: 140, y: 100 }, w));
/** 제목줄(≈32px)이 항상 화면 안에 남도록 — 창을 잡아 다시 끌 수 있어야 한다 */
function clampPos(p: { x: number; y: number }, w: number) {
  const maxX = Math.max(0, window.innerWidth - w);
  const maxY = Math.max(0, window.innerHeight - 40);
  return { x: Math.min(Math.max(0, p.x), maxX), y: Math.min(Math.max(0, p.y), maxY) };
}

/** CCTV Live Stream overlay — draggable floating panel */
export default function CCTVViewer() {
  const fs = useFullscreen<HTMLDivElement>();
  useLang();
  useCamNames();
  const cctv = useSyncExternalStore(subscribeSelectedCCTV, getSelectedCCTV, getSelectedCCTV);
  // 폰: 한 대 창이 뜨면 열린 카드를 닫는다(카드·창·근처 목록이 한 화면에 겹쳐 쌓이던 문제, 2026-12-13)
  useEffect(() => { if (cctv && !window.matchMedia('(min-width: 768px)').matches) closeSideCard(); }, [cctv]);
  const [minimized, setMinimized] = useState(false);
  // 폰에서는 고정 x=140 이 화면 폭(≈400px)보다 넓은 창을 오른쪽 밖으로 밀어냈다(2026-12-12) → 폭에 맞춰 가운데·질문창 아래에 둔다
  const [pos, setPos] = useState(() => initialPos(panelWidth()));
  const [imgError, setImgError] = useState(false);
  const [size, setSize] = useState(() => {
    const w = panelWidth();
    return { width: w, height: Math.round(w * 9 / 16) };
  });
  const [loadFailed, setLoadFailed] = useState(false);
  const [ytFailed, setYtFailed] = useState(false); // YouTube 재생 실패 → 'LIVE' 표시를 '재생 불가'로
  useSyncExternalStore(subscribeFavs, getFavVer); // 다른 곳(즐겨찾기 카드·다른 기기)에서 바꿔도 별이 따라 바뀐다
  const fav = cctv ? isFav(cctv.id) : false;
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(null);

  useEffect(() => {
    const handleResize = () => {
      const w = panelWidth();
      setSize({ width: w, height: Math.round(w * 9 / 16) });
      setPos((p) => clampPos(p, w));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    setLoadFailed(false);
    setYtFailed(false);
    if (isPhone()) setPos(initialPos(panelWidth()));
    else {
      // 왼쪽 메뉴 카드(명소 목록 등)를 가리지 않게 그 오른쪽에 연다
      const card = document.querySelector('[data-side-card]')?.getBoundingClientRect();
      if (card) setPos(clampPos({ x: Math.round(card.right + 12), y: Math.round(card.top) }, panelWidth()));
    }
  }, [cctv?.id]);
  useEffect(() => subscribeSideCard(() => requestAnimationFrame(() => {
    if (isPhone()) return;
    const card = document.querySelector('[data-side-card]')?.getBoundingClientRect();
    if (card) setPos((p) => (p.x < card.right + 12 ? clampPos({ x: Math.round(card.right + 12), y: p.y }, panelWidth()) : p));
  })), []);

  // 마우스·손가락 모두 끌기 가능 (예전엔 mousedown 만 받아 폰에서 창을 옮길 수 없었다), 화면 밖으로는 못 나가게
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    dragRef.current = { startX: e.clientX, startY: e.clientY, origX: pos.x, origY: pos.y };
    const onMove = (ev: PointerEvent) => {
      if (!dragRef.current) return;
      setPos(clampPos({
        x: dragRef.current.origX + (ev.clientX - dragRef.current.startX),
        y: dragRef.current.origY + (ev.clientY - dragRef.current.startY),
      }, size.width));
    };
    const onUp = () => {
      dragRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }, [pos, size.width]);

  if (!cctv) return null;

  const isWindy = cctv.source === 'windy';
  const ytId = youtubeIdOf(cctv.embedUrl);
  const hasPlayer = isWindy && cctv.embedUrl?.includes('webcams.windy.com');

  const vw = fs.size?.w ?? size.width, vh = fs.size?.h ?? size.height;
  return (
    <div
      className={`fixed font-mono ${fs.fill ? 'z-[100]' : 'z-[60]'}`}
      style={{ left: pos.x, top: pos.y, width: size.width }}
    >
      {/* Header — drag handle */}
      <div
        className="flex items-center justify-between px-3 py-1.5 bg-zinc-900/95 border border-emerald-500/40
          border-b-0 rounded-t cursor-move select-none touch-none"
        onPointerDown={onPointerDown}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-2 h-2 shrink-0 rounded-full bg-red-500 animate-pulse" />
          <span className="min-w-0 flex flex-col leading-tight" title={cctv.name}>
            <span className="text-emerald-300 text-[12px] font-semibold truncate">{camName(cctv)}</span>
            {/* 번역해서 보여 줄 때는 원래 이름도 작게 — 번역이 어색해도 원문을 알 수 있게 */}
            {camNameOrig(cctv) && <span className="text-zinc-400 text-[10px] truncate">{cctv.name}</span>}
          </span>
          <span className={`shrink-0 text-[10px] px-1.5 py-0.5 rounded border border-emerald-500/30 bg-emerald-900/30 ${TYPE_COLORS[cctv.type]}`}>
            {t(TYPE_LABELS[cctv.type])}
          </span>
          {isWindy && (
            <span className="text-[8px] px-1 py-0.5 rounded bg-purple-900/40 text-purple-300 border border-purple-500/30">
              WINDY
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => { if (cctv) toggleFav(cctv); }}
            aria-pressed={fav}
            className={`w-9 h-9 -my-1.5 flex items-center justify-center rounded-md hover:bg-white/10 ${fav ? 'text-yellow-400' : 'text-zinc-500 hover:text-yellow-400'}`}
            title={fav ? t('즐겨찾기에서 빼기') : t('즐겨찾기에 넣기')}
            aria-label={fav ? t('즐겨찾기에서 빼기') : t('즐겨찾기에 넣기')}
          >
            <Star size={15} fill={fav ? 'currentColor' : 'none'} aria-hidden="true" />
          </button>
          {!minimized && <button type="button" onClick={fs.enter} title={t('전체화면으로 보기')} aria-label={t('전체화면으로 보기')}
            className="w-9 h-9 -my-1.5 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-white/10"><Maximize2 size={14} aria-hidden="true" /></button>}
          <CamActions cctv={cctv} />
          <button
            type="button"
            onClick={() => setMinimized(!minimized)}
            className="w-9 h-9 -my-1.5 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-200 hover:bg-white/10"
            title={minimized ? t('펼치기') : t('접기')}
            aria-label={minimized ? t('펼치기') : t('접기')}
          >
            {minimized ? <Square size={14} aria-hidden="true" /> : <Minus size={15} aria-hidden="true" />}
          </button>
          <button
            type="button"
            onClick={() => { setSelectedCCTV(null); setImgError(false); }}
            className="w-9 h-9 -my-1.5 flex items-center justify-center rounded-md text-zinc-500 hover:text-red-400 hover:bg-white/10"
            title={t('닫기')}
            aria-label={t('CCTV 창 닫기')}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Video/Image area */}
      {!minimized && (
        <div className="bg-black border border-emerald-500/40 border-t-0 rounded-b overflow-hidden">
          <div ref={fs.ref} className={fs.fill ? 'fixed inset-0 z-20 bg-black' : 'relative bg-black'}>
          {fs.size && <FullscreenExit onClick={fs.exit} />}
          {cctv.knpsAlias ? (
            // 국립공원공단 — WebRTC(공단 재생 스크립트)
            <KnpsVideo key={cctv.id} alias={cctv.knpsAlias} width={vw} height={vh} title={`CCTV: ${camName(cctv)}`} />
          ) : cctv.hlsUrl ? (
            // 국내 ITS CCTV — HLS 실시간(서버 프록시 경유)
            <HlsVideo key={cctv.id} src={cctv.hlsUrl} badge={cctv.liveBadge} width={vw} height={vh} title={`CCTV: ${camName(cctv)}`} />
          ) : cctv.imageUrl || cctv.videoUrl || (cctv.pageUrl && !cctv.embedUrl) ? (
            // 공공 교통 카메라·EarthCam·Skyline — 정지화면(30초 갱신)/짧은 영상 조각 + 원본 링크
            <SnapshotView key={cctv.id} cctv={cctv} width={vw} height={vh} />
          ) : hasPlayer ? (
            // Windy player embed (timelapse)
            <iframe
              key={cctv.id}
              src={windyPlayerUrl(cctv.embedUrl!)}
              width={vw}
              height={vh}
              allow="autoplay"
              className="block"
              title={`CCTV: ${camName(cctv)}`}
            />
          ) : isWindy && cctv.thumbnailUrl && !imgError ? (
            // Windy snapshot image
            <div className="relative">
              <img
                src={cctv.thumbnailUrl}
                alt={camName(cctv)}
                width={vw}
                height={vh}
                className="block object-cover"
                style={{ width: vw, height: vh }}
                onError={() => setImgError(true)}
              />
              <div className="absolute bottom-2 right-2 flex gap-1">
                <a
                  href={cctv.embedUrl || '#'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[9px] px-2 py-0.5 rounded bg-purple-600/80 text-white hover:bg-purple-500 transition-colors"
                >
                  OPEN PLAYER
                </a>
              </div>
              <div className="absolute top-2 left-2 text-[8px] px-1.5 py-0.5 rounded bg-black/60 text-zinc-300">
                {t('정지화면')}
              </div>
            </div>
          ) : ytId ? (
            // YouTube 라이브 — 실패(끝난 방송·임베드 금지)를 감지해 정지 화면 + 'YouTube에서 보기'로 대체하고 서버에 신고
            <div className="relative">
              <YouTubeLive
                key={cctv.id}
                videoId={ytId}
                width={vw}
                height={vh}
                title={`CCTV: ${camName(cctv)}`}
                onFail={(code) => { setYtFailed(true); reportYtFailure(cctv, ytId, code); }}
                onRetry={() => setYtFailed(false)}
              />
              <div className={`pointer-events-none absolute top-2 left-2 text-[8px] px-1.5 py-0.5 rounded bg-black/60 ${ytFailed ? 'text-zinc-500' : 'text-zinc-400'}`}>
                {ytFailed ? t('유튜브 · 재생 불가') : t('유튜브 실시간')}
              </div>
            </div>
          ) : (
            // 그 밖의 임베드 주소 (fallback)
            <div className="relative">
              <iframe
                key={cctv.id}
                src={withSound(cctv.embedUrl)}
                width={vw}
                height={vh}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; fullscreen"
                allowFullScreen
                className="block"
                title={`CCTV: ${camName(cctv)}`}
              />
              {cctv.source === 'youtube' && (
                <div className="absolute top-2 left-2 text-[8px] px-1.5 py-0.5 rounded bg-black/60 text-zinc-400">
                  {t('유튜브 실시간')}
                </div>
              )}
            </div>
          )}
          </div>
          {/* Bottom info bar */}
          <div className="flex items-center justify-between px-3 py-1.5 bg-zinc-900/95">
            <div className="flex items-center gap-2">
              <span className="text-zinc-500 text-[9px]">
                {trName(cctv.city)}, {cctv.country}
              </span>
              <span className="text-zinc-600 text-[9px]">
                {cctv.lat.toFixed(3)}, {cctv.lng.toFixed(3)}
              </span>
              <SunBadge lat={cctv.lat} lng={cctv.lng} />
            </div>
            <span className={`tracking-wider ${isWindy ? 'text-[8px] text-purple-400/70' : ytId && ytFailed ? 'text-[9px] text-zinc-400' : 'text-[8px] text-emerald-400/70'}`}>
              {isWindy ? 'WINDY' : cctv.imageUrl ? (cctv.provider || cctv.source).toUpperCase() : ytId && ytFailed ? t('연결 끊김') : t('실시간')}
            </span>
          </div>
          {/* AI Analysis section */}
          <div className="bg-zinc-900/95">
            {!PUBLIC && <CCTVAnalysis cctv={cctv} />}
          </div>
        </div>
      )}
    </div>
  );
}
