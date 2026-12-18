// 카메라마다 '처음 들어온 시각' 기록 (2026-12-18) — 목록에서 새로 추가된 카메라를 위에 보이려고.
// /state/cam_first_seen.json = { ids: { 카메라id: 처음 본 시각(초) } }. 첫 채우기는 scripts/backfill-cam-first-seen.py.
// 서버가 외부 DB를 새로 받거나(refreshExtCams) 라이브 목록을 갈아 끼울 때(syncLive) 처음 보는 id 를 지금 시각으로 적는다.
import fs from 'node:fs';
import path from 'node:path';

const FILE = path.join(path.dirname(process.env.CCTV_STATE || '/state/cctv_status.json'), 'cam_first_seen.json');
export const NEW_SEC = 3 * 86400; // 이 기간 안에 들어온 카메라 = '새로 추가'

const read = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')).ids || {}; } catch { return null; } };
let ids = read();
// 기록 파일이 아직 없으면(첫 채우기 전) 지금 있는 카메라를 모두 '새것'으로 적지 않도록 시각 0(오래된 것)으로 둔다
const baseline = ids === null;
if (baseline) ids = {};

/** 처음 보는 카메라를 적는다. 새로 적은 대수를 돌려준다 */
export function markSeen(cams) {
  const now = Math.floor(Date.now() / 1000);
  const fresh = cams.filter((c) => c?.id && !(c.id in ids));
  if (!fresh.length) return 0;
  // 다른 프로그램(첫 채우기 스크립트)이 쓴 내용을 지우지 않게 파일을 다시 읽어 합친다
  const disk = read();
  if (disk) for (const [k, v] of Object.entries(disk)) if (!(k in ids) || (v && v < ids[k])) ids[k] = v;
  const firstRun = baseline && !disk && !Object.keys(ids).length;
  let n = 0;
  for (const c of fresh) if (!(c.id in ids)) { ids[c.id] = firstRun ? 0 : now; n++; }
  try {
    fs.writeFileSync(FILE + '.tmp', JSON.stringify({ v: 1, updatedAt: now, ids }));
    fs.renameSync(FILE + '.tmp', FILE);
  } catch (e) { console.warn('[firstSeen] 저장 실패', e.message); }
  return n;
}
export const addedAt = (id) => ids[id] || 0;
export const isNew = (id, now = Date.now() / 1000) => { const t = ids[id]; return !!t && now - t < NEW_SEC; };
