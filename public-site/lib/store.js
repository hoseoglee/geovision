// 공개판 저장소 — 가입자·추가 요청·이용 기록·감사 기록. 실제 파일은 max 의 GeoVision 서버가 보관한다(server/pubstore.mjs).
// 2026-12-23: Vercel Blob 무료 한도(월 2,000회) 초과로 저장소가 정지돼 옮겼다. 부르는 방법(putJson·getJson·listPaths)은 그대로다.
// 읽기 실패와 '없음'을 구분한다 — 실패는 예외, 없음은 null (실패를 빈 목록으로 보여 주면 잃어버린 것처럼 보인다).
import crypto from 'node:crypto';

const URL_ = process.env.GV_STORE_URL || 'https://anima-hermes.duckdns.org/geovision/api/pub/store';

async function call(op) {
  const secret = process.env.GV_RELAY_SECRET;
  if (!secret) throw new Error('GV_RELAY_SECRET 미설정');
  const body = JSON.stringify(op);
  const ts = String(Date.now());
  const sig = crypto.createHmac('sha256', secret).update(`store.${ts}.${body}`).digest('base64url');
  const r = await fetch(URL_, {
    method: 'POST', body, signal: AbortSignal.timeout(6000),
    headers: { 'content-type': 'application/json', 'x-gv-ts': ts, 'x-gv-sig': sig },
  });
  if (!r.ok) throw new Error(`저장소 ${op.op} ${r.status}`);
  return r.json();
}

export async function putJson(path, data) { await call({ op: 'put', path, data }); }
export async function getJson(path) { return (await call({ op: 'get', path })).data ?? null; }
export async function listPaths(prefix, limit = 1000) { return (await call({ op: 'list', prefix, limit })).paths || []; }
export async function delPaths(paths) {
  for (let i = 0; i < paths.length; i += 500) await call({ op: 'del', paths: paths.slice(i, i + 500) });
}

export function rid(n = 10) {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  const b = globalThis.crypto.getRandomValues(new Uint8Array(n));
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
