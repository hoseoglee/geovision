import { useCallback, useEffect, useState } from 'react';

/**
 * 감사 기록 (hermes 전용, 2026-12-18) — 공개판 가입·로그인·로그아웃·실패·추천·심사·추가, hermes 추천까지 한 목록.
 * max 의 suggest-worker 가 Vercel 비공개 저장소의 기록을 ~/.anima/state/geovision/audit/ 로 옮겨 오면 geovision 서버가 보여 준다.
 */
type Rec = { at: string; type: string; actor?: { name?: string; email?: string; provider?: string } | null; ip?: string; country?: string; city?: string; detail?: Record<string, unknown> };
const LABEL: Record<string, string> = {
  signup: '가입', login: '로그인', logout: '로그아웃', login_failed: '로그인 실패', account_deleted: '계정 삭제',
  suggest_submitted: '추천 접수', cam_report: '카메라 문제 신고', suggest_rate_limited: '추천 한도 초과', suggest_reviewed: '추천 심사', suggest_added: '추천 반영', release: '배포',
};
// 상세 값을 사람이 읽는 말로 — 모르는 키는 그대로 둔다
const KEY: Record<string, string> = { place: '장소', where: '위치', reason: '사유', landmark: '명소', cams: '카메라', names: '명소', note: '메모', provider: '로그인', error: '오류' };
const VAL: Record<string, string> = { suggest: '장소 추천', schedule: '정기 갱신' };
function detailText(d: Record<string, unknown>): string {
  return Object.entries(d)
    .filter(([k]) => k !== 'id' && k !== 'ok')
    .map(([k, v]) => `${KEY[k] || k} ${typeof v === 'object' ? (Array.isArray(v) ? v.join(', ') : JSON.stringify(v)) : (VAL[String(v)] || v)}`)
    .concat(d.ok === false ? ['실패'] : [])
    .join(' · ');
}
// 도커 내부 주소(::ffff:172.x)는 hermes 안에서 들어온 것 — 사람에겐 의미 없는 값
const ipText = (ip?: string) => (!ip || /^(::ffff:)?(172\.|127\.|10\.)/.test(ip) ? '' : ip);
const TONE: Record<string, string> = { login_failed: 'text-rose-300', suggest_rate_limited: 'text-amber-300', account_deleted: 'text-amber-300', suggest_added: 'text-emerald-300', signup: 'text-sky-300' };

export default function AuditLog() {
  const [rows, setRows] = useState<Rec[] | null>(null);
  const [type, setType] = useState('');
  const load = useCallback(() => {
    fetch(`${import.meta.env.BASE_URL}api/audit?limit=300${type ? `&type=${type}` : ''}`).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setRows(d.items || [])).catch(() => setRows([]));
  }, [type]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-2 text-[12px] text-zinc-300">
      <div className="flex gap-2 items-center">
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="종류 고르기"
          className="flex-1 bg-zinc-900 border border-white/10 rounded-lg px-2 py-1.5 text-[12px]">
          <option value="">전체</option>
          {Object.entries(LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button type="button" onClick={load} className="h-8 px-3 rounded-lg border border-white/15 text-[12px] hover:bg-white/[0.06]">새로 보기</button>
      </div>
      <p className="text-[11px] text-zinc-500">공개판 기록은 10분마다 옮겨 옵니다. 최근 300건.</p>
      {rows === null ? <p className="text-zinc-500">불러오는 중…</p> : !rows.length ? <p className="text-zinc-500">기록이 없습니다.</p> : (
        <ul className="divide-y divide-white/5">
          {rows.map((r, i) => (
            <li key={i} className="py-1.5">
              <div className="flex gap-2">
                <span className={`shrink-0 w-[68px] ${TONE[r.type] || 'text-zinc-200'}`}>{LABEL[r.type] || r.type}</span>
                <span className="flex-1 min-w-0 truncate text-zinc-200">{r.actor?.name || '—'}{r.actor?.provider && !(r.actor.name || '').includes(r.actor.provider) ? <span className="text-zinc-500"> ({r.actor.provider})</span> : null}</span>
                <span className="shrink-0 text-zinc-500">{new Date(r.at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
              </div>
              <div className="text-[11px] text-zinc-400 line-clamp-2 break-all">
                {[r.detail ? detailText(r.detail) : '', r.actor?.email, ipText(r.ip), [r.city, r.country].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
