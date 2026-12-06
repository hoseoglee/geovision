import { memo } from 'react';
import { useAppStore } from '@/store/useAppStore';

/** 화면 중앙 조준선 — 팔란티어 스타일 타겟팅 크로스헤어 */
export default memo(function Crosshair() {
  // 레이어를 켤 때마다 사라졌다 나타나면 화면이 깜빡이는 느낌이 들어 항상 옅게(25%) 두고,
  // 선택한 대상으로 카메라가 이동하면 그 표시가 화면 중앙에 오므로 그때만 완전히 숨긴다
  const selected = useAppStore((s) => s.selectedEntity !== null);
  if (selected) return null;
  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex items-center justify-center opacity-25" aria-hidden="true">
      {/* 수평선 */}
      <div className="absolute w-10 h-[1px] bg-white/30" />
      {/* 수직선 */}
      <div className="absolute w-[1px] h-10 bg-white/30" />
      {/* 중앙 도트 */}
      <div className="absolute w-1.5 h-1.5 rounded-full border border-white/50" />
      {/* 외곽 링 */}
      <div className="absolute w-8 h-8 rounded-full border border-white/15" />
      {/* 코너 틱 마크 */}
      <div className="absolute w-5 h-5">
        <div className="absolute top-0 left-0 w-1.5 h-[1px] bg-white/40" />
        <div className="absolute top-0 left-0 w-[1px] h-1.5 bg-white/40" />
        <div className="absolute top-0 right-0 w-1.5 h-[1px] bg-white/40" />
        <div className="absolute top-0 right-0 w-[1px] h-1.5 bg-white/40" />
        <div className="absolute bottom-0 left-0 w-1.5 h-[1px] bg-white/40" />
        <div className="absolute bottom-0 left-0 w-[1px] h-1.5 bg-white/40" />
        <div className="absolute bottom-0 right-0 w-1.5 h-[1px] bg-white/40" />
        <div className="absolute bottom-0 right-0 w-[1px] h-1.5 bg-white/40" />
      </div>
    </div>
  );
})
