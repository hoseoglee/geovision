// 한국 시도·시군구 중심 좌표표(server/kr-regions.json) 생성기 — 재난문자 송출지역·특보구역을 지도 좌표로 바꾸는 데 쓴다.
// 원천: vuski/admdongkor 행정동 경계(ver20250101, 통계청 행정동 기준 GeoJSON)
//   curl -sLo /tmp/hjd.geojson https://raw.githubusercontent.com/vuski/admdongkor/master/ver20250101/HangJeongDong_ver20250101.geojson
//   node scripts/build-kr-regions.mjs /tmp/hjd.geojson
// 각 행정동 다각형의 면적가중 중심을 모아 시군구·시도 중심을 계산한다(면적가중 → 섬·바다 쪽으로 쏠리지 않게).
// 2026 개편(전남광주통합특별시, 인천 제물포·영종·서해·검단구)은 행정동 묶음으로 새 구역을 만든다.
import fs from 'node:fs';
import path from 'node:path';

const src = process.argv[2];
if (!src) { console.error('usage: node scripts/build-kr-regions.mjs <HangJeongDong.geojson>'); process.exit(1); }
const gj = JSON.parse(fs.readFileSync(src, 'utf8'));

function ringStats(ring) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0, n = ring.length; i < n - 1; i++) {
    const [x0, y0] = ring[i], [x1, y1] = ring[i + 1];
    const f = x0 * y1 - x1 * y0; a += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
  }
  a /= 2; return a ? { a: Math.abs(a), x: cx / (6 * a), y: cy / (6 * a) } : null;
}
function featStats(g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  let A = 0, X = 0, Y = 0;
  for (const p of polys) { const s = ringStats(p[0]); if (s) { A += s.a; X += s.x * s.a; Y += s.y * s.a; } }
  return A ? { a: A, x: X / A, y: Y / A } : null;
}
const acc = new Map(); // key → {a,x,y}
const add = (key, s) => { const o = acc.get(key) || { a: 0, x: 0, y: 0 }; o.x += s.x * s.a; o.y += s.y * s.a; o.a += s.a; acc.set(key, o); };

const INCHEON = {
  제물포구: (sgg, dong) => sgg === '동구' || (sgg === '중구' && !/^(영종|운서|용유)/.test(dong)),
  영종구: (sgg, dong) => sgg === '중구' && /^(영종|운서|용유)/.test(dong),
  검단구: (sgg, dong) => sgg === '서구' && /^(검단|불로대곡|원당|당하|오류왕길|마전|아라)/.test(dong),
  서해구: (sgg, dong) => sgg === '서구' && !/^(검단|불로대곡|원당|당하|오류왕길|마전|아라)/.test(dong),
};
const MERGED = '전남광주통합특별시';

for (const f of gj.features) {
  const p = f.properties; const s = featStats(f.geometry); if (!s) continue;
  const sido = p.sidonm, sgg = String(p.sggnm).replace(/\s+/g, ''), dong = String(p.adm_nm).split(' ').pop();
  add(`S|${sido}`, s);
  add(`G|${sido}|${sgg}`, s);
  // "청주시상당구" → 상위 "청주시" 도 따로 둔다(송출지역이 시 단위로만 올 때)
  const m = sgg.match(/^(.+?시)(.+구)$/); if (m) add(`G|${sido}|${m[1]}`, s);
  if (sido === '전라남도' || sido === '광주광역시') {
    add(`S|${MERGED}`, s);
    // 통합시 아래 옛 광주 자치구는 이름이 겹친다(동구·서구·남구·북구) — 옛 광주 구는 "광주" 접두로도 둔다
    add(`G|${MERGED}|${sido === '광주광역시' ? '광주' : ''}${sgg}`, s);
    if (sido === '광주광역시') add(`G|${MERGED}|${sgg}`, s);
  }
  if (sido === '인천광역시') for (const [nm, fn] of Object.entries(INCHEON)) if (fn(sgg, dong)) add(`G|${sido}|${nm}`, s);
}
const r4 = (v) => Math.round(v * 1e4) / 1e4;
const out = { source: 'vuski/admdongkor ver20250101 (행정동 경계 면적가중 중심) + 2026 개편 구역 합성', sido: {}, sgg: {} };
for (const [k, o] of [...acc.entries()].sort()) {
  const ll = [r4(o.y / o.a), r4(o.x / o.a)];
  const [t, a, b] = k.split('|');
  if (t === 'S') out.sido[a] = ll; else (out.sgg[a] || (out.sgg[a] = {}))[b] = ll;
}
const dst = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../server/kr-regions.json');
fs.writeFileSync(dst, JSON.stringify(out));
console.log('wrote', dst, Object.keys(out.sido).length, 'sido,', Object.values(out.sgg).reduce((s, x) => s + Object.keys(x).length, 0), 'sgg');
