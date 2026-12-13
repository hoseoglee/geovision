// 미국·캐나다·중남미 공개 CCTV 수집기 (2026-12-12)
// 주·도·시 교통국이 지도 사이트용으로 키 없이 내놓은 카메라 목록만 모은다(공공기관·공식 관광 웹캠만).
// 형식은 server/extcams.mjs 의 COLLECTORS 와 같다: { id, name, city, country, lat, lng, imageUrl?, videoUrl?, hlsUrl?, pageUrl?, src }
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

async function getJson(url, opts = {}) {
  const r = await fetch(url, {
    method: opts.method || 'GET', body: opts.body,
    headers: { 'User-Agent': UA, Accept: 'application/json, text/plain, */*', 'Accept-Encoding': 'gzip', ...(opts.headers || {}) },
    signal: AbortSignal.timeout(opts.timeout || 60_000),
  });
  if (!r.ok) throw new Error(`${url} HTTP ${r.status}`);
  return opts.text ? r.text() : r.json();
}
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 웹 메르카토르(EPSG:3857) → 위경도
const merc = (x, y) => [(Math.atan(Math.exp(y / 6378137)) * 2 - Math.PI / 2) * 180 / Math.PI, x / 6378137 * 180 / Math.PI];

// IBI 511 플랫폼 — 사이트 '카메라 목록' 화면이 쓰는 공개 목록(키 없음, 100개씩).
// 영상(videoUrl)은 대부분 인증 토큰이 필요(isVideoAuthRequired) → 인증 불필요한 것만 hlsUrl 로 넣는다.
async function ibi511(host, src, country, opts = {}) {
  const out = [];
  for (let start = 0, total = Infinity; start < total && start < 20_000; start += 100) {
    const q = { columns: [{ data: null, name: '' }, { name: 'sortOrder', s: true }], order: [{ column: 1, dir: 'asc' }], start, length: 100, search: { value: '' } };
    const d = await getJson(`https://${host}/List/GetData/Cameras?query=${encodeURIComponent(JSON.stringify(q))}&lang=en`,
      { headers: { Referer: `https://${host}/cctv`, 'X-Requested-With': 'XMLHttpRequest' } });
    total = d.recordsTotal || 0;
    if (!d.data?.length) break;
    for (const x of d.data) {
      const m = /POINT \(([-\d.]+) ([-\d.]+)\)/.exec(x.latLng?.geography?.wellKnownText || '');
      if (!m) continue;
      (x.images || []).filter((im) => !im.disabled && !im.blocked && im.imageUrl).forEach((im, i) => {
        const hls = opts.video && im.videoUrl && !im.isVideoAuthRequired && !im.videoDisabled && /m3u8/i.test(im.videoUrl) ? im.videoUrl : undefined;
        out.push({
          id: `${src}-${im.id}`, name: [...new Set([x.location || x.roadway, im.description].filter((t) => t && t !== 'N/A'))].join(' — '),
          city: [x.city || x.county, x.state].filter(Boolean).join(', '), country,
          lat: num(m[2]) + i * 0.0002, lng: num(m[1]),
          imageUrl: im.imageUrl.startsWith('http') ? im.imageUrl : `https://${host}${im.imageUrl}`, hlsUrl: hls, pageUrl: `https://${host}/cctv`, src,
        });
      });
    }
    await sleep(150);
  }
  return out;
}

// 새 CARS 511 플랫폼(api-511x-*.carsprogram.org) 지도용 GeoJSON. extcams.mjs 의 cars() 와 같되
// opts.hls: 토큰 없는 공개 HLS 를 hlsUrl 로 함께 넣는다(이 서버에서 실제로 열리는 것만 켠다 — 콜로라도 영상 서버는 해외에서 시간 초과).
async function cars511x(api, src, site, state, opts = {}) {
  const d = await getJson(`${api}/map-features`);
  const out = [];
  for (const f of d.features || []) {
    const p = f.properties || {};
    if (p.public === false) continue;
    const [lng, lat] = f.geometry?.coordinates || [];
    (p.views || []).forEach((v, i) => {
      if (v.broken) return;
      const hls = opts.hls && v.url && /\.m3u8/i.test(v.url) && !/token=/i.test(v.url) ? v.url : undefined;
      let img = null;
      if (v.type === 'STILL_IMAGE' && v.url) img = v.url;
      else if (v.videoPreviewUrl && (!v.imageTimestamp || Date.now() - v.imageTimestamp < 86_400_000)) img = v.videoPreviewUrl;
      if (!img && !hls) return;
      const city = (p.location?.cityReference || '').replace(/^(in|near)\s+/i, '');
      out.push({
        id: `${src}-${p.id}-${i}`, name: v.name || p.name, city: city ? `${city}, ${state}` : state, country: 'US',
        lat: num(lat) === null ? null : num(lat) + i * 0.0002, lng: num(lng), imageUrl: img || undefined, hlsUrl: hls, pageUrl: `${site}/camera/${p.id}`, src,
      });
    });
  }
  return out;
}

// 옛 CARS 511 플랫폼(511ia·511in·kandrive·네브래스카·mass511) — 사이트 지도가 쓰는 /api/graphql mapFeaturesQuery(키 없음).
// 주 전체 범위를 확대 단계 15로 한 번에 물으면 묶음(cluster) 없이 카메라가 다 온다. VIDEO 보기의 url 은 미리보기 사진.
// 네브래스카는 사진 서버(dot511.nebraska.gov)가 해외에서 연결 안 돼 뺐고, 인디애나 HLS 는 해외 접속 거부(F5)라 사진만.
async function carsGql(host, src, state, opts = {}) {
  const bbox = opts.bbox || { north: 72, south: 15, east: -50, west: -170 };
  const query = 'query MapFeatures($input: MapFeaturesArgs!) { mapFeaturesQuery(input: $input) { mapFeatures { title uri features { geometry } __typename ... on Camera { active views(limit: 8) { uri category ... on CameraView { url title sources { type src } } } } } error { message type } } }';
  const d = await getJson(`https://${host}/api/graphql`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: `https://${host}`, Referer: `https://${host}/` },
    body: JSON.stringify({ query, variables: { input: { ...bbox, zoom: 15, layerSlugs: ['normalCameras'], nonClusterableUris: [] } } }),
  });
  const q = d.data?.mapFeaturesQuery;
  if (!q?.mapFeatures) throw new Error(`${host} graphql: ${JSON.stringify(q?.error || d.errors || '').slice(0, 200)}`);
  const out = [];
  for (const f of q.mapFeatures) {
    if (f.__typename !== 'Camera' || f.active === false) continue;
    const g = f.features?.find((x) => x.geometry?.type === 'Point')?.geometry;
    if (!g) continue;
    const [lng, lat] = g.coordinates;
    (f.views || []).forEach((v, i) => {
      const img = v.url && /^https?:/.test(v.url) && !/unavailable/.test(v.url) ? v.url : null;
      const hlsSrc = (opts.hls && (v.sources || []).find((s) => /mpegurl/i.test(s.type) && !/token=/i.test(s.src))?.src) || undefined;
      if (!img && !hlsSrc) return;
      out.push({
        id: `${src}-${v.uri.replace(/^camera\//, '').replace('/', '-')}`, name: v.title || f.title, city: state, country: 'US',
        lat: num(lat) + i * 0.0002, lng: num(lng), imageUrl: img || undefined, hlsUrl: hlsSrc, pageUrl: `https://${host}/${f.uri}`, src,
      });
    });
  }
  return out;
}

// ArcGIS FeatureServer 레이어 전체(쪽 나눠 받기, 위경도로)
async function arcgisAll(layer, where = '1=1') {
  const out = [];
  for (let off = 0; off < 50_000;) {
    const d = await getJson(`${layer}/query?where=${encodeURIComponent(where)}&outFields=*&outSR=4326&f=json&orderByFields=OBJECTID&resultRecordCount=1000&resultOffset=${off}`);
    if (d.error) throw new Error(`${layer}: ${JSON.stringify(d.error).slice(0, 200)}`);
    const f = d.features || [];
    out.push(...f);
    if (!f.length || (!d.exceededTransferLimit && f.length < 1000)) break;
    off += f.length;
    await sleep(150);
  }
  return out;
}

export const COLLECTORS = {
  // ── IBI 511 플랫폼 ──
  async fl511() { return ibi511('fl511.com', 'fl511', 'US'); },
  async nc511() { return ibi511('drivenc.gov', 'nc511', 'US'); },
  async nv511() { return ibi511('nvroads.com', 'nv511', 'US'); },
  async ne511() { return ibi511('newengland511.org', 'ne511', 'US'); },
  async la511() { return ibi511('511la.org', 'la511', 'US'); },
  async ak511() { return ibi511('511.alaska.gov', 'ak511', 'US'); },
  async nb511() { return ibi511('511.gnb.ca', 'nb511', 'CA'); },
  async sk511() { return ibi511('hotline.gov.sk.ca', 'sk511', 'CA'); },
  async mb511() { return ibi511('manitoba511.ca', 'mb511', 'CA'); },
  async ns511() { return ibi511('511.novascotia.ca', 'ns511', 'CA'); },
  async yt511() { return ibi511('511yukon.ca', 'yt511', 'CA'); },
  async nl511() { return ibi511('511nl.ca', 'nl511', 'CA'); },
  async pe511() { return ibi511('511.gov.pe.ca', 'pe511', 'CA'); },
  // ── CARS 511 플랫폼 ──
  async co511() { return cars511x('https://api-511x-co.carsprogram.org/cameras', 'co511', 'https://cotrip.org', 'Colorado'); },
  async ia511() { return carsGql('511ia.org', 'ia511', 'Iowa', { hls: true }); }, // video.iowadot.gov HLS 는 해외에서도 열림
  async in511() { return carsGql('511in.org', 'in511', 'Indiana'); },
  async ks511() { return carsGql('kandrive.gov', 'ks511', 'Kansas'); },
  async ma511() { return carsGql('mass511.com', 'ma511', 'Massachusetts'); },
  // ── 개별 주 교통국 ──
  // 오리건 TripCheck — 지도가 쓰는 카메라 목록(정적 JSON). 사진은 RoadCams/cams/<파일명>
  async ortripcheck() {
    const d = await getJson('https://tripcheck.com/Scripts/map/data/cctvinventory.js', { headers: { Referer: 'https://tripcheck.com/' } });
    return (d.features || []).map(({ attributes: a }) => a.filename && ({
      id: `ortripcheck-${a.cameraId}-${a.publishedImageId}`, name: a.title, city: 'Oregon', country: 'US', lat: num(a.latitude), lng: num(a.longitude),
      imageUrl: `https://tripcheck.com/RoadCams/cams/${encodeURIComponent(a.filename)}`, pageUrl: 'https://tripcheck.com/', src: 'ortripcheck',
    })).filter(Boolean);
  },
  // 워싱턴주 WSDOT — 여행 지도의 카메라 목록(키 없는 정적 JSON, 좌표는 웹 메르카토르). 오리건 소유 카메라(tripcheck 사진)는 ortripcheck 와 겹쳐 뺀다.
  async wsdot() {
    const r = await fetch('https://data.wsdot.wa.gov/travelcenter/Cameras.json', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) });
    if (!r.ok) throw new Error(`wsdot HTTP ${r.status}`);
    const d = JSON.parse(new TextDecoder('latin1').decode(await r.arrayBuffer()));
    return (d.features || []).filter((f) => f.attributes?.ImageURL && !/tripcheck\.com/i.test(f.attributes.ImageURL)).map(({ attributes: a, geometry: g }) => {
      const [lat, lng] = merc(g.x, g.y);
      return { id: `wsdot-${a.CameraID}`, name: a.CameraTitle, city: 'Washington', country: 'US', lat, lng,
        imageUrl: a.ImageURL.replace(/^http:/, 'https:'), pageUrl: 'https://wsdot.com/travel/real-time/map/', src: 'wsdot' };
    });
  },
  // 델라웨어 DelDOT — 교통관리센터 공개 카메라 목록, 사진 없이 실시간 HLS(https) 만 있다
  async deldot() {
    const d = await getJson('https://tmc.deldot.gov/json/videocamera.json', { headers: { Referer: 'https://deldot.gov/' } });
    return (d.videoCameras || []).filter((c) => c.enabled !== false && /active/i.test(c.status || 'Active') && c.urls?.m3u8s).map((c) => ({
      id: `deldot-${c.id}`, name: c.title, city: c.county ? `${c.county} County, Delaware` : 'Delaware', country: 'US', lat: num(c.lat), lng: num(c.lon),
      hlsUrl: c.urls.m3u8s, pageUrl: 'https://deldot.gov/map/index.shtml', src: 'deldot',
    }));
  },
  // 미주리 MoDOT Traveler Information Map — 실시간 HLS 카메라 목록(키 없음, 사진 없음)
  async modot() {
    const d = await getJson('https://traveler.modot.org/timconfig/feed/desktop/StreamingCams2.json', { headers: { Referer: 'https://traveler.modot.org/map/' } });
    return d.filter((c) => c.html && /\.m3u8/.test(c.html) && !c.err).map((c) => ({
      id: `modot-${c.location}`, name: c.location.replace(/_/g, ' '), city: 'Missouri', country: 'US', lat: num(c.y), lng: num(c.x),
      hlsUrl: c.html, pageUrl: 'https://traveler.modot.org/map/', src: 'modot',
    }));
  },
  // 버지니아 VDOT 511 — 지도 레이어 'cams' GeoJSON(키 없음). 사진(snapshot.vdotcameras.com) + 공개 HLS(rtplive) 둘 다 해외에서 열림
  async va511() {
    const d = await getJson('https://511.vdot.virginia.gov/services/511/map/layers/map/cams', { headers: { Referer: 'https://511.vdot.virginia.gov/' } });
    return (d.features || []).filter((f) => f.properties?.active !== false && (f.properties?.image_url || f.properties?.https_url)).map((f) => {
      const p = f.properties;
      const [lng, lat] = f.geometry?.coordinates || [];
      return {
        id: `va511-${p.id}`, name: [p.description, p.route, p.direction].filter(Boolean).join(' · ') || p.name,
        city: [p.jurisdiction, 'Virginia'].filter(Boolean).join(', '), country: 'US', lat: num(lat), lng: num(lng),
        imageUrl: p.image_url || undefined, hlsUrl: (!p.problem_stream && p.https_url) || undefined, pageUrl: 'https://511.vdot.virginia.gov/', src: 'va511',
      };
    });
  },
  // 오하이오 ODOT OHGO — 웹 지도(ohgo.com)가 키 없이 부르는 모바일 API 카메라 목록
  async ohgo() {
    const d = await getJson('https://api.ohgo.com/cameras', { headers: { Referer: 'https://www.ohgo.com/', Origin: 'https://www.ohgo.com' } });
    const out = [];
    for (const x of d) (x.Cameras || []).forEach((c, i) => {
      const img = c.LargeURL || c.SmallURL;
      if (!img || /trimarc\.org/.test(img)) return; // 켄터키 TRIMARC 사진 서버는 해외에서 연결 안 됨
      out.push({
        id: `ohgo-${x.Id}-${i}`, name: [x.Location || x.Description, c.Direction !== 'View' ? c.Direction : ''].filter(Boolean).join(' — '),
        city: 'Ohio', country: 'US', lat: num(x.Latitude) + i * 0.0002, lng: num(x.Longitude),
        imageUrl: img.replace(':443/', '/'), pageUrl: 'https://www.ohgo.com/all-ohio', src: 'ohgo',
      });
    });
    return out;
  },
  // ── 캐나다 시(市) 교통국 ──
  // 토론토시 교통관리센터 — 열린데이터 카메라 목록(GeoJSON), 사진은 opendata.toronto.ca 에서 몇 분마다 갱신
  async toronto() {
    const d = await getJson('https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/a3309088-5fd4-4d34-8297-77c8301840ac/resource/4a568300-c7f8-496d-b150-dff6f5dc6d4f/download/traffic-camera-list-4326.geojson');
    return (d.features || []).filter((f) => f.properties?.IMAGEURL).map((f) => {
      const p = f.properties;
      const c = f.geometry?.type === 'MultiPoint' ? f.geometry.coordinates[0] : f.geometry?.coordinates || [];
      return {
        id: `toronto-${p.REC_ID}`, name: [p.MAINROAD, p.CROSSROAD].filter(Boolean).join(' / '), city: 'Toronto', country: 'CA',
        lat: num(c[1]), lng: num(c[0]), imageUrl: p.IMAGEURL.replace(/^http:/, 'https:'), pageUrl: 'https://www.toronto.ca/services-payments/streets-parking-transportation/road-restrictions-closures/traffic-cameras/', src: 'toronto',
      };
    });
  },
  // 오타와시 교통 지도 — 공개 카메라 목록. 온타리오 교통부(MTO) 소유분은 on511 과 겹쳐 시(CITY) 소유만
  async ottawa() {
    const d = await getJson('https://traffic.ottawa.ca/map/service/camera', { headers: { Referer: 'https://traffic.ottawa.ca/map/' } });
    return (d.cameras || []).filter((c) => c.cameraOwner === 'CITY').map((c) => ({
      id: `ottawa-${c.id}`, name: c.name, city: 'Ottawa', country: 'CA', lat: num(c.latitude), lng: num(c.longitude),
      imageUrl: `https://traffic.ottawa.ca/map/camera?id=${c.id}`, pageUrl: 'https://traffic.ottawa.ca/map/', src: 'ottawa',
    }));
  },
  // 밴쿠버시 교통 카메라 — 열린데이터가 카메라 위치와 페이지 주소를 주고, 페이지 안 <img> 가 방향별 사진(4곳씩 동시 요청)
  async vancouver() {
    const d = await getJson('https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/web-cam-url-links/exports/json');
    const out = [];
    const list = d.filter((x) => x.url && x.geo_point_2d);
    for (let k = 0; k < list.length; k += 4) {
      await Promise.all(list.slice(k, k + 4).map(async (x) => {
        let html;
        try { html = await getJson(x.url, { text: true, timeout: 20_000 }); } catch { return; }
        const imgs = [...html.matchAll(/<img[^>]+>/gi)].map((m) => [/src="([^"]*cameraimages\/[^"]+)"/i.exec(m[0])?.[1], /alt="([^"]*)"/i.exec(m[0])?.[1]]).filter((m) => m[0]);
        imgs.forEach((m, i) => out.push({
          id: `vancouver-${x.mapid}-${i}`, name: m[1] || x.name, city: x.geo_local_area ? `${x.geo_local_area}, Vancouver` : 'Vancouver', country: 'CA',
          lat: num(x.geo_point_2d.lat) + i * 0.0002, lng: num(x.geo_point_2d.lon), imageUrl: new URL(m[0], x.url).href, pageUrl: x.url, src: 'vancouver',
        }));
      }));
      await sleep(100);
    }
    return out;
  },
  // ── 미국 시(市) 교통국 ──
  // 시애틀 SDOT 여행자 지도 — 공개 카메라 목록. WSDOT 소유분(type wsdot)은 wsdot 수집기와 겹쳐 시 소유만
  async seattle() {
    const d = await getJson('https://web.seattle.gov/Travelers/api/Map/Data?zoomId=13&type=2', { headers: { Referer: 'https://web.seattle.gov/Travelers/' } });
    const out = [];
    for (const f of d.Features || []) (f.Cameras || []).forEach((c, i) => {
      if (c.Type !== 'sdot' || !c.ImageUrl) return;
      out.push({
        id: `seattle-${c.Id}`, name: c.Description, city: 'Seattle, Washington', country: 'US',
        lat: num(f.PointCoordinate?.[0]) + i * 0.0002, lng: num(f.PointCoordinate?.[1]),
        imageUrl: `https://www.seattle.gov/trafficcams/images/${encodeURIComponent(c.ImageUrl)}`, pageUrl: 'https://web.seattle.gov/Travelers/', src: 'seattle',
      });
    });
    return out;
  },
  // 오스틴시 교통국 — 열린데이터(Socrata) 교통 카메라, 켜진 것만. 사진은 cctv.austinmobility.io
  async austin() {
    const d = await getJson('https://data.austintexas.gov/resource/b4k4-adkb.json?$limit=5000&camera_status=TURNED_ON');
    return d.filter((x) => x.screenshot_address && x.location?.coordinates).map((x) => ({
      id: `austin-${x.camera_id}`, name: (x.location_name || '').trim(), city: 'Austin, Texas', country: 'US',
      lat: num(x.location.coordinates[1]), lng: num(x.location.coordinates[0]), imageUrl: x.screenshot_address, pageUrl: 'https://data.mobility.austin.gov/', src: 'austin',
    }));
  },
  // 일리노이 교통국(IDOT) Getting Around Illinois — 공개 ArcGIS 레이어(시카고권 Travel Midwest 사진 포함).
  // 레이크 카운티 PASSAGE 사진 서버는 해외에서 연결이 안 돼 뺀다. 너무 오래된 사진(TooOld)도 뺀다.
  async il511() {
    const fs = await arcgisAll('https://services2.arcgis.com/aIrBD8yn1TDTEXoz/arcgis/rest/services/TrafficCamerasTM_Public/FeatureServer/0');
    return fs.filter(({ attributes: a }) => a.SnapShot && a.TooOld !== 'true' && !/lakecountypassage\.com/i.test(a.SnapShot)).map(({ attributes: a, geometry: g }) => ({
      id: `il511-${a.OBJECTID}`, name: [a.CameraLocation, a.CameraDirection].filter(Boolean).join(' — '), city: 'Illinois', country: 'US',
      lat: num(g?.y ?? a.y), lng: num(g?.x ?? a.x), imageUrl: a.SnapShot.replace(/^http:/, 'https:'), pageUrl: a.ImgPath || 'https://www.gettingaroundillinois.com/', src: 'il511',
    }));
  },
  // ALERTCalifornia(UC 샌디에이고·캘리포니아 소방청 산불 감시 카메라) — 캘리포니아 재난청(CalOES) 공개 웹캠 레이어 중 이 출처만.
  // (같은 레이어의 Caltrans 분은 caltrans 수집기와 겹친다) latest-frame 은 최신 사진으로 넘겨준다(302).
  async alertca() {
    const fs = await arcgisAll('https://services.arcgis.com/BLN4oKB0N1YSgvY8/arcgis/rest/services/CalOES_California_Webcams/FeatureServer/0', "Source='Alert California'");
    return fs.filter(({ attributes: a, geometry: g }) => a.Thumbnail_Url && g).map(({ attributes: a, geometry: g }) => ({
      id: `alertca-${(/public-camera-data\/([^/]+)/.exec(a.Thumbnail_Url) || [])[1] || a.OBJECTID}`, name: a.Location, city: a.County ? `${a.County[0].toUpperCase()}${a.County.slice(1)} County, California` : 'California', country: 'US',
      lat: num(g.y), lng: num(g.x), imageUrl: a.Thumbnail_Url, pageUrl: a.Webcam_URL || a.Source_URL, src: 'alertca',
    }));
  },
};
