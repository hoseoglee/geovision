import { useEffect, useState } from 'react';
import { Bell, BellOff, X, Check, ChevronRight, CircleCheck } from 'lucide-react';
import { useAlertStore } from '@/store/useAlertStore';
import { useAppStore } from '@/store/useAppStore';
import { useIntelStore, focusEvent, type IntelAlert } from '@/store/useIntelStore';
import { KindIcon, SEVERITY_META, timeAgo, SourceLinks, onActivate } from './intel/common';

/**
 * 알림 — 서버가 확인한 실제 사건(api/events/top) 중 심각/주의 등급이 새로 나타났을 때만.
 * 각 알림에 근거(출처 링크·교차 확인)를 함께 보여준다.
 */
function Evidence({ a }: { a: IntelAlert }) {
  const ev = a.event;
  return (
    <div className="mt-1 space-y-1" onClick={(e) => e.stopPropagation()}>
      {ev.confirmedBy.length > 0 && (
        <p className="flex items-start gap-1 text-[11px] text-[#34d399]">
          <CircleCheck size={11} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>교차 확인: {ev.confirmedBy.map((c) => c.title).join(', ')}</span>
        </p>
      )}
      <SourceLinks sources={ev.sources} />
    </div>
  );
}

function AlertItem({ a, toast = false }: { a: IntelAlert; toast?: boolean }) {
  const ack = useIntelStore((s) => s.acknowledgeAlert);
  const ev = a.event;
  const sev = SEVERITY_META[ev.severity] ?? SEVERITY_META.info;
  const go = () => { focusEvent(ev); ack(a.id); };
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={go}
      onKeyDown={onActivate(go)}
      aria-label={`${sev.label} 알림: ${ev.title}. 누르면 그곳으로 이동`}
      className={`relative flex gap-2 px-3 py-2 cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
        ${toast ? 'rounded-xl bg-zinc-900/92 backdrop-blur-md border border-white/15 shadow-xl' : 'border-b border-white/5 hover:bg-white/[0.04]'}
        ${a.acknowledged && !toast ? 'opacity-60' : ''}`}
    >
      <span className={`absolute left-0 top-2 bottom-2 w-1 rounded-r ${sev.bar}`} aria-hidden="true" />
      <KindIcon kind={ev.kind} className={`mt-0.5 shrink-0 ${sev.text}`} />
      <div className="flex-1 min-w-0">
        <div className="flex items-start gap-2">
          <p className="flex-1 text-[12.5px] leading-snug text-zinc-50">
            <span className={`${sev.text} mr-1`}>{sev.label}</span>{ev.title}
          </p>
          <span className="text-[10.5px] text-zinc-500 shrink-0">{timeAgo(ev.time)}</span>
        </div>
        <Evidence a={a} />
      </div>
      <div className="flex flex-col items-center gap-1 shrink-0">
        {!a.acknowledged && (
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); ack(a.id); }}
            onKeyDown={(e) => e.stopPropagation()}
            aria-label="확인했음으로 표시"
            className="p-0.5 text-zinc-500 hover:text-zinc-100"
          >
            {toast ? <X size={13} aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}
          </button>
        )}
        <ChevronRight size={12} aria-hidden="true" className="text-zinc-600" />
      </div>
    </div>
  );
}

export default function AlertPanel() {
  const [expanded, setExpanded] = useState(false);
  const alerts = useIntelStore((s) => s.alerts);
  const acknowledgeAll = useIntelStore((s) => s.acknowledgeAll);
  const muted = useAlertStore((s) => s.muted);
  const toggleMute = useAlertStore((s) => s.toggleMute);

  const regionOpen = useAppStore((s) => !!s.areaBriefingTarget);
  const historyOpen = useIntelStore((s) => s.historyOpen);
  const unread = alerts.filter((a) => !a.acknowledged);
  const hasCritical = unread.some((a) => a.event.severity === 'critical');

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setExpanded(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [expanded]);

  return (
    <>
      {/* 알림 버튼 — 오른쪽 위 */}
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        aria-label={`알림 ${unread.length}건${expanded ? ' 닫기' : ' 열기'}`}
        data-map-occluder="top"
        className={`fixed top-3 right-4 z-[46] flex items-center gap-1.5 h-10 px-3 rounded-xl backdrop-blur-md border text-[12px]
          focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
          ${hasCritical ? 'bg-zinc-900/90 border-[#ff453a]/60 text-[#ff453a]'
            : unread.length > 0 ? 'bg-zinc-900/90 border-[#ff9f0a]/50 text-[#ff9f0a]'
            : 'bg-zinc-900/85 border-white/15 text-zinc-300 hover:text-zinc-50'}`}
      >
        <Bell size={14} aria-hidden="true" />
        <span>알림</span>
        {unread.length > 0 && <span className="font-semibold tabular-nums">{unread.length}</span>}
      </button>

      {/* 새 알림 토스트 — 가장 최근 1건 */}
      {!expanded && !regionOpen && !historyOpen && unread.length > 0 && (
        <div className="fixed top-[84px] right-4 z-[46] w-[340px] max-w-[calc(100vw-2rem)] space-y-1.5 hidden md:block" aria-live="polite">
          <AlertItem a={unread[0]} toast />
          {unread.length > 1 && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="text-[11.5px] text-zinc-300 hover:text-zinc-50 px-2.5 py-1 rounded-md bg-zinc-900/85 border border-white/10"
            >
              새 알림 {unread.length - 1}건 더 보기 ›
            </button>
          )}
        </div>
      )}

      {expanded && (
        <div
          role="dialog"
          aria-label="알림 목록"
          className="fixed top-[84px] right-4 z-[55] w-[380px] max-w-[calc(100vw-2rem)] max-h-[70vh] flex flex-col
            bg-zinc-900/95 backdrop-blur-md border border-white/10 rounded-xl shadow-2xl"
        >
          <div className="flex items-center justify-between px-3 py-2 border-b border-white/10">
            <div>
              <p className="text-[13px] font-semibold text-zinc-50">알림</p>
              <p className="text-[10.5px] text-zinc-500">새로 확인된 심각·주의 사건만 알려드립니다</p>
            </div>
            <div className="flex items-center gap-1">
              <button type="button" onClick={toggleMute} aria-label={muted ? '알림 소리 켜기' : '알림 소리 끄기'}
                className="p-1 rounded text-zinc-400 hover:text-zinc-50 hover:bg-white/10">
                {muted ? <BellOff size={14} aria-hidden="true" /> : <Bell size={14} aria-hidden="true" />}
              </button>
              {unread.length > 0 && (
                <button type="button" onClick={acknowledgeAll}
                  className="text-[11px] px-2 py-0.5 rounded border border-white/10 text-zinc-300 hover:text-zinc-50">
                  모두 확인
                </button>
              )}
              <button type="button" onClick={() => setExpanded(false)} aria-label="알림 닫기 (Esc)"
                className="p-1 rounded text-zinc-400 hover:text-zinc-50 hover:bg-white/10">
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto">
            {alerts.length === 0
              ? <p className="text-[12.5px] text-zinc-500 text-center py-8">아직 알림이 없습니다.</p>
              : alerts.map((a) => <AlertItem key={a.id} a={a} />)}
          </div>
        </div>
      )}
    </>
  );
}
