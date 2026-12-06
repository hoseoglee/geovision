import { useEffect, useRef, useState } from 'react';
import { Search, X, ChevronRight } from 'lucide-react';
import { API, flyTo, focusEvent, useIntelStore } from '@/store/useIntelStore';
import { Spinner } from './common';

interface AskResult {
  answer: string;
  view: { lat: number; lng: number; altKm?: number } | null;
  layers: string[];
  eventIds: string[];
}

/** 위쪽 가운데 질문창 — "/" 로 포커스, Enter 로 질문, Esc 로 지우기 */
export default function AskBox() {
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<AskResult | null>(null);
  const [asked, setAsked] = useState('');
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const events = useIntelStore((s) => s.events);

  // "/" 단축키를 기존 검색창(KeyboardShortcuts)보다 먼저 받는다 — capture 단계에서 가로챔
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, []);

  useEffect(() => {
    if (!busy) return;
    setElapsed(0);
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [busy]);

  const cancel = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusy(false);
  };

  const submit = async () => {
    const text = q.trim();
    if (!text || busy) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setBusy(true);
    setError(null);
    setResult(null);
    setAsked(text);
    try {
      const res = await fetch(API('ask'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: text }),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`서버 응답 ${res.status}`);
      const body: AskResult = await res.json();
      const r = { answer: body.answer || '', view: body.view ?? null, layers: body.layers || [], eventIds: body.eventIds || [] };
      setResult(r);
      if (r.view) flyTo(r.view, r.layers);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setError(e instanceof Error ? e.message : '알 수 없는 오류');
    } finally {
      if (abortRef.current === ctrl) {
        abortRef.current = null;
        setBusy(false);
      }
    }
  };

  const clear = () => {
    cancel();
    setQ('');
    setResult(null);
    setError(null);
  };

  const linked = result ? result.eventIds.map((id) => events.find((e) => e.id === id)).filter(Boolean) : [];
  const showCard = busy || result || error;

  return (
    <div data-map-occluder="top" className="fixed top-3 left-3 right-[5.75rem] z-[45] md:left-1/2 md:right-auto md:-translate-x-1/2 md:w-[min(520px,calc(100vw-48rem))] md:min-w-[340px]">
      <form
        role="search"
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        className="flex items-center gap-2 h-10 px-3 rounded-xl bg-zinc-900/85 backdrop-blur-md border border-white/15
          focus-within:border-white/35 shadow-lg"
      >
        <Search size={15} aria-hidden="true" className="text-zinc-400 shrink-0" />
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); clear(); inputRef.current?.blur(); } }}
          placeholder="무엇이 궁금하세요? 예: 지금 대만해협 상황"
          title="무엇이 궁금하세요? 예: 지금 대만해협 상황"
          aria-label="세계 상황 질문하기"
          className="flex-1 min-w-0 bg-transparent text-[13.5px] text-zinc-50 placeholder:text-zinc-500 outline-none"
        />
        {q && !busy && (
          <button type="button" onClick={clear} aria-label="질문 지우기" className="text-zinc-500 hover:text-zinc-200">
            <X size={14} aria-hidden="true" />
          </button>
        )}
        <kbd className="hidden md:inline text-[10px] text-zinc-500 border border-white/10 rounded px-1">/</kbd>
        <button
          type="submit"
          disabled={!q.trim() || busy}
          className="text-[12px] px-2.5 py-1 rounded-md bg-white/10 text-zinc-100 hover:bg-white/20 disabled:opacity-40 disabled:hover:bg-white/10"
        >
          묻기
        </button>
      </form>

      {showCard && (
        <div
          role="region"
          aria-label="질문 답변"
          aria-live="polite"
          className="mt-2 rounded-xl bg-zinc-900/90 backdrop-blur-md border border-white/10 shadow-xl px-3.5 py-3 max-h-[50vh] overflow-y-auto"
        >
          <div className="flex items-start justify-between gap-2 mb-1">
            <p className="text-[11px] text-zinc-500 truncate">질문: {asked}</p>
            <button type="button" onClick={clear} aria-label="답변 닫기" className="text-zinc-500 hover:text-zinc-200 shrink-0">
              <X size={14} aria-hidden="true" />
            </button>
          </div>
          {busy && (
            <div className="flex items-center gap-2 text-[12.5px] text-zinc-300">
              <Spinner />
              <span>답을 찾는 중입니다… ({elapsed}초, 최대 1분)</span>
              <button type="button" onClick={cancel} className="ml-auto text-[11.5px] underline text-zinc-400 hover:text-zinc-100">취소</button>
            </div>
          )}
          {error && (
            <div role="alert" className="text-[12.5px] text-zinc-300">
              답을 받지 못했습니다. ({error})
              <button type="button" onClick={submit} className="ml-2 underline text-zinc-100">다시 묻기</button>
            </div>
          )}
          {result && (
            <>
              <p className="text-[13px] leading-relaxed text-zinc-100 whitespace-pre-line">
                {result.answer || '답변이 비어 있습니다.'}
              </p>
              {result.view && (
                <p className="mt-1.5 text-[11px] text-zinc-500">지도를 해당 지역으로 옮겼습니다.</p>
              )}
              {linked.length > 0 && (
                <div className="mt-2 space-y-1">
                  <p className="text-[11px] text-zinc-500">관련 사건</p>
                  {linked.map((ev) => ev && (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => focusEvent(ev)}
                      className="w-full flex items-center gap-2 text-left px-2 py-1 rounded-md bg-white/5 hover:bg-white/10 text-[12px] text-zinc-200"
                    >
                      <span className="truncate flex-1">{ev.title}</span>
                      <ChevronRight size={12} aria-hidden="true" className="text-zinc-500" />
                    </button>
                  ))}
                </div>
              )}
              {result.eventIds.length > linked.length && (
                <p className="mt-1 text-[11px] text-zinc-500">
                  지금 목록에 없는 사건 {result.eventIds.length - linked.length}건은 지난 7일 사건에서 찾아보실 수 있습니다.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
