// 국내 카메라 중계 출입증 — 공개판에서 http·KBS·무주 카메라는 브라우저가 직접 못 받아 hermes 서버(max)가 넘겨준다.
// 그 중계는 hermes 로그인 밖이라, 여기서 로그인한 사람에게만 6시간짜리 서명 출입증을 준다(서버가 같은 비밀값으로 확인).
import crypto from 'node:crypto';
import { userFrom } from '../lib/session.js';
import { json } from '../lib/store.js';
import { isBlocked } from '../lib/admin.js';

const HOURS = 6;
export async function GET(req) {
  const u = await userFrom(req);
  if (!u || (await isBlocked(u))) return json({ error: 'login required' }, 401);
  const secret = process.env.GV_RELAY_SECRET;
  if (!secret) return json({ error: 'relay off' }, 503);
  const exp = Math.floor(Date.now() / 1000) + HOURS * 3600;
  // 시청자 id: 계정을 드러내지 않는 짧은 해시(동시 시청자 수 세기용)
  const vid = crypto.createHash('sha256').update(String(u.sub)).digest('hex').slice(0, 12);
  const sig = crypto.createHmac('sha256', secret).update(`${exp}.${vid}`).digest('base64url');
  return json({ ticket: `${exp}.${vid}.${sig}`, exp }, 200, { 'Cache-Control': 'no-store' });
}
