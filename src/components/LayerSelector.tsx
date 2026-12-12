import { useEffect, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { fetchFeedStatus, type FeedStatusEntry } from '@/providers/feedClient';
import { LAYER_FEED } from '@/providers/IntelFeedsProvider';
import { flightSourceFromStatus } from '@/providers/FlightProvider';
import { MenuIcon } from './MenuIcon';

// 아이콘은 MenuIcon(단색 선 아이콘, 글자색 상속)으로 통일 — 이모지 아이콘 사용 안 함
// 이름에는 무엇인지만, 출처는 오른쪽 작은 회색 글자로 — 괄호 출처가 이름을 잘라 먹지 않게
// overlay: 레이어가 아니라 기존 오버레이(예: CCTV)를 켜고 끄는 항목 — 국내 CCTV 는 CCTV 오버레이에 합쳐 보여 준다
// 지도 표식 견본 — 같은 빨강이라도 채운 점(재난문자)과 빈 고리(지진)를 목록에서 짝지을 수 있게
export const SWATCH: Record<string, string> = {
  kralert: 'bg-[#ff453a] ring-1 ring-white',
  krwarn: 'border-2 border-[#ff9f0a]',
  krquake: 'border-2 border-[#ff453a]',
  chokepointFlow: 'bg-[#ff9f0a]',
  outbreaks: 'border-2 border-[#e879f9]',
  notam: 'border-2 border-[#a1a1aa]',
  food: 'border-2 border-[#c8823c]',
  sanctionedShips: 'border-2 border-[#ff453a]',
  newsRadio: 'bg-[#64d2ff]',
};
export type LayerDef = { id: string; label: string; source?: string; hint: string; overlay?: string };
export const GROUPS: { title: string; layers: LayerDef[] }[] = [
  {
    title: '위기 신호',
    layers: [
      { id: 'gdacs', label: '재난 경보', source: 'GDACS', hint: 'UN·EU 재난 경보 — 적색/주황/녹색 단계' },
      { id: 'earthquakes', label: '지진', source: 'USGS', hint: '규모 2.5 이상, 5분 단위 갱신' },
      { id: 'outages', label: '인터넷 차단', source: 'IODA', hint: '국가·지역 단위 인터넷 접속 급감' },
      { id: 'gpsjam', label: 'GPS 교란', source: 'gpsjam', hint: '항공기 GPS 정확도 저하 지역 — 전날 기준' },
      { id: 'newsSpikes', label: '보도 급증', source: 'GDELT', hint: '평소보다 보도가 급증한 지역' },
      { id: 'emergency', label: '비상 신호', source: '항공기', hint: '스쿼크 7700 비상 · 7600 통신 두절 · 7500 납치' },
    ],
  },
  {
    title: '구조적 위험',
    layers: [
      { id: 'chokepointFlow', label: '해협 통항', source: 'IMF', hint: '주요 해협 하루 통항 수 — 7일 평균을 직전 90일과 비교, 25% 이상 감소 시 경보' },
      { id: 'conflict', label: '분쟁 사건', source: 'ACLED·UCDP', hint: '최근 7일 교전·폭격·시위·민간인 공격, 사망자 수' },
      { id: 'notam', label: '공역 제한', source: 'EASA·FAA', hint: 'EASA 분쟁지역 회보(국가 단위) + 미국 FAA 임시 비행제한' },
      { id: 'tsunami', label: '쓰나미', source: 'NOAA', hint: '미국 쓰나미경보센터 회보 — 최근 72시간, 경보·주의보·권고는 강조' },
      { id: 'airraid', label: '우크라 공습경보', source: 'alerts.in.ua', hint: '실시간 공습·포격 경보, 주(州) 단위' },
      { id: 'grid', label: '전력망', source: 'ENTSO-E·EIA', hint: '유럽 발전설비 비계획 정지 · 미국 수요 vs 예측 편차' },
      { id: 'bgp', label: '인터넷 경로', source: 'Cloudflare', hint: 'BGP 하이재킹·경로 누출·국가 트래픽 급감, 최근 7일' },
      { id: 'outbreaks', label: '감염병 발생', source: 'WHO', hint: 'WHO 질병 발생 소식 최근 60일, 나라 중심에 표시' },
      { id: 'food', label: '식량 위기', source: 'FEWS NET', hint: 'IPC 3단계(위기) 이상 지역이 있는 나라 — 위기·비상·기근' },
      { id: 'fx', label: '통화 약세', source: '환율', hint: '달러 대비 하루 3% 또는 30일 10% 이상 하락(약세 조짐 포함)' },
    ],
  },
  {
    title: '한국',
    layers: [
      { id: 'kralert', label: '재난문자', source: '재난안전포털', hint: '최근 24시간 재난문자 — 위급·긴급재난은 크게, 안전안내는 작게. 송출 시군구 중심에 표시' },
      { id: 'krwarn', label: '기상특보', source: '기상청', hint: '지금 발효 중인 육상·해상 특보 — 경보·주의보·예비특보' },
      { id: 'krquake', label: '국내 지진', source: '기상청', hint: '최근 30일 국내 규모 2.0 이상 + 한반도 2,000km 안 국외 지진' },
      { id: 'krcctv', label: '국내 CCTV', source: 'ITS', hint: '고속도로·국도 실시간 영상 — CCTV 레이어에 함께 표시됩니다', overlay: 'cctv' },
    ],
  },
  {
    title: '이동체',
    layers: [
      { id: 'mil', label: '군용기', source: 'adsb.fi', hint: '공개 ADS-B 로 잡히는 군용기, 2분 갱신' },
      { id: 'flights', label: '항공기', source: 'OpenSky', hint: '약 20분 주기 — 실시간 아님' },
      { id: 'ships', label: '선박', source: 'AIS', hint: '화면 영역의 AIS 실시간 위치' },
      { id: 'sanctionedShips', label: '제재 선박', source: 'OpenSanctions·OFAC', hint: '미국·EU·영국·유엔 등 제재 목록에 오른 배 중 지금 AIS 로 잡히는 것 — IMO·MMSI 로 대조' },
      { id: 'satellites', label: '위성', source: 'SatNOGS', hint: '궤도요소로 현재 위치 계산' },
      { id: 'osint', label: 'OSINT 뉴스', source: 'GDELT·ReliefWeb', hint: '기사 위치' },
    ],
  },
  {
    title: '라디오',
    layers: [
      { id: 'newsRadio', label: '뉴스 라디오', source: 'Radio Browser', hint: '전세계 뉴스·시사 라디오 방송국 위치 점 — 점을 누르면 바로 들을 수 있습니다. 나라별 목록은 왼쪽 [뉴스·라디오] 메뉴에서' },
    ],
  },
];

const KEY_WAIT_MSG = 'API 키가 등록되면 자동으로 표시됩니다 (관리자 설정)';
const KEY_PARTIAL_MSG = '일부 출처는 API 키가 등록되면 자동으로 추가됩니다 (관리자 설정)';

// 외부에서 데이터 카운트를 주입받을 수 있도록 props 지원
interface LayerSelectorProps {
  dataCounts?: Record<string, number>;
}

/** 피드 상태 → 키가 없어 비어 있는 레이어를 "없음"과 구분. full=전부 키 대기(켤 수 없음) */
export function keyHint(st: FeedStatusEntry | undefined): { text: string; info: string; full: boolean } | null {
  if (!st) return null;
  if (st.status === 'needs_key') return { text: '키 대기', info: KEY_WAIT_MSG, full: true };
  if (st.status === 'partial' && /키 필요/.test(st.message || '')) return { text: '일부 키 대기', info: KEY_PARTIAL_MSG, full: false };
  return null;
}

export default function LayerSelector({ dataCounts = {} }: LayerSelectorProps) {
  const { activeLayers, toggleLayer, activeOverlays, toggleOverlay } = useAppStore();
  const [status, setStatus] = useState<Record<string, FeedStatusEntry> | null>(null);
  // 터치 기기는 hover 가 없어 '키 대기' 설명을 눌러서 펼친다
  const [infoOpen, setInfoOpen] = useState<string | null>(null);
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
          <div className="text-[11px] font-medium text-zinc-300 px-2 pt-1">{g.title}</div>
          {g.layers.map((layer) => {
            const isActive = layer.overlay ? activeOverlays.includes(layer.overlay) : activeLayers.includes(layer.id);
            const count = dataCounts[layer.id];
            const hint = keyHint(status?.[LAYER_FEED[layer.id] ?? layer.id]);
            // 이미 켜져 있으면 끌 수는 있어야 하므로 꺼진 상태에서만 막는다
            const locked = !!hint?.full && !isActive;
            const infoId = `key-info-${layer.id}`;
            // 항공기는 OpenSky 가 막히면 adsb.fi 대체로 바뀐다 — 출처 칸에 그대로 보여 준다
            const fsrc = layer.id === 'flights' ? flightSourceFromStatus(status) : null;
            const source = fsrc ? fsrc.label : layer.source;
            // 좁은 출처 칸에서 'OpenSanctions·…'처럼 잘리면 아무 출처도 못 읽는다 — 첫 출처만 보이고 전체는 툴팁으로
            const sourceShort = source?.split('·')[0];
            const showInfo = infoOpen === layer.id;
            return (
              <div key={layer.id}>
                <label
                  title={hint ? hint.info : layer.hint}
                  className={`flex items-center gap-2 px-2 py-1.5 rounded transition-colors
                    ${locked ? 'cursor-not-allowed text-zinc-500'
                      : isActive ? 'cursor-pointer bg-white/10 text-zinc-50'
                      : 'cursor-pointer text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800/50'}`}
                >
                  <input
                    type="checkbox"
                    checked={isActive}
                    disabled={locked}
                    aria-describedby={hint ? infoId : undefined}
                    onChange={() => (layer.overlay ? toggleOverlay(layer.overlay) : toggleLayer(layer.id))}
                    className="accent-zinc-100 w-3.5 h-3.5 disabled:opacity-40"
                  />
                  <span className="flex-1 min-w-0">
                    <span className="text-sm flex items-center gap-2 min-w-0">
                      <MenuIcon id={layer.id} /> <span className="truncate">{layer.label}</span>{SWATCH[layer.id] && <span aria-hidden="true" className={`shrink-0 inline-block w-2 h-2 rounded-full ${SWATCH[layer.id]}`} />}
                    </span>
                    {hint && (
                      <button
                        type="button"
                        aria-expanded={showInfo}
                        aria-controls={infoId}
                        onClick={(e) => { e.preventDefault(); setInfoOpen(showInfo ? null : layer.id); }}
                        className="mt-0.5 ml-[22px] inline-flex items-center gap-1 text-[10.5px] text-[#ff9f0a]/90 hover:text-[#ff9f0a]
                          rounded focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
                      >
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                          <circle cx="7.5" cy="15.5" r="5.5" /><path d="m21 2-9.6 9.6" /><path d="m15.5 7.5 3 3L22 7l-3-3" />
                        </svg>
                        {hint.text}
                      </button>
                    )}
                  </span>
                  {source && (
                    <span
                      className={`shrink-0 max-w-[84px] truncate text-[10px] ${fsrc?.fallback ? 'text-[#ff9f0a]/90' : 'text-zinc-500'}`}
                      title={fsrc?.fallback ? `OpenSky 가 응답하지 않아 ${source} 중 — 주요 공항권과 지금 보는 화면 주변만 표시` : `출처: ${source}`}
                    >
                      {sourceShort}
                    </span>
                  )}
                  {isActive && !layer.overlay && (
                    <span className="shrink-0 text-xs tabular-nums text-zinc-500">
                      {count === undefined ? '…' : count === 0 ? '없음' : count.toLocaleString()}
                    </span>
                  )}
                </label>
                {hint && (
                  <p id={infoId} className={showInfo ? 'ml-[30px] mr-2 mb-1 text-[10.5px] leading-snug text-zinc-400' : 'sr-only'}>
                    {hint.info}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
