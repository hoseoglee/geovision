import { useState, useEffect, useCallback } from 'react';

interface BriefSection {
  level: 'critical' | 'warning' | 'info';
  items: string[];
}

interface BriefData {
  timestamp: number;
  sections: BriefSection[];
  summary: string;
  simulated?: boolean;
}

const LEVEL_CONFIG = {
  critical: { label: 'CRITICAL', dot: 'bg-red-500', text: 'text-red-400', border: 'border-red-500/30' },
  warning: { label: 'WARNING', dot: 'bg-yellow-500', text: 'text-yellow-400', border: 'border-yellow-500/30' },
  info: { label: 'SUMMARY', dot: 'bg-emerald-500', text: 'text-emerald-400', border: 'border-emerald-500/30' },
};

const STORAGE_KEY = 'geovision-daily-brief-seen';

function hasSeenToday(): boolean {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return false;
    const today = new Date().toISOString().slice(0, 10);
    return stored === today;
  } catch {
    return false;
  }
}

function markSeenToday(): void {
  try {
    const today = new Date().toISOString().slice(0, 10);
    localStorage.setItem(STORAGE_KEY, today);
  } catch { /* ignore */ }
}

export default function DailyBrief() {
  const [visible, setVisible] = useState(() => !hasSeenToday());
  const [data, setData] = useState<BriefData | null>(null);
  const [loading, setLoading] = useState(false);

  const close = useCallback(() => {
    setVisible(false);
    markSeenToday();
  }, []);

  // Keyboard toggle: 'B' key
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      // Ignore if user is typing in an input
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'b' || e.key === 'B') {
        setVisible((v) => {
          if (!v) return true;
          markSeenToday();
          return false;
        });
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  // Fetch briefing data when visible
  useEffect(() => {
    if (!visible || data) return;

    let cancelled = false;
    setLoading(true);

    (async () => {
      try {
        const res = await fetch(import.meta.env.BASE_URL + 'api/ai/daily-brief');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        if (!cancelled) setData(json);
      } catch {
        // Fallback: client-side simulated data
        if (!cancelled) {
          setData({
            timestamp: Date.now(),
            sections: [
              { level: 'critical', items: ['[SIMULATED] No critical seismic events (M6.0+) detected in the last 24 hours.'] },
              { level: 'warning', items: ['[SIMULATED] M5.2 earthquake near Tonga Islands.', '[SIMULATED] M5.0 earthquake near Honshu, Japan.'] },
              { level: 'info', items: ['[SIMULATED] Total tracked entities: ~12,400', '[SIMULATED] Active data sources: 5/7 online'] },
            ],
            summary: '[SIMULATED] Global situation normal. No immediate threats detected.',
            simulated: true,
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [visible, data]);

  if (!visible) return null;

  const now = new Date();
  const dateStr = now.toLocaleDateString('en-US', { year: 'numeric', month: '2-digit', day: '2-digit' });
  const timeStr = now.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit' });

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center pointer-events-none">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/60 pointer-events-auto"
        onClick={close}
      />

      {/* Modal */}
      <div className="relative pointer-events-auto w-[480px] max-h-[80vh] overflow-y-auto
        font-mono bg-zinc-900/95 backdrop-blur-md border border-white/10 rounded-xl
        shadow-2xl shadow-black/40 animate-slideIn">

        {/* Header */}
        <div className="px-5 py-3 border-b border-white/10 text-center">
          <div className="text-zinc-50 text-sm font-semibold tracking-wide">
            GEOVISION DAILY BRIEF
          </div>
          <div className="text-zinc-500 text-[10px] mt-0.5">
            {dateStr} {timeStr} LOCAL
          </div>
          {data?.simulated && (
            <div className="text-yellow-500 text-[8px] mt-1 tracking-wider">
              SIMULATED DATA — API KEY NOT CONFIGURED
            </div>
          )}
        </div>

        {/* Content */}
        <div className="px-5 py-3 space-y-3">
          {loading && (
            <div className="text-center py-6">
              <span className="text-emerald-400 text-[10px] tracking-widest animate-pulse">
                COMPILING INTELLIGENCE BRIEF...
              </span>
            </div>
          )}

          {data && data.sections.map((section, idx) => {
            const config = LEVEL_CONFIG[section.level];
            return (
              <div key={idx} className={`border-l-2 ${config.border} pl-3`}>
                <div className="flex items-center gap-1.5 mb-1">
                  <span className={`w-2 h-2 rounded-full ${config.dot} ${section.level === 'critical' ? 'animate-pulse' : ''}`} />
                  <span className={`text-[10px] font-bold tracking-wider ${config.text}`}>
                    {config.label}
                  </span>
                </div>
                <ul className="space-y-0.5">
                  {section.items.map((item, i) => (
                    <li key={i} className="text-[10px] text-zinc-300 leading-relaxed flex gap-1.5">
                      <span className="text-zinc-600 select-none">•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}

          {/* Summary */}
          {data?.summary && (
            <div className="mt-3 pt-3 border-t border-zinc-700/40">
              <div className="text-[9px] text-zinc-500 tracking-wider mb-1">ANALYST ASSESSMENT</div>
              <div className="text-[10px] text-zinc-300 leading-relaxed italic">
                {data.summary}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-2 border-t border-zinc-700/40 flex items-center justify-between">
          <span className="text-[8px] text-zinc-600">
            PRESS [B] TO TOGGLE
          </span>
          <button
            onClick={close}
            className="text-[10px] text-zinc-500 hover:text-zinc-50 transition-colors
              px-3 py-1 border border-zinc-700/40 hover:border-white/25 rounded-md"
          >
            DISMISS
          </button>
        </div>
      </div>
    </div>
  );
}
