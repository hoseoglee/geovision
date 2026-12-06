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

/** 첫 화면 한 줄 시장 요약 — 브렌트·원/달러·컨테이너 운임 */
export function MarketStrip() {
  const items = useMarket();
  const get = (s: string) => items.find((x) => x.series === s);
  const b = get('brent'), k = get('krw'), w = get('wci');
  if (!b && !k && !w) return null;
  const part = (label: string, val: string, ch: string, title: string) => (
    <span className="whitespace-nowrap" title={title}>
      <span className="text-zinc-500">{label}</span> <span className="text-zinc-200 tabular-nums">{val}</span>
      {ch && <span className="text-zinc-400 tabular-nums"> {ch}</span>}
    </span>
  );
  return (
    <div className="mt-2 flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[11px]" aria-label="시장 지표">
      {b && part('브렌트', `$${b.value.toFixed(1)}`, pct(b.change7d), `브렌트유 현물(EIA) ${b.date} 기준, 7일 변화`)}
      {k && part('원/달러', Math.round(k.value).toLocaleString('ko-KR'), pct(k.change7d), `원/달러(ECB 기준환율) ${k.date} 기준, 7일 변화 — 오르면 원화 약세`)}
      {w && part('운임', `$${w.value.toLocaleString('en-US')}`, pct(w.changeWeek), `Drewry 컨테이너 운임 지수(WCI) ${w.date} 주간, 전주 대비`)}
      <span className="text-[10px] text-zinc-600">7일·주간 변화</span>
    </div>
  );
}
