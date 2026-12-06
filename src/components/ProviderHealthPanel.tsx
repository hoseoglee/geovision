import { memo, useEffect, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import {
  useProviderHealthStore,
  PROVIDER_KEYS,
  PROVIDER_LABELS,
  PROVIDER_SHORT,
  PROVIDER_ICONS,
  type ProviderKey,
  type ProviderStatus,
  type ProviderHealth,
} from '@/store/useProviderHealthStore';
import { useShallow } from 'zustand/react/shallow';
import { agoKo } from '@/providers/feedClient';
import { MenuIcon } from './MenuIcon';

const STATUS_COLORS: Record<ProviderStatus, string> = {
  healthy: 'bg-emerald-400',
  degraded: 'bg-yellow-400',
  error: 'bg-red-500',
  simulated: 'bg-purple-400',
  offline: 'bg-zinc-600',
};

const STATUS_TEXT: Record<ProviderStatus, string> = {
  healthy: '정상',
  degraded: '지연',
  error: '실패',
  simulated: '모의',
  offline: '꺼짐',
};

const STATUS_TEXT_COLOR: Record<ProviderStatus, string> = {
  healthy: 'text-emerald-400',
  degraded: 'text-yellow-400',
  error: 'text-red-400',
  simulated: 'text-purple-400',
  offline: 'text-zinc-600',
};

/** 켜져 있는 레이어/오버레이에 해당하는 provider 만 */
function useActiveKeys(): ProviderKey[] {
  const activeLayers = useAppStore(useShallow((s) => s.activeLayers));
  const activeOverlays = useAppStore(useShallow((s) => s.activeOverlays));
  return PROVIDER_KEYS.filter((k) =>
    k === 'adsb'
      ? activeLayers.includes('mil') || activeOverlays.includes('adsb')
      : activeLayers.includes(k) || activeOverlays.includes(k),
  );
}

function useTick(ms: number, enabled = true) {
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const id = setInterval(() => setTick((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [ms, enabled]);
}

/** "출처 · N분 전" — 데이터 자체의 시각(서버가 원천에서 받은 시각) 기준 */
export function freshnessText(h: ProviderHealth): string {
  const src = h.source || '출처 미상';
  return `${src} · ${h.dataUpdatedAt ? agoKo(h.dataUpdatedAt) : '시각 미상'}`;
}

/** 상단 상태 점 — 켜진 레이어만 표시 */
export const ProviderHealthDots = memo(function ProviderHealthDots() {
  const health = useProviderHealthStore((s) => s.health);
  const toggleDetail = useProviderHealthStore((s) => s.toggleDetail);
  const hudVisible = useAppStore((s) => s.hudVisible);
  const keys = useActiveKeys();
  useTick(10000);

  if (!hudVisible || keys.length === 0) return null;

  return (
    <button
      type="button"
      className="fixed top-[52px] right-28 z-30 cursor-pointer"
      onClick={toggleDetail}
      title="레이어별 데이터 출처·갱신 시각 보기"
      aria-label="데이터 출처와 갱신 시각 보기"
    >
      <div className="flex gap-2 font-mono text-[9px]">
        {keys.map((key) => {
          const h = health[key];
          return (
            <div key={key} className="flex flex-col items-center gap-0.5" title={`${PROVIDER_LABELS[key]} — ${freshnessText(h)}`}>
              <div className={`w-2 h-2 rounded-full ${STATUS_COLORS[h.status]}`} />
              <span className={`${STATUS_TEXT_COLOR[h.status]} leading-none`}>{PROVIDER_SHORT[key]}</span>
            </div>
          );
        })}
      </div>
    </button>
  );
});

/** 상세 패널 — 레이어별 상태 · 출처 · 데이터 시각 · 건수 */
export const ProviderHealthDetail = memo(function ProviderHealthDetail() {
  const health = useProviderHealthStore((s) => s.health);
  const detailOpen = useProviderHealthStore((s) => s.detailOpen);
  const toggleDetail = useProviderHealthStore((s) => s.toggleDetail);
  const keys = useActiveKeys();
  useTick(5000, detailOpen);

  useEffect(() => {
    if (!detailOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') toggleDetail(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [detailOpen, toggleDetail]);

  if (!detailOpen) return null;

  return (
    <div className="fixed top-[80px] right-4 z-40 w-[22rem] pointer-events-auto" role="dialog" aria-label="데이터 출처와 갱신 시각">
      <div className="bg-zinc-950/95 backdrop-blur-md border border-zinc-700/50 rounded-lg shadow-xl">
        <div className="flex items-center justify-between px-3 py-2 border-b border-zinc-700/40">
          <div className="text-zinc-300 text-[11px]">데이터 출처 · 갱신 시각</div>
          <button onClick={toggleDetail} className="text-zinc-500 hover:text-zinc-300 text-xs px-1" aria-label="닫기">✕</button>
        </div>
        <div className="px-2 py-1.5 space-y-0.5 max-h-[400px] overflow-y-auto">
          {keys.length === 0 ? (
            <div className="px-2 py-3 text-[11px] text-zinc-500">켜진 레이어가 없습니다. 왼쪽 패널에서 레이어를 켜면 출처와 갱신 시각이 여기에 나옵니다.</div>
          ) : (
            keys.map((key) => <ProviderRow key={key} providerKey={key} health={health[key]} />)
          )}
        </div>
        <div className="px-3 py-1.5 border-t border-zinc-700/40 text-[10px] text-zinc-500">
          시각은 서버가 원천에서 데이터를 받아 온 때입니다. 항공기(OpenSky)는 약 20분, GPS 교란은 하루 단위라 실시간이 아닙니다.
        </div>
      </div>
    </div>
  );
});

function ProviderRow({ providerKey, health }: { providerKey: ProviderKey; health: ProviderHealth }) {
  return (
    <div className="flex items-center gap-2 px-1.5 py-1 rounded hover:bg-zinc-800/50 text-[11px]" title={health.lastError || undefined}>
      <div className={`w-2 h-2 rounded-full flex-shrink-0 ${STATUS_COLORS[health.status]}`} />
      <span className="text-zinc-400"><MenuIcon id={PROVIDER_ICONS[providerKey]} size={12} /></span>
      <span className="text-zinc-200 w-[4.5rem] shrink-0 truncate">{PROVIDER_LABELS[providerKey]}</span>
      <span className={`w-7 ${STATUS_TEXT_COLOR[health.status]}`}>{STATUS_TEXT[health.status]}</span>
      <span className="text-zinc-500 flex-1 min-w-0 truncate">
        {health.status === 'offline' && !health.source ? '불러오는 중…' : freshnessText(health)}
      </span>
      <span className="text-zinc-500 w-10 text-right tabular-nums">
        {health.dataCount > 0 ? health.dataCount.toLocaleString() : '—'}
      </span>
    </div>
  );
}

/**
 * 예전 '시뮬레이션 데이터' 경고 배너. 이제 모든 레이어가 실제 데이터만 쓰므로
 * 시뮬레이션 상태인 provider 가 있을 때만(현재는 없음) 표시된다. App.tsx import 호환용으로 남긴다.
 */
export const SimulatedDataBanner = memo(function SimulatedDataBanner() {
  const health = useProviderHealthStore((s) => s.health);
  const hudVisible = useAppStore((s) => s.hudVisible);
  if (!hudVisible) return null;
  const sim = PROVIDER_KEYS.filter((k) => health[k].isSimulated);
  if (sim.length === 0) return null;
  return (
    <div className="fixed top-7 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
      <div className="bg-purple-900/70 border border-purple-500/50 px-4 py-1 rounded">
        <span className="text-purple-300 text-[11px]">모의 데이터 사용 중: {sim.map((k) => PROVIDER_LABELS[k]).join(', ')}</span>
      </div>
    </div>
  );
});
