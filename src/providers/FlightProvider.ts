import * as Cesium from 'cesium';
import { fetchFeed, getFeedMeta, type FeedStatusEntry } from './feedClient';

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
  /** 위치 출처 — 'OpenSky' 또는 대체 수집처('adsb.fi' · 'adsb.lol') */
  source?: string;
}

interface FlightItem {
  icao24: string; callsign: string; country: string | null; lat: number; lng: number;
  alt: number | null; velocity: number | null; heading: number | null; onGround: boolean; src?: string;
}

export function getProviderMeta() {
  return getFeedMeta('flights');
}

/** OpenSky 스냅샷이 이보다 오래되면 대체 수집(adsb.fi·adsb.lol)으로 넘어간다 — 서버 feeds-more.mjs 와 같은 기준 */
const OPENSKY_STALE_MS = 45 * 60_000;

export type FlightSourceKind = 'opensky' | 'fallback' | 'none';
let lastSource: { kind: FlightSourceKind; label: string; updatedAt: number | null } = { kind: 'none', label: 'OpenSky', updatedAt: null };

/** 지금 화면의 항공기가 어디서 왔는지 — "OpenSky" 또는 "adsb.fi 대체" */
export function getFlightSource() {
  return lastSource;
}

/** 피드 상태만으로 출처 표시를 정한다(레이어 목록용). OpenSky 가 묵었고 대체 수집이 돌고 있으면 대체 */
export function flightSourceFromStatus(st: Record<string, FeedStatusEntry> | null | undefined): { label: string; fallback: boolean } {
  const os = st?.flights;
  const alt = st?.flightsalt;
  const osFresh = !!os && os.count > 0 && Date.now() - (os.updatedAt || 0) < OPENSKY_STALE_MS;
  if (osFresh || !alt || alt.status === 'standby' || !alt.count) return { label: 'OpenSky', fallback: false };
  const src = /adsb\.lol/.test(alt.message || '') && !/adsb\.fi/.test(alt.message || '') ? 'adsb.lol' : 'adsb.fi';
  return { label: `${src} 대체`, fallback: true };
}

function toFlight(f: FlightItem, source: string): FlightData | null {
  if (typeof f?.lat !== 'number' || typeof f?.lng !== 'number') return null;
  return {
    icao24: f.icao24,
    country: f.country ?? undefined,
    callsign: typeof f.callsign === 'string' ? f.callsign.trim() : '',
    lat: f.lat,
    lng: f.lng,
    altitude: f.alt ?? 0,
    velocity: f.velocity ?? 0,
    heading: f.heading ?? 0,
    onGround: !!f.onGround,
    source,
  };
}

const NEAR_URL = `${import.meta.env.BASE_URL}api/flights/near`;
let nearCache: { key: string; at: number; items: FlightItem[]; source: string } | null = null;
async function fetchNear(center: { lat: number; lng: number }): Promise<{ items: FlightItem[]; source: string } | null> {
  const key = `${Math.round(center.lat)}_${Math.round(center.lng)}`;
  if (nearCache && nearCache.key === key && Date.now() - nearCache.at < 45_000) return nearCache;
  try {
    const res = await fetch(`${NEAR_URL}?lat=${center.lat.toFixed(2)}&lng=${center.lng.toFixed(2)}`, { signal: AbortSignal.timeout(25_000) });
    if (!res.ok) return null;
    const j = await res.json();
    nearCache = { key, at: Date.now(), items: Array.isArray(j.items) ? j.items : [], source: typeof j.source === 'string' ? j.source : 'adsb.fi' };
    return nearCache;
  } catch {
    return null;
  }
}

/**
 * 서버 feed(api/feeds/flights, 원천 OpenSky — 20분 주기라 실시간 아님)에서 항공기 위치를 읽는다.
 * OpenSky 가 429·장애로 비었거나 45분 넘게 묵었으면 대체 수집으로 넘어간다:
 *   서버가 붐비는 하늘 26곳을 훑은 flightsalt + (center 가 있으면) 지금 보는 화면 중심 반경 250해리 즉석 질의.
 * 실패 시 빈 목록 — 가짜 데이터로 채우지 않는다.
 */
export async function fetchFlights(
  center?: { lat: number; lng: number } | null,
  /** 지도가 보는 범위만(bbox) · 최대 개수(limit) — 없으면 전 세계 전체(재생·분석용) */
  view?: { bbox?: string; limit?: number } | null,
): Promise<FlightData[]> {
  const params = view ? { bbox: view.bbox, limit: view.limit ? String(view.limit) : undefined } : undefined;
  const res = await fetchFeed<FlightItem>('flights', { params, ttlMs: 60_000 });
  // 범위로 받으면 바다 위처럼 0대가 정상일 수 있어, 원천이 살아 있는지는 갱신 시각으로 본다
  const fresh = (view ? res.ok && (res.updatedAt || 0) > 0 : res.items.length > 0) && Date.now() - (res.updatedAt || 0) < OPENSKY_STALE_MS;
  if (fresh) {
    lastSource = { kind: 'opensky', label: 'OpenSky', updatedAt: res.updatedAt || null };
    return res.items.map((f) => toFlight(f, 'OpenSky')).filter((f): f is FlightData => !!f);
  }
  const [alt, near] = await Promise.all([
    fetchFeed<FlightItem>('flightsalt', { params, ttlMs: 60_000 }),
    center ? fetchNear(center) : Promise.resolve(null),
  ]);
  const byId = new Map<string, FlightData>();
  for (const f of alt.items) { const x = toFlight(f, f.src || 'adsb.fi'); if (x) byId.set(x.icao24 || `${x.lat},${x.lng}`, x); }
  // 화면 중심 질의가 더 최근이므로 같은 기체는 덮어쓴다
  for (const f of near?.items ?? []) { const x = toFlight(f, f.src || near!.source); if (x) byId.set(x.icao24 || `${x.lat},${x.lng}`, x); }
  if (byId.size === 0) {
    // 대체도 비었으면 묵은 OpenSky 라도(진짜 데이터) 보여 준다
    lastSource = { kind: res.items.length ? 'opensky' : 'none', label: 'OpenSky', updatedAt: res.updatedAt || null };
    return res.items.map((f) => toFlight(f, 'OpenSky')).filter((f): f is FlightData => !!f);
  }
  const srcs = new Set([...byId.values()].map((f) => f.source));
  const label = `${srcs.has('adsb.fi') ? 'adsb.fi' : [...srcs][0]} 대체`;
  lastSource = { kind: 'fallback', label, updatedAt: near ? Date.now() : (alt.updatedAt || null) };
  return [...byId.values()];
}

/** 화면 가운데가 가리키는 지표면 좌표(우주를 보고 있으면 카메라 바로 아래) — 대체 수집 질의 중심 */
export function flightViewCenter(viewer: Cesium.Viewer): { lat: number; lng: number } | null {
  if (viewer.isDestroyed()) return null;
  const c = viewer.scene.canvas;
  const hit = viewer.camera.pickEllipsoid(new Cesium.Cartesian2(c.clientWidth / 2, c.clientHeight / 2), viewer.scene.globe.ellipsoid);
  const carto = hit ? Cesium.Cartographic.fromCartesian(hit) : viewer.camera.positionCartographic;
  if (!carto) return null;
  return { lat: Cesium.Math.toDegrees(carto.latitude), lng: Cesium.Math.toDegrees(carto.longitude) };
}
