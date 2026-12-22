import { X } from 'lucide-react';
import { t } from '@/i18n/publicI18n';

/** 전체화면 중 나가는 버튼 — Esc 를 모르는 사람·폰용 */
export default function FullscreenExit({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={t('전체화면 끝내기')} title={t('전체화면 끝내기')}
      className="absolute right-3 top-1/2 -translate-y-1/2 z-10 h-11 px-4 flex items-center gap-1.5 rounded-full bg-black/70 border border-white/20 text-[13px] text-white hover:bg-black/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
      <X size={16} aria-hidden="true" />{t('닫기')}
    </button>
  );
}
