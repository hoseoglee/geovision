// CCTV Provider — static dataset + Windy Webcams API dynamic fetching
// Static: well-known public webcams (YouTube live streams) + ~130 verified public webcams
// Dynamic: Windy Webcams API v3 (by viewport bounding box)

import { PUBLIC, PUBLIC_DATA, PUBLIC_TILE_DEG, tileKeyOf } from '@/publicMode';
import { fetchGzJson } from '@/lib/gz';
import { PUBLIC_CCTVS } from '../data/publicCCTVs';
import { ensureCamNames } from '@/i18n/camNames';
import { LOW_MEMORY_DEVICE } from '../utils/device';
import { LANDMARK_CCTVS, LANDMARK_OF, NEAR_OF, WORLD_LANDMARKS } from '../data/landmarkCCTVs';
import { SITE_LANDMARK_CCTVS } from '../data/siteLandmarkCams';
import { OFFICIAL_LANDMARK_CCTVS } from '../data/officialLandmarkCams';
import { KR_SITE_CCTVS, KR_SITE_LANDMARK_OF } from '../data/krSiteCams';
import { RELAY_BASE } from '../relayTicket';

let _lastError: string | null = null;
let _lastLatency = 0;

export function getProviderMeta() {
  return { simulated: false as const, error: _lastError, latency: _lastLatency, updatedAt: null as number | null, source: '공개 CCTV 목록' };
}

export interface CCTVData {
  id: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  embedUrl: string; // iframe-embeddable URL (YouTube or Windy player)
  thumbnailUrl?: string; // Windy preview image
  type: 'traffic' | 'city' | 'port' | 'landmark' | 'webcam';
  /** Windy 카테고리(city·landscape·coast·meteo·airport …) — '전경' 분류에 쓴다 */
  categories?: string[];
  source: 'static' | 'youtube' | 'windy' | 'its' | 'gov' | 'earthcam' | 'skyline' | 'official';
  /** 몇 분마다 바뀌는 정지화면(공공 교통 카메라·EarthCam·Skyline) — 뷰어가 주기적으로 새로 받는다 */
  imageUrl?: string;
  /** 짧은 영상 조각(mp4, 런던 TfL) — 반복 재생 */
  videoUrl?: string;
  /** 외부 재생을 막는 사이트의 원본 페이지 — [원본 사이트에서 보기] */
  pageUrl?: string;
  /** 출처 표시용 이름 (예: 'London TfL') */
  provider?: string;
  /** HLS(m3u8) 실시간 영상 — 국내 ITS CCTV. 서버 프록시 경유 주소 */
  hlsUrl?: string;
  /** 국립공원공단 WebRTC 카메라 이름(alias) — 공단 재생 스크립트로 직접 받는다(KnpsVideo) */
  knpsAlias?: string;
  /** 영상 왼쪽 위 배지 문구(번역 키) — 없으면 ITS/실시간 기본값 */
  liveBadge?: string;
  /** 실제 브라우저가 원본 페이지에서 영상을 찾아 둔 카메라(서버 야간 점검, 2026-12-13) */
  sniffOk?: boolean;
  /** 전 세계 라이브 카메라(livecams)의 장면 종류(city_music·beach·harbor·traffic·wildlife …) — '전경/교통/기타' 분류에 쓴다 */
  liveKind?: string;
  /** 목록에 처음 들어온 시각(초) — 최근 3일 안에 새로 추가된 카메라만 붙는다(2026-12-18) */
  addedAt?: number;
  heading?: number; // 카메라 방향 (0=North, 90=East, 180=South, 270=West)
  tilt?: number; // 카메라 틸트 (음수=하향, 양수=상향)
}

// ── Static YouTube live streams ─────────────────────────────
const STATIC_CCTVS: CCTVData[] = [
  // ── New York ──────────────────────────────────────────
  {
    id: 'nyc-times-square',
    name: 'Times Square',
    city: 'New York',
    country: 'US',
    lat: 40.756786,
    lng: -73.985946,
    embedUrl: 'https://www.youtube.com/embed/rnXIjl_Rzy4?autoplay=1&mute=1',
    type: 'landmark',
    source: 'static',
    heading: 210, // WSW — Marriott Marquis area, looking toward McDonald's & pedestrian plaza
    tilt: -35,
  },
  {
    id: 'nyc-times-square-2',
    name: 'Times Square (Broadway)',
    city: 'New York',
    country: 'US',
    lat: 40.758518,
    lng: -73.985154,
    embedUrl: 'https://www.youtube.com/embed/iiBTWU2FyFo?autoplay=1&mute=1',
    type: 'city',
    source: 'static',
    heading: 155, // SSE — Broadway 46th-47th, SE toward heart of TS
    tilt: -5,
  },

  // ── Tokyo ─────────────────────────────────────────────
  {
    id: 'tokyo-shibuya',
    name: 'Shibuya Crossing',
    city: 'Tokyo',
    country: 'JP',
    lat: 35.659674,
    lng: 139.700666,
    embedUrl: 'https://www.youtube.com/embed/dfVK7ld38Ys?autoplay=1&mute=1',
    type: 'landmark',
    source: 'static',
    heading: 200, // SSW — Magnet by Shibuya 109, looking down at crossing
    tilt: -45,
  },
  {
    id: 'tokyo-shibuya-2',
    name: 'Shibuya Crossing (Sky)',
    city: 'Tokyo',
    country: 'JP',
    lat: 35.658379,
    lng: 139.702216,
    embedUrl: 'https://www.youtube.com/embed/3Q5wZeTuttw?autoplay=1&mute=1',
    type: 'city',
    source: 'static',
    heading: 255, // WSW — Shibuya Sky (Scramble Square rooftop), looking down at crossing
    tilt: -55,
  },
  {
    id: 'tokyo-kabukicho',
    name: 'Shinjuku Kabukicho',
    city: 'Tokyo',
    country: 'JP',
    lat: 35.694319,
    lng: 139.702734,
    embedUrl: 'https://www.youtube.com/embed/DjdUEyjx8GM?autoplay=1&mute=1',
    type: 'city',
    source: 'static',
    heading: 350, // N — looking north down Kabukicho-ichiban-gai main strip
    tilt: -25,
  },
  {
    id: 'tokyo-kabukicho-2',
    name: 'Kabukicho (Night View)',
    city: 'Tokyo',
    country: 'JP',
    lat: 35.694722,
    lng: 139.702879,
    embedUrl: 'https://www.youtube.com/embed/gFRtAAmiFbE?autoplay=1&mute=1',
    type: 'city',
    source: 'static',
    heading: 140, // SE — Godzilla building area, looking southeast
    tilt: -20,
  },

  // ── Seoul ─────────────────────────────────────────────
  {
    id: 'seoul-banpo-bridge',
    name: 'Banpo Bridge',
    city: 'Seoul',
    country: 'KR',
    lat: 37.514556,
    lng: 126.996507,
    embedUrl: 'https://www.youtube.com/embed/-JhoMGoAfFc?autoplay=1&mute=1',
    type: 'landmark',
    source: 'static',
    heading: 350, // N — south bank looking north at Banpo Bridge rainbow fountain
    tilt: -5,
  },
  {
    id: 'seoul-station',
    name: 'Seoul Station Plaza',
    city: 'Seoul',
    country: 'KR',
    lat: 37.555569,
    lng: 126.972377,
    embedUrl: 'https://www.youtube.com/embed/DSgn-lTHJzM?autoplay=1&mute=1',
    type: 'city',
    source: 'static',
    heading: 190, // S — looking south at Seoul Station old building from plaza
    tilt: -15,
  },
  {
    id: 'seoul-lotte-world',
    name: 'Lotte World Tower',
    city: 'Seoul',
    country: 'KR',
    lat: 37.511651,
    lng: 127.09803,
    embedUrl: 'https://www.youtube.com/embed/JIQPCfb9Qs0?autoplay=1&mute=1',
    type: 'landmark',
    source: 'static',
    heading: 90, // E — looking east toward Seokchon Lake
    tilt: 15,
  },
  {
    id: 'seoul-city-view',
    name: 'Gyeongbokgung Palace',
    city: 'Seoul',
    country: 'KR',
    lat: 37.57953,
    lng: 126.976707,
    embedUrl: 'https://www.youtube.com/embed/VBlN0MGqyz4?autoplay=1&mute=1',
    type: 'landmark',
    source: 'static',
    heading: 355, // N — Gwanghwamun area looking north at palace + Bugaksan mountain
    tilt: -5,
  },

  // ── Paris ─────────────────────────────────────────────
  {
    id: 'paris-eiffel-tower',
    name: 'Eiffel Tower',
    city: 'Paris',
    country: 'FR',
    lat: 48.863844,
    lng: 2.292094,
    embedUrl: 'https://www.youtube.com/embed/OzYp4NRZlwQ?autoplay=1&mute=1',
    type: 'landmark',
    source: 'static',
    heading: 240, // WSW — Trocadéro area, looking toward Eiffel Tower
    tilt: -5,
  },

  // ── London ────────────────────────────────────────────
  {
    id: 'london-walworth',
    name: 'Walworth Road',
    city: 'London',
    country: 'GB',
    lat: 51.491367,
    lng: -0.097837,
    embedUrl: 'https://www.youtube.com/embed/8JCk5M_xrBs?autoplay=1&mute=1',
    type: 'traffic',
    source: 'static',
    heading: 170, // S — traffic cam looking south down Walworth Road
    tilt: -20,
  },
  {
    id: 'london-west',
    name: 'West London Skyline',
    city: 'London',
    country: 'GB',
    lat: 51.532568,
    lng: -0.4807,
    embedUrl: 'https://www.youtube.com/embed/3K3jSS16qQs?autoplay=1&mute=1',
    type: 'city',
    source: 'static',
    heading: 300, // WNW — elevated skyline view from west London
    tilt: 0,
  },

  // ── Dublin ────────────────────────────────────────────
  {
    id: 'dublin-temple-bar',
    name: 'Temple Bar',
    city: 'Dublin',
    country: 'IE',
    lat: 53.345648,
    lng: -6.263392,
    embedUrl: 'https://www.youtube.com/embed/3nyPER2kzqk?autoplay=1&mute=1',
    type: 'landmark',
    source: 'static',
    heading: 235, // SW — looking down Temple Bar street
    tilt: -30,
  },

  // ── Las Vegas ─────────────────────────────────────────
  {
    id: 'vegas-strip',
    name: 'The Strip',
    city: 'Las Vegas',
    country: 'US',
    lat: 36.143824,
    lng: -115.157706,
    embedUrl: 'https://www.youtube.com/embed/jtvmwjzZY0c?autoplay=1&mute=1',
    type: 'landmark',
    source: 'static',
    heading: 200, // SSW — looking south down The Strip
    tilt: -15,
  },
  {
    id: 'vegas-strip-2',
    name: 'The Strip (South)',
    city: 'Las Vegas',
    country: 'US',
    lat: 36.143448,
    lng: -115.157477,
    embedUrl: 'https://www.youtube.com/embed/plsoWnyDVIY?autoplay=1&mute=1',
    type: 'city',
    source: 'static',
    heading: 20, // NNE — looking north up The Strip
    tilt: -10,
  },

  // ── Hong Kong ─────────────────────────────────────────
  {
    id: 'hk-peak',
    name: 'Victoria Peak',
    city: 'Hong Kong',
    country: 'HK',
    lat: 22.276191,
    lng: 114.145278,
    embedUrl: 'https://www.youtube.com/embed/eaHSUjbK75o?autoplay=1&mute=1',
    type: 'landmark',
    source: 'static',
    heading: 30, // NNE — Victoria Peak looking north toward harbor
    tilt: -15,
  },
  {
    id: 'hk-tsim-sha-tsui',
    name: 'Tsim Sha Tsui',
    city: 'Hong Kong',
    country: 'HK',
    lat: 22.29856,
    lng: 114.173603,
    embedUrl: 'https://www.youtube.com/embed/jmwM1hA3JE0?autoplay=1&mute=1',
    type: 'city',
    source: 'static',
    heading: 180, // S — waterfront looking south toward HK Island
    tilt: -10,
  },

  // ── Osaka ─────────────────────────────────────────────
  {
    id: 'osaka-dotonbori',
    name: 'Dotonbori',
    city: 'Osaka',
    country: 'JP',
    lat: 34.668813,
    lng: 135.501299,
    embedUrl: 'https://www.youtube.com/embed/bzn2QWfOLFY?autoplay=1&mute=1',
    type: 'landmark',
    source: 'static',
    heading: 90, // E — looking east along Dotonbori canal
    tilt: -25,
  },
  {
    id: 'osaka-nakanoshima',
    name: 'Nakanoshima',
    city: 'Osaka',
    country: 'JP',
    lat: 34.693796,
    lng: 135.496433,
    embedUrl: 'https://www.youtube.com/embed/LPcDAtkX0-Q?autoplay=1&mute=1',
    type: 'city',
    source: 'static',
    heading: 270, // W — looking west along Nakanoshima waterfront
    tilt: -10,
  },

  // ── Rio de Janeiro ────────────────────────────────────
  {
    id: 'rio-copacabana',
    name: 'Copacabana Beach',
    city: 'Rio de Janeiro',
    country: 'BR',
    lat: -22.985823,
    lng: -43.18877,
    embedUrl: 'https://www.youtube.com/embed/7LW0PPvA7-o?autoplay=1&mute=1',
    type: 'landmark',
    source: 'static',
    heading: 120, // ESE — looking along beach toward Sugarloaf
    tilt: -10,
  },
  {
    id: 'rio-christ-redeemer',
    name: 'Christ the Redeemer',
    city: 'Rio de Janeiro',
    country: 'BR',
    lat: -22.952141,
    lng: -43.210438,
    embedUrl: 'https://www.youtube.com/embed/moUl-CBrXp4?autoplay=1&mute=1',
    type: 'landmark',
    source: 'static',
    heading: 60, // ENE — Corcovado, looking toward city and Sugarloaf
    tilt: -20,
  },

  // ── Port of Miami ─────────────────────────────────────
  {
    id: 'miami-port',
    name: 'Port of Miami',
    city: 'Miami',
    country: 'US',
    lat: 25.7783,
    lng: -80.17,
    embedUrl: 'https://www.youtube.com/embed/PeYZZinH1wI?autoplay=1&mute=1',
    type: 'port',
    source: 'static',
    heading: 90, // E — looking east toward port channel
    tilt: -15,
  },
  {
    id: 'miami-port-cruise',
    name: 'Port of Miami (Cruise Terminal)',
    city: 'Miami',
    country: 'US',
    lat: 25.778,
    lng: -80.175,
    embedUrl: 'https://www.youtube.com/embed/YNDiaM0zpFc?autoplay=1&mute=1',
    type: 'port',
    source: 'static',
    heading: 150, // SSE — cruise terminal looking toward Government Cut
    tilt: -10,
  },

];

// ── Windy Webcams API integration ───────────────────────────
const WINDY_KEY = import.meta.env.VITE_WINDY_KEY || '';
// ── OSM 감시카메라(피하기용) — 우클릭한 지점 반경만 조회. 지구본엔 올리지 않는다 ──
// 영상 없이 위치·향한 방향만. insecam 은 한국에서 국가 차단(warning.or.kr)이라 제외.
export interface OsmCamera {
  id: string;
  lat: number;
  lng: number;
  dir?: number;      // 향한 방향 (0=북,90=동,180=남,270=서)
  camType?: string;  // fixed / dome / panning
  mount?: string;    // pole / wall / ceiling
  zone?: string;     // public / outdoor / indoor / traffic
  kind?: string;     // camera / guard / ALPR
  operator?: string;
  desc?: string;
}

/** 특정 지점 반경(m)의 OSM 감시카메라 목록. 서버(server.mjs)가 Overpass 미러를 프록시. */
export async function fetchOsmCamerasByArea(lat: number, lng: number, radiusM = 1500): Promise<OsmCamera[]> {
  const u = `${import.meta.env.BASE_URL}api/osm/cameras?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}&r=${Math.round(radiusM)}`;
  const r = await fetch(u);
  if (!r.ok) throw new Error(`OSM ${r.status}`);
  const body = await r.json();
  return (body.cameras || []) as OsmCamera[];
}

// Dev: Vite proxy at /api/windy → api.windy.com/webcams/api/v3
// Prod: max geovision 서버(server/server.mjs) 의 {BASE}api/windy
const WINDY_API = import.meta.env.BASE_URL + 'api/windy/webcams';

// Cache for Windy webcams by area key
const windyCache = new Map<string, { data: CCTVData[]; ts: number }>();
const WINDY_CACHE_TTL = 5 * 60 * 1000; // 5 min

// All dynamically loaded Windy cams (merged from all area queries)
let windyCams: CCTVData[] = [];
let _listeners: (() => void)[] = [];

function notifyListeners() {
  _listeners.forEach((fn) => fn());
}

function areaKey(lat: number, lng: number, radiusKm: number): string {
  return `${lat.toFixed(1)},${lng.toFixed(1)},${radiusKm}`;
}

interface WindyWebcam {
  webcamId: number;
  title: string;
  status: string;
  location: {
    city: string;
    country: string;
    country_code: string;
    latitude: number;
    longitude: number;
  };
  player?: {
    day: string;
    lifetime: string;
  };
  images?: {
    current: { preview: string; thumbnail: string };
  };
  urls?: {
    detail: string;
  };
  categories?: { id: string; name?: string }[];
}

/** Fetch webcams from Windy API by center + radius */
export async function fetchWindyCamsByArea(
  lat: number,
  lng: number,
  radiusKm: number = 100,
): Promise<CCTVData[]> {
  if (!WINDY_KEY) return [];

  const key = areaKey(lat, lng, radiusKm);
  const cached = windyCache.get(key);
  if (cached && Date.now() - cached.ts < WINDY_CACHE_TTL) {
    return cached.data;
  }

  try {
    const url = `${WINDY_API}?nearby=${lat},${lng},${radiusKm}&limit=50&include=location,urls,images,player,categories`;
    const res = await fetch(url);
    if (!res.ok) {
      _lastError = `Windy HTTP ${res.status}`;
      console.warn(`[Windy] API error: ${res.status}`);
      return cached?.data ?? [];
    }
    const json = await res.json();
    const cams: CCTVData[] = (json.webcams || [])
      .filter((w: WindyWebcam) => w.status === 'active')
      .map((w: WindyWebcam) => ({
        id: `windy-${w.webcamId}`,
        name: w.title,
        city: w.location.city || 'Unknown',
        country: w.location.country_code || '',
        lat: w.location.latitude,
        lng: w.location.longitude,
        embedUrl: w.player?.day || w.urls?.detail || '',
        thumbnailUrl: w.images?.current?.preview || w.images?.current?.thumbnail || '',
        type: 'webcam' as const,
        source: 'windy' as const,
        categories: (w.categories || []).map((c) => c.id).filter(Boolean),
      }));

    windyCache.set(key, { data: cams, ts: Date.now() });

    // Merge into global windyCams (dedupe by id)
    const existingIds = new Set(windyCams.map((c) => c.id));
    const newCams = cams.filter((c) => !existingIds.has(c.id));
    if (newCams.length > 0) {
      windyCams = [...windyCams, ...newCams];
      ensureCamNames(newCams);
      // Don't notify during bootstrap — bootstrap will notify once at the end
    }

    return cams;
  } catch (err) {
    _lastError = err instanceof Error ? err.message : String(err);
    console.warn('[Windy] fetch error:', err);
    return cached?.data ?? [];
  }
}

/** Pre-load major city areas to bootstrap ~1000 cams on startup */
const MAJOR_AREAS = [
  // Asia
  { lat: 35.68, lng: 139.69, r: 100 },  // Tokyo
  { lat: 37.57, lng: 126.98, r: 100 },  // Seoul
  { lat: 34.69, lng: 135.50, r: 100 },  // Osaka
  { lat: 31.23, lng: 121.47, r: 150 },  // Shanghai
  { lat: 22.28, lng: 114.16, r: 80 },   // Hong Kong
  { lat: 25.03, lng: 121.57, r: 80 },   // Taipei
  { lat: 1.35, lng: 103.82, r: 50 },    // Singapore
  { lat: 13.76, lng: 100.50, r: 80 },   // Bangkok
  // Europe
  { lat: 48.86, lng: 2.35, r: 100 },    // Paris
  { lat: 51.51, lng: -0.13, r: 100 },   // London
  { lat: 52.52, lng: 13.41, r: 100 },   // Berlin
  { lat: 41.39, lng: 2.17, r: 100 },    // Barcelona
  { lat: 45.46, lng: 9.19, r: 100 },    // Milan
  { lat: 48.21, lng: 16.37, r: 100 },   // Vienna
  { lat: 47.37, lng: 8.54, r: 100 },    // Zurich
  { lat: 59.33, lng: 18.07, r: 100 },   // Stockholm
  { lat: 55.68, lng: 12.57, r: 100 },   // Copenhagen
  { lat: 40.42, lng: -3.70, r: 100 },   // Madrid
  { lat: 41.90, lng: 12.50, r: 100 },   // Rome
  { lat: 50.08, lng: 14.44, r: 100 },   // Prague
  // Americas
  { lat: 40.76, lng: -73.98, r: 100 },  // New York
  { lat: 34.05, lng: -118.24, r: 100 }, // Los Angeles
  { lat: 41.88, lng: -87.63, r: 100 },  // Chicago
  { lat: 25.76, lng: -80.19, r: 80 },   // Miami
  { lat: 37.77, lng: -122.42, r: 80 },  // San Francisco
  { lat: -22.91, lng: -43.17, r: 80 },  // Rio de Janeiro
  { lat: -23.55, lng: -46.63, r: 80 },  // São Paulo
  // Oceania / Africa
  { lat: -33.87, lng: 151.21, r: 100 }, // Sydney
  { lat: -33.92, lng: 18.42, r: 80 },   // Cape Town
];

let _bootstrapped = false;

/** Bootstrap Windy cams from major cities (called once on CCTV overlay enable) */
export async function bootstrapWindyCams(): Promise<void> {
  if (_bootstrapped || !WINDY_KEY) return;
  _bootstrapped = true;

  try {
    // Fetch in batches of 6 to avoid rate limiting
    const batchSize = 6;
    for (let i = 0; i < MAJOR_AREAS.length; i += batchSize) {
      const batch = MAJOR_AREAS.slice(i, i + batchSize);
      await Promise.all(
        batch.map((a) => fetchWindyCamsByArea(a.lat, a.lng, a.r)),
      );
    }
    console.log(`[CCTV] Bootstrap complete: ${windyCams.length} Windy cams loaded`);
    rebuildSnapshot();
    notifyListeners();
  } catch {
    // Allow retry on next overlay toggle
    _bootstrapped = false;
  }
}

// ── 내 근처 CCTV (2026-12-12) ─────────────────────────────
/** 두 지점 사이 거리(km) — 지구를 구로 본 근사 */
export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad, dLng = (bLng - aLng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 지도가 보는 곳 주변 Windy 카메라를 더 받는다 — 새로 생기면 지도에 알린다 */
export async function loadNearbyWindy(lat: number, lng: number, radiusKm: number): Promise<void> {
  const before = windyCams.length;
  await fetchWindyCamsByArea(lat, lng, radiusKm);
  if (windyCams.length !== before) notifyListeners();
}

/** 내 위치 주변 Windy 카메라를 더 받아 전체 목록에 합친다 — 시작할 때 받는 곳은 대도시 29곳뿐이라 그 밖은 비어 있다 */
export async function loadNearbyCams(lat: number, lng: number, radiusKm = 50): Promise<void> {
  const before = windyCams.length;
  const dLat = radiusKm / 111, dLng = radiusKm / (111 * Math.max(0.2, Math.cos(lat * Math.PI / 180)));
  await Promise.all([
    fetchWindyCamsByArea(lat, lng, radiusKm),
    loadExtraCams(lng - dLng, lat - dLat, lng + dLng, lat + dLat),
  ]);
  if (windyCams.length !== before) notifyListeners();
}

// ── Simple external store for selectedCCTV state ────────────
let _selectedCCTV: CCTVData | null = null;
let _selectedListeners: (() => void)[] = [];

function _setSel(cctv: CCTVData | null) {
  _selectedCCTV = cctv;
  _selectedListeners.forEach((fn) => fn());
}
/** 한 대만 보기 — 지도·목록에서 카메라를 고르면 동시 보기는 끝나고 그 한 대로 바뀐다(화면 = 체크 상태, 2026-12-12) */
export function setSelectedCCTV(cctv: CCTVData | null) {
  if (_multi.length) { _multi = []; _multiListeners.forEach((fn) => fn()); }
  _setSel(cctv);
}

export function getSelectedCCTV() {
  return _selectedCCTV;
}

/*
 * 여러 대 동시 보기(2026-12-12) — 영상 창은 하나. 체크한 카메라 = 화면에 보이는 카메라.
 * 명소 목록은 '동시 보기' 카드 하나로 본다(1대여도). 지도에서 카메라를 누르면 보통 CCTV 창(_selectedCCTV)으로, 이때 카드는 닫힌다. MULTI_MAX 대까지.
 */
// 2026-12-13 사용자: 6대 제한 이유 없음 → 16대. 많이 켜면 영상마다 플레이어가 돌아 느려질 수 있어 창에 안내만 한다
export const MULTI_MAX = 16;
let _multi: CCTVData[] = [];
let _multiListeners: (() => void)[] = [];
export function getMultiCCTVs() { return _multi; }
export function subscribeMultiCCTVs(fn: () => void) {
  _multiListeners.push(fn);
  return () => { _multiListeners = _multiListeners.filter((f) => f !== fn); };
}
/** 지금 화면에 보이는 카메라들(1대 창 또는 격자) */
export function viewingCCTVs(): CCTVData[] {
  return _multi.length ? _multi : _selectedCCTV ? [_selectedCCTV] : [];
}
/** 명소 목록 전용 보기 창(동시 보기 카드)에 이 카메라들만 — 1대여도 같은 카드(2026-12-13 사용자: 카드로 통일) */
export function setMultiCCTVs(list: CCTVData[]) {
  _multi = list.slice(0, MULTI_MAX);
  if (_selectedCCTV) _setSel(null);
  _multiListeners.forEach((fn) => fn());
}
/** 체크/해제(이름을 눌러도 같다). 가득 차면 false */
export function toggleMultiCCTV(c: CCTVData): boolean {
  const cur = viewingCCTVs();
  let next: CCTVData[];
  if (cur.some((x) => x.id === c.id)) next = cur.filter((x) => x.id !== c.id);
  else if (cur.length >= MULTI_MAX) return false;
  else next = [...cur, c];
  setMultiCCTVs(next);
  return true;
}
export function clearMultiCCTVs() { _multi = []; _multiListeners.forEach((fn) => fn()); }

export function subscribeSelectedCCTV(fn: () => void) {
  _selectedListeners.push(fn);
  return () => {
    _selectedListeners = _selectedListeners.filter((f) => f !== fn);
  };
}

// ── Merged static list: hand-curated + verified public webcams ────
// 나라별 대표 랜드마크 카메라(2026-12-12, scripts/landmarks/fill-landmark-cctvs.py 가 생성)를 함께 싣는다
const _staticIds = new Set([...STATIC_CCTVS, ...PUBLIC_CCTVS].map((c) => c.id));
// 국내 기관 사이트 카메라 — hermes 는 서버 중계로 전부(토큰이 붙는 곳은 'kbs:9989' 같은 열쇠 → 서버가 새 주소를 받는다).
// 공개판은 https 원본을 브라우저가 바로 받고, 나머지(http 는 브라우저가 막고 KBS 는 출처 검사)는 hermes 서버의 가입자 전용 중계로
const _krSite: CCTVData[] = PUBLIC
  // 공개판: https 원본은 바로, http·열쇠(kbs:·muju:) 원본은 hermes 서버 중계(가입자 출입증 — relayTicket.ts)
  ? KR_SITE_CCTVS.map((c) => (c.hlsUrl && !c.hlsUrl.startsWith('https://')
    ? { ...c, hlsUrl: `${RELAY_BASE}?${c.hlsUrl.includes('://') ? 'u' : 'k'}=${encodeURIComponent(c.hlsUrl)}` }
    : c))
  : KR_SITE_CCTVS.map((c) => (c.hlsUrl
    ? { ...c, hlsUrl: `${import.meta.env.BASE_URL}api/kr/hls?${c.hlsUrl.includes('://') ? 'u' : 'k'}=${encodeURIComponent(c.hlsUrl)}` }
    : c));
const ALL_STATIC_CCTVS: CCTVData[] = [...STATIC_CCTVS, ...PUBLIC_CCTVS, ...LANDMARK_CCTVS.filter((c) => !_staticIds.has(c.id)), ...SITE_LANDMARK_CCTVS, ...OFFICIAL_LANDMARK_CCTVS, ..._krSite];

// ── External store for all CCTVs (static + windy) ────────────
let _allCCTVsSnapshot: CCTVData[] = [...ALL_STATIC_CCTVS];

// ── YouTube CCTV 재생 상태 (2026-12-06) ─────────────────────
// 라이브는 재시작마다 영상 ID 가 바뀌어 옛 ID 는 '실시간 스트림 녹화를 볼 수 없습니다'가 된다.
// 서버(max cron 점검 결과)가 { id: [ok, 지금 쓸 영상 ID, 라이브 여부] } 를 준다 →
// 교체된 것은 새 ID 로, 재생 불가는 지구본에서 뺀다. 아직 점검 안 된 것은 그대로 둔다.
let ytStatus: Record<string, [number, string, number]> = {};
let ytStatusSummary: { total?: number; ok?: number; dead?: number; replaced?: number; checked?: number } = {};

function applyYtStatus(list: CCTVData[]): CCTVData[] {
  const out: CCTVData[] = [];
  for (const c of list) {
    const s = c.embedUrl?.includes('youtube.com/embed/') ? ytStatus[c.id] : undefined;
    if (!s) { out.push(c); continue; }
    const [ok, useId] = s;
    if (!ok) continue;
    out.push(c.embedUrl.includes(`/embed/${useId}`) ? c : { ...c, embedUrl: c.embedUrl.replace(/\/embed\/[A-Za-z0-9_-]{11}/, `/embed/${useId}`) });
  }
  return out;
}

export function getYtStatusSummary() { return ytStatusSummary; }

/** 사용자 브라우저에서 YouTube 재생이 실패하면 서버에 신고 (2026-12-12).
 *  서버는 다음 점검 때 이 카메라를 먼저 다시 보고, 확실한 실패(100·101·150)는 그때까지 목록에서 뺀다.
 *  이 브라우저에서도 확실한 실패는 바로 지구본에서 뺀다 — 같은 실패를 다시 누르지 않게. */
const HIDE_CODES = new Set([100, 101, 150]);
const ytReported = new Set<string>();
export function reportYtFailure(cctv: CCTVData, videoId: string, code: number) {
  // 공개판은 /api/report → 처리기가 같은 신고 파일에 합친다(2026-12-23). 확실한 실패만, 한 화면에서 카메라마다 한 번
  const skip = PUBLIC && (!HIDE_CODES.has(code) || ytReported.has(cctv.id));
  ytReported.add(cctv.id);
  if (!skip) fetch(PUBLIC ? '/api/report' : `${import.meta.env.BASE_URL}api/cctv/report`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'yt', id: cctv.id, videoId, code }),
  }).catch(() => { /* 신고 실패는 무시 — 정기 점검이 결국 잡는다 */ });
  if (HIDE_CODES.has(code)) {
    ytStatus = { ...ytStatus, [cctv.id]: [0, videoId, 0] };
    notifyListeners();
  }
}

/** Windy 타임랩스 플레이어는 기본이 '멈춤' — 창이 뜨자마자 반복 재생되도록 autoPlay·loop 를 붙인다 */
export function windyPlayerUrl(url: string): string {
  try {
    const u = new URL(url);
    u.searchParams.set('autoPlay', '1');
    u.searchParams.set('loop', '1');
    return u.toString();
  } catch { return url; }
}

export function youtubeIdOf(url: string | undefined): string | null {
  const m = url?.match(/youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

/** 임베드 주소에서 음소거 요청(mute=1·muted=1·&mute)을 뺀다 — 영상은 소리 있게 시작(2026-12-18 사용자 요청) */
export function withSound(url: string | undefined): string | undefined {
  if (!url) return url;
  return url.replace(/([?&])(mute|muted)(=(1|true))?(?=&|$)&?/gi, '$1').replace(/[?&]$/, '');
}

function rebuildSnapshot() {
  // 같은 Windy 웹캠이 브라우저 지역 조회와 서버 DB 양쪽에서 오면 하나만
  _allCCTVsSnapshot = [...applyYtStatus(ALL_STATIC_CCTVS), ...windyCams.filter((c) => !extraIds.has(c.id)), ...itsCams, ...extraCams];
}

// ── 외부 공개 CCTV DB (2026-12-12) ─────────────────────────
// 서버(server/extcams.mjs)가 모아 둔 런던·홍콩·싱가포르·핀란드·캘리포니아 교통 카메라 + EarthCam 정지화면.
// 수천 대라 처음부터 다 받지 않고, 지도가 그 지역에 가까이 갔을 때 보이는 범위만 받는다.
const EXTRA_PROVIDER: Record<string, string> = { tfl: 'London TfL', sg: 'Singapore LTA', hk: 'Hong Kong TD', fi: 'Finland Digitraffic', caltrans: 'Caltrans', earthcam: 'EarthCam', earthcamdir: 'EarthCam 색인', skyline: 'SkylineWebcams',
  no: 'Norway Vegvesen', ny511: '511NY', mn511: '511MN', drivebc: 'DriveBC', on511: '511 Ontario', ab511: '511 Alberta',
  ga511: '511GA', az511: 'AZ511', ct511: 'CTroads', id511: '511 Idaho', pa511: '511PA', livecams: 'YouTube 라이브' };
const WEBCAM_SRC = new Set(['earthcam', 'earthcamdir', 'skyline']);
const EARTHCAM_SRC = new Set(['earthcam', 'earthcamdir']);
let extraCams: CCTVData[] = [];
const extraIds = new Set<string>();
const extraDone = new Set<string>();
/** 서버 외부 카메라 DB 한 줄 → 지도·재생기가 쓰는 카메라 정보 (/api/cctv/extra·/api/cctv/catalog 공통) */
export type ExtraCamRow = { id: string; name: string; city: string; country: string; lat: number; lng: number; imageUrl?: string; videoUrl?: string; pageUrl?: string; embedUrl?: string; hlsUrl?: string; thumbnailUrl?: string; provider?: string; src: string; kind?: string; sniffOk?: boolean; addedAt?: number };
/** 새로 추가된 카메라로 보는 기간 — server/firstSeen.mjs NEW_SEC 와 같아야 한다 */
export const NEW_CAM_SEC = 3 * 86400;
/** 들어온 시각(초)이 최근 3일 안인지 */
export const isNewAt = (t?: number) => !!t && Date.now() / 1000 - t < NEW_CAM_SEC;
/** 목록에서 '새로 추가'로 표시할 카메라인지 */
export const isNewCam = (c: { addedAt?: number }) => isNewAt(c.addedAt);
export function toExtraCCTV(c: ExtraCamRow): CCTVData {
  const img = c.imageUrl?.startsWith('@sg:') ? `${import.meta.env.BASE_URL}api/cctv/img?sg=${c.imageUrl.slice(4)}`
    : c.imageUrl?.startsWith('@asia:') ? `${import.meta.env.BASE_URL}api/cctv/img?asia=${encodeURIComponent(c.imageUrl.slice(6))}` : c.imageUrl;
  return {
    id: c.id, name: c.name, city: c.city, country: c.country, lat: c.lat, lng: c.lng, embedUrl: c.embedUrl || '',
    imageUrl: img, videoUrl: c.videoUrl, pageUrl: c.pageUrl, provider: c.provider || EXTRA_PROVIDER[c.src] || c.src,
    ...(c.hlsUrl ? { hlsUrl: c.hlsUrl } : {}),
    ...(c.sniffOk ? { sniffOk: true } : {}),
    ...(c.addedAt ? { addedAt: c.addedAt } : {}),
    ...(c.src === 'livecams' ? { liveKind: c.kind || 'other' } : {}),
    // 관광 웹캠 출처(EarthCam·Skyline)만 웹캠, 나머지는 정부·도로청 교통 카메라.
    // livecams(전 세계 YouTube 라이브, 방송 중 확인됨)는 'youtube' 출처 → 장면(kind)으로 전경·교통·항만·동물·날씨·기타에 나뉜다
    // windy = 서버가 전 세계 Windy 웹캠을 통째로 받아 둔 것(2026-12-13) — 브라우저가 지역별로 50개씩 받던 것과 같은 재생(공식 타임랩스 플레이어)
    ...(c.src === 'windy' ? { type: 'webcam' as const, source: 'windy' as const, thumbnailUrl: c.thumbnailUrl } : c.src === 'livecams'
      ? { type: c.kind === 'traffic' ? 'traffic' as const : 'city' as const, source: 'youtube' as const }
      : { type: WEBCAM_SRC.has(c.src) ? 'city' as const : 'traffic' as const, source: c.src === 'skyline' ? 'skyline' as const : EARTHCAM_SRC.has(c.src) ? 'earthcam' as const : 'gov' as const }),
  };
}
/** 서버 DB 에서 온 카메라인지(지도 범위로 받은 것) — 전체 목록에서 브라우저 쪽 카메라와 겹치지 않게 */
export const isExtraCamId = (id: string) => extraIds.has(id);
/*
 * 지도를 여기저기 옮기면 받은 카메라가 끝없이 쌓였다(서버 DB 8만 대, 2026-12-13) → 아이패드 사파리 메모리 초과로 페이지가 다시 열림.
 * 한도를 넘으면 지금 보는 곳에서 먼 것부터 버리고 3/4 만 남긴다. 버린 지역은 다시 가면 새로 받는다.
 */
const EXTRA_MAX = LOW_MEMORY_DEVICE ? 12000 : 40000;
function trimExtraCams(lng: number, lat: number) {
  if (extraCams.length <= EXTRA_MAX) return;
  const keep = extraCams
    .map((c) => ({ c, d: (c.lat - lat) ** 2 + ((c.lng - lng) * Math.cos(lat * Math.PI / 180)) ** 2 }))
    .sort((a, b) => a.d - b.d)
    .slice(0, Math.floor(EXTRA_MAX * 0.75))
    .map((x) => x.c);
  extraCams = keep;
  extraIds.clear();
  for (const c of keep) extraIds.add(c.id);
  extraDone.clear();
}
/*
 * CCTV 를 끄면 지도를 옮기며 받아 둔 카메라(서버 DB·Windy)를 버린다 (2026-12-13).
 * 예전엔 끄면 지도 점만 숨기고 받은 목록(PC 최대 4만 대)은 그대로 들고 있어, 안 보는데도 메모리를 차지했다.
 * 고정 목록(직접 고른 1,669대)·국내 ITS 는 사건 카드의 '근처 CCTV'가 쓰므로 남긴다. 다시 켜면 보는 곳부터 새로 받는다.
 */
export function releaseDynamicCams(): void {
  if (!windyCams.length && !extraCams.length) return;
  windyCams = [];
  windyCache.clear();
  _bootstrapped = false;
  extraCams = [];
  extraIds.clear();
  extraDone.clear();
  notifyListeners();
}
/** 보이는 범위(서·남·동·북, 도)의 외부 CCTV 를 받아 합친다. 1도 격자 단위로 한 번만 받는다 */
export async function loadExtraCams(w: number, s: number, e: number, n: number): Promise<void> {
  if (PUBLIC) return loadPublicTiles(w, s, e, n);
  const key = [w, s, e, n].map((v) => Math.floor(v)).join(',');
  if (extraDone.has(key)) return;
  extraDone.add(key);
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}api/cctv/extra?bbox=${w},${s},${e},${n}&limit=1500`);
    if (!res.ok) { extraDone.delete(key); return; }
    const body = await res.json() as { items?: ExtraCamRow[] };
    ensureCamNames(body.items || []);
    let added = 0;
    for (const c of body.items || []) {
      if (extraIds.has(c.id)) continue;
      extraIds.add(c.id);
      extraCams.push(toExtraCCTV(c));
      added++;
    }
    if (added) { trimExtraCams((w + e) / 2, (s + n) / 2); extraCams = [...extraCams]; notifyListeners(); }
  } catch { extraDone.delete(key); }
}

// ── 공개판: 서버 대신 정적 지역 조각(data/cams/{위도칸}_{경도칸}.json.gz)을 읽는다 (2026-12-18) ──
// 조각 하나 = 2°×2° 안의 모든 카메라(라이브 먼저). 지도에는 조각마다 일부만 올리고(폰 메모리),
// 목록에서 고른 카메라는 resolvePublicCam 으로 그 조각에서 전체 정보를 찾는다.
const tileCache = new Map<string, Promise<ExtraCamRow[]>>();
function publicTile(key: string): Promise<ExtraCamRow[]> {
  let p = tileCache.get(key);
  if (!p) {
    p = fetchGzJson<{ items?: ExtraCamRow[] }>(`${PUBLIC_DATA}cams/${key}.json.gz`)
      .then((b) => b?.items || [])
      .catch(() => { tileCache.delete(key); return []; });
    tileCache.set(key, p);
    // 조각이 너무 많이 쌓이면 오래된 것부터 버린다(다시 필요하면 새로 받음)
    if (tileCache.size > 80) tileCache.delete(tileCache.keys().next().value as string);
  }
  return p;
}
/** 지도에 올릴 개수 — 한 조각(2°)에 교통 카메라 수천 대가 몰린 곳이 있어, 라이브는 다 싣고 나머지는 고르게 뽑는다 */
const PER_TILE_ON_MAP = LOW_MEMORY_DEVICE ? 250 : 700;
const MAX_TILES_PER_VIEW = 16;
async function loadPublicTiles(w: number, s: number, e: number, n: number): Promise<void> {
  const D = PUBLIC_TILE_DEG;
  const lngs: number[] = [];
  const east = w <= e ? e : e + 360; // 날짜변경선을 넘는 범위
  for (let x = Math.floor(w / D) * D; x <= east; x += D) lngs.push(((x + 180) % 360 + 360) % 360 - 180);
  const keys: { key: string; d: number }[] = [];
  const cLat = (s + n) / 2, cLng = (w + east) / 2;
  for (let y = Math.floor(s / D) * D; y <= n; y += D) for (const x of lngs) {
    const key = tileKeyOf(y + D / 2, x + D / 2);
    if (!extraDone.has(key)) keys.push({ key, d: (y + D / 2 - cLat) ** 2 + (x + D / 2 - cLng) ** 2 });
  }
  // 넓게 보고 있으면 화면 가운데 가까운 조각부터 몇 개만 — 가까이 가면 나머지도 받는다
  const pick = keys.sort((a, b) => a.d - b.d).slice(0, MAX_TILES_PER_VIEW);
  if (!pick.length) return;
  for (const { key } of pick) extraDone.add(key);
  const lists = await Promise.all(pick.map(({ key }) => publicTile(key)));
  ensureCamNames(lists.flat());
  let added = 0;
  for (const rows of lists) {
    const live = rows.filter((c) => c.src === 'livecams' || c.hlsUrl || (c.embedUrl && c.src !== 'windy'));
    const rest = rows.filter((c) => !live.includes(c));
    const room = Math.max(0, PER_TILE_ON_MAP - live.length);
    const step = rest.length / Math.max(room, 1);
    const chosen = [...live, ...(rest.length <= room ? rest : Array.from({ length: room }, (_, i) => rest[Math.floor(i * step)]))];
    for (const c of chosen) {
      if (extraIds.has(c.id)) continue;
      extraIds.add(c.id);
      extraCams.push(toExtraCCTV(c));
      added++;
    }
  }
  if (added) { trimExtraCams(cLng, cLat); extraCams = [...extraCams]; notifyListeners(); }
}
/** 공개판 목록에서 고른 카메라의 전체 정보(재생 주소 포함)를 그 지역 조각에서 찾는다 */
export async function resolvePublicCam(id: string, lat: number, lng: number): Promise<ExtraCamRow | null> {
  const rows = await publicTile(tileKeyOf(lat, lng));
  return rows.find((c) => c.id === id) ?? null;
}
/** 공개판 목록용 — 여러 조각에서 한꺼번에 찾기 */
export async function resolvePublicCams(list: { id: string; lat: number; lng: number }[]): Promise<ExtraCamRow[]> {
  const byTile = new Map<string, Set<string>>();
  for (const c of list) { const k = tileKeyOf(c.lat, c.lng); if (!byTile.has(k)) byTile.set(k, new Set()); byTile.get(k)!.add(c.id); }
  const out: ExtraCamRow[] = [];
  await Promise.all([...byTile].map(async ([k, ids]) => { for (const r of await publicTile(k)) if (ids.has(r.id)) out.push(r); }));
  return out;
}

// ── 국내 ITS CCTV (서버 feed 'krcctv', ITS_KEY 필요) — 국도 영상 주소의 토큰이 만료되므로 20분마다 새로 받는다 ──
let itsCams: CCTVData[] = [];
async function loadItsCams() {
  if (PUBLIC) return; // 국도 영상은 서버가 키를 붙여 받아 중계한다 — 공개판엔 없음
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}api/feeds/krcctv`);
    if (!res.ok) return;
    const body = await res.json() as { items?: { id: string; name: string; road: string; lat: number; lng: number; streamUrl: string }[] };
    itsCams = (body.items || []).map((c) => ({
      id: c.id, name: c.name, city: c.road, country: 'KR', lat: c.lat, lng: c.lng, embedUrl: '',
      hlsUrl: `${import.meta.env.BASE_URL}api/kr/hls?u=${encodeURIComponent(c.streamUrl)}`, type: 'traffic' as const, source: 'its' as const,
    }));
    rebuildSnapshot();
    notifyListeners();
  } catch { /* 키가 없거나 서버 오류면 국내 CCTV 없이 */ }
}
loadItsCams();
if (!PUBLIC) setInterval(loadItsCams, 20 * 60_000);

/** 유튜브 점검 결과를 받아 목록에 반영한 뒤 끝난다(실패해도 끝남) — 공유 주소로 카메라를 열 때 기다린다 */
export const ytStatusReady: Promise<void> = (async () => {
  try {
    const res = await fetch(PUBLIC ? `${PUBLIC_DATA}status.json` : `${import.meta.env.BASE_URL}api/cctv/status`);
    if (!res.ok) return;
    const body = await res.json();
    ytStatus = body.cameras || {};
    ytStatusSummary = body.summary || {};
    notifyListeners();
  } catch { /* 점검 결과가 없으면 원래 목록 그대로 */ }
})();

// Subscribe to windy cam updates
_listeners.push(() => {
  rebuildSnapshot();
});

export function getAllCCTVs(): CCTVData[] {
  return _allCCTVsSnapshot;
}

export function subscribeAllCCTVs(fn: () => void) {
  _listeners.push(fn);
  return () => {
    _listeners = _listeners.filter((f) => f !== fn);
  };
}

/** Returns just the static list (backwards compat) */
export function fetchCCTVs(): CCTVData[] {
  _lastError = null; _lastLatency = 0;
  return _allCCTVsSnapshot;
}

// ── 랜드마크 CCTV 판별 (2026-12-12) ──────────────────────
// 기본은 데이터의 type='landmark'. 단, 같은 명소를 비추는 형제 카메라가 city/webcam 으로 들어간 경우가 있어
// (예: Rainbow Bridge Cam 1·2 는 landmark, Cam 3 은 city) 이름에 널리 알려진 명소가 있으면 함께 랜드마크로 본다.
// 'Tower'·'Bridge'·'Square' 같은 일반어는 넣지 않는다 — 방송국 탑·동네 다리까지 잡힌다.
const LANDMARK_NAME_RE = new RegExp([
  'eiffel', 'colosseum', 'big ben', 'tower bridge', 'golden gate', 'statue of liberty', 'opera house',
  'times square', 'shibuya', 'mt\\.? ?fuji', 'mount fuji', '富士', 'osaka castle', '大阪城', 'castelul',
  'cathedral', 'basilica', 'acropolis', 'kremlin', 'sagrada', 'notre[- ]dame', 'tokyo tower', 'skytree',
  'rainbow bridge', 'gwangandaegyo', 'n seoul tower', 'gyeongbokgung', 'christ redeemer', 'redentor',
  'niagara', 'burj', 'marina bay', 'trevi', 'piazza san marco', 'brandenburg', 'matterhorn',
  'smeaton', 'lighthouse', 'shrine', 'temple', 'volcano', 'sakurajima',
].join('|'), 'i');

// 나라별 대표 랜드마크 목록(world-landmarks.tsv)과 대조해 찾은 카메라 → 명소 한글 이름
const _landmarkNameOf: Record<string, string> = { ...LANDMARK_OF, ...KR_SITE_LANDMARK_OF };
// LANDMARK_OF 에 명소가 적힌 카메라는 그 명소로(Windy 명소 카메라의 city 는 도시 이름이라 덮으면 명소와 끊긴다)
// lm-near-* 는 '근처 카메라'(NEAR_OF) 전용 — 명소를 바로 비추는 카메라로 세지 않는다(부르즈 할리파가 공사장 카메라로 '3대'이던 문제)
for (const c of [...LANDMARK_CCTVS, ...SITE_LANDMARK_CCTVS, ...OFFICIAL_LANDMARK_CCTVS]) if (!(c.id in _landmarkNameOf) && !c.id.startsWith('lm-near-')) _landmarkNameOf[c.id] = c.city;

// 도로 이름에 명소 낱말이 섞인 교통 카메라(홍콩 'Castle Peak Road' 등)가 금색 별로 뜨던 문제(2026-12-12 사용자 지적)
const ROAD_NAME_RE = /\b(rd|road|highway|hwy|interchange|expressway|motorway|tunnel|street|st|ave|avenue|bound|ramp|junction|i-\d+|sr \d+|us-?\d+)\b/i;
function isTrafficCam(cam: CCTVData): boolean {
  return cam.source === 'its' || cam.source === 'gov' || cam.type === 'traffic' || !!cam.categories?.includes('traffic') || ROAD_NAME_RE.test(cam.name);
}

export function isLandmarkCam(cam: CCTVData): boolean {
  if (cam.type === 'landmark') return true;
  // 교통 카메라는 명소 목록에 직접 연결된 것만(이름 낱말 맞추기는 하지 않음)
  if (isTrafficCam(cam)) return cam.id in LANDMARK_OF;
  return cam.id in _landmarkNameOf || LANDMARK_NAME_RE.test(cam.name);
}

/** CCTV 종류 (2026-12-12 레이어 선택) — 지도·근처 목록에서 종류별로 켜고 끈다.
 *  명소가 우선: 명소를 비추는 교통 카메라는 '명소'로 본다. */
export type CctvKind = 'landmark' | 'traffic' | 'port' | 'scenic' | 'animal' | 'webcam';
// 순서 = 화면의 토글 순서. '항만' 은 2026-12-18 사용자 요청(도로교통·항만·관광명소 필터)으로 전경에서 갈라냈다
export const CCTV_KINDS: { id: CctvKind; label: string; hint: string }[] = [
  { id: 'landmark', label: '관광명소', hint: '랜드마크를 비추는 카메라' },
  { id: 'traffic', label: '도로교통', hint: '도로·교통 기관이 공개한 카메라' },
  { id: 'port', label: '항만', hint: '항구·항만·마리나를 비추는 카메라' },
  { id: 'scenic', label: '전경', hint: '도시·풍경·바다·강·산을 넓게 비추는 공개 웹캠' },
  // '방송'(유튜브 여부 = 전송 방식) 은 2026-12-18 사용자 결정으로 없앴다 — 모든 종류를 '무엇을 비추는지'로만 나눈다.
  // 그때 '기타' 에 섞여 있던 동물 카메라를 따로 떼고, 남은 '기타' 는 알아보기 쉬운 이름으로 바꿨다
  { id: 'animal', label: '동물', hint: '야생동물·새 둥지·동물원·수족관을 비추는 카메라' },
  { id: 'webcam', label: '날씨·기타', hint: '기상 관측·공항·공사 현장·실내 등 그 밖의 카메라' },
];
/** 종류별 지도 점 색 — 지도·지도 위 토글·범례가 같은 색을 쓴다(2026-12-18 디자인 검토: 범례와 토글 이름·색이 달랐다) */
export const CCTV_KIND_COLOR: Record<CctvKind, string> = {
  landmark: '#FFD23F', traffic: '#00FF00', port: '#00FFFF', scenic: '#FF7EB6', animal: '#FF9F43', webcam: '#BB86FC',
};
// Windy 카테고리 중 '넓은 전경'으로 보는 것 — 기상(meteo)·공항·실내·수영장 등은 제외
const SCENIC_CATEGORIES = new Set([
  'city', 'landscape', 'coast', 'beach', 'mountain', 'lake', 'river', 'island',
  'square', 'village', 'building', 'park', 'forest', 'bay',
]);
// 라이브 카메라 장면 → 종류. EarthCam 의 유튜브 웹캠처럼 도시·바다·산 전경은 '전경', 도로는 '교통', 동물은 '동물', 날씨·공항 등은 '날씨·기타'
const LIVE_SCENIC = new Set(['city_music', 'city', 'street', 'beach', 'ski', 'mountain', 'river', 'lake', 'landmark', 'volcano']);
// 항만: 데이터에 항구 표시(type port·Windy harbor·라이브 harbor)가 있거나 이름이 항구·마리나. 香港(홍콩)의 '港' 은 제외
const PORT_NAME_RE = /\b(harbou?r|marina|seaport|port of)\b|hafen|항구|항만|(?<!香)港/i;
// 동물: 라이브 장면 wildlife·nest, Windy 동물 카테고리, 이름에 동물·둥지·동물원·수족관 낱말
const LIVE_ANIMAL = new Set(['wildlife', 'nest']);
const ANIMAL_NAME_RE = /\b(wildlife|animals?|zoo|aquarium|safari|nest(ing)?|eagles?|ospreys?|owls?|falcons?|storks?|herons?|penguins?|bears?|elephants?|giraffes?|pandas?|birds?|bird ?feeder)\b|야생|동물|둥지|수족관|動物|水族館/i;
function isAnimalCam(cam: CCTVData): boolean {
  return (!!cam.liveKind && LIVE_ANIMAL.has(cam.liveKind)) || !!cam.categories?.some((c) => c === 'animals' || c === 'zoo') || ANIMAL_NAME_RE.test(cam.name);
}
function isPortCam(cam: CCTVData): boolean {
  return cam.type === 'port' || cam.liveKind === 'harbor' || !!cam.categories?.includes('harbor') || PORT_NAME_RE.test(cam.name);
}
export function cctvKindOf(cam: CCTVData): CctvKind {
  if (isLandmarkCam(cam)) return 'landmark';
  // 도로 카메라 이름의 'Harbor Blvd' 같은 것은 항만이 아니다 → 교통 판정 뒤에 본다
  const road = cam.liveKind ? cam.liveKind === 'traffic' || cam.liveKind === 'railway'
    : cam.source === 'its' || cam.source === 'gov' || cam.type === 'traffic' || !!cam.categories?.includes('traffic');
  if (road) return 'traffic';
  if (isPortCam(cam)) return 'port';
  if (isAnimalCam(cam)) return 'animal';
  if (cam.liveKind) return LIVE_SCENIC.has(cam.liveKind) ? 'scenic' : 'webcam';
  if (cam.source === 'its' || cam.source === 'gov' || cam.type === 'traffic' || cam.categories?.includes('traffic')) return 'traffic';
  // SkylineWebcams·EarthCam(색인된 유튜브 웹캠 포함)은 관광지 전경 중심, Windy 는 카테고리로 판정
  if (cam.source === 'skyline' || cam.source === 'earthcam') return 'scenic';
  if (cam.type === 'city' || cam.categories?.some((c) => SCENIC_CATEGORIES.has(c))) return 'scenic';
  return 'webcam';
}

/** 대표 랜드마크에 연결된 카메라면 그 명소의 한글 이름(예: '에펠탑'), 아니면 null */
export function landmarkNameOf(cam: CCTVData): string | null {
  return _landmarkNameOf[cam.id] ?? null;
}

/** Get total count */
export function getCCTVCount(): number {
  return _allCCTVsSnapshot.length;
}

// CCTV 즐겨찾기는 providers/favorites.ts (계정별 서버 저장, 2026-12-18)

/** 명소 이름(WORLD_LANDMARKS.name) → 그 명소를 비추는 카메라 (2026-12-12 '주요 명소' 카드).
 *  바로 재생되는 것(유튜브·국내 실시간) → Windy → 정지화면 → 공식 페이지 연결 순. 재생 불가로 빠진 것은 제외. */
const playRank = (c: CCTVData) => (c.hlsUrl || c.knpsAlias || c.embedUrl?.includes('youtube.com/embed/') ? 0 : c.source === 'windy' ? 1 : c.imageUrl || c.videoUrl ? 2 : 3);
export function camsForLandmark(name: string): CCTVData[] {
  const lm = WORLD_LANDMARKS.find((l) => l.name === name);
  const dist = (c: CCTVData) => (lm ? distanceKm(lm.lat, lm.lng, c.lat, c.lng) : 0);
  // 같은 재생 방식이면 명소 바로 옆(1.5km 안) 카메라 먼저 — '광안대교'를 누르면 2.8km 떨어진 해운대가 먼저 나왔다(2026-12-23)
  const away = (c: CCTVData) => (dist(c) > 1.5 ? 1 : 0);
  const own = _allCCTVsSnapshot.filter((c) => _landmarkNameOf[c.id] === name).sort((a, b) => playRank(a) - playRank(b) || away(a) - away(b));
  if (own.length) return own;
  // 바로 비추는 카메라가 없으면 15km 안 주변 카메라(2026-12-19 — 폼페이·BGC 등이 목록에서 아예 안 보였다). 화면에 거리가 붙는다
  // 가까운 것부터(폼페이: 7.7km 캠이 13km 캠 뒤에 있었다)
  return _allCCTVsSnapshot.filter((c) => NEAR_OF[c.id]?.includes(name)).sort((a, b) => playRank(a) - playRank(b) || dist(a) - dist(b));
}

/** 도시 전경 묶음(2026-12-12 '주요 명소에 도시 전경도') — 명소 카메라가 아닌 전경(도시·바다·산 등) 카메라를 나라+도시로 모은다 */
export type ScenicCity = { cc: string; city: string; lat: number; lng: number; cams: CCTVData[] };
let _scenicFor: CCTVData[] | null = null;
let _scenic: ScenicCity[] = [];
export function scenicCities(): ScenicCity[] {
  if (_scenicFor === _allCCTVsSnapshot) return _scenic;
  const m = new Map<string, ScenicCity>();
  for (const c of _allCCTVsSnapshot) {
    const city = c.city?.trim();
    if (!city || !c.country) continue;
    const k = cctvKindOf(c);
    if (k !== 'scenic') continue;
    const key = `${c.country}|${city.toLowerCase()}`;
    // 외부 카메라는 나라를 'South Korea' 같은 이름으로 줄 때가 있다 — 2글자 코드만 대문자로, 이름은 그대로
    const g = m.get(key) ?? { cc: /^[a-z]{2}$/i.test(c.country) ? c.country.toUpperCase() : c.country, city, lat: c.lat, lng: c.lng, cams: [] };
    g.cams.push(c);
    m.set(key, g);
  }
  _scenic = [...m.values()].map((g) => ({ ...g, cams: g.cams.sort((a, b) => playRank(a) - playRank(b)) })).sort((a, b) => b.cams.length - a.cams.length);
  _scenicFor = _allCCTVsSnapshot;
  return _scenic;
}
