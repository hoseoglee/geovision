import { useEffect, useState, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import { clearMultiCCTVs, getMultiCCTVs, subscribeMultiCCTVs, toggleMultiCCTV } from '@/providers/CCTVProvider';
import { cleanName } from './intel/common';
import CamPlayer from './CamPlayer';

/** 여러 대 동시 보기 창(2026-12-12) — 명소 목록에서 체크한 카메라를 격자로 함께 재생 */
export default function CCTVWall() {
  const cams = useSyncExternalStore(subscribeMultiCCTVs, getMultiCCTVs);
  const [vw, setVw] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setVw(window.innerWidth);
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  useEffect(() => {
    if (!cams.length) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[data-side-card]')) clearMultiCCTVs(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cams.length]);
  if (!cams.length) return null;
  const pc = vw >= 768;
  const cols = cams.length === 1 ? 1 : pc && cams.length > 4 ? 3 : 2;
  const W = pc ? Math.min(vw - 760, cols === 3 ? 960 : 760) : vw - 16;
  const tileW = Math.floor((W - 8 * (cols + 1)) / cols);
  const tileH = Math.round((tileW * 9) / 16);
  return (
    <section
      aria-label={`동시 보기 ${cams.length}대`}
      className={`fixed z-[45] rounded-2xl bg-zinc-950/95 border border-white/10 shadow-2xl backdrop-blur ${pc ? 'right-4 bottom-4' : 'left-2 right-2 bottom-2'}`}
      style={{ width: W }}
    >
      <header className="flex items-center gap-2 px-3 py-2 border-b border-white/10">
        <h2 className="text-[13px] font-medium text-zinc-100">동시 보기 <span className="text-zinc-400">{cams.length}대</span></h2>
        <span className="text-[11px] text-zinc-500 truncate">명소 목록에서 체크하면 더해집니다</span>
        <button type="button" onClick={clearMultiCCTVs} aria-label="동시 보기 모두 닫기"
          className="ml-auto p-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <div className="grid gap-2 p-2" style={{ gridTemplateColumns: `repeat(${cols}, ${tileW}px)` }}>
        {cams.map((c) => (
          <figure key={c.id} className="relative rounded-lg overflow-hidden bg-black">
            <CamPlayer cctv={c} width={tileW} height={tileH} />
            <figcaption className="absolute left-0 right-0 bottom-0 flex items-center gap-1 px-2 py-1 bg-gradient-to-t from-black/85 to-transparent">
              <span className="flex-1 min-w-0 truncate text-[11.5px] text-zinc-100">{cleanName(c)}</span>
              <button type="button" onClick={() => toggleMultiCCTV(c)} aria-label={`${cleanName(c)} 빼기`}
                className="p-0.5 rounded text-zinc-300 hover:text-white hover:bg-white/15 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
                <X size={13} aria-hidden="true" />
              </button>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
