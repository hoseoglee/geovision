export interface WildfireData {
  lat: number;
  lng: number;
  brightness: number;
  confidence: string;
  acq_date: string;
  acq_time: string;
  satellite: string;
}

const FIRMS_URL =
  'https://firms.modaps.eosdis.nasa.gov/api/country/csv/VIIRS_SNPP_NRT/world/1';

let _lastError: string | null = null;
let _lastLatency = 0;
let _updatedAt: number | null = null;

export function getProviderMeta() {
  return { simulated: false as const, error: _lastError, latency: _lastLatency, updatedAt: _updatedAt, source: 'NASA FIRMS' };
}

function parseCsv(text: string): WildfireData[] {
  const lines = text.split('\n');
  if (lines.length < 2) return [];

  const header = lines[0].split(',');
  const latIdx = header.indexOf('latitude');
  const lngIdx = header.indexOf('longitude');
  const brightIdx = header.indexOf('bright_ti4');
  const confIdx = header.indexOf('confidence');
  const dateIdx = header.indexOf('acq_date');
  const timeIdx = header.indexOf('acq_time');
  const satIdx = header.indexOf('satellite');

  if (latIdx < 0 || lngIdx < 0) return [];

  const results: WildfireData[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',');
    if (cols.length < header.length) continue;

    const lat = parseFloat(cols[latIdx]);
    const lng = parseFloat(cols[lngIdx]);
    if (isNaN(lat) || isNaN(lng)) continue;

    results.push({
      lat,
      lng,
      brightness: parseFloat(cols[brightIdx]) || 300,
      confidence: cols[confIdx] || 'nominal',
      acq_date: cols[dateIdx] || '',
      acq_time: cols[timeIdx] || '',
      satellite: cols[satIdx] || 'VIIRS',
    });
  }

  return results;
}

/**
 * NASA FIRMS에서 최근 24시간 산불 핫스팟 데이터 조회.
 * 실패 시 빈 목록 (가짜 열점을 만들지 않는다).
 */
export async function fetchWildfires(): Promise<WildfireData[]> {
  const _start = Date.now();
  try {
    const res = await fetch(FIRMS_URL, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) { _lastError = `HTTP ${res.status}`; _lastLatency = Date.now() - _start; return []; }

    const text = await res.text();
    const fires = parseCsv(text);

    if (fires.length === 0) { _lastError = '응답에 열점 데이터 없음'; _lastLatency = Date.now() - _start; return []; }

    // confidence 높은 순으로 정렬, 상위 200개만
    fires.sort((a, b) => {
      const order: Record<string, number> = { high: 0, nominal: 1, low: 2 };
      const oa = order[a.confidence] ?? 1;
      const ob = order[b.confidence] ?? 1;
      if (oa !== ob) return oa - ob;
      return b.brightness - a.brightness;
    });

    _lastError = null; _lastLatency = Date.now() - _start; _updatedAt = Date.now();
    return fires.slice(0, 200);
  } catch (e) {
    _lastError = e instanceof Error ? e.message : String(e); _lastLatency = Date.now() - _start;
    return [];
  }
}
