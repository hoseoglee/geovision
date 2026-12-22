import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';

// 창을 가득 채워 보는 중이면 그것을 끝내는 함수 — 폰 뒤로가기가 재생 창보다 먼저 닫게(PublicApp)
let fillExit: (() => void) | null = null;
const fillSubs = new Set<() => void>();
const setFillExit = (f: (() => void) | null) => { fillExit = f; fillSubs.forEach((s) => s()); };
export const closeFill = () => fillExit?.();
export const useFillOpen = () => useSyncExternalStore((f) => { fillSubs.add(f); return () => { fillSubs.delete(f); }; }, () => !!fillExit);

/** 요소 하나를 크게 보기 (2026-12-23). size 가 있으면 크게 보는 중 — 플레이어 크기를 그 값으로 준다.
 *  아이폰처럼 전체화면 기능이 없거나 브라우저가 막으면 브라우저 창을 가득 채우는 것으로 대신한다(fill=true → 화면 고정은 쓰는 쪽에서) */
export function useFullscreen<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [mode, setMode] = useState<null | 'native' | 'fill'>(null);
  const [, redraw] = useState(0);
  useEffect(() => {
    const on = () => setMode((m) => (ref.current && document.fullscreenElement === ref.current ? 'native' : m === 'fill' ? 'fill' : null));
    document.addEventListener('fullscreenchange', on);
    return () => document.removeEventListener('fullscreenchange', on);
  }, []);
  useEffect(() => {
    if (!mode) return;
    const onSize = () => redraw((n) => n + 1);
    // 뒤의 창까지 같이 닫히지 않게 먼저 받아 멈춘다
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && mode === 'fill') { e.stopImmediatePropagation(); setMode(null); } };
    window.addEventListener('resize', onSize);
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('resize', onSize); window.removeEventListener('keydown', onKey, true); };
  }, [mode]);
  useEffect(() => {
    if (mode !== 'fill') return;
    setFillExit(() => setMode(null));
    return () => setFillExit(null);
  }, [mode]);
  const enter = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    if (!document.fullscreenEnabled || !el.requestFullscreen) { setMode('fill'); return; }
    el.requestFullscreen().catch(() => setMode('fill'));
  }, []);
  const exit = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    setMode(null);
  }, []);
  return { ref, size: mode ? { w: window.innerWidth, h: window.innerHeight } : null, fill: mode === 'fill', enter, exit };
}
