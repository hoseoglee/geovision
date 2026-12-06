import { useEffect, useMemo, useRef, useState } from 'react';
import { X, RefreshCw } from 'lucide-react';
import { API, focusEvent, useIntelStore, type IntelEvent } from '@/store/useIntelStore';
import { KindIcon, KIND_META, SEVERITY_META, Spinner, onActivate } from './common';

const DAY = 24 * 3600 * 1000;

function dayLabel(ts: number) {
  const d = new Date(ts);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - new Date(d).setHours(0, 0, 0, 0)) / DAY);
  const md = d.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
  if (diff === 0) return `오늘 · ${md}`;
  if (diff === 1) return `어제 · ${md}`;
  return md;
}

function when(ts: number) {
  return new Date(ts).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** 지난 7일 사건 — 슬라이더로 "그 시점까지" 일어난 사건만 본다 (예전 PLAYBACK 대체) */
export default function HistoryPanel() {
  const open = useIntelStore((s) => s.historyOpen);
  const setOpen = useIntelStore((s) => s.setHistoryOpen);
  const [items, setItems] = useState<IntelEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [range, setRange] = useState<{ from: number; to: number } | null>(null);
  const [cursor, setCursor] = useState(0);
  const [reload, setReload] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const to = Date.now();
    const from = to - 7 * DAY;
    setRange({ from, to });
    setCursor(to);
    setLoading(true);
    setError(null);
    const ctrl = new AbortController();
    fetch(API(`history/events?from=${from}&to=${to}`), { signal: ctrl.signal })
      .then((r) => { if (!r.ok) throw new Error(`서버 응답 ${r.status}`); return r.json(); })
      .then((b) => setItems((b.items || []).map((e: IntelEvent) => ({ ...e, sources: e.sources || [], confirmedBy: e.confirmedBy || [], layers: e.layers || [] }))))
      .catch((e) => { if (e.name !== 'AbortError') setError(e.message); })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [open, reload]);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  const t = (e: IntelEvent) => e.firstSeen ?? e.time;
  const visible = useMemo(
    () => items.filter((e) => t(e) <= cursor).sort((a, b) => t(b) - t(a)),
    [items, cursor],
  );
  const byDay = useMemo(() => {
    const m = new Map<string, IntelEvent[]>();
    for (const e of visible) {
      const k = dayLabel(t(e));
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(e);
    }
    return [...m.entries()];
  }, [visible]);

  if (!open) return null;

  return (
    <aside
      aria-label="지난 7일 사건"
      className="fixed z-50 flex flex-col bg-zinc-900/92 backdrop-blur-md border border-white/10 shadow-2xl
        inset-x-2 bottom-2 max-h-[75vh] rounded-2xl
        md:inset-x-auto md:left-[21rem] md:bottom-auto md:top-16 md:w-[380px] md:max-h-[calc(100vh-6rem)] md:rounded-xl"
    >
      <div className="flex items-start gap-2 px-4 pt-3 pb-2 border-b border-white/10">
        <div className="flex-1">
          <h2 className="text-[14px] font-semibold text-zinc-50">지난 7일 사건</h2>
          <p className="text-[11px] text-zinc-500">막대를 움직이면 그 시점까지 일어난 사건만 보입니다</p>
        </div>
        <button ref={closeRef} type="button" onClick={() => setOpen(false)} aria-label="지난 7일 사건 닫기 (Esc)"
          className="p-1 rounded-md text-zinc-400 hover:text-zinc-50 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
          <X size={15} aria-hidden="true" />
        </button>
      </div>

      {range && (
        <div className="px-4 py-2.5 border-b border-white/10">
          <input
            type="range"
            min={range.from}
            max={range.to}
            step={3600 * 1000}
            value={cursor}
            onChange={(e) => setCursor(Number(e.target.value))}
            aria-label="보고 싶은 시점"
            aria-valuetext={when(cursor)}
            className="w-full accent-zinc-200"
          />
          <div className="flex justify-between text-[10.5px] text-zinc-500">
            <span>7일 전</span>
            <span className="text-zinc-200">{cursor >= range.to - 3600 * 1000 ? '지금까지' : `${when(cursor)}까지`} · {visible.length}건</span>
            <span>지금</span>
          </div>
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-4 py-3">
        {loading && <p className="flex items-center gap-2 text-[12.5px] text-zinc-300"><Spinner /> 기록을 불러오는 중…</p>}
        {error && !loading && (
          <p role="alert" className="text-[12.5px] text-zinc-300">
            기록을 불러오지 못했습니다. ({error})
            <button type="button" onClick={() => setReload((k) => k + 1)} className="ml-2 inline-flex items-center gap-1 underline text-zinc-100">
              <RefreshCw size={11} aria-hidden="true" /> 다시 시도
            </button>
          </p>
        )}
        {!loading && !error && visible.length === 0 && (
          <p className="text-[12.5px] text-zinc-500">이 기간에 기록된 사건이 없습니다.</p>
        )}
        {byDay.map(([day, list]) => (
          <section key={day} className="mb-3">
            <h3 className="sticky top-0 bg-zinc-900/95 py-1 text-[11.5px] font-medium text-zinc-400">{day} · {list.length}건</h3>
            <ul className="space-y-1">
              {list.map((ev) => {
                const sev = SEVERITY_META[ev.severity] ?? SEVERITY_META.info;
                const go = () => focusEvent(ev);
                return (
                  <li key={ev.id} role="button" tabIndex={0} onClick={go} onKeyDown={onActivate(go)}
                    aria-label={`${ev.title}, ${when(t(ev))}. 이동`}
                    className="flex items-center gap-2 px-2 py-1.5 rounded-md bg-white/[0.04] hover:bg-white/[0.08] cursor-pointer
                      focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
                    <span className={`w-1 self-stretch rounded ${sev.bar}`} aria-hidden="true" />
                    <KindIcon kind={ev.kind} className={`shrink-0 ${sev.text}`} />
                    <span className="flex-1 min-w-0">
                      <span className="block truncate text-[12px] text-zinc-200">{ev.title}</span>
                      <span className="block text-[10.5px] text-zinc-500">{KIND_META[ev.kind]?.label} · {new Date(t(ev)).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</span>
                    </span>
                    <span className="text-zinc-500 text-[12px]" aria-hidden="true">›</span>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </aside>
  );
}
