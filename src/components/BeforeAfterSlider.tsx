import * as Cesium from 'cesium';
import { Satellite, ChevronRight } from 'lucide-react';
import { useSatCompareStore } from '@/store/useSatCompareStore';

// 도구 메뉴의 "위성사진 전후 비교" — 예전엔 고정된 분쟁지 5곳·고정 날짜(MODIS 250m)만 보여주던 별도 창이었다.
// 이제 사건 카드와 같은 비교 창(SatCompareViewer)을 "지금 화면 가운데" 지점으로 연다.

function screenCenter(): { lat: number; lng: number } | null {
  // Globe.tsx 가 window.__cesiumViewer 로 노출한다(내보내기 기능과 같은 경로)
  const viewer = (window as unknown as { __cesiumViewer?: Cesium.Viewer }).__cesiumViewer;
  if (!viewer || viewer.isDestroyed()) return null;
  const canvas = viewer.scene.canvas;
  const ellipsoid = viewer.scene.globe.ellipsoid;
  const cart = viewer.camera.pickEllipsoid(new Cesium.Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2), ellipsoid)
    ?? viewer.camera.positionWC; // 지구 밖을 보고 있으면 카메라 바로 아래
  const c = ellipsoid.cartesianToCartographic(cart);
  if (!c) return null;
  return { lat: Cesium.Math.toDegrees(c.latitude), lng: Cesium.Math.toDegrees(c.longitude) };
}

export function BeforeAfterToggle() {
  const open = useSatCompareStore((s) => s.open);
  const active = useSatCompareStore((s) => !!s.target);
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-expanded={active}
      onClick={(e) => {
        const c = screenCenter();
        open({ lat: c?.lat ?? 26.56, lng: c?.lng ?? 56.25, label: c ? '지금 화면 가운데' : '호르무즈 해협' }, e.currentTarget);
      }}
      className="w-full flex items-center gap-2 text-left text-[12px] text-zinc-300 hover:text-zinc-50 py-1
        focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 rounded"
    >
      <Satellite size={13} aria-hidden="true" className="text-zinc-400 shrink-0" />
      <span className="flex-1">위성사진 전후 비교 <span className="text-zinc-500">· 지금 화면 가운데</span></span>
      <ChevronRight size={13} aria-hidden="true" className="text-zinc-500 shrink-0" />
    </button>
  );
}
