// 지금 로그인한 사람 (로그인 안 했으면 user: null). admin: 관리자 메뉴를 보여 줄지.
// 관리자가 막은 계정이면 로그인 쿠키를 지우고 blocked: true 를 돌려준다(화면이 첫 화면으로 보낸다).
import { userFrom, cookie, SESSION_COOKIE } from '../lib/session.js';
import { json } from '../lib/store.js';
import { enabledProviders } from '../lib/providers.js';
import { isAdmin, isBlocked } from '../lib/admin.js';

export async function GET(req) {
  const u = await userFrom(req);
  if (u && (await isBlocked(u))) {
    return json({ user: null, blocked: true, providers: enabledProviders() }, 200, { 'Set-Cookie': cookie(SESSION_COOKIE, '', 0) });
  }
  return json({
    user: u ? { sub: u.sub, provider: u.provider, name: u.name, email: u.email, picture: u.picture, admin: isAdmin(u) } : null,
    providers: enabledProviders(),
  });
}
