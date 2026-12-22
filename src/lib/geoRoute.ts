/**
 * 장소 검색·길찾기 (2026-12-18 사용자 요청: "검색, 길찾기 기능도 넣어서 해당 검색 위치 부근이나 경로상의 카메라들 리스트를 보여주게").
 * 서버 없이 브라우저에서 바로 부른다 — 공개판(Vercel)도 hermes 도 같은 코드.
 *  - 지명 검색: OpenStreetMap Nominatim(무료, 키 없음, 초당 1회 정책 → 사용자가 누를 때만). 막히면 Photon(komoot)으로.
 *  - 경로: OSRM 공개 서버(무료, 자동차 경로).
 */
import type { CCTVData } from '@/providers/CCTVProvider';

export interface Place { name: string; detail: string; lat: number; lng: number }
export interface RouteResult { coords: [number, number][]; km: number; minutes: number }

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
const PHOTON = 'https://photon.komoot.io/api/';
const OSRM = 'https://router.project-osrm.org/route/v1/driving/';

async function getJson<T>(url: string, ms = 12_000): Promise<T> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), ms);
  try {
    const res = await fetch(url, { signal: ac.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json() as T;
  } finally { clearTimeout(timer); }
}

/** 같은 이름이 300m 안에 겹치는 후보(건물·도로·구역으로 따로 잡힌 같은 곳)는 하나만 */
function dedupe(list: Place[]): Place[] {
  const out: Place[] = [];
  for (const p of list) {
    if (out.some((o) => o.name === p.name && hav(o.lat, o.lng, p.lat, p.lng) < 0.3)) continue;
    out.push(p);
  }
  return out;
}

/** 지명·주소 → 후보 장소(최대 5곳) */
export async function geocode(q: string, lang: string): Promise<Place[]> {
  return dedupe(await geocodeRaw(q, lang));
}
async function geocodeRaw(q: string, lang: string): Promise<Place[]> {
  const query = q.trim();
  if (!query) return [];
  try {
    type N = { display_name: string; name?: string; lat: string; lon: string };
    const rows = await getJson<N[]>(`${NOMINATIM}?format=jsonv2&limit=5&accept-language=${encodeURIComponent(lang)}&q=${encodeURIComponent(query)}`);
    if (rows.length) {
      return rows.map((r) => {
        const parts = r.display_name.split(',').map((s) => s.trim());
        return { name: r.name || parts[0], detail: parts.slice(1).filter((s) => !/^(지하|B)?[\d\s-]+$/i.test(s)).slice(0, 3).join(', '), lat: +r.lat, lng: +r.lon };
      });
    }
  } catch { /* Nominatim 막힘·시간 초과 → Photon */ }
  type P = { features: { geometry: { coordinates: [number, number] }; properties: Record<string, string | undefined> }[] };
  const body = await getJson<P>(`${PHOTON}?limit=5&q=${encodeURIComponent(query)}`);
  return body.features.map((f) => {
    const p = f.properties;
    const detail = [p.street, p.district || p.locality, p.city, p.state, p.country].filter(Boolean).join(', ');
    return { name: p.name || p.street || p.city || query, detail, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] };
  });
}

/** 자동차 경로 (좌표는 [경도, 위도]) */
export async function findRoute(a: { lat: number; lng: number }, b: { lat: number; lng: number }): Promise<RouteResult> {
  type O = { code: string; routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[] };
  const body = await getJson<O>(`${OSRM}${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`, 20_000);
  const r = body.routes?.[0];
  if (body.code !== 'Ok' || !r) throw new Error(body.code || 'NoRoute');
  return { coords: r.geometry.coordinates, km: r.distance / 1000, minutes: r.duration / 60 };
}

const RAD = Math.PI / 180;
function hav(aLat: number, aLng: number, bLat: number, bLng: number) {
  const dLat = (bLat - aLat) * RAD, dLng = (bLng - aLng) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 경로를 everyKm 간격 점으로 — 그 점들 주변 카메라를 미리 받아 온다. 점은 max 개를 넘지 않게 간격을 넓힌다 */
export function samplePoints(coords: [number, number][], km: number, everyKm = 40, max = 12): { lat: number; lng: number }[] {
  const step = Math.max(everyKm, km / max);
  const out: { lat: number; lng: number }[] = [];
  let acc = step; // 출발점부터 넣는다
  for (let i = 0; i < coords.length; i++) {
    if (i > 0) acc += hav(coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]);
    if (acc >= step || i === coords.length - 1) { out.push({ lat: coords[i][1], lng: coords[i][0] }); acc = 0; }
  }
  return out;
}

export interface AlongCam { cam: CCTVData; offKm: number; alongKm: number }

/**
 * 경로에서 bufferKm 안쪽 카메라 → 출발점에서 가까운 순서.
 * 각 카메라마다 경로 선분까지의 최단거리를 구한다(카메라 위도 기준 평면 근사 — 수 km 안쪽이라 충분히 정확).
 */
export function camsAlongRoute(cams: CCTVData[], coords: [number, number][], bufferKm: number): AlongCam[] {
  if (coords.length < 2) return [];
  // 너무 촘촘한 꼭짓점은 줄인다(150m 미만 간격) — 계산량 절약
  const pts: [number, number][] = [coords[0]];
  const cum: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    const p = pts[pts.length - 1];
    const d = hav(p[1], p[0], coords[i][1], coords[i][0]);
    if (d < 0.15 && i < coords.length - 1) continue;
    pts.push(coords[i]);
    cum.push(cum[cum.length - 1] + d);
  }
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const [x, y] of pts) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  const padLat = bufferKm / 111;
  const padLng = bufferKm / (111 * Math.max(0.2, Math.cos(((s + n) / 2) * RAD)));
  const out: AlongCam[] = [];
  for (const cam of cams) {
    const { lat, lng } = cam;
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    if (lat < s - padLat || lat > n + padLat || lng < w - padLng || lng > e + padLng) continue;
    const kx = 111.32 * Math.cos(lat * RAD), ky = 110.57;
    let best = Infinity, bestAlong = 0;
    for (let i = 1; i < pts.length; i++) {
      const ax = (pts[i - 1][0] - lng) * kx, ay = (pts[i - 1][1] - lat) * ky;
      const bx = (pts[i][0] - lng) * kx, by = (pts[i][1] - lat) * ky;
      // 빠른 거르기: 선분 양 끝이 모두 버퍼 바깥 같은 쪽이면 건너뛴다
      if ((ax > bufferKm && bx > bufferKm) || (ax < -bufferKm && bx < -bufferKm) || (ay > bufferKm && by > bufferKm) || (ay < -bufferKm && by < -bufferKm)) continue;
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const tt = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      const px = ax + tt * dx, py = ay + tt * dy;
      const d = Math.sqrt(px * px + py * py);
      if (d < best) { best = d; bestAlong = cum[i - 1] + tt * (cum[i] - cum[i - 1]); }
    }
    if (best <= bufferKm) out.push({ cam, offKm: best, alongKm: bestAlong });
  }
  return out.sort((a, b) => a.alongKm - b.alongKm);
}
