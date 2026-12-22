// 내 계정 지우기 — 가입 정보·즐겨찾기·내 추천 색인·이용 기록을 지우고 로그아웃. (감사 기록에는 '지웠다'는 사실만 남는다)
import { userFrom, cookie, SESSION_COOKIE } from '../lib/session.js';
import { audit, json, listPaths, delPaths } from '../lib/store.js';

export async function POST(req) {
  const u = await userFrom(req);
  if (!u) return json({ error: 'login required' }, 401);
  const [prov, ...rest] = u.sub.split(':');
  const id = rest.join(':');
  const paths = [`users/${prov}_${id}.json`, `favs/${u.sub.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`]; // 즐겨찾기도 함께
  try {
    const k = u.sub.replace(/[^a-zA-Z0-9_-]/g, '_');
    // 내 추천 색인 + 이용 기록(본 카메라·검색)도 함께
    paths.push(...(await listPaths(`suggest-by/${k}/`, 5000)), ...(await listPaths(`activity/${k}/`, 50000)));
    await delPaths(paths);
  } catch (e) {
    // 못 지웠는데 지웠다고 하지 않는다
    console.error('계정 지우기 실패', e?.message);
    return json({ error: 'store unavailable' }, 503);
  }
  await audit(req, 'account_deleted', u, { removed: paths.length });
  return json({ ok: true }, 200, { 'Set-Cookie': cookie(SESSION_COOKIE, '', 0) });
}
