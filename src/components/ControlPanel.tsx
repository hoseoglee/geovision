

import { useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useCorrelationStore } from '@/store/useCorrelationStore';
import { useDarkVesselStore } from '@/store/useDarkVesselStore';
import { NewsClusterButton } from './NewsClusterTimelapse';
import { OilPricePanelToggle } from './OilPricePanel';
import LayerSelector from './LayerSelector';
import HeatmapControls from './HeatmapControls';
import FilterControls from './FilterControls';
import LandmarkNav from './LandmarkNav';
import Legend from './Legend';
import OverlaySelector from './OverlaySelector';
import { GeofenceControls } from './GeofencePanel';
import CCTVFilter from './CCTVFilter';
import { MeasurementControls } from './MeasurementPanel';
import AnalyticsDashboard from './AnalyticsDashboard';

function CorrelationStatus() {
  const isRunning = useCorrelationStore((s) => s.isRunning);
  const correlations = useCorrelationStore((s) => s.correlations);
  const startEngine = useCorrelationStore((s) => s.startEngine);
  const stopEngine = useCorrelationStore((s) => s.stopEngine);

  const critCount = correlations.filter((c) => c.severity === 'critical').length;
  const warnCount = correlations.filter((c) => c.severity === 'warning').length;
  const recentCount = correlations.filter((c) => Date.now() - c.timestamp < 300000).length;

  return (
    <div>
      <h3 className="text-zinc-400 text-[10px] font-bold tracking-widest mb-2">CORRELATION ENGINE</h3>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${isRunning ? 'bg-cyan-400 animate-pulse' : 'bg-zinc-600'}`} />
            <span className="text-zinc-400 text-[10px]">{isRunning ? 'ACTIVE' : 'IDLE'}</span>
          </div>
          <button
            onClick={() => isRunning ? stopEngine() : startEngine()}
            className={`text-[9px] font-mono px-2 py-0.5 rounded border transition-colors
              ${isRunning
                ? 'border-red-500/40 text-red-400 hover:bg-red-900/30'
                : 'border-white/15 text-zinc-200 hover:bg-white/10'
              }`}
          >
            {isRunning ? 'STOP' : 'START'}
          </button>
        </div>
        <div className="flex gap-3 text-[9px] text-zinc-500">
          <span>ACTIVE: <span className="text-cyan-400">{recentCount}</span></span>
          <span>CRIT: <span className={critCount > 0 ? 'text-red-400' : 'text-zinc-600'}>{critCount}</span></span>
          <span>WARN: <span className={warnCount > 0 ? 'text-yellow-400' : 'text-zinc-600'}>{warnCount}</span></span>
        </div>
        <p className="text-zinc-600 text-[8px]">5 rules | 10s interval | spatial+temporal</p>
      </div>
    </div>
  );
}

function DarkVesselControls() {
  const enabled = useDarkVesselStore((s) => s.enabled);
  const analyticsVisible = useDarkVesselStore((s) => s.analyticsVisible);
  const darkGaps = useDarkVesselStore((s) => s.darkGaps);
  const passageEvents = useDarkVesselStore((s) => s.passageEvents);
  const toggleEnabled = useDarkVesselStore((s) => s.toggleEnabled);
  const toggleAnalytics = useDarkVesselStore((s) => s.toggleAnalytics);

  const ongoingCount = darkGaps.filter((g) => g.isOngoing).length;
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayPassages = passageEvents.filter((e) => new Date(e.timestamp).toISOString().slice(0, 10) === todayStr).length;

  return (
    <div>
      <h3 className="text-zinc-400 text-[10px] font-bold tracking-widest mb-2">DARK VESSEL & CHOKEPOINTS</h3>
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${enabled ? 'bg-red-400 animate-pulse' : 'bg-zinc-600'}`} />
            <span className="text-zinc-400 text-[10px]">{enabled ? 'MONITORING' : 'OFF'}</span>
          </div>
          <button
            onClick={toggleEnabled}
            className={`text-[9px] font-mono px-2 py-0.5 rounded border transition-colors
              ${enabled
                ? 'border-red-500/40 text-red-400 hover:bg-red-900/30'
                : 'border-zinc-600/40 text-zinc-400 hover:bg-zinc-700/30'
              }`}
          >
            {enabled ? 'DISABLE' : 'ENABLE'}
          </button>
        </div>
        <div className="flex gap-3 text-[9px] text-zinc-500">
          <span>DARK: <span className={ongoingCount > 0 ? 'text-red-400' : 'text-zinc-600'}>{ongoingCount}</span></span>
          <span>PASSAGES: <span className="text-cyan-400">{todayPassages}</span></span>
        </div>
        <button
          onClick={toggleAnalytics}
          className={`w-full text-[9px] font-mono py-1 rounded border transition-colors
            ${analyticsVisible
              ? 'border-cyan-500/50 text-cyan-400 bg-cyan-900/20'
              : 'border-zinc-600/40 text-zinc-400 hover:border-zinc-500/50'
            }`}
        >
          {analyticsVisible ? '▲ HIDE ANALYTICS' : '▼ CHOKEPOINT ANALYTICS'}
        </button>
      </div>
    </div>
  );
}

export default function ControlPanel() {
  const [collapsed, setCollapsed] = useState(() => window.innerWidth < 1100);
  const dataCounts = useAppStore((s) => s.dataCounts);
  const activeLayerCount = useAppStore((s) => s.activeLayers.length);

  return (
    <div className="fixed top-0 left-0 h-full z-50 flex">
      {/* 패널 본체 */}
      <div
        className={`h-full bg-zinc-900/80 backdrop-blur-md border-r border-zinc-700/50
          transition-all duration-300 overflow-hidden flex flex-col
          ${collapsed ? 'w-0 opacity-0' : 'w-72 opacity-100'}`}
      >
        {/* 헤더 */}
        <div className="px-4 py-3 border-b border-zinc-700/50 flex-shrink-0">
          <h2 className="text-zinc-50 text-[15px] font-semibold tracking-wide">
            GeoVision
          </h2>
          <p className="text-zinc-500 text-[11px] mt-0.5">
            Intelligence Control System
          </p>
        </div>

        {/* 컨트롤 영역 */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-5 scrollbar-thin scrollbar-thumb-zinc-700">
          <LayerSelector dataCounts={dataCounts} />
          <div className="border-t border-zinc-700/50" />
          <HeatmapControls />
          <div className="border-t border-zinc-700/50" />
          <FilterControls />
          <div className="border-t border-zinc-700/50" />
          <LandmarkNav />
          <div className="border-t border-zinc-700/50" />
          <OverlaySelector />
          <div className="border-t border-zinc-700/50" />
          <CorrelationStatus />
          <div className="border-t border-zinc-700/50" />
          <GeofenceControls />
          <div className="border-t border-zinc-700/50" />
          <MeasurementControls />
          <div className="border-t border-zinc-700/50" />
          <CCTVFilter />
          <div className="border-t border-zinc-700/50" />
          <AnalyticsDashboard />
          <div className="border-t border-zinc-700/50" />
          <DarkVesselControls />
          <div className="border-t border-zinc-700/50" />
          <div className="space-y-1">
            <p className="text-zinc-500 text-[10px] font-mono uppercase tracking-wider">타임랩스</p>
            <NewsClusterButton />
          </div>
          <div className="border-t border-zinc-700/50" />
          <div className="space-y-1">
            <p className="text-zinc-500 text-[10px] font-mono uppercase tracking-wider">Financial Intel</p>
            <OilPricePanelToggle />
          </div>
          <div className="border-t border-zinc-700/50" />
          <Legend />
        </div>

        <div className="px-4 py-2 border-t border-zinc-700/50 flex-shrink-0">
          <p className="text-zinc-600 text-[10px] font-mono text-center">
            SYS ONLINE
          </p>
        </div>
      </div>

      {/* 토글 버튼 */}
      <button
        onClick={() => setCollapsed((prev) => !prev)}
        className={`self-start mt-3 bg-zinc-900/80 backdrop-blur-md border border-zinc-700/50
          text-zinc-200 hover:text-zinc-50 hover:bg-zinc-800/80
          w-7 h-7 flex items-center justify-center rounded-r
          transition-all duration-200 ${collapsed ? 'ml-0' : ''}`}
        title={collapsed ? '패널 펼치기' : '패널 접기'}
      >
        <span className="text-xs font-mono">
          {collapsed ? '▶' : '◀'}
        </span>
      </button>
      {/* 사이드바가 접혀 있고 켜진 레이어가 없으면 다음 행동을 안내 */}
      {collapsed && activeLayerCount === 0 && (
        <button
          onClick={() => setCollapsed(false)}
          className="self-start mt-3 ml-2 px-3 h-7 rounded-md bg-zinc-900/85 backdrop-blur-md border border-white/10
            text-[11px] text-zinc-200 hover:text-zinc-50 hover:bg-zinc-800/90 transition-colors"
        >
          Turn on data layers ›
        </button>
      )}
    </div>
  );
}
