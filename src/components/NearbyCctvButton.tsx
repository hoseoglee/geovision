import { LocateFixed } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useIntelStore } from '@/store/useIntelStore';
import { t, useLang } from '@/i18n/publicI18n';

/**
 * 내 근처 CCTV 찾기 — 지도 위에 늘 떠 있는 버튼 (2026-12-18 사용자 요청: 왼쪽 메뉴 안에 있던 것을 바깥으로).
 * 누르면 내 위치를 찾아 가까운 카메라 목록을 띄우고 가장 가까운 영상을 바로 연다(NearbyCCTVPanel).
 */
export default function NearbyCctvButton({ className = '', big = false }: { className?: string; big?: boolean }) {
  useLang();
  const open = useAppStore((s) => s.nearbyCctvOpen);
  const setOpen = useAppStore((s) => s.setNearbyCctvOpen);
  const setMobilePanelOpen = useIntelStore((s) => s.setMobilePanelOpen);
  return (
    <button
      type="button"
      aria-pressed={open}
      onClick={() => { setMobilePanelOpen(false); setOpen(!open); }}
      aria-label={t('내 위치에서 가까운 CCTV 찾기')}
      title={t('내 위치에서 가까운 CCTV 찾기')}
      className={`flex items-center gap-1.5 rounded-full backdrop-blur-md border shadow-lg ${big ? 'h-11 px-4 text-[13px]' : 'h-9 px-3 text-[12.5px]'}
        focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300
        ${open ? 'bg-sky-500/25 text-sky-100 border-sky-300/80' : 'bg-zinc-950/90 text-sky-200 border-sky-300/50 hover:bg-zinc-800'} ${className}`}
    >
      <LocateFixed size={big ? 16 : 14} aria-hidden="true" />
      {t('내 근처 CCTV 찾기')}
    </button>
  );
}
