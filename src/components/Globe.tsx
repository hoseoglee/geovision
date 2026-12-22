

import { PUBLIC } from '@/publicMode';
import { useEffect, useRef, useCallback, useState } from 'react';
import * as Cesium from 'cesium';
import { useAppStore } from '@/store/useAppStore';
import type { SatelliteData } from '@/providers/SatelliteProvider';
import { propagateSatellite, SATELLITE_SENSOR_DB } from '@/providers/SatelliteProvider';
import type { FlightData } from '@/providers/FlightProvider';
import type { MilAircraftData } from '@/providers/AdsbProvider';
import type { ShipData } from '@/providers/ShipProvider';
import { fetchSatellites } from '@/providers/SatelliteProvider';
import { fetchFlights, flightViewCenter } from '@/providers/FlightProvider';
import { fetchEarthquakes } from '@/providers/EarthquakeProvider';
import { fetchShips, getLastShips, SHIP_RENDER_CAP, type ShipBBox } from '@/providers/ShipProvider';
import { getFeedMeta } from '@/providers/feedClient';
import { fetchCCTVs, isLandmarkCam, cctvKindOf, CCTV_KINDS, CCTV_KIND_COLOR, landmarkNameOf, setSelectedCCTV, bootstrapWindyCams, subscribeAllCCTVs, loadExtraCams, loadNearbyWindy, releaseDynamicCams, type CCTVData } from '@/providers/CCTVProvider';
import { fetchMilAircraft } from '@/providers/AdsbProvider';
import { fetchWeather, weatherCodeToIcon } from '@/providers/WeatherProvider';
import { fetchTyphoons } from '@/providers/TyphoonProvider';
import { fetchVolcanoes } from '@/providers/VolcanoProvider';
import { fetchWildfires } from '@/providers/WildfireProvider';
import { fetchOsint, type OsintData, escapeHtml, sanitizeUrl } from '@/providers/OsintProvider';
import { CHOKEPOINTS } from '@/data/chokepoints';
import {
  SUBMARINE_CABLES, MILITARY_BASES, NUCLEAR_PLANTS, MAJOR_PORTS, OCEAN_CURRENTS,
  PIPELINES, REFINERIES, DESALINATION_PLANTS,
} from '@/data/overlayData';
import { CONFLICT_EVENTS, getConflictEventsInTimeRange } from '@/data/conflictEvents';
import { getSunPosition } from '@/components/SunPosition';
import { useCorrelationStore } from '@/store/useCorrelationStore';
import { useTimelineStore } from '@/store/useTimelineStore';
import { useNewsClusterStore } from '@/store/useNewsClusterStore';
import { getVisibleClusterState } from '@/osint/NewsClusterEngine';
import type { SpatialEntity } from '@/correlation/SpatialIndex';
import crtShader from '@/filters/crt';
import nightVisionShader from '@/filters/nightVision';
import thermalShader from '@/filters/thermal';
import flirShader from '@/filters/flir';
import animeShader from '@/filters/anime';
import lutShader from '@/filters/lut';
import { LOW_MEMORY_DEVICE } from '@/utils/device';
import { createHeatmapPrimitive, createHaloPrimitive, precisionForAltitude, aggregatePoints, type HeatmapPoint } from '@/layers/HeatmapLayer';
import { AnomalyHaloDetector } from '@/layers/AnomalyHaloDetector';
import { useGeofenceGlobe } from "@/hooks/useGeofenceGlobe";
import { useMeasurementGlobe } from "@/hooks/useMeasurementGlobe";
import { trajectoryDB, TrajectoryRenderer, type PositionRecord } from '@/trajectory';
import { useTrajectoryStore } from '@/store/useTrajectoryStore';
import { behavioralProfiler } from '@/behavioral';
import { useDarkVesselStore, CHOKEPOINT_GATES } from '@/store/useDarkVesselStore';
import { useInfoWarfareGlobe } from '@/hooks/useInfoWarfareGlobe';
import { useIntelLayersGlobe, getIntelPick, nearestIntel, type OcclusionColl, setSelectedLabelAnchor } from '@/hooks/useIntelLayersGlobe';
import { useNewsRadioGlobe, getRadioPick, nearestRadio } from '@/hooks/useNewsRadioGlobe';
import { useRadioStore } from '@/store/useRadioStore';
import { useIntelStore, ALT_BY_KIND } from '@/store/useIntelStore';
import { t as tr, useLang } from '@/i18n/publicI18n';
import { camName, trName, subscribeCamNames } from '@/i18n/camNames';

/** 명소 카메라 금색 이름표 — 명소 이름(없으면 카메라 이름)을 화면 언어로 */
const starLabelOf = (cam: CCTVData) => { const lm = landmarkNameOf(cam); return `★ ${lm ? trName(lm) : camName(cam)}`; };

const FILTER_SHADERS: Record<string, string> = {
  crt: crtShader,
  nightVision: nightVisionShader,
  thermal: thermalShader,
  flir: flirShader,
  anime: animeShader,
  lut: lutShader,
};

// 비행기 아이콘 SVG — 밝은 노란색, 큰 삼각형
const AIRPLANE_SVG = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><polygon points="16,2 10,24 16,20 22,24" fill="#FFD700" stroke="#FFF" stroke-width="1"/><polygon points="6,14 16,10 26,14 16,12" fill="#FFD700" stroke="#FFF" stroke-width="0.5"/></svg>`)}`;

// 위성 아이콘 — 밝은 시안 다이아몬드
const SATELLITE_SVG = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16"><polygon points="8,1 15,8 8,15 1,8" fill="#00FFFF" stroke="#FFF" stroke-width="0.5" opacity="0.9"/></svg>`)}`;

// ISS 전용 아이콘 — 크고 눈에 띄는 금색 마커
const ISS_SVG = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="none" stroke="#FFD700" stroke-width="2" opacity="0.6"/><circle cx="20" cy="20" r="8" fill="#FFD700" stroke="#FFF" stroke-width="1.5"/><line x1="2" y1="20" x2="38" y2="20" stroke="#FFD700" stroke-width="2" opacity="0.8"/><line x1="20" y1="8" x2="20" y2="32" stroke="#FFD700" stroke-width="1" opacity="0.5"/></svg>`)}`;

// CCTV 표시 — 녹색 점 (카메라 아이콘 제거, PointPrimitiveCollection 사용)
// 랜드마크 CCTV 만 별 모양(2026-12-12) — 사건 마커(노랑·주황 원)와 색이 겹쳐 원으로는 구분이 안 됐다
const LANDMARK_CAM_SVG = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><polygon points="16,2 20.2,11.6 30.5,12.4 22.6,19.2 25,29.3 16,23.9 7,29.3 9.4,19.2 1.5,12.4 11.8,11.6" fill="#FFD23F" stroke="#111" stroke-width="3" stroke-linejoin="round"/><polygon points="16,2 20.2,11.6 30.5,12.4 22.6,19.2 25,29.3 16,23.9 7,29.3 9.4,19.2 1.5,12.4 11.8,11.6" fill="none" stroke="#FFF" stroke-width="1.3" stroke-linejoin="round"/></svg>`)}`;

// 선박 아이콘 — 밝은 파란색 삼각형 (위를 향하는 뱃머리)
const SHIP_SVG = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20"><polygon points="10,2 4,16 10,13 16,16" fill="#4DA6FF" stroke="#FFF" stroke-width="0.8"/></svg>`)}`;

// 군용기 — 일반 항공기(노랑)와 구분되는 산호색
const MIL_COLOR = Cesium.Color.fromCssColorString('#ff6b6b');

const SHIP_TYPE_COLORS: Record<string, Cesium.Color> = {
  cargo: Cesium.Color.fromCssColorString('#4DA6FF'),
  tanker: Cesium.Color.fromCssColorString('#FF8C00'),
  passenger: Cesium.Color.fromCssColorString('#FF69B4'),
  fishing: Cesium.Color.fromCssColorString('#90EE90'),
  military: Cesium.Color.fromCssColorString('#FF4444'),
};

type PrimitiveRef = Cesium.PointPrimitiveCollection | Cesium.BillboardCollection | null;

type BillboardMeta = {
  type: 'satellite';
  data: SatelliteData;
} | {
  type: 'flight';
  data: FlightData;
} | {
  type: 'ship';
  data: ShipData;
} | {
  type: 'adsb';
  data: MilAircraftData;
};

/** 지진 이름 → USGS 상세 페이지 (클릭 상세에서 'USGS 에서 보기' 링크) */
const quakeUrlByName = new Map<string, string | undefined>();

interface TooltipState {
  x: number;
  y: number;
  lines: string[];
  color: string;
}

/** 지역만 보기 반경 밖인지 (대권 거리) */
/**
 * 지금 화면이 보는 범위(2026-12-12 — "보이는 곳만 받아서 빠르게").
 * 가까이(고도 3,000km 아래)면 화면 사각형, 멀리서 지구를 통째로 보면 범위 없이 고르게 솎은 일부만.
 */
const VIEW_LIMIT_NEAR = 5000, VIEW_LIMIT_FAR = 2500;
function currentView(v: Cesium.Viewer | null): { bbox?: string; limit: number } {
  if (!v || v.isDestroyed()) return { limit: VIEW_LIMIT_FAR };
  if (v.camera.positionCartographic.height > 3_000_000) return { limit: VIEW_LIMIT_FAR };
  const rect = v.camera.computeViewRectangle(v.scene.globe.ellipsoid);
  if (!rect) return { limit: VIEW_LIMIT_FAR };
  const d = Cesium.Math.toDegrees;
  // 화면 가장자리에서 막 들어오는 것도 보이게 10% 여유 (서버는 날짜변경선 걸친 범위도 처리)
  const padLat = (d(rect.north) - d(rect.south)) * 0.1;
  const s = Math.max(-90, d(rect.south) - padLat), n = Math.min(90, d(rect.north) + padLat);
  return { bbox: [s, d(rect.west), n, d(rect.east)].map((x) => x.toFixed(3)).join(','), limit: VIEW_LIMIT_NEAR };
}

function outsideRegion(f: { lat: number; lng: number; radiusKm: number } | null, lat: number, lng: number): boolean {
  if (!f) return false;
  const R = 6371, toR = Math.PI / 180;
  const dLat = (lat - f.lat) * toR, dLng = (lng - f.lng) * toR;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(f.lat * toR) * Math.cos(lat * toR) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a))) > f.radiusKm;
}

export default function Globe() {
  useLang();
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Cesium.Viewer | null>(null);
  const stageRef = useRef<Cesium.PostProcessStage | Cesium.PostProcessStageComposite | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);
  const [windyCamsVersion, setWindyCamsVersion] = useState(0);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; lat: number; lng: number } | null>(null);
  // 3D 지구본(WebGL)을 켜지 못했거나 도중에 끊긴 경우 — 예전엔 예외 하나로 앱 전체가 검은 화면이 됐다(2026-12-12)
  const [glProblem, setGlProblem] = useState<'init' | 'lost' | null>(null);
  const lastMouseUpdateRef = useRef(0);

  // Billboard → 데이터 매핑 (호버/클릭용)
  const billboardDataMap = useRef<Map<any, BillboardMeta>>(new Map());
  // 호버 시 궤도/항적 엔티티
  const hoverTrailRef = useRef<Cesium.Entity[]>([]);

  // Primitive 기반 레이어 참조 (Entity 대신 → 성능 대폭 향상)
  const satPrimitiveRef = useRef<PrimitiveRef>(null);
  const flightPrimitiveRef = useRef<Cesium.BillboardCollection | null>(null);
  const shipPrimitiveRef = useRef<Cesium.BillboardCollection | null>(null);
  const earthquakeEntitiesRef = useRef<Cesium.Entity[]>([]);
  const quakeAnimFrameRef = useRef<number>(0);
  const issEntitiesRef = useRef<Cesium.Entity[]>([]);
  const overlayEntitiesRef = useRef<Cesium.Entity[]>([]);
  const overlayImageryRef = useRef<Cesium.ImageryLayer[]>([]);
  const buildingsTilesetRef = useRef<Cesium.Cesium3DTileset | null>(null);
  const cctvPrimitiveRef = useRef<Cesium.PointPrimitiveCollection | null>(null);
  const cctvListRef = useRef<unknown>(null);
  const cctvLabelCollRef = useRef<Cesium.LabelCollection | null>(null);
  // 카메라 이름 사전(화면 언어)이 늦게 도착하면 이미 붙은 이름표 글자만 바꾼다(2026-12-18)
  useEffect(() => subscribeCamNames(() => {
    const coll = cctvLabelCollRef.current;
    if (!coll || coll.isDestroyed()) return;
    let changed = false;
    for (let i = 0; i < coll.length; i++) {
      const lbl = coll.get(i) as Cesium.Label & { gvCam?: CCTVData };
      const cam = lbl.gvCam;
      if (!cam) continue;
      const text = landmarkNameOf(cam) != null && lbl.text.startsWith('★') ? starLabelOf(cam) : camName(cam);
      if (lbl.text !== text) { lbl.text = text; changed = true; }
    }
    if (changed) viewerRef.current?.scene.requestRender();
  }), []);
  const cctvStarCollRef = useRef<Cesium.BillboardCollection | null>(null);
  // CCTV LOD: FOV/썸네일 엔티티 (저고도에서만 동적 생성)
  const cctvFovEntitiesRef = useRef<Cesium.Entity[]>([]);
  const cctvThumbnailEntitiesRef = useRef<Cesium.Entity[]>([]);
  // CCTV Billboard → CCTVData 매핑 (클릭 핸들링)
  const cctvBillboardDataRef = useRef<Map<any, CCTVData>>(new Map());
  // CCTV 카메라 이동 리스너 해제 함수
  const cctvCameraListenerRef = useRef<(() => void) | null>(null);
  const adsbPrimitiveRef = useRef<Cesium.BillboardCollection | null>(null);
  // 신규 인텔 레이어(useIntelLayersGlobe)의 점·라벨 — 지평선 가림 처리 대상
  const intelOcclusionRef = useRef<Set<OcclusionColl>>(new Set());
  const adsbLabelCollRef = useRef<Cesium.LabelCollection | null>(null);

  // Phase 1 — 데이터 강화 레이어
  const weatherBillboardRef = useRef<Cesium.BillboardCollection | null>(null);
  const weatherLabelRef = useRef<Cesium.LabelCollection | null>(null);
  const typhoonEntitiesRef = useRef<Cesium.Entity[]>([]);
  const typhoonBillboardRef = useRef<Cesium.BillboardCollection | null>(null);
  const volcanoEntitiesRef = useRef<Cesium.Entity[]>([]);
  const wildfirePointsRef = useRef<Cesium.PointPrimitiveCollection | null>(null);

  // OSINT 뉴스 마커
  const osintEntitiesRef = useRef<Cesium.Entity[]>([]);

  // News Cluster Timelapse arcs & markers
  const clusterArcEntitiesRef = useRef<Cesium.Entity[]>([]);
  const clusterMarkerEntitiesRef = useRef<Cesium.Entity[]>([]);

  // Timeline playback markers
  const timelineMarkersRef = useRef<Cesium.Entity[]>([]);

  // Trajectory tracking
  const trajectoryRendererRef = useRef<TrajectoryRenderer | null>(null);
  const trajectoryEntityMapRef = useRef<Map<string, { lat: number; lng: number; altitude: number; heading: number; speed: number; entityType: 'flight' | 'ship' | 'adsb' }>>(new Map());

  // Dark vessel visualization
  const darkGapEntitiesRef = useRef<Cesium.Entity[]>([]);
  const chokepointGateEntitiesRef = useRef<Cesium.Entity[]>([]);

  // Sensor coverage footprint
  const sensorCoverageEntitiesRef = useRef<Cesium.Entity[]>([]);
  const satDataRef = useRef<SatelliteData[]>([]);
  /** 사용자가 직접 지구를 움직였는지 — 첫 화면 자동 이동을 건너뛰는 기준 */
  const userMovedCameraRef = useRef(false);
  const [satDataVersion, setSatDataVersion] = useState(0);

  const activeFilters = useAppStore((s) => s.activeFilters);
  const filterParams = useAppStore((s) => s.filterParams);
  const activeOverlays = useAppStore((s) => s.activeOverlays);
  const cctvLandmarkOnly = useAppStore((s) => s.cctvLandmarkOnly);
  const cctvKinds = useAppStore((s) => s.cctvKinds);
  const cameraTarget = useAppStore((s) => s.cameraTarget);
  const activeLayers = useAppStore((s) => s.activeLayers);
  const regionFocus = useAppStore((s) => s.regionFocus);
  const mapFocus = useAppStore((s) => s.mapFocus);
  const showBorders = useAppStore((s) => s.showBorders);
  const mapLang = useLang();
  // 지역만 보기 중이면 반경 밖은 그리지 않는다(항공기·선박·군용기)
  const regionFocusRef = useRef(regionFocus);
  regionFocusRef.current = regionFocus;
  const setRegionFocus = useAppStore((s) => s.setRegionFocus);
  // 항공기·선박·군용기를 모두 끄면 지역만 보기도 푼다(다음에 켤 때 영문 모르고 일부만 보이지 않게)
  useEffect(() => {
    if (regionFocus && !['flights', 'ships', 'mil'].some((l) => activeLayers.includes(l))) setRegionFocus(null);
  }, [activeLayers, regionFocus, setRegionFocus]);
  const setDataCounts = useAppStore((s) => s.setDataCounts);
  const setMouseCoords = useAppStore((s) => s.setMouseCoords);
  const setCameraAltitude = useAppStore((s) => s.setCameraAltitude);
  const setSelectedEntity = useAppStore((s) => s.setSelectedEntity);
  const setLastUpdated = useAppStore((s) => s.setLastUpdated);
  const setAreaBriefingTarget = useAppStore((s) => s.setAreaBriefingTarget);
  const setCameraScanTarget = useAppStore((s) => s.setCameraScanTarget);
  const viewMode = useAppStore((s) => s.viewMode);
  const selectedEntity = useAppStore((s) => s.selectedEntity);

  // 4D Playback timeline
  const timelineMode = useTimelineStore((s) => s.mode);
  const timelineCurrentTime = useTimelineStore((s) => s.currentTime);

  const clearEntities = useCallback((entities: Cesium.Entity[], viewer: Cesium.Viewer) => {
    for (const e of entities) {
      viewer.entities.remove(e);
    }
    entities.length = 0;
  }, []);

  const removePrimitive = useCallback((ref: React.MutableRefObject<PrimitiveRef>, viewer: Cesium.Viewer) => {
    if (ref.current) {
      viewer.scene.primitives.remove(ref.current);
      ref.current = null;
    }
  }, []);

  // Cesium Viewer 초기화
  useEffect(() => {
    if (!containerRef.current || viewerRef.current) return;

    const token = import.meta.env.VITE_CESIUM_TOKEN;
    const hasValidToken = token && token !== 'placeholder';

    if (hasValidToken) {
      Cesium.Ion.defaultAccessToken = token;
    }

    let viewer: Cesium.Viewer;
    try {
    viewer = new Cesium.Viewer(containerRef.current, {
      timeline: false,
      animation: false,
      homeButton: false,
      geocoder: false,
      sceneModePicker: false,
      baseLayerPicker: false,
      navigationHelpButton: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      // 기본 레이어(Bing)를 만들지 않는다 — 곧바로 viewMode 효과가 베이스맵을 깔기 때문.
      // 예전엔 기본 레이어를 로딩 중에 빼면서 그 타일들이 '로딩 중' 고아로 남아 tilesLoaded 가 영원히 false →
      // Cesium 이 매 프레임 다시 그려 조작이 버벅였다 (2026-12-06 측정: 정지 상태 초당 30프레임).
      baseLayer: false,
      requestRenderMode: true,
      maximumRenderTimeChange: 0.5,
      // 렌더 오류 시 Cesium 기본 오류 창 대신 아래 안내를 띄운다
      showRenderLoopErrors: false,
      // 폰 GPU 부담을 줄인다 — 고해상도 화면에서도 CSS 픽셀 기준으로 그림
      useBrowserRecommendedResolution: true,
    });
    } catch (e) {
      console.error('[GeoVision] 3D 지구본(WebGL) 시작 실패:', e);
      // Cesium 이 반쯤 만든 DOM 을 지워 빈 회색 상자가 남지 않게
      if (containerRef.current) containerRef.current.innerHTML = '';
      setGlProblem('init');
      return;
    }
    viewer.scene.renderError.addEventListener((_scene, err) => {
      console.error('[GeoVision] 렌더 오류:', err);
      setGlProblem('lost');
    });
    viewer.canvas.addEventListener('webglcontextlost', () => setGlProblem('lost'));

    // Expose viewer for debugging
    (window as any).__cesiumViewer = viewer;

    // 공개판: 처음 보이는 곳을 보는 사람 쪽으로(2026-12-23) — 예전엔 어디서 열어도 미국이 나왔다. 위치 권한 없이 시간대로 어림한다
    if (PUBLIC) {
      const south = /^(Australia|Antarctica)\/|Auckland|Sao_Paulo|Buenos_Aires|Santiago|Montevideo|Johannesburg/.test(Intl.DateTimeFormat().resolvedOptions().timeZone || '');
      const lng = Math.max(-179, Math.min(179, -new Date().getTimezoneOffset() / 4));
      viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(lng, south ? -20 : 25, 20_000_000) });
    }

    viewer.scene.globe.enableLighting = true;
    viewer.scene.globe.baseColor = Cesium.Color.fromCssColorString('#0a1628');

    // 대기권 글로우 효과
    viewer.scene.globe.showGroundAtmosphere = true;
    viewer.scene.skyAtmosphere.show = true;
    viewer.scene.fog.enabled = true;
    viewer.scene.fog.density = 2.0e-4;

    viewerRef.current = viewer;

    // Initialize trajectory renderer & DB
    trajectoryRendererRef.current = new TrajectoryRenderer(viewer);
    trajectoryDB.init();

    // 데이터 업데이트 시 렌더 요청
    // 성능(2026-12-06): 예전엔 clock.onTick 마다 requestRender → 가만히 있어도 매 프레임 다시 그렸다.
    // 카메라 조작·타일 로딩은 Cesium 이 스스로 렌더를 요청하므로, 데이터 갱신 반영용으로 초당 2번만 깨운다.
    const heartbeat = window.setInterval(() => {
      if (!document.hidden && !viewer.isDestroyed()) viewer.scene.requestRender();
    }, 500);
    // MSAA(기본 4배) 대신 가벼운 FXAA — 레티나 화면에서 GPU 부담이 크게 준다
    viewer.scene.msaaSamples = 1;
    viewer.scene.postProcessStages.fxaa.enabled = true;
    // 저메모리 기기는 지도 타일을 덜 붙잡아 둔다(기본 100장)
    if (LOW_MEMORY_DEVICE) viewer.scene.globe.tileCacheSize = 40;

    if (hasValidToken) {
      (async () => {
        try {
          const tileset = await Cesium.createGooglePhotorealistic3DTileset();
          tileset.maximumScreenSpaceError = LOW_MEMORY_DEVICE ? 32 : 24;
          // 아이패드·폰: 3D 건물 캐시 기본값(512MB+넘침 512MB)이 사파리 탭 한도를 넘겨 페이지가 다시 열렸다 → 작게
          if (LOW_MEMORY_DEVICE) { tileset.cacheBytes = 128 * 1024 * 1024; tileset.maximumCacheOverflowBytes = 64 * 1024 * 1024; }
          const NEAR_M = 200_000;
          const syncTileset = () => {
            const show = viewer.camera.positionCartographic.height < NEAR_M;
            if (tileset.show !== show) { tileset.show = show; viewer.scene.requestRender(); }
          };
          syncTileset();
          viewer.camera.changed.addEventListener(syncTileset);
          viewer.camera.moveEnd.addEventListener(syncTileset);
          viewer.scene.primitives.add(tileset);
        } catch (e) {
          console.warn('Google 3D Tiles not available:', e);
        }
      })();
    }
    // 베이스맵(위성사진/다크맵)은 아래 viewMode 효과가 깐다

    // 호버 시 라벨/툴팁 표시 + 마우스 좌표 추적
    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    let lastPicked: Cesium.Entity | null = null;
    // 성능: scene.pick 은 화면을 한 번 더 그리는 무거운 연산 → 드래그 중엔 하지 않고 60ms 에 한 번만
    let dragging = false;
    let lastPickMs = 0;
    const onDown = () => { dragging = true; userMovedCameraRef.current = true; };
    const onUp = () => { dragging = false; };
    const onWheel = () => { userMovedCameraRef.current = true; };
    viewer.scene.canvas.addEventListener('pointerdown', onDown);
    viewer.scene.canvas.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('pointerup', onUp);
    handler.setInputAction((movement: { endPosition: Cesium.Cartesian2 }) => {
      const nowPick = performance.now();
      if (dragging || nowPick - lastPickMs < 60) return;
      lastPickMs = nowPick;
      viewer.scene.canvas.style.cursor = (nearestCctv(movement.endPosition) || nearestIntel(viewer.scene, movement.endPosition, 10)) ? 'pointer' : '';
      // 이전 라벨 숨기기
      if (lastPicked?.label) {
        lastPicked.label.show = new Cesium.ConstantProperty(false);
        lastPicked = null;
      }
      const picked = viewer.scene.pick(movement.endPosition);

      // Entity 라벨 (초크포인트, 오버레이 등)
      if (Cesium.defined(picked) && picked.id instanceof Cesium.Entity && picked.id.label) {
        picked.id.label.show = new Cesium.ConstantProperty(true);
        lastPicked = picked.id;
      }

      // 이전 호버 궤도/항적 제거
      for (const e of hoverTrailRef.current) viewer.entities.remove(e);
      hoverTrailRef.current = [];

      // Billboard 툴팁 + 궤도/항적 (위성, 항공기, 선박)
      if (Cesium.defined(picked) && picked.primitive && !(picked.id instanceof Cesium.Entity)) {
        const meta = billboardDataMap.current.get(picked.primitive);
        if (meta) {
          const sx = movement.endPosition.x;
          const sy = movement.endPosition.y;
          let lines: string[] = [];
          let color = '#00FFFF';

          if (meta.type === 'satellite') {
            const d = meta.data;
            color = '#00FFFF';
            lines = [
              `🛰 ${d.name}`,
              `NORAD: ${d.noradId}`,
              `ALT: ${d.alt.toFixed(0)} km`,
              `${d.lat.toFixed(2)}°, ${d.lng.toFixed(2)}°`,
            ];
            // 위성 궤도 그리기 (±45분, 1분 간격)
            if (d.satrec) {
              const orbitPoints: Cesium.Cartesian3[] = [];
              const now = Date.now();
              for (let m = -45; m <= 45; m++) {
                const t = new Date(now + m * 60000);
                const pos = propagateSatellite(d.satrec, t);
                if (pos) {
                  orbitPoints.push(Cesium.Cartesian3.fromDegrees(pos.lng, pos.lat, pos.alt * 1000));
                }
              }
              if (orbitPoints.length > 2) {
                // 과거 궤도 (점선, 어두운 색)
                const pastIdx = 45; // index 0~44 = past, 45 = now, 46~90 = future
                const pastPoints = orbitPoints.slice(0, pastIdx + 1);
                const futurePoints = orbitPoints.slice(pastIdx);
                if (pastPoints.length > 1) {
                  hoverTrailRef.current.push(viewer.entities.add({
                    polyline: {
                      positions: pastPoints,
                      width: 1.5,
                      material: new Cesium.PolylineDashMaterialProperty({
                        color: Cesium.Color.CYAN.withAlpha(0.3),
                        dashLength: 8,
                      }),
                    },
                  }));
                }
                if (futurePoints.length > 1) {
                  hoverTrailRef.current.push(viewer.entities.add({
                    polyline: {
                      positions: futurePoints,
                      width: 2,
                      material: new Cesium.PolylineGlowMaterialProperty({
                        glowPower: 0.2,
                        color: Cesium.Color.CYAN.withAlpha(0.6),
                      }),
                    },
                  }));
                }
              }
            }
          } else if (meta.type === 'flight') {
            const d = meta.data;
            color = '#FFD700';
            lines = [
              `✈ ${d.callsign || 'N/A'}`,
              `ALT: ${d.altitude.toFixed(0)} m`,
              `SPD: ${(d.velocity * 3.6).toFixed(0)} km/h`,
              `HDG: ${d.heading.toFixed(0)}°`,
            ];
            // 항공기 항적 그리기 (heading 기반 전방 투영)
            const headRad = (d.heading || 0) * Math.PI / 180;
            const spdKmPerMin = (d.velocity || 0) * 0.06; // m/s → km/min
            const trailPoints: Cesium.Cartesian3[] = [];
            const futurePoints: Cesium.Cartesian3[] = [];
            // 후방 '항적'은 실제 이력이 아니라 직선 역산이라 그리지 않는다 (2026-12-06, 가짜 항적 제거)
            // 전방 투영 (10분) — 현재 속도·방위 기준 추정선. 속도 정보가 없으면 그리지 않음
            for (let m = 0; m <= (spdKmPerMin > 0 ? 10 : -1); m++) {
              const dist = spdKmPerMin * m;
              const dlat = (dist * Math.cos(headRad)) / 111;
              const dlng = (dist * Math.sin(headRad)) / (111 * Math.cos(d.lat * Math.PI / 180));
              futurePoints.push(Cesium.Cartesian3.fromDegrees(d.lng + dlng, d.lat + dlat, d.altitude || 10000));
            }
            if (trailPoints.length > 1) {
              hoverTrailRef.current.push(viewer.entities.add({
                polyline: {
                  positions: trailPoints,
                  width: 1.5,
                  material: new Cesium.PolylineDashMaterialProperty({
                    color: Cesium.Color.YELLOW.withAlpha(0.3),
                    dashLength: 8,
                  }),
                },
              }));
            }
            if (futurePoints.length > 1) {
              hoverTrailRef.current.push(viewer.entities.add({
                polyline: {
                  positions: futurePoints,
                  width: 2,
                  material: new Cesium.PolylineGlowMaterialProperty({
                    glowPower: 0.2,
                    color: Cesium.Color.YELLOW.withAlpha(0.6),
                  }),
                },
              }));
            }
          } else if (meta.type === 'ship') {
            const d = meta.data;
            color = '#4DA6FF';
            lines = [
              `🚢 ${d.name}`,
              `MMSI: ${d.mmsi}`,
              `SPD: ${d.speed.toFixed(1)} kn`,
              ...(d.t ? [`AIS: ${Math.max(0, Math.round((Date.now() - d.t) / 60000))}분 전 수신`] : []),
              `HDG: ${d.heading.toFixed(0)}°`,
            ];
            // 선박 항적 그리기 (heading 기반)
            const headRad = (d.heading || 0) * Math.PI / 180;
            const spdKmPerMin = (d.speed || 0) * 1.852 / 60; // knots → km/min
            const trailPoints: Cesium.Cartesian3[] = [];
            const futurePoints: Cesium.Cartesian3[] = [];
            // 후방 '항적'은 직선 역산(가짜)이라 그리지 않는다. 전방 30분 추정선만 — 정박(0.5kn 미만)이면 생략
            for (let m = 0; m <= (spdKmPerMin > 0.015 ? 30 : -1); m++) {
              const dist = spdKmPerMin * m;
              const dlat = (dist * Math.cos(headRad)) / 111;
              const dlng = (dist * Math.sin(headRad)) / (111 * Math.cos(d.lat * Math.PI / 180));
              futurePoints.push(Cesium.Cartesian3.fromDegrees(d.lng + dlng, d.lat + dlat, 0));
            }
            if (trailPoints.length > 1) {
              hoverTrailRef.current.push(viewer.entities.add({
                polyline: {
                  positions: trailPoints,
                  width: 1.5,
                  material: new Cesium.PolylineDashMaterialProperty({
                    color: Cesium.Color.fromCssColorString('#4DA6FF').withAlpha(0.3),
                    dashLength: 8,
                  }),
                  clampToGround: true,
                },
              }));
            }
            if (futurePoints.length > 1) {
              hoverTrailRef.current.push(viewer.entities.add({
                polyline: {
                  positions: futurePoints,
                  width: 2,
                  material: new Cesium.PolylineGlowMaterialProperty({
                    glowPower: 0.2,
                    color: Cesium.Color.fromCssColorString('#4DA6FF').withAlpha(0.6),
                  }),
                  clampToGround: true,
                },
              }));
            }
          }
          setTooltip({ x: sx, y: sy, lines, color });
        } else {
          setTooltip(null);
        }
      } else {
        setTooltip(null);
      }

      // 마우스 좌표 추적 (throttled — 50ms)
      const now = performance.now();
      if (now - lastMouseUpdateRef.current > 50) {
        lastMouseUpdateRef.current = now;
        const ray = viewer.camera.getPickRay(movement.endPosition);
        if (ray) {
          const pos = viewer.scene.globe.pick(ray, viewer.scene);
          if (pos) {
            const carto = Cesium.Cartographic.fromCartesian(pos);
            setMouseCoords({
              lat: Cesium.Math.toDegrees(carto.latitude),
              lng: Cesium.Math.toDegrees(carto.longitude),
            });
          }
        }
      }
    }, Cesium.ScreenSpaceEventType.MOUSE_MOVE);

    // CCTV 는 작은 점이라 정확히 맞히기 어렵다 → 화면에서 반경 안 가장 가까운 CCTV 를 찾는다 (2026-12-06)
    const CCTV_HIT_PX = 16;
    const scratchWin = new Cesium.Cartesian2();
    const nearestCctv = (pos: Cesium.Cartesian2) => {
      const coll = cctvPrimitiveRef.current;
      if (!coll || !coll.show) return null;
      const toWin = ((Cesium.SceneTransforms as any).worldToWindowCoordinates
        ?? (Cesium.SceneTransforms as any).wgs84ToWindowCoordinates) as (sc: Cesium.Scene, p: Cesium.Cartesian3, r?: Cesium.Cartesian2) => Cesium.Cartesian2 | undefined;
      let best: CCTVData | null = null;
      let bestD = CCTV_HIT_PX * CCTV_HIT_PX;
      for (const [pt, cam] of cctvBillboardDataRef.current) {
        if (!(pt as any).show) continue;
        const w = toWin(viewer.scene, (pt as any).position, scratchWin);
        if (!w) continue;
        const dx = w.x - pos.x, dy = w.y - pos.y, d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = cam; }
      }
      return best;
    };

    // 클릭 → 상세 정보 + 외부 사이트 연결
    handler.setInputAction((click: { position: Cesium.Cartesian2 }) => {
      const picked = viewer.scene.pick(click.position);

      // 인텔 레이어(재난 경보·인터넷 차단·GPS 교란·보도 급증·비상 신호) — 점/라벨 직접 클릭
      const intel = getIntelPick(picked);
      if (intel) { setSelectedEntity(intel); return; }
      // 뉴스 라디오 점 → 바로 재생
      const radio = getRadioPick(picked);
      if (radio) { useRadioStore.getState().select(radio); return; }

      // CCTV Billboard 클릭 — BillboardCollection 기반 카메라
      if (Cesium.defined(picked) && picked.primitive) {
        const cctvData = cctvBillboardDataRef.current.get(picked.primitive);
        if (cctvData) {
          setSelectedCCTV(cctvData);
          return;
        }
      }
      // 의미 있는 대상(엔티티·위성/항공/선박 빌보드)을 맞힌 게 아니면 근처 CCTV — 3D 실사 지형·라벨을 맞혀도 해당
      const meaningful = Cesium.defined(picked) && (
        picked.id instanceof Cesium.Entity || (picked.primitive && billboardDataMap.current.has(picked.primitive))
      );
      if (!meaningful) {
        const near = nearestCctv(click.position);
        if (near) { setSelectedCCTV(near); return; }
        const nearIntel = nearestIntel(viewer.scene, click.position);
        if (nearIntel) { setSelectedEntity(nearIntel); return; }
        const nearRadio = nearestRadio(viewer.scene, click.position);
        if (nearRadio) { useRadioStore.getState().select(nearRadio); return; }
      }

      // Billboard 클릭 (위성, 항공기, 선박)
      if (Cesium.defined(picked) && picked.primitive && !(picked.id instanceof Cesium.Entity)) {
        const meta = billboardDataMap.current.get(picked.primitive);
        if (meta) {
          if (meta.type === 'satellite') {
            const d = meta.data;
            const isISS = d.noradId === '25544';
            setSelectedEntity({
              type: 'satellite',
              name: isISS ? 'ISS (International Space Station)' : d.name,
              details: {
                NORAD_ID: d.noradId,
                ALTITUDE: `${d.alt.toFixed(1)} km`,
                LAT: d.lat.toFixed(4),
                LNG: d.lng.toFixed(4),
                ...(isISS ? { CREW: '7 astronauts', SPEED: '~27,600 km/h' } : {}),
              },
              url: isISS
                ? 'https://www.youtube.com/watch?v=xRPjKQtRXR8'
                : `https://www.n2yo.com/satellite/?s=${d.noradId}`,
              newsQuery: isISS ? 'ISS International Space Station' : `${d.name} satellite`,
            });
          } else if (meta.type === 'flight') {
            const d = meta.data;
            const cs = d.callsign.trim();
            setSelectedEntity({
              type: 'flight',
              name: cs || 'Unknown',
              details: {
                CALLSIGN: cs || 'N/A',
                ALTITUDE: `${d.altitude.toFixed(0)} m`,
                SPEED: `${(d.velocity * 3.6).toFixed(0)} km/h`,
                HEADING: `${d.heading.toFixed(0)}°`,
                LAT: d.lat.toFixed(4),
                LNG: d.lng.toFixed(4),
                출처: d.source && d.source !== 'OpenSky'
                  ? `${d.source} (OpenSky 대체) · 실시간 위치`
                  : `OpenSky · ${getFeedMeta('flights').updatedAt ? new Date(getFeedMeta('flights').updatedAt!).toLocaleTimeString('ko-KR') : '시각 미상'} 위치`,
              },
              url: cs ? `https://www.flightradar24.com/${cs}` : undefined,
              newsQuery: cs ? `${cs} flight` : undefined,
            });
          } else if (meta.type === 'ship') {
            const d = meta.data;
            setSelectedEntity({
              type: 'ship',
              name: d.name,
              details: {
                MMSI: d.mmsi,
                SPEED: `${d.speed.toFixed(1)} kn`,
                ...(d.t ? { 'AIS 수신': new Date(d.t).toLocaleString('ko-KR') } : {}),
                출처: 'AIS (서버 수집)',
                HEADING: `${d.heading.toFixed(0)}°`,
                LAT: d.lat.toFixed(4),
                LNG: d.lng.toFixed(4),
              },
              url: `https://www.marinetraffic.com/en/ais/details/ships/mmsi:${d.mmsi}`,
              newsQuery: `${d.name} vessel ship`,
            });
          } else if (meta.type === 'adsb') {
            const d = meta.data;
            const trailCount = adsbTrailRef.current.get(d.callsign || d.hex)?.length || 0;
            setSelectedEntity({
              type: 'adsb',
              name: d.callsign || d.hex,
              details: {
                TYPE: d.type,
                CALLSIGN: d.callsign || 'N/A',
                HEX: d.hex,
                ALTITUDE: `FL${Math.round(d.altitude / 100)} (${d.altitude.toLocaleString()} ft)`,
                ...(typeof d.speed === 'number' ? { SPEED: `${d.speed} kn (${Math.round(d.speed * 1.852)} km/h)` } : {}),
                HEADING: `${d.heading.toFixed(0)}°`,
                SQUAWK: d.squawk || 'N/A',
                출처: `adsb.fi · ${getFeedMeta('mil').updatedAt ? new Date(getFeedMeta('mil').updatedAt!).toLocaleTimeString('ko-KR') : '시각 미상'}`,
                TRAIL: `${trailCount} points`,
                LAT: d.lat.toFixed(4),
                LNG: d.lng.toFixed(4),
              },
              url: d.hex ? `https://globe.adsb.lol/?icao=${d.hex}` : undefined,
              newsQuery: `${d.callsign || d.hex} military aircraft`,
            });
          }
          return;
        }
      }

      // Entity 클릭 (모든 오버레이 타입)
      if (Cesium.defined(picked) && picked.id instanceof Cesium.Entity) {
        const entity = picked.id;

        // CCTV 카메라
        const cctvData = entity?.properties?.cctvData?.getValue(Cesium.JulianDate.now());
        if (cctvData) {
          setSelectedCCTV(cctvData);
          return;
        }

        const desc = entity.description?.getValue(Cesium.JulianDate.now()) || '';
        const name = entity.name || 'Unknown';
        const overlayType = (entity as any)._overlayType;
        const overlayData = (entity as any)._overlayData;

        // ── 오버레이 타입별 핸들링 ──
        if (overlayType === 'cable' && overlayData) {
          setSelectedEntity({
            type: 'cable',
            name: overlayData.name,
            details: { TYPE: 'SUBMARINE CABLE', LENGTH: `${overlayData.points.length} segments` },
            newsQuery: `${overlayData.name} submarine cable`,
          });
        } else if (overlayType === 'military_base' && overlayData) {
          setSelectedEntity({
            type: 'military_base',
            name: overlayData.name,
            details: {
              TYPE: overlayData.type.toUpperCase(),
              COUNTRY: overlayData.country,
              LAT: overlayData.lat.toFixed(3),
              LNG: overlayData.lng.toFixed(3),
            },
            newsQuery: `${overlayData.name} military base ${overlayData.country}`,
          });
        } else if (overlayType === 'nuclear_plant' && overlayData) {
          setSelectedEntity({
            type: 'nuclear_plant',
            name: overlayData.name,
            details: {
              STATUS: overlayData.status.toUpperCase(),
              REACTORS: `${overlayData.reactors} units`,
              COUNTRY: overlayData.country,
              LAT: overlayData.lat.toFixed(3),
              LNG: overlayData.lng.toFixed(3),
            },
            newsQuery: `${overlayData.name} nuclear plant`,
          });
        } else if (overlayType === 'port' && overlayData) {
          setSelectedEntity({
            type: 'port',
            name: overlayData.name,
            details: {
              RANK: `#${overlayData.rank} worldwide`,
              COUNTRY: overlayData.country,
              LAT: overlayData.lat.toFixed(3),
              LNG: overlayData.lng.toFixed(3),
            },
            newsQuery: `${overlayData.name} port shipping`,
          });
        } else if (overlayType === 'current' && overlayData) {
          setSelectedEntity({
            type: 'current',
            name: overlayData.name,
            details: {
              TYPE: overlayData.warm ? 'WARM CURRENT' : 'COLD CURRENT',
            },
            newsQuery: `${overlayData.name} ocean current climate`,
          });
        } else if (overlayType === 'pipeline' && overlayData) {
          setSelectedEntity({
            type: 'pipeline',
            name: overlayData.name,
            details: {
              TYPE: overlayData.type.toUpperCase(),
              CAPACITY: overlayData.capacity || 'N/A',
              COUNTRIES: overlayData.countries.join(' → '),
              SEGMENTS: `${overlayData.points.length} waypoints`,
            },
            newsQuery: `${overlayData.name} pipeline energy`,
          });
        } else if (overlayType === 'refinery' && overlayData) {
          setSelectedEntity({
            type: 'refinery',
            name: overlayData.name,
            details: {
              TYPE: overlayData.type.replace('_', ' ').toUpperCase(),
              CAPACITY: overlayData.capacity || 'N/A',
              COUNTRY: overlayData.country,
              LAT: overlayData.lat.toFixed(3),
              LNG: overlayData.lng.toFixed(3),
            },
            newsQuery: `${overlayData.name} ${overlayData.type === 'refinery' ? 'oil refinery' : 'LNG terminal'}`,
          });
        } else if (overlayType === 'desalination' && overlayData) {
          setSelectedEntity({
            type: 'desalination',
            name: overlayData.name,
            details: {
              TECHNOLOGY: overlayData.technology,
              CAPACITY: overlayData.capacity,
              COUNTRY: overlayData.country,
              LAT: overlayData.lat.toFixed(3),
              LNG: overlayData.lng.toFixed(3),
            },
            newsQuery: `${overlayData.name} desalination water`,
          });
        } else if (overlayType === 'conflict_event' && overlayData) {
          setSelectedEntity({
            type: 'earthquake', // reuse existing type for display
            name: overlayData.title,
            details: {
              TYPE: overlayData.type.replace('_', ' ').toUpperCase(),
              SEVERITY: overlayData.severity.toUpperCase(),
              REGION: overlayData.region,
              COUNTRY: overlayData.country,
              DATE: overlayData.date,
              INFO: overlayData.description,
            },
            newsQuery: `${overlayData.title} ${overlayData.country} conflict`,
          });
        } else if ((entity as any)._chokepoint) {
          const cp = (entity as any)._chokepoint;
          setSelectedEntity({
            type: 'chokepoint',
            name: cp.name,
            details: { TYPE: cp.type.toUpperCase(), LAT: cp.lat.toFixed(3), LNG: cp.lng.toFixed(3), INFO: cp.info },
            newsQuery: `${cp.name} shipping geopolitics`,
          });
        } else if (desc.includes('Depth:')) {
          const parts = desc.replace(/<[^>]*>/g, '|').split('|').filter(Boolean).map(s => s.trim());
          const mag = parts[0] || '';
          const place = parts[1] || '';
          const depth = parts[2] || '';
          const time = parts[3] || '';
          setSelectedEntity({
            type: 'earthquake',
            name,
            details: {
              MAGNITUDE: mag,
              LOCATION: place,
              DEPTH: depth.replace('Depth: ', ''),
              TIME: time.replace('Time: ', ''),
              출처: `USGS · ${getFeedMeta('quakes').updatedAt ? new Date(getFeedMeta('quakes').updatedAt!).toLocaleTimeString('ko-KR') : '시각 미상'} 수집`,
            },
            url: quakeUrlByName.get(name) || `https://earthquake.usgs.gov/earthquakes/map/`,
            newsQuery: `earthquake ${place || name}`,
          });
        }
      } else {
        setSelectedEntity(null);
        // 빈 곳(지표·3D 실사 타일) 클릭 → 그 지점 지역 브리핑. 드래그는 Cesium 이 LEFT_CLICK 으로 보내지 않는다.
        const emptySpot = !Cesium.defined(picked)
          || picked instanceof Cesium.Cesium3DTileFeature
          || picked.primitive instanceof Cesium.Cesium3DTileset;
        if (emptySpot) {
          const cartesian = viewer.camera.pickEllipsoid(click.position, viewer.scene.globe.ellipsoid);
          if (cartesian) {
            const carto = Cesium.Cartographic.fromCartesian(cartesian);
            setAreaBriefingTarget({ lat: Cesium.Math.toDegrees(carto.latitude), lng: Cesium.Math.toDegrees(carto.longitude) });
          }
        }
      }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    // 우클릭 → 지역 브리핑 컨텍스트 메뉴
    handler.setInputAction((click: { position: Cesium.Cartesian2 }) => {
      const cartesian = viewer.camera.pickEllipsoid(click.position, viewer.scene.globe.ellipsoid);
      if (cartesian) {
        const carto = Cesium.Cartographic.fromCartesian(cartesian);
        const lat = Cesium.Math.toDegrees(carto.latitude);
        const lng = Cesium.Math.toDegrees(carto.longitude);
        setContextMenu({ x: click.position.x, y: click.position.y, lat, lng });
      }
    }, Cesium.ScreenSpaceEventType.RIGHT_CLICK);

    // 폰: 길게 누르기(500ms) → 같은 컨텍스트 메뉴 (터치에선 RIGHT_CLICK 이 안 뜬다)
    const lpCanvas = viewer.scene.canvas;
    let lpTimer: number | undefined;
    let lpStart: { x: number; y: number } | null = null;
    const lpClear = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = undefined; } lpStart = null; };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) { lpClear(); return; }
      const t = e.touches[0];
      const rect = lpCanvas.getBoundingClientRect();
      const cx = t.clientX - rect.left, cy = t.clientY - rect.top; // 캔버스 기준(pick용)
      lpStart = { x: t.clientX, y: t.clientY };                    // 뷰포트 기준(fixed 메뉴용)
      lpTimer = window.setTimeout(() => {
        const cartesian = viewer.camera.pickEllipsoid(new Cesium.Cartesian2(cx, cy), viewer.scene.globe.ellipsoid);
        if (cartesian && lpStart) {
          const carto = Cesium.Cartographic.fromCartesian(cartesian);
          setContextMenu({ x: lpStart.x, y: lpStart.y, lat: Cesium.Math.toDegrees(carto.latitude), lng: Cesium.Math.toDegrees(carto.longitude) });
        }
        lpTimer = undefined;
      }, 500);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!lpStart) return;
      const t = e.touches[0];
      if (!t || Math.hypot(t.clientX - lpStart.x, t.clientY - lpStart.y) > 12) lpClear(); // 움직이면 지도 이동으로 간주, 취소
    };
    lpCanvas.addEventListener('touchstart', onTouchStart, { passive: true });
    lpCanvas.addEventListener('touchmove', onTouchMove, { passive: true });
    lpCanvas.addEventListener('touchend', lpClear, { passive: true });
    lpCanvas.addEventListener('touchcancel', lpClear, { passive: true });

    // 카메라 고도 추적
    viewer.camera.changed.addEventListener(() => {
      const carto = viewer.camera.positionCartographic;
      setCameraAltitude(carto.height);
    });
    // 초기 고도
    setCameraAltitude(viewer.camera.positionCartographic.height);

    // 전략 초크포인트 마커
    for (const cp of CHOKEPOINTS) {
      const color = cp.type === 'strait' ? Cesium.Color.ORANGE.withAlpha(0.8)
        : cp.type === 'canal' ? Cesium.Color.YELLOW.withAlpha(0.8)
        : cp.type === 'cape' ? Cesium.Color.CYAN.withAlpha(0.8)
        : Cesium.Color.RED.withAlpha(0.8);

      const entity = viewer.entities.add({
        name: cp.name,
        position: Cesium.Cartesian3.fromDegrees(cp.lng, cp.lat, 0),
        point: {
          pixelSize: 10,
          color,
          outlineColor: Cesium.Color.WHITE.withAlpha(0.6),
          outlineWidth: 2,
          scaleByDistance: new Cesium.NearFarScalar(1e5, 2.0, 1e7, 0.6),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: `◆ ${cp.name}`,
          font: '600 14px Pretendard, system-ui, sans-serif',
          fillColor: color,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          outlineWidth: 4,
          outlineColor: Cesium.Color.BLACK,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          pixelOffset: new Cesium.Cartesian2(0, -12),
          scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 5e6, 0.9),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 5e6),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
      (entity as any)._chokepoint = cp;
    }

    // --- 지평선 오클루전 컬링: 지구 반대편(카메라 음영 반구) 아이콘 숨기기 ---
    // 2026-12-06: 예전엔 지구를 적도 반지름의 '완전한 공'으로 근사 → 실제 지구(극 쪽 ~21km 납작)의
    // 지표면 점(CCTV 고도 200m 등)이 공 안쪽으로 계산돼 앞면에 있어도 숨겨졌다(측정: CCTV 2,541개 중 1개만 표시).
    // Cesium 의 타원체 가림 계산으로 교체.
    let lastOcclusionMs = 0;
    let lastOcclusionCam: Cesium.Cartesian3 | undefined;
    // EllipsoidalOccluder 는 런타임에 export 되지만 타입 정의에서 빠져 있다
    const occluder = new (Cesium as any).EllipsoidalOccluder(Cesium.Ellipsoid.WGS84, viewer.camera.position);

    const occludedSet = new WeakSet<object>();

    const isHorizonVisible = (cam: Cesium.Cartesian3, item: Cesium.Cartesian3): boolean => {
      occluder.cameraPosition = cam;
      return occluder.isPointVisible(item);
    };

    const applyHorizonOcclusion = () => {
      const now = performance.now();
      if (now - lastOcclusionMs < 100) return; // 100ms throttle
      const cam = viewer.camera.position;
      // 카메라가 그대로면 가시 여부도 그대로 — 단, 데이터가 바뀌었을 수 있으니 1초에 한 번은 다시 계산
      if (lastOcclusionCam && Cesium.Cartesian3.equalsEpsilon(cam, lastOcclusionCam, 0, 1) && now - lastOcclusionMs < 1000) return;
      lastOcclusionMs = now;
      lastOcclusionCam = Cesium.Cartesian3.clone(cam, lastOcclusionCam);

      // 2026-12-06: 예전엔 레이어 목록(위성·항공기·CCTV…)을 손으로 나열해 빠진 레이어(기지·원전·해협·측정 등)가
      // 지구 반대편에서 비쳐 보였다. 화면의 모든 점·아이콘·라벨을 훑어 일괄 처리한다.
      // 다른 코드가 일부러 숨긴 것은 건드리지 않도록 '가림으로 숨긴 것'만 기록해 되돌린다.
      const occlude = (it: { show: boolean }, pos: Cesium.Cartesian3 | undefined) => {
        if (!pos) return;
        const vis = isHorizonVisible(cam, pos);
        if (!vis && it.show) { it.show = false; occludedSet.add(it); }
        else if (vis && occludedSet.has(it)) { it.show = true; occludedSet.delete(it); }
      };
      const walk = (coll: any) => {
        if (!coll || coll.isDestroyed?.() || coll.show === false) return;
        // 인텔 라벨은 useIntelLayersGlobe 의 라벨 정리가 지평선까지 판단해 배치한다 — 여기서 show 를 바꾸면 서로 덮어쓴다
        if (coll.__declutter) return;
        if (coll instanceof Cesium.BillboardCollection || coll instanceof Cesium.PointPrimitiveCollection
          || coll instanceof Cesium.LabelCollection) {
          const n = coll.length;
          for (let i = 0; i < n; i++) {
            const it = coll.get(i) as any;
            // Entity 가 만든 아이콘은 Entity 쪽에서 처리(여기서 바꾸면 매 프레임 되돌려짐)
            if (it.id instanceof Cesium.Entity) continue;
            occlude(it, it.position);
          }
        } else if (coll instanceof Cesium.PrimitiveCollection) {
          for (let i = 0; i < coll.length; i++) walk(coll.get(i));
        }
      };
      walk(viewer.scene.primitives);

      // Entity: 점·아이콘·라벨만 (선·면은 깊이 검사로 지구에 정상적으로 가려진다)
      const time = viewer.clock.currentTime;
      const sweepEntities = (list: Cesium.Entity[]) => {
        for (const e of list) {
          if (!e.position || e.polyline || e.polygon || e.ellipse || e.corridor || e.wall) continue;
          if (!e.billboard && !e.point && !e.label) continue;
          occlude(e, e.position.getValue(time));
        }
      };
      sweepEntities(viewer.entities.values);
      for (let i = 0; i < viewer.dataSources.length; i++) {
        const ds = viewer.dataSources.get(i);
        if (ds.show) sweepEntities(ds.entities.values);
      }
    };

    viewer.scene.postRender.addEventListener(applyHorizonOcclusion);

    return () => {
      viewer.scene.postRender.removeEventListener(applyHorizonOcclusion);
      window.clearInterval(heartbeat);
      for (const e of hoverTrailRef.current) viewer.entities.remove(e);
      hoverTrailRef.current = [];
      viewer.scene.canvas.removeEventListener('pointerdown', onDown);
      viewer.scene.canvas.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointerup', onUp);
      lpClear();
      lpCanvas.removeEventListener('touchstart', onTouchStart);
      lpCanvas.removeEventListener('touchmove', onTouchMove);
      lpCanvas.removeEventListener('touchend', lpClear);
      lpCanvas.removeEventListener('touchcancel', lpClear);
      handler.destroy();
      if (!viewer.isDestroyed()) viewer.destroy();
      viewerRef.current = null;
    };
  }, []);


  // viewMode 변경 시 베이스맵 교체
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    // satellite overlay가 켜져 있으면 viewMode가 베이스맵을 제어하지 않음
    // (satellite overlay는 index 0을 hide하고 index 1에 위성사진을 올림)
    // viewMode는 index 0 레이어(베이스맵)만 교체한다

    let provider: Cesium.ImageryProvider;

    switch (viewMode) {
      case 'google3d':
      case 'aerial':
        provider = new Cesium.UrlTemplateImageryProvider({
          url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
          credit: new Cesium.Credit('Esri World Imagery'),
          minimumLevel: 0,
          maximumLevel: 19,
        });
        break;
      case 'label':
        provider = new Cesium.UrlTemplateImageryProvider({
          url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          credit: new Cesium.Credit('© OpenStreetMap contributors'),
          minimumLevel: 0,
          maximumLevel: 18,
        });
        break;
      case 'road':
      default:
        provider = new Cesium.UrlTemplateImageryProvider({
          url: 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
          credit: new Cesium.Credit('© OpenStreetMap contributors © CARTO'),
          minimumLevel: 0,
          maximumLevel: 18,
        });
        break;
    }

    const layers = viewer.imageryLayers;
    const hadBase = layers.length > 0;
    if (hadBase) {
      layers.remove(layers.get(0), true);
    }
    layers.addImageryProvider(provider, 0);
    // 로딩 중에 뺀 레이어의 타일이 고아로 남지 않게 타일을 한 번 새로 읽힌다 (끝없는 재렌더 방지)
    if (hadBase) (viewer.scene.globe as any)._surface?.invalidateAllTiles?.();
    viewer.scene.requestRender();
  }, [viewMode]);

  // Geofence system
  useGeofenceGlobe(viewerRef);
  // Measurement tools
  useMeasurementGlobe(viewerRef);
  // InfoWarfare visualization
  useInfoWarfareGlobe(viewerRef);
  // 재난 경보·인터넷 차단·GPS 교란·보도 급증·비상 신호 레이어
  useIntelLayersGlobe(viewerRef, intelOcclusionRef);
  // 전세계 뉴스 라디오 방송국 점
  useNewsRadioGlobe(viewerRef);

  // 첫 화면: 빈 지구 전체 대신 지금 1위 사건 지역을 보여 준다. 사건 목록이 처음 들어왔을 때 한 번만,
  // 그 사이 사용자가 지구를 움직였거나 다른 곳으로 이동을 요청했으면 그 의도를 존중해 건너뛴다.
  const topEvent = useIntelStore((s) => s.events[0]);
  const initialFlyDoneRef = useRef(false);
  useEffect(() => {
    if (initialFlyDoneRef.current || !topEvent) return;
    initialFlyDoneRef.current = true;
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed() || userMovedCameraRef.current || useAppStore.getState().cameraTarget) return;
    // 사건 주변 맥락이 보이도록 종류별 기본 높이보다 넓게(최소 3,000km)
    const altKm = Math.max(ALT_BY_KIND[topEvent.kind] ?? 1500, 3000);
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(topEvent.lng, topEvent.lat, altKm * 1000),
      duration: 2.5,
    });
    useIntelStore.getState().setSelectedEventId(topEvent.id);
  }, [topEvent]);
  // 선택한 사건을 지도에서 바로 알아보게: 목록에서 고른(또는 첫 화면 1위) 사건 위치에 링 + 제목 라벨을 늘 보이게 한다
  const selectedEvent = useIntelStore((s) => s.events.find((e) => e.id === s.selectedEventId) ?? null);
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed() || !selectedEvent || !Number.isFinite(selectedEvent.lat) || !Number.isFinite(selectedEvent.lng)) return;
    const ent = viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(selectedEvent.lng, selectedEvent.lat),
      point: { pixelSize: 22, color: Cesium.Color.TRANSPARENT, outlineColor: Cesium.Color.WHITE, outlineWidth: 2.5, disableDepthTestDistance: Number.POSITIVE_INFINITY },
      label: {
        text: selectedEvent.title.length > 26 ? selectedEvent.title.slice(0, 25) + '…' : selectedEvent.title,
        font: '600 14px Pretendard, system-ui, sans-serif', fillColor: Cesium.Color.WHITE,
        showBackground: true, backgroundColor: Cesium.Color.fromCssColorString('#18181b').withAlpha(0.88),
        backgroundPadding: new Cesium.Cartesian2(8, 5), pixelOffset: new Cesium.Cartesian2(0, -26),
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM, disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });
    setSelectedLabelAnchor(ent.position!.getValue(Cesium.JulianDate.now()) ?? null);
    return () => { setSelectedLabelAnchor(null); if (!viewer.isDestroyed()) viewer.entities.remove(ent); };
  }, [selectedEvent?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 국경선 + 한국어 나라 이름 (Natural Earth 1:50m, public/geo) — 위성 화면에도 어디가 어느 나라인지 보이게
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed() || !showBorders) return;
    let cancelled = false;
    const lines = new Cesium.PolylineCollection();
    const names = new Cesium.LabelCollection({ scene: viewer.scene });
    (async () => {
      try {
        const base = import.meta.env.BASE_URL;
        const [borders, labels] = await Promise.all([
          fetch(`${base}geo/borders.json`).then((r) => r.json()) as Promise<number[][]>,
          fetch(mapLang === 'ko' ? `${base}geo/country-labels.json` : `${base}geo/countries/${mapLang}.json`).then((r) => r.json()) as Promise<[string, number, number, number][]>,
        ]);
        if (cancelled || viewer.isDestroyed()) return;
        const lineColor = Cesium.Color.WHITE.withAlpha(0.55);
        for (const flat of borders) {
          lines.add({ positions: Cesium.Cartesian3.fromDegreesArray(flat), width: 1.5, material: Cesium.Material.fromType('Color', { color: lineColor }) });
        }
        // 큰 나라(등급 낮음)는 멀리서도, 작은 나라는 가까이 갔을 때만 — 지구 전체에서 글자가 겹쳐 뭉개지지 않게
        const maxDist = (rank: number) => (rank <= 2 ? 2.6e7 : rank === 3 ? 1.4e7 : rank === 4 ? 8e6 : rank === 5 ? 5e6 : 3e6);
        for (const [name, lng, lat, rank] of labels) {
          names.add({
            position: Cesium.Cartesian3.fromDegrees(lng, lat, 3000),
            text: name,
            font: `${rank <= 2 ? '700 17px' : '600 15px'} Pretendard, system-ui, sans-serif`,
            fillColor: Cesium.Color.WHITE.withAlpha(0.92),
            outlineColor: Cesium.Color.BLACK.withAlpha(0.85),
            outlineWidth: 3,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
            verticalOrigin: Cesium.VerticalOrigin.CENTER,
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, maxDist(rank)),
          });
        }
        viewer.scene.primitives.add(lines);
        viewer.scene.primitives.add(names);
        viewer.scene.requestRender();
      } catch (e) { console.warn('[borders]', e); }
    })();
    return () => {
      cancelled = true;
      if (!viewer.isDestroyed()) {
        if (viewer.scene.primitives.contains(lines)) viewer.scene.primitives.remove(lines);
        if (viewer.scene.primitives.contains(names)) viewer.scene.primitives.remove(names);
      }
    };
  }, [showBorders, mapLang]);

  // 나라 아래 지명(시·도/주, 도시, 한국 시·군·구) — 줌인할수록 작은 지명까지 (public/geo/places/<언어>.json, scripts/build-place-labels.py)
  // 1만 개를 한꺼번에 올리면 저사양 기기가 버거워서, 멀리서도 보이는 큰 지명만 늘 올리고 나머지는 화면 가운데 근처 10° 칸만 그때그때 올린다.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed() || !showBorders) return;
    let cancelled = false;
    // 카메라 점도 '항상 앞'(near plane)에 그려져 기본(LESS) 깊이 비교로는 지명이 점 밑에 깔린다.
    // TRANSLUCENT 로 두면 점 다음 단계에서 LEQUAL 로 그려져 같은 앞면에서도 지명이 위에 온다.
    const always = new Cesium.LabelCollection({ scene: viewer.scene, blendOption: Cesium.BlendOption.TRANSLUCENT });
    const local = new Cesium.LabelCollection({ scene: viewer.scene, blendOption: Cesium.BlendOption.TRANSLUCENT });
    viewer.scene.primitives.add(always);
    viewer.scene.primitives.add(local);
    type Row = [string, number, number, number, number];
    const buckets = new Map<string, Row[]>();
    const shown = new Map<string, Cesium.Label[]>();
    // 카메라 점이 빽빽한 곳(한국 도로 CCTV 등)에서도 묻히지 않게 시·도는 크게 + 어두운 바탕, 시·군·구는 굵게
    const PILL = Cesium.Color.fromCssColorString('#0b0b0e').withAlpha(0.62);
    const STYLE: Record<number, { font: string; color: Cesium.Color; bg?: boolean }> = {
      0: { font: '700 17px Pretendard, system-ui, sans-serif', color: Cesium.Color.fromCssColorString('#ffe08a'), bg: true },
      1: { font: '600 15px Pretendard, system-ui, sans-serif', color: Cesium.Color.WHITE, bg: true },
      2: { font: '600 15px Pretendard, system-ui, sans-serif', color: Cesium.Color.fromCssColorString('#bfe0ff'), bg: true },
      3: { font: '600 13px Pretendard, system-ui, sans-serif', color: Cesium.Color.fromCssColorString('#bfe0ff').withAlpha(0.9) },
    };
    const addTo = (col: Cesium.LabelCollection, [name, lng, lat, maxDist, kind]: Row) => {
      const st = STYLE[kind] ?? STYLE[1];
      return col.add({
        position: Cesium.Cartesian3.fromDegrees(lng, lat, 1500),
        text: name,
        font: st.font,
        fillColor: st.color,
        outlineColor: Cesium.Color.BLACK.withAlpha(0.9),
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        showBackground: !!st.bg,
        backgroundColor: PILL,
        backgroundPadding: new Cesium.Cartesian2(6, 3),
        horizontalOrigin: Cesium.HorizontalOrigin.CENTER,
        verticalOrigin: Cesium.VerticalOrigin.CENTER,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, maxDist),
        // 산 지형에 글자가 묻히지 않게 — 보이는 거리 안에서는 지구 반대편이 될 일이 없다
        disableDepthTestDistance: maxDist,
      });
    };
    // 시·도/주 이름은 HTML 글자층으로 — 카메라 점(1.5만 개, 반투명 섞기)과 같은 단계에서 그리면 글자가 점에 섞여 묻힌다.
    // 화면 안·지구 앞면·보이는 거리 안에 있는 것만 위치를 다시 잡는다(보통 수십 개).
    const layer = document.createElement('div');
    layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:1';
    viewer.container.appendChild(layer);
    const html: { pos: Cesium.Cartesian3; max: number; el: HTMLDivElement; on: boolean }[] = [];
    const addHtml = ([name, lng, lat, maxDist]: Row) => {
      const el = document.createElement('div');
      el.textContent = name;
      el.style.cssText = 'position:absolute;left:0;top:0;display:none;white-space:nowrap;transform:translate(-50%,-50%);'
        + 'font:700 15px Pretendard,system-ui,sans-serif;color:#ffe08a;background:rgba(11,11,14,.66);padding:2px 7px;border-radius:4px;'
        + 'text-shadow:0 1px 2px #000;letter-spacing:-.2px';
      layer.appendChild(el);
      html.push({ pos: Cesium.Cartesian3.fromDegrees(lng, lat, 1500), max: maxDist, el, on: false });
    };
    const win = new Cesium.Cartesian2();
    const lastView = new Cesium.Matrix4();
    const placeHtml = () => {
      if (cancelled || viewer.isDestroyed() || html.length === 0) return;
      const cam = viewer.camera;
      if (Cesium.Matrix4.equalsEpsilon(lastView, cam.viewMatrix, 1e-9)) return;
      Cesium.Matrix4.clone(cam.viewMatrix, lastView);
      const w = layer.clientWidth, h = layer.clientHeight;
      for (const it of html) {
        let show = Cesium.Cartesian3.distance(cam.positionWC, it.pos) < it.max 
          // 지구 앞면만(구 근사: 카메라 쪽 반구) — 지평선 너머 지명이 비쳐 보이지 않게
          && Cesium.Cartesian3.dot(it.pos, cam.positionWC) > Cesium.Cartesian3.magnitudeSquared(it.pos);
        if (show) {
          const p = Cesium.SceneTransforms.worldToWindowCoordinates(viewer.scene, it.pos, win);
          show = !!p && p.x > -60 && p.y > -20 && p.x < w + 60 && p.y < h + 20;
          if (show) it.el.style.transform = `translate(${p!.x.toFixed(1)}px,${p!.y.toFixed(1)}px) translate(-50%,-50%)`;
        }
        if (show !== it.on) { it.el.style.display = show ? 'block' : 'none'; it.on = show; }
      }
    };
    const offHtml = viewer.scene.postRender.addEventListener(placeHtml);
    const key = (lat: number, lng: number) => `${Math.floor(lat / 10)}_${Math.floor(((lng + 540) % 360 - 180) / 10)}`;
    const refresh = () => {
      if (cancelled || viewer.isDestroyed() || buckets.size === 0) return;
      const c = viewer.camera.positionCartographic;
      const want = new Set<string>();
      if (c.height < 2.2e6) {
        const lat = Cesium.Math.toDegrees(c.latitude), lng = Cesium.Math.toDegrees(c.longitude);
        for (const dy of [-10, 0, 10]) for (const dx of [-10, 0, 10]) want.add(key(Math.max(-89.9, Math.min(89.9, lat + dy)), lng + dx));
      }
      let changed = false;
      for (const [k, labels] of shown) if (!want.has(k)) { for (const l of labels) local.remove(l); shown.delete(k); changed = true; }
      for (const k of want) if (!shown.has(k)) { shown.set(k, (buckets.get(k) ?? []).map((r) => addTo(local, r))); changed = true; }
      if (changed) viewer.scene.requestRender();
    };
    (async () => {
      try {
        const rows = await fetch(`${import.meta.env.BASE_URL}geo/places/${mapLang}.json`).then((r) => r.json()) as Row[];
        if (cancelled || viewer.isDestroyed()) return;
        for (const r of rows) {
          if (r[4] === 0) { addHtml(r); continue; }
          if (r[3] >= 2.2e6) { addTo(always, r); continue; }
          const k = key(r[2], r[1]);
          const b = buckets.get(k); if (b) b.push(r); else buckets.set(k, [r]);
        }
        refresh();
        viewer.scene.requestRender();
      } catch (e) { console.warn('[place-labels]', e); }
    })();
    const off = viewer.camera.moveEnd.addEventListener(refresh);
    return () => {
      cancelled = true;
      off();
      offHtml();
      layer.remove();
      if (!viewer.isDestroyed()) {
        viewer.scene.primitives.remove(always);
        viewer.scene.primitives.remove(local);
      }
    };
  }, [showBorders, mapLang]);

  // 지역만 보기: 반경을 원으로 보여 준다
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed() || !regionFocus) return;
    const ent = viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(regionFocus.lng, regionFocus.lat),
      ellipse: {
        semiMajorAxis: regionFocus.radiusKm * 1000, semiMinorAxis: regionFocus.radiusKm * 1000,
        material: Cesium.Color.WHITE.withAlpha(0.04), outline: true, outlineColor: Cesium.Color.WHITE.withAlpha(0.55), outlineWidth: 2, height: 0,
      },
    });
    return () => { if (!viewer.isDestroyed()) viewer.entities.remove(ent); };
  }, [regionFocus?.lat, regionFocus?.lng, regionFocus?.radiusKm]); // eslint-disable-line react-hooks/exhaustive-deps

  // 근처 사건·근처 생중계를 눌렀을 때 그 지점에 고리 + 이름표(선택 사건 고리와 같은 모양, 같은 사건이면 그쪽이 그림)
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed() || !mapFocus || selectedEvent?.id === mapFocus.id) return;
    const ent = viewer.entities.add({
      position: Cesium.Cartesian3.fromDegrees(mapFocus.lng, mapFocus.lat),
      point: { pixelSize: 22, color: Cesium.Color.TRANSPARENT, outlineColor: Cesium.Color.WHITE, outlineWidth: 2.5, disableDepthTestDistance: Number.POSITIVE_INFINITY },
      label: {
        text: mapFocus.label.length > 26 ? mapFocus.label.slice(0, 25) + '…' : mapFocus.label,
        font: '600 14px Pretendard, system-ui, sans-serif', fillColor: Cesium.Color.WHITE,
        showBackground: true, backgroundColor: Cesium.Color.fromCssColorString('#18181b').withAlpha(0.88),
        backgroundPadding: new Cesium.Cartesian2(8, 5), pixelOffset: new Cesium.Cartesian2(0, -26),
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM, disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });
    return () => { if (!viewer.isDestroyed()) viewer.entities.remove(ent); };
  }, [mapFocus?.id, mapFocus?.lat, mapFocus?.lng, selectedEvent?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 위성 데이터 — PointPrimitiveCollection (Entity 대신, 성능 10배↑)
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    if (!activeLayers.includes('satellites')) {
      removePrimitive(satPrimitiveRef, viewer);
      setDataCounts('satellites', 0);
      return;
    }

    let cancelled = false;
    (async () => {
      const sats = await fetchSatellites();
      if (cancelled || !viewerRef.current) return;

      // 기존 위성 billboard 매핑 정리
      if (satPrimitiveRef.current && satPrimitiveRef.current instanceof Cesium.BillboardCollection) {
        for (let i = 0; i < satPrimitiveRef.current.length; i++) {
          billboardDataMap.current.delete(satPrimitiveRef.current.get(i));
        }
      }
      removePrimitive(satPrimitiveRef, viewer);

      const billboards = new Cesium.BillboardCollection({ scene: viewer.scene });

      // 이전 ISS 엔티티 정리
      for (const e of issEntitiesRef.current) viewer.entities.remove(e);
      issEntitiesRef.current = [];

      // 전체 위성 표시 (PointPrimitive라서 10K+도 가능)
      const subset = sats.slice(0, 2000);
      for (const sat of subset) {
        const isISS = sat.noradId === '25544';
        const bb = billboards.add({
          position: Cesium.Cartesian3.fromDegrees(sat.lng, sat.lat, sat.alt * 1000),
          image: isISS ? ISS_SVG : SATELLITE_SVG,
          width: isISS ? 36 : 12,
          height: isISS ? 36 : 12,
          scaleByDistance: isISS
            ? new Cesium.NearFarScalar(5e5, 2.0, 1e8, 0.6)
            : new Cesium.NearFarScalar(1e6, 1.5, 5e7, 0.4),
        });
        billboardDataMap.current.set(bb, { type: 'satellite', data: sat });

        // ISS 전용: 항상 보이는 라벨 + 글로우 링
        if (isISS) {
          const issPos = Cesium.Cartesian3.fromDegrees(sat.lng, sat.lat, sat.alt * 1000);
          const labelEntity = viewer.entities.add({
            name: 'ISS',
            position: issPos,
            label: {
              text: '  ISS',
              font: '600 14px Pretendard, system-ui, sans-serif',
              fillColor: Cesium.Color.fromCssColorString('#FFD700'),
              outlineColor: Cesium.Color.BLACK,
              outlineWidth: 3,
              style: Cesium.LabelStyle.FILL_AND_OUTLINE,
              horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
              verticalOrigin: Cesium.VerticalOrigin.CENTER,
              pixelOffset: new Cesium.Cartesian2(18, 0),
              scaleByDistance: new Cesium.NearFarScalar(5e5, 1.2, 1e8, 0.9),
              show: true,
            },
          });
          issEntitiesRef.current.push(labelEntity);

          // 글로우 펄스 엔티티
          const glowEntity = viewer.entities.add({
            position: issPos,
            ellipse: {
              semiMinorAxis: 80000,
              semiMajorAxis: 80000,
              height: sat.alt * 1000,
              material: Cesium.Color.fromCssColorString('#FFD700').withAlpha(0.15),
              outline: true,
              outlineColor: Cesium.Color.fromCssColorString('#FFD700').withAlpha(0.4),
              outlineWidth: 1,
            },
          });
          issEntitiesRef.current.push(glowEntity);
        }
      }

      viewer.scene.primitives.add(billboards);
      satPrimitiveRef.current = billboards;
      satDataRef.current = sats;
      setSatDataVersion(v => v + 1);
      setDataCounts('satellites', sats.length);
      setLastUpdated('satellites', Date.now());
    })();

    return () => { cancelled = true; };
  }, [activeLayers, removePrimitive, setDataCounts]);

  // ─── Sensor Coverage Footprint ───────────────────────────────────────────
  // 위성 고도 + 센서 반각으로 지상 footprint 반경(m) 계산
  // 공식: 지구 중심각 λ = π - θ - arcsin(sin(θ)*(R+h)/R), footprintRadius = R*λ
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    // 기존 footprint 엔티티 정리
    for (const e of sensorCoverageEntitiesRef.current) viewer.entities.remove(e);
    sensorCoverageEntitiesRef.current = [];

    if (!activeOverlays.includes('sensorCoverage')) return;

    const R_KM = 6371;

    function calcFootprintRadiusM(altKm: number, halfAngleDeg: number): number {
      const h = Math.max(altKm, 1);
      const θ = (halfAngleDeg * Math.PI) / 180;
      const sinRho = Math.sin(θ) * (R_KM + h) / R_KM;
      if (sinRho >= 1) return R_KM * 1000 * (Math.PI / 2); // 반구 전체
      const rho = Math.asin(sinRho);
      const lambda = Math.PI - θ - rho; // 지구 중심각 (rad)
      return R_KM * 1000 * Math.max(0, lambda); // 미터
    }

    const SENSOR_COLORS: Record<string, string> = {
      optical: '#00E5FF',  // 청록
      radar:   '#FF8800',  // 주황
      sigint:  '#BB00FF',  // 보라
      weather: '#FFFF44',  // 노랑
      comms:   '#4488FF',  // 파랑
    };

    const sats = satDataRef.current;

    // 전역 위성 커버리지 맵: 상위 250개 위성에 저투명도 footprint
    const globalSubset = sats.slice(0, 250);
    for (const sat of globalSubset) {
      const sensorInfo = SATELLITE_SENSOR_DB[sat.noradId];
      const halfAngle = sensorInfo?.halfAngleDeg ?? 30;
      const sType = sensorInfo?.type ?? 'optical';
      const hexColor = SENSOR_COLORS[sType] ?? '#00FF88';
      const radius = calcFootprintRadiusM(sat.alt, halfAngle);
      if (radius <= 0) continue;

      const color = Cesium.Color.fromCssColorString(hexColor);
      const e = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(sat.lng, sat.lat, 0),
        ellipse: {
          semiMinorAxis: radius,
          semiMajorAxis: radius,
          material: color.withAlpha(0.05),
          outline: false,
          height: 0,
        },
      });
      sensorCoverageEntitiesRef.current.push(e);
    }

    // 선택된 위성 강조 footprint
    if (selectedEntity?.type === 'satellite') {
      const sat = selectedEntity.data as SatelliteData;
      const sensorInfo = SATELLITE_SENSOR_DB[sat.noradId];
      const halfAngle = sensorInfo?.halfAngleDeg ?? 30;
      const sType = sensorInfo?.type ?? 'optical';
      const hexColor = SENSOR_COLORS[sType] ?? '#00FF88';
      const radius = calcFootprintRadiusM(sat.alt, halfAngle);

      if (radius > 0) {
        const color = Cesium.Color.fromCssColorString(hexColor);
        const radiusKm = Math.round(radius / 1000);

        // 채우기 ellipse
        const fill = viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(sat.lng, sat.lat, 0),
          ellipse: {
            semiMinorAxis: radius,
            semiMajorAxis: radius,
            material: color.withAlpha(0.18),
            outline: true,
            outlineColor: color.withAlpha(0.8),
            outlineWidth: 2,
            height: 0,
          },
        });
        sensorCoverageEntitiesRef.current.push(fill);

        // 커버리지 정보 라벨
        const label = viewer.entities.add({
          position: Cesium.Cartesian3.fromDegrees(sat.lng, sat.lat, 0),
          label: {
            text: `📡 ${sat.name}\n${sType.toUpperCase()} | ∅${radiusKm.toLocaleString()} km\nAlt: ${Math.round(sat.alt)} km | θ=${halfAngle}°`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: color,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 3,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -10),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            showBackground: true,
            backgroundColor: Cesium.Color.BLACK.withAlpha(0.6),
            backgroundPadding: new Cesium.Cartesian2(6, 4),
          },
        });
        sensorCoverageEntitiesRef.current.push(label);

        // 위성-지상 연결선
        const satPos = Cesium.Cartesian3.fromDegrees(sat.lng, sat.lat, sat.alt * 1000);
        const groundPos = Cesium.Cartesian3.fromDegrees(sat.lng, sat.lat, 0);
        const line = viewer.entities.add({
          polyline: {
            positions: [satPos, groundPos],
            width: 1,
            material: new Cesium.PolylineDashMaterialProperty({
              color: color.withAlpha(0.5),
              dashLength: 16,
            }),
          },
        });
        sensorCoverageEntitiesRef.current.push(line);
      }
    }
  }, [activeOverlays, satDataVersion, selectedEntity]);

  // 항공기 — Billboard + heading 회전 + 15초 주기 갱신
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    // 4D Playback 모드에서는 playback effect가 렌더링 담당
    if (timelineMode === 'playback') {
      if (flightPrimitiveRef.current) {
        viewer.scene.primitives.remove(flightPrimitiveRef.current);
        flightPrimitiveRef.current = null;
      }
      setDataCounts('flights', 0);
      return;
    }

    if (!activeLayers.includes('flights')) {
      if (flightPrimitiveRef.current) {
        viewer.scene.primitives.remove(flightPrimitiveRef.current);
        flightPrimitiveRef.current = null;
      }
      setDataCounts('flights', 0);
      return;
    }

    let cancelled = false;

    async function updateFlights() {
      // OpenSky 가 비면 지금 보는 화면 중심 주변을 대체 수집처에서 받는다
      const flights = await fetchFlights(viewerRef.current ? flightViewCenter(viewerRef.current) : null, currentView(viewerRef.current));
      if (cancelled || !viewerRef.current) return;

      // 기존 항공기 billboard 매핑 정리
      if (flightPrimitiveRef.current) {
        for (let i = 0; i < flightPrimitiveRef.current.length; i++) {
          billboardDataMap.current.delete(flightPrimitiveRef.current.get(i));
        }
        viewer.scene.primitives.remove(flightPrimitiveRef.current);
      }

      const billboards = new Cesium.BillboardCollection({ scene: viewer.scene });

      let count = 0;
      for (const f of flights) {
        if (f.onGround) continue;
        if (outsideRegion(regionFocusRef.current, f.lat, f.lng)) continue;
        const bb = billboards.add({
          position: Cesium.Cartesian3.fromDegrees(f.lng, f.lat, (f.altitude || 10000)),
          image: AIRPLANE_SVG,
          width: 20,
          height: 20,
          rotation: -Cesium.Math.toRadians(f.heading || 0),
          alignedAxis: Cesium.Cartesian3.UNIT_Z,
          scaleByDistance: new Cesium.NearFarScalar(5e4, 2.5, 5e6, 0.5),
        });
        billboardDataMap.current.set(bb, { type: 'flight', data: f });
        count++;
      }

      viewer.scene.primitives.add(billboards);
      flightPrimitiveRef.current = billboards;
      setDataCounts('flights', count);
      setLastUpdated('flights', getFeedMeta('flights').updatedAt ?? Date.now());
      viewer!.scene.requestRender();

      // Record ALL flight positions for 4D playback
      const now = Date.now();
      const posRecords: PositionRecord[] = [];
      const activeTrajs = useTrajectoryStore.getState().activeTrajectories;
      for (const f of flights) {
        if (f.onGround || !f.callsign) continue;
        const eid = `flight-${f.callsign.trim()}`;
        trajectoryEntityMapRef.current.set(eid, {
          lat: f.lat, lng: f.lng, altitude: f.altitude || 10000,
          heading: f.heading || 0, speed: f.velocity || 0, entityType: 'flight',
        });
        posRecords.push({ entityId: eid, entityType: 'flight', lat: f.lat, lng: f.lng, altitude: f.altitude || 10000, heading: f.heading || 0, speed: f.velocity || 0, timestamp: now });
      }
      if (posRecords.length) {
        trajectoryDB.addPositions(posRecords);
        // Behavioral profiler update only for active trajectories
        for (const r of posRecords) {
          if (activeTrajs.includes(r.entityId) && behavioralProfiler.loadProfile(r.entityId)) {
            behavioralProfiler.refreshProfile(r.entityId);
          }
        }
      }
    }

    // 초기 로드 + 60초마다 (서버 원천 OpenSky 가 20분 주기라 더 자주 볼 필요 없음)
    updateFlights();
    const interval = setInterval(updateFlights, 60_000);
    // 지도를 옮기면 새 화면 범위로 다시 받는다 (1초 디바운스)
    let moveTimer: ReturnType<typeof setTimeout> | null = null;
    const onMoveEnd = () => {
      if (moveTimer) clearTimeout(moveTimer);
      moveTimer = setTimeout(() => { if (!cancelled) updateFlights(); }, 1000);
    };
    viewer.camera.moveEnd.addEventListener(onMoveEnd);

    return () => {
      cancelled = true; clearInterval(interval);
      if (moveTimer) clearTimeout(moveTimer);
      if (!viewer.isDestroyed()) viewer.camera.moveEnd.removeEventListener(onMoveEnd);
    };
  }, [activeLayers, setDataCounts, timelineMode, regionFocus]);

  // 지역 CCTV 더 받기 (2026-12-12) — CCTV 를 켜고 지도를 어느 지역 가까이(고도 1,500km 아래) 가져가면
  // 그 범위의 외부 공공 카메라(런던·홍콩·핀란드·캘리포니아 등)와 Windy 카메라를 받아 지도에 더한다.
  const cctvActive = activeOverlays.includes('cctv');
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !cctvActive) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const load = () => {
      const v = viewerRef.current;
      if (!v || v.isDestroyed()) return;
      const alt = v.camera.positionCartographic.height;
      if (alt > 1_500_000) return;
      const rect = v.camera.computeViewRectangle(v.scene.globe.ellipsoid);
      if (!rect) return;
      const w = Cesium.Math.toDegrees(rect.west), e = Cesium.Math.toDegrees(rect.east);
      const s = Cesium.Math.toDegrees(rect.south), n = Cesium.Math.toDegrees(rect.north);
      loadExtraCams(w, s, e, n);
      const c = v.camera.positionCartographic;
      const radius = Math.min(250, Math.max(20, alt / 1000));
      loadNearbyWindy(Cesium.Math.toDegrees(c.latitude), Cesium.Math.toDegrees(c.longitude), radius);
    };
    const onMoveEnd = () => { if (timer) clearTimeout(timer); timer = setTimeout(load, 800); };
    viewer.camera.moveEnd.addEventListener(onMoveEnd);
    load();
    return () => {
      if (timer) clearTimeout(timer);
      if (!viewer.isDestroyed()) viewer.camera.moveEnd.removeEventListener(onMoveEnd);
    };
  }, [cctvActive]);

  // 선박(AIS) — 서버 feed(api/feeds/ships) 를 현재 화면 영역(bbox)으로 30초마다 폴링 (2026-12-06)
  // 예전: 브라우저가 aisstream WebSocket 에 직접 붙고, 키가 없거나 데이터가 모이기 전엔 '시뮬레이션 선박'을 그렸다 → 제거.
  const shipsActive = activeLayers.includes('ships');
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    const removeShips = () => {
      if (shipPrimitiveRef.current) {
        for (let i = 0; i < shipPrimitiveRef.current.length; i++) {
          billboardDataMap.current.delete(shipPrimitiveRef.current.get(i));
        }
        viewer.scene.primitives.remove(shipPrimitiveRef.current);
        shipPrimitiveRef.current = null;
      }
    };

    // 4D Playback 모드에서는 playback effect가 렌더링 담당
    if (timelineMode === 'playback' || !shipsActive) {
      removeShips();
      setDataCounts('ships', 0);
      return;
    }

    let cancelled = false;

    function renderShips(ships: import('@/providers/ShipProvider').ShipData[]) {
      if (cancelled || !viewerRef.current) return;
      removeShips();

      const billboards = new Cesium.BillboardCollection({ scene: viewer!.scene });
      const list = ships.length > SHIP_RENDER_CAP ? ships.slice(0, SHIP_RENDER_CAP) : ships;
      for (const ship of list) {
        if (outsideRegion(regionFocusRef.current, ship.lat, ship.lng)) continue;
        const color = SHIP_TYPE_COLORS[ship.shipType] || Cesium.Color.fromCssColorString('#4DA6FF');
        const bb = billboards.add({
          position: Cesium.Cartesian3.fromDegrees(ship.lng, ship.lat, 0),
          image: SHIP_SVG,
          width: 14,
          height: 14,
          rotation: -Cesium.Math.toRadians(ship.heading || 0),
          alignedAxis: Cesium.Cartesian3.UNIT_Z,
          scaleByDistance: new Cesium.NearFarScalar(5e4, 2.0, 5e6, 0.5),
          color,
        });
        billboardDataMap.current.set(bb, { type: 'ship', data: ship });
      }
      viewer!.scene.primitives.add(billboards);
      shipPrimitiveRef.current = billboards;
      setDataCounts('ships', list.length);
      setLastUpdated('ships', getFeedMeta('ships').updatedAt ?? Date.now());
      viewer!.scene.requestRender();

      // Record ship positions for 4D playback — 서버가 준 실제 수신 시각(t)으로
      const now = Date.now();
      const posRecords: PositionRecord[] = [];
      const activeTrajs = useTrajectoryStore.getState().activeTrajectories;
      for (const s of list) {
        const eid = `ship-${s.mmsi}`;
        trajectoryEntityMapRef.current.set(eid, {
          lat: s.lat, lng: s.lng, altitude: 0,
          heading: s.heading || 0, speed: s.speed || 0, entityType: 'ship',
        });
        posRecords.push({ entityId: eid, entityType: 'ship', lat: s.lat, lng: s.lng, altitude: 0, heading: s.heading || 0, speed: s.speed || 0, timestamp: s.t ?? now });
      }
      if (posRecords.length) {
        trajectoryDB.addPositions(posRecords);
        for (const r of posRecords) {
          if (activeTrajs.includes(r.entityId) && behavioralProfiler.loadProfile(r.entityId)) {
            behavioralProfiler.refreshProfile(r.entityId);
          }
        }
      }

      // Dark vessel & chokepoint passage tracking — AIS 끊김은 서버의 실제 수신 시각(t)으로 판단
      const dvStore = useDarkVesselStore.getState();
      for (const s of list) {
        dvStore.updateShip(s.mmsi, s.name || `MMSI ${s.mmsi}`, s.shipType, s.lat, s.lng, s.heading || 0, s.speed || 0, s.t);
      }
    }

    const update = async () => {
      const view = currentView(viewerRef.current);
      const [a, b, c, d] = view.bbox ? view.bbox.split(',').map(Number) : [];
      const ships = await fetchShips(view.bbox ? { minLat: a, minLng: b, maxLat: c, maxLng: d } : null, view.limit);
      renderShips(ships);
    };

    update();
    const refreshInterval = setInterval(update, 30_000);
    // 카메라 이동이 끝나면 새 영역으로 다시 (1.2초 디바운스)
    let moveTimer: ReturnType<typeof setTimeout> | null = null;
    const onMoveEnd = () => {
      if (moveTimer) clearTimeout(moveTimer);
      moveTimer = setTimeout(() => { if (!cancelled) update(); }, 1200);
    };
    viewer.camera.moveEnd.addEventListener(onMoveEnd);

    return () => {
      cancelled = true;
      clearInterval(refreshInterval);
      if (moveTimer) clearTimeout(moveTimer);
      if (!viewer.isDestroyed()) viewer.camera.moveEnd.removeEventListener(onMoveEnd);
    };
  }, [shipsActive, setDataCounts, setLastUpdated, timelineMode, regionFocus]);

  // Dark vessel gap polylines
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (!activeLayers.includes('ships')) return;

    const removeEntities: Cesium.Entity[] = [];

    function renderDarkVesselGaps() {
      if (!viewerRef.current) return;

      // Remove previous
      for (const e of removeEntities) {
        try { viewerRef.current.entities.remove(e); } catch {}
      }
      removeEntities.length = 0;

      const { darkGaps } = useDarkVesselStore.getState();

      for (const gap of darkGaps) {
        if (!gap.isOngoing && gap.resumeLat === null) continue;

        // Warning icon at last known position
        const warningEntity = viewerRef.current.entities.add({
          name: `dark-${gap.mmsi}`,
          position: Cesium.Cartesian3.fromDegrees(gap.lastKnownLng, gap.lastKnownLat, 50),
          billboard: {
            image: `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20"><polygon points="10,1 19,18 1,18" fill="%23FF4500" opacity="0.9"/><text x="10" y="15" text-anchor="middle" font-size="10" fill="white" font-weight="bold">!</text></svg>`,
            width: 20,
            height: 20,
            scaleByDistance: new Cesium.NearFarScalar(1e4, 1.5, 2e6, 0.5),
          },
          label: {
            text: `DARK ${Math.round(gap.gapDurationMs / 60000)}m`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: Cesium.Color.fromCssColorString('#FF4500'),
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 2,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            pixelOffset: new Cesium.Cartesian2(0, -18),
            scaleByDistance: new Cesium.NearFarScalar(1e4, 1.2, 2e6, 0.9),
          },
        });
        removeEntities.push(warningEntity);

        // If resumed: draw dotted polyline from last known to resume position
        if (!gap.isOngoing && gap.resumeLat !== null && gap.resumeLng !== null) {
          const lineEntity = viewerRef.current.entities.add({
            name: `dark-line-${gap.mmsi}`,
            polyline: {
              positions: Cesium.Cartesian3.fromDegreesArray([
                gap.lastKnownLng, gap.lastKnownLat,
                gap.resumeLng, gap.resumeLat,
              ]),
              width: 2,
              material: new Cesium.PolylineDashMaterialProperty({
                color: Cesium.Color.fromCssColorString('#FF4500').withAlpha(0.7),
                dashLength: 16,
                dashPattern: 0xff00,
              }),
            },
          });
          removeEntities.push(lineEntity);
        }
      }
    }

    renderDarkVesselGaps();
    const interval = setInterval(renderDarkVesselGaps, 60000);

    return () => {
      clearInterval(interval);
      const v = viewerRef.current;
      if (v) {
        for (const e of removeEntities) {
          try { v.entities.remove(e); } catch {}
        }
      }
    };
  }, [activeLayers]);

  // Chokepoint gate lines
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (!activeLayers.includes('ships')) {
      // Remove existing gate lines
      const toRemove = viewer.entities.values.filter(e => e.name?.startsWith('gate-line-'));
      for (const e of toRemove) {
        try { viewer.entities.remove(e); } catch {}
      }
      return;
    }

    // Remove old gate lines
    const toRemove = Array.from(viewer.entities.values).filter(e => e.name?.startsWith('gate-line-'));
    for (const e of toRemove) {
      try { viewer.entities.remove(e); } catch {}
    }

    for (const gate of CHOKEPOINT_GATES) {
      viewer.entities.add({
        name: `gate-line-${gate.name}`,
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray([
            gate.gateLng1, gate.gateLat1,
            gate.gateLng2, gate.gateLat2,
          ]),
          width: 2,
          material: new Cesium.PolylineDashMaterialProperty({
            color: Cesium.Color.fromCssColorString(gate.color).withAlpha(0.6),
            dashLength: 10,
          }),
          clampToGround: false,
        },
      });
    }

    return () => {
      const v = viewerRef.current;
      if (!v) return;
      const lines = Array.from(v.entities.values).filter(e => e.name?.startsWith('gate-line-'));
      for (const e of lines) {
        try { v.entities.remove(e); } catch {}
      }
    };
  }, [activeLayers]);

  // 지진 — 펄스 링 애니메이션 + Entity (개수 적으므로 Entity OK)
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    if (!activeLayers.includes('earthquakes')) {
      clearEntities(earthquakeEntitiesRef.current, viewer);
      cancelAnimationFrame(quakeAnimFrameRef.current);
      setDataCounts('earthquakes', 0);
      return;
    }

    let cancelled = false;
    const updateQuakes = async () => {
      const quakes = await fetchEarthquakes();
      if (cancelled || !viewerRef.current) return;

      clearEntities(earthquakeEntitiesRef.current, viewer);

      for (const q of quakes) {
        const intensity = Math.min(1, q.magnitude / 8);
        const baseSize = Math.max(5, q.magnitude * 4);
        const color = Cesium.Color.fromHsl(0.0, 1.0, 0.5 + intensity * 0.3, 0.8);
        const pos = Cesium.Cartesian3.fromDegrees(q.lng, q.lat, 0);

        // 중심점
        const quakeName = `M${q.magnitude.toFixed(1)} - ${q.place}`;
        const quakeTime = new Date(q.time).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
        const quakeDesc = `<b>M${q.magnitude}</b><br/>${q.place}<br/>Depth: ${q.depth} km<br/>Time: ${quakeTime}`;
        quakeUrlByName.set(quakeName, q.url);
        const entity = viewer.entities.add({
          name: quakeName,
          position: pos,
          point: {
            pixelSize: baseSize,
            color,
            outlineColor: Cesium.Color.RED.withAlpha(0.5),
            outlineWidth: 1,
          },
          label: {
            text: `M${q.magnitude.toFixed(1)}`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: Cesium.Color.RED,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            outlineWidth: 2,
            outlineColor: Cesium.Color.BLACK,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -10),
            scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 1e7, 0.9),
            show: false,
          },
          description: quakeDesc,
        });
        earthquakeEntitiesRef.current.push(entity);

        // 펄스 글로우 (규모 4+ 지진) — 큰 포인트로 글로우 효과
        if (q.magnitude >= 4.0) {
          const glowEntity = viewer.entities.add({
            name: quakeName,
            position: pos,
            description: quakeDesc,
            point: {
              // 맥동 애니메이션은 매 프레임 재렌더를 강제해 제거 — 고정 글로우 (성능, 2026-12-06)
              pixelSize: baseSize * 2.5,
              color: Cesium.Color.RED.withAlpha(0.18),
            },
          });
          earthquakeEntitiesRef.current.push(glowEntity);
        }
      }
      setDataCounts('earthquakes', quakes.length);
      setLastUpdated('earthquakes', getFeedMeta('quakes').updatedAt ?? Date.now());
      viewer.scene.requestRender();
    };
    updateQuakes();
    // USGS feed 는 서버에서 5분 주기 — 켜져 있는 동안 5분마다 다시 읽는다
    const quakeTimer = setInterval(updateQuakes, 5 * 60_000);

    return () => {
      cancelled = true;
      clearInterval(quakeTimer);
      cancelAnimationFrame(quakeAnimFrameRef.current);
    };
  }, [activeLayers, clearEntities, setDataCounts]);

  // PostProcessStage 적용/해제 (다중 필터 합성 지원)
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    if (stageRef.current) {
      viewer.scene.postProcessStages.remove(stageRef.current);
      stageRef.current = null;
    }

    // 유효한 필터만 추출
    const validFilters = activeFilters.filter((f) => FILTER_SHADERS[f]);
    if (validFilters.length === 0) return;

    const buildUniforms = (filterName: string): Record<string, number> => {
      const u: Record<string, number> = {};
      if (filterName === 'flir') {
        u.u_contrast = filterParams.flirContrast ?? 1.8;
        u.u_noise = filterParams.flirNoise ?? 0.03;
      } else if (filterName === 'anime') {
        u.u_edgeStrength = filterParams.animeEdge ?? 1.5;
        u.u_pastelMix = filterParams.animePastel ?? 0.5;
      } else if (filterName === 'lut') {
        u.u_saturation = filterParams.lutSaturation ?? 0.85;
        u.u_vignette = filterParams.lutVignette ?? 1.2;
        u.u_contrast = filterParams.lutContrast ?? 1.0;
      }
      return u;
    };

    if (validFilters.length === 1) {
      // 단일 필터: 기존 방식
      const uniforms = buildUniforms(validFilters[0]);
      const stage = new Cesium.PostProcessStage({
        fragmentShader: FILTER_SHADERS[validFilters[0]],
        uniforms: Object.keys(uniforms).length > 0 ? uniforms : undefined,
      });
      viewer.scene.postProcessStages.add(stage);
      stageRef.current = stage;
    } else {
      // 다중 필터: PostProcessStageComposite 체인
      const stages = validFilters.map((filterName) => {
        const uniforms = buildUniforms(filterName);
        return new Cesium.PostProcessStage({
          fragmentShader: FILTER_SHADERS[filterName],
          uniforms: Object.keys(uniforms).length > 0 ? uniforms : undefined,
        });
      });
      const composite = new Cesium.PostProcessStageComposite({
        stages,
        inputPreviousStageTexture: true, // 이전 스테이지 결과를 다음 입력으로
      });
      viewer.scene.postProcessStages.add(composite);
      stageRef.current = composite;
    }
  }, [activeFilters, filterParams]);

  // 카메라 이동
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !cameraTarget) return;

    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(
        cameraTarget.longitude,
        cameraTarget.latitude,
        cameraTarget.height,
      ),
      duration: 2.0,
    });
  }, [cameraTarget]);

  // ── 인텔 오버레이 렌더링 ──
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    // 기존 오버레이 정리
    for (const e of overlayEntitiesRef.current) {
      viewer.entities.remove(e);
    }
    overlayEntitiesRef.current = [];
    for (const layer of overlayImageryRef.current) {
      viewer.imageryLayers.remove(layer);
    }
    overlayImageryRef.current = [];
    // CCTV 포인트/라벨 컬렉션 — 토글 시 show/hide (destroy 대신)
    if (!activeOverlays.includes('cctv')) {
      // 숨기기만 하면 점·이름표 수만 개가 그래픽·일반 메모리에 남는다 → 끄면 지우고, 받아 둔 카메라 목록도 버린다 (2026-12-13)
      for (const ref of [cctvPrimitiveRef, cctvStarCollRef, cctvLabelCollRef] as { current: Cesium.Primitive | any }[]) {
        if (ref.current) { viewer.scene.primitives.remove(ref.current); ref.current = null; }
      }
      cctvBillboardDataRef.current.clear();
      cctvListRef.current = null;
      releaseDynamicCams();
      viewer.scene.requestRender();
      // FOV/썸네일 엔티티 + 카메라 리스너는 비활성 시 정리
      for (const e of cctvFovEntitiesRef.current) viewer.entities.remove(e);
      cctvFovEntitiesRef.current = [];
      for (const e of cctvThumbnailEntitiesRef.current) viewer.entities.remove(e);
      cctvThumbnailEntitiesRef.current = [];
      if (cctvCameraListenerRef.current) {
        cctvCameraListenerRef.current();
        cctvCameraListenerRef.current = null;
      }
    }

    // 0. 위성사진 베이스맵 토글
    if (activeOverlays.includes('satellite')) {
      // 기존 CartoDB dark 베이스 레이어를 숨기고 위성사진 추가
      if (viewer.imageryLayers.length > 0) {
        viewer.imageryLayers.get(0).show = false;
      }
      const satProvider = new Cesium.UrlTemplateImageryProvider({
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        credit: new Cesium.Credit('Esri, Maxar, Earthstar Geographics'),
        minimumLevel: 0,
        maximumLevel: 19,
      });
      const satLayer = viewer.imageryLayers.addImageryProvider(satProvider, 1);
      overlayImageryRef.current.push(satLayer);
    } else {
      // 위성사진 꺼졌으면 CartoDB 베이스 다시 표시
      if (viewer.imageryLayers.length > 0) {
        viewer.imageryLayers.get(0).show = true;
      }
    }

    // 1. 구름/기상 레이더 — RainViewer 타일
    if (activeOverlays.includes('clouds')) {
      (async () => {
        try {
          const resp = await fetch('https://api.rainviewer.com/public/weather-maps.json');
          const data = await resp.json();
          const ts = data.radar?.past?.[data.radar.past.length - 1]?.path;
          if (ts && viewerRef.current) {
            const provider = new Cesium.UrlTemplateImageryProvider({
              url: `https://tilecache.rainviewer.com${ts}/256/{z}/{x}/{y}/2/1_1.png`,
              credit: new Cesium.Credit('RainViewer'),
              minimumLevel: 1,
              maximumLevel: 6,
            });
            const layer = viewer.imageryLayers.addImageryProvider(provider);
            layer.alpha = 0.6;
            overlayImageryRef.current.push(layer);
          }
          // After the radar layer, also try satellite infrared
          const satIR = data.satellite?.infrared;
          if (satIR && satIR.length > 0) {
            const irPath = satIR[satIR.length - 1]?.path;
            if (irPath) {
              const irProvider = new Cesium.UrlTemplateImageryProvider({
                url: `https://tilecache.rainviewer.com${irPath}/256/{z}/{x}/{y}/0/0_1.png`,
                credit: new Cesium.Credit('RainViewer Satellite'),
                minimumLevel: 1,
                maximumLevel: 6,
              });
              const irLayer = viewer.imageryLayers.addImageryProvider(irProvider);
              irLayer.alpha = 0.5;
              overlayImageryRef.current.push(irLayer);
            }
          }
        } catch { /* 무시 */ }
      })();
    }

    // 2. 주야 경계선 (Terminator)
    if (activeOverlays.includes('terminator')) {
      const sun = getSunPosition(new Date());
      const termPoints: Cesium.Cartesian3[] = [];
      for (let lng = -180; lng <= 180; lng += 3) {
        // 태양 고도 0° 선 계산
        const lngRad = (lng - sun.lng) * Math.PI / 180;
        const decRad = sun.lat * Math.PI / 180;
        const lat = Math.atan(-Math.cos(lngRad) / Math.tan(decRad)) * 180 / Math.PI;
        termPoints.push(Cesium.Cartesian3.fromDegrees(lng, lat, 50000));
      }

      const termEntity = viewer.entities.add({
        polyline: {
          positions: termPoints,
          width: 2,
          material: new Cesium.PolylineGlowMaterialProperty({
            glowPower: 0.3,
            color: Cesium.Color.YELLOW.withAlpha(0.6),
          }),
          clampToGround: false,
        },
      });
      overlayEntitiesRef.current.push(termEntity);

      // 밤 영역 (terminator 아래/위를 반투명으로)
      const nightPoints: Cesium.Cartesian3[] = [];
      for (let lng = -180; lng <= 180; lng += 5) {
        const lngRad = (lng - sun.lng) * Math.PI / 180;
        const decRad = sun.lat * Math.PI / 180;
        const lat = Math.atan(-Math.cos(lngRad) / Math.tan(decRad)) * 180 / Math.PI;
        nightPoints.push(Cesium.Cartesian3.fromDegrees(lng, lat, 0));
      }
      // 남쪽으로 닫기 (declination이 양수면 북반구가 밤)
      const nightSide = sun.lat >= 0 ? -90 : 90;
      nightPoints.push(Cesium.Cartesian3.fromDegrees(180, nightSide, 0));
      nightPoints.push(Cesium.Cartesian3.fromDegrees(-180, nightSide, 0));

      const nightEntity = viewer.entities.add({
        polygon: {
          hierarchy: new Cesium.PolygonHierarchy(nightPoints),
          material: Cesium.Color.BLACK.withAlpha(0.35),
          height: 0,
        },
      });
      overlayEntitiesRef.current.push(nightEntity);
    }

    // 3. 야간 조명 (NASA Black Marble 2017)
    if (activeOverlays.includes('nightLights')) {
      const provider = new Cesium.UrlTemplateImageryProvider({
        url: 'https://map1.vis.earthdata.nasa.gov/wmts-webmerc/VIIRS_CityLights_2012/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpg',
        credit: new Cesium.Credit('NASA EOSDIS'),
        minimumLevel: 1,
        maximumLevel: 8,
      });
      const layer = viewer.imageryLayers.addImageryProvider(provider);
      layer.alpha = 0.7;
      overlayImageryRef.current.push(layer);
    }

    // 4. 해수면 온도 — NASA GIBS
    if (activeOverlays.includes('seaTemp')) {
      const today = new Date().toISOString().split('T')[0];
      const provider = new Cesium.UrlTemplateImageryProvider({
        url: `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/GHRSST_L4_MUR_Sea_Surface_Temperature/default/${today}/GoogleMapsCompatible_Level7/{z}/{y}/{x}.png`,
        credit: new Cesium.Credit('NASA EOSDIS GIBS'),
        minimumLevel: 1,
        maximumLevel: 7,
      });
      const layer = viewer.imageryLayers.addImageryProvider(provider);
      layer.alpha = 0.5;
      overlayImageryRef.current.push(layer);
    }

    // 5. 해저 케이블
    if (activeOverlays.includes('cables')) {
      for (const cable of SUBMARINE_CABLES) {
        const positions = cable.points.map(([lng, lat]) =>
          Cesium.Cartesian3.fromDegrees(lng, lat, 0)
        );
        const cableColor = Cesium.Color.fromCssColorString(cable.color);
        // 클릭 가능한 폴리라인
        const entity = viewer.entities.add({
          name: cable.name,
          polyline: {
            positions,
            width: 3,
            material: new Cesium.PolylineDashMaterialProperty({
              color: cableColor.withAlpha(0.7),
              dashLength: 12,
            }),
            clampToGround: true,
          },
        });
        (entity as any)._overlayType = 'cable';
        (entity as any)._overlayData = cable;
        overlayEntitiesRef.current.push(entity);

        // 케이블 중간 지점에 클릭 가능한 라벨 마커 추가
        const midIdx = Math.floor(cable.points.length / 2);
        const midPt = cable.points[midIdx];
        const labelEntity = viewer.entities.add({
          name: cable.name,
          position: Cesium.Cartesian3.fromDegrees(midPt[0], midPt[1], 0),
          point: {
            pixelSize: 8,
            color: cableColor.withAlpha(0.9),
            outlineColor: Cesium.Color.WHITE.withAlpha(0.6),
            outlineWidth: 2,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            scaleByDistance: new Cesium.NearFarScalar(1e5, 1.5, 1e7, 0.5),
          },
          label: {
            text: `🔗 ${cable.name}`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: cableColor,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            outlineWidth: 2,
            outlineColor: Cesium.Color.BLACK,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -12),
            scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 8e6, 0.9),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 8e6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
        (labelEntity as any)._overlayType = 'cable';
        (labelEntity as any)._overlayData = cable;
        overlayEntitiesRef.current.push(labelEntity);
      }
    }

    // 6. 군사 기지
    if (activeOverlays.includes('military')) {
      const typeColors: Record<string, string> = {
        naval: '#FF4444', air: '#FFD700', army: '#32CD32', joint: '#FF69B4',
      };
      for (const base of MILITARY_BASES) {
        const bColor = Cesium.Color.fromCssColorString(typeColors[base.type] || '#FF4444');
        const entity = viewer.entities.add({
          name: base.name,
          position: Cesium.Cartesian3.fromDegrees(base.lng, base.lat, 0),
          point: {
            pixelSize: 10,
            color: bColor,
            outlineColor: Cesium.Color.WHITE.withAlpha(0.8),
            outlineWidth: 2,
            scaleByDistance: new Cesium.NearFarScalar(1e5, 2, 1e7, 0.6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          label: {
            text: `⚔ ${base.name} [${base.country}]`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: bColor,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            outlineWidth: 2,
            outlineColor: Cesium.Color.BLACK,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -14),
            scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 5e6, 0.9),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 5e6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
        (entity as any)._overlayType = 'military_base';
        (entity as any)._overlayData = base;
        overlayEntitiesRef.current.push(entity);
      }
    }

    // 7. 핵 시설
    if (activeOverlays.includes('nuclear')) {
      for (const plant of NUCLEAR_PLANTS) {
        const nColor = plant.status === 'active'
          ? Cesium.Color.fromCssColorString('#00FF00')
          : Cesium.Color.fromCssColorString('#FF6600');
        const entity = viewer.entities.add({
          name: plant.name,
          position: Cesium.Cartesian3.fromDegrees(plant.lng, plant.lat, 0),
          point: {
            pixelSize: 12,
            color: nColor,
            outlineColor: Cesium.Color.YELLOW.withAlpha(0.9),
            outlineWidth: 3,
            scaleByDistance: new Cesium.NearFarScalar(1e5, 2, 1e7, 0.6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          label: {
            text: `☢ ${plant.name} (${plant.reactors}R)`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: nColor,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            outlineWidth: 2,
            outlineColor: Cesium.Color.BLACK,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -16),
            scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 5e6, 0.9),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 5e6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
        (entity as any)._overlayType = 'nuclear_plant';
        (entity as any)._overlayData = plant;
        overlayEntitiesRef.current.push(entity);
      }
    }

    // 8. 주요 항구
    if (activeOverlays.includes('ports')) {
      for (const port of MAJOR_PORTS) {
        const entity = viewer.entities.add({
          name: port.name,
          position: Cesium.Cartesian3.fromDegrees(port.lng, port.lat, 0),
          point: {
            pixelSize: Math.max(8, 14 - port.rank * 0.4),
            color: Cesium.Color.fromCssColorString('#00BFFF'),
            outlineColor: Cesium.Color.WHITE.withAlpha(0.7),
            outlineWidth: 2,
            scaleByDistance: new Cesium.NearFarScalar(1e5, 2, 1e7, 0.6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          label: {
            text: `⚓ #${port.rank} ${port.name}`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: Cesium.Color.fromCssColorString('#00BFFF'),
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            outlineWidth: 2,
            outlineColor: Cesium.Color.BLACK,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -14),
            scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 5e6, 0.9),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 5e6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
        (entity as any)._overlayType = 'port';
        (entity as any)._overlayData = port;
        overlayEntitiesRef.current.push(entity);
      }
    }

    // 9. 해류
    if (activeOverlays.includes('currents')) {
      for (const current of OCEAN_CURRENTS) {
        const positions = current.points.map(([lng, lat]) =>
          Cesium.Cartesian3.fromDegrees(lng, lat, 0)
        );
        const curColor = Cesium.Color.fromCssColorString(current.color);
        // 클릭 가능한 폴리라인
        const entity = viewer.entities.add({
          name: current.name,
          polyline: {
            positions,
            width: current.warm ? 5 : 4,
            material: new Cesium.PolylineArrowMaterialProperty(curColor.withAlpha(0.6)),
            clampToGround: true,
          },
        });
        (entity as any)._overlayType = 'current';
        (entity as any)._overlayData = current;
        overlayEntitiesRef.current.push(entity);

        // 해류 중간 지점에 클릭 가능한 라벨 마커 추가
        const midIdx = Math.floor(current.points.length / 2);
        const midPt = current.points[midIdx];
        const curLabelEntity = viewer.entities.add({
          name: current.name,
          position: Cesium.Cartesian3.fromDegrees(midPt[0], midPt[1], 0),
          point: {
            pixelSize: 8,
            color: curColor.withAlpha(0.9),
            outlineColor: Cesium.Color.WHITE.withAlpha(0.5),
            outlineWidth: 1,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            scaleByDistance: new Cesium.NearFarScalar(1e5, 1.5, 1e7, 0.5),
          },
          label: {
            text: `${current.warm ? '🔴' : '🔵'} ${current.name}`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: curColor,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            outlineWidth: 2,
            outlineColor: Cesium.Color.BLACK,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -12),
            scaleByDistance: new Cesium.NearFarScalar(5e5, 1, 8e6, 0.9),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 8e6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
        (curLabelEntity as any)._overlayType = 'current';
        (curLabelEntity as any)._overlayData = current;
        overlayEntitiesRef.current.push(curLabelEntity);
      }
    }

    // 10-A. 전략 인프라 — 석유/가스 파이프라인
    if (activeOverlays.includes('pipelines')) {
      const typeColors: Record<string, string> = {
        oil: '#FF8C00',
        gas: '#9B59B6',
        lng: '#1ABC9C',
      };
      for (const pipeline of PIPELINES) {
        const positions = pipeline.points.map(([lng, lat]) =>
          Cesium.Cartesian3.fromDegrees(lng, lat, 0)
        );
        const pColor = Cesium.Color.fromCssColorString(typeColors[pipeline.type] || '#FF8C00');
        const entity = viewer.entities.add({
          name: pipeline.name,
          polyline: {
            positions,
            width: 4,
            material: new Cesium.PolylineDashMaterialProperty({
              color: pColor.withAlpha(0.85),
              dashLength: 16,
              dashPattern: 255,
            }),
            clampToGround: true,
          },
        });
        (entity as any)._overlayType = 'pipeline';
        (entity as any)._overlayData = pipeline;
        overlayEntitiesRef.current.push(entity);

        // 파이프라인 중간 라벨
        const midIdx = Math.floor(pipeline.points.length / 2);
        const midPt = pipeline.points[midIdx];
        const labelIcon = pipeline.type === 'oil' ? '🛢' : pipeline.type === 'gas' ? '🔥' : '❄';
        const labelEntity = viewer.entities.add({
          name: pipeline.name,
          position: Cesium.Cartesian3.fromDegrees(midPt[0], midPt[1], 0),
          point: {
            pixelSize: 9,
            color: pColor.withAlpha(0.9),
            outlineColor: Cesium.Color.WHITE.withAlpha(0.6),
            outlineWidth: 2,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
            scaleByDistance: new Cesium.NearFarScalar(1e5, 1.5, 1e7, 0.5),
          },
          label: {
            text: `${labelIcon} ${pipeline.name}`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: pColor,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            outlineWidth: 2,
            outlineColor: Cesium.Color.BLACK,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -12),
            scaleByDistance: new Cesium.NearFarScalar(5e5, 1, 8e6, 0.9),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 8e6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
        (labelEntity as any)._overlayType = 'pipeline';
        (labelEntity as any)._overlayData = pipeline;
        overlayEntitiesRef.current.push(labelEntity);
      }
    }

    // 10-B. 전략 인프라 — 정유소 / LNG 터미널
    if (activeOverlays.includes('refineries')) {
      const typeColors: Record<string, string> = {
        refinery: '#E74C3C',
        lng_terminal: '#3498DB',
        lng_liquefaction: '#27AE60',
      };
      const typeIcons: Record<string, string> = {
        refinery: '🏭',
        lng_terminal: '🚢',
        lng_liquefaction: '❄',
      };
      for (const refinery of REFINERIES) {
        const rColor = Cesium.Color.fromCssColorString(typeColors[refinery.type] || '#E74C3C');
        const entity = viewer.entities.add({
          name: refinery.name,
          position: Cesium.Cartesian3.fromDegrees(refinery.lng, refinery.lat, 0),
          point: {
            pixelSize: 11,
            color: rColor,
            outlineColor: Cesium.Color.WHITE.withAlpha(0.8),
            outlineWidth: 2,
            scaleByDistance: new Cesium.NearFarScalar(1e5, 2, 1e7, 0.6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          label: {
            text: `${typeIcons[refinery.type] || '🏭'} ${refinery.name}`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: rColor,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            outlineWidth: 2,
            outlineColor: Cesium.Color.BLACK,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -14),
            scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 5e6, 0.9),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 5e6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
        (entity as any)._overlayType = 'refinery';
        (entity as any)._overlayData = refinery;
        overlayEntitiesRef.current.push(entity);
      }
    }

    // 10-C. 전략 인프라 — 담수화 플랜트
    if (activeOverlays.includes('desalination')) {
      const techColors: Record<string, string> = {
        MSF: '#E67E22',
        RO: '#2ECC71',
        MED: '#F39C12',
      };
      for (const plant of DESALINATION_PLANTS) {
        const dColor = Cesium.Color.fromCssColorString(techColors[plant.technology] || '#2ECC71');
        const entity = viewer.entities.add({
          name: plant.name,
          position: Cesium.Cartesian3.fromDegrees(plant.lng, plant.lat, 0),
          point: {
            pixelSize: 10,
            color: dColor,
            outlineColor: Cesium.Color.fromCssColorString('#00BFFF').withAlpha(0.8),
            outlineWidth: 2,
            scaleByDistance: new Cesium.NearFarScalar(1e5, 2, 1e7, 0.6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          label: {
            text: `💧 ${plant.name}`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: dColor,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            outlineWidth: 2,
            outlineColor: Cesium.Color.BLACK,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -14),
            scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 5e6, 0.9),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 5e6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
        (entity as any)._overlayType = 'desalination';
        (entity as any)._overlayData = plant;
        overlayEntitiesRef.current.push(entity);
      }
    }

    // 10. 태양 위치 마커
    if (activeOverlays.includes('sunPos')) {
      const sun = getSunPosition(new Date());
      const entity = viewer.entities.add({
        name: 'Sun Subsolar Point',
        position: Cesium.Cartesian3.fromDegrees(sun.lng, sun.lat, 0),
        point: {
          pixelSize: 16,
          color: Cesium.Color.YELLOW.withAlpha(0.8),
          outlineColor: Cesium.Color.ORANGE,
          outlineWidth: 3,
          scaleByDistance: new Cesium.NearFarScalar(1e5, 2, 2e7, 0.5),
        },
        label: {
          text: '☀ SUBSOLAR',
          font: '600 14px Pretendard, system-ui, sans-serif',
          fillColor: Cesium.Color.YELLOW,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          outlineWidth: 2,
          outlineColor: Cesium.Color.BLACK,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          pixelOffset: new Cesium.Cartesian2(0, -14),
          scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 1e7, 0.9),
        },
      });
      overlayEntitiesRef.current.push(entity);
    }

    // 11. 3D 지형 + OSM Buildings
    if (activeOverlays.includes('terrain3d')) {
      (async () => {
        try {
          // 3D 지형
          const terrain = await Cesium.CesiumTerrainProvider.fromIonAssetId(1);
          viewer.terrainProvider = terrain;
          viewer.scene.globe.depthTestAgainstTerrain = true;
          viewer.scene.verticalExaggeration = 2.0;
        } catch {
          console.warn('[Terrain] Cesium Ion token required for 3D terrain');
          viewer.scene.verticalExaggeration = 2.0;
        }
        try {
          // OSM 3D Buildings (Cesium Ion asset 96188)
          if (!buildingsTilesetRef.current) {
            const tileset = await Cesium.Cesium3DTileset.fromIonAssetId(96188, {
              maximumScreenSpaceError: 16,
            });
            // 건물 스타일 — 반투명 시안/녹색 와이어프레임 느낌
            tileset.style = new Cesium.Cesium3DTileStyle({
              color: "color('cyan', 0.6)",
            });
            viewer.scene.primitives.add(tileset);
            buildingsTilesetRef.current = tileset;
          } else {
            buildingsTilesetRef.current.show = true;
          }
        } catch (e) {
          console.warn('[Buildings] OSM Buildings not available:', e);
        }
      })();
    } else {
      // Reset terrain
      viewer.terrainProvider = new Cesium.EllipsoidTerrainProvider();
      viewer.scene.globe.depthTestAgainstTerrain = false;
      viewer.scene.verticalExaggeration = 1.0;
      // Hide buildings
      if (buildingsTilesetRef.current) {
        buildingsTilesetRef.current.show = false;
      }
    }

    // 12. 교통 흐름 (TomTom)
    if (activeOverlays.includes('traffic')) {
      const tomtomKey = import.meta.env.VITE_TOMTOM_KEY;
      if (tomtomKey && tomtomKey !== 'placeholder') {
        const trafficProvider = new Cesium.UrlTemplateImageryProvider({
          url: `https://api.tomtom.com/traffic/map/4/tile/flow/relative0-dark/{z}/{x}/{y}.png?key=${tomtomKey}&tileSize=256`,
          credit: new Cesium.Credit('© TomTom'),
          minimumLevel: 0,
          maximumLevel: 18,
        });
        const trafficLayer = viewer.imageryLayers.addImageryProvider(trafficProvider);
        trafficLayer.alpha = 0.7;
        overlayImageryRef.current.push(trafficLayer);
      } else {
        console.warn('[Traffic] VITE_TOMTOM_KEY required for traffic overlay');
      }
    }

    // 13. CCTV 카메라 — LOD + 뷰포트 컬링 최적화
    // 고도별 LOD:
    //   > 8,000km: 표시 안함
    //   > 2,000km: 빌보드만 (작게)
    //   > 500km:  빌보드 + 라벨
    //   > 50km:   빌보드 + 라벨 + FOV 프러스텀
    //   < 50km:   빌보드 + 라벨 + FOV + 썸네일 프리뷰
    if (activeOverlays.includes('cctv')) {
      bootstrapWindyCams();

      const allCctvs = fetchCCTVs();
      // 랜드마크만 보기(2026-12-12) — 원본 목록과 보기 방식을 함께 키로 써서, 둘 중 하나가 바뀌면 다시 그린다
      // 종류 선택(명소·교통·항만·전경·동물·날씨기타)도 같은 방식 — 모든 종류 다 켜져 있으면 거르지 않는다
      const kindSet = new Set(cctvKinds);
      const byKind = kindSet.size >= CCTV_KINDS.length ? allCctvs : allCctvs.filter((c) => kindSet.has(cctvKindOf(c)));
      const cctvs = cctvLandmarkOnly ? byKind.filter(isLandmarkCam) : byKind;
      const cctvKey = `${cctvLandmarkOnly ? 'L' : 'A'}:${[...kindSet].sort().join(',')}`;
      const sameList = cctvListRef.current && (cctvListRef.current as any).src === allCctvs && (cctvListRef.current as any).key === cctvKey;

      // ── 같은 목록이면 재사용, 목록이 바뀌면(재생 점검 결과 도착·Windy 추가) 새로 그린다 ──
      // 예전엔 최초 1회만 만들어 점검 결과(죽은 CCTV 숨김·새 방송 교체)가 지도에 반영되지 않았다 (2026-12-06)
      if (cctvPrimitiveRef.current && cctvLabelCollRef.current && !sameList) {
        viewer.scene.primitives.remove(cctvPrimitiveRef.current);
        viewer.scene.primitives.remove(cctvLabelCollRef.current);
        if (cctvStarCollRef.current) viewer.scene.primitives.remove(cctvStarCollRef.current);
        cctvStarCollRef.current = null;
        cctvPrimitiveRef.current = null;
        cctvLabelCollRef.current = null;
      }
      if (cctvPrimitiveRef.current && cctvLabelCollRef.current) {
        // 이미 생성된 컬렉션이 있으면 show만 복원
        cctvPrimitiveRef.current.show = true;
        cctvLabelCollRef.current.show = true;
        if (cctvStarCollRef.current) cctvStarCollRef.current.show = true;
        viewer.scene.requestRender();
      } else {
        // 최초 생성
        const cctvPoints = new Cesium.PointPrimitiveCollection();
        const cctvLabels = new Cesium.LabelCollection({ scene: viewer.scene });
        const cctvStars = new Cesium.BillboardCollection({ scene: viewer.scene });
        const bbDataMap = cctvBillboardDataRef.current;
        bbDataMap.clear();

        const kindColor = Object.fromEntries(Object.entries(CCTV_KIND_COLOR).map(([k, c]) => [k, Cesium.Color.fromCssColorString(c)])) as Record<string, Cesium.Color>;
        for (const cam of cctvs) {
          // 점 색 = 종류(지도 위 토글·범례와 같은 색, 2026-12-18)
          const kind = cctvKindOf(cam);
          const landmark = kind === 'landmark';
          const color = landmark ? Cesium.Color.GOLD : kindColor[kind];

          // 랜드마크 CCTV(2026-12-12 사용자 요청: "좀 더 다르게") — 원 대신 금색 별(검은·흰 테두리)로 일반 CCTV·사건 마커와 구분
          const pt = landmark
            ? cctvStars.add({
              position: Cesium.Cartesian3.fromDegrees(cam.lng, cam.lat, 200),
              image: LANDMARK_CAM_SVG,
              width: 26,
              height: 26,
              scaleByDistance: new Cesium.NearFarScalar(1e4, 1.25, 2e7, 0.65),
              distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 3e7),
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            })
            : cctvPoints.add({
            position: Cesium.Cartesian3.fromDegrees(cam.lng, cam.lat, 200),
            // 시인성(2026-12-06): 예전 6px·8,000km 이내만 표시 → 첫 화면(약 12,700km)에선 아예 안 보였다.
            // 지구 전체에서도 보이게(3만km), 멀리서도 5px 이상, 검은 테두리로 위성사진과 분리.
            pixelSize: 9,
            color,
            outlineColor: Cesium.Color.BLACK.withAlpha(0.85),
            outlineWidth: 1.5,
            scaleByDistance: new Cesium.NearFarScalar(1e4, 1.3, 2e7, 0.6),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 3e7),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          });
          // Point → CCTVData 매핑 (클릭 핸들링)
          bbDataMap.set(pt, cam);

          // 처음엔 랜드마크 이름만 만든다(금색, 2,000km 까지). 일반 카메라 이름은 아래 updateNearLabels 가
          // 500km 아래로 내려왔을 때 화면 안의 것만 붙인다 — 예전엔 수만 대 전부에 이름(글자마다 그림 1장)을 만들어
          // 아이패드 사파리가 메모리 초과로 페이지를 다시 열었다(2026-12-13).
          if (landmark) (cctvLabels.add({
            position: Cesium.Cartesian3.fromDegrees(cam.lng, cam.lat, 200),
            text: starLabelOf(cam),
            font: '700 16px Pretendard, system-ui, sans-serif',
            fillColor: Cesium.Color.GOLD,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 3,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            pixelOffset: new Cesium.Cartesian2(0, -20),
            scaleByDistance: new Cesium.NearFarScalar(1e4, 1.0, 2e6, 0.9),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 2e6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          }) as any).gvCam = cam;
        }

        viewer.scene.primitives.add(cctvStars);
        viewer.scene.primitives.add(cctvPoints);
        viewer.scene.primitives.add(cctvLabels);
        cctvStarCollRef.current = cctvStars;
        cctvListRef.current = { src: allCctvs, key: cctvKey };
        cctvPrimitiveRef.current = cctvPoints;
        cctvLabelCollRef.current = cctvLabels;
        viewer.scene.requestRender();
      }

      // ── FOV/썸네일 동적 LOD — 카메라 이동 시 뷰포트 내 저고도 카메라만 Entity 생성 ──
      // heading이 있는 모든 카메라를 FOV 대상으로 (하드코딩 40개 제한 제거)
      const fovCandidates = cctvs.filter((c) => c.heading != null);

      /** 500km 아래에서 화면 안 일반 카메라 이름만 붙인다(최대 NEAR_LABEL_MAX 개). 이름 목록은 컬렉션에 붙여 둬서
       *  같은 컬렉션을 재사용하는 다음 실행도 이어받는다 */
      const NEAR_LABEL_MAX = LOW_MEMORY_DEVICE ? 150 : 400;
      const updateNearLabels = (v: Cesium.Viewer, altitude: number) => {
        const coll = cctvLabelCollRef.current;
        if (!coll || coll.isDestroyed()) return;
        const near: Map<string, Cesium.Label> = ((coll as any)._near ??= new Map());
        let want = new Set<string>();
        const byId = new Map<string, CCTVData>();
        if (altitude < 5e5) {
          const rect = v.camera.computeViewRectangle();
          if (rect) {
            for (const cam of cctvs) {
              if (isLandmarkCam(cam)) continue;
              if (!Cesium.Rectangle.contains(rect, Cesium.Cartographic.fromDegrees(cam.lng, cam.lat))) continue;
              byId.set(cam.id, cam);
              if (byId.size >= NEAR_LABEL_MAX) break;
            }
            want = new Set(byId.keys());
          }
        }
        let changed = false;
        for (const [id, label] of near) {
          if (!want.has(id)) { coll.remove(label); near.delete(id); changed = true; }
        }
        for (const [id, cam] of byId) {
          if (near.has(id)) continue;
          const lbl = coll.add({
            position: Cesium.Cartesian3.fromDegrees(cam.lng, cam.lat, 200),
            text: camName(cam),
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 2,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            pixelOffset: new Cesium.Cartesian2(0, -12),
            scaleByDistance: new Cesium.NearFarScalar(1e4, 1.0, 5e5, 0.9),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 5e5),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          });
          (lbl as any).gvCam = cam;
          near.set(id, lbl);
          changed = true;
        }
        if (changed) v.scene.requestRender();
      };

      /** 뷰포트 내 카메라 중 고도 기반으로 FOV/썸네일 동적 생성 */
      const updateCCTVLOD = () => {
        const v = viewerRef.current;
        if (!v) return;

        const altitude = v.camera.positionCartographic.height;
        updateNearLabels(v, altitude);

        // FOV: 50km 이내에서만 생성
        const needFov = altitude < 5e4;
        // 썸네일: 20km 이내에서만 생성
        const needThumbnails = altitude < 2e4;

        // 현재 FOV 필요 없으면 모두 제거
        if (!needFov) {
          for (const e of cctvFovEntitiesRef.current) v.entities.remove(e);
          cctvFovEntitiesRef.current = [];
          for (const e of cctvThumbnailEntitiesRef.current) v.entities.remove(e);
          cctvThumbnailEntitiesRef.current = [];
          return;
        }

        // 뷰포트 사각형 계산
        const viewRect = v.camera.computeViewRectangle();
        if (!viewRect) return;

        // 뷰포트 안에 있는 카메라 필터링
        const visibleCams = fovCandidates.filter((cam) => {
          const cLng = Cesium.Math.toRadians(cam.lng);
          const cLat = Cesium.Math.toRadians(cam.lat);
          return Cesium.Rectangle.contains(viewRect, new Cesium.Cartographic(cLng, cLat));
        });

        // 현재 FOV 엔티티 ID Set
        const currentFovIds = new Set(
          cctvFovEntitiesRef.current
            .filter((e: any) => e._cctvFovId)
            .map((e: any) => e._cctvFovId),
        );
        const visibleIds = new Set(visibleCams.map((c) => c.id));

        // 뷰포트 밖으로 나간 FOV 엔티티 제거
        const keepFov: Cesium.Entity[] = [];
        for (const e of cctvFovEntitiesRef.current) {
          if (!(e as any)._cctvFovId || !visibleIds.has((e as any)._cctvFovId)) {
            v.entities.remove(e);
          } else {
            keepFov.push(e);
          }
        }
        cctvFovEntitiesRef.current = keepFov;

        // 새로 보이는 카메라에 대해 FOV 생성
        for (const cam of visibleCams) {
          if (currentFovIds.has(cam.id)) continue; // 이미 생성됨

          const color = isLandmarkCam(cam) ? Cesium.Color.GOLD
            : cam.type === 'traffic' ? Cesium.Color.LIME
            : cam.type === 'port' ? Cesium.Color.CYAN
            : cam.type === 'webcam' ? Cesium.Color.fromCssColorString('#BB86FC')
            : Cesium.Color.WHITE;

          const camHeading = cam.heading ?? ((cam.lat * 1000 + cam.lng * 100) % 360);
          const headingRad = Cesium.Math.toRadians(camHeading);
          const fovRange = 300;
          const fovAngle = 60;
          const halfFov = Cesium.Math.toRadians(fovAngle / 2);
          const camHeight = 200;

          const camLatRad = Cesium.Math.toRadians(cam.lat);
          const metersPerDeg = 111320 * Math.cos(camLatRad);
          const dLat1 = (fovRange * Math.cos(headingRad - halfFov)) / 111320;
          const dLng1 = (fovRange * Math.sin(headingRad - halfFov)) / metersPerDeg;
          const dLat2 = (fovRange * Math.cos(headingRad + halfFov)) / 111320;
          const dLng2 = (fovRange * Math.sin(headingRad + halfFov)) / metersPerDeg;

          const farLng1 = cam.lng + dLng1;
          const farLat1 = cam.lat + dLat1;
          const farLng2 = cam.lng + dLng2;
          const farLat2 = cam.lat + dLat2;

          // FOV 엔티티 생성 (바닥 삼각형 + 벽면 + 엣지 라인)
          const fovEntities: Cesium.Entity[] = [];

          const fovGround = v.entities.add({
            polygon: {
              hierarchy: Cesium.Cartesian3.fromDegreesArray([
                cam.lng, cam.lat, farLng1, farLat1, farLng2, farLat2,
              ]),
              material: color.withAlpha(0.1),
              height: 0,
            },
          } as any);
          fovEntities.push(fovGround);

          const wallLeft = v.entities.add({
            wall: {
              positions: Cesium.Cartesian3.fromDegreesArrayHeights([
                cam.lng, cam.lat, camHeight, farLng1, farLat1, 0,
              ]),
              material: color.withAlpha(0.08),
            },
          } as any);
          fovEntities.push(wallLeft);

          const wallRight = v.entities.add({
            wall: {
              positions: Cesium.Cartesian3.fromDegreesArrayHeights([
                cam.lng, cam.lat, camHeight, farLng2, farLat2, 0,
              ]),
              material: color.withAlpha(0.08),
            },
          } as any);
          fovEntities.push(wallRight);

          const wallFront = v.entities.add({
            wall: {
              positions: Cesium.Cartesian3.fromDegreesArrayHeights([
                farLng1, farLat1, 0, farLng2, farLat2, 0,
              ]),
              minimumHeights: [0, 0],
              maximumHeights: [camHeight * 0.3, camHeight * 0.3],
              material: color.withAlpha(0.12),
            },
          } as any);
          fovEntities.push(wallFront);

          const fovLines = v.entities.add({
            polyline: {
              positions: Cesium.Cartesian3.fromDegreesArrayHeights([
                farLng1, farLat1, 0, cam.lng, cam.lat, camHeight, farLng2, farLat2, 0,
              ]),
              width: 1.5,
              material: new Cesium.PolylineGlowMaterialProperty({
                glowPower: 0.3,
                color: color.withAlpha(0.6),
              }),
            },
          } as any);
          fovEntities.push(fovLines);

          // 각 FOV 엔티티에 카메라 ID 태그 (정리용)
          for (const e of fovEntities) (e as any)._cctvFovId = cam.id;
          cctvFovEntitiesRef.current.push(...fovEntities);
        }

        // ── 썸네일 프리뷰 (20km 이내) ──
        const currentThumbIds = new Set(
          cctvThumbnailEntitiesRef.current
            .filter((e: any) => e._cctvThumbId)
            .map((e: any) => e._cctvThumbId),
        );

        // 뷰포트 밖 썸네일 제거
        const keepThumbs: Cesium.Entity[] = [];
        for (const e of cctvThumbnailEntitiesRef.current) {
          if (!(e as any)._cctvThumbId || !visibleIds.has((e as any)._cctvThumbId)) {
            v.entities.remove(e);
          } else {
            keepThumbs.push(e);
          }
        }
        cctvThumbnailEntitiesRef.current = keepThumbs;

        if (needThumbnails) {
          for (const cam of visibleCams) {
            if (currentThumbIds.has(cam.id)) continue;
            const vidId = cam.embedUrl.split('/embed/')[1]?.split('?')[0];
            if (!vidId) continue;
            const thumbUrl = `https://img.youtube.com/vi/${vidId}/mqdefault.jpg`;
            const thumbEntity = v.entities.add({
              position: Cesium.Cartesian3.fromDegrees(cam.lng, cam.lat, 350),
              billboard: {
                image: thumbUrl,
                width: 160,
                height: 90,
                disableDepthTestDistance: Number.POSITIVE_INFINITY,
                scaleByDistance: new Cesium.NearFarScalar(500, 1.2, 2e4, 0.3),
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 2e4),
                pixelOffset: new Cesium.Cartesian2(0, -50),
              },
            });
            (thumbEntity as any)._cctvThumbId = cam.id;
            cctvThumbnailEntitiesRef.current.push(thumbEntity);
          }
        }
      };

      // 초기 LOD 업데이트
      updateCCTVLOD();

      // 카메라 이동 시 디바운스 LOD 업데이트 (200ms)
      let lodTimer: ReturnType<typeof setTimeout> | null = null;
      const onCameraChanged = () => {
        if (lodTimer) clearTimeout(lodTimer);
        lodTimer = setTimeout(updateCCTVLOD, 200);
      };
      viewer.camera.changed.addEventListener(onCameraChanged);
      // 카메라 changed 이벤트 감도 설정 (0.1 = 10% 이동 시 발생)
      viewer.camera.percentageChanged = 0.1;

      cctvCameraListenerRef.current = () => {
        viewer.camera.changed.removeEventListener(onCameraChanged);
        if (lodTimer) clearTimeout(lodTimer);
      };
    }

    // (2026-12-06 제거) 14 God Mode 감시 격자·'SCANNING' 노드, 15 Vehicle Detect 무작위 차량 점,
    // 16 'MIL AIRSPACE' 임의 반경 원 — 실제 데이터가 아닌 장식/가짜 표시라 삭제. 군용기는 'mil' 레이어(실데이터).

    // 11. 분쟁/군사 이벤트 오버레이
    if (activeOverlays.includes('conflicts')) {
      const severityColors: Record<string, string> = {
        critical: '#FF2222',
        high: '#FF8C00',
        medium: '#FFD700',
      };
      const typeIcons: Record<string, string> = {
        airstrike: '💥',
        ground_battle: '⚔',
        naval: '🚢',
        missile: '🚀',
        explosion: '💣',
        siege: '🏚',
      };
      // 타임라인 플레이백 시 해당 시간 범위 이벤트만 표시
      const events = (timelineMode === 'playback')
        ? getConflictEventsInTimeRange(
            timelineCurrentTime - 7 * 24 * 60 * 60 * 1000,
            timelineCurrentTime
          )
        : CONFLICT_EVENTS;

      for (const evt of events) {
        const color = Cesium.Color.fromCssColorString(severityColors[evt.severity] || '#FF8C00');
        const icon = typeIcons[evt.type] || '💥';

        // 폭발 포인트
        const point = viewer.entities.add({
          name: evt.title,
          position: Cesium.Cartesian3.fromDegrees(evt.lng, evt.lat, 0),
          point: {
            pixelSize: evt.severity === 'critical' ? 14 : evt.severity === 'high' ? 11 : 8,
            color: color.withAlpha(0.9),
            outlineColor: Cesium.Color.WHITE.withAlpha(0.8),
            outlineWidth: 2,
            scaleByDistance: new Cesium.NearFarScalar(1e5, 2.5, 2e7, 0.5),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
          label: {
            text: `${icon} ${evt.title}`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: color,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            outlineWidth: 2,
            outlineColor: Cesium.Color.BLACK,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -14),
            scaleByDistance: new Cesium.NearFarScalar(5e5, 1, 8e6, 0.9),
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 6e6),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
        (point as any)._overlayType = 'conflict_event';
        (point as any)._overlayData = evt;
        overlayEntitiesRef.current.push(point);
      }
    }

    // requestRenderMode에서 오버레이 변경 후 화면 갱신 보장
    viewer.scene.requestRender();
  }, [activeOverlays, windyCamsVersion, timelineMode, timelineCurrentTime, cctvLandmarkOnly, cctvKinds]);

  // Subscribe to Windy cam updates to re-trigger overlay rendering
  useEffect(() => {
    if (!activeOverlays.includes('cctv')) return;
    const unsub = subscribeAllCCTVs(() => setWindyCamsVersion((v) => v + 1));
    return unsub;
  }, [activeOverlays]);

  // ADS-B 군용기 — 30초 자동 갱신 + 이전 위치 트레일
  const adsbTrailRef = useRef<Map<string, Cesium.Cartesian3[]>>(new Map());
  const adsbTrailEntitiesRef = useRef<Cesium.Entity[]>([]);

  // 군용기 — 'mil' 레이어(신규) 또는 예전 'adsb' 오버레이. 데이터는 서버 feed(api/feeds/mil, adsb.fi 우선)
  const milActive = activeLayers.includes('mil') || activeOverlays.includes('adsb');
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    // 4D Playback 모드에서는 playback effect가 렌더링 담당
    if (timelineMode === 'playback') {
      if (adsbPrimitiveRef.current) {
        viewer.scene.primitives.remove(adsbPrimitiveRef.current);
        adsbPrimitiveRef.current = null;
      }
      if (adsbLabelCollRef.current) {
        viewer.scene.primitives.remove(adsbLabelCollRef.current);
        adsbLabelCollRef.current = null;
      }
      for (const e of adsbTrailEntitiesRef.current) viewer.entities.remove(e);
      adsbTrailEntitiesRef.current = [];
      setDataCounts('adsb', 0);
      return;
    }

    if (!milActive) {
      // ADS-B 비활성 시 정리
      if (adsbPrimitiveRef.current) {
        viewer.scene.primitives.remove(adsbPrimitiveRef.current);
        adsbPrimitiveRef.current = null;
      }
      if (adsbLabelCollRef.current) {
        viewer.scene.primitives.remove(adsbLabelCollRef.current);
        adsbLabelCollRef.current = null;
      }
      for (const e of adsbTrailEntitiesRef.current) {
        viewer.entities.remove(e);
      }
      adsbTrailEntitiesRef.current = [];
      adsbTrailRef.current.clear();
      setDataCounts('adsb', 0);
      setDataCounts('mil', 0);
      return;
    }

    let cancelled = false;

    async function updateAdsb() {
      const aircraft = await fetchMilAircraft();
      if (cancelled || !viewerRef.current || viewerRef.current.isDestroyed()) return;
      const v = viewerRef.current;

      // 이전 primitive + billboard 매핑 정리
      if (adsbPrimitiveRef.current) {
        for (let i = 0; i < adsbPrimitiveRef.current.length; i++) {
          billboardDataMap.current.delete(adsbPrimitiveRef.current.get(i));
        }
        viewer.scene.primitives.remove(adsbPrimitiveRef.current);
      }
      if (adsbLabelCollRef.current) {
        viewer.scene.primitives.remove(adsbLabelCollRef.current);
      }
      // 이전 트레일 엔티티 정리
      for (const e of adsbTrailEntitiesRef.current) {
        v.entities.remove(e);
      }
      adsbTrailEntitiesRef.current = [];

      const adsbBillboards = new Cesium.BillboardCollection({ scene: v.scene });
      const adsbLabels = new Cesium.LabelCollection({ scene: v.scene });

      for (const ac of aircraft) {
        if (outsideRegion(regionFocusRef.current, ac.lat, ac.lng)) continue;
        const altMeters = ac.altitude * 0.3048;
        const pos = Cesium.Cartesian3.fromDegrees(ac.lng, ac.lat, altMeters);

        const bb = adsbBillboards.add({
          position: pos,
          image: AIRPLANE_SVG,
          width: 24,
          height: 24,
          color: MIL_COLOR,
          rotation: -Cesium.Math.toRadians(ac.heading),
          alignedAxis: Cesium.Cartesian3.UNIT_Z,
          scaleByDistance: new Cesium.NearFarScalar(1e5, 1.5, 1e7, 0.4),
        });
        billboardDataMap.current.set(bb, { type: 'adsb', data: ac });

        adsbLabels.add({
          position: pos,
          // 위성 사진 위에서 읽히게 한 줄로(호출부호 · 기종), 고도는 클릭 상세에
          text: `${ac.callsign || ac.hex}${ac.type ? ` · ${ac.type}` : ''}`,
          font: '600 14px Pretendard, system-ui, sans-serif',
          fillColor: MIL_COLOR,
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 4,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          pixelOffset: new Cesium.Cartesian2(15, 0),
          horizontalOrigin: Cesium.HorizontalOrigin.LEFT,
          scaleByDistance: new Cesium.NearFarScalar(1e5, 1.0, 5e6, 0.9),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 5e6),
        });

        // 트레일 기록 (최대 20포인트 = ~10분분)
        const key = ac.callsign || ac.hex;
        if (!adsbTrailRef.current.has(key)) {
          adsbTrailRef.current.set(key, []);
        }
        const trail = adsbTrailRef.current.get(key)!;
        trail.push(pos);
        if (trail.length > 20) trail.shift();

        // 트레일 폴리라인 렌더링 (2포인트 이상)
        if (trail.length >= 2) {
          const trailEntity = v.entities.add({
            polyline: {
              positions: [...trail],
              width: 2,
              material: new Cesium.PolylineGlowMaterialProperty({
                glowPower: 0.2,
                color: Cesium.Color.RED.withAlpha(0.4),
              }),
            },
          });
          adsbTrailEntitiesRef.current.push(trailEntity);
        }
      }

      v.scene.primitives.add(adsbBillboards);
      v.scene.primitives.add(adsbLabels);
      adsbPrimitiveRef.current = adsbBillboards;
      adsbLabelCollRef.current = adsbLabels;
      setDataCounts('adsb', aircraft.length);
      setDataCounts('mil', aircraft.length);
      setLastUpdated('mil', getFeedMeta('mil').updatedAt ?? Date.now());
      v.scene.requestRender();

      // Record ALL ADSB positions for 4D playback
      const now = Date.now();
      const posRecords: PositionRecord[] = [];
      const activeTrajs = useTrajectoryStore.getState().activeTrajectories;
      for (const a of aircraft) {
        const eid = `adsb-${a.hex}`;
        trajectoryEntityMapRef.current.set(eid, {
          lat: a.lat, lng: a.lng, altitude: (a.altitude || 0) * 0.3048,
          heading: a.heading || 0, speed: (a.speed || 0) * 0.514444, entityType: 'adsb',
        });
        posRecords.push({ entityId: eid, entityType: 'adsb', lat: a.lat, lng: a.lng, altitude: (a.altitude || 0) * 0.3048, heading: a.heading || 0, speed: (a.speed || 0) * 0.514444, timestamp: now });
      }
      if (posRecords.length) {
        trajectoryDB.addPositions(posRecords);
        for (const r of posRecords) {
          if (activeTrajs.includes(r.entityId) && behavioralProfiler.loadProfile(r.entityId)) {
            behavioralProfiler.refreshProfile(r.entityId);
          }
        }
      }
    }

    // 초기 로드 + 60초마다 갱신 (서버 원천 2분 주기)
    updateAdsb();
    const interval = setInterval(updateAdsb, 60_000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [milActive, setDataCounts, setLastUpdated, timelineMode, regionFocus]);

  // ── Weather 오버레이 — 주요 도시 현재 기상 (10분 갱신) ──
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    if (!activeOverlays.includes('weather')) {
      if (weatherBillboardRef.current) {
        viewer.scene.primitives.remove(weatherBillboardRef.current);
        weatherBillboardRef.current = null;
      }
      if (weatherLabelRef.current) {
        viewer.scene.primitives.remove(weatherLabelRef.current);
        weatherLabelRef.current = null;
      }
      setDataCounts('weather', 0);
      return;
    }

    let cancelled = false;

    async function updateWeather() {
      const data = await fetchWeather();
      if (cancelled || !viewerRef.current || viewerRef.current.isDestroyed()) return;
      const v = viewerRef.current;

      if (weatherBillboardRef.current) {
        v.scene.primitives.remove(weatherBillboardRef.current);
      }
      if (weatherLabelRef.current) {
        v.scene.primitives.remove(weatherLabelRef.current);
      }

      const labels = new Cesium.LabelCollection({ scene: v.scene });

      for (const w of data) {
        const icon = weatherCodeToIcon(w.weatherCode);
        const tempColor = w.temperature > 30 ? '#FF4444'
          : w.temperature > 20 ? '#FFD700'
          : w.temperature > 10 ? '#00FF88'
          : w.temperature > 0 ? '#00BFFF'
          : '#87CEEB';

        labels.add({
          position: Cesium.Cartesian3.fromDegrees(w.lng, w.lat, 50000),
          text: `${icon} ${w.temperature.toFixed(0)}°C\n${w.city}`,
          font: '600 14px Pretendard, system-ui, sans-serif',
          fillColor: Cesium.Color.fromCssColorString(tempColor),
          outlineColor: Cesium.Color.BLACK,
          outlineWidth: 3,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: Cesium.VerticalOrigin.CENTER,
          scaleByDistance: new Cesium.NearFarScalar(5e5, 1.2, 2e7, 0.9),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
      }

      v.scene.primitives.add(labels);
      weatherLabelRef.current = labels;
      setDataCounts('weather', data.length);
      setLastUpdated('weather', Date.now());
    }

    updateWeather();
    const interval = setInterval(updateWeather, 600000); // 10분

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [activeOverlays, setDataCounts, setLastUpdated]);

  // ── Typhoon 오버레이 — 현재 위치 + 예측 경로 ──
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    if (!activeOverlays.includes('typhoon')) {
      if (typhoonBillboardRef.current) {
        viewer.scene.primitives.remove(typhoonBillboardRef.current);
        typhoonBillboardRef.current = null;
      }
      for (const e of typhoonEntitiesRef.current) {
        viewer.entities.remove(e);
      }
      typhoonEntitiesRef.current = [];
      setDataCounts('typhoon', 0);
      return;
    }

    let cancelled = false;

    (async () => {
      const typhoons = await fetchTyphoons();
      if (cancelled || !viewerRef.current || viewerRef.current.isDestroyed()) return;
      const v = viewerRef.current;

      // 정리
      if (typhoonBillboardRef.current) {
        v.scene.primitives.remove(typhoonBillboardRef.current);
      }
      for (const e of typhoonEntitiesRef.current) {
        v.entities.remove(e);
      }
      typhoonEntitiesRef.current = [];

      const billboards = new Cesium.BillboardCollection({ scene: v.scene });

      for (const t of typhoons) {
        // 카테고리별 색상
        const catColor = t.category >= 4 ? '#FF0000'
          : t.category >= 3 ? '#FF4500'
          : t.category >= 2 ? '#FFA500'
          : '#FFD700';
        const color = Cesium.Color.fromCssColorString(catColor);

        // 현재 위치 — 펄스 포인트
        const pos = Cesium.Cartesian3.fromDegrees(t.lng, t.lat, 10000);
        const entity = v.entities.add({
          name: t.name,
          position: pos,
          point: {
            pixelSize: 14,
            color: color.withAlpha(0.65),
            outlineColor: Cesium.Color.WHITE.withAlpha(0.8),
            outlineWidth: 2,
          },
          label: {
            text: `🌀 ${t.name}\nCAT${t.category} ${t.windSpeed}kn\n${t.pressure}hPa`,
            font: '600 14px Pretendard, system-ui, sans-serif',
            fillColor: color,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 3,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
            pixelOffset: new Cesium.Cartesian2(0, -20),
            scaleByDistance: new Cesium.NearFarScalar(5e5, 1.2, 2e7, 0.9),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        });
        typhoonEntitiesRef.current.push(entity);

        // 예측 경로 Polyline
        if (t.forecastPath.length > 1) {
          const pathPositions = t.forecastPath.map((p) =>
            Cesium.Cartesian3.fromDegrees(p.lng, p.lat, 5000)
          );
          const pathEntity = v.entities.add({
            polyline: {
              positions: pathPositions,
              width: 3,
              material: new Cesium.PolylineDashMaterialProperty({
                color: color.withAlpha(0.7),
                dashLength: 16,
              }),
              clampToGround: false,
            },
          });
          typhoonEntitiesRef.current.push(pathEntity);

          // 경로 끝점 (예측 도착점)
          const lastPt = t.forecastPath[t.forecastPath.length - 1];
          const endEntity = v.entities.add({
            position: Cesium.Cartesian3.fromDegrees(lastPt.lng, lastPt.lat, 5000),
            point: {
              pixelSize: 6,
              color: color.withAlpha(0.5),
              outlineColor: Cesium.Color.WHITE.withAlpha(0.3),
              outlineWidth: 1,
            },
          });
          typhoonEntitiesRef.current.push(endEntity);
        }
      }

      v.scene.primitives.add(billboards);
      typhoonBillboardRef.current = billboards;
      setDataCounts('typhoon', typhoons.length);
      setLastUpdated('typhoon', Date.now());
    })();

    return () => { cancelled = true; };
  }, [activeOverlays, setDataCounts, setLastUpdated]);

  // ── Volcano 오버레이 — 활화산/휴화산 마커 ──
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    if (!activeOverlays.includes('volcano')) {
      for (const e of volcanoEntitiesRef.current) {
        viewer.entities.remove(e);
      }
      volcanoEntitiesRef.current = [];
      setDataCounts('volcano', 0);
      return;
    }

    // 이전 정리
    for (const e of volcanoEntitiesRef.current) {
      viewer.entities.remove(e);
    }
    volcanoEntitiesRef.current = [];

    const volcanoes = fetchVolcanoes();
    for (const vol of volcanoes) {
      const color = vol.status === 'active'
        ? Cesium.Color.RED.withAlpha(0.9)
        : Cesium.Color.ORANGE.withAlpha(0.7);

      const entity = viewer.entities.add({
        name: vol.name,
        position: Cesium.Cartesian3.fromDegrees(vol.lng, vol.lat, vol.elevation),
        point: {
          pixelSize: vol.status === 'active' ? 10 : 7,
          color,
          outlineColor: Cesium.Color.WHITE.withAlpha(0.6),
          outlineWidth: 1,
          scaleByDistance: new Cesium.NearFarScalar(1e5, 2, 1e7, 0.5),
        },
        label: {
          text: `🌋 ${vol.name} (${vol.elevation}m)\n${vol.status.toUpperCase()} | Last: ${vol.lastEruption}`,
          font: '600 14px Pretendard, system-ui, sans-serif',
          fillColor: color,
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          outlineWidth: 2,
          outlineColor: Cesium.Color.BLACK,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          pixelOffset: new Cesium.Cartesian2(0, -14),
          scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 3e6, 0),
          show: false,
        },
      });
      volcanoEntitiesRef.current.push(entity);
    }
    setDataCounts('volcano', volcanoes.length);
    setLastUpdated('volcano', Date.now());
  }, [activeOverlays, setDataCounts, setLastUpdated]);

  // ── Wildfire 오버레이 — 열점 PointPrimitiveCollection ──
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    if (!activeOverlays.includes('wildfire')) {
      if (wildfirePointsRef.current) {
        viewer.scene.primitives.remove(wildfirePointsRef.current);
        wildfirePointsRef.current = null;
      }
      setDataCounts('wildfire', 0);
      return;
    }

    let cancelled = false;

    (async () => {
      const fires = await fetchWildfires();
      if (cancelled || !viewerRef.current || viewerRef.current.isDestroyed()) return;
      const v = viewerRef.current;

      if (wildfirePointsRef.current) {
        v.scene.primitives.remove(wildfirePointsRef.current);
      }

      const points = new Cesium.PointPrimitiveCollection();
      for (const f of fires) {
        // brightness → 색상/크기 매핑
        const intensity = Math.min(1, (f.brightness - 250) / 200);
        const r = 1.0;
        const g = 0.3 + (1 - intensity) * 0.4; // 밝을수록 빨강, 약하면 주황
        const size = 4 + intensity * 6;

        points.add({
          position: Cesium.Cartesian3.fromDegrees(f.lng, f.lat, 1000),
          pixelSize: size,
          color: new Cesium.Color(r, g, 0.0, 0.85),
          outlineColor: Cesium.Color.fromCssColorString('#FF4500').withAlpha(0.4),
          outlineWidth: 1,
          scaleByDistance: new Cesium.NearFarScalar(1e5, 2.0, 1e7, 0.5),
        });
      }

      v.scene.primitives.add(points);
      wildfirePointsRef.current = points;
      setDataCounts('wildfire', fires.length);
      setLastUpdated('wildfire', Date.now());
    })();

    return () => { cancelled = true; };
  }, [activeOverlays, setDataCounts, setLastUpdated]);

  // ── OSINT 뉴스 레이어 — Entity (개수 적으므로 Entity OK) ──
  const OSINT_CATEGORY_COLORS: Record<string, string> = {
    conflict: '#FF4444', military: '#FF6600', disaster: '#FF8C00',
    politics: '#9966FF', economy: '#33CC33', health: '#00CCCC',
    environment: '#66BB6A', general: '#AAAAAA',
  };

  const renderOsintEntities = useCallback((viewer: Cesium.Viewer, news: OsintData[]) => {
    clearEntities(osintEntitiesRef.current, viewer);
    for (const item of news) {
      const color = Cesium.Color.fromCssColorString(OSINT_CATEGORY_COLORS[item.category] ?? '#AAAAAA');
      const timeStr = new Date(item.time).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
      const safeUrl = sanitizeUrl(item.url);
      const desc = `<b>${escapeHtml(item.title)}</b><br/>` +
        `Source: ${escapeHtml(item.source)} | ${escapeHtml(item.category.toUpperCase())}<br/>` +
        `Location: ${escapeHtml(item.locationName)}<br/>` +
        `Time: ${timeStr}<br/>` +
        (item.tone !== undefined ? `Tone: ${item.tone.toFixed(1)}<br/>` : '') +
        (safeUrl ? `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer">Read more →</a>` : '');
      const labelText = item.category === 'conflict' ? '⚔' : item.category === 'disaster' ? '⚠' : '📰';
      const entity = viewer.entities.add({
        name: `📰 ${item.title}`,
        position: Cesium.Cartesian3.fromDegrees(item.lng, item.lat, 0),
        point: {
          pixelSize: item.severity === 'crisis' ? 12 : item.severity === 'disaster' ? 10 : 7,
          color,
          outlineColor: Cesium.Color.WHITE.withAlpha(0.6),
          outlineWidth: 1,
        },
        label: {
          text: labelText,
          font: '600 15px Pretendard, system-ui, sans-serif',
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          pixelOffset: new Cesium.Cartesian2(0, -8),
          scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 1e7, 0.9),
          show: false,
        },
        description: desc,
      });
      osintEntitiesRef.current.push(entity);
    }
    setDataCounts('osint', news.length);
    setLastUpdated('osint', Date.now());
  }, [clearEntities, setDataCounts, setLastUpdated]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    if (!activeLayers.includes('osint')) {
      clearEntities(osintEntitiesRef.current, viewer);
      setDataCounts('osint', 0);
      return;
    }

    let cancelled = false;
    (async () => {
      const news = await fetchOsint();
      if (cancelled || !viewerRef.current) return;
      renderOsintEntities(viewerRef.current, news);
    })();

    // 15분마다 갱신 (캐시 TTL과 동기)
    const interval = setInterval(async () => {
      if (!viewerRef.current || !activeLayers.includes('osint')) return;
      const news = await fetchOsint();
      if (!viewerRef.current) return;
      renderOsintEntities(viewerRef.current, news);
    }, 900_000);

    return () => { cancelled = true; clearInterval(interval); };
  }, [activeLayers, clearEntities, setDataCounts, setLastUpdated, renderOsintEntities]);

  // ── News Cluster Timelapse ──
  const clusterSelectedId = useNewsClusterStore((s) => s.selectedClusterId);
  const clusterCurrentTime = useNewsClusterStore((s) => s.currentTime);
  const allClusters = useNewsClusterStore((s) => s.clusters);

  const CLUSTER_CATEGORY_COLORS: Record<string, string> = {
    conflict: '#FF4444', military: '#FF6600', disaster: '#FF8C00',
    politics: '#9966FF', economy: '#33CC33', health: '#00CCCC',
    environment: '#66BB6A', general: '#AAAAAA',
  };

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    // Clear previous arc/marker entities
    clearEntities(clusterArcEntitiesRef.current, viewer);
    clearEntities(clusterMarkerEntitiesRef.current, viewer);

    if (!clusterSelectedId) return;

    const cluster = allClusters.find((c) => c.id === clusterSelectedId);
    if (!cluster) return;

    const { visibleEvents, visibleArcs } = getVisibleClusterState(cluster, clusterCurrentTime);
    const colorHex = CLUSTER_CATEGORY_COLORS[cluster.category] ?? '#AAAAAA';
    const color = Cesium.Color.fromCssColorString(colorHex);

    // Draw glowing arcs
    for (const arc of visibleArcs) {
      // Midpoint elevated for arc effect
      const midLat = (arc.fromLat + arc.toLat) / 2;
      const midLng = (arc.fromLng + arc.toLng) / 2;
      const dist = Math.sqrt(
        Math.pow(arc.toLat - arc.fromLat, 2) + Math.pow(arc.toLng - arc.fromLng, 2)
      );
      const arcHeight = Math.min(dist * 80000, 1200000); // max 1200km height

      const positions = [
        Cesium.Cartesian3.fromDegrees(arc.fromLng, arc.fromLat, 0),
        Cesium.Cartesian3.fromDegrees(midLng, midLat, arcHeight),
        Cesium.Cartesian3.fromDegrees(arc.toLng, arc.toLat, 0),
      ];

      const arcEntity = viewer.entities.add({
        polyline: {
          positions,
          width: 2,
          material: new Cesium.PolylineGlowMaterialProperty({
            glowPower: 0.25,
            color: color.withAlpha(0.7),
          }),
          arcType: Cesium.ArcType.NONE,
        },
      });
      clusterArcEntitiesRef.current.push(arcEntity);
    }

    // Draw event markers
    for (const ev of visibleEvents) {
      const isOrigin = ev.id === cluster.events[0].id;
      const markerEntity = viewer.entities.add({
        position: Cesium.Cartesian3.fromDegrees(ev.lng, ev.lat, 0),
        point: {
          pixelSize: isOrigin ? 10 : 7,
          color: isOrigin ? Cesium.Color.WHITE : color.withAlpha(0.9),
          outlineColor: color,
          outlineWidth: isOrigin ? 2 : 1,
        },
        label: {
          text: isOrigin ? '★' : '•',
          font: '600 14px Pretendard, system-ui, sans-serif',
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          pixelOffset: new Cesium.Cartesian2(0, -10),
          scaleByDistance: new Cesium.NearFarScalar(1e5, 1, 8e6, 0.9),
          show: true,
          fillColor: color,
        },
      });
      clusterMarkerEntitiesRef.current.push(markerEntity);
    }
  }, [clusterSelectedId, clusterCurrentTime, allClusters, clearEntities]);

  // ── Heatmap Layer ──
  const heatmapPrimitivesRef = useRef<Cesium.GroundPrimitive[]>([]);
  const heatmapPrecisionRef = useRef<number>(0);
  const activeHeatmaps = useAppStore((s) => s.activeHeatmaps);
  const heatmapParams = useAppStore((s) => s.heatmapParams);
  const anomalyHaloEnabled = useAppStore((s) => s.anomalyHaloEnabled);
  const haloDetectorRef = useRef(new AnomalyHaloDetector());
  const haloPrimitiveRef = useRef<Cesium.GroundPrimitive | null>(null);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;

    // 기존 히트맵 제거
    for (const prim of heatmapPrimitivesRef.current) {
      try { viewer.scene.primitives.remove(prim); } catch { /* already removed */ }
    }
    heatmapPrimitivesRef.current = [];

    if (activeHeatmaps.length === 0) return;

    let cancelled = false;
    let cameraListener: (() => void) | null = null;

    const buildHeatmaps = async () => {
      if (cancelled) return;
      const v = viewerRef.current;
      if (!v || v.isDestroyed()) return;

      const alt = v.camera.positionCartographic.height;
      const newPrecision = precisionForAltitude(alt);

      // precision이 바뀌지 않았고 이미 렌더링된 상태면 스킵
      if (newPrecision === heatmapPrecisionRef.current && heatmapPrimitivesRef.current.length > 0) return;
      heatmapPrecisionRef.current = newPrecision;

      // 기존 제거
      for (const prim of heatmapPrimitivesRef.current) {
        try { v.scene.primitives.remove(prim); } catch { /* ok */ }
      }
      heatmapPrimitivesRef.current = [];

      const layerFetchers: Record<string, () => Promise<HeatmapPoint[]>> = {
        flights: async () => {
          const data = await fetchFlights();
          return data.filter((f) => !f.onGround).map((f) => ({ lat: f.lat, lng: f.lng }));
        },
        ships: async () => {
          // 선박은 화면 영역 폴링 결과를 재사용 (전 세계 수만 척을 10초마다 다시 받지 않도록)
          const data = getLastShips();
          return data.map((s) => ({ lat: s.lat, lng: s.lng }));
        },
        earthquakes: async () => {
          const data = await fetchEarthquakes();
          return data.map((q) => ({ lat: q.lat, lng: q.lng, weight: q.magnitude }));
        },
      };

      for (const layerId of activeHeatmaps) {
        if (cancelled) return;
        const fetcher = layerFetchers[layerId];
        if (!fetcher) continue;

        try {
          const points = await fetcher();
          // halo 통계 업데이트 (이상치 탐지용)
          const cells = aggregatePoints(points, newPrecision);
          haloDetectorRef.current.update(layerId, cells, newPrecision);
          const prim = createHeatmapPrimitive(points, alt, {
            opacity: heatmapParams.opacity,
            intensity: heatmapParams.intensity,
            palette: heatmapParams.palette as 'thermal' | 'viridis' | 'plasma',
          });
          if (prim && !cancelled && v && !v.isDestroyed()) {
            v.scene.primitives.add(prim);
            heatmapPrimitivesRef.current.push(prim);
          }
        } catch {
          // fetch 실패 무시
        }
      }
    };

    // 초기 빌드
    buildHeatmaps();

    // 카메라 이동 시 precision 변경 감지 → 리빌드 (debounce 800ms)
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const onCameraChange = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (!cancelled) {
          const v = viewerRef.current;
          if (v && !v.isDestroyed()) {
            const alt = v.camera.positionCartographic.height;
            const newP = precisionForAltitude(alt);
            if (newP !== heatmapPrecisionRef.current) {
              buildHeatmaps();
            }
          }
        }
      }, 800);
    };

    if (viewer.camera) {
      viewer.camera.changed.addEventListener(onCameraChange);
      cameraListener = () => viewer.camera.changed.removeEventListener(onCameraChange);
    }

    // 10초마다 데이터 갱신
    const interval = setInterval(() => {
      heatmapPrecisionRef.current = 0; // force rebuild
      buildHeatmaps();
    }, 10000);

    return () => {
      cancelled = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      if (cameraListener) cameraListener();
      clearInterval(interval);
      const v = viewerRef.current;
      if (v && !v.isDestroyed()) {
        for (const prim of heatmapPrimitivesRef.current) {
          try { v.scene.primitives.remove(prim); } catch { /* ok */ }
        }
      }
      heatmapPrimitivesRef.current = [];
    };
  }, [activeHeatmaps, heatmapParams]);

  // ── Anomaly Halo 렌더링 ──
  useEffect(() => {
    const removeHalo = () => {
      const v = viewerRef.current;
      if (v && !v.isDestroyed() && haloPrimitiveRef.current) {
        try { v.scene.primitives.remove(haloPrimitiveRef.current); } catch { /* ok */ }
        haloPrimitiveRef.current = null;
      }
    };

    if (!anomalyHaloEnabled || activeHeatmaps.length === 0) {
      removeHalo();
      return;
    }

    const buildHalo = () => {
      const v = viewerRef.current;
      if (!v || v.isDestroyed()) return;

      // sin 기반 맥동 (주기 2.5초)
      const pulseFactor = (Math.sin(Date.now() / 1250) + 1) / 2;

      const allCells = activeHeatmaps.flatMap((layerId) =>
        haloDetectorRef.current.getHaloCells(layerId),
      );

      const alt = v.camera.positionCartographic.height;
      const newPrim = allCells.length > 0
        ? createHaloPrimitive(allCells, alt, pulseFactor)
        : null;

      removeHalo();
      if (newPrim) {
        v.scene.primitives.add(newPrim);
        haloPrimitiveRef.current = newPrim;
      }
    };

    // 400ms마다 재빌드 — 맥동 주기와 맞춤
    const interval = setInterval(buildHalo, 400);
    buildHalo();

    return () => {
      clearInterval(interval);
      removeHalo();
    };
  }, [anomalyHaloEnabled, activeHeatmaps]);

  // ── Correlation Engine 연동 ──
  const correlationEngine = useCorrelationStore((s) => s.engine);

  // 엔진 자동 시작/정지
  useEffect(() => {
    // 공개판(CCTV 만)은 지진·항공기 등 서버 피드가 없다 — 엔진을 켜면 그 피드를 전부 부른다
    if (PUBLIC) return;
    const startEngine = useCorrelationStore.getState().startEngine;
    const stopEngine = useCorrelationStore.getState().stopEngine;
    startEngine();
    return () => { stopEngine(); };
  }, []);

  // 레이어 데이터 갱신 시 SpatialIndex 업데이트
  useEffect(() => {
    if (!correlationEngine) return;

    const buildEntities = async () => {
      try {
        // 지진 데이터
        const quakes = await fetchEarthquakes();
        const quakeEntities: SpatialEntity[] = quakes.map((q) => ({
          id: `eq-${q.id}`,
          layer: 'earthquakes',
          lat: q.lat,
          lng: q.lng,
          data: { magnitude: q.magnitude, place: q.place, depth: q.depth, time: q.time },
        }));
        correlationEngine.updateLayer('earthquakes', quakeEntities);

        // 선박 데이터 — 마지막 화면 영역 폴링 결과 재사용
        const ships = getLastShips();
        const shipEntities: SpatialEntity[] = ships.map((s) => ({
          id: `ship-${s.mmsi}`,
          layer: 'ships',
          lat: s.lat,
          lng: s.lng,
          data: { name: s.name, mmsi: s.mmsi, shipType: s.shipType, speed: s.speed, heading: s.heading },
        }));
        correlationEngine.updateLayer('ships', shipEntities);

        // 항공기 데이터
        const flights = await fetchFlights();
        const flightEntities: SpatialEntity[] = flights.filter((f) => !f.onGround).map((f) => ({
          id: `flight-${f.icao24 || f.callsign}`,
          layer: 'flights',
          lat: f.lat,
          lng: f.lng,
          data: { callsign: f.callsign, altitude: f.altitude, velocity: f.velocity, heading: f.heading },
        }));
        correlationEngine.updateLayer('flights', flightEntities);

        // 군용기 데이터
        const aircraft = await fetchMilAircraft();
        const adsbEntities: SpatialEntity[] = aircraft.map((ac) => ({
          id: `adsb-${ac.hex}`,
          layer: 'adsb',
          lat: ac.lat,
          lng: ac.lng,
          data: { callsign: ac.callsign, type: ac.type, altitude: ac.altitude, hex: ac.hex, heading: ac.heading },
        }));
        correlationEngine.updateLayer('adsb', adsbEntities);
      } catch {
        // 데이터 fetch 실패 시 무시 (다음 주기에 재시도)
      }

      // CCTV 데이터
      const cctvs = fetchCCTVs();
      const cctvEntities: SpatialEntity[] = cctvs.map((c) => ({
        id: `cctv-${c.id}`,
        layer: 'cctvs',
        lat: c.lat,
        lng: c.lng,
        data: { name: c.name, city: c.city, type: c.type },
      }));
      correlationEngine.updateLayer('cctvs', cctvEntities);

      // 화산 데이터
      const volcanoes = fetchVolcanoes();
      const volcanoEntities: SpatialEntity[] = volcanoes.map((v) => ({
        id: `vol-${v.name}`,
        layer: 'volcanoes',
        lat: v.lat,
        lng: v.lng,
        data: { name: v.name, country: v.country, elevation: v.elevation, status: v.status, lastEruption: v.lastEruption },
      }));
      correlationEngine.updateLayer('volcanoes', volcanoEntities);

      // 산불 데이터
      try {
        const fires = await fetchWildfires();
        const wildfireEntities: SpatialEntity[] = fires.map((f, i) => ({
          id: `fire-${i}-${f.lat}-${f.lng}`,
          layer: 'wildfires',
          lat: f.lat,
          lng: f.lng,
          data: { brightness: f.brightness, confidence: f.confidence, satellite: f.satellite },
        }));
        correlationEngine.updateLayer('wildfires', wildfireEntities);
      } catch {
        // 산불 데이터 fetch 실패 시 무시
      }

      // OSINT 뉴스 데이터
      try {
        const news = await fetchOsint();
        const osintEntities: SpatialEntity[] = news.map((n) => ({
          id: `osint-${n.id}`,
          layer: 'osint',
          lat: n.lat,
          lng: n.lng,
          data: { title: n.title, category: n.category, source: n.source, severity: n.severity, tone: n.tone, time: n.time },
        }));
        correlationEngine.updateLayer('osint', osintEntities);
      } catch {
        // OSINT 데이터 fetch 실패 시 무시
      }

      // 위성 데이터 (SpatialIndex 등록 — AreaBriefing에서 SATELLITES OVERHEAD 표시용)
      try {
        const sats = await fetchSatellites();
        const satEntities: SpatialEntity[] = sats.map((s) => ({
          id: `sat-${s.noradId}`,
          layer: 'satellites',
          lat: s.lat,
          lng: s.lng,
          data: { name: s.name, noradId: s.noradId, alt: s.alt },
        }));
        correlationEngine.updateLayer('satellites', satEntities);
      } catch {
        // 위성 데이터 fetch 실패 시 무시
      }
    };

    // 초기 로드 + 15초마다 갱신
    buildEntities();
    const interval = setInterval(buildEntities, 15000);
    return () => clearInterval(interval);
  }, [correlationEngine]);

  // ── Trajectory rendering & periodic cleanup ──
  const activeTrajectories = useTrajectoryStore((s) => s.activeTrajectories);
  const showPrediction = useTrajectoryStore((s) => s.showPrediction);
  const predictionMinutes = useTrajectoryStore((s) => s.predictionMinutes);
  const historyMinutes = useTrajectoryStore((s) => s.historyMinutes);

  useEffect(() => {
    const renderer = trajectoryRendererRef.current;
    if (!renderer) return;

    renderer.update(
      activeTrajectories,
      showPrediction,
      predictionMinutes,
      historyMinutes,
      trajectoryEntityMapRef.current,
    );
  }, [activeTrajectories, showPrediction, predictionMinutes, historyMinutes]);

  // Refresh trajectory render every 15 seconds while trajectories are active
  useEffect(() => {
    if (activeTrajectories.length === 0) return;
    const interval = setInterval(() => {
      trajectoryRendererRef.current?.update(
        useTrajectoryStore.getState().activeTrajectories,
        useTrajectoryStore.getState().showPrediction,
        useTrajectoryStore.getState().predictionMinutes,
        useTrajectoryStore.getState().historyMinutes,
        trajectoryEntityMapRef.current,
      );
    }, 15000);
    return () => clearInterval(interval);
  }, [activeTrajectories.length > 0]);

  // Periodic cleanup of old position records (every 5 minutes)
  useEffect(() => {
    const interval = setInterval(() => { trajectoryDB.cleanup(); }, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // ── Dark Vessel Visualization ──
  const darkGaps = useDarkVesselStore((s) => s.darkGaps);
  const darkVesselEnabled = useDarkVesselStore((s) => s.enabled);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;

    // Remove previous dark gap entities
    for (const e of darkGapEntitiesRef.current) {
      try { viewer.entities.remove(e); } catch { /* already removed */ }
    }
    darkGapEntitiesRef.current = [];

    if (!darkVesselEnabled || darkGaps.length === 0) return;

    for (const gap of darkGaps) {
      // Warning icon at last known position
      const warningEntity = viewer.entities.add({
        name: `Dark Vessel: ${gap.shipName}`,
        position: Cesium.Cartesian3.fromDegrees(gap.lastKnownLng, gap.lastKnownLat, 0),
        point: {
          pixelSize: 8,
          color: Cesium.Color.fromCssColorString('#FF4444').withAlpha(0.9),
          outlineColor: Cesium.Color.fromCssColorString('#FF0000'),
          outlineWidth: 2,
          scaleByDistance: new Cesium.NearFarScalar(5e4, 2.0, 5e6, 0.6),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: `⚠ ${gap.shipName}`,
          font: '600 14px Pretendard, system-ui, sans-serif',
          fillColor: Cesium.Color.fromCssColorString('#FF6666'),
          style: Cesium.LabelStyle.FILL_AND_OUTLINE,
          outlineWidth: 2,
          outlineColor: Cesium.Color.BLACK,
          verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
          pixelOffset: new Cesium.Cartesian2(0, -12),
          scaleByDistance: new Cesium.NearFarScalar(5e4, 1, 3e6, 0.9),
          distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 3e6),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
      darkGapEntitiesRef.current.push(warningEntity);

      // Dashed polyline between last known and resume position
      if (gap.resumeLat !== null && gap.resumeLng !== null) {
        const lineEntity = viewer.entities.add({
          name: `Dark Gap: ${gap.shipName}`,
          polyline: {
            positions: Cesium.Cartesian3.fromDegreesArray([
              gap.lastKnownLng, gap.lastKnownLat,
              gap.resumeLng!, gap.resumeLat!,
            ]),
            width: 2,
            material: new Cesium.PolylineDashMaterialProperty({
              color: Cesium.Color.fromCssColorString('#FF4444').withAlpha(0.7),
              dashLength: 16,
              dashPattern: 255,
            }),
            clampToGround: true,
          },
        });
        darkGapEntitiesRef.current.push(lineEntity);
      }
    }

    // Update correlation engine with dark vessel layer
    if (correlationEngine) {
      const darkEntities = darkGaps.map((gap) => ({
        id: gap.id,
        layer: 'dark_vessels',
        lat: gap.lastKnownLat,
        lng: gap.lastKnownLng,
        data: { mmsi: gap.mmsi, shipName: gap.shipName, gapDurationMs: gap.gapDurationMs },
      }));
      correlationEngine.updateLayer('dark_vessels', darkEntities);
    }
  }, [darkGaps, darkVesselEnabled, correlationEngine]);

  // ── Chokepoint Gate Lines ──
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;

    for (const e of chokepointGateEntitiesRef.current) {
      try { viewer.entities.remove(e); } catch { /* already removed */ }
    }
    chokepointGateEntitiesRef.current = [];

    for (const gate of CHOKEPOINT_GATES) {
      const color = Cesium.Color.fromCssColorString(gate.color).withAlpha(0.7);
      const gateEntity = viewer.entities.add({
        name: `Gate: ${gate.name}`,
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray([
            gate.gateLng1, gate.gateLat1,
            gate.gateLng2, gate.gateLat2,
          ]),
          width: 3,
          material: new Cesium.PolylineDashMaterialProperty({
            color,
            dashLength: 8,
            dashPattern: 0xff00,
          }),
          clampToGround: true,
        },
      });
      chokepointGateEntitiesRef.current.push(gateEntity);
    }

    return () => {
      const v = viewerRef.current;
      if (!v || v.isDestroyed()) return;
      for (const e of chokepointGateEntitiesRef.current) {
        try { v.entities.remove(e); } catch { /* already removed */ }
      }
      chokepointGateEntitiesRef.current = [];
    };
  }, []); // Gate lines are static — render once on mount

  // ── 4D Playback — TrajectoryDB에서 과거 시점 스냅샷 렌더링 ──
  useEffect(() => {
    if (timelineMode !== 'playback') return;
    const viewer = viewerRef.current;
    if (!viewer || viewer.isDestroyed()) return;

    let cancelled = false;

    async function renderPlaybackSnapshot() {
      const snapshot = await trajectoryDB.getSnapshotAtTime(timelineCurrentTime);
      if (cancelled || !viewerRef.current || viewerRef.current.isDestroyed()) return;
      const v = viewerRef.current;

      // --- Flights ---
      if (activeLayers.includes('flights')) {
        if (flightPrimitiveRef.current) {
          for (let i = 0; i < flightPrimitiveRef.current.length; i++) {
            billboardDataMap.current.delete(flightPrimitiveRef.current.get(i));
          }
          v.scene.primitives.remove(flightPrimitiveRef.current);
        }
        const flights = snapshot.filter((r) => r.entityType === 'flight');
        const billboards = new Cesium.BillboardCollection({ scene: v.scene });
        for (const f of flights) {
          const callsign = f.entityId.replace('flight-', '');
          const bb = billboards.add({
            position: Cesium.Cartesian3.fromDegrees(f.lng, f.lat, f.altitude),
            image: AIRPLANE_SVG,
            width: 20, height: 20,
            rotation: -Cesium.Math.toRadians(f.heading),
            alignedAxis: Cesium.Cartesian3.UNIT_Z,
            scaleByDistance: new Cesium.NearFarScalar(5e4, 2.5, 5e6, 0.5),
            color: Cesium.Color.YELLOW.withAlpha(0.75),
          });
          billboardDataMap.current.set(bb, {
            type: 'flight',
            data: { callsign, lat: f.lat, lng: f.lng, altitude: f.altitude, heading: f.heading, velocity: f.speed, onGround: false },
          });
        }
        v.scene.primitives.add(billboards);
        flightPrimitiveRef.current = billboards;
        setDataCounts('flights', flights.length);
      }

      // --- Ships ---
      if (activeLayers.includes('ships')) {
        if (shipPrimitiveRef.current) {
          for (let i = 0; i < shipPrimitiveRef.current.length; i++) {
            billboardDataMap.current.delete(shipPrimitiveRef.current.get(i));
          }
          v.scene.primitives.remove(shipPrimitiveRef.current);
        }
        const ships = snapshot.filter((r) => r.entityType === 'ship');
        const billboards = new Cesium.BillboardCollection({ scene: v.scene });
        for (const s of ships) {
          const mmsi = s.entityId.replace('ship-', '');
          const bb = billboards.add({
            position: Cesium.Cartesian3.fromDegrees(s.lng, s.lat, 0),
            image: SHIP_SVG,
            width: 14, height: 14,
            rotation: -Cesium.Math.toRadians(s.heading),
            alignedAxis: Cesium.Cartesian3.UNIT_Z,
            scaleByDistance: new Cesium.NearFarScalar(5e4, 2.0, 5e6, 0.5),
            color: Cesium.Color.fromCssColorString('#4DA6FF').withAlpha(0.75),
          });
          billboardDataMap.current.set(bb, {
            type: 'ship',
            data: { mmsi, lat: s.lat, lng: s.lng, heading: s.heading, speed: s.speed, shipType: 'cargo' },
          });
        }
        v.scene.primitives.add(billboards);
        shipPrimitiveRef.current = billboards;
        setDataCounts('ships', ships.length);
      }

      // --- ADSB 군용기 ---
      if (activeLayers.includes('mil') || activeOverlays.includes('adsb')) {
        if (adsbPrimitiveRef.current) {
          for (let i = 0; i < adsbPrimitiveRef.current.length; i++) {
            billboardDataMap.current.delete(adsbPrimitiveRef.current.get(i));
          }
          v.scene.primitives.remove(adsbPrimitiveRef.current);
        }
        if (adsbLabelCollRef.current) v.scene.primitives.remove(adsbLabelCollRef.current);
        const adsbs = snapshot.filter((r) => r.entityType === 'adsb');
        const adsbBillboards = new Cesium.BillboardCollection({ scene: v.scene });
        const adsbLabels = new Cesium.LabelCollection({ scene: v.scene });
        for (const a of adsbs) {
          const icao = a.entityId.replace('adsb-', '');
          const bb = adsbBillboards.add({
            position: Cesium.Cartesian3.fromDegrees(a.lng, a.lat, a.altitude),
            image: AIRPLANE_SVG,
            width: 24, height: 24,
            color: Cesium.Color.RED.withAlpha(0.75),
            rotation: -Cesium.Math.toRadians(a.heading),
            scaleByDistance: new Cesium.NearFarScalar(1e5, 1.5, 1e7, 0.4),
          });
          billboardDataMap.current.set(bb, {
            type: 'adsb',
            data: { icao, lat: a.lat, lng: a.lng, altitude: a.altitude, heading: a.heading, speed: a.speed },
          });
        }
        v.scene.primitives.add(adsbBillboards);
        v.scene.primitives.add(adsbLabels);
        adsbPrimitiveRef.current = adsbBillboards;
        adsbLabelCollRef.current = adsbLabels;
        setDataCounts('adsb', adsbs.length);
      }

      v.scene.requestRender();
    }

    renderPlaybackSnapshot();
    return () => { cancelled = true; };
  }, [timelineMode, timelineCurrentTime, activeLayers, activeOverlays, setDataCounts]);

  return (
    <>
      <div
        ref={containerRef}
        style={{ width: '100%', height: '100vh', position: 'absolute', top: 0, left: 0 }}
      />
      {glProblem && (
        <div className="fixed inset-0 z-[40] flex items-center justify-center p-6 pointer-events-none">
          <div role="alert" className="pointer-events-auto max-w-sm w-full rounded-2xl bg-zinc-900/95 border border-white/10 shadow-2xl px-5 py-4 text-center">
            <p className="text-[14px] font-semibold text-zinc-50">
              {glProblem === 'init' ? tr('이 브라우저에서 3D 지구본을 켜지 못했습니다') : tr('3D 지구본 화면이 멈췄습니다')}
            </p>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-zinc-400">
              {glProblem === 'init'
                ? (PUBLIC ? tr('그래픽 기능(WebGL)이 꺼져 있거나 메모리가 부족할 때 생깁니다. 다른 탭을 닫고 다시 시도해 주세요.') : '그래픽 기능(WebGL)이 꺼져 있거나 메모리가 부족할 때 생깁니다. 다른 탭을 닫고 다시 시도해 주세요. 위쪽 질문창과 아래쪽 사건 목록은 그대로 쓸 수 있습니다.')
                : tr('폰이 그래픽 메모리를 회수하면 생깁니다. 다시 불러오면 이어서 볼 수 있습니다.')}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-3 px-4 h-10 rounded-lg bg-zinc-100 text-zinc-900 text-[13px] font-medium active:bg-zinc-300"
            >
              {tr('다시 불러오기')}
            </button>
          </div>
        </div>
      )}
      {tooltip && (
        <div
          className="fixed z-50 pointer-events-none font-mono text-[10px] leading-snug
            bg-zinc-900/90 backdrop-blur-sm border border-zinc-600/50 rounded px-2.5 py-1.5 shadow-lg"
          style={{
            left: tooltip.x + 16,
            top: tooltip.y - 10,
            borderColor: tooltip.color + '60',
          }}
        >
          {tooltip.lines.map((line, i) => (
            <div key={i} style={{ color: i === 0 ? tooltip.color : '#d1d5db' }}>
              {i === 0 ? <span className="font-bold">{line}</span> : line}
            </div>
          ))}
        </div>
      )}
      {regionFocus && (
        <div role="status" className="fixed top-[60px] left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 pl-3 pr-1 py-1 rounded-full
          bg-zinc-900/95 backdrop-blur-xl border border-white/15 shadow-xl text-[12px] text-zinc-100 max-w-[calc(100vw-24px)]">
          <span className="truncate">{regionFocus.label ? `${regionFocus.label} 주변 ` : ''}{regionFocus.radiusKm}km 안의 항공기·선박만 표시 중</span>
          <button
            type="button"
            onClick={() => setRegionFocus(null)}
            className="shrink-0 px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 text-zinc-50 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
          >
            전 세계 보기
          </button>
        </div>
      )}
      {contextMenu && (
        <>
          {/* 바깥 탭/클릭으로 닫기 (폰 길게누르기 대응) */}
          <div className="fixed inset-0 z-40" onPointerDown={() => setContextMenu(null)} />
          <div
            className="fixed z-50 font-mono text-[10px] bg-black/95 border border-cyan-500/40 shadow-xl shadow-cyan-900/20 py-1 min-w-[180px]"
            style={{
              left: Math.min(contextMenu.x, window.innerWidth - 196),
              top: Math.min(contextMenu.y, window.innerHeight - 110),
            }}
            onMouseLeave={() => setContextMenu(null)}
          >
            <div className="px-3 py-1 text-cyan-600 text-[9px] tracking-wider border-b border-cyan-900/40 mb-1">
              {Math.abs(contextMenu.lat).toFixed(3)}°{contextMenu.lat >= 0 ? 'N' : 'S'}{' '}
              {Math.abs(contextMenu.lng).toFixed(3)}°{contextMenu.lng >= 0 ? 'E' : 'W'}
            </div>
            <button
              className="w-full text-left px-3 py-2 text-amber-300 hover:bg-amber-900/30 transition-colors flex items-center gap-2"
              onClick={() => {
                setCameraScanTarget({ lat: contextMenu.lat, lng: contextMenu.lng });
                setContextMenu(null);
              }}
            >
              <span aria-hidden="true">◎</span> {tr('주변 카메라')}
            </button>
            <button
              className="w-full text-left px-3 py-2 text-cyan-300 hover:bg-cyan-900/30 transition-colors flex items-center gap-2"
              onClick={() => {
                setAreaBriefingTarget({ lat: contextMenu.lat, lng: contextMenu.lng });
                setContextMenu(null);
              }}
            >
              <span aria-hidden="true">◉</span> Area Briefing
            </button>
          </div>
        </>
      )}
    </>
  );
}
