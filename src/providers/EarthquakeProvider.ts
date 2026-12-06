import { fetchFeed, getFeedMeta } from './feedClient';

export interface EarthquakeData {
  id: string;
  magnitude: number;
  place: string;
  lat: number;
  lng: number;
  depth: number;
  time: number;
  url?: string;
  tsunami?: number | boolean;
  alert?: string | null;
}

interface QuakeItem {
  id: string; mag: number; place: string; lat: number; lng: number; depth: number;
  time: number; url?: string; tsunami?: number | boolean; alert?: string | null;
}

export function getProviderMeta() {
  return getFeedMeta('quakes');
}

/** 서버 feed(api/feeds/quakes, 원천 USGS M2.5+, 5분 주기) */
export async function fetchEarthquakes(): Promise<EarthquakeData[]> {
  const res = await fetchFeed<QuakeItem>('quakes', { ttlMs: 120_000 });
  const out: EarthquakeData[] = [];
  for (const q of res.items) {
    if (typeof q?.lat !== 'number' || typeof q?.lng !== 'number') continue;
    out.push({
      id: String(q.id ?? ''),
      magnitude: q.mag ?? 0,
      place: q.place ?? '',
      lat: q.lat,
      lng: q.lng,
      depth: q.depth ?? 0,
      time: q.time ?? 0,
      url: q.url,
      tsunami: q.tsunami,
      alert: q.alert ?? null,
    });
  }
  return out;
}
