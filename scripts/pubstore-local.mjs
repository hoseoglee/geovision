// 공개판 저장소(server/pubstore.mjs 가 쓰는 폴더)를 max 에서 바로 읽고 쓴다 — 예전 @vercel/blob 과 같은 모양으로 쓰게 맞춘 것.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export const ROOT = path.join(process.env.GV_STATE_DIR || path.join(os.homedir(), '.anima/state/geovision'), 'public-store');
const abs = (p) => { const f = path.join(ROOT, p); if (!f.startsWith(ROOT + path.sep)) throw new Error(`저장소 밖 경로: ${p}`); return f; };

export async function list({ prefix }) {
  const out = [];
  const walk = (d) => {
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
    for (const e of ents) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.name.endsWith('.json')) out.push({ pathname: path.relative(ROOT, f) }); }
  };
  walk(abs(prefix));
  return { blobs: out, hasMore: false };
}
export async function get(p) { try { return { stream: fs.readFileSync(abs(p), 'utf8') }; } catch (e) { if (e.code === 'ENOENT') return null; throw e; } }
export async function put(p, text) {
  const f = abs(p); fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(`${f}.w.tmp`, text, { mode: 0o600 }); fs.renameSync(`${f}.w.tmp`, f);
}
export async function del(paths) { for (const p of [paths].flat()) fs.rmSync(abs(p), { force: true }); }
