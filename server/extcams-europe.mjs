// 유럽(러시아·터키 포함) 공개 카메라 수집기 (2026-12-12)
// 각 나라 도로청·공공기관·공식 관광 웹캠 네트워크가 키 없이 내놓은 목록만 쓴다.
// Insecam 류 '비밀번호 없이 노출된 개인 카메라'는 넣지 않는다.
// 형식은 extcams.mjs 의 COLLECTORS 와 같다: [{ id, name, city, country, lat, lng, imageUrl?, videoUrl?, hlsUrl?, pageUrl?, src }]
import net from 'node:net';

net.setDefaultAutoSelectFamilyAttemptTimeout(2000);

const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 GeoVision/1.0';

async function get(url, opts = {}) {
  const r = await fetch(url, {
    method: opts.method || 'GET', body: opts.body,
    headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip', ...(opts.headers || {}) },
    signal: AbortSignal.timeout(opts.timeout || 60_000),
  });
  if (!r.ok) throw new Error(`${url} HTTP ${r.status}`);
  return opts.text ? r.text() : r.json();
}
const num = (v) => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// UTM(WGS84) → 위경도. 일부 출처가 ETRS89/UTM 좌표를 준다.
function utmToLatLng(e, n, zone, north = true) {
  const a = 6378137, f = 1 / 298.257223563, k0 = 0.9996;
  const e2 = f * (2 - f), ep2 = e2 / (1 - e2);
  const x = e - 500000, y = north ? n : n - 10000000;
  const m = y / k0, mu = m / (a * (1 - e2 / 4 - 3 * e2 * e2 / 64 - 5 * e2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const c1 = ep2 * Math.cos(p) ** 2, t1 = Math.tan(p) ** 2, n1 = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2);
  const r1 = a * (1 - e2) / (1 - e2 * Math.sin(p) ** 2) ** 1.5, d = x / (n1 * k0);
  const lat = p - (n1 * Math.tan(p) / r1) * (d * d / 2 - (5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * d ** 4 / 24
    + (61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * ep2 - 3 * c1 * c1) * d ** 6 / 720);
  const lng = (d - (1 + 2 * t1 + c1) * d ** 3 / 6 + (5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * ep2 + 24 * t1 * t1) * d ** 5 / 120) / Math.cos(p);
  return [lat * 180 / Math.PI, (zone - 1) * 6 - 180 + 3 + lng * 180 / Math.PI];
}


// 유럽(러시아·터키·코카서스 포함) 나라 코드 — 전 세계 목록을 주는 출처에서 이 담당 범위만 고를 때 쓴다
const EUROPE = new Set(('AD AL AM AT AX AZ BA BE BG BY CH CY CZ DE DK EE ES FI FO FR GB GE GG GI GR HR HU IE IM IS IT JE LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS RU SE SI SJ SK SM TR UA VA XK').split(' '));
const OLD_CC = new Set('DD FX YU ZR TP BU CS SU NT AN EU EZ UN QO XA XB ZZ UK DY HV NH RH VD YD AC CP DG EA IC TA CQ'.split(' '));
// 영어 나라 이름 → 2글자 코드 (Intl 에 없는 표기만 따로)
const CC_NAME = (() => {
  const m = new Map([['czech republic', 'CZ'], ['united kingdom', 'GB'], ['russia', 'RU'], ['turkey', 'TR'], ['macedonia', 'MK'], ['bosnia and herzegovina', 'BA'],
    ['vatican city', 'VA'], ['faroe islands', 'FO'], ['kosovo', 'XK'], ['moldova', 'MD']]);
  try {
    const dn = new Intl.DisplayNames(['en'], { type: 'region' });
    for (let a = 65; a <= 90; a++) for (let b = 65; b <= 90; b++) {
      const cc = String.fromCharCode(a, b);
      if (OLD_CC.has(cc)) continue; // 없어진 코드(동독 DD 등)가 지금 나라 이름을 가로채지 않게
      try { const n = dn.of(cc)?.toLowerCase(); if (n && n !== cc.toLowerCase() && !m.has(n)) m.set(n, cc); } catch { /* 없는 코드 */ }
    }
  } catch { /* Intl 없음 */ }
  return m;
})();
const xmlAttr = (tag, k) => { const m = new RegExp(`\\s${k}="([^"]*)"`).exec(tag); return m ? m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>') : ''; };

const rot13 = (t) => t.replace(/[a-z]/gi, (c) => String.fromCharCode((c <= 'Z' ? 90 : 122) >= (c = c.charCodeAt(0) + 13) ? c : c - 26));
// 동시에 n 개씩만 돌린다(예의 있는 요청 간격)
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch { out[k] = null; } await sleep(100); } }));
  return out;
}

// 한 지점의 여러 방향 카메라가 한 점에 겹치지 않게 살짝 벌린다(약 20m)
const jitter = (lat, i) => (lat === null ? null : lat + i * 0.0002);

// 바이에른 도로청 BayernInfo — 지도 화면이 쓰는 공개 목록. 사진은 BayernInfo 가 직접 내준다.
// ASFINAG(오스트리아 고속도로)·티롤 주 카메라 일부도 같은 서버가 /cam/asfinag/<id> 로 중계한다(ASFINAG 서버는 여기서 연결이 안 됨).
const BAY_LIST = 'https://www.bayerninfo.de/cam/listOfWebcamsV3.json';
const BAY_IMG = 'https://www.bayerninfo.de/cam/';
async function bayernList() {
  const d = await get(BAY_LIST);
  const out = new Map();
  const walk = (g, cc, path) => {
    cc = g.country || cc;
    for (const w of g.webcams || []) if (!out.has(w.id)) out.set(w.id, { ...w, cc, path });
    for (const s of g.groups || []) walk(s, cc, [...path, s.title_de]);
  };
  walk(d, null, []);
  return [...out.values()];
}

export const COLLECTORS = {
  // 스페인 교통총국 DGT(etraffic.dgt.es) — 지도가 쓰는 카메라 목록. 응답은 base64 + 'f' XOR(사이트 JS 의 Dc 함수)로 감싸져 있다.
  // 카탈루냐·바스크는 DGT 관할이 아니라 빠진다(각 지방 교통청).
  async dgt() {
    const raw = await get('https://etraffic.dgt.es/etrafficWEB/api/cache/getCamaras', {
      method: 'POST', body: '', text: true, headers: { 'Content-Type': 'application/json', Referer: 'https://etraffic.dgt.es/etrafficWEB/' },
    });
    const bin = Buffer.from(raw.trim(), 'base64');
    for (let i = 0; i < bin.length; i++) bin[i] ^= 102; // 'f'
    const d = JSON.parse(bin.toString('utf8'));
    const base = d.urlBase || 'https://etraffic.dgt.es/camarasEtraffic/';
    return (d.camaras || d.cctv || []).map((c) => ({
      id: `dgt-${c.idCamara}`, name: `${c.carretera} km ${c.pk}${c.sentido && c.sentido !== '-' && c.sentido !== '+' ? ` (${c.sentido})` : ''}`,
      city: c.carretera ? `${c.carretera}, España` : 'España', country: 'ES', lat: num(c.coordY), lng: num(c.coordX),
      imageUrl: `${base}${c.idCamara}.jpg`, pageUrl: 'https://etraffic.dgt.es/etrafficWEB/', src: 'dgt',
    }));
  },

  // 바스크 지방정부 Open Data Euskadi 교통 API — 비스카이아 도로청(bizkaimove) 카메라만 이 서버에서 사진이 열린다.
  // (trafikoa.eus·vitoria-gasteiz 는 연결 불가, bilbao.eus 는 403 이라 뺀다) 좌표는 위경도 또는 UTM 30N 이 섞여 있다.
  async euskadi() {
    const out = [];
    for (let p = 1, pages = 1; p <= pages && p <= 60; p++) {
      const d = await get(`https://api.euskadi.eus/traffic/v1.0/cameras?_page=${p}`);
      pages = d.totalPages || 1;
      for (const c of d.cameras || []) {
        if (!c.urlImage || !/bizkaimove\.com/.test(c.urlImage)) continue;
        let lat = num(c.latitude), lng = num(c.longitude);
        if (lat !== null && lng !== null && Math.abs(lat) > 90) [lat, lng] = utmToLatLng(lng, lat, 30);
        out.push({
          id: `euskadi-${c.sourceId}-${c.cameraId}`, name: [c.cameraName, c.road].filter(Boolean).join(' · '),
          city: c.address ? `${c.address}, Bizkaia` : 'Bizkaia', country: 'ES', lat, lng,
          imageUrl: c.urlImage.replace(/\?t=\d+$/, '').replace(/^https?:\/\/www\.bizkaimove\.com/, 'https://www.bizkaimove.eus'), pageUrl: 'https://www.bizkaimove.com/', src: 'euskadi',
        });
      }
      await sleep(150);
    }
    return out;
  },

  // foto-webcam.eu — 알프스(오스트리아·독일·이탈리아·스위스) 고화질 관광/산악 웹캠 공동 네트워크. 공개 메타데이터 JSON(좌표 포함)
  async fotowebcam() {
    const d = await get('https://www.foto-webcam.eu/webcam/include/metadata.php');
    return (d.cams || []).filter((c) => !c.offline && !c.hidden && c.imgurl).map((c) => ({
      id: `fotowebcam-${c.id}`, name: c.title || c.name, city: c.name || c.keywords?.split(',')[0] || '',
      country: /^[a-z]{2}$/.test(c.country || '') ? c.country.toUpperCase() : '', lat: num(c.latitude), lng: num(c.longitude),
      imageUrl: c.imgurl, pageUrl: c.link, src: 'fotowebcam',
    })).filter((c) => c.country); // 나라 표시 없는 1~2대는 뺀다
  },

  // Panomax — 오스트리아 360° 파노라마 관광 웹캠 네트워크(스키장·산·호수). 지도 API(인스턴스→카메라 id·좌표) + 검색 API(나라 코드)를 합친다.
  // 사진은 최신 파노라마 축소판(가로로 긴 사진).
  async panomax() {
    const map = await get('https://api.panomax.com/1.0/maps/panomaxweb');
    let cc = {};
    try {
      const s = await get('https://explore.panomax.com/api/panomax-search');
      cc = Object.fromEntries((s.data || []).map((x) => [String(x.instanceId), x.countryCode]));
    } catch { /* 나라 코드 없이도 진행 */ }
    return Object.values(map.instances || {}).filter((x) => x.cam?.id).map((x) => ({
      id: `panomax-${x.id}`, name: x.name, city: x.name.split(' - ')[0], country: (cc[String(x.id)] || '').toUpperCase(),
      lat: num(x.cam.latitude), lng: num(x.cam.longitude),
      imageUrl: `https://panodata.panomax.com/cams/${x.cam.id}/recent_reduced.jpg`, pageUrl: `https://www.panomax.com/${x.id}`, src: 'panomax',
    
    })).filter((c) => c.country); // 검색 API 에 없는(비공개·시험) 인스턴스는 나라를 몰라 뺀다
  },

  // Webcam Galore — 관광지·호텔·지자체가 등록한 웹캠 디렉터리(유럽 중심, 약 1만 대). 사이트 웹캠 지도가 쓰는 XML 을
  // 아주 큰 화면 크기(w·h)로 요청하면 겹침 정리 없이 전부 준다. 사진은 Webcam Galore 가 주기적으로 받아 둔 최신 사진.
  // 이 담당(유럽) 나라만 넣는다 — 다른 대륙은 COLLECTORS 를 나눠 맡은 쪽과 겹치지 않게.
  async webcamgalore() {
    const xml = await get('https://www.webcamgalore.com/include/webcammap.php?lang=EN&lonmin=-180&lonmax=180&latmin=-85&latmax=85&w=500000000&h=500000000&tid=0', { text: true, timeout: 120_000 });
    const out = [];
    for (const m of xml.matchAll(/<webcam\s[^>]*\/>/g)) {
      const t = m[0];
      const url = xmlAttr(t, 'url');
      const country = /\/webcam\/([^/]+)\//.exec(url)?.[1]?.replace(/-/g, ' ').toLowerCase();
      const cc = CC_NAME.get(country || '');
      if (!cc || !EUROPE.has(cc)) continue;
      const img = xmlAttr(t, 'image').split('?')[0];
      if (!img) continue;
      const label = xmlAttr(t, 'label');
      out.push({
        id: `webcamgalore-${xmlAttr(t, 'wid')}`, name: xmlAttr(t, 'title') || label, city: label, country: cc,
        lat: num(xmlAttr(t, 'lat')), lng: num(xmlAttr(t, 'lon')),
        imageUrl: img.startsWith('http') ? img : `https://images.webcamgalore.com${img}`, pageUrl: url, src: 'webcamgalore',
      });
    }
    return out;
  },

  // WebCamera.pl — 폴란드 관광 웹캠 네트워크(바닷가·타트라 스키장·도시 광장, 약 500대). 지도 페이지의 MAP_MARKERS(좌표 포함) +
  // 카메라 페이지마다 실시간 HLS(주소가 ROT13 으로 가려져 있음, CORS 허용) · 최신 사진(poster) · 최근 몇 초 mp4(rec/<cam>/latest.mp4).
  async webcamerapl() {
    const html = await get('https://www.webcamera.pl/mapa', { text: true });
    const i = html.indexOf('var MAP_MARKERS = ');
    if (i < 0) throw new Error('MAP_MARKERS 없음');
    let depth = 0, j = i + 18;
    for (; j < html.length; j++) { if (html[j] === '{') depth++; else if (html[j] === '}' && --depth === 0) break; }
    const markers = Object.values(JSON.parse(html.slice(i + 18, j + 1))).filter((m) => !m.is_inactive && m.lat && m.lng);
    const pages = await pool(markers, 4, async (m) => {
      const h = await get(m.url, { text: true, timeout: 30_000 });
      const src = /data-src="([^"]+\.z3h8[^"]*)"/.exec(h)?.[1];
      const poster = /poster="(https:\/\/imageserver\.webcamera\.pl\/miniaturki\/[^"?]+)/.exec(h)?.[1];
      return { hls: src ? rot13(src) : null, poster };
    });
    return markers.map((m, k) => {
      const pg = pages[k] || {};
      const city = (m.name.split(/\s+-\s+/)[0] || '').trim();
      return {
        id: `webcamerapl-${m.cam}`, name: m.name, city: city ? city.charAt(0) + city.slice(1).toLowerCase() : 'Polska', country: 'PL',
        lat: num(m.lat), lng: num(m.lng),
        imageUrl: pg.poster || undefined, videoUrl: `https://imageserver.webcamera.pl/rec/${m.cam}/latest.mp4`,
        hlsUrl: pg.hls && /^https:\/\//.test(pg.hls) ? pg.hls : undefined, pageUrl: m.url, src: 'webcamerapl',
      };
    });
  },

  // ── 서유럽·북유럽 도로청 ──
  // 아일랜드 TII(국가도로청) traffic.tii.ie — Castle Rock 지도 플랫폼의 공개 GraphQL(키 없음). 도로 기상관측소 카메라(약 250대)
  async tii() {
    const query = 'query MapFeatures($input: MapFeaturesArgs!) { mapFeaturesQuery(input: $input) { mapFeatures { title uri features { geometry } __typename ... on Camera { active views(limit: 5) { uri ... on CameraView { url } category } } } } }';
    const d = await get('https://traffic.tii.ie/api/graphql', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables: { input: { north: 56, south: 51, east: -5, west: -11, zoom: 15, layerSlugs: ['normalCameras'], nonClusterableUris: ['dashboard'] } } }),
    });
    const out = [];
    for (const f of d.data?.mapFeaturesQuery?.mapFeatures || []) {
      if (f.__typename !== 'Camera' || f.active === false) continue;
      const [lng, lat] = f.features?.[0]?.geometry?.coordinates || [];
      (f.views || []).filter((v) => v.category === 'IMAGE' && v.url).forEach((v, i) => out.push({
        id: `tii-${v.uri.replace(/^camera\//, '').replace('/', '-')}`, name: f.title, city: 'Ireland', country: 'IE',
        lat: num(lat) === null ? null : num(lat) + i * 0.0002, lng: num(lng),
        imageUrl: v.url.replace(/\?\d+$/, ''), pageUrl: `https://traffic.tii.ie/${f.uri}`, src: 'tii',
      }));
    }
    return out;
  },
  // 아이슬란드 도로청(Vegagerðin) umferdin.is — 사이트가 쓰는 공개 GraphQL. 장소당 방향별 사진 여러 장(약 500장)
  async vegagerdin() {
    const d = await get('https://umferdin.is/graphql', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'query Cameras { Cameras { results { id name roadName images { id order url description } coordinates { lat lon } } } }' }),
    });
    const out = [];
    for (const c of d.data?.Cameras?.results || []) {
      (c.images || []).filter((im) => im.url).sort((a, b) => a.order - b.order).forEach((im, i) => out.push({
        id: `vegagerdin-${im.id}`, name: im.description || c.name, city: c.name, country: 'IS',
        lat: num(c.coordinates?.lat) === null ? null : num(c.coordinates.lat) + i * 0.0002, lng: num(c.coordinates?.lon),
        imageUrl: im.url, pageUrl: `https://umferdin.is/myndavel/${c.id}`, src: 'vegagerdin',
      }));
    }
    return out;
  },
  // 룩셈부르크 국도청 CITA — 지도가 쓰는 공개 KML(약 100대), 사진은 cccam_<번호>.jpg
  async cita() {
    const kml = await get('https://www.cita.lu/kml/cameras.kml', { text: true });
    const out = [];
    for (const m of kml.matchAll(/<Placemark id="camera_(\d+)">\s*<name>([^<]*)<\/name>[\s\S]*?<coordinates>([-\d.]+),([-\d.]+)/g)) {
      out.push({
        id: `cita-${m[1]}`, name: m[2].trim(), city: 'Luxembourg', country: 'LU', lat: num(m[4]), lng: num(m[3]),
        imageUrl: `https://www.cita.lu/info_trafic/cameras/images/cccam_${m[1]}.jpg`, pageUrl: 'https://www.cita.lu/', src: 'cita',
      });
    }
    return out;
  },

  // ── 중부·동유럽 도로청 ──
  // 독일 바이에른 연방·주 도로 카메라 (약 430대)
  async bayern() {
    return (await bayernList()).filter((w) => w.url.startsWith('bi/')).map((w) => ({
      id: `bayern-${w.id}`, name: [w.route, w.direction && `→ ${w.direction}`].filter(Boolean).join(' '),
      city: /Staats/.test(w.path[1] || '') && w.path[2] ? `${w.path[2]}, Bayern` : 'Bayern', country: 'DE', lat: num(w.lat), lng: num(w.lon),
      imageUrl: BAY_IMG + w.url, pageUrl: 'https://www.bayerninfo.de/de/verkehrskameras', src: 'bayern',
    }));
  },
  // 오스트리아 티롤 주 도로 카메라 (BayernInfo 중계, 약 165대)
  async tirol() {
    return (await bayernList()).filter((w) => /^asfinag\/LT_/.test(w.url)).map((w) => ({
      id: `tirol-${w.url.slice(8)}`, name: [w.route, w.direction && `→ ${w.direction}`].filter(Boolean).join(' '),
      city: 'Tirol', country: 'AT', lat: num(w.lat), lng: num(w.lon),
      imageUrl: BAY_IMG + w.url, pageUrl: 'https://www.bayerninfo.de/de/verkehrskameras', src: 'tirol',
    }));
  },
  // 오스트리아 ASFINAG 고속도로 카메라 — BayernInfo 목록·중계분만(약 370대).
  // (헝가리 Útinform 이 ASFINAG 전체 목록 1,180대를 주지만 사진 주소가 협력사 계정(user=)이 박힌 ASFINAG 서버라 여기서 안 열리고,
  //  BayernInfo 중계는 자기 목록에 없는 카메라에 '사진 없음' 그림을 돌려줘서 뺀다)
  async asfinag() {
    return (await bayernList()).filter((w) => /^asfinag\//.test(w.url) && !/^asfinag\/LT_/.test(w.url)).map((w) => ({
      id: `asfinag-${w.url.slice(8)}`, name: [w.route, w.direction && `→ ${w.direction}`].filter(Boolean).join(' '),
      city: w.path[2] || 'Austria', country: 'AT', lat: num(w.lat), lng: num(w.lon),
      imageUrl: BAY_IMG + w.url, pageUrl: 'https://www.asfinag.at/verkehr-sicherheit/webcams/', src: 'asfinag',
    }));
  },
  // 헝가리 도로청 Útinform — 공개 목록, 하루 안에 새 사진이 올라온 카메라만 (약 600대)
  async hu() {
    const d = await get('https://www.utinform.hu/api/public/webcam/all');
    const out = [];
    for (const f of d.features || []) {
      const p = f.properties || {};
      if (p.published === false || p.active === false) continue;
      const [lng, lat] = f.geometry?.coordinates || [];
      (p.webcams || []).filter((w) => w.published && Date.now() - (w.lastImage || 0) < 86_400_000).forEach((w, i) => out.push({
        id: `hu-${w.id}`, name: [p.placeName, w.cameraView && `→ ${w.cameraView}`].filter(Boolean).join(' '),
        city: p.county ? `${p.placeName}, ${p.county}` : p.placeName, country: 'HU', lat: jitter(num(lat), i), lng: num(lng),
        imageUrl: `https://cdnuiwebcams.utinform.hu/webcamimages/${w.cameraPlaceId}_${w.cameraNum}.jpg`, pageUrl: 'https://www.utinform.hu/', src: 'hu',
      }));
    }
    return out;
  },
  // 체코 도로청(ŘSD) dopravniinfo.cz — 도로별 공개 데이터(고속도로 D0~D60, 1급 국도 1~79).
  // 좌표가 체코 S-JTSK(Krovak, EPSG:5514)라 WGS84 로 바꾼다. 약 1,650대
  async cz() {
    const roads = [...Array.from({ length: 61 }, (_, i) => `D${i}`), ...Array.from({ length: 79 }, (_, i) => String(i + 1))];
    const all = new Map();
    for (let i = 0; i < roads.length; i += 4) {
      const res = await Promise.allSettled(roads.slice(i, i + 4).map((r) => get(`https://api.dopravniinfo.cz/RoadData.ashx?road=${r}`)));
      for (const x of res) if (x.status === 'fulfilled') for (const c of x.value.Camera || []) all.set(c.Id, c);
      await sleep(150);
    }
    if (!all.size) throw new Error('dopravniinfo: 카메라 0');
    const seen = new Map();
    return [...all.values()].map((c) => {
      const [lat, lng] = krovakToWgs(c.X, c.Y);
      const k = `${c.X},${c.Y}`; const n = seen.get(k) || 0; seen.set(k, n + 1);
      return {
        id: `cz-${c.Id}`, name: c.Viewport && !c.Title.includes(c.Viewport) ? `${c.Title} → ${c.Viewport}` : c.Title,
        city: /^D\d+$/.test(c.RoadNumber) ? `${c.RoadNumber}, Czechia` : /^\d+$/.test(c.RoadNumber) ? `I/${c.RoadNumber}, Czechia` : 'Czechia',
        country: 'CZ', lat: jitter(lat, n), lng, imageUrl: `https://api.dopravniinfo.cz/CameraImage.ashx?camera=${c.Id}`, pageUrl: 'https://dopravniinfo.cz/', src: 'cz',
      };
    });
  },
  // 크로아티아 자동차클럽 HAK — 카메라 그룹 화면(사진 번호)과 HAKmap 공개 지도(좌표, 사이트에 박힌 공개 웹 토큰)를 이름표로 잇는다. 약 470대
  async hr() {
    const pois = await get('https://map.hak.hr/api/rest/3.3/poi/bounds?token=6d230bddaf3fbc&output=json&ll1=42.0,13.0&ll2=46.6,19.6&catids=1101&iconSize=32&zoomLevel=18',
      { headers: { Referer: 'https://map.hak.hr/' } });
    const pm = new Map(pois.map((p) => [String(p.PoiID).replace(/^C/, ''), p]));
    const groups = ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8', 'A9', 'A10', 'A11', 'D8', 'GP', 'HC', 'MJ', 'MT', 'TP'];
    const out = new Map(), perPoi = new Map();
    for (const g of groups) {
      const html = await get(`https://www.hak.hr/info/kamere/grupa/${g}`, { text: true });
      for (const li of html.match(/<li[\s\S]*?<\/li>/g) || []) {
        const id = /data-id="(\d+)"/.exec(li)?.[1], alias = /class="icon"[^>]*alt="([^"]+)"/.exec(li)?.[1], name = /cam-name">([^<]+)/.exec(li)?.[1];
        const p = alias && pm.get(alias);
        if (!id || !p || out.has(id)) continue;
        const n = perPoi.get(alias) || 0; perPoi.set(alias, n + 1);
        out.set(id, {
          id: `hr-${id}`, name: (name || p.Title).trim(), city: p.LocationName || g, country: 'HR', lat: jitter(num(p.Lat), n), lng: num(p.Lon),
          imageUrl: `https://www.hak.hr/info/kamere/${id}.jpg`, pageUrl: 'https://www.hak.hr/info/kamere/', src: 'hr',
        });
      }
      await sleep(200);
    }
    return [...out.values()];
  },
};

// S-JTSK Krovak East-North(EPSG:5514) → WGS84 위경도. Bessel 타원체 역투영 후 7-파라미터 Helmert 변환.
function krovakToWgs(x5514, y5514) {
  const X = -y5514, Y = -x5514;
  const a = 6377397.15508, e = 0.081696831215303, n = 0.97992470462083, kur = 12310230.12797036;
  const sinUQ = 0.863499969506341, cosUQ = 0.504348889819882, sinVQ = 0.420215144586493, cosVQ = 0.907424504992097;
  const alfa = 1.000597498371542, k = 1.003419163966575;
  const ro = Math.sqrt(X * X + Y * Y), eps = 2 * Math.atan(Y / (ro + X)), D = eps / n;
  const S = 2 * Math.atan(Math.exp(1 / n * Math.log(kur / ro))) - Math.PI / 2;
  const sinS = Math.sin(S), cosS = Math.cos(S);
  const sinU = sinUQ * sinS - cosUQ * cosS * Math.cos(D), cosU = Math.sqrt(1 - sinU * sinU);
  const sinDV = Math.sin(D) * cosS / cosU, cosDV = Math.sqrt(1 - sinDV * sinDV);
  const sinV = sinVQ * cosDV - cosVQ * sinDV, cosV = cosVQ * cosDV + sinVQ * sinDV;
  const L = 2 * Math.atan(sinV / (1 + cosV)) / alfa;
  const t = Math.exp(2 / alfa * Math.log((1 + sinU) / cosU / k));
  let pok = (t - 1) / (t + 1), sinB;
  do { sinB = pok; pok = t * Math.exp(e * Math.log((1 + e * sinB) / (1 - e * sinB))); pok = (pok - 1) / (pok + 1); } while (Math.abs(pok - sinB) > 1e-15);
  const B = Math.atan(pok / Math.sqrt(1 - pok * pok));
  const f1 = 1 - 1 / 299.152812853, e2 = 1 - f1 * f1, H = 300;
  const N = a / Math.sqrt(1 - e2 * Math.sin(B) ** 2);
  const x1 = (N + H) * Math.cos(B) * Math.cos(L), y1 = (N + H) * Math.cos(B) * Math.sin(L), z1 = ((1 - e2) * N + H) * Math.sin(B);
  const dx = 570.69, dy = 85.69, dz = 462.84, wz = -5.2611 / 3600 * Math.PI / 180, wy = -1.58676 / 3600 * Math.PI / 180, wx = -4.99821 / 3600 * Math.PI / 180, m = 3.543e-6;
  const x2 = dx + (1 + m) * (x1 + wz * y1 - wy * z1), y2 = dy + (1 + m) * (-wz * x1 + y1 + wx * z1), z2 = dz + (1 + m) * (wy * x1 - wx * y1 + z1);
  const a2 = 6378137, f2 = 1 / 298.257223563, e22 = 1 - (1 - f2) ** 2, p = Math.sqrt(x2 * x2 + y2 * y2);
  let lat = Math.atan(z2 / (p * (1 - e22)));
  for (let i = 0; i < 6; i++) { const Nn = a2 / Math.sqrt(1 - e22 * Math.sin(lat) ** 2); lat = Math.atan((z2 + e22 * Nn * Math.sin(lat)) / p); }
  return [lat * 180 / Math.PI, Math.atan2(y2, x2) * 180 / Math.PI];
}
