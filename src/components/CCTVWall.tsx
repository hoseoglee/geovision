import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as RPE } from 'react';
import { t, useLang } from '@/i18n/publicI18n';
import { Plus, Star, X, Maximize2 } from 'lucide-react';
import { flushSync } from 'react-dom';
import { useFullscreen } from '@/lib/fullscreen';
import FullscreenExit from './FullscreenExit';
import SunBadge from './SunBadge';
import type { CCTVData } from '@/providers/CCTVProvider';
import { openSideCard, subscribeSideCard } from './intel/SideCard';
import { MULTI_MAX, clearMultiCCTVs, getMultiCCTVs, subscribeMultiCCTVs, toggleMultiCCTV } from '@/providers/CCTVProvider';
import { cleanName } from './intel/common';
import { camNameOrig, useCamNames } from '@/i18n/camNames';
import CamPlayer from './CamPlayer';
import CamActions from './CamActions';
import { viewLoad } from '@/lib/viewLoad';
import { getFavVer, isFav, subscribeFavs, toggleFav } from '@/providers/favorites';

/** 여러 대 동시 보기 창(2026-12-12) — 명소 목록에서 체크한 카메라를 격자로 함께 재생 */
export default function CCTVWall() {
  useLang();
  useCamNames();
  const cams = useSyncExternalStore(subscribeMultiCCTVs, getMultiCCTVs);
  useSyncExternalStore(subscribeFavs, getFavVer); // 별 상태
  const [vw, setVw] = useState(() => window.innerWidth);
  const [vh, setVh] = useState(() => window.innerHeight);
  // 왼쪽 패널·열린 카드의 오른쪽 끝 — 그 오른쪽 빈 화면을 다 쓴다
  const [leftEdge, setLeftEdge] = useState(0);
  // 머리줄을 끌어 옮긴 자리(PC). 창을 닫으면 원래 자리로
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [fsId, setFsId] = useState<string | null>(null);
  const fs = useFullscreen<HTMLDivElement>();
  const goFull = (id: string) => { flushSync(() => setFsId(id)); fs.enter(); };
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  // 오른쪽 아래 모서리를 끌어 정한 크기(PC) — 칸 배치는 이 크기 안에서 다시 계산
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const rs = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  useEffect(() => { if (!cams.length) { setPos(null); setBox(null); } }, [cams.length]);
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
  if (!cams.length) return null;
  const onDown = (e: RPE<HTMLElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    drag.current = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: RPE<HTMLElement>) => {
    if (!drag.current) return;
    const el = e.currentTarget.parentElement as HTMLElement;
    // 머리줄이 화면 밖으로 나가 다시 못 잡는 일이 없게 가둔다
    const x = Math.min(Math.max(e.clientX - drag.current.dx, 8 - el.offsetWidth + 120), window.innerWidth - 120);
    const y = Math.min(Math.max(e.clientY - drag.current.dy, 8), window.innerHeight - 48);
    setPos({ x, y });
  };
  const onUp = () => { drag.current = null; };
  const onRsDown = (e: RPE<HTMLElement>) => {
    e.stopPropagation();
    const r = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
    rs.current = { x: e.clientX, y: e.clientY, w: r.width, h: r.height };
    // 크기를 바꾸면 위치도 지금 자리로 고정(왼쪽 위 기준으로 늘어나게)
    if (!pos) setPos({ x: r.left, y: r.top });
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onRsMove = (e: RPE<HTMLElement>) => {
    if (!rs.current) return;
    const s = rs.current;
    setBox({ w: Math.max(300, Math.min(s.w + e.clientX - s.x, window.innerWidth - 16)), h: Math.max(220, Math.min(s.h + e.clientY - s.y, window.innerHeight - 16)) });
  };
  const onRsUp = () => { rs.current = null; };
  const wide = vw >= 768;
  // 빈 칸이 생기면 '+ 더하기' 칸으로 채운다(명소 카드가 닫혀 있어도 다시 고를 수 있게)
  const slots = cams.length < MULTI_MAX && cams.length > 1 && cams.length % 2 === 1 ? cams.length + 1 : cams.length;
  // 2026-12-12 사용자 지적: 대수가 늘면 칸이 작아졌다 → 남는 화면(왼쪽 패널·카드 오른쪽 ~ 오른쪽 끝, 위 64 ~ 아래 막대 위)을
  // 다 쓰도록 열 수를 1..N 다 따져 칸이 가장 커지는 배치를 고른다
  // iPad 세로처럼 카드 오른쪽에 남는 폭이 좁으면(360 미만) 폰처럼 아래에 띄운다(오른쪽 밖으로 잘리던 문제)
  const sideW = vw - Math.max(leftEdge, 0) - 12 - 16;
  const pc = wide && (box !== null || pos !== null || sideW >= 360);
  // 칸이 좁으면(폰에서 여러 대) 버튼이 이름을 밀어내므로 이름·버튼을 두 줄로 — 줄 높이도 그만큼 잡는다
  const NARROW = 300;
  const GAP = 8, CAP = !pc && slots > 1 ? 78 : 40, HEAD = 41;
  const availW = pc ? (box ? box.w : sideW) : vw - 16;
  const availH = pc ? (box ? box.h : vh - 64 - 72) : vh * 0.4; // 위 64(검색줄 아래) ~ 아래 보기 전환 막대 위
  let cols = 1, tileW = 0;
  for (let c = 1; c <= slots; c++) {
    const rows = Math.ceil(slots / c);
    const byW = (availW - GAP * (c + 1)) / c;
    const byH = ((availH - HEAD - GAP * (rows + 1) - rows * CAP) / rows) * (16 / 9);
    // 폰도 높이를 따져 2열이 되게(한 열로 쌓여 스크롤만 길어지던 문제)
    const w = Math.floor(Math.min(byW, pc ? byH : Math.max(byH, 140)));
    if (w > tileW) { tileW = w; cols = c; }
  }
  // 폰에서 여러 대는 늘 두 칸씩 — 높이로 따지면 칸이 140 으로 줄어 한 줄로 쌓였다. 넘치는 줄은 창 안에서 밀어 본다
  if (!pc && slots > 1) { cols = 2; tileW = Math.floor((availW - GAP * 3) / 2); }
  // 1대일 땐 너무 커지지 않게(보통 창보다 크게, 화면을 다 덮지는 않게)
  tileW = Math.max(Math.min(tileW, cams.length === 1 && !box ? 1120 : tileW), 120);
  const tileH = Math.round((tileW * 9) / 16);
  const W = cols * tileW + GAP * (cols + 1);
  // 한 대일 땐 머리줄 X 와 같은 일이라 숨긴다. 좁은 칸은 버튼 줄이 넘치지 않게 이름 줄 오른쪽에 둔다
  const closeBtn = (c: CCTVData) => cams.length > 1 && (
    <button type="button" onClick={() => toggleMultiCCTV(c)} aria-label={t('{name} 빼기', { name: cleanName(c) })}
                className="w-10 h-9 flex items-center justify-center rounded text-zinc-400 hover:text-white hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
                <X size={14} aria-hidden="true" />
              </button>
  );
  return (
    <section
      aria-label={t('CCTV 보기 {n}대', { n: cams.length })}
      // PC: 오른쪽 아래 보기 전환 막대(3D·위성·도로) 위로 / 폰: 하단 메뉴 막대 위로, 목록이 열려 있으면 화면 45%, 닫으면 72%까지
      data-cctv-wall
      className={`fixed ${fs.fill ? 'z-[100]' : 'z-[45] backdrop-blur'} rounded-2xl bg-zinc-950/95 border border-white/10 shadow-2xl ${pc ? 'top-16' : `left-2 right-2 bottom-[92px] [color-scheme:dark] overflow-x-hidden ${fs.fill ? 'overflow-y-hidden' : 'overflow-y-auto'} ${leftEdge > 0 ? 'max-h-[45vh]' : 'max-h-[72vh]'}`}`}
      style={pc ? (pos ? { width: W, left: pos.x, top: pos.y } : { width: W, left: Math.min(Math.max(leftEdge, 0) + 12, vw - W - 8) }) : undefined}
    >
      <header
        onPointerDown={pc ? onDown : undefined}
        onPointerMove={pc ? onMove : undefined}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        title={pc ? t('끌어서 옮길 수 있습니다') : undefined}
        className={`sticky top-0 z-10 bg-zinc-950 rounded-t-2xl flex items-center gap-2 px-3 py-2 border-b border-white/10 select-none ${pc ? 'cursor-move touch-none' : ''}`}
      >
        <h2 className="text-[13px] font-medium text-zinc-100 shrink-0">{cams.length > 1 ? t('동시 보기') : t('재생 중')} <span className="text-zinc-400">{t('{n}대', { n: cams.length })}</span>{viewLoad(cams.length).label && <span className="ml-1.5 text-[11px] text-zinc-500" title={t('여러 대를 함께 보면 데이터 사용량을 줄이려고 화질을 낮춥니다')}>· {t(viewLoad(cams.length).label)}</span>}</h2>
        {cams.length >= 10 && <span className="shrink-0 text-[11px] text-amber-300/90">{t('많이 켜면 느려질 수 있어요 (최대 {n}대)', { n: MULTI_MAX })}</span>}
        <span className="text-[11px] text-zinc-500 truncate">{pc ? t('목록에서 누르면 더해집니다 · 머리줄로 옮기고 오른쪽 아래 모서리로 크기 조절') : leftEdge > 0 ? t('목록에서 누르면 더해집니다') : ''}</span>
        {pc && (box || pos) && <button type="button" onClick={() => { setBox(null); setPos(null); }} className="shrink-0 px-2 h-8 rounded-md text-[11px] text-zinc-400 hover:text-zinc-100 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">{t('원래 자리·크기')}</button>}
        <button type="button" onClick={clearMultiCCTVs} aria-label={t('동시 보기 모두 닫기')}
          className="ml-auto w-10 h-10 -my-2 flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <div className="grid gap-2 p-2" style={{ gridTemplateColumns: `repeat(${cols}, ${tileW}px)` }}>
        {cams.map((c) => (
          <figure key={c.id} className="rounded-lg overflow-hidden bg-zinc-900">
            <div ref={fsId === c.id ? fs.ref : undefined} className={fsId === c.id && fs.fill ? 'fixed inset-0 z-20 bg-black' : 'relative bg-black'} style={fsId === c.id && fs.size ? { width: fs.size.w, height: fs.size.h } : { width: tileW, height: tileH }}>
              {/* 영상이 뜨기 전 검은 칸이 고장처럼 보이지 않게 — 플레이어가 덮으면 안 보인다 */}
              <span className="absolute inset-0 flex items-center justify-center text-[11px] text-zinc-500" aria-hidden="true">{t('불러오는 중…')}</span>
              <div className="relative"><CamPlayer cctv={c} width={fsId === c.id && fs.size ? fs.size.w : tileW} height={fsId === c.id && fs.size ? fs.size.h : tileH} load={cams.length} /></div>
              {fsId === c.id && fs.size && <FullscreenExit onClick={fs.exit} />}
            </div>
            {/* 이름은 영상 아래 줄로 — 영상 위에 얹으면 유튜브 조작 버튼과 겹쳤다 */}
            <figcaption className={`flex items-center ${tileW < NARROW ? 'flex-wrap justify-end' : 'gap-1 pl-2'}`}>
              <span className={`min-w-0 flex flex-col leading-tight py-0.5 ${tileW < NARROW ? `${cams.length > 1 ? 'w-[calc(100%-2.5rem)]' : 'w-full'} pl-2 pt-1.5` : 'flex-1'}`} title={c.name}>
                <span className="truncate text-[11.5px] text-zinc-200">{cleanName(c)}</span>
                {/* 화면 언어로 번역한 이름이면 원래 이름도 작게 — 번역이 어색해도 원문을 알 수 있게 */}
                <span className="flex min-w-0 items-center gap-2">
                  <SunBadge lat={c.lat} lng={c.lng} />
                  {camNameOrig(c) && <span className="truncate text-[10px] text-zinc-500">{c.name}</span>}
                </span>
              </span>
              {tileW < NARROW && closeBtn(c)}
              {/* 즐겨찾기 — 목록에서 고른 카메라는 대부분 이 창으로 보므로 여기에도 별을 둔다 (2026-12-18) */}
              <button type="button" onClick={() => toggleFav(c)} aria-pressed={isFav(c.id)}
                aria-label={isFav(c.id) ? t('{name} 즐겨찾기에서 빼기', { name: cleanName(c) }) : t('{name} 즐겨찾기에 넣기', { name: cleanName(c) })}
                title={isFav(c.id) ? t('즐겨찾기에서 빼기') : t('즐겨찾기에 넣기')}
                className={`w-9 h-9 flex items-center justify-center rounded hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 ${isFav(c.id) ? 'text-yellow-400' : 'text-zinc-400 hover:text-yellow-400'}`}>
                <Star size={14} fill={isFav(c.id) ? 'currentColor' : 'none'} aria-hidden="true" />
              </button>
              <button type="button" onClick={() => goFull(c.id)} aria-label={t('{name} 전체화면으로 보기', { name: cleanName(c) })} title={t('전체화면으로 보기')}
                className="w-9 h-9 flex items-center justify-center rounded text-zinc-400 hover:text-zinc-100 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
                <Maximize2 size={14} aria-hidden="true" />
              </button>
              <CamActions cctv={c} label={cams.length === 1 && tileW >= NARROW} />
              {tileW >= NARROW && closeBtn(c)}
            </figcaption>
          </figure>
        ))}
        {slots > cams.length && (
          <button type="button" onClick={() => openSideCard('landmarks')}
            className="rounded-lg border border-dashed border-white/15 text-zinc-400 hover:text-zinc-100 hover:border-white/30 flex flex-col items-center justify-center gap-1 text-[12px] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
            style={{ width: tileW, height: tileH + CAP }}>
            <Plus size={18} aria-hidden="true" />
            {t('카메라 더하기')}
            <span className="text-[10.5px] text-zinc-500">{t('목록에서 체크')}</span>
          </button>
        )}
      </div>
      {pc && (
        <div
          role="separator"
          aria-label={t('크기 조절 — 끌어서 늘리거나 줄입니다')}
          title={t('끌어서 크기 조절')}
          onPointerDown={onRsDown}
          onPointerMove={onRsMove}
          onPointerUp={onRsUp}
          onPointerCancel={onRsUp}
          onDoubleClick={() => setBox(null)}
          className="absolute right-0 bottom-0 w-9 h-9 cursor-se-resize touch-none flex items-end justify-end p-1.5 text-zinc-500 hover:text-zinc-200"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M9 1 1 9M9 5 5 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" /></svg>
        </div>
      )}
    </section>
  );
}
