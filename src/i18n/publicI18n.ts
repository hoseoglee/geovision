import { useSyncExternalStore } from 'react';
import { PUBLIC } from '@/publicMode';
import { DICT, LANG_ORDER } from './publicDict';

/**
 * 공개판 화면 언어 (2026-12-18) — 첫 화면(public-site/landing)에서 고른 언어(localStorage 'gv.lang')를 지도 화면에도 쓴다.
 * 키는 한국어 원문 그대로다. hermes(비공개판)는 언제나 한국어 원문을 돌려주므로 화면이 바뀌지 않는다.
 * 사전은 ./publicDict.ts (10개 언어). 빠진 말은 영어 → 한국어 순으로 대신 쓴다.
 */
export type Lang = 'ko' | 'en' | 'ja' | 'zh-CN' | 'zh-TW' | 'es' | 'fr' | 'de' | 'pt' | 'vi';
export const LANGS: [Lang, string][] = [
  ['ko', '한국어'], ['en', 'English'], ['ja', '日本語'], ['zh-CN', '简体中文'], ['zh-TW', '繁體中文'],
  ['es', 'Español'], ['fr', 'Français'], ['de', 'Deutsch'], ['pt', 'Português'], ['vi', 'Tiếng Việt'],
];
const CODES = LANGS.map((l) => l[0]) as string[];
const KEY = 'gv.lang';

/** 첫 화면 i18n.js 의 gvLang 과 같은 규칙(?lang= → 저장값 → 브라우저 언어). 다만 마지막 기본값은 한국어 */
function detect(): Lang {
  if (!PUBLIC) return 'ko';
  let q: string | null = null;
  let saved: string | null = null;
  try { q = new URLSearchParams(location.search).get('lang'); } catch { /* 없음 */ }
  try { saved = localStorage.getItem(KEY); } catch { /* 저장소 없음 */ }
  const want = [q, saved, ...((typeof navigator !== 'undefined' && (navigator.languages?.length ? navigator.languages : [navigator.language])) || [])].filter(Boolean) as string[];
  for (const w of want) {
    if (CODES.includes(w)) return w as Lang;
    const lw = w.toLowerCase();
    if (lw.startsWith('zh')) return /tw|hk|mo|hant/.test(lw) ? 'zh-TW' : 'zh-CN';
    const base = lw.split('-')[0];
    if (CODES.includes(base)) return base as Lang;
  }
  return 'ko';
}

let current: Lang = detect();
const listeners = new Set<() => void>();
function applyHtmlLang() {
  if (!PUBLIC) return;
  try {
    document.documentElement.lang = current;
    // 지도 오른쪽 아래 Cesium '데이터 출처' 링크(index.css ::after)
    document.documentElement.style.setProperty('--gv-credit-label', JSON.stringify(t('데이터 출처')));
  } catch { /* 문서 없음 */ }
}

export function getLang(): Lang { return current; }
export function setLang(l: Lang) {
  if (!PUBLIC || !CODES.includes(l)) return;
  current = l;
  try { localStorage.setItem(KEY, l); } catch { /* 저장 못 해도 이번 화면에는 적용 */ }
  applyHtmlLang();
  listeners.forEach((f) => f());
}
const subscribe = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };
/** 언어가 바뀔 때 부른다(React 밖 — 카메라 이름 사전 다시 받기 등) */
export const onLangChange = subscribe;
/** 언어가 바뀌면 다시 그린다 — 번역된 글을 그리는 컴포넌트에서 부른다 */
export function useLang(): Lang { return useSyncExternalStore(subscribe, getLang, getLang); }

// {s} = 영어 복수 꼬리(n 이 1 이면 빈칸) — '1 cams' 를 피하려고
const fill = (s: string, vars?: Record<string, string | number>) =>
  vars ? s.replace(/\{(\w+)\}/g, (m, v) => (v in vars ? String(vars[v]) : v === 's' ? (String(vars.n) === '1' ? '' : 's') : m)) : s;

/** 한국어 원문 → 지금 언어. {n} 같은 자리는 vars 로 채운다 */
export function t(ko: string, vars?: Record<string, string | number>): string {
  if (!PUBLIC || current === 'ko') return fill(ko, vars);
  const row = DICT[ko];
  const i = LANG_ORDER.indexOf(current);
  return fill((row && (row[i] || row[0])) || ko, vars);
}

/** 두 문장을 이을 때의 빈칸 — 일본어·중국어는 문장 사이를 띄우지 않는다 */
export function gap(): string { return PUBLIC && /^(ja|zh)/.test(current) ? '' : ' '; }

/** 날짜·시간 표기 locale — hermes 는 늘 ko-KR */
export function dateLocale(): string { return PUBLIC ? (current === 'ko' ? 'ko-KR' : current) : 'ko-KR'; }

const dnCache = new Map<string, Intl.DisplayNames | null>();
/** 2글자 나라 코드 → 지금 언어의 나라 이름. 코드가 아니거나 모르면 null */
export function regionName(cc: string, lang: string = current): string | null {
  if (!/^[A-Z]{2}$/.test(cc)) return null;
  if (!dnCache.has(lang)) { try { dnCache.set(lang, new Intl.DisplayNames([lang], { type: 'region' })); } catch { dnCache.set(lang, null); } }
  try { const n = dnCache.get(lang)?.of(cc); return n && n !== cc ? n : null; } catch { return null; }
}

applyHtmlLang();
