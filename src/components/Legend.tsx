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

      {/* 추가 피드 — 색은 의미 체계(빨강=안전 위협, 주황=공급 차질, 회색=배경 상태), 링=넓은 지역 상태 */}
      {has('conflict') && (
        <LegendSection title="분쟁 사건" items={[{ color: 'bg-[#ff453a]', label: '점 크기 = 심각도(사망자)' }]} />
      )}
      {has('outbreaks') && (
        <LegendSection title="감염병 발생" items={[{ color: 'bg-[#ff6961]', label: '나라 중심 표시 — 중증 질환은 크게' }]} />
      )}
      {has('tsunami') && (
        <LegendSection title="쓰나미" items={[{ color: 'border-2 border-[#ff453a] bg-transparent', label: '회보 지역(링)' }]} />
      )}
      {has('airraid') && (
        <LegendSection title="우크라이나 경보" items={[{ color: 'bg-[#ff375f]', label: '경보 발령 중인 주(州)' }]} />
      )}
      {has('chokepointFlow') && (
        <LegendSection title="해협 통항" items={[{ color: 'bg-[#ff9f0a]', label: '통항 감소 — 클수록 심각' }]} />
      )}
      {has('food') && (
        <LegendSection title="식량 위기" items={[{ color: 'border-2 border-[#c8823c] bg-transparent', label: 'IPC 3~5단계 나라(링)' }]} />
      )}
      {has('grid') && (
        <LegendSection title="전력망" items={[{ color: 'bg-[#ffb340]', label: '발전 정지 · 수요 편차' }]} />
      )}
      {has('notam') && (
        <LegendSection title="공역 제한" items={[{ color: 'border-2 border-[#a1a1aa] bg-transparent', label: '제한·폐쇄 공역(회색 링)' }]} />
      )}
      {has('bgp') && (
        <LegendSection title="인터넷 경로" items={[{ color: 'bg-[#d4d4d8]', label: 'BGP 하이재킹·누출·트래픽 급감' }]} />
      )}
      {has('sanctionedShips') && (
        <LegendSection title="제재 선박" items={[{ color: 'border-2 border-[#ff453a] bg-transparent', label: '제재 목록과 IMO·MMSI 가 맞는 배(빨간 링)' }]} />
      )}
      {has('fx') && (
        <LegendSection title="통화 약세" items={[{ color: 'bg-[#e5e5ea]', label: '달러 대비 급락 통화' }]} />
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
