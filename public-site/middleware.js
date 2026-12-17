// 가입(로그인)한 사람만 지도(/app)와 카메라 데이터(/app/data)를 볼 수 있게 — 정적 파일 앞에서 막는다.
import { verify, readCookie, SESSION_COOKIE } from './lib/session.js';

export const config = { matcher: ['/app', '/app/:path*'] };

export default async function middleware(request) {
  const u = await verify(readCookie(request.headers.get('cookie'), SESSION_COOKIE));
  if (u) return; // 통과 → 정적 파일
  const url = new URL(request.url);
  // 화면이 아닌 데이터·스크립트 요청은 401 (화면 요청만 첫 화면으로 보낸다)
  const isPage = url.pathname === '/app' || url.pathname === '/app/' || url.pathname.endsWith('.html');
  if (!isPage) return new Response('login required', { status: 401, headers: { 'cache-control': 'no-store' } });
  return Response.redirect(new URL(`/?next=${encodeURIComponent(url.pathname + url.search)}`, url), 302);
}
