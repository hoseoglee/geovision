// 카메라 문제 알리기 (2026-12-23) — 로그인한 사람만. 감사 기록(cam_report)으로 남기고 max 의 suggest-worker 가 10분마다 처리한다.
//  kind 'user' : 사람이 고른 문제 → 운영자에게 알림   kind 'yt' : 유튜브 재생 실패(자동) → 다음 점검 때 먼저 다시 본다
import { userFrom } from '../lib/session.js';
import { json, putJson, reqInfo, rid } from '../lib/store.js';
import { isBlocked } from '../lib/admin.js';

const REASONS = new Set(['no_video', 'wrong_place', 'privacy', 'other']);
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
// 한 사람이 쏟아붓는 것만 막는 가벼운 제한(함수 하나 안에서만 센다)
const recent = new Map();
function limited(sub) {
  const now = Date.now();
  const a = (recent.get(sub) || []).filter((x) => now - x < 3600_000);
  if (a.length >= 40) return true;
  a.push(now); recent.set(sub, a);
  if (recent.size > 2000) recent.delete(recent.keys().next().value);
  return false;
}

export async function POST(req) {
  const u = await userFrom(req);
  if (!u) return json({ error: 'login required' }, 401);
  let b;
  try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const id = clean(b.id, 120);
  if (!id) return json({ error: 'id' }, 400); // 'modot-100_@_S._Grand' 처럼 여러 글자가 섞인 id 가 있어 글자 종류는 막지 않는다
  let detail;
  if (b.kind === 'yt') {
    const code = Number(b.code);
    if (!/^[\w.:-]+$/.test(id) || !/^[A-Za-z0-9_-]{11}$/.test(String(b.videoId)) || !Number.isInteger(code)) return json({ error: 'videoId, code' }, 400);
    detail = { kind: 'yt', id, videoId: b.videoId, code };
  } else {
    if (!REASONS.has(b.reason)) return json({ error: 'reason' }, 400);
    const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
    detail = { kind: 'user', id, name: clean(b.name, 160), lat: num(b.lat), lng: num(b.lng), reason: b.reason, note: clean(b.note, 200) };
  }
  if (await isBlocked(u)) return json({ error: 'blocked' }, 403);
  if (limited(u.sub)) return json({ error: 'rate limited' }, 429);
  const d = new Date();
  try {
    // audit() 은 실패를 삼키므로 직접 쓴다 — 못 받았으면 화면에 알려야 한다
    await putJson(`audit/${d.toISOString().slice(0, 10).replace(/-/g, '/')}/${d.getTime()}-${rid(6)}.json`, {
      at: d.toISOString(), type: 'cam_report', actor: { sub: u.sub, provider: u.provider, name: u.name, email: u.email }, ...reqInfo(req), detail,
    });
  } catch { return json({ error: 'store unavailable' }, 503); }
  return json({ ok: true });
}
