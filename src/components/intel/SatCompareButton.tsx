import { Satellite, ChevronRight } from 'lucide-react';
import { useSatCompareStore, SAT_COMPARE_KINDS, type SatCompareTarget } from '@/store/useSatCompareStore';

/** "위성사진 전후 비교" 버튼 — 사건 카드·상세 패널에서 공통으로 쓴다. 비교가 무의미한 종류(통화·보도량 등)는 숨긴다 */
export default function SatCompareButton({ target, className = '' }: { target: Partial<SatCompareTarget>; className?: string }) {
  const open = useSatCompareStore((s) => s.open);
  const { lat, lng } = target;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (target.kind && !SAT_COMPARE_KINDS.has(target.kind)) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        open({ ...target, lat, lng, label: target.label || '고른 지점' }, e.currentTarget);
      }}
      onKeyDown={(e) => e.stopPropagation()}
      aria-label={`위성사진 전후 비교 열기${target.label ? `: ${target.label}` : ''}`}
      className={`w-full flex items-center gap-2 px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 border border-white/10
        text-[11px] text-zinc-200 text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 ${className}`}
    >
      <Satellite size={12} aria-hidden="true" className="text-zinc-300 shrink-0" />
      <span className="truncate flex-1">위성사진 전후 비교</span>
      <ChevronRight size={12} aria-hidden="true" className="text-zinc-500 shrink-0" />
    </button>
  );
}
