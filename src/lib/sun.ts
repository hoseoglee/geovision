/** 그곳이 지금 낮인지 밤인지 (2026-12-23) — 화면이 어두울 때 고장인지 밤인지 알 수 있게. 해의 높이를 계산하므로 시간대 자료가 필요 없다 */
export type SunState = 'day' | 'twilight' | 'night';

/** 해의 높이(도). 0 = 지평선 */
export function sunElevation(lat: number, lng: number, at = Date.now()): number {
  const r = Math.PI / 180;
  const n = at / 86400_000 - 10957.5; // 2000-01-01 12:00 UTC 부터의 날수
  const L = (280.46 + 0.9856474 * n) % 360;
  const g = ((357.528 + 0.9856003 * n) % 360) * r;
  const lon = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r;
  const eps = (23.439 - 0.0000004 * n) * r;
  const dec = Math.asin(Math.sin(eps) * Math.sin(lon));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lon), Math.cos(lon));
  const gmst = ((18.697374558 + 24.06570982441908 * n) % 24) * 15 * r;
  const ha = gmst + lng * r - ra;
  return Math.asin(Math.sin(lat * r) * Math.sin(dec) + Math.cos(lat * r) * Math.cos(dec) * Math.cos(ha)) / r;
}

export function sunState(lat: number, lng: number, at?: number): SunState {
  const e = sunElevation(lat, lng, at);
  return e > 0 ? 'day' : e > -8 ? 'twilight' : 'night';
}
