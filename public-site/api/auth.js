// 소셜 로그인 — /api/auth/<provider>/start · /api/auth/<provider>/callback · /api/auth/logout · /api/auth/providers
// (vercel.json 이 /api/auth/:provider/:action 을 이 함수의 ?provider=&action= 으로 넘긴다)
import { PROVIDERS, creds, enabledProviders } from '../lib/providers.js';
import { sign, verify, cookie, readCookie, SESSION_COOKIE, SESSION_DAYS, userFrom } from '../lib/session.js';
import { isBlocked } from '../lib/admin.js';
import { audit, getJson as blobGet, putJson, json, rid, reqInfo } from '../lib/store.js';

const STATE_COOKIE = 'gv_oauth';
const ORIGIN = () => process.env.GV_PUBLIC_ORIGIN || 'https://geovision-app.vercel.app';
const safeNext = (n) => (typeof n === 'string' && /^\/(app|$)/.test(n) && !n.startsWith('//') ? n : '/app/');
const redirect = (to, cookies = []) => {
  const h = new Headers({ Location: to, 'cache-control': 'no-store' });
  for (const c of cookies) h.append('Set-Cookie', c);
  return new Response(null, { status: 302, headers: h });
};

async function pkcePair() {
  const v = rid(48);
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
  const c = btoa(String.fromCharCode(...new Uint8Array(d))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return { v, c };
}

export async function GET(req) {
  const url = new URL(req.url);
  const name = url.searchParams.get('provider') || '';
  const action = url.searchParams.get('action') || '';

  if (name === 'providers') return json({ providers: enabledProviders() });
  if (name === 'logout') {
    const u = await userFrom(req);
    if (u) await audit(req, 'logout', u);
    return redirect('/', [cookie(SESSION_COOKIE, '', 0)]);
  }

  const p = PROVIDERS[name];
  const c = creds(name);
  if (!p || !c) return json({ error: 'unknown provider' }, 404);
  const callback = `${ORIGIN()}/api/auth/${name}/callback`;

  if (action === 'start') {
    const state = rid(24);
    const { v, c: challenge } = await pkcePair();
    const lang = (url.searchParams.get('lang') || '').slice(0, 8);
    const q = new URLSearchParams({ client_id: c.id, redirect_uri: callback, response_type: 'code', state, ...(p.scope ? { scope: p.scope } : {}), ...(p.extra || {}) });
    if (p.pkce) { q.set('code_challenge', challenge); q.set('code_challenge_method', 'S256'); }
    // 상태·PKCE 값은 서명한 짧은 쿠키에 — 콜백에서 같은 브라우저인지 확인
    const st = await sign({ state, v, next: safeNext(url.searchParams.get('next')), lang, exp: Math.floor(Date.now() / 1000) + 600 });
    return redirect(`${p.auth}?${q}`, [cookie(STATE_COOKIE, st, 600)]);
  }

  if (action === 'callback') {
    const st = await verify(readCookie(req.headers.get('cookie'), STATE_COOKIE));
    const clear = cookie(STATE_COOKIE, '', 0);
    const fail = async (why) => {
      await audit(req, 'login_failed', null, { provider: name, why });
      return redirect(`/?login_error=${encodeURIComponent(why)}`, [clear]);
    };
    if (url.searchParams.get('error')) return fail(`cancelled:${url.searchParams.get('error')}`.slice(0, 80));
    if (!st || st.state !== url.searchParams.get('state')) return fail('state_mismatch');
    const code = url.searchParams.get('code');
    if (!code) return fail('no_code');

    let token;
    try {
      const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callback, client_id: c.id, client_secret: c.secret });
      if (p.pkce) body.set('code_verifier', st.v);
      if (p.stateInToken) body.set('state', st.state);
      const r = await fetch(p.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body });
      const t = await r.json().catch(() => ({}));
      token = t.access_token;
      if (!token) return fail(`token:${t.error || r.status}`.slice(0, 80));
    } catch (e) {
      return fail(`token_fetch:${String(e?.message || e).slice(0, 60)}`);
    }

    let prof;
    try { prof = await p.profile(token); } catch (e) { return fail(`profile:${String(e?.message || e).slice(0, 60)}`); }
    if (!prof?.id) return fail('no_profile');

    const sub = `${name}:${prof.id}`;
    if (await isBlocked({ sub, provider: name, email: prof.email })) return fail('blocked');
    const now = new Date().toISOString();
    const upath = `users/${name}_${prof.id}.json`;
    // 저장소가 안 돼도 로그인은 된다(2026-12-21~23 저장소 정지로 새 로그인이 모두 막혔던 일) — 가입 기록만 다음 로그인 때 남는다
    let user = { name: (prof.name || '').slice(0, 80), email: (prof.email || '').slice(0, 120), picture: prof.picture || '' };
    try {
      const old = await blobGet(upath);
      user = {
        sub, provider: name, name: (prof.name || '').slice(0, 80), email: (prof.email || '').slice(0, 120), picture: prof.picture || '',
        firstSeen: old?.firstSeen || now, lastSeen: now, logins: (old?.logins || 0) + 1, lang: st.lang || old?.lang || '',
        firstInfo: old?.firstInfo || reqInfo(req),
        // 로그인 기록 (2026-12-18 사용자 요청 "로그인 횟수 말고 로그인 기록") — 최근 100건, 최신이 앞
        loginHistory: [{ at: now, type: old ? 'login' : 'signup', ...reqInfo(req) }, ...(old?.loginHistory || [])].slice(0, 100),
      };
      await putJson(upath, user);
      await audit(req, old ? 'login' : 'signup', user, { provider: name });
    } catch (e) { console.error('가입 기록 저장 실패', e?.message); }

    const exp = Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400;
    const session = await sign({ sub, provider: name, name: user.name, email: user.email, picture: user.picture, iat: Math.floor(Date.now() / 1000), exp });
    return redirect(st.next, [clear, cookie(SESSION_COOKIE, session, SESSION_DAYS * 86400)]);
  }

  return json({ error: 'unknown action' }, 404);
}
