/**
 * 공개판 '지금 로그인한 사람' (2026-12-18) — /api/me 를 한 번만 불러 여러 화면이 같이 쓴다.
 * admin: 관리자 메뉴를 보일지. 관리자가 막은 계정이면 서버가 쿠키를 지우고 blocked 를 돌려준다 → 첫 화면으로.
 */
import { useSyncExternalStore } from 'react';
import { PUBLIC } from '@/publicMode';

export type Me = { sub: string; name?: string; email?: string; picture?: string; provider?: string; admin?: boolean };
type State = { loaded: boolean; me: Me | null };

let state: State = { loaded: false, me: null };
let started: Promise<Me | null> | null = null;
const subs = new Set<() => void>();

export function loadMe(): Promise<Me | null> {
  if (!PUBLIC) return Promise.resolve(null);
  started ??= fetch('/api/me', { credentials: 'same-origin' })
    .then((r) => r.json())
    .then((d) => {
      if (d.blocked) { location.href = '/?login_error=blocked'; return null; }
      return (d.user as Me) || null;
    })
    .catch(() => null)
    .then((me) => { state = { loaded: true, me }; subs.forEach((f) => f()); return me; });
  return started;
}

export function useMe(): State {
  return useSyncExternalStore(
    (f) => { subs.add(f); void loadMe(); return () => { subs.delete(f); }; },
    () => state,
  );
}
