// 관리자·차단 판정 (2026-12-18). 저장소가 공개라 관리자 계정은 Vercel 환경변수에만 둔다.
//  GV_ADMIN_SUBS   : 계정 고유번호(예: google:1234…) 쉼표 구분 — 가장 확실한 기준
//  GV_ADMIN_EMAILS : 이메일 쉼표 구분 — Google 로그인일 때만 인정(Google 이 확인한 주소)
import { getJson } from './store.js';

const set = (v) => new Set(String(v || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
const SUBS = set(process.env.GV_ADMIN_SUBS);
const EMAILS = set(process.env.GV_ADMIN_EMAILS);

export function isAdmin(u) {
  if (!u) return false;
  if (SUBS.has(String(u.sub).toLowerCase())) return true;
  return u.provider === 'google' && !!u.email && EMAILS.has(String(u.email).toLowerCase());
}

export const keyOf = (sub) => String(sub).replace(/[^a-zA-Z0-9_-]/g, '_');
export const blockedPath = (sub) => `blocked/${keyOf(sub)}.json`;

/** 관리자가 막은 계정인지 — 관리자 자신은 막히지 않는다. 저장소가 잠깐 안 되면 막지 않는다(모두가 못 쓰게 되는 것보다 낫다) */
export async function isBlocked(u) {
  if (!u || isAdmin(u)) return false;
  try { return !!(await getJson(blockedPath(u.sub))); } catch (e) { console.error('차단 확인 실패', e?.message); return false; }
}
