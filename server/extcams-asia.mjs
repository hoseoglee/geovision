// 아시아·오세아니아·중동·아프리카 공개 CCTV 수집기 (2026-12-13)
// 정부·도로청·공공기관이 지도 사이트용으로 키 없이 내놓은 카메라 목록만 모은다(공공기관·공식 관광 웹캠만, 개인 IP 카메라 금지).
// 형식은 server/extcams.mjs 의 COLLECTORS 와 같다: { id, name, city, country, lat, lng, imageUrl?, mjpegUrl?, hlsUrl?, videoUrl?, pageUrl?, src }
//
// 사진 주소가 몇 분마다 바뀌어 12시간 수집 주기로는 금방 죽는 출처(일본 국토교통성, 싱가포르)는
// imageUrl 에 '@asia:<src>:<원본id>' 표식을 넣는다 → 서버가 resolveAsiaImage(표식) 로 그 순간의 최신 주소를 얻어 302 로 넘기면 된다
// (싱가포르 '@sg:' 과 같은 방식. /api/cctv/img?asia=<src>:<id> 연결은 extcams.mjs·CCTVProvider.ts 쪽에서 해야 함).
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

async function get(url, opts = {}) {
  const r = await fetch(url, {
    method: opts.method || 'GET', body: opts.body,
    headers: { 'User-Agent': UA, Accept: opts.accept || 'application/json, text/plain, */*', 'Accept-Encoding': 'gzip', ...(opts.headers || {}) },
    signal: AbortSignal.timeout(opts.timeout || 60_000),
  });
  if (!r.ok) throw new Error(`${url} HTTP ${r.status}`);
  return opts.text ? r.text() : r.json();
}
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 일본 국토교통성 道路情報提供システム — 전국 10개 지방정비국 '도로 화상' (15분마다 새 사진) ──
// 데이터 폴더 이름(backup/<시각>/<난수>/)이 10분마다 바뀌어 첫 화면의 스크립트 주소에서 매번 읽어 온다.
const JP_BASE = 'https://www.road-info-prvs.mlit.go.jp/roadinfo';
const JP_AREAS = ['81', '82', '83', '84', '85', '86', '87', '88', '89', '90']; // 北海道…沖縄
let jpCache = { at: 0, map: new Map() };
async function jpImageLists() {
  const top = await get(`${JP_BASE}/pc/pcTop_00_0.html`, { text: true, accept: 'text/html' });
  const js = /backup\/\d+\/[A-Za-z0-9]+\/[A-Za-z0-9]+\.js/.exec(top)?.[0];
  if (!js) throw new Error('jpmlit: 데이터 폴더를 못 찾음');
  const dir = `${JP_BASE}/${js.replace(/\/[^/]+$/, '')}`;
  const out = [];
  for (const a of JP_AREAS) {
    const d = await get(`${dir}/ImageList/${a}.json`);
    for (const rosen of Object.values(d)) for (const row of rosen) for (const v of Object.values(row)) out.push(v);
    await sleep(300);
  }
  return out;
}
async function jpLatest(id) {
  if (Date.now() - jpCache.at > 5 * 60_000) {
    const map = new Map();
    for (const v of await jpImageLists()) {
      const f = v.fileList?.[0];
      // 목록의 's_<id>.jpg|jpeg' 는 작은 사진 — 원본은 같은 폴더의 's_' 뺀 이름(확장자는 정비국마다 jpg/jpeg 섞임)
      if (f?.file) map.set(v.doro_gazo_joho_kanri_id, `${JP_BASE}/img/doro_gazo/pc/${f.file.replace(/(^|\/)s_/, '$1')}`);
    }
    jpCache = { at: Date.now(), map };
  }
  return jpCache.map.get(id);
}

// ── 싱가포르 LTA — data.gov.sg v1 API 가 2026년 6~7월부터 검문소 8대만 주고(고속도로 82대 빠짐) v2 실시간 API 에는 교통 사진이 없다.
// 같은 LTA 의 OneMotoring '교통 카메라' 화면(고속도로별 페이지)에 전 카메라 최신 사진(datamall.lta.gov.sg/trafficsmart)이 있어 그걸 읽는다.
// 좌표는 페이지에 없어 2026-06-01 v1 API 응답(90대)에서 옮겨 둔다.
const SG_POS = { 2703: [1.35048, 103.79103], 4713: [1.34765, 103.6367], 6703: [1.3289, 103.84121], 7794: [1.37989, 103.92009], 1111: [1.36543, 103.954], 1112: [1.3605, 103.96141], 1113: [1.31704, 103.9886], 1701: [1.3236, 103.85878], 1702: [1.34355, 103.8602], 1703: [1.32815, 103.8622], 1704: [1.28569, 103.83752], 1705: [1.37593, 103.8588], 1706: [1.38861, 103.85806], 1707: [1.28037, 103.83045], 1709: [1.31384, 103.8456], 1711: [1.35296, 103.85719], 2701: [1.44702, 103.77165], 2702: [1.44555, 103.76834], 2704: [1.42959, 103.76931], 2705: [1.36729, 103.77947], 2706: [1.41414, 103.77117], 2707: [1.3983, 103.77425], 2708: [1.3865, 103.7747], 3702: [1.33831, 103.98032], 3704: [1.29586, 103.88031], 3705: [1.32743, 103.97383], 3793: [1.30933, 103.93505], 3795: [1.30145, 103.9106], 3796: [1.29751, 103.8983], 3797: [1.29566, 103.88528], 3798: [1.29158, 103.8616], 4701: [1.2871, 103.79633], 4702: [1.27237, 103.8324], 4703: [1.3487, 103.63504], 4704: [1.27877, 103.82375], 4705: [1.32618, 103.73028], 4706: [1.29792, 103.78205], 4707: [1.33345, 103.6527], 4708: [1.29939, 103.7799], 4709: [1.31202, 103.763], 4710: [1.32153, 103.75273], 4712: [1.34124, 103.64391], 4714: [1.31023, 103.76438], 4716: [1.32227, 103.67453], 4798: [1.26, 103.82361], 4799: [1.26028, 103.82389], 5794: [1.33097, 103.91686], 5795: [1.32602, 103.90563], 5797: [1.32288, 103.89108], 5798: [1.32036, 103.87717], 5799: [1.32817, 103.86852], 6701: [1.32933, 103.85822], 6704: [1.32657, 103.82686], 6705: [1.33212, 103.81768], 6706: [1.34943, 103.79528], 6708: [1.346, 103.69016], 6710: [1.34421, 103.78577], 6711: [1.33771, 103.97783], 6712: [1.33269, 103.77028], 6713: [1.3403, 103.94565], 6714: [1.36174, 103.70334], 6715: [1.3563, 103.71607], 6716: [1.32289, 103.66351], 7791: [1.35424, 103.96378], 7793: [1.37705, 103.92947], 7795: [1.38433, 103.91586], 7796: [1.39559, 103.90516], 7797: [1.40003, 103.85703], 7798: [1.39749, 103.854], 8701: [1.38647, 103.74143], 8702: [1.39059, 103.7717], 8704: [1.3899, 103.74843], 8706: [1.3664, 103.70899], 9701: [1.39466, 103.83475], 9702: [1.39474, 103.81797], 9703: [1.42286, 103.773], 9704: [1.42214, 103.79542], 9705: [1.42628, 103.78717], 9706: [1.4127, 103.80643], 1001: [1.29531, 103.87115], 1002: [1.31954, 103.87856], 1003: [1.32396, 103.87286], 1004: [1.31954, 103.87507], 1005: [1.36352, 103.90539], 1006: [1.3571, 103.90204], 1501: [1.27414, 103.85132], 1502: [1.27135, 103.86183], 1503: [1.27066, 103.85698], 1504: [1.2941, 103.87606], 1505: [1.2753, 103.86639] };
const SG_PAGES = ['aye', 'bke', 'cte', 'ecp', 'kje', 'kpe', 'mce', 'pie', 'sle', 'tpe', 'woodlands', 'tuas', 'sentosa', 'stg'];
let sgCache = { at: 0, map: new Map() };
async function sgScrape() {
  const map = new Map(); // id → { img, name }
  for (const p of SG_PAGES) {
    try {
      const h = await get(`https://onemotoring.lta.gov.sg/content/onemotoring/home/driving/traffic_information/traffic-cameras/${p}.html`, { text: true, accept: 'text/html' });
      for (const m of h.matchAll(/src="(https:\/\/datamall\.lta\.gov\.sg\/trafficsmart\/images\/(\d+)_[^"]+\.jpg)"(?:\s+alt="([^"]*)")?/g)) {
        if (!map.has(m[2])) map.set(m[2], { img: m[1], name: m[3] || '', page: p });
      }
    } catch { /* 없는 페이지 */ }
    await sleep(300);
  }
  if (!map.size) throw new Error('sg2: OneMotoring 에서 카메라를 못 찾음(점검 중일 수 있음)');
  sgCache = { at: Date.now(), map };
  return map;
}

// 표식 '@asia:<src>:<id>' → 지금 이 순간의 사진 주소(없으면 null)
export async function resolveAsiaImage(key) {
  const m = /^(?:@asia:)?([a-z0-9_]+):(.+)$/.exec(String(key || ''));
  if (!m) return null;
  if (m[1] === 'jp_mlit') return (await jpLatest(m[2])) || null;
  if (m[1] === 'sg2') {
    if (Date.now() - sgCache.at > 60_000) await sgScrape();
    return sgCache.map.get(m[2])?.img || null;
  }
  return null;
}

// ── 한국 경찰청 UTIC 도시교통정보센터 — 공개 지도(utic.go.kr)가 쓰는 전국 CCTV 목록(키 없음, Referer 만 필요) ──
// 국가교통정보센터(국도·고속도로) 약 1만 대 + 시·군 교통정보센터. 모두 HLS 실시간 영상(CORS 허용 확인).
// 재생 주소 규칙은 UTIC 공식 재생 화면(/jsp/map/cctvStream.jsp)이 쓰는 것을 그대로 옮겼다. 표본 재생 확인된 센터만 넣는다
// (부산·화성·평택·거제·광양·광주·홍수통제소 등은 이 서버에서 403/404/시간초과라 뺐다). 목록의 PASSWD 등은 쓰지 않는다.
const UTIC_HLS = {
  Z3: 'https://cctvsec.ktict.co.kr/{ID}', // 국가교통정보센터 — 주소가 2시간짜리 서명 주소로 넘겨준다
  n: 'https://211.57.45.101/media/{ID}/chunklist.m3u8', // 남양주
  N: 'https://cctv.fitic.go.kr/cctv/{ID}.stream/playlist.m3u8', // 인천
  J: 'https://webcctv.its.ulsan.kr:7083/{ID}/visumy.m3u8', // 울산
  H: 'https://carcctv.daegu.go.kr/live3/_definst_/ch{CH}.stream/playlist.m3u8', // 대구
  d: 'https://its.yongin.go.kr/live/video{CH}.stream/playlist.m3u8', // 용인
  Y: 'https://utis.changwon.go.kr/{ID}.stream/playlist.m3u8', // 창원
  v: 'https://gjtic.go.kr/cctv{CH}/livehttp/{ID}_video2/chunklist.m3u8', // 광주·전남
  e: 'https://trafficcctv.paju.go.kr/live/{ID}.stream/playlist.m3u8', // 파주
  CC: 'https://streamits.gyeongju.go.kr:1935/live/live{CH}.stream/playlist.m3u8', // 경주
  Z: 'https://wowza.cheonan.go.kr/live/{ID}.stream/playlist.m3u8', // 천안
  DD: 'https://its.gumi.go.kr:9443/live/video{IP}.stream/playlist.m3u8', // 구미
  l: 'https://gimpo.cctvstream.net:8443/{ID}/playlist.m3u8', // 김포
  r: 'https://its.gimhae.go.kr:1443/live/{ID}.stream/playlist.m3u8', // 김해
  AA: 'https://its.sc.go.kr:4443/live/mp4:{ID}.stream/playlist.m3u8', // 순천
  FF: 'https://its.chungju.go.kr:4443/live/{ID}.stream/playlist.m3u8', // 충주
  Z1: 'https://sejongn2.kr/weblive/live/{ID}/index.m3u8', // 세종
  m: 'https://www.yc.go.kr/its/live/_definst_/{ID}.stream/playlist.m3u8', // 영천
  HH: 'https://its.jinju.go.kr/its/cctv/{ID}.stream/playlist.m3u8', // 진주
  II: 'https://its.gongju.go.kr/media/{ID}/chunklist.m3u8', // 공주
  p: 'https://www.yeongju.go.kr/its/media/{ID}_video1.m3u8', // 영주
  MP: 'https://itslive.mokpo.go.kr:443/live/WCAM00{CH}.stream/playlist.m3u8', // 목포
  jj: 'https://its.jecheon.go.kr:8080/live/{ID}.stream/playlist.m3u8', // 제천
  dj: 'https://its.dangjin.go.kr:4443/live/{ID}.stream/playlist.m3u8', // 당진
  w: 'https://wowza.pohang.go.kr/live/{ID}.stream/playlist.m3u8', // 포항
  // 서울교통정보센터 — 채널 51~54 가 스트림 서버 strm1~4
  MODE: (x) => x.CH >= 51 && x.CH <= 59 && x.ID && `https://strm${x.CH - 50}.spatic.go.kr/live/${x.ID}.stream/playlist.m3u8`,
  EC: (x) => x.CH >= 51 && x.CH <= 59 && x.ID && `https://strm${x.CH - 50}.spatic.go.kr/live/${x.ID}.stream/playlist.m3u8`,
  // 부산 — 새 번호(2026-…)만 이 서버에 있음(옛 cctv_… 는 404)
  I: (x) => /^20\d\d-/.test(x.ID || '') && `https://its-stream2.busan.go.kr:8443/rtplive/${x.ID}.stream/playlist.m3u8`,
};

export const COLLECTORS = {
  async kr_utic() {
    const d = await get('https://www.utic.go.kr/map/mapcctv.do', { headers: { Referer: 'https://www.utic.go.kr/map/map.do?menu=cctv', 'X-Requested-With': 'XMLHttpRequest' }, timeout: 120_000 });
    if (!Array.isArray(d)) throw new Error('kr_utic: 목록 형식이 아님');
    const out = [];
    for (const x of d) {
      const t = UTIC_HLS[x.KIND];
      if (!t || x.MOVIE !== 'Y') continue;
      let hls;
      if (typeof t === 'function') hls = t(x);
      else {
        const need = { ID: x.ID, CH: x.CH, IP: x.CCTVIP };
        if ((t.includes('{ID}') && !x.ID) || (t.includes('{CH}') && x.CH == null) || (t.includes('{IP}') && !x.CCTVIP)) continue;
        hls = t.replace(/\{(ID|CH|IP)\}/g, (_, k) => String(need[k]));
      }
      if (!hls) continue;
      out.push({
        id: `kr_utic-${x.CCTVID}`, name: String(x.CCTVNAME || '').trim(), city: x.CENTERNAME || 'Korea', country: 'KR',
        lat: num(x.YCOORD), lng: num(x.XCOORD), hlsUrl: hls, pageUrl: 'https://www.utic.go.kr/map/map.do?menu=cctv', src: 'kr_utic',
      });
    }
    return out;
  },

  // 싱가포르 LTA (OneMotoring) — 약 90대, 사진 주소가 1~2분마다 바뀌어 표식으로 넣는다
  async sg2() {
    const map = await sgScrape();
    const out = [];
    for (const [id, c] of map) {
      const pos = SG_POS[id]; if (!pos) continue;
      out.push({
        id: `sg2-${id}`, name: c.name ? `${c.name} (${c.page.toUpperCase()})` : `Singapore ${c.page.toUpperCase()} ${id}`, city: 'Singapore', country: 'SG',
        lat: pos[0], lng: pos[1], imageUrl: `@asia:sg2:${id}`,
        pageUrl: `https://onemotoring.lta.gov.sg/content/onemotoring/home/driving/traffic_information/traffic-cameras/${c.page}.html`, src: 'sg2',
      });
    }
    return out;
  },

  // 일본 국토교통성 도로 화상 — 전국 국도 약 1,900대(15분마다 새 사진, 주소에 시각이 들어가 1시간 안에 사라짐 → 표식)
  async jp_mlit() {
    const list = await jpImageLists();
    const seen = new Set(), out = [];
    for (const v of list) {
      const id = v.doro_gazo_joho_kanri_id;
      if (!id || seen.has(id)) continue;
      const f = v.fileList?.[0];
      if (!f || f.kiki_jotai_cd !== 1) continue; // 기기 고장·점검
      seen.add(id);
      const [lng, lat] = v.gis_point || [];
      out.push({
        id: `jp_mlit-${id}`, name: [v.teikyo_rosen_mei, (v.kansoku_chiten_mei || v.image_name || '').replace(/\s+/g, ' ').trim()].filter(Boolean).join(' '),
        city: [v.cities_name, v.area_name].filter(Boolean).join(', ') || 'Japan', country: 'JP',
        lat: num(lat), lng: num(lng), imageUrl: `@asia:jp_mlit:${id}`,
        pageUrl: `${JP_BASE}/pc/pcImage_${v.seibikyoku_cd}_1.html`, src: 'jp_mlit',
      });
    }
    return out;
  },

  // 대만 교통부 공로총국(성도) CCTV — 약 2,200대, MJPEG 실시간 스트림(키 없음)
  async tw_thb() {
    const d = await get('https://thbapp.thb.gov.tw/services/cctv/thb');
    return d.map((x) => x.html && {
      id: `tw_thb-${x.id}`, name: x.stakenumber, city: 'Taiwan', country: 'TW', lat: num(x.gisy), lng: num(x.gisx),
      mjpegUrl: x.html, pageUrl: 'https://thbapp.thb.gov.tw/', src: 'tw_thb',
    });
  },

  // 호주 NSW 교통부 Live Traffic — 약 250대, 몇 분마다 새 사진(브라우저 UA 필요 — 폰 브라우저에서는 정상)
  async au_nsw() {
    const d = await get('https://data.livetraffic.com/cameras/traffic-cam.json');
    return (d.features || []).map((f) => {
      const p = f.properties || {}; const [lng, lat] = f.geometry?.coordinates || [];
      if (!p.href) return null;
      return {
        id: `au_nsw-${f.id}`, name: p.title, city: /^SYD/.test(p.region || '') ? 'Sydney NSW' : 'New South Wales', country: 'AU',
        lat: num(lat), lng: num(lng), imageUrl: p.href, pageUrl: 'https://www.livetraffic.com/traffic-cameras', src: 'au_nsw',
      };
    });
  },

  // 뉴질랜드 교통청(NZTA) — 약 240대(오프라인 제외), 고정 사진 주소
  async nz_nzta() {
    const d = await get('https://www.journeys.nzta.govt.nz/assets/map-data-cache/cameras.json');
    return (d.features || []).map((f) => {
      const p = f.properties || {};
      if (p.Offline || p.UnderMaintenance || !p.ImageUrl) return null;
      return {
        id: `nz_nzta-${p.ExternalId ?? p.id}`, name: p.Name, city: 'New Zealand', country: 'NZ',
        lat: num(p.Latitude), lng: num(p.Longitude), imageUrl: p.ImageUrl, pageUrl: 'https://www.journeys.nzta.govt.nz/traffic-cameras', src: 'nz_nzta',
      };
    });
  },
};

// ===== 하위 출처(자동 병합) =====
import { createHash, randomInt } from 'node:crypto';
const PARTS = {};
// --- jp_ihighway.mjs ---
{
  // iHighway (ihighway.jp, NEXCO東・中・西日本 共同の高速道路交通情報) ライブカメラ。
  // cameraInfo.json は模式図座標(pointX/Y)しか持たないため、IC/SA/PA 名を国土地理院 地名検索で
  // 2026-12-12 にジオコーディングした座標表を内蔵 (精度: IC/SA 位置レベル、区間カメラは両端の中点)。
  // 表にない新規カメラは実行時に GSI 地名検索で最大 40 件まで補完。画像は固定URL。
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const COORDS = {"10002":[34.99738,135.87012,1],"10005":[34.78292,135.52386,1],"10006":[34.78292,135.52386,1],"10007":[34.94374,135.72295,1],"10008":[34.94374,135.72295,1],"10009":[34.55842,135.68185,1],"10010":[34.55842,135.68185,1],"10011":[34.61565,135.81367,1],"10012":[34.61565,135.81367,1],"10013":[34.81548,134.98142,1],"10014":[34.83411,135.15497,1],"10015":[33.73773,130.51996,1],"10016":[33.73773,130.51996,1],"10017":[33.25377,130.53352,1],"10018":[33.25377,130.53352,1],"10019":[33.44297,130.53192,1],"10020":[33.44297,130.53192,1],"10021":[34.27485,135.24936,1],"10022":[34.27485,135.24936,1],"10023":[34.42987,132.83571,1],"10024":[34.42987,132.83571,1],"10025":[34.87074,135.30315,1],"10026":[34.87074,135.30315,1],"10027":[34.87074,135.30315,1],"60001":[35.64635,136.09728,1],"60002":[35.67573,136.10241,0],"60003":[35.52028,136.21864,1],"60008":[35.60268,136.15069,1],"60009":[36.45202,138.04766,1],"70005":[35.47934,135.67287,1],"70007":[35.45368,135.48614,1],"70008":[35.46369,135.60497,1],"80001":[34.4557,132.62307,1],"80002":[35.03543,133.54145,1],"80003":[34.22049,131.79695,1],"80004":[35.27612,133.62927,1],"90001":[33.27259,131.31049,0],"90002":[32.89455,130.7152,1],"90003":[31.7289,130.61353,1],"90004":[33.25095,131.24605,1],"90005":[33.30213,131.39848,1],"90006":[33.33541,131.46482,1],"90007":[33.01762,129.94929,1],"90008":[33.33053,130.31034,1],"90009":[31.96792,130.95361,1],"951511100010":[40.73966,140.60476,1],"951511100470":[40.56623,140.57652,1],"951511100030":[40.50946,140.61629,1],"951511100040":[40.34527,140.72803,1],"951511100060":[40.12708,140.83433,1],"951511100070":[40.1041,141.06186,1],"951511100080":[39.98565,141.05154,0],"951511100090":[39.9164,141.04551,1],"951511100095":[39.65274,141.12507,1],"951511100105":[39.44495,141.1054,1],"951511100110":[39.27397,141.07751,1],"951511100115":[39.17044,141.11893,1],"951511100120":[38.88911,141.09953,1],"951511100140":[38.59139,140.92758,1],"951511100145":[38.3024,140.84341,1],"951511100150":[38.13792,140.72217,1],"951511100160":[37.97335,140.60408,1],"951511100170":[37.90868,140.57652,1],"951511100190":[37.66176,140.43954,1],"951511100200":[37.46519,140.35636,1],"951511100210":[37.11623,140.16313,1],"951511100220":[40.47504,141.42325,1],"951511100230":[40.24125,141.34888,1],"951511100240":[40.21371,141.21865,1],"951511100250":[40.03342,140.08903,1],"951511100255":[39.75015,140.15181,1],"951511100270":[39.42777,140.42291,1],"951511100280":[39.29218,140.6979,1],"951511100290":[39.30108,140.84455,1],"951511100320":[38.57558,139.91498,1],"951511100330":[38.45546,139.98916,1],"951511100350":[38.21028,140.55181,1],"951511100360":[37.61408,139.56303,1],"951511100370":[37.52899,139.84155,1],"951511100380":[37.5355,140.03077,1],"951511100390":[37.54005,140.1136,1],"951511100410":[37.38772,140.59598,1],"951511100430":[37.17561,140.7222,1],"951511100440":[39.2362,140.52226,1],"951511100570":[38.26963,140.97881,1],"951511100580":[38.1342,140.88864,1],"951511100590":[38.21402,140.84058,1],"951511100530":[38.89843,139.87033,1],"951511100540":[38.40825,140.34834,1],"951511100550":[38.17818,140.311,1],"951511100560":[37.95495,140.11668,1],"951511100600":[37.85493,140.8823,1],"951511100610":[37.65735,140.92093,1],"951511100620":[37.23817,140.97968,1],"951511100630":[37.03772,140.81814,1],"01006":[35.08124,136.19276,1],"01005":[35.08124,136.19276,1],"01007":[35.04515,136.05816,1],"01008":[35.04515,136.05816,1],"01010":[34.97757,135.94514,1],"01009":[34.97757,135.94514,1],"01011":[34.99738,135.87012,1],"01013":[34.91744,136.15385,1],"01012":[34.91744,136.15385,1],"01701":[34.70519,134.95848,1],"01702":[34.70519,134.95848,1],"01801":[34.98386,134.60343,1],"01802":[34.98386,134.60343,1],"954525700150":[35.56196,135.89515,1],"01015":[35.15479,135.41428,1],"01016":[35.15479,135.41428,1],"01003":[34.96904,135.92837,1],"01001":[34.96776,135.91154,1],"01004":[34.99525,135.86709,1],"01002":[34.99187,135.85023,1],"00043":[34.97084,135.79038,1],"01101":[34.86553,135.62646,1],"01102":[34.83945,135.57898,0],"01103":[34.82837,135.55881,1],"01202":[34.81136,135.54664,1],"00008":[34.8026,135.5416,1],"01203":[34.75223,135.46568,1],"01205":[34.86609,135.62415,1],"01602":[34.87488,135.45578,1],"01603":[34.88977,135.39231,1],"01604":[34.87161,135.30752,1],"01601":[34.80043,135.45438,1],"00022":[34.81699,135.35134,1],"01606":[34.82395,135.33673,1],"00038":[34.83193,135.29569,1],"01605":[34.85346,135.22273,1],"00073":[34.60187,135.77112,1],"01201":[34.77356,135.56676,1],"01204":[34.76296,135.57057,1],"01301":[34.58309,135.56577,1],"01402":[34.01942,135.197,1],"01401":[33.95154,135.19662,1],"00150":[34.68073,134.99625,1],"01014":[35.43364,135.20758,1],"953515300170":[37.2172,138.3267,1],"953525700140":[36.91639,137.51505,1],"954525700100":[35.82913,136.20217,1],"954525700070":[35.73186,136.11221,1],"953515300100":[37.67188,139.45112,1],"953515300110":[37.69731,139.37224,1],"953515300120":[37.757,139.23495,1],"953515300080":[37.9624,139.28149,1],"953515300070":[37.81726,138.97884,1],"953515300140":[37.56793,138.88859,1],"953515300130":[37.63764,138.91382,0],"953515300160":[37.00144,137.71842,1],"953525700130":[36.76998,137.40032,1],"953525700120":[36.69038,137.08121,1],"953525700110":[36.62344,136.95419,1],"953525700100":[36.6288,136.84997,1],"953525700090":[36.61691,136.77154,0],"953525700080":[36.60719,136.70736,1],"953525700060":[36.53501,136.52502,1],"953525700050":[36.50413,136.49445,1],"953525700040":[36.42303,136.42696,1],"953525700150":[36.29108,136.28937,1],"954525700030":[36.23654,136.28047,1],"954525700120":[36.07356,136.23299,0],"954525700040":[35.97325,136.20377,1],"954525700110":[35.73186,136.11221,1],"954525700060":[35.73186,136.11221,1],"954525700090":[35.73186,136.11221,0],"953515300260":[37.25892,138.92686,1],"953515300250":[37.12335,138.91344,1],"953515300240":[36.96611,138.82472,1],"953515300230":[36.90034,138.84977,1],"953515300220":[36.76333,138.95973,1],"952515200210":[36.72931,138.31791,1],"952515200200":[36.82135,138.19123,1],"953515300180":[36.84309,138.19329,1],"953515300190":[36.93465,138.20972,0],"953515300200":[36.89656,138.20245,1],"953515300210":[36.99851,138.22014,1],"952525600060":[36.11778,137.98116,1],"953525700020":[36.50351,136.87502,1],"953525700010":[36.39293,136.87952,1],"954525700010":[36.45897,136.87683,0],"03008":[33.88655,133.10846,1],"03031":[33.88655,133.10846,1],"03029":[33.94815,133.42294,1],"03030":[33.94815,133.42294,1],"03032":[33.77124,132.7519,1],"03033":[33.77124,132.7519,1],"03017":[34.16256,134.49203,1],"03018":[34.16256,134.49203,1],"03023":[34.27528,134.26434,1],"03024":[34.27528,134.26434,1],"03025":[34.27315,133.92247,1],"03026":[34.27315,133.92247,1],"03027":[34.05488,133.63671,1],"03028":[34.05488,133.63671,1],"03013":[34.14039,134.41096,1],"03014":[34.14039,134.41096,1],"03015":[34.03877,133.89502,1],"03016":[34.03877,133.89502,1],"03019":[33.91139,133.62739,1],"03020":[33.81776,133.66594,1],"03021":[33.60473,133.61477,1],"03022":[33.60473,133.61477,1],"03001":[34.18849,134.42898,1],"03002":[34.30193,134.21149,1],"03009":[33.80294,132.93967,1],"03003":[33.63949,132.67715,1],"03010":[33.54314,132.65269,1],"03007":[34.08907,134.2071,1],"03011":[34.0051,133.70676,1],"03012":[33.99991,133.5978,1],"03004":[33.92342,133.63655,1],"03005":[33.8822,133.63765,1],"03006":[33.76995,133.66082,1],"954525500100":[35.7119,137.90276,1],"954525500090":[35.61051,137.88421,1],"954525401000":[35.32952,138.90903,1],"954525401005":[34.88319,137.66263,1],"954525400040":[35.22258,138.90701,1],"954525400070":[35.07686,138.54598,1],"954525400080":[34.83781,137.41095,1],"954525500050":[34.89542,136.45755,1],"954525500060":[34.90442,136.37664,1],"954525500070":[34.92489,136.26341,1],"954525500030":[36.01938,136.96095,1],"952515200400":[37.05694,140.10294,1],"952515200420":[36.91543,139.94458,1],"952515200430":[36.82142,139.90528,1],"952515200440":[36.40251,139.70368,1],"952515200450":[36.22456,139.57157,1],"952515200460":[35.93614,139.68786,1],"952515200100":[36.67994,139.01935,1],"952515200110":[36.47722,139.01792,1],"952515200130":[36.32517,139.07526,1],"952515200140":[36.12288,139.24804,1],"952515200220":[36.55228,138.14294,1],"952515200230":[36.29491,138.66973,1],"952515200240":[36.23861,138.89488,1],"952525600010":[35.64221,139.25515,1],"952525600020":[35.63193,139.06377,1],"952525600030":[35.60001,138.88603,1],"952525600040":[35.95474,138.19341,1],"952525600050":[36.05161,138.04351,1],"952525400060":[35.58681,139.56945,1],"952525400070":[35.41587,139.3113,1],"952525400080":[35.35292,139.23013,1],"954525400010":[35.29629,138.9465,1],"952515201200":[35.4076,140.25078,1],"952515201210":[35.62201,140.3815,1],"952515201220":[35.86264,140.39251,1],"952515201230":[36.03495,140.12253,1],"952515201240":[36.08931,139.89238,1],"952515201250":[36.00027,139.52107,1],"952515201260":[35.82067,139.36838,1],"952525401200":[35.5267,139.36043,1],"952525400500":[35.25305,138.4689,1],"952525401000":[35.29598,139.26263,1],"952525401010":[35.24515,139.13396,1],"952515200010":[35.80353,139.87384,1],"952515200020":[35.8407,139.85525,1],"952515200030":[35.83186,139.65372,1],"952515200500":[36.74468,140.67961,1],"952515200510":[35.90849,139.93703,1],"952515200600":[36.35945,140.08303,1],"952515200700":[36.30312,140.4134,1],"952515200710":[36.23156,140.42518,1],"952515200720":[35.83632,140.4512,1],"952515200730":[35.67088,140.11988,1],"952515200740":[35.69508,139.95455,1],"952515200810":[35.19565,139.85944,1],"952515200820":[35.38526,139.99753,1],"952515201000":[35.62458,140.14349,1],"952515201100":[35.58737,140.17914,1],"952515201300":[35.47454,139.5967,1],"952515201310":[35.60661,139.64082,1],"952515201400":[35.4502,139.57177,1],"952515201500":[35.33346,139.59417,1],"952515201510":[35.3828,139.5848,1],"952515201550":[35.36061,139.6371,1],"952515200410":[37.05694,140.10294,1],"952525400010":[35.3616,139.02267,1],"02002":[34.62837,133.79205,1],"02005":[34.65374,133.80509,1],"02006":[34.46918,133.01113,1],"02004":[34.44994,132.7,1],"02003":[34.45411,132.59392,1],"02007":[34.36503,132.31692,1],"02008":[34.09857,132.10214,1],"02009":[34.88833,133.28075,1],"02015":[34.8664,133.15135,1],"02010":[34.66155,132.52676,1],"02016":[34.35164,131.94576,1],"02011":[34.13119,131.45458,1],"02012":[34.09267,131.07784,1],"02001":[34.8622,133.68007,1],"02013":[35.27146,133.61893,1],"02014":[34.82801,132.40152,1],"950511000070":[44.01015,142.43578,1],"950511000020":[43.74701,142.19907,1],"950511000030":[43.24529,141.83118,1],"950511000080":[43.09466,141.49697,1],"950511000040":[42.92369,141.51723,1],"950511000050":[42.62381,140.5403,1],"950511000120":[42.66396,141.5802,1],"950511000110":[42.20608,140.39841,1],"950511000190":[42.41848,140.31515,1],"950511000200":[42.81941,141.64524,1],"950511000210":[43.04137,141.4383,1],"950511000220":[43.10512,141.59554,1],"950511000230":[43.33247,141.88371,1],"950511000240":[43.51519,141.89122,1],"950511000250":[43.6906,142.07502,1],"950511000260":[43.83708,142.40945,1],"950511000010":[43.10155,141.31157,1],"950511000090":[43.15042,141.11011,1],"950511000130":[42.91487,141.96707,1],"950511000140":[43.04292,142.66267,1],"950511000060":[43.01913,142.7603,1],"950511000150":[43.10778,143.57858,1],"950511000170":[42.93681,142.09789,1],"950511000180":[42.91847,142.1969,1],"950511000160":[43.18948,140.87358,1],"950511000100":[43.00549,142.41657,1],"04001":[33.73773,130.51996,1],"04002":[33.63112,130.48614,1],"04003":[33.53237,130.49315,1],"04004":[33.44297,130.53192,1],"04005":[33.39771,130.54004,1],"04006":[33.39771,130.54004,1],"04009":[33.25312,130.53848,1],"04010":[33.12841,130.51843,1],"04007":[33.39771,130.54004,1],"04008":[33.39771,130.54004,1],"04033":[34.0713,131.5845,1],"04038":[33.14616,129.77687,1],"04039":[33.6039,130.5867,1],"04040":[33.59979,130.60671,1],"04030":[33.96452,130.95422,1],"04031":[33.87501,130.96456,1],"04037":[33.87501,130.96456,1],"04011":[33.77964,130.70106,1],"04012":[33.77487,130.69076,1],"04041":[33.58693,130.49995,1],"04042":[33.58693,130.49995,1],"04022":[33.01288,130.58574,1],"04023":[33.01288,130.58574,1],"04024":[32.80942,130.79436,1],"04025":[32.80942,130.79436,1],"04026":[32.70824,130.75737,1],"04027":[32.70824,130.75737,1],"04028":[32.54269,130.68255,1],"04032":[32.54269,130.68255,1],"04029":[31.7289,130.61353,1],"04034":[32.2005,131.48648,1],"04035":[32.2005,131.48648,1],"04036":[32.90235,129.98056,1]};
  const fw = s => s.replace(/[A-Za-z]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xFEE0));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function geocode(title) {
    let t = fw(title.trim()).replace(/[（(][^）)]*[）)]/g, '').replace(/ＳＩＣ/g, 'スマートＩＣ')
      .replace(/一般道側駐車場|本線料金所|本線|出口|入口/g, '').replace(/(付近|間|上り|下り|上|下)+$/g, '');
    const parts = t.split(/[〜～~－]/).map(s => s.replace(/(付近|間)$/, '').replace(/[ 　]/g, '')).filter(Boolean);
    const pts = [];
    for (const p of parts) {
      const sufs = /(ＩＣ|ＪＣＴ|ＳＡ|ＰＡ)$/.test(p) ? [''] : ['ＩＣ', 'ＳＡ', 'ＰＡ', 'ＪＣＴ'];
      let hit = null;
      for (const s of sufs) {
        await sleep(300);
        const r = await fetch('https://msearch.gsi.go.jp/address-search/AddressSearch?q=' + encodeURIComponent(p + s));
        if (!r.ok) continue;
        const a = (await r.json()).filter(f => f.properties.title === p + s);
        if (a.length === 1) { hit = a[0].geometry.coordinates; break; }
      }
      if (!hit) return null;
      pts.push(hit);
    }
    if (!pts.length) return null;
    return [pts.reduce((s, p) => s + p[1], 0) / pts.length, pts.reduce((s, p) => s + p[0], 0) / pts.length];
  }

  async function jp_ihighway() {
    const r = await fetch('https://ihighway.jp/datas/json/cameraInfo.json', { headers: { 'User-Agent': UA, Referer: 'https://ihighway.jp/pcsite/' } });
    if (!r.ok) throw new Error('cameraInfo ' + r.status);
    const j = await r.json();
    const out = [];
    let geo = 0;
    for (const area in j) for (const kind in j[area]) for (const o of j[area][kind] || []) {
      let ll = COORDS[o.id];
      if (!ll && geo < 40) { geo++; try { ll = await geocode(o.title); } catch { ll = null; } }
      if (!ll) continue;
      out.push({
        id: 'jp_ihighway-' + o.id,
        name: (o.place || ((o.roadName || '') + ' ' + o.title)).trim(),
        city: o.roadName || '',
        country: 'JP',
        lat: ll[0], lng: ll[1],
        imageUrl: 'https://ihighway.jp/camera/webcam' + o.id + '.jpg',
        pageUrl: 'https://ihighway.jp/pcsite/index.html?contents=map',
        src: 'jp_ihighway',
      });
    }
    if (!out.length) throw new Error('no cameras');
    return out;
  }
  PARTS.jp_ihighway = jp_ihighway;
}

// --- jp_jma_volcano.mjs ---
{
  // 気象庁 火山監視カメラ画像。座標は camicon.geojson (WGS84)。
  // 注意: 画像は時刻入りパス (.../camera/<id>/YYYYMMDDhhmmss.jpg, 約2分毎・約1時間分のみ保持) のため、
  // 各カメラページ(volcam.php)から実行時点の最新ファイルを解決する。12時間後には消えている可能性が高い。
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const B = 'https://www.data.jma.go.jp/vois/data/obs/volcam/';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function jp_jma_volcano() {
    const r = await fetch(B + 'param/geojson/camicon.geojson', { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error('camicon ' + r.status);
    const g = await r.json();
    const out = [];
    for (const f of g.features || []) {
      const code = f.properties?.code;
      const [lng, lat] = f.geometry?.coordinates || [];
      if (!code || !lat) continue;
      await sleep(300);
      let img = null;
      try {
        const p = await fetch(`${B}volcam.php?VC=${code}`, { headers: { 'User-Agent': UA } });
        if (p.ok) {
          const h = await p.text();
          const m = h.match(/file_array\[0\]="\.\.\/(camera\/[^"]+\.jpg)"/);
          if (m) img = 'https://www.data.jma.go.jp/vois/data/obs/' + m[1];
        }
      } catch {}
      if (!img) continue;
      const name = f.properties.name;
      out.push({
        id: 'jp_jma_volcano-' + code,
        name: name + ' (火山監視カメラ)',
        city: name.split(' ')[0],
        country: 'JP',
        lat, lng,
        imageUrl: img,
        imageVolatile: true,
        pageUrl: `${B}volcam.php?VC=${code}`,
        src: 'jp_jma_volcano',
      });
    }
    if (!out.length) throw new Error('no volcano cams');
    return out;
  }
  PARTS.jp_jma_volcano = jp_jma_volcano;
}

// --- jp_kaiho.mjs ---
{
  // 海上保安庁 海の安全情報 ライブカメラ (灯台・航路標識等)。座標はAPIのWGS84。
  // 画像は固定URL getthumbnail?id=N (640x480, 随時更新)。HLS も併記。
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const B = 'https://camera.mics.kaiho.mlit.go.jp';
  async function jp_kaiho() {
    const r = await fetch(B + '/camportalAPI/camera/getlist', { headers: { 'User-Agent': UA, Referer: B + '/camportal/cameralist.html' } });
    if (!r.ok) throw new Error('kaiho getlist ' + r.status);
    const l = (await r.json()).live_camera_list;
    if (!Array.isArray(l) || !l.length) throw new Error('kaiho empty');
    return l.filter(c => c.latitude && c.longitude).map(c => ({
      id: 'jp_kaiho-' + c.base_name,
      name: c.jp_name,
      city: c.hoanbu || c.kanku,
      country: 'JP',
      lat: +c.latitude, lng: +c.longitude,
      imageUrl: `${B}/camportalAPI/camera/getthumbnail?id=${c.id}`,
      hlsUrl: `${B}/realmovie/${c.base_name}-live.m3u8`,
      pageUrl: `${B}/camstream/${c.base_name}/`,
      src: 'jp_kaiho',
    }));
  }
  PARTS.jp_kaiho = jp_kaiho;
}

// --- jp_nexco_east.mjs ---
{
  // NEXCO東日本 ドラとら(drivetraffic.jp) 地図のライブカメラ層。座標は日本測地系(ms)→WGS84 近似変換。
  // 画像は固定URL(cdn-livecamera-pic.drivetraffic.jp/l/<id>.jpg、約5分ごとに上書き)。
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

  function tky2wgs(lat, lng) {
    return [
      lat - 0.00010695 * lat + 0.000017464 * lng + 0.0046017,
      lng - 0.000046038 * lat - 0.000083043 * lng + 0.010040,
    ];
  }

  async function jp_nexco_east() {
    const top = await fetch('https://www.drivetraffic.jp/', { headers: { 'User-Agent': UA } });
    if (!top.ok) throw new Error('drivetraffic top ' + top.status);
    const html = await top.text();
    const tok = (html.match(/name="csrf-token" content="([^"]+)"/) || [])[1];
    const cookies = (top.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
    if (!tok) throw new Error('csrf token not found');
    const now = new Date(Date.now() + 9 * 3600e3).toISOString();
    const fctime = now.slice(0, 4) + now.slice(5, 7) + now.slice(8, 10) + now.slice(11, 13);
    // bbx = miny,minx,maxy,maxx (ミリ秒単位の度) — 日本全域
    const url = `https://www.drivetraffic.jp/cgi/getLumpResult?fctime=${fctime}&bbx=86400000,439200000,165600000,525600000&center=129600000,482400000&cgi=2,3,5&tab=3`;
    const r = await fetch(url, {
      headers: {
        'User-Agent': UA, 'X-CSRF-TOKEN': tok, 'X-Requested-With': 'XMLHttpRequest',
        Referer: 'https://www.drivetraffic.jp/', Cookie: cookies,
      },
    });
    if (!r.ok) throw new Error('getLumpResult ' + r.status);
    const j = await r.json();
    const data = j?.weather_camera_info?.data;
    if (!Array.isArray(data) || !data.length) throw new Error('no camera data');
    const out = [];
    const seen = new Set();
    for (const d of data) {
      const [, camid, camnm, ponm, imgnm, , point] = d;
      if (!imgnm || !point || seen.has(imgnm)) continue;
      seen.add(imgnm);
      const [x, y] = point.split(',').map(Number);
      const [lat, lng] = tky2wgs(y / 3600000, x / 3600000);
      const id = imgnm.replace(/\.jpg$/i, '');
      out.push({
        id: `jp_nexco_east-${id}`,
        name: camnm + (ponm ? ` (${ponm})` : ''),
        city: (camnm || '').split(' ')[0] || 'NEXCO East',
        country: 'JP',
        lat: +lat.toFixed(6), lng: +lng.toFixed(6),
        imageUrl: `https://cdn-livecamera-pic.drivetraffic.jp/l/${imgnm}`,
        pageUrl: 'https://www.driveplaza.com/traffic/camera/',
        src: 'jp_nexco_east',
      });
    }
    return out;
  }
  PARTS.jp_nexco_east = jp_nexco_east;
}

// --- jp_river_aichi.mjs ---
{
  // 愛知県 川の防災情報 (www.kasen-aichi.jp) 河川監視カメラ
  // 좌표: DangerManageOverview.html 의 CameraIcon 레이어 JSON, 화상: CameraList_N.html
  // (簡易型 카메라는 cam.river.go.jp 화상이라 river.go.jp 수집금지 방침에 따라 제외)
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://www.kasen-aichi.jp';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function get(url, allow404 = false) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (allow404 && res.status === 404) return null;
    if (!res.ok) throw new Error(`jp_river_aichi HTTP ${res.status} ${url}`);
    return res.text();
  }

  async function jp_river_aichi() {
    const ov = await get(`${BASE}/DangerManageOverview.html`);
    const m = ov.match(/\{"layerName":"LAYER_NAME_CAMERA_STA","type":"CameraIcon","json":"((?:[^"\\]|\\.)*)"\}/);
    if (!m) throw new Error('jp_river_aichi: camera layer not found');
    const stas = JSON.parse(JSON.parse(`"${m[1]}"`));

    const img = new Map(); // StaId -> image file
    for (let n = 1; n <= 10; n++) {
      const html = await get(`${BASE}/CameraList_${n}.html`, true);
      if (html) {
        for (const x of html.matchAll(/href='CameraImage_\d+_(\d+)\.html'[^>]*><img src='([^'?]+)/g)) {
          if (x[2].startsWith('Images/CameraImage/')) img.set(Number(x[1]), x[2]);
        }
      }
      await sleep(250);
    }
    const out = [];
    for (const s of stas) {
      const file = img.get(s.StaId);
      if (!file || !Number.isFinite(s.Lat) || !Number.isFinite(s.Lon)) continue;
      out.push({
        id: `jp_river_aichi-${s.StaId}`,
        name: s.StaName,
        city: '愛知県',
        country: 'JP',
        lat: s.Lat, lng: s.Lon,
        imageUrl: `${BASE}/${file}`, // 고정 주소(최신으로 덮어씀)
        pageUrl: /^https?:/.test(s.DetailPageUrl) ? s.DetailPageUrl : `${BASE}/${s.DetailPageUrl}`,
        src: 'jp_river_aichi',
      });
    }
    if (!out.length) throw new Error('jp_river_aichi: 0 cameras');
    return out;
  }
  PARTS.jp_river_aichi = jp_river_aichi;
}

// --- jp_river_fukuoka.mjs ---
{
  // 福岡県総合防災情報 — 河川カメラ (sogo-bousai.pref.fukuoka.lg.jp)
  // 목록: GIS 레이어 JSON (geom=POINT(lon lat), WGS84). 이미지: 시각 파라미터 없이 최신 화상 고정 주소.
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const LIST = 'http://sogo-bousai2.pref.fukuoka.lg.jp/kanri/gis/totalinfoimage/cam/river_camera.json';
  const IMG = 'https://sogo-bousai.pref.fukuoka.lg.jp/river/servlet/bousaiweb.servletBousaiITVCameraImage?sz=VGA&nw=0&sn=';
  const PAGE = 'https://sogo-bousai.pref.fukuoka.lg.jp/river/servlet/bousaiweb.servletBousaiContents?tab=0&nw=0&dk=15&style=itv_detail&sn=';

  async function jp_river_fukuoka() {
    const r = await fetch(LIST, { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`jp_river_fukuoka list HTTP ${r.status}`);
    const j = await r.json();
    if (!Array.isArray(j.datas)) throw new Error('jp_river_fukuoka: unexpected JSON');
    const out = [];
    for (const d of j.datas) {
      const sn = (d.linkurl || '').match(/[?&]sn=(\d+)/)?.[1];
      const m = (d.geom || '').match(/POINT\(([-\d.]+)\s+([-\d.]+)\)/);
      if (!sn || !m) continue;
      let river = '';
      try { river = (JSON.parse(d.comment).datas || []).find((x) => x.item === '河川名')?.val || ''; } catch {}
      out.push({
        id: `jp_river_fukuoka-${sn}`,
        name: river ? `${d.label}（${river}）` : d.label,
        city: '福岡県',
        country: 'JP',
        lat: +m[2],
        lng: +m[1],
        imageUrl: IMG + sn,
        pageUrl: PAGE + sn,
        src: 'jp_river_fukuoka',
      });
    }
    if (!out.length) throw new Error('jp_river_fukuoka: 0 cameras');
    return out;
  }
  PARTS.jp_river_fukuoka = jp_river_fukuoka;
}

// --- jp_river_gifu.mjs ---
{
  // 岐阜県 川の防災情報 (www.kasen.pref.gifu.lg.jp) CCTV 静止画
  // 화상은 시각 포함 경로(10분 간격, 수일 이상 보존) → 최신 목록 JSON 의 경로를 그대로 사용
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'http://www.kasen.pref.gifu.lg.jp';

  async function jp_river_gifu() {
    const res = await fetch(`${BASE}/data/map_camera_recent.json5?_=${Date.now()}`, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`jp_river_gifu HTTP ${res.status}`);
    const text = (await res.text()).replace(/^\s*\{\s*M\s*:/, '{"M":'); // JSON5: 최상위 키만 따옴표 없음
    const M = JSON.parse(text).M || {};
    const list = M.camera_info_vals || [];
    // 정지·고장 카메라는 마지막 화상이 수일 전 경로로 남아 있고 이미 삭제됨(302) → 최신 시각 기준 2일 이내만
    const toMs = (s) => Date.parse(String(s || '').slice(0, 19).replace(/\//g, '-').replace(' ', 'T') + '+09:00');
    const latest = toMs(M.ts) || Date.now();
    const out = [];
    for (const c of list) {
      const thumb = c.vals?.cctv_thumbnail;
      const lat = Number(c.lat), lng = Number(c.lon);
      if (!thumb || !(latest - toMs(c.vals?.ts) < 2 * 86400e3) || !Number.isFinite(lat) || !Number.isFinite(lng) || !lat || !lng) continue;
      out.push({
        id: `jp_river_gifu-${c.id}`,
        name: [c.river_name, c.name].filter(Boolean).join(' '),
        city: c.adrname || '岐阜県',
        country: 'JP',
        lat, lng,
        imageUrl: `${BASE}/${thumb.replace(/_tmb\.jpg$/, '.jpg')}`,
        pageUrl: `${BASE}/`,
        src: 'jp_river_gifu',
      });
    }
    if (!out.length) throw new Error('jp_river_gifu: 0 cameras');
    return out;
  }
  PARTS.jp_river_gifu = jp_river_gifu;
}

// --- jp_river_hiroshima.mjs ---
{
  // 広島県 DoboX オープンデータ「県内のカメラ情報」(CSV, WGS84 緯度経度) 중 管理区分=河川 인 市町 관리 하천카메라.
  // - 北広島町: 町 서버 고정 jpg
  // - 坂町: 中電工 VMS 공개 정지화 GetImage (최신 화상 고정 주소)
  // - 東広島市: kamon.ne.jp 공개 페이지에서 고정 jpg 해석
  // 제외: 국토교통성(river.go.jp → 수집 금지), 広島県 kasen-bousai(해외 IP CloudFront 지역차단)
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const CSV_URL = 'https://hiroshima-dobox.jp/resource_download/39780';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function parseCsv(text) {
    const rows = [];
    let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
        else cur += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(cur); cur = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(cur); rows.push(row); row = []; cur = '';
      } else cur += c;
    }
    if (cur || row.length) { row.push(cur); rows.push(row); }
    return rows;
  }

  async function resolveKamon(pageUrl) {
    const r = await fetch(pageUrl, { headers: { 'User-Agent': UA } });
    if (!r.ok) return null;
    const html = await r.text();
    const m = [...html.matchAll(/src="([^"]*kasen_cam\/[^"]+\.jpg)"/gi)].map((x) => x[1]).filter((u) => !/-h\.jpg$/i.test(u));
    return m[0] ? new URL(m[0], pageUrl).href : null;
  }

  async function jp_river_hiroshima() {
    const r = await fetch(CSV_URL, { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`jp_river_hiroshima CSV HTTP ${r.status}`);
    const rows = parseCsv((await r.text()).replace(/^﻿/, '')).filter((x) => x.length > 5);
    const head = rows.shift();
    const col = (n) => head.indexOf(n);
    const [cNo, cName, cAddr, cRiver, cLat, cLng, cUrl, cOwner, cKind] =
      ['No.', 'カメラ名', '住所', '路河川名等', '緯度', '経度', '公開URL', '所管', '管理区分'].map(col);
    const out = [];
    for (const x of rows) {
      if (x[cKind] !== '河川' || x[cOwner] === '国土交通省') continue;
      const url = x[cUrl] || '';
      let imageUrl = null;
      if (/river\.go\.jp|kasen-bousai\.pref\.hiroshima/.test(url)) continue;
      if (/\.jpe?g$/i.test(url)) imageUrl = url;
      else if (/chudenko-svc\.net\/StillListMobile/.test(url)) {
        const c = new URL(url).searchParams.get('c');
        if (c) imageUrl = `https://vms1.chudenko-svc.net/StillListMobile/PublicList/GetImage?fName=${encodeURIComponent(c)}&skip=T`;
      } else if (/kamon\.ne\.jp\/live-cam/.test(url)) {
        imageUrl = await resolveKamon(url).catch(() => null);
        await sleep(250);
      }
      const lat = parseFloat(x[cLat]), lng = parseFloat(x[cLng]);
      if (!imageUrl || !isFinite(lat) || !isFinite(lng)) continue;
      out.push({
        id: `jp_river_hiroshima-${x[cNo]}`,
        name: x[cRiver] ? `${x[cName]}（${x[cRiver]}）` : x[cName],
        city: (x[cAddr] || x[cOwner] || '').trim(),
        country: 'JP',
        lat, lng,
        imageUrl,
        pageUrl: url,
        src: 'jp_river_hiroshima',
      });
    }
    if (!out.length) throw new Error('jp_river_hiroshima: 0 cameras');
    return out;
  }
  PARTS.jp_river_hiroshima = jp_river_hiroshima;
}

// --- jp_river_ibaraki.mjs ---
{
  // 茨城県 土木部 雨量・河川水位情報 (www.kasen.pref.ibaraki.jp) 河川カメラ
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'http://www.kasen.pref.ibaraki.jp';

  async function jp_river_ibaraki() {
    const res = await fetch(`${BASE}/pc/ajax/itv.json?_=${Date.now()}`, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`jp_river_ibaraki HTTP ${res.status}`);
    const data = JSON.parse(new TextDecoder('shift_jis').decode(await res.arrayBuffer()));
    const out = [];
    for (const [sn, v] of Object.entries(data)) {
      const lat = Number(v.lat), lng = Number(v.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !lat || !lng) continue;
      const no = String(sn).padStart(3, '0');
      out.push({
        id: `jp_river_ibaraki-${sn}`,
        name: [v.rn, v.an].filter(Boolean).join(' '),
        city: v.ln || '茨城県',
        country: 'JP',
        lat, lng,
        imageUrl: `${BASE}/camData/now_${no}.jpg`, // 고정 주소(최신)
        pageUrl: `${BASE}/pc/`,
        src: 'jp_river_ibaraki',
      });
    }
    if (!out.length) throw new Error('jp_river_ibaraki: 0 cameras');
    return out;
  }
  PARTS.jp_river_ibaraki = jp_river_ibaraki;
}

// --- jp_river_kanagawa.mjs ---
{
  // 神奈川県 雨量水位情報 (pref.kanagawa.jp/sys/suibou) 河川監視カメラ
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://www.pref.kanagawa.jp/sys/suibou';

  async function jp_river_kanagawa() {
    const res = await fetch(`${BASE}/dyn/sp/map/MapCameraNow.json?time=${Date.now()}`, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`jp_river_kanagawa HTTP ${res.status}`);
    const json = await res.json();
    const out = [];
    for (const c of json.data || []) {
      if (c.hidden) continue; // 카메라 억제 지점
      const obs = String(c.id || '').replace(/^camera\./, '');
      if (!obs || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) continue;
      const pt = obs.replace(/_\d+$/, '');
      out.push({
        id: `jp_river_kanagawa-${obs}`,
        name: String(c.name || obs).replace(/\s*\[[^\]]*\]\s*$/, ''),
        city: '神奈川県',
        country: 'JP',
        lat: c.lat, lng: c.lng,
        imageUrl: `${BASE}/dyn/camera/latest/big/${obs}.jpg`, // 고정 주소(latest)
        pageUrl: `${BASE}/web_general/suibou_joho/html/camera/detail/p20102_11_${pt}.html`,
        src: 'jp_river_kanagawa',
      });
    }
    if (!out.length) throw new Error('jp_river_kanagawa: 0 cameras');
    return out;
  }
  PARTS.jp_river_kanagawa = jp_river_kanagawa;
}

// --- jp_river_niigata.mjs ---
{
  // 新潟県河川防災情報システム (doboku-bousai.pref.niigata.jp) 河川カメラ
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'http://doboku-bousai.pref.niigata.jp/kasen_s/servlet';

  async function jp_river_niigata() {
    const url = `${BASE}/bousaiweb.servletBousaiContents?dk=15&style=itv_map&mp=0&no=0&fn=0&cn=0&nw=1&tm=&omp=0&_=${Date.now()}`;
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`jp_river_niigata HTTP ${res.status}`);
    const text = new TextDecoder('shift_jis').decode(await res.arrayBuffer());
    const data = JSON.parse(text);
    const out = [];
    for (const [sn, v] of Object.entries(data)) {
      const lat = Number(v.lat), lng = Number(v.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !lat || !lng) continue;
      out.push({
        id: `jp_river_niigata-${sn}`,
        name: [v.rn, v.an].filter(Boolean).join(' '),
        city: v.ad || '',
        country: 'JP',
        lat, lng,
        // tm 생략 시 최신 화상 (고정 주소)
        imageUrl: `${BASE}/bousaiweb.servletBousaiITVCameraImage?width=640&nw=1&sn=${sn}`,
        pageUrl: `${BASE}/bousaiweb.servletBousaiContents?style=itv_detail&dk=15&mp=4&fn=0&cn=${v.city}&nw=1&sv=3&it=1&no=${v.city}&sn=${sn}`,
        src: 'jp_river_niigata',
      });
    }
    if (!out.length) throw new Error('jp_river_niigata: 0 cameras');
    return out;
  }
  PARTS.jp_river_niigata = jp_river_niigata;
}

// --- jp_river_okinawa.mjs ---
{
  // 沖縄県河川情報システム (bousai-kasen.pref.okinawa.jp) — 河川監視カメラ
  // 목록·좌표: dat_js/DBDAT_inf.js 의 gInf.cam[] (lat/lon WGS84 십진). 이미지: img_cam/p-NN.jpg (최신, 고정 주소)
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'http://bousai-kasen.pref.okinawa.jp/river/kasen/';

  async function jp_river_okinawa() {
    const r = await fetch(BASE + 'dat_js/DBDAT_inf.js', { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`jp_river_okinawa HTTP ${r.status}`);
    const js = await r.text();
    const i = js.search(/\bcam\s*:\s*\[/);
    if (i < 0) throw new Error('jp_river_okinawa: cam[] not found');
    const seg = js.slice(i, js.indexOf(']', i));
    const out = [];
    for (const m of seg.matchAll(/\{([^}]*)\}/g)) {
      const o = {};
      for (const kv of m[1].matchAll(/(\w+)\s*:\s*('([^']*)'|[-\d.]+)/g)) o[kv[1]] = kv[3] !== undefined ? kv[3] : +kv[2];
      if (!o.no || !isFinite(o.lat) || !isFinite(o.lon)) continue;
      const nn = String(o.no).padStart(2, '0');
      out.push({
        id: `jp_river_okinawa-${o.no}`,
        name: o.ksn ? `${o.name}（${o.ksn}）` : o.name,
        city: o.ofc ? `沖縄県 ${o.ofc}` : '沖縄県',
        country: 'JP',
        lat: o.lat,
        lng: o.lon,
        imageUrl: `${BASE}img_cam/p-${nn}.jpg`,
        pageUrl: `${BASE}cam.html?g=32&cam=${o.no}`,
        src: 'jp_river_okinawa',
      });
    }
    if (!out.length) throw new Error('jp_river_okinawa: 0 cameras');
    return out;
  }
  PARTS.jp_river_okinawa = jp_river_okinawa;
}

// --- jp_river_osaka.mjs ---
{
  // 大阪府河川防災情報 (osaka-kasen-portal.net) — 河川カメラ
  // 목록: publicdata/ja/camera_listJp.json (이미지 고정 주소), 좌표: publicdata/gis_Pc_jp.json 의 '河川カメラ' 레이어 (EPSG:3857 → WGS84)
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://www.osaka-kasen-portal.net/suibou/';

  async function getJson(url) {
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`jp_river_osaka HTTP ${r.status} ${url}`);
    return r.json();
  }

  function merc2ll(x, y) {
    const lng = (x / 6378137) * (180 / Math.PI);
    const lat = (2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2) * (180 / Math.PI);
    return [lat, lng];
  }

  function collectPoints(o, pts) {
    if (Array.isArray(o)) { for (const v of o) collectPoints(v, pts); return; }
    if (!o || typeof o !== 'object') return;
    if (o.type === 'Feature' && o.id && o.geometry?.type === 'Point') pts.set(String(o.id), o.geometry.coordinates);
    for (const v of Object.values(o)) collectPoints(v, pts);
  }

  async function jp_river_osaka() {
    const [list, gis] = await Promise.all([
      getJson(BASE + 'publicdata/ja/camera_listJp.json'),
      getJson(BASE + 'publicdata/gis_Pc_jp.json'),
    ]);
    const layer = (gis.layersDefinitionList || []).find((l) => l.name === '河川カメラ');
    const pts = new Map();
    collectPoints(layer || gis, pts);
    const out = [];
    for (const c of list) {
      const p = pts.get(String(c.cameraId));
      if (!p || !c.cameraURL) continue;
      let [lat, lng] = Math.abs(p[0]) > 180 ? merc2ll(p[0], p[1]) : [p[1], p[0]];
      out.push({
        id: `jp_river_osaka-${c.cameraId}`,
        name: c.hyojiNm,
        city: c.jusho || '大阪府',
        country: 'JP',
        lat: +lat.toFixed(6),
        lng: +lng.toFixed(6),
        imageUrl: c.cameraURL,
        pageUrl: BASE + 'public/ja/gis.html',
        src: 'jp_river_osaka',
      });
    }
    if (!out.length) throw new Error('jp_river_osaka: 0 cameras');
    return out;
  }
  PARTS.jp_river_osaka = jp_river_osaka;
}

// --- jp_river_saitama.mjs ---
{
  // 埼玉県 川の防災情報 (suibo-river.pref.saitama.lg.jp) 河川監視カメラ
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://suibo-river.pref.saitama.lg.jp';

  async function get(url) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`jp_river_saitama HTTP ${res.status} ${url}`);
    return res.text();
  }

  function parseCsv(text) {
    const rows = [];
    for (const line of text.split(/\r?\n/)) {
      if (!line) continue;
      const row = []; let cur = '', q = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
        else if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; } else cur += ch;
      }
      row.push(cur); rows.push(row);
    }
    return rows;
  }

  async function jp_river_saitama() {
    const t = Date.now();
    const [geo, csv] = await Promise.all([
      get(`${BASE}/geojson/saitama_camera.geojson?_=${t}`).then(JSON.parse),
      get(`${BASE}/chitenconfig/CameraList.csv?_=${t}`).then(parseCsv),
    ]);
    const conf = new Map();
    for (const r of csv.slice(1)) conf.set(`${r[2]}|${r[6]}`, r);
    const out = [];
    const seen = new Set();
    for (const f of geo.features || []) {
      const p = f.properties || {};
      const [lng, lat] = f.geometry?.coordinates || []; // EPSG:4612(JGD2000) ≈ WGS84
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
      const r = conf.get(`${p.code}|${p.type}`);
      if (!r) continue;
      const sides = [];
      if (r[9] === '1' && r[8]) sides.push(['u', r[8]]);
      if (r[12] === '1' && r[11]) sides.push(['d', r[11]]);
      for (const [side, file] of sides) {
        const id = `jp_river_saitama-${p.code}${sides.length > 1 ? '-' + side : ''}`;
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({
          id,
          name: `${p.river ? p.river + ' ' : ''}${p.name}${sides.length > 1 ? (side === 'u' ? '(上流)' : '(下流)') : ''}`,
          city: p.address || r[5] || '',
          country: 'JP',
          lat, lng,
          imageUrl: `${BASE}/hyoujidata/camera/${file}`, // 고정 주소(최신으로 덮어씀)
          pageUrl: p.type === '0' && r[14] ? r[14] : `${BASE}/suiiDetail.html?ccd=${p.code}`,
          src: 'jp_river_saitama',
        });
      }
    }
    if (!out.length) throw new Error('jp_river_saitama: 0 cameras');
    return out;
  }
  PARTS.jp_river_saitama = jp_river_saitama;
}

// --- jp_river_tokyo.mjs ---
{
  // 東京都 水防災総合情報システム (kasen-suibo.metro.tokyo.lg.jp) 河川カメラ
  // 화상은 시각 포함 경로(5분 간격, 24시간 보존) → 카메라별 상세 페이지에서 최신 경로를 해석해 넣는다.
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const ROOT = 'https://www.kasen-suibo.metro.tokyo.lg.jp';
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function get(url) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`jp_river_tokyo HTTP ${res.status} ${url}`);
    return res.text();
  }

  function arr(html, name) {
    const m = html.match(new RegExp(name + String.raw`\s*=\s*(?:new Array\(|\[)([\s\S]*?)(?:\)|\]);`));
    if (!m) throw new Error(`jp_river_tokyo: array ${name} not found`);
    return [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
  }

  async function jp_river_tokyo() {
    const top = await get(`${ROOT}/im/uryosuii/tsim0102g.html`);
    const kbn = arr(top, 'arrryKansokujoKbn');
    const nm = arr(top, 'arrryKansokujoNm');
    const cd = arr(top, 'arrryKansokujoCd');
    const tg = arr(top, 'arrryTougouCd');
    const latD = arr(top, 'arrayIdoFun'), latM = arr(top, 'arrryIdoFun'), latS = arr(top, 'arrryIdoByo');
    const lngD = arr(top, 'arrryKeidoDo'), lngM = arr(top, 'arrryKeidoFun'), lngS = arr(top, 'arrryKeidoByo');
    let video = [];
    try { video = arr(top, 'arrryVideoPageAddress'); } catch {}

    const cams = [];
    for (let i = 0; i < kbn.length; i++) {
      if (kbn[i] !== '07') continue; // 07 = 河川映像(都 카메라)
      const lat = +latD[i] + +latM[i] / 60 + +latS[i] / 3600;
      const lng = +lngD[i] + +lngM[i] / 60 + +lngS[i] / 3600;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !lat || !lng) continue;
      cams.push({ i, cd: cd[i], tg: tg[i], name: nm[i], lat, lng, video: video[i] });
    }
    if (!cams.length) throw new Error('jp_river_tokyo: 0 cameras in list');

    const out = [];
    const worker = async (queue) => {
      for (let c; (c = queue.shift()); ) {
        const pageUrl = `${ROOT}/im/uryosuii/tsim0105g_${c.tg}.html`;
        try {
          const html = await get(pageUrl);
          const imgs = [...html.matchAll(new RegExp(`img/itv/${c.cd}/(${c.cd}\\d{14}\\.jpe?g)`, 'g'))].map((m) => m[1]);
          if (imgs.length) {
            imgs.sort();
            const o = {
              id: `jp_river_tokyo-${c.cd}`,
              name: c.name,
              city: '東京都',
              country: 'JP',
              lat: c.lat, lng: c.lng,
              imageUrl: `${ROOT}/img/itv/${c.cd}/${imgs[imgs.length - 1]}`,
              pageUrl,
              src: 'jp_river_tokyo',
            };
            if (c.video && /^https?:\/\//.test(c.video)) o.videoUrl = c.video;
            out.push(o);
          }
        } catch { /* 개별 실패는 건너뜀 */ }
        await sleep(250);
      }
    };
    const queue = cams.slice();
    await Promise.all(Array.from({ length: 3 }, () => worker(queue)));
    if (!out.length) throw new Error('jp_river_tokyo: no camera images resolved');
    return out;
  }
  PARTS.jp_river_tokyo = jp_river_tokyo;
}

// --- jp_river_tottori.mjs ---
{
  // とっとり防災ナビ (tori-bousai.jp) — 鳥取県 河川監視カメラ
  // 목록·좌표: arcgis/kasenkanshi2.geojson (CRS84). 이미지: S3 의 최신 고정 주소 kasen/camera/<id>/camera.jpg
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const LIST = 'https://tori-bousai.jp/arcgis/kasenkanshi2.geojson';
  const IMG = 'https://tori-bousai.s3.ap-northeast-1.amazonaws.com/kasen/camera/';

  async function jp_river_tottori() {
    const r = await fetch(`${LIST}?v=${Date.now()}`, { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`jp_river_tottori HTTP ${r.status}`);
    const j = await r.json();
    const out = [];
    for (const f of j.features || []) {
      const p = f.properties || {};
      const [lng, lat] = f.geometry?.coordinates || [];
      if (!p.id || !isFinite(lat) || !isFinite(lng)) continue;
      const folder = /^\d+$/.test(String(p.id)) ? String(p.id).padStart(3, '0') : String(p.id);
      out.push({
        id: `jp_river_tottori-${p.id}`,
        name: p['河川名'] ? `${p.name}（${p['河川名']}）` : p.name,
        city: p['場所'] ? `鳥取県 ${p['場所']}` : '鳥取県',
        country: 'JP',
        lat: +lat,
        lng: +lng,
        imageUrl: `${IMG}${encodeURIComponent(folder)}/camera.jpg`,
        pageUrl: p['詳細URL'] ? `https://tori-bousai.jp/${p['詳細URL']}` : undefined,
        src: 'jp_river_tottori',
      });
    }
    if (!out.length) throw new Error('jp_river_tottori: 0 cameras');
    return out;
  }
  PARTS.jp_river_tottori = jp_river_tottori;
}

// --- jp_river_toyama.mjs ---
{
  // 富山県河川海岸カメラ・水位情報 (kawa.pref.toyama.jp/camera)
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://kawa.pref.toyama.jp/camera';

  async function get(url) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`jp_river_toyama HTTP ${res.status} ${url}`);
    return res.text();
  }

  async function jp_river_toyama() {
    const [js, csv, chiten] = await Promise.all([
      get(`${BASE}/contents/001/initmap.js?_=${Date.now()}`),
      get(`${BASE}/data/camname_data.csv?_=${Date.now()}`).catch(() => ''),
      get(`${BASE}/data/chitenn_data.csv?_=${Date.now()}`),
    ]);
    // 사이트와 동일하게 chitenn_data 2열이 '1'(운용중)인 지점만 표시 — 그 외는 화상 404
    const active = new Set();
    for (const line of chiten.split(/\r?\n/)) {
      const c = line.split(',');
      if (c[1] === '1') active.add((c[0] || '').trim());
    }
    const names = new Map();
    for (const line of csv.split(/\r?\n/)) {
      const c = line.split(',');
      const m = (c[0] || '').match(/(\d{7})$/);
      if (m && c[1]) names.set(m[1], { name: c[1].replace(/^.*\d{7}/, '').trim(), river: (c[5] || '').replace(/[\s　]/g, '') });
    }
    const out = [];
    const seen = new Set();
    for (const chunk of js.split('idx=SearchIndex_chiten(').slice(1)) {
      const id = chunk.match(/^"(\d+)"/)?.[1];
      const y = chunk.match(/var y = ([\d.]+);/)?.[1];
      const x = chunk.match(/var x = ([\d.]+);/)?.[1];
      const img = chunk.match(/<img src="(image\/[^"]+\.jpg)"/)?.[1];
      if (!id || !y || !x || !img || seen.has(id) || !active.has(id)) continue;
      seen.add(id);
      const n = names.get(id);
      out.push({
        id: `jp_river_toyama-${id}`,
        name: n ? [n.river, n.name].filter(Boolean).join(' ') : id,
        city: '富山県',
        country: 'JP',
        lat: Number(y), lng: Number(x),
        imageUrl: `${BASE}/${img}`, // 고정 주소(수 분마다 덮어씀)
        pageUrl: `${BASE}/liveview_window.html?camid=${id}`,
        src: 'jp_river_toyama',
      });
    }
    if (!out.length) throw new Error('jp_river_toyama: 0 cameras');
    return out;
  }
  PARTS.jp_river_toyama = jp_river_toyama;
}

// --- jp_river_yamaguchi.mjs ---
{
  // 山口県土木防災情報システム — 河川監視カメラ (y-bousai.pref.yamaguchi.lg.jp)
  // 좌표: 지도 페이지(kco_map.aspx datakdcd=13)의 Leaflet 마커 [lat,lng] (WGS84)
  // 이미지: 목록 페이지(krc_camera_list.aspx)에 실린 최신 시각 경로(img/cameraImage/YYYYMMDD/HHMM/<id>_M.jpg)를 해석해 _L(대) 사용.
  //         시각 경로지만 서버에 최소 수주 보존됨(12일 전 경로도 200 확인) → 12시간 주기 수집에 문제 없음.
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://y-bousai.pref.yamaguchi.lg.jp/citizen/';

  async function getText(url) {
    const r = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`jp_river_yamaguchi HTTP ${r.status} ${url}`);
    return r.text();
  }

  async function jp_river_yamaguchi() {
    const map = await getText(BASE + 'map/kco_map.aspx?menu=1&officecd=0&datakdcd=13');
    await new Promise((r) => setTimeout(r, 300));
    const list = await getText(BASE + 'camera/krc_camera_list.aspx');

    const pos = new Map();
    for (const m of map.matchAll(/markers\['marker_13_(\d+)_\d+'\] = L\.marker\(\[([\d.]+),([\d.]+)\][\s\S]*?観測局名<\/th><td[^>]*>([^<]+)</g)) {
      pos.set(m[1], { lat: +m[2], lng: +m[3], name: m[4].trim() });
    }

    const out = [];
    const re = /open_krc_camera\s*\(\s*'(\d+)'\s*\)">\s*<img[^>]*src="([^"]*cameraImage\/[^"]+_M\.jpg)"[\s\S]*?<\/table>/g;
    for (const m of list.matchAll(re)) {
      const st = m[1];
      const p = pos.get(st);
      if (!p) continue;
      const block = m[0];
      const txt = (label) => (block.match(new RegExp(`<th>${label}</th>\\s*<td>([\\s\\S]*?)</td>`))?.[1] || '').replace(/\s+/g, ' ').trim();
      const river = txt('河川');
      const img = new URL(m[2], BASE + 'camera/').href.replace(/_M\.jpg$/, '_L.jpg');
      out.push({
        id: `jp_river_yamaguchi-${st}`,
        name: river ? `${p.name}（${river}）` : p.name,
        city: txt('住所') ? `山口県 ${txt('住所')}` : '山口県',
        country: 'JP',
        lat: p.lat,
        lng: p.lng,
        imageUrl: img,
        pageUrl: BASE + 'camera/krc_camera_list.aspx',
        src: 'jp_river_yamaguchi',
      });
    }
    if (!out.length) throw new Error('jp_river_yamaguchi: 0 cameras');
    return out;
  }
  PARTS.jp_river_yamaguchi = jp_river_yamaguchi;
}

// --- jp_road_fukui.mjs ---
{
  // みち情報ネットふくい (福井県 道路保全) — 県土木事務所・市町の道路カメラ。
  // NEXCO・国交省(福井河川国道 等)提供分は他担当/既処理分と重複するため除外。
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://www.hozen.pref.fukui.lg.jp/hozen/yuki/';
  const EXCLUDE_ORG = /高速|国道|河川国道|国交省|滋賀県/; // 滋賀県分は jp_road_shiga と重複

  async function jp_road_fukui() {
    const r = await fetch(`${BASE}assets/jsons/cameras.json`, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!r.ok) throw new Error(`jp_road_fukui: HTTP ${r.status}`);
    const list = await r.json();
    const out = [];
    for (const v of list) {
      const org = v.organize?.name || '';
      const cat = v.category?.name || '';
      if (EXCLUDE_ORG.test(org) || /高速道路|国交省|河川国道/.test(cat)) continue;
      const icon = (v.map?.icons || []).find((i) => i.isMain) || v.map?.icons?.[0];
      const img = v.data?.image;
      if (!icon || !img) continue;
      const lat = Number(icon.lat), lng = Number(icon.lng);
      if (!lat || !lng) continue;
      out.push({
        id: `jp_road_fukui-${v.id}`,
        name: [v.route?.name, v.name].filter(Boolean).join(' '),
        city: v.address || v.area?.name || '',
        country: 'JP',
        lat, lng,
        imageUrl: BASE + img.replace(/^\//, ''),
        pageUrl: `${BASE}camera.html?id=${v.id}`,
        src: 'jp_road_fukui',
      });
    }
    if (!out.length) throw new Error('jp_road_fukui: 0 cameras');
    return out;
  }
  PARTS.jp_road_fukui = jp_road_fukui;
}

// --- jp_road_fukushima.mjs ---
{
  // 福島県 道路画像情報 (県土木部 道路管理課, absv1.f-road.info) — 県管理の道路カメラ。
  // 地図ページ camMap4IF1.php の PosList に [lat,lng,id,名称,画像] がある。国交省リンク項目は除外。
  // 画像は固定パス cam<id>b.jpg (640px)。
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://absv1.f-road.info/ca/';

  async function jp_road_fukushima() {
    const r = await fetch(`${BASE}camMap4IF1.php`, { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`jp_road_fukushima: HTTP ${r.status}`);
    const html = await r.text();
    const i = html.indexOf('id=PosList');
    if (i < 0) throw new Error('jp_road_fukushima: PosList not found');
    const seg = html.slice(i, html.indexOf('">', i));
    const re = /\[\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*(\d+)\s*,\s*'([^']*)'\s*,\s*'([^']*)'\s*\]/g;
    const out = [];
    for (const m of seg.matchAll(re)) {
      const [, la, ln, id, rawName, img] = m;
      if (!/^cam\w+s\.jpg$/.test(img)) continue; // 国交省カメラへのリンクは除外
      const lat = Number(la), lng = Number(ln);
      if (!lat || !lng) continue;
      const name = rawName.replace(/　/g, ' ').replace(/\s+/g, ' ').trim();
      const city = (name.replace(/^（[^）]*）\s*/, '').match(/^(\S+?[市町村])/) || [])[1] || '';
      out.push({
        id: `jp_road_fukushima-${id}`,
        name,
        city,
        country: 'JP',
        lat, lng,
        imageUrl: BASE + img.replace(/s\.jpg$/, 'b.jpg'),
        pageUrl: `${BASE}camViewA.php?CID=${id}&M=2`,
        src: 'jp_road_fukushima',
      });
    }
    if (!out.length) throw new Error('jp_road_fukushima: 0 cameras');
    return out;
  }
  PARTS.jp_road_fukushima = jp_road_fukushima;
}

// --- jp_road_hiroshima.mjs ---
{
  // 広島県 道路情報 (roadnavi.pref.hiroshima.lg.jp) — 県の道路カメラ(冬期道路情報)。画像は固定パス snow_pic/<id>.jpg
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://www.roadnavi.pref.hiroshima.lg.jp/';

  async function jp_road_hiroshima() {
    const url = `${BASE}getWinter.php?camera=true&romen=false&timestamp=${Math.floor(Date.now() / 1000)}&`;
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!r.ok) throw new Error(`jp_road_hiroshima: HTTP ${r.status}`);
    const rows = (await r.json()).results || [];
    const out = [];
    const seen = new Set();
    for (const x of rows) {
      if (!x.camera || seen.has(x.camera)) continue;
      const lat = Number(x.lat), lng = Number(x.lon);
      if (!lat || !lng) continue;
      seen.add(x.camera);
      const addr = x.address || x.place || '';
      out.push({
        id: `jp_road_hiroshima-${x.camera}`,
        name: [String(x.rosenname || '').replace(/　/g, ''), x.site].filter(Boolean).join(' '),
        city: addr.match(/^(.+?郡.+?[町村]|.+?市)/)?.[1] || addr,
        country: 'JP',
        lat, lng,
        imageUrl: `${BASE}snow_pic/${x.camera}.jpg`,
        pageUrl: `${BASE}camera_detail.php?id=${x.camera}`,
        src: 'jp_road_hiroshima',
      });
    }
    if (!out.length) throw new Error('jp_road_hiroshima: 0 cameras');
    return out;
  }
  PARTS.jp_road_hiroshima = jp_road_hiroshima;
}

// --- jp_road_ishikawa.mjs ---
{
  // 石川みち情報ネット (石川県 道路情報) — 県管理の道路カメラ (type 0) のみ。
  // 国交省/NEXCO/金沢市へのリンク項目(type 1-5)は除外。
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://douro.pref.ishikawa.lg.jp';

  async function getJson(url) {
    const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!r.ok) throw new Error(`jp_road_ishikawa: HTTP ${r.status} ${url}`);
    return r.json();
  }

  async function jp_road_ishikawa() {
    const master = (await getJson(`${BASE}/api/getCameraMaster`)).vals || [];
    const live = (await getJson(`${BASE}/api/getCamera`)).vals || [];
    const img = new Map(live.map((v) => [v.id, v.cameraImg]));
    const out = [];
    for (const m of master) {
      if (m.type !== 0) continue;
      const lat = Number(m.latitude), lng = Number(m.longitude);
      if (!lat || !lng) continue;
      const ci = img.get(m.id);
      if (!ci || /maintenance/.test(ci)) continue;
      out.push({
        id: `jp_road_ishikawa-${m.id}`,
        name: [m.route, m.pointName].filter(Boolean).join(' '),
        city: m.area || '',
        country: 'JP',
        lat, lng,
        imageUrl: `${BASE}/${ci.replace(/^\//, '')}`,
        pageUrl: `${BASE}/`,
        src: 'jp_road_ishikawa',
      });
    }
    if (!out.length) throw new Error('jp_road_ishikawa: 0 cameras');
    return out;
  }
  PARTS.jp_road_ishikawa = jp_road_ishikawa;
}

// --- jp_road_shiga.mjs ---
{
  // ロードネット滋賀 (滋賀県 道路情報) — 県土木事務所の道路カメラ。
  // 画像は観測時刻を含むパス(/camera/shiga/<id>/YYYY/MM/DD/HHMMSS.jpg)なので、取得時点の最新パスを解決して返す。
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://www.shiga-douro.jp';

  async function jp_road_shiga() {
    const r = await fetch(`${BASE}/api/datastore/map-data`, {
      headers: { 'User-Agent': UA, Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (!r.ok) throw new Error(`jp_road_shiga: HTTP ${r.status}`);
    const cams = (await r.json()).cameras || [];
    const out = [];
    for (const c of cams) {
      const lat = Number(c.latitude), lng = Number(c.longitude);
      const thumb = c.current?.thumbnailUrl;
      if (!lat || !lng || !thumb) continue;
      const addr = c.address || '';
      out.push({
        id: `jp_road_shiga-${c.id}`,
        name: [c.route?.name, c.name].filter(Boolean).join(' '),
        city: (addr.match(/\(([^)]+)\)\s*$/) || [])[1] || addr,
        country: 'JP',
        lat, lng,
        imageUrl: BASE + thumb.replace(/_Thumb(\.\w+)$/, '$1'),
        pageUrl: `${BASE}/cameras/${c.id}`,
        src: 'jp_road_shiga',
      });
    }
    if (!out.length) throw new Error('jp_road_shiga: 0 cameras');
    return out;
  }
  PARTS.jp_road_shiga = jp_road_shiga;
}

// --- jp_road_shimane.mjs ---
{
  // 島根県道路カメラ情報 (roadi.pref.shimane.jp) — 県土木部の道路カメラ。画像は固定パス data/snapshot/<id>.jpg
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://www.roadi.pref.shimane.jp/';

  // JSON5(シングルクォート文字列・クォートなしキー)を eval せずに JSON へ変換する。
  function json5ToJson(src) {
    const strs = [];
    let s = src.replace(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g, (_, a, b) => {
      strs.push(a !== undefined ? a.replace(/\\'/g, "'") : b);
      return `\u0000${strs.length - 1}\u0000`;
    });
    s = s.replace(/\/\/[^\n]*/g, '');
    s = s.replace(/([{,]\s*)([A-Za-z_$][\w$]*)\s*:/g, '$1"$2":');
    s = s.replace(/,(\s*[}\]])/g, '$1');
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => JSON.stringify(strs[+i]));
  }

  async function jp_road_shimane() {
    const r = await fetch(`${BASE}data/point.json5`, { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error(`jp_road_shimane: HTTP ${r.status}`);
    const points = JSON.parse(json5ToJson(await r.text()));
    const out = [];
    for (const p of points) {
      if (p.camera_stat !== 0) continue; // 1=保守中, 2=カメラなし
      const lat = Number(p.lat), lng = Number(p.lng);
      if (!lat || !lng) continue;
      out.push({
        id: `jp_road_shimane-${p.point_id}`,
        name: [p.route, p.name].filter(Boolean).join(' '),
        city: (p.location || '').match(/^(.+?[市町村])/)?.[1] || p.location || '',
        country: 'JP',
        lat, lng,
        imageUrl: `${BASE}data/snapshot/${p.point_id}.jpg`,
        pageUrl: BASE,
        src: 'jp_road_shimane',
      });
    }
    if (!out.length) throw new Error('jp_road_shimane: 0 cameras');
    return out;
  }
  PARTS.jp_road_shimane = jp_road_shimane;
}

// --- jp_road_toyama.mjs ---
{
  // 富山県道路情報 (toyama-douro) — 県管理の道路カメラ (国道補助区間・県道)。
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://www.toyama-douro.toyama.toyama.jp/';

  async function getJson(path) {
    const r = await fetch(`${BASE}${path}?date=${Date.now()}`, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!r.ok) throw new Error(`jp_road_toyama: HTTP ${r.status} ${path}`);
    return r.json();
  }

  async function jp_road_toyama() {
    const master = await getJson('json/camera_master.json');
    const data = await getJson('json/camera.json');
    const out = [];
    for (const [key, m] of Object.entries(master)) {
      const lat = Number(m.lat), lng = Number(m.lng);
      if (!lat || !lng) continue;
      const cd = data[key]?.camera_data;
      const latest = cd ? Object.keys(cd).sort().pop() : null;
      const file = latest ? cd[latest].file_name1 : null;
      if (!file) continue;
      const id = key.replace(/^camera_/, '');
      out.push({
        id: `jp_road_toyama-${id}`,
        name: [m.rosen, m.name].filter(Boolean).join(' '),
        city: (m.name.match(/^(.+?[市町村])/) || [])[1] || m.area || '',
        country: 'JP',
        lat, lng,
        imageUrl: BASE + (m.path || 'kl/camimg/') + file,
        pageUrl: `${BASE}camera_detail.html?${key}`,
        src: 'jp_road_toyama',
      });
    }
    if (!out.length) throw new Error('jp_road_toyama: 0 cameras');
    return out;
  }
  PARTS.jp_road_toyama = jp_road_toyama;
}

// --- oc_au_qld.mjs ---
{
  // QLDTraffic(퀸즐랜드 교통국 TMR) 웹사이트가 쓰는 공개 GeoJSON — 키 불필요
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const FEEDS = [
    ['cam', 'https://data.qldtraffic.qld.gov.au/webcameras.geojson'],
    ['flood', 'https://data.qldtraffic.qld.gov.au/floodcameras.geojson'],
  ];
  async function au_qld() {
    const out = [];
    for (const [kind, url] of FEEDS) {
      const r = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!r.ok) throw new Error(`au_qld ${kind} HTTP ${r.status}`);
      const j = await r.json();
      for (const f of j.features || []) {
        const p = f.properties || {};
        const [lng, lat] = f.geometry?.coordinates || [];
        if (!p.image_url || lat == null) continue;
        out.push({
          id: `au_qld-${kind}${p.id}`,
          name: p.description || String(p.id),
          city: p.locality || p.district || '',
          country: 'AU',
          lat: +lat, lng: +lng,
          imageUrl: p.image_url,
          pageUrl: `https://qldtraffic.qld.gov.au/?${kind === 'flood' ? 'fid' : 'cid'}=${p.id}`,
          src: 'au_qld',
        });
      }
    }
    if (!out.length) throw new Error('au_qld: 0 cameras');
    return out;
  }
  PARTS.au_qld = au_qld;
}

// --- oc_tw_chiayi.mjs ---
{
  // 嘉義市政府交通處 即時交通監控系統 (its.chiayi.gov.tw) — 키 없는 공개 API
  // StreamURL 은 cynvr1.chiayi.gov.tw 의 publicviewer MJPEG 으로 302 리다이렉트(토큰은 매번 새로 발급되므로 원본 URL 유지)
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  async function tw_chiayi() {
    const r = await fetch('https://its.chiayi.gov.tw/api/Device/CCTV', { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (!r.ok) throw new Error('tw_chiayi HTTP ' + r.status);
    const arr = await r.json();
    if (!Array.isArray(arr) || !arr.length) throw new Error('tw_chiayi empty');
    return arr.filter(c => c.StreamURL && c.GisX && c.GisY && c.Status !== false).map(c => ({
      id: 'tw_chiayi-' + c.ID,
      name: c.Location || c.ID,
      city: '嘉義市',
      country: 'TW',
      lat: +c.GisY,
      lng: +c.GisX,
      mjpegUrl: c.StreamURL,
      pageUrl: 'https://its.chiayi.gov.tw/web/index.html',
      src: 'tw_chiayi',
    }));
  }
  PARTS.tw_chiayi = tw_chiayi;
}

// --- oc_za_itraffic.mjs ---
{
  // SANRAL i-traffic (South Africa) — 511 platform list API (public, no key)
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://www.i-traffic.co.za';

  async function za_itraffic() {
    // the list endpoint requires the page's anti-forgery token + session cookie (normal browser flow)
    const page = await fetch(`${BASE}/cctv`, { headers: { 'User-Agent': UA } });
    if (!page.ok) throw new Error(`za_itraffic page ${page.status}`);
    const html = await page.text();
    const token = (html.match(/__RequestVerificationToken" type="hidden" value="([^"]+)"/) || [])[1] || '';
    const cookie = (page.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
    const col = (data, name, searchable, orderable) => ({ data, name, searchable, orderable, search: { value: '', regex: false } });
    const out = [];
    const seen = new Set();
    for (let start = 0; start < 20000; start += 500) {
      const body = {
        draw: 1,
        columns: [col('sortId', 'sortId', true, true), col('region', 'region', true, true), col('roadway', 'roadway', true, true),
          col(null, 'description1', false, true), col(null, '', false, false)],
        order: [{ column: 0, dir: 'desc' }], start, length: 500, search: { value: '', regex: false },
      };
      const r = await fetch(`${BASE}/List/GetData/Cameras`, {
        method: 'POST', redirect: 'manual',
        headers: { 'User-Agent': UA, 'Content-Type': 'application/json; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest',
          Referer: `${BASE}/cctv`, Cookie: cookie, __RequestVerificationToken: token },
        body: JSON.stringify(body),
      });
      if (r.status !== 200) throw new Error(`za_itraffic list ${r.status}`);
      const j = await r.json();
      for (const c of j.data || []) {
        if (seen.has(c.DT_RowId) || c.blocked || c.displayCamera === false) continue;
        if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) continue;
        seen.add(c.DT_RowId);
        out.push({
          id: `za_itraffic-${c.DT_RowId}`,
          name: [c.description1, c.description2 && !/^(N\/A|Undefined)$/.test(c.description2) && c.description2 !== c.description1 ? c.description2 : null].filter(Boolean).join(', '),
          city: c.cityName || c.region || '',
          country: 'ZA',
          lat: c.latitude, lng: c.longitude,
          imageUrl: `${BASE}/map/Cctv/${encodeURIComponent(c.DT_RowId)}`,
          pageUrl: `${BASE}/map#camera-${c.DT_RowId}`,
          src: 'za_itraffic',
        });
      }
      if (!j.data || j.data.length < 500 || start + 500 >= j.recordsFiltered) break;
      await new Promise(res => setTimeout(res, 500));
    }
    if (!out.length) throw new Error('za_itraffic: empty');
    return out;
  }
  PARTS.za_itraffic = za_itraffic;
}

// --- sea_id_bandung.mjs ---
{
  // Pemkot Bandung - PELINDUNG (Diskominfo / Dishub) pelindung.bandung.go.id
  // 목록: https://pelindung.bandung.go.id:8443/api/cek  스트림: :3443/video/<vendor>/<name>.m3u8 (고정 URL, 일부 오프라인 404)
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  async function id_bandung() {
    const r = await fetch('https://pelindung.bandung.go.id:8443/api/cek', {
      headers: { 'User-Agent': UA, Referer: 'https://pelindung.bandung.go.id/' },
    });
    if (!r.ok) throw new Error('id_bandung HTTP ' + r.status);
    const list = await r.json();
    const out = [], seen = new Set();
    for (const c of list) {
      const lat = parseFloat(c.lat), lng = parseFloat(c.lng);
      if (!isFinite(lat) || !isFinite(lng) || lat > -6.5 || lat < -7.3 || lng < 107.3 || lng > 108) continue;
      let s = (c.stream_cctv || '').trim().replace(/^https?:\/(?!\/)/, 'https://');
      if (!s || seen.has(c.id)) continue;
      seen.add(c.id);
      const cam = {
        id: 'id_bandung-' + c.id, name: (c.cctv_name || '').trim(), city: 'Bandung', country: 'ID', lat, lng,
        pageUrl: 'https://pelindung.bandung.go.id/', src: 'id_bandung',
      };
      if (/\.m3u8/i.test(s)) cam.hlsUrl = s; else continue;
      out.push(cam);
    }
    if (!out.length) throw new Error('id_bandung: 0 cameras');
    return out;
  }
  PARTS.id_bandung = id_bandung;
}

// --- sea_id_bandung_atcs.mjs ---
{
  // Dishub Kota Bandung ATCS - atcs-dishub.bandung.go.id
  // ajax/lokasi(교차로 좌표) -> ajax/cctv-list(교차로별 카메라 id, HTML) -> ajax/cctv-info(HLS src). 좌표는 교차로 단위.
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const B = 'https://atcs-dishub.bandung.go.id';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function post(path, data) {
    const r = await fetch(B + path, {
      method: 'POST',
      headers: { 'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', Referer: B + '/' },
      body: data ? new URLSearchParams(data).toString() : '',
    });
    if (!r.ok) throw new Error('id_bandung_atcs ' + path + ' HTTP ' + r.status);
    return r.text();
  }
  async function id_bandung_atcs() {
    const locs = JSON.parse(await post('/ajax/lokasi'));
    const out = [];
    for (const l of locs) {
      const lat = parseFloat(l.lat_lokasi), lng = parseFloat(l.lon_lokasi);
      if (!isFinite(lat) || !isFinite(lng)) continue;
      const html = await post('/ajax/cctv-list', { id: l.id_lokasi });
      const ids = [...new Set([...html.matchAll(/showStreamingModal\((\d+)\)/g)].map(m => m[1]))];
      for (const id of ids) {
        await sleep(150);
        let info;
        try { info = JSON.parse(await post('/ajax/cctv-info', { id })); } catch { continue; }
        if (!info || !info.src) continue;
        out.push({
          id: 'id_bandung_atcs-' + id, name: (l.nama_lokasi + ' - ' + (info.name || '')).trim(), city: 'Bandung', country: 'ID',
          lat, lng, hlsUrl: info.src, pageUrl: B + '/', src: 'id_bandung_atcs',
        });
      }
    }
    if (!out.length) throw new Error('id_bandung_atcs: 0 cameras');
    return out;
  }
  PARTS.id_bandung_atcs = id_bandung_atcs;
}

// --- sea_id_jogja.mjs ---
{
  // Pemerintah Kota Yogyakarta - cctv.jogjakota.go.id (Diskominfosan). home/getdata 는 XHR 헤더 필요.
  // 스트림: cctvjss.jogjakota.go.id Wowza HLS (고정 URL)
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  async function id_jogja() {
    const r = await fetch('https://cctv.jogjakota.go.id/home/getdata', {
      headers: { 'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest', Referer: 'https://cctv.jogjakota.go.id/home' },
    });
    if (!r.ok) throw new Error('id_jogja HTTP ' + r.status);
    const list = await r.json();
    const out = [];
    for (const c of list) {
      const lat = parseFloat(c.cctv_latitude), lng = parseFloat(c.cctv_longitude);
      if (!isFinite(lat) || !isFinite(lng) || !lat || !lng) continue;
      if (String(c.cctv_status) !== '0') continue; // 1=private, 2=maintenance
      const link = (c.cctv_link || '').trim();
      if (!link) continue;
      const cam = {
        id: 'id_jogja-' + c.cctv_id, name: c.cctv_title, city: 'Yogyakarta', country: 'ID', lat, lng,
        pageUrl: 'https://cctv.jogjakota.go.id/home', src: 'id_jogja',
      };
      if (/\.m3u8/i.test(link)) cam.hlsUrl = link; else cam.pageUrl = link;
      out.push(cam);
    }
    if (!out.length) throw new Error('id_jogja: 0 cameras');
    return out;
  }
  PARTS.id_jogja = id_jogja;
}

// --- sea_id_semarang.mjs ---
{
  // Pemkot Semarang - Pantau Semar (pantausemar.semarangkota.go.id). 카테고리 페이지마다 HTML 안에 `var cctvs = [...]` JSON 이 박혀 있다.
  // 스트림: livepantau.semarangkota.go.id/<uuid>/index.m3u8 (고정 URL). 한 지점에 여러 카메라(links) 가능 → 같은 좌표로 각각 출력.
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const B = 'https://pantausemar.semarangkota.go.id';
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function page(q) {
    const r = await fetch(B + '/' + q, { headers: { 'User-Agent': UA } });
    if (!r.ok) throw new Error('id_semarang HTTP ' + r.status);
    return r.text();
  }
  function extract(html) {
    const m = /var cctvs = (\[[\s\S]*?\]);\s*\n/.exec(html);
    return m ? JSON.parse(m[1]) : [];
  }
  async function id_semarang() {
    const home = await page('');
    const cats = new Map();
    for (const m of home.matchAll(/cctv_category_id=([0-9a-f-]{36})">\s*(?:<i[^>]*><\/i>)?\s*([^<]+?)\s*</g)) cats.set(m[1], m[2].trim());
    if (!cats.size) for (const m of home.matchAll(/cctv_category_id=([0-9a-f-]{36})/g)) cats.set(m[1], '');
    const out = [], seen = new Set();
    const add = (list, cat) => {
      for (const c of list) {
        const lat = parseFloat(c.lat), lng = parseFloat(c.lng);
        if (!isFinite(lat) || !isFinite(lng) || lat > -6.8 || lat < -7.2 || lng < 110.2 || lng > 110.6) continue;
        for (const l of c.links || []) {
          if (!l.url || l.status != 1 || seen.has(l.id)) continue;
          seen.add(l.id);
          out.push({
            id: 'id_semarang-' + l.id,
            name: [cat, c.owner_name, l.name && l.name !== c.owner_name ? l.name : ''].filter(Boolean).join(' - '),
            city: 'Semarang', country: 'ID', lat, lng,
            hlsUrl: l.url, pageUrl: B + '/', src: 'id_semarang',
          });
        }
      }
    };
    for (const [id, name] of cats) {
      await sleep(300);
      add(extract(await page('?cctv_category_id=' + id)), name);
    }
    add(extract(home), '');
    if (!out.length) throw new Error('id_semarang: 0 cameras');
    return out;
  }
  PARTS.id_semarang = id_semarang;
}

// --- sea_mo_dsat.mjs ---
{
  // 마카오 교통사무국(DSAT) 도로 CCTV — 공식 앱 "澳門出行易(Macau Smart Go)" 지도의 도로영상 레이어 API.
  // 웹사이트(www.dsat.gov.mo/dsat/realtime.aspx)엔 좌표가 없어서 앱 API 를 쓴다.
  // 인증: 로그인 없음. 앱이 설치 시 자체 생성하는 익명 기기 토큰(랜덤 28자 + md5(랜덤+"map") 앞 4자)을
  //       Bearer 로 보낼 뿐이며 계정/키는 필요 없다. 헤더가 없으면 resultCode 9001(빈 응답).
  // 스트림: https://streaming1.dsatmacau.com/traffic/<code>.m3u8 (고정 URL, 라이브 HLS)

  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const API = 'https://dis.dsat.gov.mo:8017/traffic/traffic/keyPoiManager/listRoadVideo.htm';

  function deviceToken() {
    const a = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
    let s = '';
    for (let i = 0; i < 28; i++) s += a[randomInt(a.length)];
    return s + createHash('md5').update(s + 'map').digest('hex').slice(0, 4);
  }

  async function mo_dsat() {
    const body = new URLSearchParams({ p: JSON.stringify({ param: { lang: 1, ver: 202030 }, data: {} }) });
    const r = await fetch(API, {
      method: 'POST',
      headers: { 'User-Agent': UA, Authorization: 'Bearer ' + deviceToken(), 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!r.ok) throw new Error('mo_dsat HTTP ' + r.status);
    const j = await r.json();
    if (!j.data || j.data.resultCode !== '0000' || !Array.isArray(j.list)) throw new Error('mo_dsat resultCode ' + (j.data && j.data.resultCode));
    const out = [];
    for (const c of j.list) {
      const lat = parseFloat(c.lat), lng = parseFloat(c.lng);
      if (!(lat > 22 && lat < 22.3 && lng > 113.4 && lng < 113.7) || !c.camUrl) continue;
      const cam = {
        id: 'mo_dsat-' + c.id,
        name: c.nameTW || c.nameEN || c.locationTW,
        city: 'Macau',
        country: 'MO',
        lat, lng,
        pageUrl: 'https://www.dsat.gov.mo/realtime_core4.aspx?lang=tc&cam_id=' + c.id,
        src: 'mo_dsat',
      };
      if (/\.m3u8(\?|$)/i.test(c.camUrl)) cam.hlsUrl = c.camUrl; else cam.imageUrl = c.camUrl;
      out.push(cam);
    }
    if (!out.length) throw new Error('mo_dsat: 0 cameras');
    return out;
  }
  PARTS.mo_dsat = mo_dsat;
}

// --- sea_th_doh.mjs ---
{
  // 태국 도로국 กรมทางหลวง (Department of Highways) — highwaytraffic.go.th/DOHWeb
  // 홈페이지 HTML 의 MoveLocation2(<siteID>) 목록 → ASP.NET PageMethods
  //   GetSiteInfo  → [lat, lng, 코드, 설명HTML]
  //   GetCameraInfo → site_code="<Wowza HLS m3u8>" (상·하행 각 1개)
  // HLS 는 streaming1~4.highwaytraffic.go.th (Wowza). 2026-12 확인 시 streaming3 은 서버 자체 무응답.
  // 사이트 ~280개 × 2요청이라 동시 4개로 약 1~2분 소요.
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const HOME = 'https://highwaytraffic.go.th/DOHWeb/Home.aspx';

  const strip = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

  async function th_doh() {
    const h = await fetch(HOME, { headers: { 'User-Agent': UA } });
    if (!h.ok) throw new Error('th_doh home HTTP ' + h.status);
    const html = await h.text();
    const cookie = (h.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; ');
    const ids = [...new Set([...html.matchAll(/MoveLocation2?\((\d+)\)/g)].map(m => m[1]))];
    if (!ids.length) throw new Error('th_doh: no site ids');

    async function pm(method, id) {
      const r = await fetch(HOME + '/' + method, {
        method: 'POST',
        headers: { 'User-Agent': UA, 'Content-Type': 'application/json; charset=utf-8', Cookie: cookie, Referer: HOME },
        body: JSON.stringify({ siteID: +id }),
        signal: AbortSignal.timeout(30000),
      });
      if (!r.ok) throw new Error(method + ' HTTP ' + r.status);
      return (await r.json()).d;
    }

    const out = [];
    let i = 0, fails = 0;
    async function worker() {
      while (i < ids.length) {
        const id = ids[i++];
        try {
          const s = await pm('GetSiteInfo', id);
          const lat = parseFloat(s[0]), lng = parseFloat(s[1]);
          if (!(lat > 5 && lat < 21 && lng > 97 && lng < 106)) continue;
          const info = strip(s[3]);
          const place = (/ชื่อจุดติดตั้ง\s*(.*?)\s*รายละเอียด/.exec(info) || [])[1] || info.slice(0, 80);
          const c = await pm('GetCameraInfo', id);
          const urls = [...c.matchAll(/site_code="([^"]+)"/g)].map(m => m[1]);
          const dirs = [...c.matchAll(/id="ctl01_TxtDirect\w*"[^>]*>([^<]*)</g)].map(m => m[1].trim());
          urls.forEach((u, k) => {
            if (!/^https?:\/\/.+\.m3u8/.test(u)) return;
            const dir = dirs[k] ? ' (' + dirs[k] + ')' : '';
            out.push({
              id: `th_doh-${s[2]}-${k + 1}`,
              name: `${s[2]} ${place}${dir}`,
              city: (/จ\.\s*(\S+)/.exec(info) || [])[1] || '',
              country: 'TH',
              lat, lng,
              hlsUrl: u,
              pageUrl: HOME,
              src: 'th_doh',
            });
          });
        } catch (e) {
          fails++;
        }
      }
    }
    await Promise.all(Array.from({ length: 4 }, worker));
    if (!out.length) throw new Error('th_doh: 0 cameras (fails=' + fails + ')');
    return out;
  }
  PARTS.th_doh = th_doh;
}

// --- sea_vn_hcm.mjs ---
{
  // 호찌민시 교통운수국 (Sở GTVT TP.HCM) giaothong.hochiminhcity.gov.vn
  // AjaxPro 엔드포인트: 홈페이지에서 익명 세션 쿠키(.VDMS, ASP.NET_SessionId)를 받은 뒤 SearchQuery 호출.
  // 응답은 AjaxPro 형식(new Ajax.Web.DataTable(...) 포함)이라 직접 JSON 으로 변환한다.
  // 스냅샷: camera.thongtingiaothong.vn/api/snapshot/<CamId> (고정 URL, 호출할 때마다 최신 프레임 JPEG)
  const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
  const BASE = 'https://giaothong.hochiminhcity.gov.vn';

  function parseAjaxPro(s) {
    let o = '', i = 0, inS = false;
    const tok = 'new Ajax.Web.DataTable(';
    while (i < s.length) {
      const ch = s[i];
      if (inS) {
        o += ch;
        if (ch === '\\') { o += s[i + 1]; i += 2; continue; }
        if (ch === '"') inS = false;
        i++; continue;
      }
      if (ch === '"') { inS = true; o += ch; i++; continue; }
      if (s.startsWith(tok, i)) { o += '['; i += tok.length; continue; }
      if (ch === ')') { o += ']'; i++; continue; }
      o += ch; i++;
    }
    return JSON.parse(o.replace(/;\/\*\s*$/, ''));
  }

  function getCookies(res) {
    const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    return list.map(c => c.split(';')[0]).join('; ');
  }

  async function vn_hcm() {
    const home = await fetch(BASE + '/', { headers: { 'User-Agent': UA } });
    if (!home.ok) throw new Error('vn_hcm home HTTP ' + home.status);
    await home.arrayBuffer();
    const cookie = getCookies(home);
    const body = {
      path: '/root/vdms/tangthu/data/layerdata/camera', isInTree: false, searchKey: '', layer: ['CAMERA'],
      detail: true, page: 1, limit: 3000, filterQuery: ['Publish:true'], sortby: null, returnFields: null,
    };
    const r = await fetch(BASE + '/ajaxpro/VDMS.Web.Library.AJAX.FolderAjax,VDMS.Web.Library.ashx', {
      method: 'POST',
      headers: {
        'User-Agent': UA, 'Content-Type': 'text/plain; charset=utf-8', 'X-AjaxPro-Method': 'SearchQuery',
        Referer: BASE + '/', Cookie: cookie,
      },
      body: JSON.stringify(body),
    });
    if (!r.ok) throw new Error('vn_hcm list HTTP ' + r.status);
    const j = parseAjaxPro(await r.text());
    if (j.error) throw new Error('vn_hcm: ' + j.error.Message);
    const dt = j.value[1][1];
    const cols = dt[0].map(c => c[0]);
    const out = [];
    for (const row of dt[1]) {
      const o = {};
      cols.forEach((c, i) => { o[c] = row[i]; });
      if (o.CamStatus && o.CamStatus !== 'UP') continue;
      const loc = o.Location && o.Location[1] && o.Location[1][0] && o.Location[1][0][1];
      const m = /POINT\(\s*([-\d.]+)\s+([-\d.]+)\s*\)/.exec(loc || '');
      if (!m || !o.CamId) continue;
      const lng = +m[1], lat = +m[2];
      if (!(lat > 8 && lat < 12 && lng > 105 && lng < 108)) continue;
      const cam = {
        id: 'vn_hcm-' + o.CamId,
        name: o.DisplayName || o.Title || o.Code,
        city: 'Ho Chi Minh City',
        country: 'VN',
        lat, lng,
        imageUrl: 'http://camera.thongtingiaothong.vn/api/snapshot/' + o.CamId,
        pageUrl: BASE + '/',
        src: 'vn_hcm',
      };
      out.push(cam);
    }
    if (!out.length) throw new Error('vn_hcm: 0 cameras');
    return out;
  }
  PARTS.vn_hcm = vn_hcm;
}

for (const [k, fn] of Object.entries(PARTS)) if (!COLLECTORS[k]) COLLECTORS[k] = fn;
