import { useEffect, useState, useSyncExternalStore } from 'react';
import { Plus, X } from 'lucide-react';
import { openSideCard } from './intel/SideCard';
import { MULTI_MAX, clearMultiCCTVs, getMultiCCTVs, subscribeMultiCCTVs, toggleMultiCCTV } from '@/providers/CCTVProvider';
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
  // 빈 칸이 생기면 '+ 더하기' 칸으로 채운다(명소 카드가 닫혀 있어도 다시 고를 수 있게)
  const slots = cams.length < MULTI_MAX && cams.length > 1 && cams.length % 2 === 1 ? cams.length + 1 : cams.length;
  const cols = cams.length === 1 ? 1 : pc && slots > 4 ? 3 : 2;
  const W = pc ? Math.min(vw - 760, cols === 3 ? 960 : 760) : vw - 16;
  const tileW = Math.floor((W - 8 * (cols + 1)) / cols);
  const tileH = Math.round((tileW * 9) / 16);
  return (
    <section
      aria-label={`동시 보기 ${cams.length}대`}
      // PC: 오른쪽 아래 보기 전환 막대(3D·위성·도로) 위로 / 폰: 하단 메뉴 막대 위로, 높이는 화면 40%까지
      className={`fixed z-[45] rounded-2xl bg-zinc-950/95 border border-white/10 shadow-2xl backdrop-blur ${pc ? 'right-4 bottom-[72px]' : 'left-2 right-2 bottom-[92px] max-h-[40vh] overflow-y-auto'}`}
      style={{ width: W }}
    >
      <header className="flex items-center gap-2 px-3 py-2 border-b border-white/10">
        <h2 className="text-[13px] font-medium text-zinc-100">동시 보기 <span className="text-zinc-400">{cams.length}대</span></h2>
        <span className="text-[11px] text-zinc-500 truncate">명소 목록에서 체크하면 더해집니다</span>
        <button type="button" onClick={clearMultiCCTVs} aria-label="동시 보기 모두 닫기"
          className="ml-auto p-2 -m-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <div className="grid gap-2 p-2" style={{ gridTemplateColumns: `repeat(${cols}, ${tileW}px)` }}>
        {cams.map((c) => (
          <figure key={c.id} className="rounded-lg overflow-hidden bg-zinc-900">
            <div className="relative bg-black" style={{ width: tileW, height: tileH }}>
              {/* 영상이 뜨기 전 검은 칸이 고장처럼 보이지 않게 — 플레이어가 덮으면 안 보인다 */}
              <span className="absolute inset-0 flex items-center justify-center text-[11px] text-zinc-500" aria-hidden="true">불러오는 중…</span>
              <div className="relative"><CamPlayer cctv={c} width={tileW} height={tileH} /></div>
            </div>
            {/* 이름은 영상 아래 줄로 — 영상 위에 얹으면 유튜브 조작 버튼과 겹쳤다 */}
            <figcaption className="flex items-center gap-1 pl-2">
              <span className="flex-1 min-w-0 truncate text-[11.5px] text-zinc-200">{cleanName(c)}</span>
              <button type="button" onClick={() => toggleMultiCCTV(c)} aria-label={`${cleanName(c)} 빼기`}
                className="w-9 h-8 flex items-center justify-center rounded text-zinc-400 hover:text-white hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
                <X size={14} aria-hidden="true" />
              </button>
            </figcaption>
          </figure>
        ))}
        {slots > cams.length && (
          <button type="button" onClick={() => openSideCard('landmarks')}
            className="rounded-lg border border-dashed border-white/15 text-zinc-400 hover:text-zinc-100 hover:border-white/30 flex flex-col items-center justify-center gap-1 text-[12px] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
            style={{ width: tileW, height: tileH + 32 }}>
            <Plus size={18} aria-hidden="true" />
            카메라 더하기
            <span className="text-[10.5px] text-zinc-500">명소 목록에서 체크</span>
          </button>
        )}
      </div>
    </section>
  );
}
