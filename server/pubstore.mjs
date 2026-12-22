// 공개판(geovision-app.vercel.app) 저장소 (2026-12-23) — 가입자·즐겨찾기·추천·이용 기록·감사 기록을 max 의 파일로 보관한다.
// 왜: Vercel Blob 무료 한도(쓰기·목록 조회 월 2,000회)를 10분마다 도는 처리기 조회만으로 넘겨 12/21 저장소가 정지됐고,
//     새 로그인이 저장 단계에서 실패하고 즐겨찾기가 빈 것처럼 보였다. 정지는 30일 가므로 이미 가진 서버로 옮겼다.
// 부르는 쪽은 공개판 서버 함수(public-site/lib/store.js)뿐 — 브라우저가 아니라서 CORS 를 열지 않는다.
// 인증: 본문 서명(HMAC, GV_RELAY_SECRET) + 2분 시각 제한. 중계 출입증과 섞이지 않게 서명 앞에 'store.' 를 붙인다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.join(process.env.STATE_DIR || '/state', 'public-store');
const MAX_BODY = 1_000_000;
const SKEW_MS = 120_000;
const TOP = new Set(['users', 'favs', 'blocked', 'suggestions', 'suggest-by', 'activity', 'audit']);

/** 저장 경로 검사 — 정해 둔 폴더 아래, 안전한 글자만('..'·절대 경로 금지) */
export function safePath(p, { prefix = false } = {}) {
  const s = String(p || '');
  if (s.length > 300 || !/^[A-Za-z0-9_.:@/-]+$/.test(s)) return null;
  const parts = s.split('/');
  if (!TOP.has(parts[0]) || parts.length < 2) return null;
  const body = prefix && parts[parts.length - 1] === '' ? parts.slice(0, -1) : parts;
  if (body.some((x) => !x || x.startsWith('.'))) return null;
  if (!prefix && !s.endsWith('.json')) return null;
  return path.join(ROOT, s);
}

export function verifySig(ts, body, sig, secret = process.env.GV_RELAY_SECRET) {
  if (!secret || !sig || !/^\d{13}$/.test(String(ts)) || Math.abs(Date.now() - Number(ts)) > SKEW_MS) return false;
  const want = Buffer.from(crypto.createHmac('sha256', secret).update(`store.${ts}.${body}`).digest('base64url'));
  const got = Buffer.from(String(sig));
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

async function walk(dir, out) {
  let ents;
  try { ents = await fs.promises.readdir(dir, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
  for (const e of ents) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) await walk(f, out);
    else if (e.name.endsWith('.json')) out.push(path.relative(ROOT, f));
  }
}

export async function storeOp(b) {
  if (b.op === 'list') {
    const abs = safePath(b.prefix, { prefix: true });
    if (!abs || !String(b.prefix).endsWith('/')) return [400, { error: 'bad prefix' }];
    const out = [];
    await walk(abs, out);
    return [200, { paths: out.sort().slice(0, Math.min(50_000, Number(b.limit) || 1000)) }];
  }
  if (b.op === 'del') {
    const abs = (Array.isArray(b.paths) ? b.paths : []).slice(0, 1000).map((p) => safePath(p));
    if (abs.some((x) => !x)) return [400, { error: 'bad path' }];
    await Promise.all(abs.map((f) => fs.promises.rm(f, { force: true })));
    return [200, { ok: true, n: abs.length }];
  }
  const f = safePath(b.path);
  if (!f) return [400, { error: 'bad path' }];
  if (b.op === 'get') {
    try { return [200, { data: JSON.parse(await fs.promises.readFile(f, 'utf8')) }]; }
    catch (e) { if (e.code === 'ENOENT') return [200, { data: null }]; throw e; }
  }
  if (b.op === 'put') {
    if (b.data === undefined) return [400, { error: 'no data' }];
    await fs.promises.mkdir(path.dirname(f), { recursive: true });
    // 쓰는 도중 꺼져도 반쪽 파일이 남지 않게 임시 파일에 쓰고 바꿔 끼운다
    const tmp = `${f}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    await fs.promises.writeFile(tmp, JSON.stringify(b.data), { mode: 0o600 });
    await fs.promises.rename(tmp, f);
    return [200, { ok: true }];
  }
  return [400, { error: 'unknown op' }];
}

export async function pubStoreRoute(req, res, json, readBody) {
  if (req.method !== 'POST') return json(res, 405, { error: 'Method not allowed' });
  let text;
  try { text = await readBody(req, MAX_BODY); } catch { return json(res, 413, { error: 'too large' }); }
  if (!verifySig(req.headers['x-gv-ts'], text, req.headers['x-gv-sig'])) return json(res, 401, { error: 'bad signature' });
  let b;
  try { b = JSON.parse(text); } catch { return json(res, 400, { error: 'bad json' }); }
  try { const [st, body] = await storeOp(b); return json(res, st, body, { 'Cache-Control': 'no-store' }); }
  catch (e) { console.error('[geovision] pubstore', b.op, e.message); return json(res, 500, { error: 'store failed' }); }
}
