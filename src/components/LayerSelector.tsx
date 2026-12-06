import { useAppStore } from '@/store/useAppStore';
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

export default function LayerSelector({ dataCounts = {} }: LayerSelectorProps) {
  const { activeLayers, toggleLayer } = useAppStore();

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
