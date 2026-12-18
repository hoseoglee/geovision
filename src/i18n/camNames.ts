import { useSyncExternalStore } from 'react';
import { PUBLIC, PUBLIC_DATA } from '@/publicMode';
import { getLang, onLangChange } from './publicI18n';

/**
 * 카메라 이름 번역 (2026-12-18) — 화면 언어(공개판 10개, hermes 는 한국어)로 카메라 이름을 보여 준다.
 * 사전은 max 가 미리 만든다(scripts/translate-cam-names.py → 원래 이름 → 번역).
 *   names/<언어>/<위도10칸>_<경도10칸>.json.gz  그 10°×10° 안 카메라 이름
 *   names/<언어>/_static.json.gz              코드에 박힌 고정 목록·명소 이름
 * 공개판은 정적 파일(data/names/), hermes 는 서버(api/cctv/names/)에서 받는다.
 * 사전에 없는 이름(새로 모은 카메라 등)은 원래 이름 그대로 보인다.
 */
const BLOCK = 10; // scripts/translate-cam-names.py BLOCK 과 같아야 한다
const BASE = PUBLIC ? `${PUBLIC_DATA}names/` : `${import.meta.env.BASE_URL}api/cctv/names/`;
const MAX_BLOCKS = 40; // 너무 쌓이면 비우고 지금 보는 곳부터 다시 받는다(폰 메모리)

let lang: string = PUBLIC ? getLang() : 'ko';
let tr = new Map<string, string>();
const loaded = new Set<string>();
const pending = new Map<string, Promise<void>>();
let version = 0;
const listeners = new Set<() => void>();
let notifyTimer: ReturnType<typeof setTimeout> | null = null;
function notify() {
  // 조각 여러 개가 거의 같이 도착하므로 한 번에 몰아서 알린다(지도 이름표 다시 쓰기 비용)
  if (notifyTimer) return;
  notifyTimer = setTimeout(() => { notifyTimer = null; version++; listeners.forEach((f) => f()); }, 120);
}

async function fetchDict(url: string): Promise<Record<string, string> | null> {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    // 서버가 이미 풀어서 줬으면(Content-Encoding) 그대로, gzip 그대로면 브라우저에서 푼다
    if (buf[0] === 0x1f && buf[1] === 0x8b) {
      if (typeof DecompressionStream === 'undefined') return null;
      const text = await new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
      return JSON.parse(text);
    }
    return JSON.parse(new TextDecoder().decode(buf));
  } catch { return null; }
}

function loadBlock(key: string): Promise<void> {
  if (loaded.has(key)) return Promise.resolve();
  let p = pending.get(key);
  if (p) return p;
  const forLang = lang;
  p = fetchDict(`${BASE}${encodeURIComponent(forLang)}/${key}.json.gz`).then((d) => {
    pending.delete(key);
    if (forLang !== lang) return; // 받는 사이 언어가 바뀜
    loaded.add(key);
    if (!d) return;
    for (const k in d) tr.set(k, d[k]);
    notify();
  });
  pending.set(key, p);
  return p;
}

const blockOf = (lat: number, lng: number) => `${Math.floor(lat / BLOCK)}_${Math.floor(lng / BLOCK)}`;

/** 이 카메라들이 있는 지역의 이름 사전을 받아 둔다(이미 받은 곳은 건너뜀) */
export function ensureCamNames(points: readonly { lat: number; lng: number }[]): void {
  const keys = new Set<string>();
  for (const p of points) if (Number.isFinite(p.lat) && Number.isFinite(p.lng)) keys.add(blockOf(p.lat, p.lng));
  const fresh = [...keys].filter((k) => !loaded.has(k) && !pending.has(k));
  if (!fresh.length) return;
  if (loaded.size + fresh.length > MAX_BLOCKS) {
    // 오래 돌아다녀 쌓인 사전을 비운다 — 고정 목록 사전은 다시 받는다
    tr = new Map();
    loaded.clear();
    loadBlock('_static');
  }
  for (const k of fresh.slice(0, MAX_BLOCKS)) loadBlock(k);
}

/** 사전 찾기 — 사전은 앞뒤 공백을 뺀 이름으로 만들어져, 공백이 붙은 원래 이름도 찾게 한다 */
function look(name: string | undefined | null): string | undefined {
  if (!name) return undefined;
  return tr.get(name) ?? tr.get(name.trim());
}
/** 화면에 보일 카메라 이름 — 지금 언어 번역이 있으면 번역, 없으면 원래 이름 */
export function camName(c: { name: string }): string {
  return look(c.name) ?? c.name;
}
/** 명소·도시 이름 같은 낱말 하나 번역 */
export function trName(name: string): string {
  return look(name) ?? name;
}
/** 번역해서 보여 줄 때만 원래 이름(작게 같이 보여 주려고). 번역이 없거나 같으면 null */
export function camNameOrig(c: { name: string }): string | null {
  const t = look(c.name);
  return t && t !== c.name.trim() ? c.name : null;
}
/** 검색용 — 원래 이름과 번역 이름을 함께 */
export function camNameSearch(c: { name: string }): string {
  const t = look(c.name);
  return t && t !== c.name ? `${c.name} ${t}` : c.name;
}
/** 나라를 고르면 나오는 도시 목록용 — 그 나라 도시 이름 사전을 받아 둔다(도시 목록엔 위치가 없다) */
export function ensureCityNames(cc: string | null | undefined): void {
  if (cc && /^[A-Z]{2}$/.test(cc)) loadBlock(`_city_${cc}`);
}

export function subscribeCamNames(f: () => void): () => void { listeners.add(f); return () => { listeners.delete(f); }; }
const getVersion = () => version;
/** 이름 사전이 새로 도착하면 다시 그린다 */
export function useCamNames(): number { return useSyncExternalStore(subscribeCamNames, getVersion, getVersion); }

// 처음: 고정 목록·명소 이름
loadBlock('_static');
// 공개판에서 언어를 바꾸면 받은 지역 그대로 새 언어 사전을 다시 받는다
onLangChange(() => {
  const next = getLang();
  if (next === lang) return;
  lang = next;
  const keys = [...loaded];
  tr = new Map();
  loaded.clear();
  pending.clear();
  for (const k of keys) loadBlock(k);
  if (!keys.includes('_static')) loadBlock('_static');
  notify();
});
