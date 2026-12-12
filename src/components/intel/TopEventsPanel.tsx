import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, ChevronDown, RefreshCw, CircleCheck, X } from 'lucide-react';
import { useIntelStore, focusEvent, type IntelEvent } from '@/store/useIntelStore';
import {
  KindIcon, KIND_META, SEVERITY_META, timeAgo, staleDataLabel, clock, onActivate, Spinner, SourceLinks, NearbyCctvButtons,
} from './common';
import SatCompareButton from './SatCompareButton';
import { MarketImpact, MarketStrip } from '@/components/MarketImpact';

const POLL_MS = 2 * 60 * 1000;

/** 2분마다 api/events/top 을 갱신하는 헤드리스 훅 — 앱 전체에서 한 번만 호출 */
export function useTopEventsPolling() {
  const fetchTop = useIntelStore((s) => s.fetchTop);
  useEffect(() => {
    fetchTop();
    const id = setInterval(fetchTop, POLL_MS);
    return () => clearInterval(id);
  }, [fetchTop]);
}

function EventCard({ ev, rank }: { ev: IntelEvent; rank: number }) {
  const selected = useIntelStore((s) => s.selectedEventId === ev.id);
  const [open, setOpen] = useState(false);
  const sev = SEVERITY_META[ev.severity] ?? SEVERITY_META.info;
  const go = () => focusEvent(ev);
  const stale = staleDataLabel(ev);
  const when = stale ?? timeAgo(ev.time);
  const detailsId = `ev-details-${ev.id}`;

  // 접기/펴기는 카드 이동과 별개 동작 — 카드의 onClick·onKeyDown 으로 번지지 않게
  const detailsBtn = (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={detailsId}
      aria-label={open ? '자세한 내용 접기' : '자세한 내용 보기'}
      title={open ? '접기' : '자세히'}
      onClick={(e) => { e.stopPropagation(); setOpen((v) => !v); }}
      onKeyDown={(e) => e.stopPropagation()}
      className="ml-auto shrink-0 -mr-1 w-6 h-6 inline-flex items-center justify-center rounded text-zinc-400
        hover:text-zinc-100 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
    >
      <ChevronDown size={13} aria-hidden="true" className={`transition-transform ${open ? 'rotate-180' : ''}`} />
    </button>
  );
  const hasConfirm = ev.confirmedBy.length > 0;

  return (
    <li
      role="button"
      tabIndex={0}
      aria-label={`${rank}위 ${ev.title}${ev.topic ? `, ${ev.topic}` : ''}, ${sev.label}, ${when}. 누르면 그곳으로 이동합니다`}
      onClick={go}
      onKeyDown={onActivate(go)}
      className={`group relative flex rounded-lg overflow-hidden border cursor-pointer transition-colors
        focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
        ${selected ? 'bg-white/[0.14] border-white/40 ring-1 ring-white/20' : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'}`}
    >
      <span className={`w-1 shrink-0 ${sev.bar}`} aria-hidden="true" />
      <div className="flex-1 min-w-0 px-2.5 py-1.5">
        <div className="flex items-start gap-2">
          <KindIcon kind={ev.kind} className={`mt-0.5 shrink-0 ${sev.text}`} />
          <div className="flex-1 min-w-0">
            <p className="text-[12.5px] leading-[1.35] text-zinc-50 font-medium line-clamp-2">{ev.title}</p>
            {/* 무슨 일인지 한 줄 — 제목(장소)·숫자만으로는 내용을 알 수 없다 */}
            {ev.topic && (
              <p className={`text-[12px] leading-[1.4] line-clamp-2 mt-0.5 ${ev.topicAuto ? 'text-zinc-400' : 'text-zinc-200'}`} title={ev.topic}>
                {ev.topicAuto && <span className="text-zinc-500">AI 요약 준비 중 · </span>}{ev.topic}
              </p>
            )}
            <div className="flex items-center gap-1 min-w-0">
              <p data-meta className="flex-1 min-w-0 text-[11px] leading-[1.45] py-px text-zinc-400 [word-break:keep-all]">
                {/* 제목에 이미 유형 이름이 들어 있으면("보도 급증 — …", "호르무즈 해협 통항 −52%") 같은 말을 되풀이하지 않는다 */}
                {!ev.title.includes(KIND_META[ev.kind]?.label ?? ev.kind) && <>{KIND_META[ev.kind]?.label ?? ev.kind} ·{' '}</>}
                {stale
                  ? <span className="text-zinc-400" title="진행 중인 상황 — 원본 자료가 주기적으로 늦게 공개됩니다">{stale}</span>
                  : when}
                {' '}· 중요도 {Math.round(ev.score)}
              </p>
              {!hasConfirm && detailsBtn}
            </div>
          </div>
          <ChevronRight size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-zinc-500 group-hover:text-zinc-200" />
        </div>

        {hasConfirm && (
          <div className="flex items-center gap-1 min-w-0 pl-[22px]">
            <span
              className="inline-flex items-center gap-1 min-w-0 px-1.5 py-px rounded bg-[#34d399]/10 border border-[#34d399]/30 text-[10.5px] text-[#34d399]"
              title={ev.confirmedBy.map((c) => c.title).join('\n')}
            >
              <CircleCheck size={10} aria-hidden="true" className="shrink-0" />
              <span className="truncate">교차 확인 {ev.confirmedBy.length}건</span>
            </span>
            {detailsBtn}
          </div>
        )}

        {open && (
          <div id={detailsId} className="mt-1 space-y-1.5" onClick={(e) => e.stopPropagation()}>
            {ev.summary && <p className="text-[12px] leading-relaxed text-zinc-300">{ev.summary}</p>}
            <div>
              <p className="text-[10.5px] text-zinc-500 mb-0.5">근거</p>
              <SourceLinks sources={ev.sources} />
              <p className="text-[11px] text-zinc-400 mt-0.5">
                교차 확인: {ev.confirmedBy.map((c) => c.title).join(', ')}
              </p>
            </div>
            {ev.kind === 'chokepoint' && <MarketImpact />}
            <NearbyCctvButtons lat={ev.lat} lng={ev.lng} />
            <SatCompareButton target={{ lat: ev.lat, lng: ev.lng, label: ev.title, kind: ev.kind, eventTime: ev.time }} />
          </div>
        )}
      </div>
    </li>
  );
}

/** "지금 중요한 사건" 목록 — 첫 화면 */
const FOLD_N = 4;

export default function TopEventsPanel({ compact = false, expanded = false }: { compact?: boolean; expanded?: boolean }) {
  // 사건 카드가 왼쪽 패널을 다 차지해 아래 메뉴(지도에 표시·더 보기)가 밀려나던 문제 — 기본은 상위 몇 건만
  // (별도 카드로 띄울 때는 자리가 넉넉하니 처음부터 전부)
  const [showAll, setShowAll] = useState(expanded);
  // 카드에서는 세계/한국을 골라 본다(선택 기억). 폰 시트(compact)는 예전처럼 둘 다
  const [scope, setScopeState] = useState<'world' | 'kr'>(() => {
    try { return localStorage.getItem('gv.eventsScope') === 'kr' ? 'kr' : 'world'; } catch { return 'world'; }
  });
  const setScope = (v: 'world' | 'kr') => { setScopeState(v); try { localStorage.setItem('gv.eventsScope', v); } catch { /* 무시 */ } };
  const showWorld = !expanded || scope === 'world';
  const showKr = !expanded || scope === 'kr';
  const selectedId = useIntelStore((s) => s.selectedEventId);
  const collapse = () => {
    setShowAll(false);
    // 접으면 목록이 짧아져 보던 자리가 사라지므로 목록 머리로 되돌린다
    requestAnimationFrame(() => document.getElementById('top-events-title')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const events = useIntelStore((s) => s.events);
  const domestic = useIntelStore((s) => s.domestic);
  const loading = useIntelStore((s) => s.loading);
  const error = useIntelStore((s) => s.error);
  const lastCheckedAt = useIntelStore((s) => s.lastCheckedAt);
  const fetchTop = useIntelStore((s) => s.fetchTop);
  const critical = events.filter((e) => e.severity === 'critical').length;
  const warning = events.filter((e) => e.severity === 'warning').length;

  return (
    <section aria-labelledby="top-events-title">
      <div className={`flex items-center ${expanded ? 'mb-2.5' : 'mb-1.5'} ${compact ? 'justify-end' : 'justify-between'}`}>
        <h3 id="top-events-title" className={compact || expanded ? 'sr-only' : 'text-[13px] font-semibold text-zinc-100'}>지금 중요한 사건</h3>
        {expanded && (
        <div role="tablist" aria-label="사건 범위" className="inline-flex p-0.5 rounded-lg bg-white/[0.06] border border-white/10">
          {([['world', '세계', events.length], ['kr', '한국', domestic.length]] as const).map(([id, label, n]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={scope === id}
              onClick={() => setScope(id)}
              className={`px-3.5 py-1 rounded-md text-[12.5px] transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                ${scope === id ? 'bg-white/15 text-zinc-50 font-semibold' : 'text-zinc-400 hover:text-zinc-100'}`}
            >
              {label} <span className="text-[11px] font-normal text-zinc-400">{n}</span>
            </button>
          ))}
        </div>
      )}
        {/* 펼친 채 위쪽을 보던 사람이 목록 끝까지 내려가지 않고 접을 수 있게 */}
        {showAll && (
          <button
            type="button"
            onClick={collapse}
            aria-label="사건 목록 접기"
            className="ml-auto mr-3 inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full border border-white/20 text-[11px] text-zinc-200 hover:text-zinc-50 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
          >
            접기 <ChevronDown size={11} aria-hidden="true" className="rotate-180" />
          </button>
        )}
        <button
          type="button"
          onClick={() => fetchTop()}
          disabled={loading}
          aria-label="사건 목록 새로고침"
          className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-100 disabled:opacity-50"
        >
          {loading ? <Spinner /> : <RefreshCw size={11} aria-hidden="true" />}
          {lastCheckedAt ? `${clock(lastCheckedAt)} 확인` : '확인 중'}
        </button>
      </div>

      {/* 실제 사건 수로 계산한 한 줄 상황 — 예전 THREAT ASSESSMENT 대체 */}
      {showWorld && events.length > 0 && !compact && (
        <p className="text-[11.5px] text-zinc-400 mb-2">
          {critical > 0 && <span className="text-[#ff453a]">심각 {critical}건</span>}
          {critical > 0 && warning > 0 && ' · '}
          {warning > 0 && <span className="text-[#ff9f0a]">주의 {warning}건</span>}
          {critical === 0 && warning === 0 && <span>큰 위험 신호는 없습니다</span>}
          <span className="text-zinc-500"> · 누르면 그곳으로 이동합니다</span>
        </p>
      )}

      {showWorld && error && events.length === 0 && (
        <div role="alert" className="rounded-lg border border-[#ff453a]/30 bg-[#ff453a]/5 px-3 py-2 text-[12px] text-zinc-300">
          사건 목록을 불러오지 못했습니다. ({error})
          <button type="button" onClick={() => fetchTop()} className="ml-2 underline text-zinc-100">다시 시도</button>
        </div>
      )}
      {showWorld && error && events.length > 0 && (
        <p className="text-[11px] text-[#ff9f0a] mb-1">최신 정보를 받지 못해 이전 목록을 보여드립니다.</p>
      )}

      {showWorld && !error && events.length === 0 && (loading || !lastCheckedAt) && (
        <ul className="space-y-1.5" aria-busy="true" aria-label="사건 불러오는 중">
          {[0, 1, 2].map((i) => (
            <li key={i} className="h-12 rounded-lg bg-white/[0.04] animate-pulse" />
          ))}
        </ul>
      )}

      {showWorld && !error && events.length === 0 && !loading && lastCheckedAt && (
        <div className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-3 text-center">
          <p className="text-[12.5px] text-zinc-300">지금 큰 사건이 없습니다</p>
          <p className="text-[11px] text-zinc-500 mt-0.5">{clock(lastCheckedAt)}에 확인했습니다. 2분마다 다시 확인합니다.</p>
        </div>
      )}

      {showWorld && events.length > 0 && (
        <>
          <ol className="space-y-1">
            {events.map((ev, i) => (i < FOLD_N || showAll || ev.id === selectedId) && (
              <EventCard key={ev.id} ev={ev} rank={i + 1} />
            ))}
          </ol>
          {events.length > FOLD_N && (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => (showAll ? collapse() : setShowAll(true))}
              className="mt-1.5 w-full min-h-[32px] inline-flex items-center justify-center gap-1 rounded-lg border border-white/15 bg-white/[0.03] text-[12px] text-zinc-200 hover:text-zinc-50 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
            >
              {showAll ? '접기' : `나머지 ${events.length - FOLD_N}건 더 보기`}
              <ChevronDown size={13} aria-hidden="true" className={showAll ? 'rotate-180 transition-transform' : 'transition-transform'} />
            </button>
          )}
        </>
      )}
      {expanded && scope === 'kr' && domestic.length === 0 && (
        <p className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-3 text-center text-[12.5px] text-zinc-300">
          최근 24시간 동안 국내 재난문자·기상특보·지진이 없습니다
        </p>
      )}
      {showKr && domestic.length > 0 && (
        <div className={expanded ? '' : 'mt-3'} role="group" aria-labelledby="kr-events-title">
          <h3 id="kr-events-title" className="text-[13px] font-semibold text-zinc-50 mb-1">
            {expanded ? <span className="text-[11.5px] font-normal text-zinc-400">최근 24시간 재난문자·특보·지진 · 누르면 그곳으로 이동합니다</span>
              : <>우리나라 <span className="text-[11.5px] font-normal text-zinc-400">· 최근 24시간 재난문자·특보·지진</span></>}
          </h3>
          <ul className="space-y-1">
            {domestic.map((ev) => {
              const sev = SEVERITY_META[ev.severity] ?? SEVERITY_META.info;
              const go = () => focusEvent(ev);
              return (
                <li
                  key={ev.id}
                  role="button"
                  tabIndex={0}
                  onClick={go}
                  onKeyDown={onActivate(go)}
                  aria-label={`${ev.title}, ${timeAgo(ev.time)}. 누르면 그곳으로 이동합니다`}
                  className={`relative flex items-center gap-2 pl-3.5 pr-2.5 py-1.5 rounded-lg overflow-hidden border cursor-pointer transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                    ${ev.id === selectedId ? 'bg-white/[0.12] border-white/30' : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'}`}
                >
                  {/* 위 목록과 같은 심각도 색 막대 */}
                  <span className={`absolute left-0 top-0 bottom-0 w-1 ${sev.bar}`} aria-hidden="true" />
                  <KindIcon kind={ev.kind} className={`shrink-0 ${sev.text}`} />
                  <span className="flex-1 min-w-0 truncate text-[12.5px] text-zinc-100">{ev.title}</span>
                  <span className="text-[11px] text-zinc-500 shrink-0">{timeAgo(ev.time)}</span>
                  <ChevronRight size={13} aria-hidden="true" className="text-zinc-500 shrink-0" />
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {!compact && <MarketStrip />}
    </section>
  );
}

/**
 * PC 왼쪽 패널의 "지금 중요한 사건" 한 줄 (2026-12-12 — 사건 목록이 패널을 너무 많이 차지).
 * 누르면 지도 위에 별도 카드로 목록을 띄운다. 열림 상태는 기억한다.
 */
const CARD_KEY = 'gv.eventsCardOpen';
export function TopEventsLauncher() {
  const events = useIntelStore((s) => s.events);
  const domestic = useIntelStore((s) => s.domestic);
  const loading = useIntelStore((s) => s.loading);
  const [open, setOpen] = useState(() => {
    try { return localStorage.getItem(CARD_KEY) === '1'; } catch { return false; }
  });
  const [left, setLeft] = useState(332);
  const btnRef = useRef<HTMLButtonElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const critical = events.filter((e) => e.severity === 'critical').length;
  const warning = events.filter((e) => e.severity === 'warning').length;
  const top = events[0];

  const setOpenSaved = (v: boolean) => {
    setOpen(v);
    try { localStorage.setItem(CARD_KEY, v ? '1' : '0'); } catch { /* 저장 못 해도 동작은 그대로 */ }
  };
  const close = () => { setOpenSaved(false); requestAnimationFrame(() => btnRef.current?.focus()); };

  // 카드는 왼쪽 패널 바로 오른쪽에 붙인다(패널을 접으면 왼쪽 끝으로)
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const panel = btnRef.current?.closest('[data-map-occluder="left"]') as HTMLElement | null;
      const r = (panel ?? btnRef.current)?.getBoundingClientRect();
      setLeft(r && r.width > 0 ? Math.round(r.right + 12) : 12);
    };
    place();
    window.addEventListener('resize', place);
    const t = setInterval(place, 600); // 패널 접기·펼치기 애니메이션 따라가기
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    requestAnimationFrame(() => closeRef.current?.focus());
    return () => { window.removeEventListener('resize', place); clearInterval(t); window.removeEventListener('keydown', onKey); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        onClick={() => (open ? close() : setOpenSaved(true))}
        aria-expanded={open}
        aria-controls="top-events-card"
        className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
          ${open ? 'bg-white/[0.12] border-white/30' : 'bg-white/[0.04] border-white/10 hover:bg-white/[0.08]'}`}
      >
        <span className="flex items-center gap-2">
          <span className="text-[13px] font-semibold text-zinc-50">지금 중요한 사건</span>
          <span className="text-[11.5px]">
            {critical > 0 && <span className="text-[#ff453a]">심각 {critical}</span>}
            {critical > 0 && warning > 0 && <span className="text-zinc-500"> · </span>}
            {warning > 0 && <span className="text-[#ff9f0a]">주의 {warning}</span>}
            {domestic.length > 0 && <span className="text-zinc-400"> · 국내 {domestic.length}</span>}
          </span>
          <span className="ml-auto text-[11px] text-zinc-400 shrink-0">{open ? '닫기' : '목록 보기'}</span>
          <ChevronRight size={14} aria-hidden="true" className={`text-zinc-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
        <span className="block mt-1 text-[12px] text-zinc-300 truncate">
          {top ? <>1위 · {top.title}</> : loading ? '불러오는 중…' : '지금 큰 사건이 없습니다'}
        </span>
      </button>
      {open && createPortal(
        <div
          id="top-events-card"
          role="dialog"
          aria-label="지금 중요한 사건"
          className="hidden md:flex fixed z-40 top-16 w-[380px] max-h-[calc(100vh-120px)] flex-col rounded-2xl border border-white/15 bg-zinc-950/90 backdrop-blur-xl shadow-2xl"
          style={{ left }}
        >
          <div className="flex items-center px-4 pt-3 pb-1">
            <h2 className="flex-1 text-[14px] font-semibold text-zinc-50">지금 중요한 사건</h2>
            <button
              ref={closeRef}
              type="button"
              onClick={close}
              aria-label="사건 카드 닫기 (Esc)"
              className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-50 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto px-4 pb-4 pt-1 scrollbar-thin scrollbar-thumb-zinc-700">
            <TopEventsPanel expanded />
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
