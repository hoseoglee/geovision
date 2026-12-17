// 로그인 세션 — 서명한 쿠키(HS256 JWT). 미들웨어(Edge)와 함수(Node) 양쪽에서 쓰려고 Web Crypto 만 쓴다.
const enc = new TextEncoder();
export const SESSION_COOKIE = 'gv_session';
export const SESSION_DAYS = 30;

const b64u = (buf) => {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const b64uText = (t) => b64u(enc.encode(t));
const fromB64u = (s) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

let keyCache;
async function key() {
  const secret = process.env.GV_SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error('GV_SESSION_SECRET 미설정');
  keyCache ??= crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  return keyCache;
}

export async function sign(payload) {
  const head = b64uText(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64uText(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('HMAC', await key(), enc.encode(`${head}.${body}`));
  return `${head}.${body}.${b64u(sig)}`;
}

export async function verify(token) {
  if (!token || typeof token !== 'string') return null;
  const [head, body, sig] = token.split('.');
  if (!head || !body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await key(), fromB64u(sig), enc.encode(`${head}.${body}`));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(fromB64u(body)));
    if (!p.exp || p.exp < Math.floor(Date.now() / 1000)) return null;
    return p;
  } catch {
    return null;
  }
}

export function readCookie(header, name) {
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}

export function cookie(name, value, maxAgeSec) {
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAgeSec}`;
}

export async function userFrom(req) {
  const h = typeof req.headers.get === 'function' ? req.headers.get('cookie') : req.headers.cookie;
  return verify(readCookie(h, SESSION_COOKIE));
}
