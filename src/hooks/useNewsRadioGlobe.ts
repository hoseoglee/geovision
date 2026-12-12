/**
 * 뉴스 라디오 레이어 (2026-12-13) — 방송국 수천 곳을 점 하나씩(PointPrimitiveCollection, 가벼움).
 * 지구 뒷면 가림은 Globe 의 지평선 가림 처리가 scene.primitives 를 훑어 알아서 한다.
 * 클릭: 점 id 에 { __radio: RadioStation } — Globe 클릭 핸들러가 getRadioPick / nearestRadio 로 읽는다.
 */
import { useEffect, type MutableRefObject } from 'react';
import * as Cesium from 'cesium';
import { useAppStore } from '@/store/useAppStore';
import { useRadioStore, type RadioStation } from '@/store/useRadioStore';

export const RADIO_LAYER = 'newsRadio';
const SKY = Cesium.Color.fromCssColorString('#64d2ff');
const SEL = Cesium.Color.fromCssColorString('#ff375f');

let live: Cesium.PointPrimitiveCollection | null = null;

export function getRadioPick(picked: unknown): RadioStation | null {
  const id = (picked as { id?: unknown } | undefined)?.id as { __radio?: RadioStation } | undefined;
  return id && typeof id === 'object' && '__radio' in id ? id.__radio ?? null : null;
}

const scratch = new Cesium.Cartesian2();
/** 점이 작아 정확히 맞히기 어렵다 → 화면 반경 안 가장 가까운 방송국 */
export function nearestRadio(scene: Cesium.Scene, pos: Cesium.Cartesian2, radiusPx = 14): RadioStation | null {
  const coll = live;
  if (!coll || coll.isDestroyed() || !coll.show) return null;
  const toWin = ((Cesium.SceneTransforms as any).worldToWindowCoordinates
    ?? (Cesium.SceneTransforms as any).wgs84ToWindowCoordinates) as (sc: Cesium.Scene, p: Cesium.Cartesian3, r?: Cesium.Cartesian2) => Cesium.Cartesian2 | undefined;
  let best: RadioStation | null = null;
  let bestD = radiusPx * radiusPx;
  for (let i = 0; i < coll.length; i++) {
    const pt = coll.get(i);
    if (!pt.show) continue;
    const w = toWin(scene, pt.position, scratch);
    if (!w) continue;
    const dx = w.x - pos.x, dy = w.y - pos.y, d = dx * dx + dy * dy;
    if (d < bestD) { bestD = d; best = getRadioPick(pt); }
  }
  return best;
}

export function useNewsRadioGlobe(viewerRef: MutableRefObject<Cesium.Viewer | null>) {
  const on = useAppStore((s) => s.activeLayers.includes(RADIO_LAYER));
  const stations = useRadioStore((s) => s.stations);
  const currentId = useRadioStore((s) => s.current?.id);
  const load = useRadioStore((s) => s.load);
  const setDataCounts = useAppStore((s) => s.setDataCounts);

  useEffect(() => { if (on) load(); }, [on, load]);

  // 점 그리기 — 목록이 바뀌거나 레이어를 켤 때
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed() || !on || !stations.length) return;
    const coll = new Cesium.PointPrimitiveCollection();
    const nearFar = new Cesium.NearFarScalar(3e5, 1.4, 2e7, 0.7);
    for (const s of stations) {
      coll.add({
        position: Cesium.Cartesian3.fromDegrees(s.lng, s.lat),
        pixelSize: s.cast ? 7 : 5.5,
        // 대략 위치(나라 중심 근처)는 옅게 — 실제 송출 위치와 구분
        color: SKY.withAlpha(s.ap ? 0.45 : 0.95),
        outlineColor: Cesium.Color.BLACK.withAlpha(0.6),
        outlineWidth: 1,
        scaleByDistance: nearFar,
        id: { __radio: s },
      });
    }
    viewer.scene.primitives.add(coll);
    live = coll;
    setDataCounts(RADIO_LAYER, stations.length);
    viewer.scene.requestRender();
    return () => {
      if (live === coll) live = null;
      if (!viewer.isDestroyed()) { viewer.scene.primitives.remove(coll); viewer.scene.requestRender(); }
    };
  }, [viewerRef, on, stations, setDataCounts]);

  // 지금 듣는 방송국은 붉은색으로 크게
  useEffect(() => {
    const coll = live;
    const viewer = viewerRef.current;
    if (!coll || coll.isDestroyed() || !viewer) return;
    for (let i = 0; i < coll.length; i++) {
      const pt = coll.get(i);
      const s = getRadioPick(pt);
      if (!s) continue;
      const sel = s.id === currentId;
      pt.color = sel ? SEL : SKY.withAlpha(s.ap ? 0.45 : 0.95);
      pt.pixelSize = sel ? 12 : s.cast ? 7 : 5.5;
      pt.outlineColor = sel ? Cesium.Color.WHITE : Cesium.Color.BLACK.withAlpha(0.6);
      pt.outlineWidth = sel ? 2 : 1;
    }
    viewer.scene.requestRender();
  }, [viewerRef, currentId, on, stations]);
}
