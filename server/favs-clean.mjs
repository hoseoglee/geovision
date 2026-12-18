// 즐겨찾기 목록 검사 — hermes 서버(server/favorites.mjs)와 공개판(Vercel api/favorites.js)이 같이 쓴다.
// 공개판에는 scripts/deploy-public.sh 가 lib/favs.js 로 복사해 올린다(원본은 이 파일 하나)
export const FAV_MAX = 300;
const str = (v, n) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

export function cleanFavs(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const f of list) {
    if (!f || typeof f !== 'object') continue;
    const id = str(f.id, 160);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    // 카메라 정보는 화면이 다시 열 때만 쓴다 — 너무 큰 것은 버린다(이름·위치만으로도 다시 찾는다)
    let cam;
    if (f.cam && typeof f.cam === 'object') {
      const s = JSON.stringify(f.cam);
      if (s.length <= 4000) cam = JSON.parse(s);
    }
    out.push({
      id, name: str(f.name, 300), city: str(f.city, 120), country: str(f.country, 60),
      lat: num(f.lat), lng: num(f.lng), at: num(f.at) ?? Date.now(), ...(cam ? { cam } : {}),
    });
    if (out.length >= FAV_MAX) break;
  }
  return out;
}
