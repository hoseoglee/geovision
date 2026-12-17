// 장소 추천·감사 기록 (hermes 쪽, 2026-12-18)
//  POST /api/suggest  — hermes 사용자(주인)가 추천 → /state/suggestions/<id>.json (source: hermes)
//  GET  /api/suggest  — 공개판+hermes 추천 전체(최근 100건). 공개판 건은 max 의 suggest-worker 가 옮겨 둔다.
//  GET  /api/audit    — /state/audit/YYYY-MM.jsonl (공개판 기록은 worker 가 옮겨 오고, 이곳 기록은 여기서 쓴다)
// hermes 게이트웨이 로그인 뒤에서만 열리므로 이 경로들에 별도 로그인은 없다.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const STATE = process.env.STATE_DIR || '/state';
const SDIR = path.join(STATE, 'suggestions');
const ADIR = path.join(STATE, 'audit');
const clean = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

export function auditLocal(type, actor, detail = {}, ip = '') {
  const at = new Date().toISOString();
  fs.mkdirSync(ADIR, { recursive: true });
  fs.appendFileSync(path.join(ADIR, `${at.slice(0, 7)}.jsonl`), JSON.stringify({ at, type, actor, ip, source: 'hermes', detail }) + '\n');
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export async function suggestRoute(req, res, url, p, json, ip) {
  if (p === '/api/suggest' && req.method === 'POST') {
    let b; try { b = JSON.parse(await readBody(req, 5_000) || '{}'); } catch { return json(res, 400, { error: 'invalid JSON' }), true; }
    const place = clean(b.place, 120);
    if (place.length < 2) return json(res, 400, { error: 'place required' }), true;
    const id = `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const by = { sub: 'hermes:owner', provider: 'hermes', name: '주인(hermes)' };
    const rec = { id, at: new Date().toISOString(), source: 'hermes', by, place, where: clean(b.where, 120), note: clean(b.note, 600), status: 'pending' };
    fs.mkdirSync(SDIR, { recursive: true });
    fs.writeFileSync(path.join(SDIR, `${id}.json`), JSON.stringify(rec, null, 1));
    auditLocal('suggest_submitted', by, { id, place }, ip);
    return json(res, 200, { ok: true, id, status: 'pending' }), true;
  }
  if (p === '/api/suggest' && req.method === 'GET') {
    let files = [];
    try { files = fs.readdirSync(SDIR).filter((f) => f.endsWith('.json')).sort().reverse().slice(0, 100); } catch { /* 아직 없음 */ }
    const items = files.map((f) => { try { return JSON.parse(fs.readFileSync(path.join(SDIR, f), 'utf8')); } catch { return null; } }).filter(Boolean)
      .map(({ id, at, place, where, note, status, result, by, source }) => ({ id, at, place, where, note, status, result, by: by && { name: by.name, provider: by.provider }, source }));
    return json(res, 200, { items }, { 'Cache-Control': 'no-store' }), true;
  }
  if (p === '/api/audit' && req.method === 'GET') {
    const limit = Math.min(1000, Number(url.searchParams.get('limit')) || 300);
    const type = url.searchParams.get('type') || '';
    let months = [];
    try { months = fs.readdirSync(ADIR).filter((f) => f.endsWith('.jsonl')).sort().reverse(); } catch { /* 없음 */ }
    const out = [];
    for (const m of months) {
      const lines = fs.readFileSync(path.join(ADIR, m), 'utf8').trim().split('\n').reverse();
      for (const l of lines) {
        if (!l) continue;
        try { const r = JSON.parse(l); if (!type || r.type === type) out.push(r); } catch { /* 깨진 줄 */ }
        if (out.length >= limit) break;
      }
      if (out.length >= limit) break;
    }
    out.sort((a, b) => (a.at < b.at ? 1 : -1));
    return json(res, 200, { items: out }, { 'Cache-Control': 'no-store' }), true;
  }
  return false;
}
