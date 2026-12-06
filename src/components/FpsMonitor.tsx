import { memo, useEffect, useRef, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';

/** FPS 모니터 — 프레임 레이트 + 미니 그래프 */
export default memo(function FpsMonitor() {
  const setFps = useAppStore((s) => s.setFps);
  const [displayFps, setDisplayFps] = useState(60);
  const [history, setHistory] = useState<number[]>(Array(30).fill(60));
  const frameRef = useRef<number>(0);
  const lastRef = useRef(performance.now());

  useEffect(() => {
    let running = true;

    // 화면이 쉴 때(다시 그릴 게 없을 때)는 프레임이 띄엄띄엄 온다 → 0.1초 넘는 간격은 '쉼'으로 보고 빼고,
    // 실제로 그리는 동안의 간격만으로 FPS 를 낸다. 쉬는 중엔 마지막 값을 유지 (2026-12-06, 필요할 때만 렌더로 바뀐 뒤)
    let prev = performance.now();
    let deltas: number[] = [];
    function measure() {
      if (!running) return;
      const now = performance.now();
      const d = now - prev;
      prev = now;
      if (d < 100) deltas.push(d);
      if (now - lastRef.current >= 500) {
        lastRef.current = now;
        if (deltas.length >= 5) {
          const avg = deltas.reduce((a, x) => a + x, 0) / deltas.length;
          const fps = Math.min(120, Math.round(1000 / avg));
          setDisplayFps(fps);
          setFps(fps);
          setHistory((h) => [...h.slice(1), fps]);
        }
        deltas = [];
      }
      frameRef.current = requestAnimationFrame(measure);
    }

    frameRef.current = requestAnimationFrame(measure);
    return () => {
      running = false;
      cancelAnimationFrame(frameRef.current);
    };
  }, [setFps]);

  const fpsColor = displayFps >= 50 ? 'text-emerald-400' : displayFps >= 30 ? 'text-yellow-400' : 'text-red-400';
  const barColor = displayFps >= 50 ? 'bg-emerald-500/60' : displayFps >= 30 ? 'bg-yellow-500/60' : 'bg-red-500/60';

  return (
    <div className="pointer-events-none" style={{ contain: 'layout style paint' }}>
      <div className="bg-zinc-900/60 backdrop-blur-sm border border-zinc-700/30 rounded px-3 py-2 font-mono">
        <div className="flex items-center justify-between mb-1">
          <span className="text-zinc-500 text-[9px] tracking-widest">FPS</span>
          <span className={`text-sm font-bold ${fpsColor}`}>{displayFps}</span>
        </div>
        <div className="flex items-end gap-[1px] h-4">
          {history.map((f, i) => (
            <div
              key={i}
              className={`flex-1 ${barColor} rounded-t-[1px] transition-all duration-200`}
              style={{ height: `${Math.min(100, (f / 70) * 100)}%` }}
            />
          ))}
        </div>
      </div>
    </div>
  );
})
