import {
  twoline2satrec,
  propagate,
  gstime,
  eciToGeodetic,
  SatRec,
} from 'satellite.js';
import { fetchFeed, getFeedMeta } from './feedClient';

export type SensorType = 'optical' | 'radar' | 'sigint' | 'weather' | 'comms';

export interface SatelliteData {
  name: string;
  noradId: string;
  lat: number;
  lng: number;
  alt: number;
  satrec?: SatRec;
  sensorHalfAngleDeg?: number;
  sensorType?: SensorType;
}

// 알려진 위성의 센서 데이터베이스 (NORAD ID → 센서 정보)
export const SATELLITE_SENSOR_DB: Record<string, { type: SensorType; halfAngleDeg: number }> = {
  '25544': { type: 'optical', halfAngleDeg: 30 },  // ISS
  '20580': { type: 'optical', halfAngleDeg: 5 },   // Hubble Space Telescope
  '39634': { type: 'radar',   halfAngleDeg: 20 },  // Sentinel-1A
  '44087': { type: 'radar',   halfAngleDeg: 20 },  // Sentinel-1B
  '40697': { type: 'optical', halfAngleDeg: 15 },  // Sentinel-2A
  '42063': { type: 'optical', halfAngleDeg: 15 },  // Sentinel-2B
  '41866': { type: 'weather', halfAngleDeg: 50 },  // GOES-16
  '43226': { type: 'weather', halfAngleDeg: 50 },  // GOES-17
  '43013': { type: 'weather', halfAngleDeg: 50 },  // NOAA-20
  '33591': { type: 'weather', halfAngleDeg: 50 },  // NOAA-19
  '28654': { type: 'weather', halfAngleDeg: 50 },  // MetOp-A
  '38771': { type: 'weather', halfAngleDeg: 50 },  // MetOp-B
  '43689': { type: 'weather', halfAngleDeg: 50 },  // MetOp-C
  '37849': { type: 'optical', halfAngleDeg: 2 },   // Pleiades-1A
  '38755': { type: 'optical', halfAngleDeg: 2 },   // Pleiades-1B
  '49044': { type: 'optical', halfAngleDeg: 2 },   // Pleiades Neo 3
  '49396': { type: 'optical', halfAngleDeg: 2 },   // Pleiades Neo 4
  '43106': { type: 'sigint',  halfAngleDeg: 45 },  // Zuma (classified)
  '43657': { type: 'sigint',  halfAngleDeg: 45 },  // NROL-71
};

interface TleItem { noradId: string | number; name: string; line1: string; line2: string }

export function getProviderMeta() {
  return getFeedMeta('tle');
}

/**
 * satrec + Date → 위경도/고도 계산
 */
export function propagateSatellite(
  satrec: SatRec,
  date: Date,
): { lat: number; lng: number; alt: number } | null {
  const posVel = propagate(satrec, date);
  if (
    typeof posVel.position === 'boolean' ||
    posVel.position === undefined
  ) {
    return null;
  }

  const gmst = gstime(date);
  const geo = eciToGeodetic(posVel.position, gmst);

  const lat = (geo.latitude * 180) / Math.PI;
  const lng = (geo.longitude * 180) / Math.PI;
  const alt = geo.height; // km

  return { lat, lng, alt };
}

// TLE 는 하루 1회 갱신 — 같은 updatedAt 이면 satrec 을 다시 만들지 않는다
let satrecCache: { updatedAt: number; list: { name: string; noradId: string; satrec: SatRec }[] } | null = null;

/**
 * 서버 feed(api/feeds/tle, 원천 SatNOGS)의 TLE 로 현재 위치를 계산한다 (satellite.js SGP4).
 * 실패 시 빈 목록.
 */
export async function fetchSatellites(): Promise<SatelliteData[]> {
  const res = await fetchFeed<TleItem>('tle', { ttlMs: 6 * 3600_000 });
  if (!satrecCache || satrecCache.updatedAt !== res.updatedAt || satrecCache.list.length === 0) {
    const list: { name: string; noradId: string; satrec: SatRec }[] = [];
    for (const t of res.items) {
      if (!t?.line1 || !t?.line2) continue;
      try {
        const satrec = twoline2satrec(t.line1, t.line2);
        const noradId = String(t.noradId ?? t.line1.substring(2, 7)).trim();
        list.push({ name: String(t.name ?? noradId).trim(), noradId, satrec });
      } catch {
        // 개별 TLE 파싱 실패 시 스킵
      }
    }
    satrecCache = { updatedAt: res.updatedAt, list };
  }
  const now = new Date();
  const satellites: SatelliteData[] = [];
  for (const { name, noradId, satrec } of satrecCache.list) {
    const pos = propagateSatellite(satrec, now);
    if (!pos || !isFinite(pos.lat) || !isFinite(pos.lng) || !isFinite(pos.alt)) continue;
    satellites.push({ name, noradId, lat: pos.lat, lng: pos.lng, alt: pos.alt, satrec });
  }
  return satellites;
}
