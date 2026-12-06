import { useEffect, useState } from 'react';
import { fetchFeed } from '@/providers/feedClient';

/**
 * 시장 지표(서버 feed 'market') — 브렌트·WTI(EIA), 원/달러(ECB), 컨테이너 운임(Drewry WCI 주간).
 * 지도 점이 아니라 해협 통항 같은 공급 사건 옆에 "같은 기간 시장은 어땠나"를 짧게 붙이는 용도.
 * 값을 못 받으면 아무것도 그리지 않는다(가짜 숫자 금지).
 */
export interface MarketItem {
  id: string; series: 'brent' | 'wti' | 'krw' | 'wci' | string; name: string; unit: string; value: number; date: string;
  change1d?: number | null; change7d?: number | null; change30d?: number | null; changeWeek?: number | null; source?: string; url?: string;
}

const TTL = 30 * 60_000;
function useMarket(): MarketItem[] {
  const [items, setItems] = useState<MarketItem[]>([]);
  useEffect(() => {
    let alive = true;
    const load = () => fetchFeed<MarketItem>('market', { ttlMs: TTL }).then((r) => { if (alive) setItems(r.items); });
    load();
    const t = setInterval(load, TTL);
    return () => { alive = false; clearInterval(t); };
  }, []);
  return items;
}

const pct = (p: number | null | undefined) => (p === null || p === undefined ? '' : `${p < 0 ? '−' : '+'}${Math.abs(p * 100).toFixed(1)}%`);
const md = (d: string) => { const [, m, day] = d.split('-'); return `${Number(m)}/${Number(day)}`; };

/** 해협 통항 사건용 "시장 영향" 블록 — 최근 7일 변화 */
export function MarketImpact({ className = '' }: { className?: string }) {
  const items = useMarket();
  const get = (s: string) => items.find((x) => x.series === s);
  const rows = [
    get('brent') && { k: '브렌트유', v: `$${get('brent')!.value.toFixed(1)}`, c: pct(get('brent')!.change7d), d: get('brent')!.date },
    get('wti') && { k: 'WTI', v: `$${get('wti')!.value.toFixed(1)}`, c: pct(get('wti')!.change7d), d: get('wti')!.date },
    get('wci') && { k: '컨테이너 운임', v: `$${get('wci')!.value.toLocaleString('en-US')}`, c: `${pct(get('wci')!.changeWeek)}(주간)`, d: get('wci')!.date },
  ].filter(Boolean) as { k: string; v: string; c: string; d: string }[];
  if (!rows.length) return null;
  return (
    <div className={`rounded border border-white/10 bg-white/[0.03] px-2 py-1.5 ${className}`}>
      <p className="text-[10.5px] text-zinc-400 mb-0.5">시장 영향 · 같은 기간(최근 7일)</p>
      {rows.map((r) => (
        <div key={r.k} className="flex items-baseline justify-between gap-2 text-[11px] leading-[1.5]">
          <span className="text-zinc-400">{r.k}</span>
          <span className="text-zinc-200 tabular-nums">{r.v} <span className="text-zinc-300">{r.c}</span> <span className="text-zinc-500 text-[10px]">{md(r.d)}</span></span>
        </div>
      ))}
      <p className="text-[10px] text-zinc-500 mt-0.5">EIA·Drewry 공개 수치 — 통항 변화와의 인과를 뜻하지는 않습니다</p>
    </div>
  );
}

/** 첫 화면 한 줄 시장 요약 — 누르면 지표별 값·날짜·출처가 펼쳐진다 */
export function MarketStrip() {
  const items = useMarket();
  const [open, setOpen] = useState(false);
  const get = (s: string) => items.find((x) => x.series === s);
  const b = get('brent'), k = get('krw'), w = get('wci');
  if (!b && !k && !w) return null;
  // 서버 source 문자열('ECB(Frankfurter)')보다 사용자가 찾아갈 수 있는 이름을 보여 준다
  const rows = [
    b && { key: 'brent', label: '브렌트', full: '브렌트유 현물', val: `$${b.value.toFixed(1)}`, ch: pct(b.change7d), chLabel: '7일', date: b.date, src: 'EIA', url: b.url || 'https://www.eia.gov/dnav/pet/hist/RBRTED.htm' },
    k && { key: 'krw', label: '원/달러', full: '원/달러 환율 (오르면 원화 약세)', val: Math.round(k.value).toLocaleString('ko-KR'), ch: pct(k.change7d), chLabel: '7일', date: k.date, src: 'Frankfurter (ECB 기준환율)', url: k.url || 'https://www.frankfurter.app/' },
    w && { key: 'wci', label: '운임', full: '컨테이너 운임 (40피트, 상하이 출발 8개 항로)', val: `$${w.value.toLocaleString('en-US')}`, ch: pct(w.changeWeek), chLabel: '전주 대비', date: w.date, src: 'Drewry WCI', url: w.url || 'https://www.drewry.co.uk/' },
  ].filter(Boolean) as { key: string; label: string; full: string; val: string; ch: string; chLabel: string; date: string; src: string; url: string }[];
  const detailId = 'market-strip-detail';
  return (
    <div className="mt-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailId}
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-start gap-1.5 rounded px-1 py-0.5 -mx-1 text-left text-[12px] leading-[1.5] text-zinc-300 hover:bg-white/[0.05] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
      >
        {/* 제목과 지표를 줄로 나눈다 — 한 줄에 이어 쓰면 좁은 패널에서 "주간 변화(7"처럼 끊기고 끝이 잘렸다 */}
        <span className="flex-1 min-w-0 block">
          <span className="block text-[11px] text-zinc-400">주간 변화(7일)</span>
          <span className="flex flex-wrap gap-x-3 gap-y-0.5">
            {rows.map((r) => (
              <span key={r.key} className="whitespace-nowrap">
                {r.label} <span className="tabular-nums">{r.val}</span>{r.ch && <span className="tabular-nums"> {r.ch}</span>}
              </span>
            ))}
          </span>
        </span>
        <span aria-hidden="true" className={`shrink-0 text-zinc-400 transition-transform ${open ? 'rotate-90' : ''}`}>›</span>
        <span className="sr-only">{open ? '시장 지표 자세히 접기' : '시장 지표 자세히 보기'}</span>
      </button>
      {/* hidden 으로 두어 aria-controls 가 항상 실제 요소를 가리키게 */}
      <dl id={detailId} hidden={!open} className="mt-1 rounded border border-white/10 bg-white/[0.03] px-2 py-1.5 space-y-1.5 text-[11.5px]">
          {rows.map((r) => (
            <div key={r.key}>
              <dt className="text-zinc-400">{r.full}</dt>
              <dd className="text-zinc-300 tabular-nums">
                {r.val}{r.ch && <> · {r.chLabel} {r.ch}</>} · {r.date} 기준 ·{' '}
                <a href={r.url} target="_blank" rel="noopener noreferrer" className="underline decoration-zinc-600 underline-offset-2 hover:text-zinc-50">{r.src}</a>
              </dd>
            </div>
          ))}
          <p className="text-[10.5px] text-zinc-500">공개 수치 그대로입니다. 지도 위 사건과의 인과를 뜻하지는 않습니다.</p>
        </dl>
    </div>
  );
}
