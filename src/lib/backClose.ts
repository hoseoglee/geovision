import { useEffect, useRef } from 'react';

/**
 * 폰 뒤로가기 = 열린 창 닫기 (2026-12-23). 예전엔 목록·영상을 보다가 뒤로를 누르면 지도에서 통째로 나가 버렸다.
 * 무언가 열려 있는 동안 방문 기록을 한 칸 쌓아 두고, 뒤로가 오면 맨 위 창(closeTop)만 닫는다.
 */
export function useBackClose(openCount: number, closeTop: () => void) {
  const pushed = useRef(false);
  const ignore = useRef(false);
  const closeRef = useRef(closeTop);
  closeRef.current = closeTop;
  useEffect(() => {
    const onPop = () => {
      if (ignore.current) { ignore.current = false; return; }
      if (!pushed.current) return;
      pushed.current = false;
      closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => {
    if (!window.matchMedia('(max-width: 767px)').matches) return;
    if (openCount > 0) {
      if (!pushed.current) { history.pushState({ gv: 'open' }, ''); pushed.current = true; }
      return;
    }
    if (!pushed.current) return;
    // X 로 닫았으면 쌓아 둔 칸을 되돌린다. 곧바로 다른 창을 여는 경우가 있어 잠깐 기다린다
    const timer = setTimeout(() => { pushed.current = false; ignore.current = true; history.back(); }, 250);
    return () => clearTimeout(timer);
  }, [openCount]);
}
