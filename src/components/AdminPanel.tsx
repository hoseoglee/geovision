import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Ban, Camera, ChevronRight, MapPin, RefreshCw, Route, Search, ShieldCheck, Trash2, Unlock } from 'lucide-react';
import { getAllCCTVs, setSelectedCCTV } from '@/providers/CCTVProvider';
import { flyTo, useIntelStore } from '@/store/useIntelStore';
import { trName } from '@/i18n/camNames';

/**
 * 공개판 관리자 화면 (2026-12-18 사용자 요청) — 관리자 계정(서버 lib/admin.js)으로 로그인했을 때만 메뉴에 보인다.
 * 사용자 목록 → 한 사람을 누르면 본 카메라·검색·길찾기·추천을 모아 보고, 차단·계정 지우기를 한다.
 * 데이터: /api/admin (Vercel 비공개 저장소의 users/·activity/·suggestions/). 관리자 본인만 보므로 한국어로만 쓴다.
 */
type U = {
  sub: string; provider: string; name: string; email: string; picture?: string; lang?: string; firstSeen: string; lastSeen: string;
  logins: number; country?: string; lastLogin?: { country?: string; city?: string } | null; suggestions: number; activityBatches: number; activeDays: number; lastActive: string | null; blocked: boolean; admin: boolean;
};
type Ev = { t: 'open' | 'cam' | 'search' | 'route'; at: number; id?: string; name?: string; city?: string; country?: string; lat?: number; lng?: number; kind?: string; via?: string; q?: string; where?: string; n?: number; from?: string; to?: string; km?: number; lang?: string; w?: number; h?: number; country_ip?: string };
type Sg = { id: string; at: string; place: string; where?: string; note?: string; status: string; result?: { reason?: string; landmark?: string; cams?: number }; by?: { sub?: string; name?: string; email?: string } | null };
type Login = { at: string; type: 'login' | 'signup'; ip?: string; country?: string; city?: string; ua?: string };
type Detail = { user: Partial<U> & { deleted?: boolean; firstInfo?: { country?: string; city?: string; ua?: string }; loginHistory?: Login[] }; blocked: { at: string } | null; events: Ev[]; suggestions: Sg[]; batchesTotal: number; batchesLoaded: number };

const PROVIDER: Record<string, string> = { google: 'Google', github: 'GitHub', kakao: '카카오', naver: '네이버', facebook: 'Facebook', discord: 'Discord' };
const WHERE: Record<string, string> = { place: '장소 검색', landmarks: '명소 목록', catalog: '전체 목록', news_radio: '뉴스·라디오' };
const STATUS: Record<string, [string, string]> = {
  pending: ['검토 대기', 'text-zinc-300 border-zinc-600'],
  reviewing: ['검토 중', 'text-sky-300 border-sky-700'],
  added: ['지도에 추가됨', 'text-emerald-300 border-emerald-700'],
  exists: ['이미 있음', 'text-emerald-300 border-emerald-800'],
  no_camera: ['카메라 못 찾음', 'text-amber-300 border-amber-700'],
  rejected: ['거절', 'text-rose-300 border-rose-800'],
  error: ['오류', 'text-amber-300 border-amber-700'],
};

/** 브라우저 이름표에서 '기기 · 브라우저'만 뽑는다 (관리자가 한눈에 보도록) */
function device(ua = '') {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
  const br = /SamsungBrowser/.test(ua) ? '삼성 인터넷' : /Edg\//.test(ua) ? 'Edge' : /Whale/.test(ua) ? '웨일' : /OPR\//.test(ua) ? 'Opera'
    : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return [os, br].filter(Boolean).join(' · ') || (ua ? ua.slice(0, 40) : '알 수 없음');
}

function ago(v?: string | number | null) {
  if (!v) return '기록 없음';
  const ms = typeof v === 'number' ? v : Date.parse(v);
  const s = (Date.now() - ms) / 1000;
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}일 전`;
  return new Date(ms).toLocaleDateString('ko-KR');
}
const when = (v: string | number) => new Date(v).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

async function api<T>(q: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/admin${q}`, body ? { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { credentials: 'same-origin' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  return d as T;
}

const btn = 'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-[12px] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 disabled:opacity-50';

function Avatar({ u, size = 8 }: { u: { picture?: string; name?: string }; size?: number }) {
  const cls = size === 8 ? 'w-8 h-8' : 'w-10 h-10';
  return u.picture
    ? <img src={u.picture} alt="" referrerPolicy="no-referrer" className={`${cls} rounded-full bg-zinc-800 flex-shrink-0`} />
    : <div className={`${cls} rounded-full bg-zinc-800 flex-shrink-0 flex items-center justify-center text-[12px] text-zinc-400`} aria-hidden="true">{(u.name || '?').slice(0, 1)}</div>;
}

function StatusBadge({ s }: { s: string }) {
  const [label, cls] = STATUS[s] || [s, 'text-zinc-300 border-zinc-600'];
  return <span className={`flex-shrink-0 px-1.5 py-0.5 rounded border text-[10.5px] ${cls}`}>{label}</span>;
}

function SuggestionRow({ s, onUser }: { s: Sg; onUser?: (sub: string) => void }) {
  return (
    <li className="py-2 border-b border-white/5 last:border-0">
      <div className="flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-zinc-100 text-[12.5px] leading-snug">{s.place}{s.where ? <span className="text-zinc-500"> · {s.where}</span> : null}</p>
          <p className="text-[11px] text-zinc-500">
            {when(s.at)}
            {onUser && s.by?.sub && <> · <button type="button" onClick={() => onUser(s.by!.sub!)} className="underline hover:text-zinc-300 focus:outline-none focus-visible:text-zinc-200">{s.by.name || s.by.email}</button></>}
            {s.result?.cams ? ` · 카메라 ${s.result.cams}대` : ''}
          </p>
        </div>
        <StatusBadge s={s.status} />
      </div>
      {s.note && <p className="mt-1 text-[11.5px] text-zinc-400">“{s.note}”</p>}
      {s.result?.reason && <p className="mt-1 text-[11.5px] text-zinc-500">{s.result.reason}</p>}
    </li>
  );
}

/** 기록 속 카메라를 지도에서 바로 재생 — 목록에 없으면(지금은 빠진 카메라) 그 자리로만 간다 */
function playCam(e: Ev) {
  const cam = getAllCCTVs().find((c) => c.id === e.id);
  if (cam) setSelectedCCTV(cam);
  const lat = cam?.lat ?? e.lat, lng = cam?.lng ?? e.lng;
  if (lat != null && lng != null) flyTo({ lat, lng, altKm: 4 });
  if (!window.matchMedia('(min-width: 768px)').matches) useIntelStore.getState().setMobilePanelOpen(false);
}

type Tab = 'cams' | 'search' | 'suggest' | 'login' | 'all';

function UserDetail({ sub, onBack, onChanged }: { sub: string; onBack: (msg?: string) => void; onChanged: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState('');
  const [limit, setLimit] = useState(60);
  const [tab, setTab] = useState<Tab>('cams');
  const [busy, setBusy] = useState('');
  const [confirmDel, setConfirmDel] = useState(false);
  const [done, setDone] = useState('');

  const load = useCallback(() => {
    setErr('');
    api<Detail>(`?what=user&sub=${encodeURIComponent(sub)}&limit=${limit}`).then(setD).catch((e) => setErr(e.message));
  }, [sub, limit]);
  useEffect(load, [load]);

  const cams = useMemo(() => {
    const m = new Map<string, { e: Ev; n: number; last: number }>();
    for (const e of d?.events || []) {
      if (e.t !== 'cam' || !e.id) continue;
      const x = m.get(e.id);
      if (x) { x.n++; x.last = Math.max(x.last, e.at); } else m.set(e.id, { e, n: 1, last: e.at });
    }
    return [...m.values()].sort((a, b) => b.n - a.n || b.last - a.last);
  }, [d]);
  const logins = d?.user?.loginHistory || [];
  const searches = useMemo(() => (d?.events || []).filter((e) => e.t === 'search' || e.t === 'route'), [d]);

  async function act(action: 'block' | 'unblock' | 'delete') {
    setBusy(action); setErr('');
    try {
      await api('', { action, sub });
      const who = d?.user?.name || '이 사용자';
      if (action === 'delete') { onChanged(); onBack(`${who} 계정을 지웠습니다.`); return; }
      setDone(action === 'block' ? `${who}을(를) 차단했습니다. 다음 화면 열기부터 로그인이 풀립니다.` : `${who}의 차단을 풀었습니다.`);
      load(); onChanged();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(''); setConfirmDel(false); }
  }

  const u = d?.user;
  const tabBtn = (id: Tab, label: string, n?: number) => (
    <button type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
      className={`flex-1 h-8 rounded-lg text-[12px] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
        ${tab === id ? 'bg-sky-400/20 text-sky-100 border border-sky-300/60' : 'text-zinc-300 border border-transparent hover:bg-white/[0.06]'}`}>
      {label}{n != null ? ` ${n}` : ''}
    </button>
  );

  return (
    <div className="space-y-3 text-[12.5px] text-zinc-300">
      <div className="flex items-center">
        <button type="button" onClick={() => onBack()} className="flex-1 inline-flex items-center gap-1 text-[12px] text-zinc-400 hover:text-zinc-100 focus:outline-none focus-visible:underline">
          <ArrowLeft size={14} aria-hidden="true" /> 사용자 목록
        </button>
        <button type="button" onClick={load} aria-label="새로 고침" className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
          <RefreshCw size={14} aria-hidden="true" />
        </button>
      </div>
      {err && <p className="text-rose-300 text-[12px]">불러오지 못했습니다: {err}</p>}
      {!d && !err && <p className="text-zinc-500">불러오는 중…</p>}
      {u && (
        <>
          <div className="flex items-center gap-3">
            <Avatar u={u} size={10} />
            <div className="min-w-0 flex-1">
              <p className="text-zinc-100 font-medium truncate">{u.name || '(이름 없음)'} {u.admin && <span className="ml-1 text-[10.5px] text-sky-300">관리자</span>} {d?.blocked && <span className="ml-1 text-[10.5px] text-rose-300">차단됨</span>}</p>
              <p className="text-[11.5px] text-zinc-500 truncate">{PROVIDER[u.provider || ''] || u.provider} · {u.email || '이메일 없음'}</p>
            </div>
          </div>
          {u.deleted
            ? <p className="text-zinc-500">가입 정보가 지워진 계정입니다. 남은 기록만 보입니다.</p>
            : (
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[11.5px]">
                <dt className="text-zinc-500">가입</dt><dd>{u.firstSeen ? when(u.firstSeen) : '-'}</dd>
                <dt className="text-zinc-500">마지막 로그인</dt><dd>{ago(u.lastSeen)}{logins[0] ? ` · ${[logins[0].country, logins[0].city].filter(Boolean).join(' ')} · ${device(logins[0].ua)}` : ''}</dd>
                <dt className="text-zinc-500">가입한 곳</dt><dd>{[u.firstInfo?.country, u.firstInfo?.city].filter(Boolean).join(' ') || '-'}</dd>
                <dt className="text-zinc-500">화면 언어</dt><dd>{u.lang || '-'}</dd>
              </dl>
            )}

          <div role="tablist" aria-label="기록 종류" className="flex gap-1">
            {tabBtn('cams', '본 카메라', cams.length)}
            {tabBtn('search', '검색', searches.length)}
            {tabBtn('suggest', '추천', d?.suggestions.length)}
            {tabBtn('login', '로그인', logins.length)}
            {tabBtn('all', '전체', d?.events.length)}
          </div>

          {tab === 'cams' && (cams.length ? (
            <ul>
              {cams.map(({ e, n, last }) => (
                <li key={e.id}>
                  <button type="button" onClick={() => playCam(e)} aria-label={`${e.name} 지도에서 재생`}
                    className="w-full flex items-center gap-2 py-1.5 text-left rounded hover:bg-white/[0.05] focus:outline-none focus-visible:bg-white/[0.08]">
                    <Camera size={13} aria-hidden="true" className="text-zinc-500 flex-shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-zinc-100 truncate">{trName(e.name || e.id || '')}</span>
                      <span className="block text-[11px] text-zinc-500 truncate">{[e.city, e.country].filter(Boolean).join(', ')} · {ago(last)}</span>
                    </span>
                    <span className="text-[11px] text-zinc-400 flex-shrink-0">{n}회</span>
                    <ChevronRight size={13} aria-hidden="true" className="text-zinc-500 flex-shrink-0" />
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-zinc-500">본 카메라 기록이 없습니다.</p>)}

          {tab === 'search' && (searches.length ? (
            <ul className="space-y-1.5">
              {searches.map((e, i) => (
                <li key={i} className="flex items-start gap-2">
                  {e.t === 'route' ? <Route size={13} aria-hidden="true" className="mt-0.5 text-zinc-500 flex-shrink-0" /> : <Search size={13} aria-hidden="true" className="mt-0.5 text-zinc-500 flex-shrink-0" />}
                  <span className="flex-1 min-w-0">
                    <span className="block text-zinc-100 break-words">{e.t === 'route' ? `${e.from} → ${e.to}` : e.q}</span>
                    <span className="block text-[11px] text-zinc-500">{e.t === 'route' ? `길찾기${e.km ? ` · ${Math.round(e.km)}km` : ''}` : `${WHERE[e.where || ''] || e.where}${e.n != null ? ` · 결과 ${e.n}곳` : ''}`} · {when(e.at)}</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : <p className="text-zinc-500">검색 기록이 없습니다.</p>)}

          {tab === 'suggest' && (d!.suggestions.length
            ? <ul>{d!.suggestions.map((s) => <SuggestionRow key={s.id} s={s} />)}</ul>
            : <p className="text-zinc-500">낸 추천이 없습니다.</p>)}

          {tab === 'login' && (logins.length ? (
            <ul className="space-y-1.5">
              {logins.map((l, i) => (
                <li key={i} className="flex gap-2 text-[11.5px]">
                  <span className="text-zinc-500 w-[6.5rem] flex-shrink-0">{when(l.at)}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-zinc-200">{l.type === 'signup' ? '가입' : '로그인'} · {[l.country, l.city].filter(Boolean).join(' ') || '지역 모름'}</span>
                    <span className="block text-[11px] text-zinc-500 break-all">{device(l.ua)}{l.ip ? ` · IP ${l.ip}` : ''}</span>
                  </span>
                </li>
              ))}
              {(u.logins || 0) > logins.length && <li className="text-[11px] text-zinc-500 pt-1">기록을 남기기 전 로그인 {(u.logins || 0) - logins.length}번은 시각·장소가 남아 있지 않습니다.</li>}
            </ul>
          ) : <p className="text-zinc-500">로그인 기록이 없습니다.</p>)}

          {tab === 'all' && (d!.events.length ? (
            <ul className="space-y-1">
              {d!.events.map((e, i) => (
                <li key={i} className="flex gap-2 text-[11.5px]">
                  <span className="text-zinc-500 w-[6.5rem] flex-shrink-0">{when(e.at)}</span>
                  <span className="min-w-0 break-words">
                    {e.t === 'open' && <span className="text-zinc-400">지도 열기 ({e.lang}{e.w ? `, 화면 ${e.w}×${e.h}` : ''}{e.country_ip ? `, ${e.country_ip}` : ''})</span>}
                    {e.t === 'cam' && <button type="button" onClick={() => playCam(e)} className="text-left text-zinc-200 hover:underline focus:outline-none focus-visible:underline"><MapPin size={11} aria-hidden="true" className="inline mr-1 text-zinc-500" />{trName(e.name || '')}</button>}
                    {e.t === 'search' && <span className="text-zinc-200">“{e.q}” <span className="text-zinc-500">{WHERE[e.where || ''] || e.where}</span></span>}
                    {e.t === 'route' && <span className="text-zinc-200">길찾기 {e.from} → {e.to}</span>}
                  </span>
                </li>
              ))}
            </ul>
          ) : <p className="text-zinc-500">기록이 없습니다.</p>)}

          {d && d.batchesLoaded < d.batchesTotal && (
            <button type="button" onClick={() => setLimit((n) => n + 120)} className={`${btn} border-white/15 text-zinc-200 hover:bg-white/[0.06]`}>
              더 오래된 기록 불러오기 ({d.batchesLoaded}/{d.batchesTotal}묶음)
            </button>
          )}

          {u.admin && <p className="pt-3 border-t border-white/10 text-[11px] text-zinc-500">관리자 계정은 차단하거나 지울 수 없습니다.</p>}
          {done && <p role="status" className="text-[12px] text-emerald-300">{done}</p>}
          {!u.admin && !u.deleted && (
            <div className="pt-3 border-t border-white/10 space-y-2">
              <p className="text-[11.5px] text-zinc-500">계정 관리</p>
              <div className="flex flex-wrap gap-2">
                {d?.blocked
                  ? <button type="button" disabled={!!busy} onClick={() => act('unblock')} className={`${btn} border-white/15 text-zinc-100 hover:bg-white/[0.06]`}><Unlock size={13} aria-hidden="true" />{busy === 'unblock' ? '푸는 중…' : '차단 풀기'}</button>
                  : <button type="button" disabled={!!busy} onClick={() => act('block')} className={`${btn} border-amber-700 text-amber-200 hover:bg-amber-500/10`}><Ban size={13} aria-hidden="true" />{busy === 'block' ? '막는 중…' : '차단'}</button>}
                {!confirmDel
                  ? <button type="button" disabled={!!busy} onClick={() => setConfirmDel(true)} className={`${btn} border-rose-800 text-rose-300 hover:bg-rose-500/10`}><Trash2 size={13} aria-hidden="true" />계정 지우기</button>
                  : (
                    <span className="flex items-center gap-2">
                      <button type="button" disabled={!!busy} onClick={() => act('delete')} className={`${btn} border-rose-600 bg-rose-600 text-white`}>{busy === 'delete' ? '지우는 중…' : '네, 지웁니다'}</button>
                      <button type="button" onClick={() => setConfirmDel(false)} className={`${btn} border-white/15`}>취소</button>
                    </span>
                  )}
              </div>
              <p className="text-[11px] text-zinc-500">차단하면 바로 다음 화면 열기부터 로그인이 풀리고 다시 로그인할 수 없습니다. 계정 지우기는 가입 정보·즐겨찾기·이용 기록을 지웁니다(차단은 그대로 남습니다).</p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function AdminPanel() {
  const [view, setView] = useState<'users' | 'suggest'>('users');
  const [users, setUsers] = useState<U[] | null>(null);
  const [totals, setTotals] = useState<{ users: number; blocked: number; suggestions: number } | null>(null);
  const [sugg, setSugg] = useState<Sg[] | null>(null);
  const [err, setErr] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    setErr(''); setBusy(true);
    Promise.all([
      api<{ users: U[]; totals: { users: number; blocked: number; suggestions: number } }>('?what=users').then((d) => { setUsers(d.users); setTotals(d.totals); }),
      api<{ suggestions: Sg[] }>('?what=suggestions&limit=60').then((d) => setSugg(d.suggestions)),
    ]).catch((e) => setErr(e.message)).finally(() => setBusy(false));
  }, []);
  useEffect(load, [load]);

  const shown = useMemo(() => {
    const k = q.trim().toLowerCase();
    return (users || []).filter((u) => !k || `${u.name} ${u.email} ${u.provider}`.toLowerCase().includes(k));
  }, [users, q]);

  if (sel) return <UserDetail sub={sel} onBack={(msg) => { setSel(null); setNotice(msg || ''); }} onChanged={load} />;

  return (
    <div className="space-y-3 text-[12.5px] text-zinc-300">
      <div className="flex items-center gap-2">
        <ShieldCheck size={15} aria-hidden="true" className="text-sky-300" />
        <p className="flex-1 text-[11.5px] text-zinc-400">
          {totals ? `공개판 가입자 관리 · 차단 ${totals.blocked}명` : '불러오는 중…'}
        </p>
        <button type="button" onClick={load} disabled={busy} aria-label="새로 고침" className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 disabled:opacity-50">
          <RefreshCw size={14} aria-hidden="true" className={busy ? 'animate-spin' : ''} />
        </button>
      </div>
      <div role="tablist" aria-label="관리 화면" className="flex gap-1">
        {(['users', 'suggest'] as const).map((v) => (
          <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)}
            className={`flex-1 h-8 rounded-lg text-[12.5px] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
              ${view === v ? 'bg-sky-400/20 text-sky-100 border border-sky-300/60' : 'text-zinc-300 border border-transparent hover:bg-white/[0.06]'}`}>
            {v === 'users' ? `사용자${users ? ` ${users.length}` : ''}` : `추천${sugg ? ` ${sugg.length}` : ''}`}
          </button>
        ))}
      </div>
      {err && <p className="text-rose-300 text-[12px]">불러오지 못했습니다: {err}</p>}
      {notice && <p role="status" className="text-[12px] text-emerald-300">{notice}</p>}

      {view === 'users' && (
        <>
          <label className="relative block">
            <span className="sr-only">이름·이메일로 찾기</span>
            <Search size={13} aria-hidden="true" className="absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="이름·이메일로 찾기"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white/[0.06] border border-white/10 text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/30" />
          </label>
          {users && !shown.length && <p className="text-zinc-500">맞는 사용자가 없습니다.</p>}
          <ul>
            {shown.map((u) => (
              <li key={u.sub}>
                <button type="button" onClick={() => setSel(u.sub)} aria-label={`${u.name} 기록 보기`}
                  className="w-full flex items-center gap-2.5 py-2 text-left rounded hover:bg-white/[0.05] focus:outline-none focus-visible:bg-white/[0.08]">
                  <Avatar u={u} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-zinc-100 truncate">
                      {u.name || '(이름 없음)'}
                      {u.admin && <span className="ml-1.5 text-[10.5px] text-sky-300">관리자</span>}
                      {u.blocked && <span className="ml-1.5 text-[10.5px] text-rose-300">차단됨</span>}
                    </span>
                    <span className="block text-[11px] text-zinc-500 truncate">{u.email || PROVIDER[u.provider] || u.provider}</span>
                    <span className="block text-[11px] text-zinc-500">
                      활동 {ago(u.lastActive || u.lastSeen)} · 마지막 로그인 {ago(u.lastSeen)}{u.lastLogin?.country ? ` (${[u.lastLogin.country, u.lastLogin.city].filter(Boolean).join(' ')})` : ''} · 추천 {u.suggestions}건
                    </span>
                  </span>
                  <ChevronRight size={14} aria-hidden="true" className="text-zinc-500 flex-shrink-0" />
                </button>
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-zinc-500">본 카메라·검색 기록은 2026-12-18 이후부터 쌓입니다. 사용자를 누르면 자세히 봅니다.</p>
        </>
      )}

      {view === 'suggest' && (sugg?.length
        ? <ul>{sugg.map((s) => <SuggestionRow key={s.id} s={s} onUser={setSel} />)}</ul>
        : <p className="text-zinc-500">{sugg ? '추천이 없습니다.' : '불러오는 중…'}</p>)}
    </div>
  );
}
