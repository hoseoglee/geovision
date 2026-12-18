import { Search } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useIntelStore } from '@/store/useIntelStore';
import { t, useLang } from '@/i18n/publicI18n';
import { closeSideCard } from './intel/SideCard';

/** 장소 검색·길찾기 창을 여는 버튼 — 내 근처 CCTV 버튼 옆에 늘 떠 있다 (2026-12-18) */
export default function SearchRouteButton({ className = '', big = false, iconOnly = false }: { className?: string; big?: boolean; iconOnly?: boolean }) {
  useLang();
  const open = useAppStore((s) => s.searchRouteOpen);
  const setOpen = useAppStore((s) => s.setSearchRouteOpen);
  const setMobilePanelOpen = useIntelStore((s) => s.setMobilePanelOpen);
  return (
    <button
      type="button"
      aria-pressed={open}
      // 왼쪽 카메라 목록 카드가 열려 있으면 검색창과 겹친다 → 닫는다
      onClick={() => { setMobilePanelOpen(false); if (!open) closeSideCard(); setOpen(!open); }}
      aria-label={t('장소 검색·길찾기 — 그 주변이나 경로 위 CCTV 보기')}
      title={t('장소 검색·길찾기 — 그 주변이나 경로 위 CCTV 보기')}
      className={`flex items-center gap-1.5 rounded-full backdrop-blur-md border shadow-lg ${iconOnly ? (big ? 'h-11 w-11 justify-center' : 'h-9 w-9 justify-center') : big ? 'h-11 px-4 text-[13px]' : 'h-9 px-3 text-[12.5px]'}
        focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300
        ${open ? 'bg-sky-500/25 text-sky-100 border-sky-300/80' : 'bg-zinc-950/90 text-sky-200 border-sky-300/50 hover:bg-zinc-800'} ${className}`}
    >
      <Search size={big ? 16 : 14} aria-hidden="true" />
      {!iconOnly && t('검색·길찾기')}
    </button>
  );
}
