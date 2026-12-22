import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from 'react';
import * as Cesium from 'cesium';
import { LayoutGrid, Loader2, MapPin, Navigation, Search, Video, X } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import {
  cctvKindOf,
  CCTV_KINDS,
  distanceKm,
  getAllCCTVs,
  getSelectedCCTV,
  loadNearbyCams,
  MULTI_MAX,
  setMultiCCTVs,
  setSelectedCCTV,
  subscribeAllCCTVs,
  subscribeSelectedCCTV,
  type CCTVData,
} from '@/providers/CCTVProvider';
import { camsAlongRoute, findRoute, geocode, samplePoints, type Place, type RouteResult } from '@/lib/geoRoute';
import { getLang, t, useLang } from '@/i18n/publicI18n';
import { camName, camNameOrig, trName, useCamNames } from '@/i18n/camNames';
import { trackSearch, trackRoute } from '@/lib/activity';
import { PLACE_SEARCH } from '@/lib/placeSearch';

/** 장소 주변으로 보는 반경과 경로 양옆 폭(km) */
const SEARCH_RADIUS_KM = 30;
const ROUTE_BUFFER_KM = 1.5;
const SHOW_SEARCH = 20;
const SHOW_ROUTE = 60;

type Mode = 'search' | 'route';
type Busy = null | 'search' | 'route';

function fmtKm(km: number) {
  if (km < 1) return `${Math.round(km * 1000)}m`;
  if (km < 10) return `${km.toFixed(1)}km`;
  return `${Math.round(km).toLocaleString()}km`;
}
function fmtMin(min: number) {
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? t('{h}시간 {m}분', { h, m }) : t('{m}분', { m: Math.max(1, m) });
}

// ── 지도 위 표시(검색 위치 핀·경로선) — 창을 닫거나 새로 찾으면 지운다 ──
const ENT_PREFIX = 'gv-searchroute-';
function viewer(): Cesium.Viewer | null {
  const v = (window as unknown as { __cesiumViewer?: Cesium.Viewer }).__cesiumViewer;
  return v && !v.isDestroyed() ? v : null;
}
function clearMarks() {
  const v = viewer();
  if (!v) return;
  for (const e of [...v.entities.values]) if (String(e.id).startsWith(ENT_PREFIX)) v.entities.remove(e);
}
function addPin(id: string, p: { lat: number; lng: number }, label: string, color: Cesium.Color) {
  viewer()?.entities.add({
    id: ENT_PREFIX + id,
    position: Cesium.Cartesian3.fromDegrees(p.lng, p.lat),
    point: { pixelSize: 14, color, outlineColor: Cesium.Color.BLACK, outlineWidth: 2, disableDepthTestDistance: Number.POSITIVE_INFINITY },
    label: {
      text: label, font: '600 13px sans-serif', fillColor: Cesium.Color.WHITE, outlineColor: Cesium.Color.BLACK, outlineWidth: 3,
      style: Cesium.LabelStyle.FILL_AND_OUTLINE, pixelOffset: new Cesium.Cartesian2(0, -20), disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  });
}
function drawRoute(coords: [number, number][]) {
  viewer()?.entities.add({
    id: ENT_PREFIX + 'line',
    polyline: {
      positions: Cesium.Cartesian3.fromDegreesArray(coords.flat()),
      width: 5, clampToGround: true,
      material: new Cesium.PolylineOutlineMaterialProperty({ color: Cesium.Color.fromCssColorString('#38bdf8'), outlineColor: Cesium.Color.BLACK, outlineWidth: 1.5 }),
    },
  });
}
function flyToBox(points: { lat: number; lng: number }[]) {
  const v = viewer();
  if (!v || !points.length) return;
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of points) { w = Math.min(w, p.lng); e = Math.max(e, p.lng); s = Math.min(s, p.lat); n = Math.max(n, p.lat); }
  const padX = Math.max(0.05, (e - w) * 0.15), padY = Math.max(0.05, (n - s) * 0.25);
  // 창이 화면 아래를 가리므로 남쪽을 더 넓혀 경로가 창 위쪽에 보이게
  v.camera.flyTo({ destination: Cesium.Rectangle.fromDegrees(w - padX, s - padY * 2.2, e + padX, n + padY), duration: 1.6 });
}

function myPosition(): Promise<{ lat: number; lng: number }> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation || !window.isSecureContext) { reject(new Error('geo')); return; }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
        reject, { enableHighAccuracy: true, timeout: 20_000, maximumAge: Infinity }),
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 10 * 60_000 },
    );
  });
}

/** 지도에 CCTV 가 다 보이게 — 랜드마크만 보기가 켜져 있으면 길가 교통 카메라가 숨는다 */
function showAllCctv() {
  const st = useAppStore.getState();
  if (!st.activeOverlays.includes('cctv')) st.toggleOverlay('cctv');
  if (st.cctvLandmarkOnly) st.setCctvLandmarkOnly(false);
}

const inputCls = 'w-full min-w-0 h-10 px-3 rounded-xl bg-zinc-800 border border-white/10 text-[13.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-sky-300/70';

/**
 * 장소 검색·길찾기 (2026-12-18) — 검색한 곳 주변, 또는 길찾기 경로를 따라 있는 카메라 목록을 보여 주고 눌러서 본다.
 * 내 근처 CCTV 창과 같은 자리(화면 아래 가운데)를 쓴다 — 둘 중 하나만 열린다(useAppStore).
 */
export default function SearchRoutePanel() {
  useLang();
  useCamNames();
  const open = useAppStore((s) => s.searchRouteOpen);
  const setOpen = useAppStore((s) => s.setSearchRouteOpen);
  const setCameraTarget = useAppStore((s) => s.setCameraTarget);
  const cctvKinds = useAppStore((s) => s.cctvKinds);
  const all = useSyncExternalStore(subscribeAllCCTVs, getAllCCTVs, getAllCCTVs);
  const selected = useSyncExternalStore(subscribeSelectedCCTV, getSelectedCCTV, getSelectedCCTV);

  const [mode, setMode] = useState<Mode>('search');
  const [q, setQ] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState('');
  const [candidates, setCandidates] = useState<Place[]>([]);
  const [place, setPlace] = useState<Place | null>(null);
  const [route, setRoute] = useState<(RouteResult & { a: Place; b: Place }) | null>(null);
  const firstInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) { clearMarks(); return; }
    setTimeout(() => firstInput.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen, mode]);

  /** 지금 탭의 결과만 지도에 — 창을 다시 열거나 탭을 바꿔도 목록과 지도가 맞게 (2026-12-18 디자인 검토) */
  const redraw = useCallback((m: Mode) => {
    clearMarks();
    if (m === 'search' && place) addPin('place', place, place.name, Cesium.Color.fromCssColorString('#fbbf24'));
    if (m === 'route' && route) {
      drawRoute(route.coords);
      addPin('a', route.a, route.a.name, Cesium.Color.fromCssColorString('#34d399'));
      addPin('b', route.b, route.b.name, Cesium.Color.fromCssColorString('#f87171'));
    }
  }, [place, route]);
  useEffect(() => { if (open) redraw(mode); }, [open, mode, redraw]);

  const usable = useCallback((c: CCTVData) =>
    Number.isFinite(c.lat) && Number.isFinite(c.lng) && !!(c.embedUrl || c.hlsUrl || c.imageUrl || c.videoUrl)
    && (cctvKinds.length >= CCTV_KINDS.length || cctvKinds.includes(cctvKindOf(c))), [cctvKinds]);

  const near = useMemo(() => {
    if (!place) return [] as { cam: CCTVData; km: number }[];
    return all.filter(usable)
      .map((cam) => ({ cam, km: distanceKm(place.lat, place.lng, cam.lat, cam.lng) }))
      .sort((a, b) => a.km - b.km)
      .slice(0, SHOW_SEARCH);
  }, [all, place, usable]);

  const along = useMemo(() => (route ? camsAlongRoute(all.filter(usable), route.coords, ROUTE_BUFFER_KM) : []), [all, route, usable]);

  const choosePlace = useCallback((p: Place) => {
    setPlace(p);
    showAllCctv();
    setCameraTarget({ latitude: p.lat, longitude: p.lng, height: 35_000 });
    void loadNearbyCams(p.lat, p.lng, SEARCH_RADIUS_KM);
  }, [setCameraTarget]);

  const doSearch = async (e: FormEvent) => { e.preventDefault(); await runSearch(q); };
  const runSearch = async (q: string) => {
    if (!q.trim() || busy) return;
    setBusy('search'); setError(''); setCandidates([]); setPlace(null);
    try {
      const found = await geocode(q, getLang());
      trackSearch(q, 'place', found.length);
      if (!found.length) { setError(t('"{q}"을(를) 찾지 못했습니다. 다른 이름이나 주소로 찾아 주세요.', { q: q.trim() })); return; }
      setCandidates(found);
      choosePlace(found[0]);
    } catch {
      setError(t('장소 검색 서버에 연결하지 못했습니다. 잠시 뒤 다시 눌러 주세요.'));
    } finally { setBusy(null); }
  };

  // 카메라 목록에서 못 찾은 말이 넘어오면 바로 찾는다(lib/placeSearch)
  const runRef = useRef(runSearch);
  runRef.current = runSearch;
  useEffect(() => {
    const on = (e: Event) => { const v = String((e as CustomEvent).detail || ''); setMode('search'); setQ(v); void runRef.current(v); };
    window.addEventListener(PLACE_SEARCH, on);
    return () => window.removeEventListener(PLACE_SEARCH, on);
  }, []);

  const resolve = async (text: string, mine: string): Promise<Place> => {
    if (!text.trim()) {
      const p = await myPosition().catch(() => { throw new Error(t('내 위치를 찾지 못했습니다. 출발지를 직접 적어 주세요.')); });
      return { name: mine, detail: '', ...p };
    }
    const found = await geocode(text, getLang()).catch(() => { throw new Error(t('장소 검색 서버에 연결하지 못했습니다. 잠시 뒤 다시 눌러 주세요.')); });
    if (!found.length) throw new Error(t('"{q}"을(를) 찾지 못했습니다. 다른 이름이나 주소로 찾아 주세요.', { q: text.trim() }));
    return found[0];
  };

  const doRoute = async (e: FormEvent) => {
    e.preventDefault();
    if (!to.trim() || busy) return;
    setBusy('route'); setError(''); setRoute(null);
    try {
      const a = await resolve(from, t('내 위치'));
      // Nominatim 은 초당 1회 — 두 번 연달아 묻지 않게 잠깐 쉰다
      if (from.trim()) await new Promise((r) => setTimeout(r, 1100));
      const b = await resolve(to, t('내 위치'));
      const r = await findRoute(a, b).catch(() => { throw new Error(t('두 곳 사이 길을 찾지 못했습니다. 바다 건너이거나 길 정보가 없는 곳일 수 있습니다.')); });
      setRoute({ ...r, a, b });
      trackRoute(from, to, r.km);
      showAllCctv();
      const pts = samplePoints(r.coords, r.km);
      flyToBox(pts.length ? pts : [a, b]);
      // 경로를 따라 카메라를 받아 온다(점마다 반경 25km) — 받는 대로 목록이 늘어난다
      void Promise.all(pts.map((p) => loadNearbyCams(p.lat, p.lng, 25)));
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('길찾기에 실패했습니다.'));
    } finally { setBusy(null); }
  };

  if (!open) return null;

  const pick = (cam: CCTVData) => {
    setSelectedCCTV(cam);
    setCameraTarget({ latitude: cam.lat, longitude: cam.lng, height: 8_000 });
  };
  const list = mode === 'search'
    ? near.map(({ cam, km }) => ({ cam, sub: t('검색한 곳에서 {d}', { d: fmtKm(km) }), right: fmtKm(km) }))
    : along.slice(0, SHOW_ROUTE).map(({ cam, offKm, alongKm }) => ({ cam, sub: t('경로에서 {d} 옆', { d: fmtKm(offKm) }), right: t('출발 {d}', { d: fmtKm(alongKm) }) }));
  const total = mode === 'search' ? near.length : along.length;
  const far = mode === 'search' && near.length > 0 && near[0].km > SEARCH_RADIUS_KM;
  const hasResult = mode === 'search' ? !!place : !!route;

  const tab = (m: Mode, label: string, Icon: typeof Search) => (
    <button type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setError(''); }}
      className={`flex-1 flex items-center justify-center gap-1.5 h-8 rounded-lg text-[12.5px] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
        ${mode === m ? 'bg-sky-400/20 text-sky-100 border border-sky-300/60' : 'text-zinc-300 border border-transparent hover:bg-white/[0.06]'}`}>
      <Icon size={14} aria-hidden="true" />{label}
    </button>
  );

  return (
    <div role="dialog" aria-labelledby="search-route-title"
      className="fixed z-[60] inset-x-2 bottom-2 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:bottom-6 md:w-[420px]
        rounded-2xl bg-zinc-900 border border-white/10 shadow-2xl flex flex-col max-h-[52vh] md:max-h-[60vh]">
      <div className="flex items-center gap-2 px-4 pt-3 pb-2">
        <Search size={16} aria-hidden="true" className="text-sky-300" />
        <h2 id="search-route-title" className="flex-1 text-[14px] font-semibold text-zinc-50">{t('검색·길찾기로 CCTV 보기')}</h2>
        <button type="button" onClick={() => setOpen(false)} aria-label={t('검색·길찾기 닫기')}
          className="p-1.5 rounded-lg text-zinc-300 hover:bg-white/10 active:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      <div role="tablist" className="flex gap-1 px-3 pb-2">
        {tab('search', t('장소 검색'), Search)}
        {tab('route', t('길찾기'), Navigation)}
      </div>

      {mode === 'search' ? (
        <form onSubmit={doSearch} className="flex gap-2 px-3 pb-2">
          <input ref={firstInput} value={q} onChange={(e) => setQ(e.target.value)} enterKeyHint="search"
            placeholder={t('장소·주소 (예: 수원역, Times Square)')} aria-label={t('찾을 장소')} className={inputCls} />
          <button type="submit" disabled={!q.trim() || !!busy}
            className="shrink-0 h-10 px-4 rounded-xl bg-zinc-100 text-zinc-900 text-[13px] font-semibold hover:bg-white disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300">
            {busy === 'search' ? <Loader2 size={16} className="animate-spin" aria-label={t('찾는 중')} /> : t('찾기')}
          </button>
        </form>
      ) : (
        <form onSubmit={doRoute} className="px-3 pb-2 space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
            <input ref={firstInput} value={from} onChange={(e) => setFrom(e.target.value)}
              placeholder={t('출발지 — 비워 두면 내 위치')} aria-label={t('출발지')} className={inputCls} />
          </div>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-red-400 shrink-0" aria-hidden="true" />
            <input value={to} onChange={(e) => setTo(e.target.value)} enterKeyHint="go"
              placeholder={t('도착지 (예: 부산역)')} aria-label={t('도착지')} className={inputCls} />
            <button type="submit" disabled={!to.trim() || !!busy}
              className="shrink-0 h-10 px-4 rounded-xl bg-zinc-100 text-zinc-900 text-[13px] font-semibold hover:bg-white disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300">
              {busy === 'route' ? <Loader2 size={16} className="animate-spin" aria-label={t('찾는 중')} /> : t('길찾기')}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-y-auto [color-scheme:dark] px-2 pb-2 min-h-0" aria-live="polite">
        {error && <p className="px-2 py-2 text-[13px] text-amber-200">{error}</p>}
        {!error && !hasResult && !busy && (
          <p className="px-2 py-2 text-[12.5px] text-zinc-400">
            {mode === 'search'
              ? t('장소를 찾으면 그 주변 {r}km 안 카메라를 가까운 순서로 보여 드립니다.', { r: SEARCH_RADIUS_KM })
              : t('자동차 길을 찾아 경로 양옆 {r}km 안 카메라를 출발지부터 차례로 보여 드립니다.', { r: ROUTE_BUFFER_KM })}
          </p>
        )}

        {mode === 'search' && candidates.length > 1 && (
          <div className="flex flex-nowrap overflow-x-auto gap-1 px-1 pb-1.5" aria-label={t('다른 후보')}>
            {candidates.map((c, i) => {
              const on = place === c;
              return (
                <button key={i} type="button" onClick={() => choosePlace(c)} aria-pressed={on} title={c.detail}
                  className={`shrink-0 max-w-[16rem] truncate px-2.5 py-1 rounded-full border text-[11.5px] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                    ${on ? 'bg-amber-300/15 border-amber-300/60 text-amber-100' : 'border-white/10 text-zinc-300 hover:bg-white/[0.06]'}`}>
                  <MapPin size={11} aria-hidden="true" className="inline -mt-0.5 mr-0.5" />{c.name}{c.detail ? ` · ${c.detail.split(',')[0]}` : ''}
                </button>
              );
            })}
          </div>
        )}

        {mode === 'route' && route && (
          <p className="px-2 pb-1.5 text-[12px] text-zinc-300 leading-snug">
            <span className="text-emerald-300">{route.a.name}</span> → <span className="text-red-300">{route.b.name}</span>
            {' · '}{fmtKm(route.km)} · {t('약 {t}', { t: fmtMin(route.minutes) })}
          </p>
        )}

        {hasResult && (
          <div className="flex items-center gap-2 px-2 pb-1.5">
            <p className="flex-1 text-[11.5px] text-zinc-400">
              {total === 0
                ? t('카메라를 불러오는 중이거나, 이 근처에 카메라가 없습니다.')
                : far
                  ? t('{r}km 안에는 카메라가 없어 가장 가까운 곳부터 보여 드립니다.', { r: SEARCH_RADIUS_KM })
                  : mode === 'search' ? t('카메라 {n}대 · 가까운 순서', { n: total }) : t('경로 근처 카메라 {n}대 · 출발지부터', { n: total })}
            </p>
            {total > 1 && (
              <button type="button" onClick={() => setMultiCCTVs(list.slice(0, MULTI_MAX).map((x) => x.cam))}
                className="shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/15 bg-white/[0.06] text-[11.5px] text-zinc-100 hover:bg-white/[0.12] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
                <LayoutGrid size={12} aria-hidden="true" />{t('{n}대 동시 보기', { n: Math.min(MULTI_MAX, total) })}
              </button>
            )}
          </div>
        )}

        <ul className="space-y-1">
          {list.map(({ cam, sub, right }) => {
            const on = selected?.id === cam.id;
            return (
              <li key={cam.id}>
                <button type="button" onClick={() => pick(cam)} aria-current={on ? 'true' : undefined}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left border focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                    ${on ? 'bg-sky-400/15 border-sky-300/60' : 'border-transparent hover:bg-white/[0.06] active:bg-white/[0.1]'}`}>
                  <Video size={15} aria-hidden="true" className={on ? 'text-sky-300' : 'text-zinc-400'} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-[13px] text-zinc-100 truncate" title={camNameOrig(cam) ?? undefined}>{camName(cam)}</span>
                    <span className="block text-[11px] text-zinc-500 truncate">
                      {on && <span className="text-sky-300 font-medium">{t('재생 중')} · </span>}{sub}{cam.city && cam.city !== cam.name ? ` · ${trName(cam.city)}` : ''}
                    </span>
                  </span>
                  <span className={`text-[12px] tabular-nums whitespace-nowrap ${on ? 'text-sky-200' : 'text-zinc-300'}`}>{right}</span>
                  <span aria-hidden="true" className="text-zinc-500">›</span>
                </button>
              </li>
            );
          })}
        </ul>
        {mode === 'route' && along.length > SHOW_ROUTE && (
          <p className="px-2 pt-1.5 text-[11px] text-zinc-500">{t('앞쪽 {n}대만 보여 드립니다. 지도에서 경로를 따라 점을 눌러도 됩니다.', { n: SHOW_ROUTE })}</p>
        )}
        <p className="px-2 pt-2 text-[10.5px] text-zinc-600">{t('지명·경로: © OpenStreetMap 기여자, OSRM')}</p>
      </div>
    </div>
  );
}
