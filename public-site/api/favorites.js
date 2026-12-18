// 개인별 CCTV 즐겨찾기 (2026-12-18) — 로그인한 계정마다 favs/<계정>.json 하나.
// GET: 내 목록 / PUT {items}: 내 목록 통째로 바꾸기 (화면이 합친 결과를 올린다 — src/providers/favorites.ts)
import { userFrom } from '../lib/session.js';
import { getJson, putJson, json } from '../lib/store.js';
import { cleanFavs } from '../lib/favs.js';

const pathOf = (sub) => `favs/${sub.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;

export async function GET(req) {
  const u = await userFrom(req);
  if (!u) return json({ error: 'login required' }, 401);
  const saved = await getJson(pathOf(u.sub));
  return json({ user: u.sub, items: saved?.items || [] });
}

export async function PUT(req) {
  const u = await userFrom(req);
  if (!u) return json({ error: 'login required' }, 401);
  const text = await req.text();
  if (text.length > 600_000) return json({ error: 'too large' }, 413);
  let b;
  try { b = JSON.parse(text); } catch { return json({ error: 'bad json' }, 400); }
  const items = cleanFavs(b.items);
  await putJson(pathOf(u.sub), { at: new Date().toISOString(), items });
  return json({ ok: true, n: items.length });
}
