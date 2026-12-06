import { memo } from 'react';
import { useAppStore } from '@/store/useAppStore';

/** 레이어 범례 — 색상/아이콘 의미 */
export default memo(function Legend() {
  const activeLayers = useAppStore((s) => s.activeLayers);

  if (activeLayers.length === 0) return null;

  const has = (id: string) => activeLayers.includes(id);

  return (
    <div className="space-y-2">
      <div className="text-zinc-500 text-[10px] tracking-widest">범례</div>

      {has('gdacs') && (
        <LegendSection title="재난 경보 (GDACS)" items={[
          { color: 'bg-[#ff453a]', label: '적색 — 심각' },
          { color: 'bg-[#ff9f0a]', label: '주황 — 주의' },
          { color: 'bg-[#34d399]', label: '녹색 — 경미' },
        ]} />
      )}

      {has('earthquakes') && (
        <LegendSection title="지진" items={[
          { color: 'bg-red-400', label: '규모 4.0 미만' },
          { color: 'bg-red-500', label: '규모 4.0 이상 (원 크게)' },
        ]} />
      )}

      {has('outages') && (
        <LegendSection title="인터넷 차단 (IODA)" items={[
          { color: 'border-2 border-[#ff453a] bg-transparent', label: '심각' },
          { color: 'border-2 border-[#ff9f0a] bg-transparent', label: '경고' },
        ]} />
      )}

      {has('gpsjam') && (
        <LegendSection title="GPS 교란 (전날)" items={[
          { color: 'bg-[#ffd60a]/60', label: '교란 항공기 2~10%' },
          { color: 'bg-[#ff453a]/80', label: '교란 항공기 10% 이상' },
        ]} />
      )}

      {has('newsSpikes') && (
        <LegendSection title="보도 급증 (GDELT)" items={[
          { color: 'bg-[#bf5af2]', label: '급증 — 원 크기 = 평소 대비 배수' },
          { color: 'bg-zinc-500', label: '증가했으나 급증 아님' },
        ]} />
      )}

      {has('emergency') && (
        <LegendSection title="비상 신호" items={[
          { color: 'bg-[#ff453a]', label: '7700 일반 비상 · 7600 통신 두절 · 7500 납치' },
        ]} />
      )}

      {has('mil') && (
        <LegendSection title="군용기" items={[
          { color: 'bg-[#ff6b6b]', label: '군용기 (공개 ADS-B)' },
        ]} />
      )}

      {has('satellites') && (
        <LegendSection title="위성" items={[
          { color: 'bg-cyan-400', label: '위성' },
        ]} />
      )}

      {has('flights') && (
        <LegendSection title="항공기" items={[
          { color: 'bg-yellow-400', label: '항공기 (약 20분 전 위치)' },
        ]} />
      )}

      {has('ships') && (
        <LegendSection title="선박 (AIS)" items={[
          { color: 'bg-[#4DA6FF]', label: '선박 — 선종 정보 없음' },
          { color: 'bg-[#FF4500]', label: 'AIS 30분 이상 끊김' },
        ]} />
      )}
    </div>
  );
})

function LegendSection({ title, items }: { title: string; items: { color: string; label: string }[] }) {
  return (
    <div>
      <div className="text-zinc-500 text-[10px] mb-0.5">{title}</div>
      {items.map((item) => (
        <div key={item.label} className="flex items-center gap-2 text-[10px] py-0.5">
          <div className={`w-2 h-2 rounded-sm ${item.color}`} />
          <span className="text-zinc-400">{item.label}</span>
        </div>
      ))}
    </div>
  );
}
