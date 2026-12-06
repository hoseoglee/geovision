

import { useAppStore } from '@/store/useAppStore';
import { MenuIcon } from './MenuIcon';

const LAYERS = [
  { id: 'satellites', label: 'Satellites', icon: '🛰' },
  { id: 'flights', label: 'Flights', icon: '✈' },
  { id: 'ships', label: 'Ships (AIS)', icon: '🚢' },
  { id: 'earthquakes', label: 'Earthquakes', icon: '⚡' },
  { id: 'osint', label: 'OSINT News', icon: '📰' },
] as const;

// 외부에서 데이터 카운트를 주입받을 수 있도록 props 지원
interface LayerSelectorProps {
  dataCounts?: Record<string, number>;
}

export default function LayerSelector({ dataCounts = {} }: LayerSelectorProps) {
  const { activeLayers, toggleLayer } = useAppStore();

  return (
    <div className="space-y-1">
      <h3 className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 mb-2">
        Data Layers
      </h3>
      {activeLayers.length === 0 && (
        <p className="text-[11px] text-zinc-500 px-2 pb-1">Turn on a layer to show live data on the globe.</p>
      )}
      {LAYERS.map((layer) => {
        const isActive = activeLayers.includes(layer.id);
        const count = dataCounts[layer.id] ?? 0;

        return (
          <label
            key={layer.id}
            className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer transition-colors
              ${isActive ? 'bg-white/10 text-zinc-50' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50'}`}
          >
            <input
              type="checkbox"
              checked={isActive}
              onChange={() => toggleLayer(layer.id)}
              className="accent-zinc-100 w-3.5 h-3.5"
            />
            <span className="text-sm flex-1 flex items-center gap-2">
              <MenuIcon id={layer.id} /> {layer.label}
            </span>
            <span className="text-xs tabular-nums text-zinc-500">
              {count.toLocaleString()}
            </span>
          </label>
        );
      })}
    </div>
  );
}
