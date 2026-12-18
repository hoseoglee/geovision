// 1회용 (2026-12-18): 감사 기록(max ~/.anima/state/geovision/audit/*.jsonl)의 가입·로그인 건을
// 공개판 가입자 파일(users/*.json)의 loginHistory 로 채운다. 이미 있는 건(같은 시각)은 건너뛴다.
// 실행: node scripts/backfill-login-history.mjs [--dry]
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { get, put } from '@vercel/blob';

const HOME = os.homedir();
const ADIR = path.join(HOME, '.anima/state/geovision/audit');
const DRY = process.argv.includes('--dry');
process.env.BLOB_READ_WRITE_TOKEN ||= execFileSync('bash', [path.join(HOME, '.anima/scripts/secret.sh'), 'get', 'vercel.blob_rw_token'], { encoding: 'utf8' }).trim();

const bySub = new Map();
for (const f of fs.readdirSync(ADIR).filter((x) => x.endsWith('.jsonl'))) {
  for (const line of fs.readFileSync(path.join(ADIR, f), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    if (!['login', 'signup'].includes(r.type) || !r.actor?.sub || r.source === 'hermes') continue;
    const a = bySub.get(r.actor.sub) || [];
    a.push({ at: r.at, type: r.type, ip: r.ip || '', country: r.country || '', city: r.city || '', ua: r.ua || '' });
    bySub.set(r.actor.sub, a);
  }
}

for (const [sub, recs] of bySub) {
  const [prov, ...rest] = sub.split(':');
  const p = `users/${prov}_${rest.join(':')}.json`;
  const b = await get(p, { access: 'private' }).catch(() => null);
  if (!b?.stream) { console.log('가입자 파일 없음', sub); continue; }
  const u = JSON.parse(await new Response(b.stream).text());
  const have = new Set((u.loginHistory || []).map((x) => x.at));
  const merged = [...(u.loginHistory || []), ...recs.filter((x) => !have.has(x.at))]
    .sort((x, y) => y.at.localeCompare(x.at)).slice(0, 100);
  console.log(sub, u.email, `기존 ${have.size} → ${merged.length} (로그인 횟수 ${u.logins})`);
  if (!DRY) await put(p, JSON.stringify({ ...u, loginHistory: merged }), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: true });
}
