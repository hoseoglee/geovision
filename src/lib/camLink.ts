import { closeSideCard } from '@/components/intel/SideCard';
import { cleanName } from '@/components/intel/common';
import { getAllCCTVs, resolvePublicCam, setMultiCCTVs, toExtraCCTV, ytStatusReady, type CCTVData } from '@/providers/CCTVProvider';
import { useAppStore } from '@/store/useAppStore';
import { flyTo } from '@/store/useIntelStore';

/** 카메라 한 대를 바로 여는 주소 — 좌표를 함께 넣어 전체 색인 없이 그 지역 조각에서 찾는다 */
export function camLink(c: CCTVData): string {
  const q = new URLSearchParams({ cam: c.id, at: `${c.lat.toFixed(5)},${c.lng.toFixed(5)}` });
  return `${location.origin}/app/?${q}`;
}

/** 공유 주소로 들어왔으면 그 카메라를 연다. 'missing' = 이제 없는 카메라 */
export async function openCamFromUrl(): Promise<'none' | 'ok' | 'missing'> {
  const q = new URLSearchParams(location.search);
  const id = q.get('cam');
  if (!id) return 'none';
  const [lat, lng] = (q.get('at') || '').split(',').map(Number);
  // 주소를 비워 둔다 — 새로고침·즐겨찾기 때 같은 카메라가 또 열리지 않게
  history.replaceState(null, '', location.pathname);
  await ytStatusReady; // 끝난 유튜브 방송이 새 영상으로 바뀐 뒤의 목록에서 찾는다
  let cam = getAllCCTVs().find((c) => c.id === id);
  if (!cam && Number.isFinite(lat) && Number.isFinite(lng)) {
    const row = await resolvePublicCam(id, lat, lng);
    if (row) cam = toExtraCCTV(row);
  }
  if (Number.isFinite(lat) && Number.isFinite(lng)) flyTo({ lat: cam?.lat ?? lat, lng: cam?.lng ?? lng, altKm: 4 });
  if (!cam) return 'missing';
  if (window.matchMedia('(max-width: 767px)').matches) closeSideCard();
  useAppStore.getState().setMapFocus({ id: `cctv:${cam.id}`, lat: cam.lat, lng: cam.lng, label: cleanName(cam) });
  setMultiCCTVs([cam]);
  return 'ok';
}
