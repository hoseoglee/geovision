// 노출된 내 카메라 점검 (2026-12-12)
// Insecam 같은 사이트는 인터넷 전체를 훑어 기본 비밀번호 그대로인 카메라를 모은다. 그 방법을 '내 주소'에만 되짚어 본다.
//  - 집: 호스트 스크립트(scripts/exposure-scan.py, cron 6시간)가 만든 /state/exposure.json
//        (집 공인 주소·공유기 UPnP 문 열기·집 안 카메라) + 집 공인 주소의 InternetDB 기록은 여기서 새로 조회
//  - 지금 접속한 곳: 요청을 보낸 주소 하나만 InternetDB 로 조회(조회만, 접속 시도 없음).
//    다른 주소는 받지 않는다 — 남의 카메라를 찾는 도구가 되지 않도록.
// 이 경로는 hermes 로그인 뒤(caddy forward_auth)에만 열린다.
import fs from 'node:fs';
import path from 'node:path';

const STATE_DIR = path.dirname(process.env.CCTV_STATE || '/state/cctv_status.json');
const FILE = path.join(STATE_DIR, 'exposure.json');

// 카메라·녹화기가 흔히 쓰는 포트 → 쉬운 설명 (스크립트와 같은 목록)
const CAM_PORTS = {
  554: 'RTSP 영상 통로', 8554: 'RTSP 영상 통로', 10554: 'RTSP 영상 통로',
  37777: '다후아(Dahua) 녹화기', 34567: '중국산 저가 카메라(XMeye)', 8000: '하이크비전(Hikvision) 장비',
  8899: 'ONVIF 카메라 제어', 1935: 'RTMP 방송 통로', 9527: '중국산 카메라 관리',
  81: '카메라 웹 화면(흔한 대체 포트)', 88: '카메라 웹 화면(흔한 대체 포트)',
  8080: '웹 관리 화면', 8081: '웹 관리 화면', 8443: '웹 관리 화면(https)',
  5000: '시놀로지 NAS(감시 카메라 앱)', 5001: '시놀로지 NAS(감시 카메라 앱)',
};
const PORT_LABEL = { 80: '웹(http)', 443: '웹(https)', 22: '원격 접속(SSH)', 3389: '원격 데스크톱', 21: '파일 전송(FTP)', 23: '텔넷', ...CAM_PORTS };
const CAM_CPE_RE = /hikvision|dahua|axis|foscam|xiongmai|reolink|amcrest|uniview|hipcam|vivotek|netwave|ezviz|webcam|camera|dvr|nvr/i;

const cache = new Map(); // ip → { at, data }
async function internetdb(ip) {
  const hit = cache.get(ip);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.data;
  let data;
  try {
    const r = await fetch(`https://internetdb.shodan.io/${ip}`, { headers: { 'User-Agent': 'GeoVision-exposure-check/1.0' }, signal: AbortSignal.timeout(15_000) });
    if (r.status === 404) data = { ok: true, ports: [], cpes: [], tags: [], vulns: [], hostnames: [] };
    else if (!r.ok) data = { ok: false, error: `HTTP ${r.status}` };
    else { const d = await r.json(); data = { ok: true, ports: d.ports || [], cpes: d.cpes || [], tags: d.tags || [], vulns: d.vulns || [], hostnames: d.hostnames || [] }; }
  } catch (e) { data = { ok: false, error: e.message }; }
  cache.set(ip, { at: Date.now(), data });
  return data;
}

function isPublicV4(ip) {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(ip || '');
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 10 || a === 127 || a === 0 || a >= 224) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 100 && b >= 64 && b <= 127) return false; // 통신사 공유 주소·Tailscale
  if (a === 169 && b === 254) return false;
  return true;
}

/** 열린 포트 목록을 사람이 읽을 판정으로 */
function judgePorts(idb, { selfServer }) {
  const ports = (idb.ports || []).map((p) => {
    const cam = p in CAM_PORTS;
    // 집 주소의 80·443 은 이 서버(Hermes·GeoVision)를 여는 문 — 예상된 것
    const expected = selfServer && (p === 80 || p === 443);
    return { port: p, label: PORT_LABEL[p] || '기타', risk: cam ? 'high' : expected ? 'expected' : 'check' };
  });
  const camCpes = (idb.cpes || []).filter((c) => CAM_CPE_RE.test(c));
  return { ports, camCpes, vulns: idb.vulns || [] };
}

export async function exposureRoute(req, res, url, p, json, clientIp) {
  if (p !== '/api/exposure') return false;
  let scan = null;
  try { scan = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { /* 아직 스캔 전 */ }
  const homeIp = scan?.home?.publicIp || null;
  const homeIdb = homeIp ? await internetdb(homeIp) : null;
  const home = homeIp ? { ip: homeIp, ...judgePorts(homeIdb, { selfServer: true }), lookupOk: homeIdb.ok, lookupError: homeIdb.error } : null;

  // 지금 접속한 곳 — 집 주소와 다르고 공인 주소일 때만(사설·통신사 공유 주소는 남의 것과 섞여 의미 없음)
  const ip = clientIp;
  let here;
  if (ip && ip === homeIp) here = { kind: 'home' };
  else if (isPublicV4(ip)) { const d = await internetdb(ip); here = { kind: 'other', ip, ...judgePorts(d, { selfServer: false }), lookupOk: d.ok, lookupError: d.error }; }
  else here = { kind: 'private' };

  const lan = scan?.lan || [];
  const upnp = scan?.upnp || { responded: false, mappings: [] };
  const upnpToCam = scan?.findings?.upnpToCamera || [];
  const high = (home?.ports || []).filter((x) => x.risk === 'high').length + (home?.camCpes.length || 0) + upnpToCam.length;
  const check = (home?.ports || []).filter((x) => x.risk === 'check').length + (upnp.mappings || []).length - upnpToCam.length;
  const level = !scan ? 'unknown' : high > 0 ? 'danger' : check > 0 ? 'check' : 'safe';

  json(res, 200, {
    level, scannedAt: scan?.scannedAt || null, home,
    upnp: { responded: !!upnp.responded, mappings: upnp.mappings || [], error: upnp.error },
    lan: lan.map((c) => ({ ip: c.ip, ports: c.ports, banner: c.banner, likelyCamera: c.likelyCamera, isGateway: c.isGateway, exposedVia: c.exposedVia || [] })),
    lanDevices: scan?.lanDevices ?? null, here,
  }, { 'Cache-Control': 'no-store' });
  return true;
}
