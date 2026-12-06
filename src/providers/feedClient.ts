/**
 * GeoVision 서버 feed 공통 클라이언트 (2026-12-06)
 *
 * 브라우저가 외부 API(OpenSky·aisstream·celestrak 등)를 직접 부르지 않고
 * 서버가 모아 둔 `api/feeds/<name>` 만 읽는다. 실패하면 빈 목록 + 오류를 돌려주고
 * 절대 가짜 데이터로 채우지 않는다.
 */

export interface FeedResponse<T> {
  updatedAt: number;
  source: string;
  ok: boolean;
  error?: string;
  items: T[];
}

export interface FeedMeta {
  /** 항상 false — 시뮬레이션 데이터는 더 이상 만들지 않는다 (호환용 필드) */
  simulated: false;
  error: string | null;
  latency: number;
  /** 서버가 원천에서 마지막으로 받아 온 시각(ms) */
  updatedAt: number | null;
  source: string | null;
  count: number;
}

export interface FeedStatusEntry {
  ok: boolean;
  updatedAt: number;
  count: number;
  error?: string;
  source: string;
  intervalSec: number;
  /** ok | error | needs_key | partial — 키가 없는 피드는 needs_key */
  status?: string;
  message?: string;
}

const BASE = `${import.meta.env.BASE_URL}api/`;
const TIMEOUT_MS = 25_000;

const metas = new Map<string, FeedMeta>();
const cache = new Map<string, { at: number; data: FeedResponse<unknown> }>();
const inflight = new Map<string, Promise<FeedResponse<unknown>>>();
/** 마지막으로 성공한 응답 (실패 시에도 '진짜였던' 최근 데이터는 유지) */
const lastGood = new Map<string, FeedResponse<unknown>>();

function emptyMeta(): FeedMeta {
  return { simulated: false, error: null, latency: 0, updatedAt: null, source: null, count: 0 };
}

export function getFeedMeta(name: string): FeedMeta {
  return metas.get(name) ?? emptyMeta();
}

export function feedUrl(name: string, params?: Record<string, string | undefined>): string {
  const qs = params
    ? Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== '')
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v as string)}`)
        .join('&')
    : '';
  return `${BASE}feeds/${name}${qs ? `?${qs}` : ''}`;
}

/**
 * feed 하나를 읽는다. ttlMs 안의 반복 호출은 캐시, 동시 호출은 하나로 합친다.
 * 실패 시: 같은 URL 의 마지막 성공 응답이 있으면 그것(진짜 데이터, updatedAt 그대로), 없으면 빈 목록.
 */
export async function fetchFeed<T>(
  name: string,
  opts: { params?: Record<string, string | undefined>; ttlMs?: number } = {},
): Promise<FeedResponse<T>> {
  const url = feedUrl(name, opts.params);
  const ttl = opts.ttlMs ?? 0;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttl) return hit.data as FeedResponse<T>;
  const running = inflight.get(url);
  if (running) return running as Promise<FeedResponse<T>>;

  const p = (async (): Promise<FeedResponse<unknown>> => {
    const start = Date.now();
    const meta = { ...getFeedMeta(name) };
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as Partial<FeedResponse<unknown>>;
      const items = Array.isArray(json.items) ? json.items : [];
      const data: FeedResponse<unknown> = {
        updatedAt: typeof json.updatedAt === 'number' ? json.updatedAt : 0,
        source: typeof json.source === 'string' ? json.source : name,
        ok: json.ok !== false,
        error: json.error,
        items,
      };
      cache.set(url, { at: Date.now(), data });
      lastGood.set(url, data);
      metas.set(name, {
        simulated: false,
        error: data.ok ? null : (data.error || '원천 수집 실패'),
        latency: Date.now() - start,
        updatedAt: data.updatedAt || null,
        source: data.source,
        count: items.length,
      });
      return data;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const prev = lastGood.get(url);
      metas.set(name, { ...meta, simulated: false, error: msg, latency: Date.now() - start });
      return prev ?? { updatedAt: 0, source: name, ok: false, error: msg, items: [] };
    } finally {
      inflight.delete(url);
    }
  })();
  inflight.set(url, p);
  return p as Promise<FeedResponse<T>>;
}

let statusCache: { at: number; data: Record<string, FeedStatusEntry> } | null = null;
let statusInflight: Promise<Record<string, FeedStatusEntry> | null> | null = null;

/** api/feeds/status — feed 별 출처·갱신 시각. 실패 시 null */
export async function fetchFeedStatus(ttlMs = 30_000): Promise<Record<string, FeedStatusEntry> | null> {
  if (statusCache && Date.now() - statusCache.at < ttlMs) return statusCache.data;
  if (statusInflight) return statusInflight;
  statusInflight = (async () => {
    try {
      const res = await fetch(`${BASE}feeds/status`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) return statusCache?.data ?? null;
      const json = await res.json();
      const feeds = (json && typeof json.feeds === 'object' && json.feeds) || {};
      statusCache = { at: Date.now(), data: feeds };
      return feeds as Record<string, FeedStatusEntry>;
    } catch {
      return statusCache?.data ?? null;
    } finally {
      statusInflight = null;
    }
  })();
  return statusInflight;
}

export function getCachedFeedStatus(): Record<string, FeedStatusEntry> | null {
  return statusCache?.data ?? null;
}

/** "N분 전" 한국어 상대 시각 */
export function agoKo(ts: number | null | undefined): string {
  if (!ts) return '—';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  return `${Math.floor(s / 86400)}일 전`;
}

export function fmtTimeKo(ts: number | string | null | undefined): string {
  if (ts === null || ts === undefined || ts === '') return '—';
  const d = typeof ts === 'number' ? new Date(ts) : new Date(ts);
  if (isNaN(d.getTime())) return String(ts);
  return d.toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
