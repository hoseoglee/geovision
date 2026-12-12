/**
 * 사이버 — 새로 악용 확인된 취약점 (2026-12-07)
 * 원천: 미국 CISA KEV(Known Exploited Vulnerabilities) — 서버 api/feeds/kev 가 6시간마다 최근 7일 추가분을 모은다.
 * 지도 위치가 없는 정보라 지구본 레이어가 아니라 왼쪽 패널의 접는 목록으로 보여 준다.
 * 기본은 한 줄 요약(몇 건·랜섬웨어 악용 몇 건)만, 펼치면 제품·취약점 종류, 항목을 누르면 원문 설명·조치까지.
 */
import { useEffect, useState } from 'react';
import { Bug, ChevronDown, ExternalLink } from 'lucide-react';
import { fetchFeed } from '@/providers/feedClient';

interface KevItem {
  id: string; cve: string; vendor: string; product: string; title: string; typeKo: string;
  desc: string; dateAdded: string; dueDate?: string; ransomware: boolean; action?: string; url: string;
}

const POLL_MS = 30 * 60_000;
const mdKo = (d?: string) => {
  if (!d) return '—';
  const [, m, day] = d.split('-');
  return `${Number(m)}월 ${Number(day)}일`;
};

function KevRow({ it }: { it: KevItem }) {
  const [open, setOpen] = useState(false);
  const detailsId = `kev-${it.cve}`;
  return (
    <li className="rounded-md border border-white/10 bg-white/[0.03]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        onClick={() => setOpen((v) => !v)}
        className="w-full text-left px-2.5 py-1.5 flex items-start gap-2 rounded-md hover:bg-white/[0.05]
          focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
      >
        <span className="flex-1 min-w-0">
          <span className="block text-[12px] text-zinc-100 leading-snug break-words">{it.title}</span>
          <span className="block text-[10.5px] text-zinc-500 mt-0.5">
            {mdKo(it.dateAdded)} 추가
            {it.ransomware && <span className="text-[#ff453a]"> · 랜섬웨어에 쓰임</span>}
          </span>
        </span>
        <ChevronDown size={13} aria-hidden="true" className={`mt-0.5 shrink-0 text-zinc-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id={detailsId} className="px-2.5 pb-2 space-y-1.5 text-[11px] text-zinc-400">
          <dl className="grid grid-cols-[4.5rem_1fr] gap-x-2 gap-y-0.5">
            <dt className="text-zinc-500">제조사</dt><dd className="text-zinc-300">{it.vendor}</dd>
            <dt className="text-zinc-500">제품</dt><dd className="text-zinc-300">{it.product}</dd>
            <dt className="text-zinc-500">종류</dt><dd className="text-zinc-300">{it.typeKo}</dd>
            <dt className="text-zinc-500">조치 기한</dt><dd className="text-zinc-300">{mdKo(it.dueDate)} (미국 연방기관 기준)</dd>
          </dl>
          {/* 원문 설명은 영어 그대로 — 기계 번역으로 의미가 바뀌지 않게 */}
          <p lang="en" className="leading-snug text-zinc-400">{it.desc}</p>
          <a
            href={it.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-zinc-300 hover:text-zinc-50 underline-offset-2 hover:underline"
          >
            {it.cve} 상세(NVD) <ExternalLink size={11} aria-hidden="true" />
          </a>
        </div>
      )}
    </li>
  );
}

export default function CyberKevPanel({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const [items, setItems] = useState<KevItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const r = await fetchFeed<KevItem>('kev', { ttlMs: POLL_MS - 5_000 });
      if (!alive) return;
      setItems(r.items.filter((x) => typeof x?.cve === 'string'));
      setError(r.items.length === 0 && r.ok === false ? (r.error || '불러오지 못함') : null);
    };
    load();
    const t = setInterval(load, POLL_MS);
    return () => { alive = false; clearInterval(t); };
  }, []);

  const n = items?.length ?? 0;
  const ransom = items?.filter((x) => x.ransomware).length ?? 0;

  return (
    <section aria-labelledby="kev-title">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="kev-list"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.08]
          text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
      >
        <Bug size={14} aria-hidden="true" className={ransom ? 'text-[#ff453a]' : n ? 'text-[#ff9f0a]' : 'text-zinc-400'} />
        <span className="flex-1 min-w-0">
          <span id="kev-title" className="block text-[12.5px] text-zinc-200">
            사이버 — 새로 악용 확인된 취약점 {items === null ? '…' : `${n}건`}
          </span>
          <span className="block text-[10.5px] text-zinc-500">
            최근 7일 · 미국 CISA 목록
            {ransom > 0 && <span className="text-[#ff453a]"> · 랜섬웨어에 쓰인 것 {ransom}건</span>}
          </span>
        </span>
        <ChevronDown size={14} aria-hidden="true" className={`shrink-0 text-zinc-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div id="kev-list" className="mt-2">
          {error && n === 0 ? (
            <p role="alert" className="text-[11.5px] text-zinc-400 px-1">취약점 목록을 불러오지 못했습니다. ({error})</p>
          ) : n === 0 ? (
            <p className="text-[11.5px] text-zinc-500 px-1">최근 7일 동안 새로 추가된 취약점이 없습니다.</p>
          ) : (
            <>
              <p className="text-[10.5px] text-zinc-500 px-1 mb-1.5">실제 공격에 쓰인 것이 확인돼 패치가 급한 항목입니다. 누르면 자세히 봅니다.</p>
              <ul className="space-y-1">
                {items!.map((it) => <KevRow key={it.cve} it={it} />)}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  );
}
