import { memo } from 'react';
import { useIntelStore, focusEvent } from '@/store/useIntelStore';
import { SEVERITY_META, timeAgo } from './intel/common';

/**
 * 하단 티커 — 서버가 고른 실제 사건만 흘려 보낸다.
 * 2026-12-06: "피드 연결됨" 같은 시스템 문구 대신 사건 제목을 보여준다. 사건이 없으면 숨긴다.
 */
export default memo(function DataTicker() {
  const events = useIntelStore((s) => s.events);
  const items = events.filter((e) => e.severity !== 'info').slice(0, 8);
  if (items.length === 0) return null;

  return (
    <div className="fixed bottom-0 left-80 right-0 z-30 hidden md:block" style={{ contain: 'layout style paint' }}>
      <div className="bg-zinc-950/80 backdrop-blur-sm border-t border-white/10 px-4 py-1.5">
        <div className="flex items-center gap-3">
          <span className="text-zinc-300 text-[11px] font-semibold flex-shrink-0">속보</span>
          <div className="overflow-hidden flex-1">
            <div className="flex gap-8 animate-ticker text-[12px] whitespace-nowrap">
              {items.map((e) => {
                const sev = SEVERITY_META[e.severity];
                return (
                  <button
                    key={e.id}
                    type="button"
                    onClick={() => focusEvent(e)}
                    className="flex-shrink-0 text-left hover:underline focus:outline-none focus-visible:underline"
                  >
                    <span className={sev.text}>{sev.label}</span>{' '}
                    <span className="text-zinc-200">{e.title}</span>{' '}
                    <span className="text-zinc-500">{timeAgo(e.time)} ›</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
})
