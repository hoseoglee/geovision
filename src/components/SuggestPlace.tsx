import { useCallback, useEffect, useState } from 'react';
import { PUBLIC } from '@/publicMode';
import { dateLocale, gap, t, useLang } from '@/i18n/publicI18n';

/**
 * 장소 추천 (2026-12-18) — "여기 카메라가 있으면 좋겠다"는 곳을 받는다.
 * 공개판: Vercel /api/suggest (로그인한 사람만, 하루 5건) / hermes: geovision 서버 /geovision/api/suggest
 * 심사·추가는 max 의 scripts/suggest-worker.mjs 가 10분마다 — AI 가 적합·안전 여부를 보고, 위치를 찾고,
 * 공개 카메라를 찾으면 랜드마크로 더한 뒤 hermes·공개판 둘 다 다시 올린다.
 */
const API = PUBLIC ? '/api/suggest' : `${import.meta.env.BASE_URL}api/suggest`;

type Item = { id: string; at: string; place: string; where?: string; note?: string; status: string; result?: { reason?: string; landmark?: string; cams?: number }; by?: { name?: string; provider?: string } };

const STATUS: Record<string, [string, string]> = {
  pending: ['검토 대기', 'text-zinc-300 border-zinc-600'],
  reviewing: ['검토 중', 'text-sky-300 border-sky-700'],
  added: ['지도에 추가됨', 'text-emerald-300 border-emerald-700'],
  exists: ['이미 지도에 있음', 'text-emerald-300 border-emerald-800'],
  no_camera: ['공개 카메라를 못 찾음', 'text-amber-300 border-amber-700'],
  rejected: ['추가하지 않음', 'text-rose-300 border-rose-800'],
  error: ['처리 중 오류 — 다시 시도 예정', 'text-amber-300 border-amber-700'],
};

export default function SuggestPlace() {
  useLang();
  const [place, setPlace] = useState('');
  const [where, setWhere] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [items, setItems] = useState<Item[] | null>(null);

  const load = useCallback(() => {
    fetch(API, { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : { items: [] })).then((d) => setItems(d.items || [])).catch(() => setItems([]));
  }, []);
  useEffect(() => { load(); }, [load]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (place.trim().length < 2) { setMsg({ ok: false, text: t('장소 이름을 2자 이상 적어 주세요.') }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(API, {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ place, where, note, lang: navigator.language }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.status === 429) setMsg({ ok: false, text: t('하루 {n}건까지 추천할 수 있습니다. 내일 다시 해 주세요.', { n: d.limit ?? 5 }) });
      else if (r.status === 401) setMsg({ ok: false, text: t('로그인이 풀렸습니다. 새로고침해서 다시 로그인해 주세요.') });
      else if (!r.ok) setMsg({ ok: false, text: t('보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.') });
      else {
        setMsg({ ok: true, text: t('받았습니다. 보통 30분 안에 검토해 결과를 아래에 표시합니다.') });
        setPlace(''); setWhere(''); setNote('');
        load();
      }
    } catch {
      setMsg({ ok: false, text: t('보내지 못했습니다. 인터넷 연결을 확인해 주세요.') });
    } finally { setBusy(false); }
  }

  const field = 'w-full rounded-lg bg-zinc-900 border border-white/10 px-3 py-2 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300';
  return (
    <div className="space-y-4 text-[12.5px] text-zinc-300">
      <p className="leading-relaxed">
        {t('"여기 카메라가 있으면 좋겠다" 싶은 곳을 알려 주세요. 검토해서')}{gap()}<b className="text-zinc-100">{t('공개된 카메라를 찾으면 지도에 더합니다')}</b>.
        {gap()}{t('사적인 공간이나 특정인을 비추는 곳은 더하지 않습니다.')}
      </p>
      <form onSubmit={submit} className="space-y-2" aria-label={t('장소 추천')}>
        <label className="block">
          <span className="block text-[11.5px] text-zinc-400 mb-1">{t('장소 이름 (필수)')}</span>
          <input className={field} value={place} onChange={(e) => setPlace(e.target.value)} maxLength={120} required
            placeholder={t('예: 해운대 해수욕장, Times Square')} />
        </label>
        <label className="block">
          <span className="block text-[11.5px] text-zinc-400 mb-1">{t('나라·도시 (있으면 더 정확합니다)')}</span>
          <input className={field} value={where} onChange={(e) => setWhere(e.target.value)} maxLength={120} placeholder={t('예: 부산, 한국')} />
        </label>
        <label className="block">
          <span className="block text-[11.5px] text-zinc-400 mb-1">{t('보고 싶은 이유나 참고 링크 (선택)')}</span>
          <textarea className={`${field} min-h-[64px] resize-y`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={600}
            placeholder={t('예: 해 뜨는 모습을 보고 싶어요 / 유튜브 라이브 주소')} />
        </label>
        <button type="submit" disabled={busy}
          className="w-full h-10 rounded-lg bg-amber-300 text-zinc-900 font-semibold text-[13px] disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-200">
          {busy ? t('보내는 중…') : t('추천 보내기')}
        </button>
        {msg && <p role="status" className={msg.ok ? 'text-emerald-300' : 'text-rose-300'}>{msg.text}</p>}
      </form>

      <div>
        <div className="flex items-center mb-1.5">
          <h4 className="text-[11.5px] font-medium text-zinc-400 flex-1">{PUBLIC ? t('내가 추천한 곳') : '들어온 추천 (공개판 + 여기)'}</h4>
          <button type="button" onClick={load} className="text-[11px] text-zinc-400 hover:text-zinc-200 focus:outline-none focus-visible:underline">{t('새로 보기')}</button>
        </div>
        {items === null ? <p className="text-zinc-500">{t('불러오는 중…')}</p>
          : !items.length ? <p className="text-zinc-500">{t('아직 추천한 곳이 없습니다.')}</p>
          : (
            <ul className="space-y-1.5">
              {items.map((it) => {
                const [label0, cls] = STATUS[it.status] || [it.status, 'text-zinc-300 border-zinc-600'];
                const label = STATUS[it.status] ? t(label0) : label0;
                return (
                  <li key={it.id} className="rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
                    <div className="flex items-start gap-2">
                      <span className="flex-1 text-zinc-100">{it.place}{it.where ? <span className="text-zinc-500"> · {it.where}</span> : null}</span>
                      <span className={`shrink-0 text-[10.5px] px-1.5 py-0.5 rounded border ${cls}`}>{label}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      {new Date(it.at).toLocaleString(dateLocale(), { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      {!PUBLIC && it.by?.name ? ` · ${it.by.name}${it.by.provider ? ` (${it.by.provider})` : ''}` : ''}
                      {it.result?.cams ? ` · ${t('카메라 {n}대', { n: it.result.cams })}` : ''}
                    </div>
                    {it.result?.reason && <p className="mt-1 text-[11.5px] text-zinc-400">{it.result.reason}</p>}
                  </li>
                );
              })}
            </ul>
          )}
      </div>
    </div>
  );
}
