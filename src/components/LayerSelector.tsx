import { useEffect, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { fetchFeedStatus, type FeedStatusEntry } from '@/providers/feedClient';
import { LAYER_FEED } from '@/providers/IntelFeedsProvider';
import { MenuIcon } from './MenuIcon';

// 아이콘은 MenuIcon(단색 선 아이콘, 글자색 상속)으로 통일 — 이모지 아이콘 사용 안 함
const GROUPS: { title: string; layers: { id: string; label: string; hint: string }[] }[] = [
  {
    title: '위기 신호',
    layers: [
      { id: 'gdacs', label: '재난 경보 (GDACS)', hint: 'UN·EU 재난 경보 — 적색/주황/녹색 단계' },
      { id: 'earthquakes', label: '지진 (USGS)', hint: '규모 2.5 이상, 5분 단위 갱신' },
      { id: 'outages', label: '인터넷 차단 (IODA)', hint: '국가·지역 단위 인터넷 접속 급감' },
      { id: 'gpsjam', label: 'GPS 교란', hint: '항공기 GPS 정확도 저하 지역 — 전날 기준' },
      { id: 'newsSpikes', label: '보도 급증 (GDELT)', hint: '평소보다 보도가 급증한 지역' },
      { id: 'emergency', label: '비상 신호 (항공기)', hint: '스쿼크 7700 비상 · 7600 통신 두절 · 7500 납치' },
    ],
  },
  {
    title: '구조적 위험',
    layers: [
      { id: 'chokepointFlow', label: '해협 통항 (IMF)', hint: '주요 해협 하루 통항 수 — 7일 평균을 직전 90일과 비교, 25% 이상 감소 시 경보' },
      { id: 'conflict', label: '분쟁 사건 (ACLED·UCDP)', hint: '최근 7일 교전·폭격·시위·민간인 공격, 사망자 수' },
      { id: 'notam', label: '공역 제한', hint: 'EASA 분쟁지역 회보(국가 단위) + 미국 FAA 임시 비행제한' },
      { id: 'tsunami', label: '쓰나미 (NOAA)', hint: '미국 쓰나미경보센터 회보 — 최근 72시간, 경보·주의보·권고는 강조' },
      { id: 'airraid', label: '우크라이나 경보', hint: 'alerts.in.ua 실시간 공습·포격 경보, 주(州) 단위' },
      { id: 'grid', label: '전력망', hint: '유럽 발전설비 비계획 정지(ENTSO-E) · 미국 수요 vs 예측 편차(EIA)' },
      { id: 'bgp', label: '인터넷 경로 (Cloudflare)', hint: 'BGP 하이재킹·경로 누출·국가 트래픽 급감, 최근 7일' },
      { id: 'outbreaks', label: '감염병 발생 (WHO)', hint: 'WHO 질병 발생 소식 최근 60일, 나라 중심에 표시' },
      { id: 'food', label: '식량 위기 (FEWS NET)', hint: 'IPC 3단계(위기) 이상 지역이 있는 나라 — 위기·비상·기근' },
      { id: 'fx', label: '통화 약세', hint: '달러 대비 하루 3% 또는 30일 10% 이상 하락(약세 조짐 포함)' },
    ],
  },
  {
    title: '이동체',
    layers: [
      { id: 'mil', label: '군용기 (adsb.lol)', hint: '공개 ADS-B 로 잡히는 군용기, 2분 갱신' },
      { id: 'flights', label: '항공기 (OpenSky)', hint: '약 20분 주기 — 실시간 아님' },
      { id: 'ships', label: '선박 (AIS)', hint: '화면 영역의 AIS 실시간 위치' },
      { id: 'satellites', label: '위성', hint: 'SatNOGS 궤도요소로 현재 위치 계산' },
      { id: 'osint', label: 'OSINT 뉴스', hint: 'GDELT·ReliefWeb 기사 위치' },
    ],
  },
];

// 외부에서 데이터 카운트를 주입받을 수 있도록 props 지원
interface LayerSelectorProps {
  dataCounts?: Record<string, number>;
}

/** 피드 상태 → 레이어 목록에 붙일 짧은 안내 (키가 없어 비어 있는 레이어를 "없음"과 구분) */
function keyHint(st: FeedStatusEntry | undefined): { text: string; title: string } | null {
  if (!st) return null;
  if (st.status === 'needs_key') return { text: '키 대기', title: st.message || '접속 키가 아직 설정되지 않았습니다' };
  if (st.status === 'partial' && /키 필요/.test(st.message || '')) return { text: '일부 키 대기', title: st.message || '' };
  return null;
}

export default function LayerSelector({ dataCounts = {} }: LayerSelectorProps) {
  const { activeLayers, toggleLayer } = useAppStore();
  const [status, setStatus] = useState<Record<string, FeedStatusEntry> | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetchFeedStatus(60_000).then((s) => { if (alive && s) setStatus(s); });
    load();
    const t = setInterval(load, 120_000);
    return () => { alive = false; clearInterval(t); };
  }, []);

  return (
    <div className="space-y-2">
      <h3 className="text-[11px] font-medium tracking-wider text-zinc-400">데이터 레이어</h3>
      {activeLayers.length === 0 && (
        <p className="text-[11px] text-zinc-500 px-2 pb-1">레이어를 켜면 지구본에 실제 데이터가 표시됩니다.</p>
      )}
      {GROUPS.map((g) => (
        <div key={g.title} className="space-y-0.5">
          <div className="text-[10px] text-zinc-500 px-2">{g.title}</div>
          {g.layers.map((layer) => {
            const isActive = activeLayers.includes(layer.id);
            const count = dataCounts[layer.id];
            const hint = keyHint(status?.[LAYER_FEED[layer.id] ?? layer.id]);
            return (
              <label
                key={layer.id}
                title={layer.hint}
                className={`flex items-center gap-2 px-2 py-1.5 rounded cursor-pointer transition-colors
                  ${isActive ? 'bg-white/10 text-zinc-50' : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50'}`}
              >
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={() => toggleLayer(layer.id)}
                  className="accent-zinc-100 w-3.5 h-3.5"
                />
                <span className="text-sm flex-1 flex items-center gap-2 min-w-0">
                  <MenuIcon id={layer.id} /> <span className="truncate">{layer.label}</span>
                </span>
                {hint && (
                  <span title={hint.title} className="shrink-0 text-[10px] px-1.5 py-px rounded border border-amber-400/30 text-amber-300/90">
                    {hint.text}
                  </span>
                )}
                <span className="text-xs tabular-nums text-zinc-500">
                  {isActive ? (count === undefined ? '…' : count === 0 ? '없음' : count.toLocaleString()) : ''}
                </span>
              </label>
            );
          })}
        </div>
      ))}
    </div>
  );
}
