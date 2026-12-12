import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, X, MapPin, Plane, Ship, ShieldAlert, Thermometer, Wind, ChevronRight, ExternalLink, RefreshCw, Sparkles, Eye } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { API, showEventOnMap, flyTo, useIntelStore, type IntelEvent } from '@/store/useIntelStore';
import {
  KindIcon, SEVERITY_META, timeAgo, distanceKm, Spinner, Sparkline, NearbyCctvButtons, onActivate,
} from './intel/common';
import SatCompareButton from './intel/SatCompareButton';

// 받침 유무로 을/를 (항공기를·선박을)
const objParticle = (w: string) => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? '을' : '를'; };

interface RegionResponse {
  lat: number;
  lng: number;
  radiusKm: number;
  place?: string;
  weather: { temp: number; wind: number; weather_code: number } | null;
  counts: { flights: number; ships: number; mil: number };
  events: IntelEvent[];
  news: { place: string; count2h: number; ratio: number; topUrls: string[]; topic?: string }[];
  trend: { ships: { t: number; v: number }[]; news: { t: number; v: number }[] };
  summary: string | null;
  summaryAt?: number | null;
  citations: { n: number; name: string; url: string }[];
}

const RADIUS_KM = 300;

// WMO 날씨 코드 → 쉬운 말
function weatherText(code: number): string {
  if (code === 0) return '맑음';
  if (code <= 3) return '구름 조금';
  if (code <= 48) return '안개';
  if (code <= 67) return '비';
  if (code <= 77) return '눈';
  if (code <= 82) return '소나기';
  if (code <= 86) return '눈 소나기';
  return '뇌우';
}

function hostOf(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
}

/** 요약 문장의 [n] 을 출처 링크로 바꾼다 */
function CitedText({ text, citations }: { text: string; citations: RegionResponse['citations'] }) {
  const parts = text.split(/(\[\d+\])/g);
  return (
    <p className="text-[13px] leading-relaxed text-zinc-100">
      {parts.map((p, i) => {
        const m = p.match(/^\[(\d+)\]$/);
        if (!m) return <span key={i}>{p}</span>;
        const c = citations.find((x) => x.n === Number(m[1]));
        if (!c) return <span key={i} className="text-zinc-500">{p}</span>;
        return (
          <a
            key={i}
            href={c.url}
            target="_blank"
            rel="noopener noreferrer"
            title={c.name}
            aria-label={`출처 ${c.n}: ${c.name}`}
            className="align-super text-[10px] text-zinc-400 hover:text-zinc-100 underline px-0.5"
          >
            [{c.n}]
          </a>
        );
      })}
    </p>
  );
}

function EventRow({ ev, onShown }: { ev: IntelEvent; onShown?: (message: string) => void }) {
  const sev = SEVERITY_META[ev.severity] ?? SEVERITY_META.info;
  // 지도를 그 사건으로 옮겨 고리로 짚는다. 브리핑은 원래 지역 그대로(다른 지역으로 바뀌지 않게)
  const go = () => { showEventOnMap(ev); onShown?.('사건 위치를 지도에 표시했습니다'); };
  return (
    <li
      role="button"
      tabIndex={0}
      onClick={go}
      onKeyDown={onActivate(go)}
      aria-label={`${ev.title}, ${timeAgo(ev.time)}. 누르면 지도에서 위치를 보여 줍니다`}
      className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-white/[0.04] hover:bg-white/[0.08] cursor-pointer
        focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
    >
      <KindIcon kind={ev.kind} className={`shrink-0 ${sev.text}`} />
      <span className="flex-1 min-w-0 truncate text-[12px] text-zinc-200">{ev.title}</span>
      <span className="text-[10.5px] text-zinc-500 shrink-0">{timeAgo(ev.time)}</span>
      <ChevronRight size={12} aria-hidden="true" className="text-zinc-500 shrink-0" />
    </li>
  );
}

/** 지도에서 고른 지점의 지역 상황 — api/region */
export default function AreaBriefingPanel() {
  const target = useAppStore((s) => s.areaBriefingTarget);
  const setTarget = useAppStore((s) => s.setAreaBriefingTarget);
  const topEvents = useIntelStore((s) => s.events);

  const [data, setData] = useState<RegionResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  // AI 요약은 사용자가 요청할 때만 만든다(지역을 누를 때마다 1분 기다리지 않게)
  const [sumLoading, setSumLoading] = useState(false);
  const [sumError, setSumError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const sumAbortRef = useRef<AbortController | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const activeLayers = useAppStore((s) => s.activeLayers);
  // 폰에서 타일을 눌러 시트를 닫은 뒤 같은 지역으로 돌아올 길
  const [reopen, setReopen] = useState<{ target: { lat: number; lng: number }; message: string } | null>(null);
  useEffect(() => {
    if (!reopen) return;
    const id = setTimeout(() => setReopen(null), 8000);
    return () => clearTimeout(id);
  }, [reopen]);

  const normalize = (body: RegionResponse): RegionResponse => ({
    ...body,
    events: body.events || [],
    news: body.news || [],
    citations: body.citations || [],
    trend: body.trend || { ships: [], news: [] },
    counts: body.counts || { flights: 0, ships: 0, mil: 0 },
  });
  const regionUrl = (t: { lat: number; lng: number }, withSummary: false | '1' | 'force') =>
    API(`region?lat=${t.lat.toFixed(4)}&lng=${t.lng.toFixed(4)}&radiusKm=${RADIUS_KM}${withSummary ? `&summary=${withSummary}` : ''}`);

  useEffect(() => {
    abortRef.current?.abort();
    sumAbortRef.current?.abort();
    setData(null);
    setError(null);
    setSumLoading(false);
    setSumError(null);
    setMoreOpen(false);
    if (!target) { setLoading(false); return; }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setLoading(true);
    fetch(regionUrl(target, false), { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(`서버 응답 ${res.status}`);
        return res.json();
      })
      .then((body: RegionResponse) => setData(normalize(body)))
      .catch((e) => {
        if (e.name === 'AbortError') return;
        setError(e.message || '불러오지 못했습니다');
      })
      .finally(() => {
        if (abortRef.current === ctrl) setLoading(false);
      });
    return () => ctrl.abort();
  }, [target?.lat, target?.lng, reloadKey]);

  const makeSummary = (force = false) => {
    if (!target) return;
    sumAbortRef.current?.abort();
    const ctrl = new AbortController();
    sumAbortRef.current = ctrl;
    setSumLoading(true);
    setSumError(null);
    fetch(regionUrl(target, force ? 'force' : '1'), { signal: ctrl.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error(res.status === 429 ? '요청이 많습니다. 잠시 후 다시 눌러 주세요' : `서버 응답 ${res.status}`);
        return res.json();
      })
      .then((body: RegionResponse) => {
        // 다시 만들기가 실패하면 이전 요약을 지우지 않는다
        if (body.summary || !force) setData(normalize(body));
        if (!body.summary) setSumError(force ? '새 요약을 만들지 못해 이전 요약을 그대로 둡니다' : '요약을 만들지 못했습니다');
      })
      .catch((e) => {
        if (e.name === 'AbortError') return;
        setSumError(e.message || '요약을 만들지 못했습니다');
      })
      .finally(() => {
        if (sumAbortRef.current === ctrl) setSumLoading(false);
      });
  };
  const cancelSummary = () => { sumAbortRef.current?.abort(); setSumLoading(false); };

  // 지도에 무언가를 보여 준 뒤: 폰은 시트가 지도를 가리므로 닫고 '지역 다시 보기' 알림을 띄운다
  const afterShown = (message: string) => {
    if (!target || window.matchMedia('(min-width: 768px)').matches) return;
    setReopen({ target, message });
    setTarget(null);
  };
  // 타일을 누르면: 그 종류 레이어를 켜되 이 지역 반경 안의 것만 그리고(전 세계 X), 이 지역으로 지도를 옮긴다
  const showOnMap = (layer: string, label: string) => {
    if (!target) return;
    useAppStore.getState().setRegionFocus({ lat: target.lat, lng: target.lng, radiusKm: RADIUS_KM, label: data?.place || undefined });
    flyTo({ lat: target.lat, lng: target.lng, altKm: 900 }, [layer]);
    afterShown(`이 지역 ${label}${objParticle(label)} 지도에 표시했습니다`);
  };

  useEffect(() => {
    if (!sumLoading) return;
    setElapsed(0);
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [sumLoading]);

  // 열릴 때 닫기 버튼에 포커스, Esc 로 닫기
  useEffect(() => {
    if (!target) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        const t = e.target as HTMLElement | null;
        if (t && t.tagName === 'INPUT') return;
        setTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [!!target, setTarget]);

  // 서버 응답 전에도 바로 보여줄 수 있는 것: 이미 받은 사건 목록 중 반경 안에 있는 것
  const localEvents = useMemo(() => {
    if (!target) return [];
    return topEvents.filter((e) => distanceKm(target.lat, target.lng, e.lat, e.lng) <= RADIUS_KM);
  }, [target, topEvents]);

  if (!target) {
    if (!reopen) return null;
    return (
      <div role="status" className="md:hidden fixed left-3 right-3 bottom-24 z-50 flex items-center gap-2 px-3 py-2.5 rounded-xl
        bg-zinc-900/95 backdrop-blur-xl border border-white/15 shadow-2xl text-[12.5px] text-zinc-100">
        <Eye size={14} aria-hidden="true" className="text-zinc-300 shrink-0" />
        <span className="flex-1 min-w-0 truncate">{reopen.message}</span>
        <button
          type="button"
          onClick={() => { setTarget(reopen.target); setReopen(null); }}
          className="shrink-0 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-zinc-50 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          지역 다시 보기
        </button>
        <button type="button" aria-label="알림 닫기" onClick={() => setReopen(null)} className="shrink-0 p-1 text-zinc-400 hover:text-zinc-100">
          <X size={14} aria-hidden="true" />
        </button>
      </div>
    );
  }

  const cancel = () => { abortRef.current?.abort(); setLoading(false); setError('취소했습니다'); };
  const events = data ? data.events : localEvents;
  const coordText = `${Math.abs(target.lat).toFixed(2)}°${target.lat >= 0 ? 'N' : 'S'}, ${Math.abs(target.lng).toFixed(2)}°${target.lng >= 0 ? 'E' : 'W'}`;
  const spikes = data?.news.filter((n) => n.count2h > 0) ?? [];

  return (
    <aside
      aria-label="지역 상황"
      className="fixed z-50 flex flex-col bg-zinc-900 md:bg-zinc-900/95 backdrop-blur-xl border border-white/10 shadow-2xl
        inset-x-2 bottom-2 max-h-[70vh] rounded-2xl
        md:inset-x-auto md:bottom-auto md:top-[84px] md:right-4 md:w-[360px] md:max-h-[calc(100vh-7rem)] md:rounded-xl"
    >
      {/* 머리 */}
      <div className="flex items-start gap-2 px-4 pt-3 pb-2 border-b border-white/10">
        <MapPin size={15} aria-hidden="true" className="mt-0.5 text-zinc-400 shrink-0" />
        <div className="flex-1 min-w-0">
          <h2 className="text-[14px] font-semibold text-zinc-50 truncate">
            {data?.place || (loading ? '이 지역' : '고른 지점')}
          </h2>
          <p className="text-[11px] text-zinc-500">{coordText} · 반경 {RADIUS_KM}km</p>
        </div>
        <button
          ref={closeRef}
          type="button"
          onClick={() => setTarget(null)}
          aria-label="지역 상황 닫기 (Esc)"
          className="p-1 rounded-md text-zinc-400 hover:text-zinc-50 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
        {/* 요약 */}
        <section aria-label="요약">
          {loading && (
            <div className="flex items-center gap-2 text-[12.5px] text-zinc-300" aria-live="polite">
              <Spinner />
              <span>이 지역 정보를 불러오는 중…</span>
              <button type="button" onClick={cancel} className="ml-auto text-[11.5px] underline text-zinc-400 hover:text-zinc-100">취소</button>
            </div>
          )}
          {error && !loading && (
            <div role="alert" className="text-[12.5px] text-zinc-300">
              지역 정보를 불러오지 못했습니다. ({error})
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="ml-2 inline-flex items-center gap-1 underline text-zinc-100"
              >
                <RefreshCw size={11} aria-hidden="true" /> 다시 시도
              </button>
            </div>
          )}
          {data && data.summary && (
            <>
              <CitedText text={data.summary} citations={data.citations} />
              <div className="mt-1 flex items-center gap-2 text-[11px] text-zinc-500" aria-live="polite">
                {sumLoading ? (
                  <><Spinner /><span>새 요약을 만드는 중… {elapsed}초 경과</span>
                    <button type="button" onClick={cancelSummary} className="underline hover:text-zinc-200">취소</button></>
                ) : (
                  <>
                    <span>AI 요약 · {data.summaryAt ? timeAgo(data.summaryAt) : '방금'} 작성</span>
                    <button type="button" onClick={() => makeSummary(true)} className="inline-flex items-center gap-0.5 underline hover:text-zinc-200">
                      <RefreshCw size={10} aria-hidden="true" /> 다시 만들기
                    </button>
                  </>
                )}
              </div>
              {sumError && !sumLoading && <p role="alert" className="mt-0.5 text-[11px] text-zinc-400">{sumError}</p>}
            </>
          )}
          {data && !data.summary && sumLoading && (
            <div className="flex items-center gap-2 text-[12.5px] text-zinc-300" aria-live="polite">
              <Spinner />
              <span>AI 요약을 만드는 중… {elapsed}초 경과 · 최대 1분</span>
              <button type="button" onClick={cancelSummary} className="ml-auto text-[11.5px] underline text-zinc-400 hover:text-zinc-100">취소</button>
            </div>
          )}
          {data && !data.summary && !sumLoading && (
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => makeSummary()}
                className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/15
                  text-[12.5px] text-zinc-100 text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
              >
                <Sparkles size={14} aria-hidden="true" className="text-zinc-300 shrink-0" />
                <span className="flex-1">{sumError ? 'AI 요약 다시 만들기' : 'AI 요약 만들기'}</span>
                <span className="text-[11px] text-zinc-500 shrink-0">1분 이내</span>
              </button>
              {sumError
                ? <p role="alert" className="text-[11.5px] text-zinc-400">{sumError}. 아래 정보는 그대로 보실 수 있습니다.</p>
                : <p className="text-[11px] text-zinc-500">지금 관측·사건·보도를 세 문장으로 정리합니다.</p>}
            </div>
          )}
        </section>

        {/* 날씨 + 숫자 */}
        {data && (
          <section aria-label="지금 이 지역" className="space-y-2">
            {data.weather && (
              <p className="flex items-center gap-3 text-[12px] text-zinc-300">
                <span className="inline-flex items-center gap-1"><Thermometer size={12} aria-hidden="true" className="text-zinc-500" />{Math.round(data.weather.temp)}°C {weatherText(data.weather.weather_code)}</span>
                <span className="inline-flex items-center gap-1"><Wind size={12} aria-hidden="true" className="text-zinc-500" />바람 {Math.round(data.weather.wind)}km/h</span>
              </p>
            )}
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { icon: Plane, label: '항공기', unit: '대', v: data.counts.flights, layer: 'flights' },
                { icon: Ship, label: '선박', unit: '척', v: data.counts.ships, layer: 'ships' },
                { icon: ShieldAlert, label: '군용기', unit: '대', v: data.counts.mil, layer: 'mil' },
              ].map(({ icon: Icon, label, unit, v, layer }) => {
                const n = v ?? 0;
                const on = activeLayers.includes(layer);
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={n === 0}
                    aria-pressed={on}
                    onClick={() => showOnMap(layer, label)}
                    aria-label={n === 0 ? `${label} 없음` : `${label} ${n.toLocaleString()}${unit} — 지도에 표시${on ? '(표시 중)' : ''}`}
                    className={`rounded-lg border px-2 py-1.5 text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                      disabled:opacity-50 disabled:cursor-default
                      ${on ? 'bg-white/[0.10] border-white/30' : 'bg-white/[0.04] border-white/10 enabled:hover:bg-white/[0.09]'}`}
                  >
                    <p className="flex items-center gap-1 text-[10.5px] text-zinc-500"><Icon size={11} aria-hidden="true" />{label}</p>
                    <p className="text-[15px] font-semibold text-zinc-50 tabular-nums">{n.toLocaleString()}</p>
                    {n > 0 && (
                      <p className={`flex items-center gap-0.5 text-[10px] ${on ? 'text-zinc-200' : 'text-zinc-500'}`}>
                        <Eye size={10} aria-hidden="true" />{on ? '지도에 표시 중' : '지도에서 보기'}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {/* 근처 사건 — 서버 응답 전에는 이미 받은 목록에서 */}
        <section aria-label="근처 사건">
          <h3 className="text-[11.5px] font-medium text-zinc-400 mb-1.5">근처 사건 {events.length > 0 && `${events.length}건`}</h3>
          {events.length === 0
            ? <p className="text-[12px] text-zinc-500">{loading ? '찾는 중…' : '반경 안에 눈에 띄는 사건이 없습니다.'}</p>
            : <ul className="space-y-1">{events.slice(0, 6).map((ev) => <EventRow key={ev.id} ev={ev} onShown={afterShown} />)}</ul>}
        </section>

        {/* 생중계 */}
        <NearbyCctvButtons lat={target.lat} lng={target.lng} onShown={afterShown} />
        <SatCompareButton target={{ lat: target.lat, lng: target.lng, label: data?.place || '고른 지점' }} />

        {/* 더 자세히 — 보도 급증, 추세 */}
        {data && (spikes.length > 0 || data.trend.ships.length >= 2 || data.trend.news.length >= 2) && (
          <section>
            <button
              type="button"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
              className="text-[11.5px] text-zinc-400 hover:text-zinc-100"
            >
              <span className="inline-flex items-center gap-0.5">{moreOpen ? '접기' : '자세히 (보도 급증 · 최근 추세)'}<ChevronDown size={11} aria-hidden="true" className={moreOpen ? 'rotate-180' : ''} /></span>
            </button>
            {moreOpen && (
              <div className="mt-2 space-y-3">
                {spikes.length > 0 && (
                  <div>
                    <h3 className="text-[11.5px] font-medium text-zinc-400 mb-1">보도가 갑자기 늘어난 곳</h3>
                    <ul className="space-y-1.5">
                      {spikes.slice(0, 4).map((n, i) => (
                        <li key={i} className="text-[12px] text-zinc-300">
                          <span className="text-zinc-100">{n.place}</span>
                          <span className="text-zinc-500"> · 2시간 {n.count2h}건 (평소의 {n.ratio.toFixed(1)}배)</span>
                          {n.topic && <p className="text-[11.5px] text-zinc-300">{n.topic}</p>}
                          <div className="flex flex-wrap gap-x-2">
                            {n.topUrls.slice(0, 3).map((u) => (
                              <a key={u} href={u} target="_blank" rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-[11px] text-zinc-400 hover:text-zinc-100 hover:underline">
                                {hostOf(u)}<ExternalLink size={9} aria-hidden="true" />
                              </a>
                            ))}
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {(data.trend.ships.length >= 2 || data.trend.news.length >= 2) && (
                  <div className="space-y-1">
                    <h3 className="text-[11.5px] font-medium text-zinc-400">최근 추세</h3>
                    <Sparkline points={data.trend.ships} label="선박" color="#a1a1aa" />
                    <Sparkline points={data.trend.news} label="보도" color="#ff9f0a" />
                  </div>
                )}
              </div>
            )}
          </section>
        )}
      </div>
      <p className="px-4 py-2 border-t border-white/10 text-[10.5px] text-zinc-500">
        지도의 다른 곳을 누르면 그 지역으로 바뀝니다<span className="hidden md:inline"> · Esc 로 닫기</span>
      </p>
    </aside>
  );
}
