export interface TyphoonForecastPoint {
  lat: number;
  lng: number;
  time: string; // ISO string
}

export interface TyphoonData {
  name: string;
  category: number;
  lat: number;
  lng: number;
  windSpeed: number; // knots
  pressure: number;  // hPa
  forecastPath: TyphoonForecastPoint[];
}

const NOAA_URL = 'https://www.nhc.noaa.gov/CurrentSurges.json';

let _lastError: string | null = null;
let _lastLatency = 0;
let _updatedAt: number | null = null;

export function getProviderMeta() {
  return { simulated: false as const, error: _lastError, latency: _lastLatency, updatedAt: _updatedAt, source: 'NOAA NHC' };
}

/**
 * NOAA에서 활성 태풍 데이터를 가져옴.
 * 실패하거나 활성 태풍이 없으면 빈 목록 (가짜 태풍을 만들지 않는다).
 */
export async function fetchTyphoons(): Promise<TyphoonData[]> {
  const _start = Date.now();
  try {
    const res = await fetch(NOAA_URL, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) { _lastError = `HTTP ${res.status}`; _lastLatency = Date.now() - _start; return []; }

    const json = await res.json();
    const features: any[] = json?.features;
    if (!features || features.length === 0) { _lastError = null; _lastLatency = Date.now() - _start; _updatedAt = Date.now(); return []; }

    const typhoons: TyphoonData[] = [];
    for (const feature of features) {
      const props = feature.properties;
      const coords = feature.geometry?.coordinates;
      if (!coords) continue;

      typhoons.push({
        name: props?.STORMNAME || props?.name || 'UNKNOWN',
        category: props?.SSNUM ?? props?.category ?? 1,
        lat: coords[1],
        lng: coords[0],
        windSpeed: props?.MAXWIND ?? props?.wind ?? 65,
        pressure: props?.MINPRES ?? props?.pressure ?? 980,
        forecastPath: [],
      });
    }

    _lastError = null; _lastLatency = Date.now() - _start; _updatedAt = Date.now();
    return typhoons;
  } catch (e) {
    _lastError = e instanceof Error ? e.message : String(e); _lastLatency = Date.now() - _start;
    return [];
  }
}
