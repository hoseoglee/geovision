import { useMemo, useSyncExternalStore, type KeyboardEvent } from 'react';
import {
  Activity, CloudLightning, WifiOff, Satellite, Newspaper, Plane, Video, ChevronRight, ExternalLink,
  Merge, Bomb, Ban, Zap, Biohazard, Wheat, Network, Waves, BellRing, TrendingDown,
  MessageSquareWarning, CloudAlert, AudioWaveform,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { getAllCCTVs, subscribeAllCCTVs, setSelectedCCTV, type CCTVData } from '@/providers/CCTVProvider';
import { flyTo, type EventKind, type Severity, type IntelEvent } from '@/store/useIntelStore';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/publicI18n';
import { camName } from '@/i18n/camNames';

export const KIND_META: Record<EventKind, { icon: LucideIcon; label: string }> = {
  quake: { icon: Activity, label: '지진' },
  disaster: { icon: CloudLightning, label: '재난' },
  outage: { icon: WifiOff, label: '인터넷 끊김' },
  gpsjam: { icon: Satellite, label: 'GPS 교란' },
  news: { icon: Newspaper, label: '보도 급증' },
  emergency: { icon: Plane, label: '항공기 비상' },
  chokepoint: { icon: Merge, label: '해협 통항' },
  conflict: { icon: Bomb, label: '분쟁' },
  airspace: { icon: Ban, label: '공역 제한' },
  grid: { icon: Zap, label: '전력망' },
  outbreak: { icon: Biohazard, label: '감염병' },
  food: { icon: Wheat, label: '식량 위기' },
  bgp: { icon: Network, label: '인터넷 경로' },
  tsunami: { icon: Waves, label: '쓰나미' },
  airraid: { icon: BellRing, label: '공습경보' },
  fx: { icon: TrendingDown, label: '통화 약세' },
  kralert: { icon: MessageSquareWarning, label: '재난문자' },
  krwarn: { icon: CloudAlert, label: '기상특보' },
  krquake: { icon: AudioWaveform, label: '국내 지진' },
};

export const SEVERITY_META: Record<Severity, { bar: string; text: string; label: string }> = {
  critical: { bar: 'bg-[#ff453a]', text: 'text-[#ff453a]', label: '심각' },
  warning: { bar: 'bg-[#ff9f0a]', text: 'text-[#ff9f0a]', label: '주의' },
  info: { bar: 'bg-zinc-500', text: 'text-zinc-400', label: '참고' },
};

export function KindIcon({ kind, className = '' }: { kind: EventKind; className?: string }) {
  const Icon = KIND_META[kind]?.icon ?? Activity;
  return <Icon size={14} strokeWidth={1.75} aria-hidden="true" className={className} />;
}

export function timeAgo(ts: number | null | undefined): string {
  if (!ts) return '';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}

/** 상태형 사건 중 자료가 늦게 나오는 종류 — 날짜 옆에 이유를 붙여 "오래된 정보"로 오해하지 않게 */
const DATA_LAG_NOTE: Partial<Record<EventKind, string>> = {
  chokepoint: 'IMF 주간 집계',
  food: 'FEWS NET 분석',
};
const STALE_MS = 3 * 86_400_000;

/** 진행 중인데 자료가 3일 이상 묵었으면 "11월 29일 자료(IMF 주간 집계)", 아니면 null */
export function staleDataLabel(ev: Pick<IntelEvent, 'kind' | 'time' | 'ongoing'>): string | null {
  if (!ev.ongoing || !ev.time || Date.now() - ev.time < STALE_MS) return null;
  const d = new Date(ev.time);
  const note = DATA_LAG_NOTE[ev.kind];
  return `${d.getMonth() + 1}월 ${d.getDate()}일 자료${note ? `(${note})` : ''}`;
}

export function clock(ts: number | null | undefined): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** div/li 를 버튼처럼: Enter·Space 로도 실행 */
export function onActivate(fn: () => void) {
  return (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fn();
    }
  };
}

export function Spinner({ className = '' }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-block w-3 h-3 rounded-full border-2 border-zinc-600 border-t-zinc-200 animate-spin ${className}`}
    />
  );
}

/** 작은 추세선 — 점이 2개 미만이면 그리지 않는다 */
export function Sparkline({ points, label, color = '#a1a1aa' }: { points: { t: number; v: number }[]; label: string; color?: string }) {
  if (!points || points.length < 2) return null;
  const w = 120, h = 28;
  const vs = points.map((p) => p.v);
  const min = Math.min(...vs), max = Math.max(...vs);
  const span = max - min || 1;
  const t0 = points[0].t, t1 = points[points.length - 1].t, ts = t1 - t0 || 1;
  const d = points
    .map((p, i) => `${i ? 'L' : 'M'}${(((p.t - t0) / ts) * w).toFixed(1)},${(h - 2 - ((p.v - min) / span) * (h - 4)).toFixed(1)}`)
    .join(' ');
  const last = vs[vs.length - 1];
  return (
    <div className="flex items-center gap-2">
      <span className="text-[11px] text-zinc-400 w-10 shrink-0">{label}</span>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${label} 추세, 최근 값 ${last}`}>
        <path d={d} fill="none" stroke={color} strokeWidth={1.5} />
      </svg>
      <span className="text-[11px] text-zinc-300 tabular-nums">{last.toLocaleString()}</span>
    </div>
  );
}

export function SourceLinks({ sources }: { sources: IntelEvent['sources'] }) {
  if (!sources?.length) return null;
  return (
    <div className="flex flex-wrap gap-x-2 gap-y-0.5">
      {sources.map((s, i) => (
        <a
          key={i}
          href={s.url}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
          className="inline-flex items-center gap-0.5 text-[11px] text-zinc-400 hover:text-zinc-100 underline-offset-2 hover:underline"
        >
          {s.name}
          <ExternalLink size={10} aria-hidden="true" />
        </a>
      ))}
    </div>
  );
}

/** 근처(기본 200km) 재생 가능한 CCTV 최대 3개 — applyYtStatus 로 죽은 스트림은 이미 빠진 목록을 쓴다 */
export function useNearbyCctvs(lat: number | undefined, lng: number | undefined, maxKm = 200, limit = 3) {
  const all = useSyncExternalStore(subscribeAllCCTVs, getAllCCTVs, getAllCCTVs);
  return useMemo(() => {
    if (lat == null || lng == null) return [] as (CCTVData & { km: number })[];
    return all
      .filter((c) => c.embedUrl || c.hlsUrl) // HLS 실시간(국내 ITS·미국 주 교통국)도 생중계
      .map((c) => ({ ...c, km: distanceKm(lat, lng, c.lat, c.lng) }))
      .filter((c) => c.km <= maxKm)
      .sort((a, b) => a.km - b.km)
      .slice(0, limit);
  }, [all, lat, lng, maxKm, limit]);
}

/** 카메라 이름의 이모지·장식 기호를 걷어내고, 비면 도시 이름으로 */
export function cleanName(c: CCTVData) {
  const n = camName(c).replace(/[\p{Extended_Pictographic}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/gu, '')
    // 이름 뒤 주소 꼬리(［杉並区大宮2-26］)·관리 번호(st250523)는 빼고 장소 이름만(2026-12-18)
    .replace(/［[^］]*\d[^］]*］/g, '').replace(/\s+st\d{6}\b/gi, '')
    .replace(/\s+/g, ' ').trim();
  return n || c.city || t('생중계');
}

export function NearbyCctvButtons({ lat, lng, onShown }: { lat?: number; lng?: number; onShown?: (message: string) => void }) {
  const cams = useNearbyCctvs(lat, lng);
  if (cams.length === 0) return null;
  return (
    <div className="space-y-1">
      {cams.map((c) => (
        <button
          key={c.id}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            // 영상만 열지 말고 지도도 카메라 위치로 옮겨 고리로 짚는다
            flyTo({ lat: c.lat, lng: c.lng, altKm: 6 });
            useAppStore.getState().setMapFocus({ id: `cctv:${c.id}`, lat: c.lat, lng: c.lng, label: cleanName(c) });
            setSelectedCCTV(c);
            onShown?.('카메라 위치를 지도에 표시했습니다');
          }}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label={`근처 생중계 보기: ${cleanName(c)}, ${Math.round(c.km)}킬로미터`}
          className="w-full flex items-center gap-2 px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-white/10
            text-[11px] text-zinc-200 text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          <Video size={12} aria-hidden="true" className="text-[#34d399] shrink-0" />
          <span className="truncate flex-1">근처 생중계 보기 · {cleanName(c)}</span>
          <span className="text-zinc-500 tabular-nums shrink-0">{Math.round(c.km)}km</span>
          <ChevronRight size={12} aria-hidden="true" className="text-zinc-500 shrink-0" />
        </button>
      ))}
    </div>
  );
}
