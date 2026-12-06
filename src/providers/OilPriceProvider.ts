export interface OilPriceData {
  date: string;
  brent: number;
  wti: number;
  timestamp: number;
}

export interface CurrentOilPrice {
  brent: number;
  wti: number;
  brentChange: number; // % change from previous day
  wtiChange: number;
  lastUpdated: number;
  series: OilPriceData[]; // last 90 days
  /** 데이터 출처 표기 (패널 배지) */
  source: string;
  /** 항상 false — 시뮬레이션 시세는 만들지 않는다 */
  simulated: false;
}

// v1 캐시에는 예전 가짜 시세(fallback)가 들어 있을 수 있어 키를 바꿔 버린다
const CACHE_KEY = 'geo-oil-cache-v2';
const CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

interface CacheEntry {
  data: CurrentOilPrice;
  fetchedAt: number;
}

function readCache(): CurrentOilPrice | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const entry: CacheEntry = JSON.parse(raw);
    if (Date.now() - entry.fetchedAt > CACHE_TTL_MS) return null;
    return entry.data;
  } catch {
    return null;
  }
}

function writeCache(data: CurrentOilPrice): void {
  try {
    const entry: CacheEntry = { data, fetchedAt: Date.now() };
    localStorage.setItem(CACHE_KEY, JSON.stringify(entry));
  } catch {
    // localStorage may be unavailable (e.g. private browsing / quota exceeded)
  }
}

interface AlphaVantageRow {
  date: string;
  value: string;
}

interface AlphaVantageResponse {
  data?: AlphaVantageRow[];
}

async function fetchCommodity(
  symbol: 'BRENT' | 'WTI',
  apiKey: string
): Promise<AlphaVantageRow[]> {
  const url =
    `https://www.alphavantage.co/query?function=${symbol}` +
    `&interval=daily&apikey=${apiKey}&outputsize=compact`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Alpha Vantage ${symbol} HTTP ${res.status}`);
  const json: AlphaVantageResponse = await res.json();
  if (!json.data || !Array.isArray(json.data)) {
    throw new Error(`Alpha Vantage ${symbol}: unexpected response format`);
  }
  return json.data;
}

function mergeToSeries(
  brentRows: AlphaVantageRow[],
  wtiRows: AlphaVantageRow[]
): OilPriceData[] {
  // Both arrays sorted newest-first; take up to 90 entries each
  const brentMap = new Map(
    brentRows
      .filter(r => r.value !== '.' && !isNaN(parseFloat(r.value)))
      .slice(0, 90)
      .map(r => [r.date, parseFloat(r.value)])
  );
  const wtiMap = new Map(
    wtiRows
      .filter(r => r.value !== '.' && !isNaN(parseFloat(r.value)))
      .slice(0, 90)
      .map(r => [r.date, parseFloat(r.value)])
  );

  // Keep only dates present in both series, in ascending order
  const dates = Array.from(brentMap.keys())
    .filter(d => wtiMap.has(d))
    .sort();

  return dates.map(date => ({
    date,
    brent: brentMap.get(date)!,
    wti: wtiMap.get(date)!,
    timestamp: new Date(date).getTime(),
  }));
}

// ── Public API ───────────────────────────────────────────────────────────────
/** 시세를 못 받으면 null (가짜 시세 금지 — 패널은 '데이터 없음' 상태) */
export async function fetchOilPrices(): Promise<CurrentOilPrice | null> {
  // 1. Cache hit
  const cached = readCache();
  if (cached) return cached;

  // 2. Alpha Vantage
  const apiKey: string | undefined = import.meta.env.VITE_ALPHA_VANTAGE_KEY;
  if (apiKey) {
    try {
      const [brentRows, wtiRows] = await Promise.all([
        fetchCommodity('BRENT', apiKey),
        fetchCommodity('WTI', apiKey),
      ]);

      const series = mergeToSeries(brentRows, wtiRows);
      if (series.length < 2) throw new Error('Insufficient data points from Alpha Vantage');

      const last = series[series.length - 1];
      const prev = series[series.length - 2];

      const result: CurrentOilPrice = {
        brent: last.brent,
        wti: last.wti,
        brentChange: Math.round(((last.brent - prev.brent) / prev.brent) * 10000) / 100,
        wtiChange: Math.round(((last.wti - prev.wti) / prev.wti) * 10000) / 100,
        lastUpdated: Date.now(),
        series,
        source: 'Alpha Vantage',
        simulated: false,
      };

      writeCache(result);
      return result;
    } catch (err) {
      console.warn('[OilPriceProvider] Alpha Vantage fetch failed:', err);
    }
  }

  return null;
}
