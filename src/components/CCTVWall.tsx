import { useEffect, useState, useSyncExternalStore } from 'react';
import { Plus, X } from 'lucide-react';
import { openSideCard, subscribeSideCard } from './intel/SideCard';
import { MULTI_MAX, clearMultiCCTVs, getMultiCCTVs, subscribeMultiCCTVs, toggleMultiCCTV } from '@/providers/CCTVProvider';
import { cleanName } from './intel/common';
import CamPlayer from './CamPlayer';

/** 여러 대 동시 보기 창(2026-12-12) — 명소 목록에서 체크한 카메라를 격자로 함께 재생 */
export default function CCTVWall() {
  const cams = useSyncExternalStore(subscribeMultiCCTVs, getMultiCCTVs);
  const [vw, setVw] = useState(() => window.innerWidth);
  const [vh, setVh] = useState(() => window.innerHeight);
  // 왼쪽 패널·열린 카드의 오른쪽 끝 — 그 오른쪽 빈 화면을 다 쓴다
  const [leftEdge, setLeftEdge] = useState(0);
  useEffect(() => {
    const measure = () => {
      setVw(window.innerWidth); setVh(window.innerHeight);
      const r = (el: Element | null) => (el ? el.getBoundingClientRect().right : 0);
      setLeftEdge(Math.max(r(document.querySelector('[data-side-card]')), r(document.querySelector('[data-map-occluder="left"]'))));
    };
    measure();
    const later = () => requestAnimationFrame(() => requestAnimationFrame(measure));
    window.addEventListener('resize', measure);
    const un = subscribeSideCard(later);
    const t = setInterval(measure, 2000); // 왼쪽 패널 접기·펼치기
    return () => { window.removeEventListener('resize', measure); un(); clearInterval(t); };
  }, [cams.length]);
  useEffect(() => {
    if (!cams.length) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[data-side-card]')) clearMultiCCTVs(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cams.length]);
  if (cams.length < 2) return null;
  const pc = vw >= 768;
  // 빈 칸이 생기면 '+ 더하기' 칸으로 채운다(명소 카드가 닫혀 있어도 다시 고를 수 있게)
  const slots = cams.length < MULTI_MAX && cams.length > 1 && cams.length % 2 === 1 ? cams.length + 1 : cams.length;
  // 2026-12-12 사용자 지적: 대수가 늘면 칸이 작아졌다 → 남는 화면(왼쪽 패널·카드 오른쪽 ~ 오른쪽 끝, 위 64 ~ 아래 막대 위)을
  // 다 쓰도록 열 수를 1..N 다 따져 칸이 가장 커지는 배치를 고른다
  const GAP = 8, CAP = 32, HEAD = 41;
  const availW = pc ? vw - Math.max(leftEdge, 0) - 12 - 16 : vw - 16;
  const availH = pc ? vh - 64 - 72 : vh * 0.4; // 위 64(검색줄 아래) ~ 아래 보기 전환 막대 위
  let cols = 1, tileW = 0;
  for (let c = 1; c <= slots; c++) {
    const rows = Math.ceil(slots / c);
    const byW = (availW - GAP * (c + 1)) / c;
    const byH = ((availH - HEAD - GAP * (rows + 1) - rows * CAP) / rows) * (16 / 9);
    const w = Math.floor(Math.min(byW, pc ? byH : byW));
    if (w > tileW) { tileW = w; cols = c; }
  }
  tileW = Math.max(tileW, 160);
  const tileH = Math.round((tileW * 9) / 16);
  const W = cols * tileW + GAP * (cols + 1);
  return (
    <section
      aria-label={`동시 보기 ${cams.length}대`}
      // PC: 오른쪽 아래 보기 전환 막대(3D·위성·도로) 위로 / 폰: 하단 메뉴 막대 위로, 높이는 화면 40%까지
      className={`fixed z-[45] rounded-2xl bg-zinc-950/95 border border-white/10 shadow-2xl backdrop-blur ${pc ? 'top-16' : 'left-2 right-2 bottom-[92px] max-h-[40vh] overflow-y-auto'}`}
      style={pc ? { width: W, left: Math.max(leftEdge, 0) + 12 } : { width: W }}
    >
      <header className="flex items-center gap-2 px-3 py-2 border-b border-white/10">
        <h2 className="text-[13px] font-medium text-zinc-100">동시 보기 <span className="text-zinc-400">{cams.length}대</span></h2>
        <span className="text-[11px] text-zinc-500 truncate">목록에서 체크를 풀면 빠지고, 1대가 되면 보통 창으로 돌아갑니다</span>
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
