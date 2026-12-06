import { fetchFeed, getFeedMeta } from './feedClient';

export interface FlightData {
  icao24?: string;
  country?: string;
  callsign: string;
  lat: number;
  lng: number;
  altitude: number;
  velocity: number;
  heading: number;
  onGround: boolean;
}

interface FlightItem {
  icao24: string; callsign: string; country: string; lat: number; lng: number;
  alt: number; velocity: number; heading: number; onGround: boolean;
}

export function getProviderMeta() {
  return getFeedMeta('flights');
}

/**
 * 서버 feed(api/feeds/flights, 원천 OpenSky — 20분 주기라 실시간 아님)에서 항공기 위치를 읽는다.
 * 실패 시 빈 목록 — 가짜 데이터로 채우지 않는다.
 */
export async function fetchFlights(): Promise<FlightData[]> {
  const res = await fetchFeed<FlightItem>('flights', { ttlMs: 60_000 });
  const out: FlightData[] = [];
  for (const f of res.items) {
    if (typeof f?.lat !== 'number' || typeof f?.lng !== 'number') continue;
    out.push({
      icao24: f.icao24,
      country: f.country,
      callsign: typeof f.callsign === 'string' ? f.callsign.trim() : '',
      lat: f.lat,
      lng: f.lng,
      altitude: f.alt ?? 0,
      velocity: f.velocity ?? 0,
      heading: f.heading ?? 0,
      onGround: !!f.onGround,
    });
  }
  return out;
}
