import { useAppStore } from '@/store/useAppStore';
import { MenuIcon } from './MenuIcon';


const HEATMAP_LAYERS = [
  { id: 'flights', label: 'Flights Density', icon: '✈' },
  { id: 'ships', label: 'Ships Density', icon: '🚢' },
  { id: 'earthquakes', label: 'Earthquakes Density', icon: '⚡' },
] as const;

const PALETTES = [
  { id: 'thermal', label: 'Thermal' },
  { id: 'viridis', label: 'Viridis' },
  { id: 'plasma', label: 'Plasma' },
] as const;

export default function HeatmapControls() {
  const activeHeatmaps = useAppStore((s) => s.activeHeatmaps);
  const toggleHeatmap = useAppStore((s) => s.toggleHeatmap);
  const heatmapParams = useAppStore((s) => s.heatmapParams);
  const setHeatmapParam = useAppStore((s) => s.setHeatmapParam);
  const anomalyHaloEnabled = useAppStore((s) => s.anomalyHaloEnabled);
  const toggleAnomalyHalo = useAppStore((s) => s.toggleAnomalyHalo);

  const anyActive = activeHeatmaps.length > 0;

  return (
    <div className="space-y-2">
      <h3 className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 mb-2">
        Heatmap Layers
      </h3>

      {/* 레이어 토글 */}
      <div className="space-y-1">
        {HEATMAP_LAYERS.map((layer) => {
          const isActive = activeHeatmaps.includes(layer.id);
          return (
            <label
              key={layer.id}
              className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer transition-colors
                ${isActive ? 'bg-white/10 text-zinc-50' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-600/40'}`}
            >
              <input
                type="checkbox"
                checked={isActive}
                onChange={() => toggleHeatmap(layer.id)}
                className="accent-zinc-100 w-3.5 h-3.5"
              />
              <span className="text-sm flex-1 flex items-center gap-2">
                <MenuIcon id={layer.id} /> {layer.label}
              </span>
            </label>
          );
        })}
      </div>

      {/* 파라미터 슬라이더 (활성 히트맵이 있을 때만) */}
      {anyActive && (
        <div className="space-y-2 mt-2 pt-2 border-t border-zinc-700/30">
          {/* 강도 */}
          <div>
            <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
              <span>Intensity</span>
              <span className="tabular-nums">{heatmapParams.intensity.toFixed(1)}</span>
            </div>
            <input
              type="range"
              min="0.2"
              max="3.0"
              step="0.1"
              value={heatmapParams.intensity}
              onChange={(e) => setHeatmapParam('intensity', parseFloat(e.target.value))}
              className="w-full h-1 accent-zinc-100"
            />
          </div>

          {/* 투명도 */}
          <div>
            <div className="flex justify-between text-[10px] text-zinc-400 mb-0.5">
              <span>Opacity</span>
              <span className="tabular-nums">{heatmapParams.opacity.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min="0.1"
              max="1.0"
              step="0.05"
              value={heatmapParams.opacity}
              onChange={(e) => setHeatmapParam('opacity', parseFloat(e.target.value))}
              className="w-full h-1 accent-zinc-100"
            />
          </div>

          {/* 팔레트 선택 */}
          <div>
            <div className="text-[10px] text-zinc-400 mb-1">Palette</div>
            <div className="flex gap-1">
              {PALETTES.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setHeatmapParam('palette', p.id)}
                  className={`text-[9px] font-mono px-2 py-0.5 rounded border transition-colors
                    ${heatmapParams.palette === p.id
                      ? 'border-zinc-300/60 text-zinc-50 bg-white/10'
                      : 'border-zinc-600/40 text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/30'
                    }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Anomaly Halo 토글 */}
          <div className="pt-2 border-t border-zinc-700/30">
            <label
              className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer transition-colors
                ${anomalyHaloEnabled
                  ? 'bg-yellow-900/30 text-yellow-300'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-600/40'
                }`}
            >
              <input
                type="checkbox"
                checked={anomalyHaloEnabled}
                onChange={toggleAnomalyHalo}
                className="accent-yellow-500 w-3.5 h-3.5"
              />
              <span className="text-sm flex-1">Anomaly Halo</span>
              <span className="text-[9px] font-mono text-zinc-500">2σ</span>
            </label>
            <p className="text-[9px] text-zinc-600 px-2 mt-0.5 leading-tight">
              Highlights cells with abnormal density vs rolling history.
              Requires ~5 min of data to activate.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
