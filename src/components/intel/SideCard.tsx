import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useIntelStore } from '@/store/useIntelStore';
import { t, useLang } from '@/i18n/publicI18n';

/**
 * 왼쪽 패널의 한 줄 메뉴를 누르면 지도 위에 띄우는 별도 카드 (2026-12-12).
 * 한 번에 하나만 열린다(사건 ↔ 명소). 어느 카드가 열려 있었는지 기억한다.
 */
export type SideCardId = string;
const KEY = 'gv.sideCard';
let current: SideCardId | null = (() => {
  try {
    const v = localStorage.getItem(KEY);
    if (v) return v;
    return localStorage.getItem('gv.eventsCardOpen') === '1' ? 'events' : null; // 예전 저장값
  } catch { return null; }
})();
const listeners = new Set<() => void>();
function setCurrent(v: SideCardId | null) {
  current = v;
  try { localStorage.setItem(KEY, v ?? ''); } catch { /* 저장 못 해도 동작은 그대로 */ }
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
/** 바깥(폰 하단 막대·동시 보기 창)에서 카드 열기 */
export function openSideCard(id: SideCardId) { setCurrent(id); }
export function closeSideCard() { setCurrent(null); }
export function getOpenSideCard() { return current; }
/** 카드가 열리고 닫힐 때 — CCTV 창이 카드를 피해 자리를 옮기는 데 쓴다 */
export const subscribeSideCard = subscribe;

export function useSideCard(id: SideCardId): [boolean, (open: boolean) => void] {
  const cur = useSyncExternalStore(subscribe, () => current);
  return [cur === id, (open) => setCurrent(open ? id : current === id ? null : current)];
}

/** PC: 왼쪽 패널 바로 오른쪽(패널을 접으면 왼쪽 끝). 폰: null(화면 양옆 여백만 두고 가득) */
function cardLeft(anchor: HTMLElement | null): number | null {
  if (!window.matchMedia('(min-width: 768px)').matches) return null;
  const r = (anchor?.closest('[data-map-occluder="left"]') as HTMLElement | null)?.getBoundingClientRect();
  return r && r.width > 40 ? Math.round(r.right + 12) : 12;
}

export function SideCard({
  id, title, anchorRef, onClose, children,
}: { id: string; title: string; anchorRef: RefObject<HTMLElement | null>; onClose: () => void; children: ReactNode }) {
  // 첫 화면부터 제자리에(처음 한 순간 폰 배치=가로 가득으로 그려지면 CCTV 창이 그걸 재고 화면 끝으로 밀려났다)
  const [left, setLeft] = useState<number | null>(() => cardLeft(anchorRef.current));
  // 폰: 아래쪽 CCTV 재생 창이 떠 있으면 카드가 그 위에서 끝나게(재생 창이 목록 아래를 가렸다, 2026-12-13 디자인 검토)
  const [maxH, setMaxH] = useState<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // PC: 왼쪽 패널 바로 오른쪽에 붙인다(패널을 접으면 왼쪽 끝). 폰: 화면 양옆 여백만 두고 가득
    const place = () => {
      const l = cardLeft(anchorRef.current);
      setLeft(l);
      const wall = l === null ? document.querySelector('[data-cctv-wall]')?.getBoundingClientRect() : null;
      setMaxH(wall && wall.top > 200 ? Math.round(wall.top - 64 - 8) : null);
    };
    place();
    window.addEventListener('resize', place);
    const t = setInterval(place, 600); // 패널 접기·펼치기 애니메이션 따라가기
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    requestAnimationFrame(() => closeRef.current?.focus());
    return () => { window.removeEventListener('resize', place); clearInterval(t); window.removeEventListener('keydown', onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return createPortal(
    <div
      id={id}
      data-side-card
      role="dialog"
      aria-label={title}
      className={`fixed z-40 top-16 flex flex-col rounded-2xl border border-white/15 bg-zinc-950/95 backdrop-blur-xl shadow-2xl
        ${left === null ? 'left-3 right-3 max-h-[70svh]' : 'w-[380px] max-h-[calc(100vh-120px)]'}`}
      style={left === null ? (maxH ? { maxHeight: maxH } : undefined) : { left }}
    >
      <div className="flex items-center px-4 pt-3 pb-1">
        <h2 className="flex-1 text-[14px] font-semibold text-zinc-50">{title}</h2>
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label={t('{title} 닫기 (Esc)', { title })}
          className="w-10 h-10 -m-1 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-50 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 pb-4 pt-1 scrollbar-thin scrollbar-thumb-zinc-700">{children}</div>
    </div>,
    document.body,
  );
}

/** 왼쪽 패널의 한 줄 메뉴 버튼 모양 (사건·명소 공통) */
export function SideCardButton({
  btnRef, open, onClick, controls, title, badge, line, openLabel,
}: {
  btnRef: RefObject<HTMLButtonElement>; open: boolean; onClick: () => void; controls: string;
  title: string; badge?: ReactNode; line: ReactNode; openLabel?: string;
}) {
  useLang();
  return (
    <button
      ref={btnRef}
      type="button"
      onClick={onClick}
      aria-expanded={open}
      aria-controls={controls}
      className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
        ${open ? 'bg-white/[0.12] border-white/30' : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'}`}
    >
      <span className="flex items-center gap-2">
        <span className="text-[13px] font-semibold text-zinc-50">{title}</span>
        {badge && <span className="text-[11.5px]">{badge}</span>}
        <span className="ml-auto text-[11px] text-zinc-400 shrink-0">{open ? t('닫기') : (openLabel ?? t('목록 보기'))}</span>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
          className={`text-zinc-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}><path d="m9 18 6-6-6-6" /></svg>
      </span>
      <span className="block mt-1 text-[12px] text-zinc-300 truncate">{line}</span>
    </button>
  );
}

/**
 * 왼쪽 메뉴 한 줄 + 누르면 오른쪽 카드 (2026-12-12 — "좌측 메뉴 클릭하면 본메뉴들은 우측에 별도 카드로").
 * 폰: 메뉴 서랍을 닫고 카드를 화면 위쪽에 띄운다.
 */
export function MenuCardItem({
  id, title, badge, line, children, openLabel,
}: { id: SideCardId; title: string; badge?: ReactNode; line: ReactNode; children: ReactNode; openLabel?: string }) {
  const [open, setOpen] = useSideCard(id);
  const btnRef = useRef<HTMLButtonElement>(null);
  const setMobilePanelOpen = useIntelStore((s) => s.setMobilePanelOpen);
  const cardId = `card-${id}`;
  const close = () => { setOpen(false); requestAnimationFrame(() => btnRef.current?.focus()); };
  const onClick = () => {
    if (open) return close();
    setOpen(true);
    if (!window.matchMedia('(min-width: 768px)').matches) setMobilePanelOpen(false);
  };
  return (
    <>
      <SideCardButton btnRef={btnRef} open={open} onClick={onClick} controls={cardId} title={title} badge={badge} line={line} openLabel={openLabel} />
      {open && <SideCard id={cardId} title={title} anchorRef={btnRef} onClose={close}>{children}</SideCard>}
    </>
  );
}
