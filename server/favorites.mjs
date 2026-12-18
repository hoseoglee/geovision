// 즐겨찾기 (hermes 쪽, 2026-12-18) — 게이트웨이 로그인 뒤 주인 1명. /state/favorites/owner.json
//  GET /api/favorites → {user, items} / PUT {items} → 통째로 바꾸기. 검사는 공개판과 같은 규칙(server/favs-clean.mjs)
import fs from 'node:fs';
import path from 'node:path';
import { cleanFavs } from './favs-clean.mjs';

const FILE = path.join(process.env.STATE_DIR || '/state', 'favorites', 'owner.json');

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export async function favoritesRoute(req, res, p, json) {
  if (p !== '/api/favorites') return false;
  if (req.method === 'GET') {
    let items = [];
    try { items = JSON.parse(fs.readFileSync(FILE, 'utf8')).items || []; } catch { /* 아직 없음 */ }
    json(res, 200, { user: 'hermes:owner', items }, { 'Cache-Control': 'no-store' });
    return true;
  }
  if (req.method === 'PUT') {
    let b; try { b = JSON.parse(await readBody(req, 600_000) || '{}'); } catch { json(res, 400, { error: 'invalid JSON' }); return true; }
    const items = cleanFavs(b.items);
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE + '.tmp', JSON.stringify({ at: new Date().toISOString(), items }));
    fs.renameSync(FILE + '.tmp', FILE);
    json(res, 200, { ok: true, n: items.length });
    return true;
  }
  json(res, 405, { error: 'Method not allowed' });
  return true;
}
