import { memo } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useShallow } from 'zustand/react/shallow';

const SOURCES = [
  // 원천 이름 — 모두 서버 api/feeds/* 경유 (시각은 서버가 원천에서 받아 온 시각)
  { key: 'satellites', label: 'SATNOGS' },
  { key: 'flights', label: 'OPENSKY' },
  { key: 'ships', label: 'AIS' },
  { key: 'earthquakes', label: 'USGS' },
];

/** 네트워크/데이터소스 연결 상태 + 마지막 갱신 시간 */
export default memo(function NetworkStatus() {
  const lastUpdated = useAppStore(useShallow((s) => s.lastUpdated));
  const activeLayers = useAppStore(useShallow((s) => s.activeLayers));
  const dataCounts = useAppStore(useShallow((s) => s.dataCounts));

  function timeAgo(ts: number): string {
    const diff = Math.floor((Date.now() - ts) / 1000);
    if (diff < 60) return '방금';
        if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
    return `${Math.floor(diff / 3600)}시간 전`;
  }

  return (
    <div className="pointer-events-none" style={{ contain: 'layout style paint' }}>
      <div className="bg-zinc-900/60 backdrop-blur-sm border border-zinc-700/30 rounded px-3 py-2 font-mono">
        <div className="text-zinc-500 text-[9px] tracking-widest mb-1">NETWORK STATUS</div>
        {SOURCES.map((src) => {
          const active = activeLayers.includes(src.key);
          const ts = lastUpdated[src.key];
          const count = dataCounts[src.key] || 0;
          return (
            <div key={src.key} className="flex items-center gap-1.5 text-[10px] py-0.5">
              <div className={`w-1.5 h-1.5 rounded-full ${
                active ? (ts ? 'bg-emerald-400' : 'bg-yellow-400') : 'bg-zinc-600'
              }`} />
              <span className="text-zinc-500 w-16">{src.label}</span>
              <span className={`flex-1 text-right ${active ? 'text-emerald-400' : 'text-zinc-600'}`}>
                {active ? (ts ? timeAgo(ts) : 'SYNC...') : 'OFF'}
              </span>
              {active && count > 0 && (
                <span className="text-zinc-600 w-10 text-right">{count}</span>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
})
