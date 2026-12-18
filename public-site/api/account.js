// 내 계정 지우기 — 가입 정보·즐겨찾기·내 추천 색인을 지우고 로그아웃. (감사 기록에는 '지웠다'는 사실만 남는다)
import { del, list } from '@vercel/blob';
import { userFrom, cookie, SESSION_COOKIE } from '../lib/session.js';
import { audit, json } from '../lib/store.js';

export async function POST(req) {
  const u = await userFrom(req);
  if (!u) return json({ error: 'login required' }, 401);
  const [prov, ...rest] = u.sub.split(':');
  const id = rest.join(':');
  const paths = [`users/${prov}_${id}.json`, `favs/${u.sub.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`]; // 즐겨찾기도 함께
  const idx = await list({ prefix: `suggest-by/${u.sub.replace(/[^a-zA-Z0-9_-]/g, '_')}/` });
  paths.push(...idx.blobs.map((b) => b.pathname));
  await del(paths).catch(() => {});
  await audit(req, 'account_deleted', u, { removed: paths.length });
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(SESSION_COOKIE, '', 0) });
}
