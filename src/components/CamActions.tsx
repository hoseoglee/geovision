import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Flag, Share2, X } from 'lucide-react';
import { PUBLIC } from '@/publicMode';
import { t, useLang } from '@/i18n/publicI18n';
import { cleanName } from './intel/common';
import { camLink } from '@/lib/camLink';
import type { CCTVData } from '@/providers/CCTVProvider';

const BTN = 'min-w-9 h-9 max-md:min-w-10 max-md:h-10 flex items-center justify-center rounded text-zinc-500 hover:text-zinc-100 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300';
const REASONS: [string, string][] = [
  ['no_video', '화면이 안 나와요'], ['wrong_place', '위치나 이름이 달라요'], ['privacy', '사적인 공간이 보여요'], ['other', '다른 문제예요'],
];

/** 카메라 공유·문제 알리기 (2026-12-23, 공개판만) — 개인정보처리방침이 말하는 '화면의 신고 기능'이 실제로는 없었다 */
export default function CamActions({ cctv, label = false }: { cctv: CCTVData; /** 자리가 넉넉하면 깃발 옆에 글자도 */ label?: boolean }) {
  useLang();
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { if (!copied) return; const id = setTimeout(() => setCopied(null), 2500); return () => clearTimeout(id); }, [copied]);
  if (!PUBLIC) return null;
  const name = cleanName(cctv);
  const share = async () => {
    const url = camLink(cctv);
    // 폰은 공유 창(카톡 등), PC 는 주소 복사
    if (navigator.share && window.matchMedia('(pointer: coarse)').matches) {
      try { await navigator.share({ title: `GeoVision — ${name}`, url }); return; }
      catch (e) { if ((e as Error).name === 'AbortError') return; }
    }
    try { await navigator.clipboard.writeText(url); setCopied('ok'); } catch { setCopied('fail'); }
  };
  return (
    <>
      <span className="relative">
        <button type="button" onClick={share} aria-label={t('{name} 공유하기', { name })} title={t('공유하기')} className={BTN}>
          {copied === 'ok' ? <Check size={14} className="text-emerald-300" aria-hidden="true" /> : <Share2 size={14} aria-hidden="true" />}
        </button>
        <span role="status" className={copied ? 'absolute right-0 bottom-full mb-1 px-2 py-1 rounded-md bg-zinc-100 text-zinc-900 text-[11.5px] whitespace-nowrap shadow-lg z-20' : 'sr-only'}>
          {copied === 'ok' ? t('링크를 복사했습니다') : copied === 'fail' ? t('링크를 복사하지 못했습니다') : ''}
        </span>
      </span>
      <button type="button" onClick={() => setOpen(true)} aria-label={t('{name} 문제 알리기', { name })} title={t('문제 알리기')} className={`${BTN} ${label ? 'gap-1.5 px-2' : ''}`}>
        <Flag size={14} aria-hidden="true" />
        {label && <span className="text-[11.5px] whitespace-nowrap">{t('문제 알리기')}</span>}
      </button>
      {open && <ReportDialog cctv={cctv} name={name} onClose={() => setOpen(false)} />}
    </>
  );
}

function ReportDialog({ cctv, name, onClose }: { cctv: CCTVData; name: string; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const doneRef = useRef<HTMLButtonElement>(null);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'fail'>('idle');
  const boxRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    boxRef.current?.querySelector<HTMLElement>('input')?.focus();
    // 뒤의 목록 카드까지 같이 닫히지 않게 먼저 받아 멈춘다
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopImmediatePropagation(); closeRef.current(); }
      if (e.key !== 'Tab') return;
      const els = [...(boxRef.current?.querySelectorAll<HTMLElement>('input,button:not(:disabled)') ?? [])];
      if (!els.length) return;
      const first = els[0], last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); before?.focus?.(); };
  }, []);
  const send = async () => {
    setState('busy');
    const r = await fetch('/api/report', {
      method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'user', id: cctv.id, name: cctv.name, lat: cctv.lat, lng: cctv.lng, reason, note: reason === 'other' ? note : '' }),
    }).catch(() => null);
    setState(r?.ok ? 'done' : 'fail');
  };
  useEffect(() => { if (state === 'done') doneRef.current?.focus(); }, [state]);
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/60" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={boxRef} role="dialog" aria-modal="true" aria-label={t('문제 알리기')} className="w-full max-w-[340px] rounded-2xl border border-white/15 bg-zinc-950 p-4 text-zinc-200 shadow-2xl">
        <div className="flex items-start gap-2 mb-2">
          <div className="flex-1 min-w-0">
            <h2 className="text-[14px] font-semibold text-zinc-50">{t('문제 알리기')}</h2>
            <p className="truncate text-[12px] text-zinc-400">{name}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t('닫기')} className="w-10 h-10 -m-2 flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-50 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"><X size={16} aria-hidden="true" /></button>
        </div>
        {state === 'done' ? (
          <>
            <p role="status" className="py-3 text-[13px]">{t('알려 주셔서 고맙습니다. 확인하겠습니다.')}</p>
            <button ref={doneRef} type="button" onClick={onClose} className="w-full h-11 rounded-lg border border-white/15 text-[13px] hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100">{t('닫기')}</button>
          </>
        ) : (
          <>
            <fieldset className="space-y-1">
              <legend className="sr-only">{t('어떤 문제인가요?')}</legend>
              {REASONS.map(([v, label]) => (
                <label key={v} className={`flex items-center gap-2.5 min-h-[44px] px-3 rounded-lg border cursor-pointer text-[13px] ${reason === v ? 'border-amber-300/60 bg-amber-300/10' : 'border-white/10 bg-white/[0.04] hover:bg-white/[0.08]'}`}>
                  <input type="radio" name="gv-report" value={v} checked={reason === v} onChange={() => setReason(v)} className="accent-amber-300" />
                  {t(label)}
                </label>
              ))}
            </fieldset>
            {reason === 'other' && (
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} aria-label={t('무슨 문제인지 적어 주세요 (선택)')} placeholder={t('무슨 문제인지 적어 주세요 (선택)')}
                className="mt-2 w-full h-11 px-3 rounded-lg bg-white/[0.06] border border-white/10 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/40" />
            )}
            {state === 'fail' && <p role="alert" className="mt-2 text-[12px] text-red-300">{t('보내지 못했습니다. 잠시 뒤 다시 시도해 주세요.')}</p>}
            <button type="button" onClick={send} disabled={!reason || state === 'busy'}
              className="mt-3 w-full h-11 rounded-lg bg-amber-300 text-zinc-900 text-[13px] font-medium disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-100">
              {state === 'busy' ? t('보내는 중…') : t('보내기')}
            </button>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
