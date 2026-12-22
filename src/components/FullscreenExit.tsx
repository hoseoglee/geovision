import { Minimize2 } from 'lucide-react';
import { t } from '@/i18n/publicI18n';

/** 전체화면 중 나가는 버튼 — Esc 를 모르는 사람·폰용 */
export default function FullscreenExit({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={t('전체화면 끝내기')} title={t('전체화면 끝내기')}
      className="absolute right-3 top-1/2 -translate-y-1/2 z-10 w-11 h-11 flex items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 focus:outline-none focus-visible:ring-2 focus-visible:ring-white">
      <Minimize2 size={18} aria-hidden="true" />
    </button>
  );
}
