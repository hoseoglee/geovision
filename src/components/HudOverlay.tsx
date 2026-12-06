import { useEffect, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { shallow } from 'zustand/shallow';

/** 팔란티어 스타일 HUD 오버레이 — 코너 브래킷 + 시스템 상태 + 좌표 + 시계 */
export default function HudOverlay() {
  const [time, setTime] = useState(new Date());
  const dataCounts = useAppStore((s) => s.dataCounts, shallow);
  const activeLayers = useAppStore((s) => s.activeLayers, shallow);
  const hudVisible = useAppStore((s) => s.hudVisible);

  useEffect(() => {
    const id = setInterval(() => {
      setTime(new Date());
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const totalEntities = Object.values(dataCounts).reduce((a, b) => a + b, 0);

  if (!hudVisible) return null;

  return (
    <>

      
      {/* 우하단 코너 브래킷 + 시스템 상태 */}
      <div className="fixed bottom-8 right-4 z-30 pointer-events-none text-right">
        <div className="font-mono mb-2">
          <div className="text-zinc-500 text-[10px]">ACTIVE FEEDS</div>
          <div className="text-emerald-400 text-xs">
            {activeLayers.length} / 4 ONLINE
          </div>
          <div className="text-zinc-500 text-[10px] mt-1">TRACKED ENTITIES</div>
          <div className="text-emerald-400 text-sm font-bold">
            {totalEntities.toLocaleString()}
          </div>
        </div>
      </div>

      {/* 상단 우측 시스템 메트릭 바 */}
      <div className="fixed top-8 right-28 z-30 pointer-events-none">
        <div className="flex gap-4 font-mono text-[10px]">
          <StatusIndicator label="SAT" active={activeLayers.includes('satellites')} />
          <StatusIndicator label="ADS-B" active={activeLayers.includes('flights')} />
          <StatusIndicator label="AIS" active={activeLayers.includes('ships')} />
          <StatusIndicator label="SEISMIC" active={activeLayers.includes('earthquakes')} />
          <StatusIndicator label="SYS" active={true} />
        </div>
      </div>
    </>
  );
}

function StatusIndicator({ label, active }: { label: string; active: boolean }) {
  return (
    <div className="flex items-center gap-1">
      <div className={`w-1.5 h-1.5 rounded-full ${active ? 'bg-emerald-400 animate-pulse' : 'bg-red-500'}`} />
      <span className={active ? 'text-emerald-500' : 'text-red-500/60'}>{label}</span>
    </div>
  );
}
