import { useAppStore } from '@/store/useAppStore';

type ViewMode = 'google3d' | 'aerial' | 'label' | 'road';

const MODES: { id: ViewMode; label: string }[] = [
  { id: 'google3d', label: 'GOOGLE 3D' },
  { id: 'aerial', label: 'AERIAL' },
  { id: 'label', label: 'LABEL' },
  { id: 'road', label: 'ROAD' },
];

export default function ViewModeToggle() {
  const viewMode = useAppStore((s) => s.viewMode);
  const setViewMode = useAppStore((s) => s.setViewMode);

  return (
    <div className="flex items-center gap-1 pointer-events-auto bg-zinc-900/70 border border-white/10 rounded-md p-1" role="group" aria-label="지도 보기 방식">
      <span className="text-zinc-500 text-[9px] tracking-wider px-1">VIEW</span>
      {MODES.map(({ id, label }) => {
        const active = viewMode === id;
        return (
          <button
            key={id}
            onClick={() => setViewMode(id)}
            aria-pressed={active}
            className={[
              'text-[10px] tracking-wide border px-2 py-0.5 rounded cursor-pointer transition-colors',
              active
                ? 'bg-zinc-100 border-zinc-100 text-zinc-950 font-medium'
                : 'bg-transparent border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-white/5',
            ].join(' ')}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
