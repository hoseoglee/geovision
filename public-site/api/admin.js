// 관리자 화면용 (2026-12-18) — 관리자(lib/admin.js isAdmin)만.
// GET ?what=users            가입자 목록 + 계정별 추천 수·이용 기록 묶음 수·마지막 활동·차단 여부
// GET ?what=user&sub=<계정>  한 사람: 가입 정보, 본 카메라·검색 기록(최근 묶음부터), 낸 추천과 처리 상태
// GET ?what=suggestions      모든 추천(최근 순)
// POST {action:'block'|'unblock'|'delete', sub}  차단·해제·계정 지우기 (모두 감사 기록)
import { del } from '@vercel/blob';
import { userFrom } from '../lib/session.js';
import { audit, getJson, putJson, listPaths, json } from '../lib/store.js';
import { isAdmin, keyOf, blockedPath } from '../lib/admin.js';

const tsOf = (p) => Number(p.split('/').pop().split('-')[0]) || 0;
const userPath = (sub) => { const [prov, ...rest] = String(sub).split(':'); return `users/${prov}_${rest.join(':')}.json`; };
const pick = ({ id, at, place, where, note, status, result, by, lang }) => ({ id, at, place, where, note, status, result, lang, by: by ? { sub: by.sub, name: by.name, email: by.email } : null });

async function users() {
  const [upaths, bpaths, spaths, apaths] = await Promise.all([
    listPaths('users/', 2000), listPaths('blocked/', 2000), listPaths('suggest-by/', 10000), listPaths('activity/', 20000),
  ]);
  const blocked = new Set(bpaths.map((p) => p.split('/').pop().replace(/\.json$/, '')));
  const sugg = new Map();
  for (const p of spaths) { const k = p.split('/')[1]; sugg.set(k, (sugg.get(k) || 0) + 1); }
  const act = new Map(); // key → {batches, last, days:Set}
  for (const p of apaths) {
    const [, k, day] = p.split('/');
    const a = act.get(k) || { batches: 0, last: 0, days: new Set() };
    a.batches++; a.last = Math.max(a.last, tsOf(p)); a.days.add(day);
    act.set(k, a);
  }
  const list = (await Promise.all(upaths.map((p) => getJson(p)))).filter(Boolean).map((u) => {
    const k = keyOf(u.sub); const a = act.get(k);
    return {
      sub: u.sub, provider: u.provider, name: u.name, email: u.email, picture: u.picture, lang: u.lang,
      firstSeen: u.firstSeen, lastSeen: u.lastSeen, logins: u.logins || 0, country: u.loginHistory?.[0]?.country || u.firstInfo?.country || '',
      lastLogin: u.loginHistory?.[0] ? { country: u.loginHistory[0].country, city: u.loginHistory[0].city } : null,
      suggestions: sugg.get(k) || 0, activityBatches: a?.batches || 0, activeDays: a?.days.size || 0,
      lastActive: a?.last ? new Date(a.last).toISOString() : null, blocked: blocked.has(k), admin: isAdmin(u),
    };
  });
  list.sort((x, y) => String(y.lastActive || y.lastSeen).localeCompare(String(x.lastActive || x.lastSeen)));
  return { users: list, totals: { users: list.length, blocked: blocked.size, suggestions: spaths.length, activityBatches: apaths.length } };
}

async function user(sub, limit) {
  const k = keyOf(sub);
  const [u, b, apaths, spaths] = await Promise.all([
    getJson(userPath(sub)), getJson(blockedPath(sub)), listPaths(`activity/${k}/`, 20000), listPaths(`suggest-by/${k}/`, 2000),
  ]);
  const recent = apaths.sort((a, c) => tsOf(c) - tsOf(a)).slice(0, limit);
  const batches = (await Promise.all(recent.map((p) => getJson(p)))).filter(Boolean);
  const events = batches.flatMap((x) => (x.events || []).map((e) => ({ ...e, country_ip: x.country }))).sort((a, c) => c.at - a.at);
  const ids = spaths.map((p) => p.split('/').pop().replace(/\.json$/, '')).sort().reverse().slice(0, 100);
  const suggestions = (await Promise.all(ids.map((id) => getJson(`suggestions/${id}.json`)))).filter(Boolean).map(pick);
  return {
    user: u ? { ...u, admin: isAdmin(u) } : { sub, deleted: true }, blocked: b || null, events, suggestions,
    batchesTotal: apaths.length, batchesLoaded: recent.length,
  };
}

async function suggestions(limit) {
  const ids = (await listPaths('suggestions/', 5000)).map((p) => p.split('/').pop().replace(/\.json$/, '')).sort().reverse().slice(0, limit);
  return { suggestions: (await Promise.all(ids.map((id) => getJson(`suggestions/${id}.json`)))).filter(Boolean).map(pick) };
}

async function guard(req) {
  const u = await userFrom(req);
  if (!u) return [null, json({ error: 'login required' }, 401)];
  if (!isAdmin(u)) { await audit(req, 'admin_denied', u, { path: new URL(req.url).search.slice(0, 80) }); return [null, json({ error: 'forbidden' }, 403)]; }
  return [u, null];
}

export async function GET(req) {
  const [, deny] = await guard(req);
  if (deny) return deny;
  const q = new URL(req.url).searchParams;
  const what = q.get('what') || 'users';
  const limit = Math.min(300, Math.max(10, Number(q.get('limit')) || 60));
  try {
    if (what === 'users') return json(await users());
    if (what === 'user' && q.get('sub')) return json(await user(q.get('sub'), limit));
    if (what === 'suggestions') return json(await suggestions(Math.min(300, limit * 2)));
  } catch (e) {
    return json({ error: String(e?.message || e).slice(0, 200) }, 500);
  }
  return json({ error: 'unknown' }, 400);
}

export async function POST(req) {
  const [me, deny] = await guard(req);
  if (deny) return deny;
  let b;
  try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const sub = String(b.sub || '');
  if (!/^[a-z]+:.+/.test(sub)) return json({ error: 'sub required' }, 400);
  if (sub === me.sub) return json({ error: '자기 계정은 바꿀 수 없습니다' }, 400);
  const target = await getJson(userPath(sub));
  const who = { sub, name: target?.name, email: target?.email };
  if (b.action === 'block') {
    await putJson(blockedPath(sub), { at: new Date().toISOString(), by: me.sub, reason: String(b.reason || '').slice(0, 200), ...who });
    await audit(req, 'admin_block', me, who);
    return json({ ok: true });
  }
  if (b.action === 'unblock') {
    await del([blockedPath(sub)]).catch(() => {});
    await audit(req, 'admin_unblock', me, who);
    return json({ ok: true });
  }
  if (b.action === 'delete') {
    const k = keyOf(sub);
    const paths = [userPath(sub), `favs/${k}.json`, ...(await listPaths(`suggest-by/${k}/`, 2000)), ...(await listPaths(`activity/${k}/`, 20000))];
    for (let i = 0; i < paths.length; i += 500) await del(paths.slice(i, i + 500)).catch(() => {});
    await audit(req, 'admin_delete_user', me, { ...who, removed: paths.length });
    return json({ ok: true, removed: paths.length });
  }
  return json({ error: 'unknown action' }, 400);
}
