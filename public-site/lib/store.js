// 비공개 Vercel Blob 저장소 — 가입자·추가 요청·감사 기록. (공개 URL 없음, 쓰기 키가 있어야 읽는다)
// max 의 scripts/suggest-worker.mjs 가 같은 저장소를 읽고 심사 결과를 돌려 쓴다.
import { put, list, get } from '@vercel/blob';

const OPT = { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true };

export async function putJson(path, obj) {
  await put(path, JSON.stringify(obj), OPT);
}

export async function getJson(path) {
  try {
    const r = await get(path, { access: 'private' });
    if (!r || !r.stream) return null;
    return JSON.parse(await new Response(r.stream).text());
  } catch {
    return null;
  }
}

export async function listPaths(prefix, limit = 1000) {
  const out = [];
  let cursor;
  do {
    const r = await list({ prefix, cursor, limit: Math.min(1000, limit - out.length) });
    for (const b of r.blobs) out.push(b.pathname);
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor && out.length < limit);
  return out;
}

export function rid(n = 10) {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  const b = crypto.getRandomValues(new Uint8Array(n));
  return [...b].map((x) => a[x % a.length]).join('');
}

/** 요청한 사람·기기 정보 (감사 기록용) */
export function reqInfo(req) {
  const h = (k) => req.headers.get(k) || '';
  return {
    ip: (h('x-forwarded-for').split(',')[0] || h('x-real-ip')).trim(),
    country: h('x-vercel-ip-country'),
    city: decodeURIComponent(h('x-vercel-ip-city') || ''),
    ua: h('user-agent').slice(0, 300),
  };
}

/** 감사 기록 한 건 — audit/YYYY/MM/DD/<시각>-<무작위>.json (한 건 = 한 파일, 덮어쓰기 없음) */
export async function audit(req, type, actor, detail = {}) {
  const at = new Date();
  const d = at.toISOString();
  const path = `audit/${d.slice(0, 4)}/${d.slice(5, 7)}/${d.slice(8, 10)}/${at.getTime()}-${rid(6)}.json`;
  const rec = {
    at: d, type,
    actor: actor ? { sub: actor.sub, provider: actor.provider, name: actor.name, email: actor.email } : null,
    ...(req ? reqInfo(req) : {}),
    detail,
  };
  try { await putJson(path, rec); } catch (e) { console.error('audit 실패', type, e?.message); }
}

export const json = (obj, status = 200, headers = {}) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
