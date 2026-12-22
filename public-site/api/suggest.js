// 카메라를 달아 주었으면 하는 곳 추천 — 로그인한 사람만.
// POST: 새 추천 (하루 5건까지) / GET: 내가 낸 추천과 처리 상태
// 심사·추가는 max 의 scripts/suggest-worker.mjs 가 10분마다 이 저장소를 읽어 한다.
import { userFrom } from '../lib/session.js';
import { isBlocked } from '../lib/admin.js';
import { audit, getJson, putJson, listPaths, json, rid, reqInfo } from '../lib/store.js';

const DAY_LIMIT = 5;
// 한도를 두지 않는 계정 — 저장소가 공개라 주소는 Vercel 환경변수(GV_UNLIMITED_EMAILS, 쉼표 구분)에만 둔다
const UNLIMITED = new Set(String(process.env.GV_UNLIMITED_EMAILS || '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean));
const unlimited = (u) => !!u.email && UNLIMITED.has(String(u.email).toLowerCase());
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const keyOf = (sub) => sub.replace(/[^a-zA-Z0-9_-]/g, '_');

const down = (e) => { console.error('추천 저장소', e?.message); return json({ error: 'store unavailable' }, 503); };
export const GET = (req) => getMine(req).catch(down);
export const POST = (req) => submit(req).catch(down);

async function getMine(req) {
  const u = await userFrom(req);
  if (!u) return json({ error: 'login required' }, 401);
  const idx = await listPaths(`suggest-by/${keyOf(u.sub)}/`, 200);
  const ids = idx.map((p) => p.split('/').pop().replace(/\.json$/, '')).sort().reverse().slice(0, 30);
  const items = (await Promise.all(ids.map((id) => getJson(`suggestions/${id}.json`)))).filter(Boolean)
    .map(({ id, at, place, where, note, status, result }) => ({ id, at, place, where, note, status, result }));
  return json({ items, limit: unlimited(u) ? null : DAY_LIMIT });
}

async function submit(req) {
  const u = await userFrom(req);
  if (!u) return json({ error: 'login required' }, 401);
  if (await isBlocked(u)) return json({ error: 'blocked' }, 403);
  let b;
  try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const place = clean(b.place, 120);
  const where = clean(b.where, 120);
  const note = clean(b.note, 600);
  if (place.length < 2) return json({ error: 'place required' }, 400);

  // 하루 한도 — 내 색인에서 24시간 안 것만 센다(id 앞부분이 시각)
  const since = Date.now() - 86400_000;
  const mine = await listPaths(`suggest-by/${keyOf(u.sub)}/`, 500);
  const recent = mine.filter((p) => Number(p.split('/').pop().split('-')[0]) > since).length;
  if (!unlimited(u) && recent >= DAY_LIMIT) {
    await audit(req, 'suggest_rate_limited', u, { place });
    return json({ error: 'daily limit', limit: DAY_LIMIT }, 429);
  }

  const id = `${Date.now()}-${rid(6)}`;
  const rec = {
    id, at: new Date().toISOString(), source: 'public',
    by: { sub: u.sub, provider: u.provider, name: u.name, email: u.email },
    place, where, note, lang: clean(b.lang, 10), status: 'pending', info: reqInfo(req),
  };
  await putJson(`suggestions/${id}.json`, rec);
  await putJson(`suggest-by/${keyOf(u.sub)}/${id}.json`, { id });
  await audit(req, 'suggest_submitted', u, { id, place, where });
  return json({ ok: true, id, status: 'pending' });
}
