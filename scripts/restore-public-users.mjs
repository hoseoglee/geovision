// 1회용 (2026-12-23): 정지된 Vercel Blob 대신 max 저장소를 채운다 — 감사 기록에서 가입자, 추천 사본에서 추천을 되살린다.
// 이미 있는 파일은 건드리지 않는다. 실행: node scripts/restore-public-users.mjs [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, put } from './pubstore-local.mjs';

const DRY = process.argv.includes('--dry');
const STATE = path.dirname(ROOT);
const by = new Map(), deleted = new Map();
const adir = path.join(STATE, 'audit');
for (const f of fs.readdirSync(adir).filter((x) => x.endsWith('.jsonl')).sort()) for (const l of fs.readFileSync(path.join(adir, f), 'utf8').split('\n')) {
  let r; try { r = JSON.parse(l); } catch { continue; }
  if (r.source !== 'public') continue;
  if (r.type === 'account_deleted') deleted.set(r.actor?.sub, r.at);
  if (r.type === 'admin_delete_user') deleted.set(r.detail?.sub, r.at);
  if (['login', 'signup'].includes(r.type) && r.actor?.sub) by.set(r.actor.sub, [...(by.get(r.actor.sub) || []), r]);
}
let n = 0;
const save = async (p, o) => { if (fs.existsSync(path.join(ROOT, p))) return; n++; if (!DRY) await put(p, JSON.stringify(o)); };
for (const [sub, all] of by) {
  const recs = all.filter((r) => r.at > (deleted.get(sub) || '')).sort((a, b) => b.at.localeCompare(a.at));
  if (!recs.length) continue;
  const hist = recs.map((r) => ({ at: r.at, type: r.type, ip: r.ip || '', country: r.country || '', city: r.city || '', ua: r.ua || '' }));
  const { type: _t, at: _a, ...firstInfo } = hist[hist.length - 1];
  const a = recs[0].actor;
  await save(`users/${sub.replace(':', '_')}.json`, { sub, provider: a.provider, name: a.name || '', email: a.email || '', picture: '',
    firstSeen: hist[hist.length - 1].at, lastSeen: hist[0].at, logins: hist.length, lang: '', firstInfo, loginHistory: hist.slice(0, 100) });
}
const users = n;
const sdir = path.join(STATE, 'suggestions');
for (const f of fs.readdirSync(sdir).filter((x) => x.endsWith('.json'))) {
  const s = JSON.parse(fs.readFileSync(path.join(sdir, f), 'utf8'));
  if (s.source !== 'public' || !s.by?.sub) continue;
  await save(`suggestions/${s.id}.json`, s);
  await save(`suggest-by/${s.by.sub.replace(/[^a-zA-Z0-9_-]/g, '_')}/${s.id}.json`, { id: s.id });
}
console.log(`${DRY ? '[시험] ' : ''}가입자 ${users}명 · 추천 파일 ${n - users}개 되살림`);
