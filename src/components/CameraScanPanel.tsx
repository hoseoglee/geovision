import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Cctv, Video, Compass, Navigation, X, AlertTriangle, ChevronRight } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { distanceKm, Spinner } from './intel/common';
import { camName } from '@/i18n/camNames';
import {
  getAllCCTVs, subscribeAllCCTVs, setSelectedCCTV,
  fetchOsmCamerasByArea, type CCTVData, type OsmCamera,
} from '@/providers/CCTVProvider';

const RADII = [0.5, 1, 2]; // km
// 감시카메라(OSM) 위치·방향 — 2026-12-12 공개 Overpass 서버가 전부 장애(빈 DB·내부 오류·접속 불가)라 사용자 결정으로 보류.
// 서버(/api/osm/cameras)는 남겨 두었으니 쓸 만한 공급처가 생기면 true 로 바꾸면 된다.
const OSM_ENABLED = false;

// 방위각(0=북) → 8방위 한국어
function compass8(deg: number): string {
  const names = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
  return names[Math.round(((deg % 360) + 360) % 360 / 45) % 8];
}

// 카메라 종류·구역을 쉬운 한국어로
function camTypeKo(c: OsmCamera): string {
  const t = (c.camType || '').toLowerCase();
  if (t === 'dome') return '돔형';
  if (t === 'panning' || t === 'ptz') return '회전형(PTZ)';
  if (t === 'fixed') return '고정형';
  return '감시카메라';
}
function zoneKo(c: OsmCamera): string | null {
  const z = (c.zone || '').toLowerCase();
  if (!z) return null;
  if (z.includes('indoor')) return '실내';
  if (z.includes('outdoor')) return '실외';
  if (z.includes('public')) return '공공장소';
  if (z.includes('traffic')) return '교통';
  if (z === 'yes' || z === 'camera') return null;
  return c.zone || null;
}

function cleanName(c: CCTVData): string {
  const n = camName(c).replace(/[\p{Extended_Pictographic}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/gu, '').replace(/\s+/g, ' ').trim();
  return n || c.city || '생중계';
}

export default function CameraScanPanel() {
  const target = useAppStore((s) => s.cameraScanTarget);
  const setTarget = useAppStore((s) => s.setCameraScanTarget);
  const [radiusKm, setRadiusKm] = useState(1);
  const [osm, setOsm] = useState<(OsmCamera & { km: number })[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const allCctvs = useSyncExternalStore(subscribeAllCCTVs, getAllCCTVs, getAllCCTVs);

  // 공개 생중계 CCTV — 로컬 데이터, 즉시
  const localCams = useMemo(() => {
    if (!target) return [] as (CCTVData & { km: number })[];
    return allCctvs
      .filter((c) => c.embedUrl || c.hlsUrl)
      .map((c) => ({ ...c, km: distanceKm(target.lat, target.lng, c.lat, c.lng) }))
      .filter((c) => c.km <= radiusKm)
      .sort((a, b) => a.km - b.km)
      .slice(0, 50);
  }, [allCctvs, target?.lat, target?.lng, radiusKm]);

  // 감시카메라(OSM) — 그 지점 반경만 서버에서
  useEffect(() => {
    if (!target || !OSM_ENABLED) { setOsm([]); setError(null); return; }
    let alive = true;
    setLoading(true); setError(null);
    fetchOsmCamerasByArea(target.lat, target.lng, radiusKm * 1000)
      .then((cams) => {
        if (!alive) return;
        const withKm = cams
          .map((c) => ({ ...c, km: distanceKm(target.lat, target.lng, c.lat, c.lng) }))
          .filter((c) => c.km <= radiusKm) // 반경 밖(조회 오차분) 제거 — 헤더의 '반경 Nkm'와 일치
          .sort((a, b) => a.km - b.km);
        setOsm(withKm);
      })
      .catch((e) => { if (alive) setError(String(e?.message || e)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [target?.lat, target?.lng, radiusKm]);

  // ESC 로 닫기 + 열릴 때 초기 포커스(키보드/스크린리더 진입성)
  useEffect(() => {
    if (!target) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setTarget(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [!!target, setTarget]);

  if (!target) return null;

  const coordText = `${Math.abs(target.lat).toFixed(3)}°${target.lat >= 0 ? 'N' : 'S'}, ${Math.abs(target.lng).toFixed(3)}°${target.lng >= 0 ? 'E' : 'W'}`;

  return (
    <div
      role="dialog"
      aria-label="주변 카메라 목록"
      className="fixed z-50 flex flex-col bg-zinc-900/90 backdrop-blur-md border border-white/10 shadow-2xl
        inset-x-2 bottom-2 max-h-[60vh] rounded-2xl
        md:inset-x-auto md:bottom-auto md:top-[84px] md:left-4 md:w-[360px] md:max-h-[calc(100vh-7rem)] md:rounded-xl"
    >
      {/* 폰: 드래그 핸들(접어 지도 보기 힌트) */}
      <div className="md:hidden mx-auto mt-1.5 h-1 w-9 rounded-full bg-white/20" aria-hidden="true" />
      {/* 헤더 */}
      <div className="flex items-start gap-2 px-4 pt-2.5 pb-2 border-b border-white/10">
        <Cctv size={16} aria-hidden="true" className="mt-0.5 text-zinc-400 shrink-0" />
        <div className="flex-1 min-w-0">
          <h2 className="text-[14px] font-semibold text-zinc-50">주변 카메라</h2>
          <p className="text-[11px] text-zinc-500">{coordText} · 반경 {radiusKm}km</p>
          <p className="text-[11px] text-zinc-500">{OSM_ENABLED ? '여기를 비추는 카메라와 피하는 방향' : '이 주변에서 볼 수 있는 공개 생중계'}</p>
        </div>
        <button
          type="button"
          ref={closeRef}
          onClick={() => setTarget(null)}
          aria-label="닫기"
          className="p-1 rounded-md text-zinc-400 hover:text-zinc-50 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {/* 반경 선택 */}
      <div className="flex items-center gap-1.5 px-4 py-2 border-b border-white/5">
        <span className="text-[11px] text-zinc-500 mr-1">반경</span>
        {RADII.map((r) => (
          <button
            key={r}
            type="button"
            onClick={() => setRadiusKm(r)}
            aria-pressed={radiusKm === r}
            className={`px-2.5 py-1 rounded-md text-[11px] border transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 ${
              radiusKm === r
                ? 'bg-zinc-100 text-zinc-900 border-zinc-100 font-medium'
                : 'bg-white/5 text-zinc-300 border-white/10 hover:bg-white/10'
            }`}
          >
            {r < 1 ? `${r * 1000}m` : `${r}km`}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
        {/* 공개 생중계 CCTV */}
        <section>
          <h3 className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400 mb-1.5">
            <Video size={12} aria-hidden="true" className="text-[#34d399]" />
            공개 생중계 CCTV <span className="text-zinc-600">({localCams.length}) · <span className="md:hidden">탭하면 재생</span><span className="hidden md:inline">눌러 재생</span></span>
          </h3>
          {localCams.length === 0 ? (
            <p className="text-[11.5px] text-zinc-600">이 반경에 등록된 생중계 CCTV가 없습니다.</p>
          ) : (
            <div className="space-y-1">
              {localCams.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setSelectedCCTV(c)}
                  aria-label={`생중계 보기: ${cleanName(c)}, ${Math.round(c.km * 10) / 10}킬로미터`}
                  className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md bg-white/5 hover:bg-white/10 border border-white/10
                    text-[11.5px] text-zinc-200 text-left transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
                >
                  <Video size={12} aria-hidden="true" className="text-[#34d399] shrink-0" />
                  <span className="truncate flex-1">{cleanName(c)}</span>
                  <span className="text-zinc-500 tabular-nums shrink-0">{c.km < 1 ? `${Math.round(c.km * 1000)}m` : `${c.km.toFixed(1)}km`}</span>
                  <ChevronRight size={12} aria-hidden="true" className="text-zinc-500 shrink-0" />
                </button>
              ))}
            </div>
          )}
        </section>

        {OSM_ENABLED ? (
          <>
        {/* 감시카메라 (OSM) — 영상 없음 */}
        <section>
          <h3 className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-400 mb-1.5">
            <Compass size={12} aria-hidden="true" className="text-amber-400" />
            감시카메라 (위치·방향) <span className="text-zinc-600">({osm.length}) · 영상 없음</span>
          </h3>

          {loading && (
            <div className="flex items-center gap-2 text-[12px] text-zinc-400" aria-live="polite">
              <Spinner /> 이 지역 감시카메라를 찾는 중…
            </div>
          )}

          {!loading && error && (
            <p role="alert" className="text-[11.5px] text-zinc-400">
              조회 실패 — 잠시 후 다시 시도하세요. <span className="text-zinc-600">({error})</span>
            </p>
          )}

          {!loading && !error && osm.length === 0 && (
            <p className="text-[11.5px] text-zinc-600">이 반경에 지도에 등록된 감시카메라가 없습니다.</p>
          )}

          {!loading && osm.length > 0 && (
            <div className="space-y-1">
              {osm.map((c) => {
                const dir = c.dir;
                const zone = zoneKo(c);
                return (
                  <div
                    key={c.id}
                    className="flex items-start gap-2 px-2 py-1.5 rounded-md bg-white/[0.03] border border-white/10 text-[11.5px]"
                  >
                    {dir != null ? (
                      <Navigation
                        size={13}
                        aria-hidden="true"
                        className="mt-0.5 text-amber-400 shrink-0"
                        style={{ transform: `rotate(${dir}deg)` }}
                      />
                    ) : (
                      <Cctv size={13} aria-hidden="true" className="mt-0.5 text-amber-400/70 shrink-0" />
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-zinc-200">{camTypeKo(c)}</span>
                        {zone && <span className="text-[10px] px-1 py-px rounded bg-white/5 text-zinc-400">{zone}</span>}
                        <span className="ml-auto text-zinc-500 tabular-nums shrink-0">
                          {c.km < 1 ? `${Math.round(c.km * 1000)}m` : `${c.km.toFixed(1)}km`}
                        </span>
                      </div>
                      {dir != null ? (
                        <p className="text-[10.5px] text-amber-300/80 mt-0.5">
                          {compass8(dir)}쪽을 비춤 — 피하려면 {compass8(dir + 180)}쪽으로
                        </p>
                      ) : (
                        <p className="text-[10.5px] text-zinc-500 mt-0.5">방향 정보 없음</p>
                      )}
                      {(c.operator || c.desc) && (
                        <p className="text-[10px] text-zinc-600 truncate mt-0.5">{c.desc || c.operator}</p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 안내 */}
        <div className="flex items-start gap-1.5 pt-1 text-[10px] leading-relaxed text-zinc-600 border-t border-white/5">
          <AlertTriangle size={11} aria-hidden="true" className="mt-0.5 shrink-0" />
          <span>
            감시카메라 위치·방향은 OpenStreetMap 공개 데이터입니다. 영상은 제공하지 않습니다.
            모든 카메라가 지도에 등록돼 있지는 않으니 참고용으로만 보세요.
          </span>
        </div>
          </>
        ) : (
          <p className="flex items-start gap-1.5 pt-1 text-[10.5px] leading-relaxed text-zinc-500 border-t border-white/5">
            <AlertTriangle size={11} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>감시카메라 위치·방향은 지도 데이터 공급처(공개 OpenStreetMap 서버) 장애로 잠시 쉽니다.</span>
          </p>
        )}
      </div>
    </div>
  );
}
