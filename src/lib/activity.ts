/**
 * 공개판 이용 기록 (2026-12-18 사용자 요청: 관리자가 '누가 어느 카메라를 보고 무엇을 찾았는지' 보기).
 * 화면에서 일어난 일을 모아 두었다가 몇 분마다·화면을 떠날 때 한 번에 /api/activity 로 보낸다(저장 횟수 줄이기).
 * hermes 쪽에서는 아무것도 하지 않는다. 개인정보처리방침(public-site/landing/privacy.html)에 적힌 범위만 모은다.
 */
import { useEffect, useRef } from 'react';
import { PUBLIC } from '@/publicMode';
import { getSelectedCCTV, getMultiCCTVs, subscribeSelectedCCTV, subscribeMultiCCTVs, type CCTVData } from '@/providers/CCTVProvider';
import { loadMe } from './me';

type Ev = Record<string, unknown> & { t: 'open' | 'cam' | 'search' | 'route'; at: number };
const FLUSH_MS = 3 * 60_000;
let queue: Ev[] = [];
let on = false;

function push(e: Omit<Ev, 'at'>) {
  if (!PUBLIC) return;
  queue.push({ ...e, at: Date.now() } as Ev);
  if (queue.length >= 150) flush();
}

function flush(beacon = false) {
  if (!on || !queue.length) return;
  const body = JSON.stringify({ events: queue.splice(0, 200) });
  if (beacon && navigator.sendBeacon) {
    navigator.sendBeacon('/api/activity', new Blob([body], { type: 'application/json' }));
    return;
  }
  fetch('/api/activity', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
}

/** 카메라를 하나 새로 화면에 띄웠다 — 같은 카메라를 연달아 다시 띄운 것은 한 번만 */
let lastCam = '';
let lastCamAt = 0;
export function trackCam(c: CCTVData, via: string) {
  if (c.id === lastCam && Date.now() - lastCamAt < 10 * 60_000) return;
  lastCam = c.id; lastCamAt = Date.now();
  push({ t: 'cam', id: c.id, name: c.name, city: c.city, country: c.country, lat: c.lat, lng: c.lng, kind: c.type, via });
}

let lastQ = '';
export function trackSearch(q: string, where: string, n?: number) {
  const s = q.trim();
  if (s.length < 2 || `${where}:${s}` === lastQ) return;
  lastQ = `${where}:${s}`;
  push({ t: 'search', q: s, where, n });
}

export function trackRoute(from: string, to: string, km?: number) {
  push({ t: 'route', from: from.trim() || '(내 위치)', to: to.trim(), km });
}

/** 목록 검색창처럼 칠 때마다 바뀌는 검색어 — 2.5초 멈추면 한 번 기록 */
export function useTrackTyping(q: string, where: string) {
  const timer = useRef<number>();
  useEffect(() => {
    if (!PUBLIC) return;
    window.clearTimeout(timer.current);
    if (q.trim().length >= 2) timer.current = window.setTimeout(() => trackSearch(q, where), 2500);
    return () => window.clearTimeout(timer.current);
  }, [q, where]);
}

/** 앱 시작 때 한 번 — 로그인한 사람만 기록한다 */
export function startActivity(lang: string) {
  if (!PUBLIC || on) return;
  void loadMe().then((me) => {
    if (!me) return;
    on = true;
    push({ t: 'open', lang, w: window.innerWidth, h: window.innerHeight });
    let seen = new Set<string>();
    const check = () => {
      const multi = getMultiCCTVs();
      const now = multi.length ? multi : getSelectedCCTV() ? [getSelectedCCTV()!] : [];
      for (const c of now) if (!seen.has(c.id)) trackCam(c, multi.length ? 'list' : 'map');
      seen = new Set(now.map((c) => c.id));
    };
    subscribeSelectedCCTV(check);
    subscribeMultiCCTVs(check);
    check();
    window.setInterval(() => flush(), FLUSH_MS);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(true); });
    window.addEventListener('pagehide', () => flush(true));
  });
}
