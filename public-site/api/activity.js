// 이용 기록 (2026-12-18) — 로그인한 사람이 어떤 카메라를 봤고 무엇을 찾았는지. 관리자 화면(/api/admin)이 읽는다.
// 화면(src/lib/activity.ts)이 몇 분씩 모아 한 번에 보낸다 → activity/<계정>/<날짜>/<시각>-<무작위>.json (한 묶음 = 한 파일)
// 보관 180일 — max 의 suggest-worker.mjs 가 지난 것을 지운다(개인정보처리방침과 같아야 한다).
import { userFrom } from '../lib/session.js';
import { putJson, json, rid } from '../lib/store.js';
import { keyOf, isBlocked } from '../lib/admin.js';

const TYPES = new Set(['open', 'cam', 'search', 'route']);
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v) * 1e4) / 1e4 : undefined);

function cleanEvent(e) {
  if (!e || !TYPES.has(e.t)) return null;
  const at = Number(e.at);
  const out = { t: e.t, at: Number.isFinite(at) && Math.abs(Date.now() - at) < 7 * 86400_000 ? at : Date.now() };
  if (e.t === 'cam') Object.assign(out, { id: clean(e.id, 120), name: clean(e.name, 160), city: clean(e.city, 80), country: clean(e.country, 60), lat: num(e.lat), lng: num(e.lng), kind: clean(e.kind, 30), via: clean(e.via, 30) });
  else if (e.t === 'search') Object.assign(out, { q: clean(e.q, 120), where: clean(e.where, 30), n: num(e.n) });
  else if (e.t === 'route') Object.assign(out, { from: clean(e.from, 120), to: clean(e.to, 120), km: num(e.km) });
  else if (e.t === 'open') Object.assign(out, { lang: clean(e.lang, 10), w: num(e.w), h: num(e.h) });
  if ((e.t === 'cam' && !out.id) || (e.t === 'search' && !out.q)) return null;
  return out;
}

export async function POST(req) {
  const u = await userFrom(req);
  if (!u) return json({ error: 'login required' }, 401);
  const text = await req.text();
  if (text.length > 60_000) return json({ error: 'too large' }, 413);
  let b;
  try { b = JSON.parse(text); } catch { return json({ error: 'bad json' }, 400); }
  const events = (Array.isArray(b.events) ? b.events : []).slice(0, 200).map(cleanEvent).filter(Boolean);
  if (!events.length) return json({ ok: true, n: 0 });
  if (await isBlocked(u)) return json({ error: 'blocked' }, 403);
  const now = new Date();
  const h = (k) => req.headers.get(k) || '';
  try {
    await putJson(`activity/${keyOf(u.sub)}/${now.toISOString().slice(0, 10)}/${now.getTime()}-${rid(6)}.json`, {
      at: now.toISOString(), sub: u.sub, name: u.name, email: u.email,
      country: h('x-vercel-ip-country'), ua: h('user-agent').slice(0, 200), events,
    });
  } catch { return json({ error: 'store unavailable' }, 503); }
  return json({ ok: true, n: events.length });
}
