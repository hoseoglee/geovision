import { useEffect, useMemo, useRef, useState, useCallback, type PointerEvent as RPointerEvent } from 'react';
import { Satellite, X, RefreshCw, Columns2, SplitSquareHorizontal, MapPin, ChevronDown, ImageOff, CloudOff, TriangleAlert } from 'lucide-react';
import { useSatCompareStore, kmForKind } from '@/store/useSatCompareStore';
import { API, flyTo } from '@/store/useIntelStore';
import { Spinner } from './intel/common';

interface SideInfo {
  date: string;
  layer: string;
  sensor: string;
  resM: number;
  group: 'hls' | 'daily';
  coverage: number;
  cloud: number;
  score: number;
  /** 서버 기준(구름 25% 이하·촬영 범위 90% 이상)을 넘은 날인지 — 없으면 가장 나은 날로 대체된 것 */
  clear?: boolean;
  path: string;
}

// 서버 imagery.mjs 의 CLEAR_* 와 같은 값 — 사진 위 경고를 같은 기준으로 단다
const CLEAR_MAX_CLOUD = 0.25;
const CLEAR_MIN_COVERAGE = 0.9;
function shotWarnings(side: SideInfo): string[] {
  const w: string[] = [];
  if (side.cloud > CLEAR_MAX_CLOUD) w.push(`맑은 사진 없음 — 구름 ${Math.round(side.cloud * 100)}%`);
  if (side.coverage < CLEAR_MIN_COVERAGE) w.push(`일부만 촬영됨 — 촬영 범위 ${Math.round(side.coverage * 100)}%`);
  return w;
}
interface CompareResponse {
  ok: boolean;
  km: number;
  requested: { before: string; afterFrom: string; today: string };
  before: SideInfo | null;
  after: SideInfo | null;
  error?: string;
}

const DAY = 86400_000;
const PERIODS = [7, 30, 90] as const;
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);

function daysAgo(date: string): string {
  const d = Math.round((Date.now() - Date.parse(`${date}T12:00:00Z`)) / DAY);
  if (d <= 0) return '오늘';
  if (d === 1) return '어제';
  return `${d}일 전`;
}

/** 한 장의 사진 + 상태(불러오는 중/실패) */
function Shot({ side, alt, className = '', warnAlign = 'left' }: { side: SideInfo; alt: string; className?: string; warnAlign?: 'left' | 'right' }) {
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  useEffect(() => setState('loading'), [side.path]);
  const warns = shotWarnings(side);
  return (
    <div className={`relative aspect-square bg-zinc-950 overflow-hidden ${className}`}>
      {state === 'loading' && <div className="absolute inset-0 animate-pulse bg-white/[0.04]" aria-hidden="true" />}
      {state === 'error' ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-[11.5px] text-zinc-400 p-3 text-center">
          <ImageOff size={18} aria-hidden="true" />
          영상을 받지 못했습니다
        </div>
      ) : (
        <img
          src={API(side.path)}
          alt={alt}
          draggable={false}
          onLoad={() => setState('ok')}
          onError={() => setState('error')}
          className="absolute inset-0 w-full h-full object-cover select-none"
        />
      )}
      {/* 캡션만으로는 구름 사진을 정상 비교로 오인하기 쉬워 사진 위에 직접 표시 */}
      {state !== 'error' && warns.length > 0 && (
        <div className={`absolute bottom-1.5 ${warnAlign === 'right' ? 'right-1.5 items-end' : 'left-1.5 items-start'} flex flex-col gap-0.5 pointer-events-none`}>
          {warns.map((t) => (
            <span key={t} className="inline-flex items-center gap-1 px-1.5 py-px rounded bg-black/75 text-[10.5px] text-[#ff9f0a]">
              <TriangleAlert size={11} aria-hidden="true" />{t}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function Caption({ label, side }: { label: string; side: SideInfo | null }) {
  if (!side) return <p className="text-[11px] text-zinc-500">{label} · 영상 없음</p>;
  return (
    <p className="text-[11px] leading-snug text-zinc-400">
      <span className="text-zinc-100 font-medium">{label} · {side.date}</span>{' '}
      <span>({daysAgo(side.date)})</span>
      <br />
      {side.sensor} {side.resM}m ·{' '}
      <span className={side.cloud > CLEAR_MAX_CLOUD ? 'text-[#ff9f0a]' : ''}>구름 약 {Math.round(side.cloud * 100)}%</span>
      {side.coverage < 0.95 && ` · 촬영 범위 ${Math.round(side.coverage * 100)}%`}
    </p>
  );
}

function EmptySide({ label }: { label: string }) {
  return (
    <div className="aspect-square rounded-md border border-dashed border-white/15 flex flex-col items-center justify-center gap-1.5 p-3 text-center">
      <CloudOff size={18} aria-hidden="true" className="text-zinc-500" />
      <p className="text-[12px] text-zinc-300">{label}: 이 기간에 구름 없는 영상이 없습니다</p>
      <p className="text-[11px] text-zinc-500">다른 기간을 골라 보세요</p>
    </div>
  );
}

/** 밀어서 비교 — 오른쪽이 최근, 경계선 왼쪽이 이전 */
function SliderCompare({ before, after }: { before: SideInfo; after: SideInfo }) {
  const [pos, setPos] = useState(50);
  const boxRef = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const move = (clientX: number) => {
    const r = boxRef.current?.getBoundingClientRect();
    if (!r) return;
    setPos(Math.min(100, Math.max(0, ((clientX - r.left) / r.width) * 100)));
  };
  const down = (e: RPointerEvent) => { dragging.current = true; (e.target as Element).setPointerCapture?.(e.pointerId); move(e.clientX); };
  const onMove = (e: RPointerEvent) => { if (dragging.current) move(e.clientX); };
  const up = () => { dragging.current = false; };
  return (
    <div className="space-y-1.5">
      <div
        ref={boxRef}
        onPointerDown={down}
        onPointerMove={onMove}
        onPointerUp={up}
        onPointerCancel={up}
        className="relative rounded-md overflow-hidden cursor-ew-resize touch-none select-none mx-auto max-w-[min(100%,52vh)]"
      >
        <Shot side={after} alt={`최근 위성사진 ${after.date}`} warnAlign="right" />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}>
          <Shot side={before} alt={`이전 위성사진 ${before.date}`} />
        </div>
        <div className="absolute inset-y-0 w-0.5 bg-white/90 pointer-events-none" style={{ left: `${pos}%` }} aria-hidden="true">
          <span className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-zinc-900/90 border border-white/70 flex items-center justify-center">
            <SplitSquareHorizontal size={13} className="text-zinc-100" />
          </span>
        </div>
        <span className="absolute top-1.5 left-1.5 px-1.5 py-px rounded bg-black/70 text-[10.5px] text-zinc-100 pointer-events-none">이전 {before.date}</span>
        <span className="absolute top-1.5 right-1.5 px-1.5 py-px rounded bg-black/70 text-[10.5px] text-zinc-100 pointer-events-none">최근 {after.date}</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(pos)}
        onChange={(e) => setPos(Number(e.target.value))}
        aria-label="경계선 위치 — 왼쪽은 이전, 오른쪽은 최근 사진"
        className="w-full h-1 appearance-none rounded-full bg-white/15 accent-zinc-200 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
      />
    </div>
  );
}

export default function SatCompareViewer() {
  const target = useSatCompareStore((s) => s.target);
  const close = useSatCompareStore((s) => s.close);
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>(7);
  const [mode, setMode] = useState<'side' | 'slider'>('side');
  const [data, setData] = useState<CompareResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  // 새 대상이면 기간을 기본(7일)으로
  useEffect(() => { setPeriod(7); setMoreOpen(false); }, [target]);

  const km = target ? (target.km ?? kmForKind(target.kind)) : 30;
  // 기준 시각은 창을 연 순간 한 번만 정한다(렌더마다 Date.now() 를 쓰면 요청이 끝없이 다시 나간다)
  const base = useMemo(() => (target?.eventTime && target.eventTime < Date.now() ? target.eventTime : Date.now()), [target]);

  useEffect(() => {
    if (!target) return;
    const ctrl = new AbortController();
    setLoading(true); setError(null); setData(null);
    const q = new URLSearchParams({
      lat: target.lat.toFixed(4), lng: target.lng.toFixed(4), km: String(km),
      before: ymd(base - period * DAY),
    });
    if (target.eventTime) q.set('event', ymd(base));
    fetch(API(`imagery/compare?${q}`), { signal: ctrl.signal })
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
        setData(j);
      })
      .catch((e) => { if (e.name !== 'AbortError') setError(e.message); })
      .finally(() => { if (!ctrl.signal.aborted) setLoading(false); });
    return () => ctrl.abort();
  }, [target, period, km, base, reloadKey]);

  useEffect(() => {
    if (!loading) return;
    setElapsed(0);
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [loading]);

  // 열릴 때 닫기 버튼에 포커스, Esc 로 닫기(닫으면 연 버튼으로 포커스 복귀 — store.close)
  useEffect(() => {
    if (!target) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, close]);

  const showOnMap = useCallback(() => {
    if (target) flyTo({ lat: target.lat, lng: target.lng, altKm: Math.max(60, km * 3) });
  }, [target, km]);

  if (!target) return null;

  const coordText = `${Math.abs(target.lat).toFixed(2)}°${target.lat >= 0 ? 'N' : 'S'}, ${Math.abs(target.lng).toFixed(2)}°${target.lng >= 0 ? 'E' : 'W'}`;
  const b = data?.before ?? null;
  const a = data?.after ?? null;
  const sameDay = b && a && b.date === a.date;
  const mixedRes = b && a && b.resM !== a.resM;
  const usedDaily = (b?.group === 'daily') || (a?.group === 'daily');

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-labelledby="sat-compare-title"
      className="fixed z-[60] flex flex-col bg-zinc-900/90 backdrop-blur-md border border-white/10 shadow-2xl
        inset-x-2 bottom-2 max-h-[85vh] rounded-2xl
        md:inset-x-auto md:bottom-auto md:top-[84px] md:right-[392px] md:w-[560px] md:max-h-[calc(100vh-7rem)] md:rounded-xl"
    >
      {/* 머리 */}
      <div className="flex items-start gap-2 px-4 pt-3 pb-2 border-b border-white/10">
        <Satellite size={15} aria-hidden="true" className="mt-0.5 text-zinc-400 shrink-0" />
        <div className="flex-1 min-w-0">
          <h2 id="sat-compare-title" className="text-[14px] font-semibold text-zinc-50">위성사진 전후 비교</h2>
          <p className="text-[11.5px] text-zinc-400 truncate" title={target.label}>{target.label}</p>
          <p className="text-[11px] text-zinc-500">{coordText} · 가로세로 {km}km</p>
        </div>
        <button
          ref={closeRef}
          type="button"
          onClick={close}
          aria-label="위성사진 비교 닫기 (Esc)"
          className="p-1 rounded-md text-zinc-400 hover:text-zinc-50 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      {/* 조작: 기간 · 보기 방식 */}
      <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-white/10">
        <span className="text-[11px] text-zinc-500">이전 사진:</span>
        <div role="radiogroup" aria-label="이전 사진 시점 — 이 날짜보다 앞에서 가장 맑은 날" className="inline-flex rounded-lg border border-white/15 overflow-hidden">
          {PERIODS.map((p) => (
            <button
              key={p}
              type="button"
              role="radio"
              aria-checked={period === p}
              onClick={() => setPeriod(p)}
              title="이 날짜보다 앞에서 가장 맑은 날을 고릅니다"
              className={`px-2.5 py-1 text-[11.5px] focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-zinc-300
                ${period === p ? 'bg-white/15 text-zinc-50' : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5'}`}
            >
              {p}일+ 전
            </button>
          ))}
        </div>
        <span className="text-[11px] text-zinc-500">{target.eventTime ? '사건 기준' : '오늘 기준'}</span>
        <div role="radiogroup" aria-label="보기 방식" className="ml-auto inline-flex rounded-lg border border-white/15 overflow-hidden">
          {([['side', '나란히', Columns2], ['slider', '밀어서 비교', SplitSquareHorizontal]] as const).map(([m, label, Icon]) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={mode === m}
              onClick={() => setMode(m)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11.5px] focus:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-zinc-300
                ${mode === m ? 'bg-white/15 text-zinc-50' : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/5'}`}
            >
              <Icon size={12} aria-hidden="true" />{label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3" aria-busy={loading}>
        {loading && (
          <div aria-live="polite" className="space-y-2">
            <p className="flex items-center gap-2 text-[12.5px] text-zinc-300">
              <Spinner />
              구름이 가장 적은 날을 찾는 중… ({elapsed}초)
            </p>
            <p className="text-[11px] text-zinc-500">위성이 며칠에 한 번 지나가서, 여러 날짜를 확인하고 있습니다. 처음엔 20초쯤 걸릴 수 있습니다.</p>
            <div className="grid grid-cols-2 gap-2" aria-hidden="true">
              <div className="aspect-square rounded-md bg-white/[0.04] animate-pulse" />
              <div className="aspect-square rounded-md bg-white/[0.04] animate-pulse" />
            </div>
          </div>
        )}

        {error && !loading && (
          <div role="alert" className="rounded-lg border border-[#ff453a]/30 bg-[#ff453a]/5 px-3 py-2 text-[12.5px] text-zinc-300">
            위성사진을 불러오지 못했습니다. ({error})
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="ml-2 inline-flex items-center gap-1 underline text-zinc-100"
            >
              <RefreshCw size={11} aria-hidden="true" /> 다시 시도
            </button>
          </div>
        )}

        {data && !loading && !b && !a && (
          <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-4 text-center">
            <CloudOff size={20} aria-hidden="true" className="mx-auto text-zinc-500 mb-1" />
            <p className="text-[12.5px] text-zinc-200">이 기간에 구름 없는 영상이 없습니다</p>
            <p className="text-[11px] text-zinc-500 mt-0.5">구름이 많거나 위성이 이 지역을 찍지 않았습니다. 30일·90일 전으로 바꿔 보세요.</p>
          </div>
        )}

        {data && !loading && (b || a) && (
          <>
            {mode === 'slider' && b && a ? (
              <SliderCompare before={b} after={a} />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <figure className="space-y-1">
                  {b ? <Shot side={b} alt={`이전 위성사진 ${b.date}`} className="rounded-md" /> : <EmptySide label="이전" />}
                  <figcaption><Caption label="이전" side={b} /></figcaption>
                </figure>
                <figure className="space-y-1">
                  {a ? <Shot side={a} alt={`최근 위성사진 ${a.date}`} className="rounded-md" /> : <EmptySide label="최근" />}
                  <figcaption><Caption label="최근" side={a} /></figcaption>
                </figure>
              </div>
            )}
            {mode === 'slider' && b && a && (
              <div className="grid grid-cols-2 gap-2"><Caption label="이전" side={b} /><Caption label="최근" side={a} /></div>
            )}
            {mode === 'slider' && !(b && a) && (
              <p className="text-[11px] text-zinc-500">한쪽 영상이 없어 나란히 보기로 보여드립니다.</p>
            )}

            {sameDay && <p className="text-[11.5px] text-[#ff9f0a]">두 시점에 같은 날 사진이 골라졌습니다 — 그 사이 맑은 날이 없었습니다.</p>}
            {mixedRes && <p className="text-[11.5px] text-[#ff9f0a]">두 사진의 해상도가 다릅니다({b!.resM}m / {a!.resM}m). 세밀한 차이는 비교하기 어렵습니다.</p>}

            <p className="text-[11.5px] leading-relaxed text-zinc-400">
              구름·연무가 일부를 가릴 수 있고, 검은 부분은 그날 위성이 찍지 않은 범위입니다. {Math.max(b?.resM ?? 30, a?.resM ?? 30)}m 해상도라 건물 하나하나보다 불탄 자리·침수·큰 시설 같은 넓은 변화가 보입니다.
            </p>
            <div>
              <button
                type="button"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((v) => !v)}
                className="inline-flex items-center gap-1 text-[11.5px] text-zinc-300 hover:text-zinc-50 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 rounded"
              >
                좀 더 자세히 <ChevronDown size={12} aria-hidden="true" className={moreOpen ? 'rotate-180' : ''} />
              </button>
              {moreOpen && data && (
                <div className="mt-1.5 text-[11px] leading-relaxed text-zinc-500 space-y-1">
                  <p>
                    이전 사진은 {data.requested.before} 이전, 최근 사진은 {data.requested.afterFrom}~{data.requested.today} 사이에서
                    촬영 범위가 넓고 구름이 적은 날을 자동으로 골랐습니다. 날짜는 세계표준시(UTC) 기준입니다.
                  </p>
                  <p>
                    Sentinel-2·Landsat 은 같은 곳을 2~5일마다 찍습니다. 그 기간에 맑은 날이 없으면 매일 찍지만 흐릿한
                    VIIRS·MODIS(250~375m) 사진으로 대신합니다.
                  </p>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* 발 */}
      <div className="flex items-center gap-2 px-4 py-2 border-t border-white/10">
        <p className="flex-1 min-w-0 text-[10.5px] text-zinc-500 truncate">
          NASA GIBS · HLS(Sentinel-2/Landsat){usedDaily ? ' · VIIRS/MODIS' : ''}
        </p>
        <button
          type="button"
          onClick={showOnMap}
          className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-white/15 text-[11.5px] text-zinc-200 hover:text-zinc-50 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          <MapPin size={12} aria-hidden="true" /> 지도에서 보기
        </button>
      </div>
    </section>
  );
}
