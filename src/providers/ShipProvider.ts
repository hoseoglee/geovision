import { fetchFeed, getFeedMeta } from './feedClient';

export interface ShipData {
  mmsi: string;
  name: string;
  lat: number;
  lng: number;
  heading: number;
  speed: number;
  /** 서버 feed 에 선종 정보가 없어 'unknown' 이 기본 (AIS static 이 붙으면 그때 분류) */
  shipType: 'cargo' | 'tanker' | 'passenger' | 'fishing' | 'military' | 'unknown';
  cog?: number;
  /** 이 선박의 마지막 AIS 수신 시각(ms, 서버 기준) */
  t?: number;
}

interface ShipItem {
  mmsi: string | number; name?: string; lat: number; lng: number;
  sog?: number; cog?: number; heading?: number; t?: number;
}

/** 화면 영역이 없을 때(멀리서 지구 전체를 볼 때) 그릴 최대 선박 수 — 최근 수신 순 */
export const SHIP_RENDER_CAP = 8000;

export function getProviderMeta() {
  return getFeedMeta('ships');
}

let lastShips: ShipData[] = [];

/** 마지막으로 받아 온 선박 목록 (상관분석·히트맵이 서버를 다시 부르지 않도록) */
export function getLastShips(): ShipData[] {
  return lastShips;
}

export interface ShipBBox { minLat: number; minLng: number; maxLat: number; maxLng: number }

/**
 * 서버 feed(api/feeds/ships, AIS 실시간)에서 선박을 읽는다.
 * bbox 를 주면 그 영역만, 없으면 전체 중 최근 수신 SHIP_RENDER_CAP 척.
 * 실패 시 빈 목록 — 시뮬레이션 폴백 없음.
 */
export async function fetchShips(bbox?: ShipBBox | null, limit?: number): Promise<ShipData[]> {
  // 서버가 범위로 거르고 limit 만큼 고르게 솎아서 보낸다(전체 2.6MB 를 받지 않게)
  const params = {
    bbox: bbox ? [bbox.minLat, bbox.minLng, bbox.maxLat, bbox.maxLng].map((v) => v.toFixed(3)).join(',') : undefined,
    limit: limit ? String(limit) : undefined,
  };
  const res = await fetchFeed<ShipItem>('ships', { params, ttlMs: 20_000 });
  let items = res.items.filter((s) => typeof s?.lat === 'number' && typeof s?.lng === 'number');
  if (!bbox && items.length > SHIP_RENDER_CAP) {
    items = [...items].sort((a, b) => (b.t ?? 0) - (a.t ?? 0)).slice(0, SHIP_RENDER_CAP);
  }
  const ships: ShipData[] = items.map((s) => {
    const hdg = s.heading !== undefined && s.heading !== 511 ? s.heading : (s.cog ?? 0);
    const mmsi = String(s.mmsi);
    return {
      mmsi,
      name: (s.name || '').trim() || `MMSI ${mmsi}`,
      lat: s.lat,
      lng: s.lng,
      heading: hdg,
      speed: s.sog ?? 0,
      cog: s.cog,
      t: s.t,
      shipType: 'unknown',
    };
  });
  lastShips = ships;
  return ships;
}
