import { useAppStore } from '@/store/useAppStore';
import { MenuIcon } from './MenuIcon';
import { getCCTVCount } from '@/providers/CCTVProvider';

// godMode·vehicles(가짜 감지 표시)는 삭제, 군용기는 데이터 레이어 'mil' 로 이동 (2026-12-06)
// 'conflicts'(분쟁 사건 오버레이)는 손으로 적은 2023~2025년 고정 목록이라 목록에서 뺐다 — 실데이터는 데이터 레이어 '분쟁 사건'(ACLED·UCDP)
// 아이콘은 MenuIcon(단색 선 아이콘)만 쓴다
export const OVERLAYS: { id: string; label: string; dynamic?: boolean }[] = [
  { id: 'satellite', label: '위성사진' },
  { id: 'clouds', label: '구름' },
  { id: 'terrain3d', label: '3D 건물' },
  { id: 'traffic', label: '교통 흐름' },
  { id: 'cctv', label: 'CCTV', dynamic: true },
  { id: 'terminator', label: '낮·밤 경계' },
  { id: 'nightLights', label: '야간 불빛' },
  { id: 'seaTemp', label: '해수면 온도' },
  { id: 'cables', label: '해저 케이블' },
  { id: 'military', label: '군사 기지' },
  { id: 'nuclear', label: '원자력 발전소' },
  { id: 'ports', label: '주요 항구' },
  { id: 'currents', label: '해류' },
  { id: 'sunPos', label: '태양 위치' },
  { id: 'weather', label: '날씨' },
  { id: 'typhoon', label: '태풍' },
  { id: 'volcano', label: '화산' },
  { id: 'wildfire', label: '산불' },
  // 전략 인프라
  { id: 'pipelines', label: '석유·가스관' },
  { id: 'refineries', label: '정유·LNG 시설' },
  { id: 'desalination', label: '해수 담수화' },
  // 센서 커버리지
  { id: 'sensorCoverage', label: '센서 감시 범위' },
];

export default function OverlaySelector() {
  const activeOverlays = useAppStore((s) => s.activeOverlays);
  const toggleOverlay = useAppStore((s) => s.toggleOverlay);

  return (
    <div>
      <h3 className="text-[11px] font-medium tracking-wider text-zinc-400 mb-2">
        지도 위 정보
      </h3>
      <div className="grid grid-cols-2 gap-1">
        {OVERLAYS.map((o) => {
          const active = activeOverlays.includes(o.id);
          return (
            <button
              key={o.id}
              onClick={() => toggleOverlay(o.id)}
              className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] transition-colors
                ${active
                  ? 'bg-zinc-100 text-zinc-950 border border-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-300 hover:bg-zinc-800/50 border border-transparent'
                }`}
            >
              <MenuIcon id={o.id} size={13} />
              <span className="truncate">
                {o.label}
                {o.dynamic && active && (
                  <span className="ml-1 text-[10px] text-zinc-400">({getCCTVCount()})</span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
