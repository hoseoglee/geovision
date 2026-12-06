import { fetchFeed, getFeedMeta } from './feedClient';

export interface MilAircraftData {
  hex: string;
  callsign: string;
  type: string;
  lat: number;
  lng: number;
  altitude: number; // feet (화면 표기 FL 용 — 서버는 m 로 줌)
  heading: number;
  /** 서버 feed 에 속도가 없으면 undefined */
  speed?: number; // knots
  squawk: string;
  category?: string;
}

interface MilItem {
  hex: string; callsign?: string; type?: string; lat: number; lng: number;
  alt?: number; heading?: number; squawk?: string;
}

/** 비상 스쿼크 코드 → 한국어 의미 */
export const SQUAWK_MEANING_KO: Record<string, string> = {
  '7700': '일반 비상',
  '7600': '무선 통신 두절',
  '7500': '납치(불법 간섭)',
};

export function getProviderMeta() {
  return getFeedMeta('mil');
}

export function getEmergencyMeta() {
  return getFeedMeta('emergency');
}

function toAircraft(items: MilItem[]): MilAircraftData[] {
  const out: MilAircraftData[] = [];
  for (const a of items) {
    if (typeof a?.lat !== 'number' || typeof a?.lng !== 'number') continue;
    out.push({
      hex: a.hex || '',
      callsign: (a.callsign || '').trim(),
      type: a.type || '미상',
      lat: a.lat,
      lng: a.lng,
      altitude: Math.round((a.alt ?? 0) / 0.3048),
      heading: a.heading ?? 0,
      squawk: a.squawk || '',
    });
  }
  return out;
}

/** 군용기 — 서버 feed(api/feeds/mil, 원천 adsb.lol, 2분 주기). 실패 시 빈 목록. */
export async function fetchMilAircraft(): Promise<MilAircraftData[]> {
  const res = await fetchFeed<MilItem>('mil', { ttlMs: 50_000 });
  return toAircraft(res.items);
}

/** 비상 스쿼크(7700/7600/7500) 항공기 — 서버 feed(api/feeds/emergency) */
export async function fetchEmergencyAircraft(): Promise<MilAircraftData[]> {
  const res = await fetchFeed<MilItem>('emergency', { ttlMs: 50_000 });
  return toAircraft(res.items);
}
