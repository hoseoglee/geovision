/*
 * 개인별 CCTV 즐겨찾기 (2026-12-18 사용자 요청 "Geovision에 개인별 즐겨찾기 기능도 넣어줘").
 *
 * 예전엔 이 기기 브라우저(localStorage)에 카메라 id 만 남겨, 폰·PC·다른 사람과 따로 놀고 목록 화면도 없었다.
 * 이제 로그인한 계정 단위로 서버에 저장한다 — 공개판: Vercel /api/favorites (구글 등 가입 계정별),
 * hermes: geovision 서버 /geovision/api/favorites (게이트웨이 로그인한 주인 1명).
 * 이 기기 저장은 서버가 응답하지 않을 때 쓰는 사본일 뿐이다.
 *
 * 합치는 규칙: 이 기기에서 처음 서버와 맞출 때만 '기기에 있던 것 + 서버'를 합치고(예전 기기 즐겨찾기를 잃지 않게),
 * 그 뒤로는 서버가 기준이다(다른 기기에서 뺀 것이 이 기기 사본 때문에 되살아나지 않게).
 * 같은 기기에서 다른 계정으로 바뀌면 앞 사람 목록은 버린다.
 */
import { PUBLIC } from '@/publicMode';
import type { CCTVData } from './CCTVProvider';

export type FavCam = {
  id: string; name: string; city: string; country: string; lat: number; lng: number;
  /** 넣은 시각(ms) */ at: number;
  /** 넣을 때의 카메라 정보 — 지도에 아직 안 받은 먼 지역이어도 바로 열 수 있게 */ cam?: CCTVData;
};
export type FavSync = 'loading' | 'account' | 'local';

export const FAV_MAX = 300;
const API = PUBLIC ? '/api/favorites' : `${import.meta.env.BASE_URL}api/favorites`;
const KEY = 'gv.favs.v2';
const OLD_KEY = 'geovision-cctv-favorites'; // 예전: id 목록만

type Saved = { user: string | null; items: FavCam[] };

function loadLocal(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null') as Saved | null;
    if (v && Array.isArray(v.items)) return v;
  } catch { /* 깨진 값 */ }
  // 예전 저장값(id 만) — 이름·위치는 카메라 목록이 들어오면 채운다(fillFromCams)
  try {
    const ids = JSON.parse(localStorage.getItem(OLD_KEY) || '[]') as string[];
    if (Array.isArray(ids) && ids.length) {
      return { user: null, items: ids.filter((x) => typeof x === 'string').map((id) => ({ id, name: '', city: '', country: '', lat: NaN, lng: NaN, at: 0 })) };
    }
  } catch { /* 없음 */ }
  return { user: null, items: [] };
}

let state: Saved = loadLocal();
let sync: FavSync = 'loading';
let ver = 0;
const listeners = new Set<() => void>();
function emit() {
  ver++;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 가득 참 */ }
  listeners.forEach((f) => f());
}

export const subscribeFavs = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
export const getFavs = () => state.items;
export const getFavSync = () => sync;
export const getFavVer = () => ver;
export const isFav = (id: string) => state.items.some((f) => f.id === id);

function toFav(c: CCTVData): FavCam {
  return { id: c.id, name: c.name || '', city: c.city || '', country: c.country || '', lat: c.lat, lng: c.lng, at: Date.now(), cam: c };
}

// ── 서버에 쓰기 — 잇달아 누르면 마지막 것만 보낸다 ──
let pushTimer: ReturnType<typeof setTimeout> | null = null;
/** 서버와 연결이 안 될 때 바꾼 것이 있다 — 다음에 연결되면 이 기기 목록을 서버에 올린다 */
let dirty = false;
function schedulePush() {
  if (sync !== 'account') { dirty = true; return; } // 서버를 못 읽은 상태에서 쓰면 서버 목록을 덮어쓸 수 있다
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(pushNow, 400);
}
async function pushNow() {
  pushTimer = null;
  try {
    const r = await fetch(API, {
      method: 'PUT', credentials: 'same-origin', keepalive: true,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ items: state.items }),
    });
    if (!r.ok) throw new Error(String(r.status));
  } catch {
    sync = 'local';
    dirty = true;
    emit();
  }
}

/** 넣기/빼기 — 넣었으면 true */
export function toggleFav(c: CCTVData): boolean {
  const had = isFav(c.id);
  if (had) state = { ...state, items: state.items.filter((f) => f.id !== c.id) };
  else state = { ...state, items: [toFav(c), ...state.items].slice(0, FAV_MAX) };
  emit();
  schedulePush();
  return !had;
}
export function removeFav(id: string) {
  if (!isFav(id)) return;
  state = { ...state, items: state.items.filter((f) => f.id !== id) };
  emit();
  schedulePush();
}

/** 예전 저장값(id 만)에 이름·위치 채우기 — 지도에 그 카메라가 들어오면 */
export function fillFromCams(all: readonly CCTVData[]) {
  if (!state.items.some((f) => !Number.isFinite(f.lat))) return;
  const byId = new Map(all.map((c) => [c.id, c]));
  let changed = false;
  const items = state.items.map((f) => {
    if (Number.isFinite(f.lat)) return f;
    const c = byId.get(f.id);
    if (!c) return f;
    changed = true;
    return { ...toFav(c), at: f.at };
  });
  if (changed) { state = { ...state, items }; emit(); schedulePush(); }
}

/** 서버 목록 읽기(처음 한 번 + 다시 이 탭으로 돌아올 때) */
export async function pullFavs() {
  try {
    const r = await fetch(API, { credentials: 'same-origin', cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    const b = await r.json() as { user: string; items: FavCam[] };
    const server = Array.isArray(b.items) ? b.items : [];
    let items = server;
    let needPush = false;
    if (dirty && state.user === b.user) {
      // 연결이 끊긴 동안 이 기기에서 바꾼 것 — 그것을 기준으로 올린다
      items = state.items; needPush = true;
    } else if (state.user === null) {
      // 이 기기에서 처음 맞춤 — 기기에만 있던 것도 살린다
      const ids = new Set(server.map((f) => f.id));
      const extra = state.items.filter((f) => !ids.has(f.id));
      if (extra.length) { items = [...server, ...extra].slice(0, FAV_MAX); needPush = true; }
    }
    state = { user: b.user, items };
    sync = 'account';
    dirty = false;
    emit();
    if (needPush) schedulePush();
  } catch {
    sync = 'local';
    emit();
  }
}

if (typeof window !== 'undefined') {
  pullFavs();
  // 다른 기기에서 바꾼 것을 — 이 탭으로 돌아오면 다시 읽는다
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !pushTimer) pullFavs(); });
}
