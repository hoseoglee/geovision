import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { LocateFixed, RefreshCw, Video, X } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import {
  cctvKindOf,
  CCTV_KINDS,
  distanceKm,
  getAllCCTVs,
  getSelectedCCTV,
  loadNearbyCams,
  setSelectedCCTV,
  subscribeAllCCTVs,
  subscribeSelectedCCTV,
  type CCTVData,
} from '@/providers/CCTVProvider';
import { gap, t, useLang } from '@/i18n/publicI18n';
import { camName, camNameOrig, trName, useCamNames } from '@/i18n/camNames';

type Status =
  | { kind: 'locating' }
  | { kind: 'ready'; lat: number; lng: number }
  | { kind: 'error'; message: string };

const SHOW = 10;

function fmtKm(km: number) {
  if (km < 1) return `${Math.round(km * 1000)}m`;
  if (km < 10) return `${km.toFixed(1)}km`;
  return `${Math.round(km).toLocaleString()}km`;
}

/** 내 위치에서 본 방향(8방위) — 이름이 같은 카메라('Suwon' 여러 대)를 구별하는 데 쓴다 */
function bearing8(aLat: number, aLng: number, bLat: number, bLng: number) {
  const r = Math.PI / 180;
  const y = Math.sin((bLng - aLng) * r) * Math.cos(bLat * r);
  const x = Math.cos(aLat * r) * Math.sin(bLat * r) - Math.sin(aLat * r) * Math.cos(bLat * r) * Math.cos((bLng - aLng) * r);
  const deg = (Math.atan2(y, x) / r + 360) % 360;
  return ['북', '북동', '동', '남동', '남', '남서', '서', '북서'][Math.round(deg / 45) % 8];
}
const BEARING_SIDE: Record<string, string> = { 북: '북쪽', 북동: '북동쪽', 동: '동쪽', 남동: '남동쪽', 남: '남쪽', 남서: '남서쪽', 서: '서쪽', 북서: '북서쪽' };
function bearingSide(aLat: number, aLng: number, bLat: number, bLng: number) {
  return t(BEARING_SIDE[bearing8(aLat, aLng, bLat, bLng)]);
}

const SOURCE_LABEL: Record<CCTVData['source'], string> = { its: '국가교통정보', windy: 'Windy', youtube: '유튜브', static: '유튜브', gov: '공공 교통', earthcam: 'EarthCam', skyline: 'SkylineWebcams', official: '공식 사이트' };

function geoErrorMessage(err: GeolocationPositionError | null) {
  if (!window.isSecureContext) return t('이 주소에서는 위치를 쓸 수 없습니다. https 주소로 열어 주세요.');
  if (!err) return t('이 브라우저는 위치 확인을 지원하지 않습니다.');
  if (err.code === err.PERMISSION_DENIED) return t('위치 권한이 꺼져 있습니다. 주소창 왼쪽 자물쇠 아이콘에서 위치를 허용한 뒤 [다시 찾기]를 눌러 주세요.');
  if (err.code === err.TIMEOUT) return t('위치를 찾는 데 시간이 너무 오래 걸렸습니다. [다시 찾기]를 눌러 주세요.');
  return t('지금 위치를 찾지 못했습니다. 폰의 위치(GPS)가 켜져 있는지 확인해 주세요.');
}

/** 내 근처 CCTV — 내 위치를 찾아 가까운 카메라부터 보여 주고, 가장 가까운 영상을 바로 연다 (2026-12-12) */
export default function NearbyCCTVPanel() {
  useLang();
  useCamNames();
  const open = useAppStore((s) => s.nearbyCctvOpen);
  const setOpen = useAppStore((s) => s.setNearbyCctvOpen);
  const setCameraTarget = useAppStore((s) => s.setCameraTarget);
  const all = useSyncExternalStore(subscribeAllCCTVs, getAllCCTVs, getAllCCTVs);
  const cctvKinds = useAppStore((s) => s.cctvKinds);
  const selected = useSyncExternalStore(subscribeSelectedCCTV, getSelectedCCTV, getSelectedCCTV);
  const [status, setStatus] = useState<Status>({ kind: 'locating' });
  const [autoOpened, setAutoOpened] = useState(false);
  // 근처 카메라(Windy)를 받기 전에 자동으로 열면 멀리 있는 카메라가 열린다(S9 실측: 28km 서울 → 실제 최근접은 4km 수원)
  const [camsLoaded, setCamsLoaded] = useState(false);

  const locate = useCallback(() => {
    setStatus({ kind: 'locating' });
    setAutoOpened(false);
    setCamsLoaded(false);
    if (!navigator.geolocation || !window.isSecureContext) {
      setStatus({ kind: 'error', message: geoErrorMessage(null) });
      return;
    }
    // 1차: 빠른 위치(와이파이·기지국). 실내·위치 갱신이 느린 폰은 시간 초과가 잦아(S9 실측)
    // 2차: GPS 로 다시 + 폰이 마지막으로 알던 위치도 받아 준다
    const tryGet = (opts: PositionOptions, onFail: (e: GeolocationPositionError) => void) =>
      navigator.geolocation.getCurrentPosition(onOk, onFail, opts);
    const onOk = (pos: GeolocationPosition) => {
        const { latitude: lat, longitude: lng } = pos.coords;
        setStatus({ kind: 'ready', lat, lng });
        // 전체 CCTV 를 보이게 — 랜드마크만 보기가 켜져 있으면 근처 교통·도시 카메라가 지도에서 숨는다
        const st = useAppStore.getState();
        if (!st.activeOverlays.includes('cctv')) st.toggleOverlay('cctv');
        if (st.cctvLandmarkOnly) st.setCctvLandmarkOnly(false);
        setCameraTarget({ latitude: lat, longitude: lng, height: 40_000 });
        loadNearbyCams(lat, lng, 50).finally(() => setCamsLoaded(true));
    };
    tryGet({ enableHighAccuracy: false, timeout: 10_000, maximumAge: 10 * 60_000 }, (err) => {
      if (err.code === err.PERMISSION_DENIED) { setStatus({ kind: 'error', message: geoErrorMessage(err) }); return; }
      tryGet({ enableHighAccuracy: true, timeout: 20_000, maximumAge: Infinity }, (err2) =>
        setStatus({ kind: 'error', message: geoErrorMessage(err2) }));
    });
  }, [setCameraTarget]);

  useEffect(() => {
    if (open) locate();
  }, [open, locate]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  const nearby = useMemo(() => {
    if (status.kind !== 'ready') return [] as { cam: CCTVData; km: number }[];
    return all
      // 정지화면·영상조각 카메라(공공 교통·EarthCam)도 근처 목록에 — 예전엔 embed/hls 만 보여 빠졌다
      .filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng) && (c.embedUrl || c.hlsUrl || c.imageUrl || c.videoUrl))
      .filter((c) => cctvKinds.length >= CCTV_KINDS.length || cctvKinds.includes(cctvKindOf(c)))
      .map((cam) => ({ cam, km: distanceKm(status.lat, status.lng, cam.lat, cam.lng) }))
      .sort((a, b) => a.km - b.km)
      .slice(0, SHOW);
  }, [all, status, cctvKinds]);

  // 가장 가까운 카메라 영상은 바로 연다 — 버튼 한 번으로 "근처 CCTV 를 본다"까지
  useEffect(() => {
    if (!open || autoOpened || !camsLoaded || nearby.length === 0) return;
    setAutoOpened(true);
    setSelectedCCTV(nearby[0].cam);
  }, [open, autoOpened, camsLoaded, nearby]);

  if (!open) return null;

  const pick = (cam: CCTVData) => {
    setSelectedCCTV(cam);
    setCameraTarget({ latitude: cam.lat, longitude: cam.lng, height: 8_000 });
  };
  const far = nearby.length > 0 && nearby[0].km > 100;

  return (
    <div
      role="dialog"
      aria-labelledby="nearby-cctv-title"
      className="fixed z-[60] inset-x-2 bottom-2 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:bottom-6 md:w-[380px]
        rounded-2xl bg-zinc-900 border border-white/10 shadow-2xl flex flex-col max-h-[36vh]"
    >
      <div className="flex items-center gap-2 px-4 pt-3 pb-2">
        <LocateFixed size={16} aria-hidden="true" className="text-sky-300" />
        <h2 id="nearby-cctv-title" className="flex-1 text-[14px] font-semibold text-zinc-50">{t('내 근처 CCTV')}</h2>
        <button
          type="button"
          onClick={locate}
          aria-label={t('내 위치 다시 찾기')}
          className="p-1.5 rounded-lg text-zinc-300 active:bg-white/10 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          <RefreshCw size={15} aria-hidden="true" className={status.kind === 'locating' ? 'animate-spin' : ''} />
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          aria-label={t('내 근처 CCTV 닫기')}
          className="p-1.5 rounded-lg text-zinc-300 active:bg-white/10 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="overflow-y-auto [color-scheme:dark] px-2 pb-2">
        {status.kind === 'locating' && (
          <p className="px-2 py-3 text-[13px] text-zinc-300">{t('내 위치를 찾고 있습니다(최대 30초)… 위치 허용 창이 뜨면 [허용]을 눌러 주세요.')}</p>
        )}
        {status.kind === 'error' && (
          <div className="px-2 py-3 space-y-2">
            <p className="text-[13px] text-zinc-200">{status.message}</p>
            <button
              type="button"
              onClick={locate}
              className="px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.06] text-[12.5px] text-zinc-100 active:bg-white/[0.14]"
            >
              {t('다시 찾기')}
            </button>
          </div>
        )}
        {status.kind === 'ready' && nearby.length === 0 && (
          <p className="px-2 py-3 text-[13px] text-zinc-300">{t('CCTV 목록을 불러오는 중입니다…')}</p>
        )}
        {status.kind === 'ready' && nearby.length > 0 && (
          <>
            <p className="px-2 pb-1.5 text-[11.5px] text-zinc-400">
              {far ? t('근처에 CCTV 가 적어 가장 가까운 곳부터 보여 드립니다.') : t('가까운 순서입니다.')}{gap()}{t('누르면 영상이 열립니다.')}
            </p>
            <ul className="space-y-1">
              {nearby.map(({ cam, km }) => {
                const on = selected?.id === cam.id;
                return (
                  <li key={cam.id}>
                    <button
                      type="button"
                      onClick={() => pick(cam)}
                      aria-current={on ? 'true' : undefined}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left border focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                        ${on ? 'bg-sky-400/15 border-sky-300/60' : 'border-transparent hover:bg-white/[0.06] active:bg-white/[0.1]'}`}
                    >
                      <Video size={15} aria-hidden="true" className={on ? 'text-sky-300' : 'text-zinc-400'} />
                      <span className="flex-1 min-w-0">
                        <span className="block text-[13px] text-zinc-100 truncate" title={camNameOrig(cam) ?? undefined}>{camName(cam)}</span>
                        <span className="block text-[11px] text-zinc-500 truncate">
                          {on && <span className="text-sky-300 font-medium">{t('재생 중')} · </span>}
                          {status.kind === 'ready' && bearingSide(status.lat, status.lng, cam.lat, cam.lng)}
                          {cam.city && cam.city !== cam.name ? ` · ${trName(cam.city)}` : ''} · {cam.provider != null ? t(cam.provider) : (SOURCE_LABEL[cam.source] ? t(SOURCE_LABEL[cam.source]) : cam.source)}
                        </span>
                      </span>
                      <span className={`text-[12px] tabular-nums whitespace-nowrap ${on ? 'text-sky-200' : 'text-zinc-300'}`}>{fmtKm(km)}</span>
                      <span aria-hidden="true" className="text-zinc-500">›</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
