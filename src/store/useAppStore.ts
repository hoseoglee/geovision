import { PUBLIC } from '@/publicMode';
import { create } from "zustand";

export interface CameraTarget {
  longitude: number;
  latitude: number;
  height: number;
}

export interface SelectedEntity {
  type:
    | 'satellite' | 'flight' | 'ship' | 'earthquake' | 'adsb'
    | 'chokepoint' | 'cable' | 'military_base' | 'nuclear_plant'
    | 'port' | 'current' | 'sun'
    | 'pipeline' | 'refinery' | 'desalination'
    | 'gdacs' | 'outage' | 'gpsjam' | 'news' | 'mil' | 'emergency'
    | 'chokepointFlow' | 'conflict' | 'airspace' | 'grid' | 'outbreak' | 'food' | 'bgp' | 'tsunami' | 'airraid' | 'fx'
    | 'kralert' | 'krwarn' | 'krquake'
    | 'sanctionedShip';
  name: string;
  details: Record<string, string | number>;
  url?: string;
  /** 뉴스 검색에 사용할 키워드 (없으면 name 사용) */
  newsQuery?: string;
}

interface AppState {
  activeLayers: string[];
  activeOverlays: string[];
  /** CCTV 중 랜드마크를 비추는 카메라만 지도에 표시 (2026-12-12) */
  cctvLandmarkOnly: boolean;
  /** 지도에 보일 CCTV 종류 (명소·교통·항만·전경·동물·날씨기타) — 2026-12-12 레이어 선택, 브라우저에 저장 */
  cctvKinds: string[];
  toggleCctvKind: (kind: string) => void;
  /** CCTV 가 꺼진 상태에서 종류 칩을 누르면: CCTV 켜기 + 그 종류 하나만 */
  onlyCctvKind: (kind: string) => void;
  /** 모든 종류 켜기(+CCTV 켜기) — 지도 위 종류 토글의 '전체' (2026-12-18) */
  allCctvKinds: () => void;
  /** 내 근처 CCTV 창 열림 (2026-12-12) */
  nearbyCctvOpen: boolean;
  setNearbyCctvOpen: (open: boolean) => void;
  /** 장소 검색·길찾기 창 — 같은 자리(화면 아래)라 내 근처 창과 하나만 연다 (2026-12-18) */
  searchRouteOpen: boolean;
  setSearchRouteOpen: (open: boolean) => void;
  /** 노출된 내 카메라 점검 창 (2026-12-12) */
  exposureOpen: boolean;
  setExposureOpen: (open: boolean) => void;
  activeFilters: string[];
  cameraTarget: CameraTarget | null;
  dataCounts: Record<string, number>;
  mouseCoords: { lat: number; lng: number } | null;
  cameraAltitude: number;
  selectedEntity: SelectedEntity | null;
  lastUpdated: Record<string, number>;
  fps: number;
  hudVisible: boolean;
  timelineVisible: boolean;
  searchVisible: boolean;
  issLiveStream: boolean;
  filterParams: Record<string, number>;
  filterPresets: Record<string, Record<string, number>>;
  activeHeatmaps: string[];
  heatmapParams: { opacity: number; intensity: number; palette: string };
  anomalyHaloEnabled: boolean;
  areaBriefingTarget: { lat: number; lng: number } | null;
  cameraScanTarget: { lat: number; lng: number } | null;
  /** 지역만 보기 — 지역 브리핑 타일을 누르면 항공기·선박·군용기를 이 반경 안의 것만 그린다 */
  regionFocus: { lat: number; lng: number; radiusKm: number; label?: string } | null;
  setRegionFocus: (f: { lat: number; lng: number; radiusKm: number; label?: string } | null) => void;
  /** 지도에 짚어 줄 한 지점(근처 사건·근처 생중계를 눌렀을 때) — 고리 + 이름표 */
  mapFocus: { id: string; lat: number; lng: number; label: string } | null;
  /** 국경선·나라 이름·지명(시도·도시·시군구) 표시 — 기본 켬 */
  showBorders: boolean;
  toggleBorders: () => void;
  setMapFocus: (f: { id: string; lat: number; lng: number; label: string } | null) => void;
  viewMode: 'google3d' | 'aerial' | 'label' | 'road';

  setAreaBriefingTarget: (target: { lat: number; lng: number } | null) => void;
  setCameraScanTarget: (target: { lat: number; lng: number } | null) => void;
  setViewMode: (mode: 'google3d' | 'aerial' | 'label' | 'road') => void;

  toggleLayer: (layer: string) => void;
  /** 지정 레이어들을 켠다 (이미 켜진 레이어는 그대로) */
  activateLayers: (layers: string[]) => void;
  /**
   * 카메라를 대상 지점으로 옮기고(기본 고도 1,500 km) 관련 레이어를 켠다.
   * 이벤트 카드·질문 답변에서 "지도에서 보기" 용.
   */
  flyToAndShow: (target: { lat: number; lng: number; altKm?: number }, layers?: string[]) => void;
  toggleOverlay: (overlay: string) => void;
  /** 랜드마크 CCTV 만 보기 — 켤 때 CCTV 레이어가 꺼져 있으면 같이 켠다 */
  setCctvLandmarkOnly: (on: boolean) => void;
  setActiveFilter: (filter: string | null) => void;
  toggleFilter: (filter: string) => void;
  toggleHeatmap: (heatmap: string) => void;
  setHeatmapParam: (key: string, value: number | string) => void;
  toggleAnomalyHalo: () => void;
  setCameraTarget: (target: CameraTarget | null) => void;
  setDataCounts: (layer: string, count: number) => void;
  setMouseCoords: (coords: { lat: number; lng: number } | null) => void;
  setCameraAltitude: (alt: number) => void;
  setSelectedEntity: (entity: SelectedEntity | null) => void;
  setLastUpdated: (source: string, ts: number) => void;
  setFps: (fps: number) => void;
  toggleHud: () => void;
  toggleTimeline: () => void;
  toggleSearch: () => void;
  setIssLiveStream: (show: boolean) => void;
  setFilterParam: (key: string, value: number) => void;
  saveFilterPreset: (name: string) => void;
  loadFilterPreset: (name: string) => void;
  deleteFilterPreset: (name: string) => void;
}

// localStorage에서 프리셋 로드
const loadPresetsFromStorage = (): Record<string, Record<string, number>> => {
  try {
    const stored = localStorage.getItem('geovision-filter-presets');
    return stored ? JSON.parse(stored) : {};
  } catch { return {}; }
};

const savePresetsToStorage = (presets: Record<string, Record<string, number>>) => {
  try {
    localStorage.setItem('geovision-filter-presets', JSON.stringify(presets));
  } catch { /* ignore */ }
};

const CCTV_KINDS_KEY = 'geovision-cctv-kinds';
const ALL_CCTV_KINDS = ['landmark', 'traffic', 'port', 'scenic', 'animal', 'webcam'];
function loadCctvKinds(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CCTV_KINDS_KEY) || 'null');
    if (Array.isArray(v)) {
      const ok = v.filter((k) => ALL_CCTV_KINDS.includes(k));
      // '전경' 추가 전(4종)에 웹캠을 켜 둔 사람은 전경도 켠다 — 전경은 예전 웹캠에서 갈라져 나온 것
      if (ok.includes('webcam') && !v.includes('scenic')) ok.push('scenic');
      // '항만' 추가 전(2026-12-18)에 전경을 켜 둔 사람은 항만도 켠다 — 항만은 전경에서 갈라져 나온 것
      if (ok.includes('scenic') && !v.includes('port')) ok.push('port');
      // '방송' 폐지·'동물' 분리(2026-12-18): 방송 카메라는 전경·날씨·기타로 옮겨 갔고 동물은 기타에서 갈라져 나왔다
      if (v.includes('broadcast') && !ok.includes('scenic')) ok.push('scenic');
      if ((ok.includes('webcam') || v.includes('broadcast')) && !v.includes('animal') && !ok.includes('animal')) ok.push('animal');
      if (ok.length) return ok;
    }
  } catch { /* ignore */ }
  return [...ALL_CCTV_KINDS];
}

export const useAppStore = create<AppState>((set) => ({
  activeLayers: [],
  // 공개판은 CCTV 지도 하나뿐이라 처음부터 켠다
  activeOverlays: PUBLIC ? ['cctv'] : [],
  cctvLandmarkOnly: false,
  cctvKinds: loadCctvKinds(),
  toggleCctvKind: (kind) =>
    set((state) => {
      const has = state.cctvKinds.includes(kind);
      // 마지막 하나까지 끄면 지도가 비어 '고장'처럼 보인다 → 하나는 남긴다
      if (has && state.cctvKinds.length === 1) return {};
      const next = has ? state.cctvKinds.filter((k) => k !== kind) : [...state.cctvKinds, kind];
      try { localStorage.setItem(CCTV_KINDS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
      return {
        cctvKinds: next,
        ...(!state.activeOverlays.includes('cctv') ? { activeOverlays: [...state.activeOverlays, 'cctv'] } : {}),
      };
    }),
  onlyCctvKind: (kind) =>
    set((state) => {
      try { localStorage.setItem(CCTV_KINDS_KEY, JSON.stringify([kind])); } catch { /* ignore */ }
      return {
        cctvKinds: [kind],
        ...(!state.activeOverlays.includes('cctv') ? { activeOverlays: [...state.activeOverlays, 'cctv'] } : {}),
      };
    }),
  allCctvKinds: () =>
    set((state) => {
      try { localStorage.setItem(CCTV_KINDS_KEY, JSON.stringify(ALL_CCTV_KINDS)); } catch { /* ignore */ }
      return {
        cctvKinds: [...ALL_CCTV_KINDS],
        ...(!state.activeOverlays.includes('cctv') ? { activeOverlays: [...state.activeOverlays, 'cctv'] } : {}),
      };
    }),
  nearbyCctvOpen: false,
  setNearbyCctvOpen: (open) => set(open ? { nearbyCctvOpen: true, searchRouteOpen: false } : { nearbyCctvOpen: false }),
  searchRouteOpen: false,
  setSearchRouteOpen: (open) => set(open ? { searchRouteOpen: true, nearbyCctvOpen: false } : { searchRouteOpen: false }),
  exposureOpen: false,
  setExposureOpen: (open) => set({ exposureOpen: open }),
  activeFilters: [],
  cameraTarget: null,
  dataCounts: {},
  mouseCoords: null,
  cameraAltitude: 0,
  selectedEntity: null,
  lastUpdated: {},
  fps: 0,
  hudVisible: true,
  timelineVisible: false,
  searchVisible: false,
  issLiveStream: false,
  filterParams: {
    flirContrast: 1.8,
    flirNoise: 0.03,
    animeEdge: 1.5,
    animePastel: 0.5,
    lutSaturation: 0.85,
    lutVignette: 1.2,
    lutContrast: 1.0,
  },
  filterPresets: loadPresetsFromStorage(),
  activeHeatmaps: [],
  heatmapParams: { opacity: 0.55, intensity: 1.0, palette: 'thermal' },
  anomalyHaloEnabled: false,
  areaBriefingTarget: null,
  cameraScanTarget: null,
  regionFocus: null,
  mapFocus: null,
  showBorders: (() => { try { return localStorage.getItem('gv.showBorders') !== '0'; } catch { return true; } })(),
  viewMode: 'google3d',

  setAreaBriefingTarget: (target) => set({ areaBriefingTarget: target }),
  setCameraScanTarget: (target) => set({ cameraScanTarget: target }),
  setRegionFocus: (f) => set({ regionFocus: f }),
  setMapFocus: (f) => set({ mapFocus: f }),
  toggleBorders: () => set((s) => { try { localStorage.setItem('gv.showBorders', s.showBorders ? '0' : '1'); } catch { /* */ } return { showBorders: !s.showBorders }; }),
  setViewMode: (mode) => set({ viewMode: mode }),

  toggleHeatmap: (heatmap) =>
    set((state) => ({
      activeHeatmaps: state.activeHeatmaps.includes(heatmap)
        ? state.activeHeatmaps.filter((h) => h !== heatmap)
        : [...state.activeHeatmaps, heatmap],
    })),
  setHeatmapParam: (key, value) =>
    set((state) => ({
      heatmapParams: { ...state.heatmapParams, [key]: value },
    })),
  toggleAnomalyHalo: () => set((state) => ({ anomalyHaloEnabled: !state.anomalyHaloEnabled })),

  toggleLayer: (layer) =>
    set((state) => ({
      activeLayers: state.activeLayers.includes(layer)
        ? state.activeLayers.filter((l) => l !== layer)
        : [...state.activeLayers, layer],
    })),

  activateLayers: (layers) =>
    set((state) => {
      const add = layers.filter((l) => !state.activeLayers.includes(l));
      return add.length ? { activeLayers: [...state.activeLayers, ...add] } : {};
    }),

  flyToAndShow: (target, layers = []) =>
    set((state) => {
      const add = layers.filter((l) => !state.activeLayers.includes(l));
      return {
        cameraTarget: {
          longitude: target.lng,
          latitude: target.lat,
          height: (target.altKm ?? 1500) * 1000,
        },
        ...(add.length ? { activeLayers: [...state.activeLayers, ...add] } : {}),
      };
    }),

  toggleOverlay: (overlay) =>
    set((state) => ({
      activeOverlays: state.activeOverlays.includes(overlay)
        ? state.activeOverlays.filter((o) => o !== overlay)
        : [...state.activeOverlays, overlay],
    })),

  setCctvLandmarkOnly: (on) =>
    set((state) => ({
      cctvLandmarkOnly: on,
      ...(on && !state.activeOverlays.includes('cctv') ? { activeOverlays: [...state.activeOverlays, 'cctv'] } : {}),
    })),

  setActiveFilter: (filter) => set({ activeFilters: filter && filter !== 'normal' ? [filter] : [] }),
  toggleFilter: (filter) =>
    set((state) => ({
      activeFilters: state.activeFilters.includes(filter)
        ? state.activeFilters.filter((f) => f !== filter)
        : [...state.activeFilters, filter],
    })),
  setCameraTarget: (target) => set({ cameraTarget: target }),
  setDataCounts: (layer, count) =>
    set((state) => ({
      dataCounts: { ...state.dataCounts, [layer]: count },
    })),
  setMouseCoords: (coords) => set({ mouseCoords: coords }),
  setCameraAltitude: (alt) => set({ cameraAltitude: alt }),
  setSelectedEntity: (entity) => set({ selectedEntity: entity }),
  setLastUpdated: (source, ts) =>
    set((state) => ({
      lastUpdated: { ...state.lastUpdated, [source]: ts },
    })),
  setFps: (fps) => set({ fps }),
  toggleHud: () => set((state) => ({ hudVisible: !state.hudVisible })),
  toggleTimeline: () => set((state) => ({ timelineVisible: !state.timelineVisible })),
  toggleSearch: () => set((state) => ({ searchVisible: !state.searchVisible })),
  setIssLiveStream: (show) => set({ issLiveStream: show }),
  setFilterParam: (key, value) =>
    set((state) => ({
      filterParams: { ...state.filterParams, [key]: value },
    })),
  saveFilterPreset: (name) =>
    set((state) => {
      const newPresets = { ...state.filterPresets, [name]: { ...state.filterParams } };
      savePresetsToStorage(newPresets);
      return { filterPresets: newPresets };
    }),
  loadFilterPreset: (name) =>
    set((state) => {
      const preset = state.filterPresets[name];
      if (!preset) return {};
      return { filterParams: { ...state.filterParams, ...preset } };
    }),
  deleteFilterPreset: (name) =>
    set((state) => {
      const { [name]: _, ...rest } = state.filterPresets;
      savePresetsToStorage(rest);
      return { filterPresets: rest };
    }),
}));
