// 국내 기관·시설이 자기 사이트에서 공개하는 실시간 카메라 (사람이 고른 목록 — 직접 고쳐도 됨)
// hlsUrl 은 원본 주소. hermes 에서는 서버 중계(api/kr/hls)를 거치고, 공개판(https)은 https 원본만 바로 재생한다
// (http 원본은 브라우저가 막는다 — 공개판에서는 원본 페이지 링크만). 중계 허용 주소는 server/feeds-kr.mjs KR_SITE_HLS_HOSTS.
// 2026-12-19 나우제주(nowjejuplus.co.kr/cctv) 16대 중 영상이 실제로 나오는 15대 — 백록담(cctv/10)은 원본 서버 오류(500)라 뺐다.
import type { CCTVData } from '../providers/CCTVProvider';

const JEJU_DISASTER = '제주도 재난안전대책본부';
const HALLA = '한라산국립공원';
const NJ = (n: number) => `http://www.nowjejuplus.co.kr/cctv/${n}`;
const vurix = (ch: string) => `http://59.8.86.94:8080/media/api/v1/hls/vurix/192871/${ch}/0/1`;
const halla = (ch: string) => `https://hallacctv.kr/media/api/v1/hls/vurix/194434/${ch}/0/0`;
const nj = (n: number) => `http://123.140.197.51/stream/${n}/play.m3u8`;

const cam = (id: string, name: string, city: string, lat: number, lng: number, hlsUrl: string, pageUrl: string, provider: string,
  type: CCTVData['type'] = 'webcam'): CCTVData =>
  ({ id, name, city, country: 'KR', lat, lng, embedUrl: '', hlsUrl, pageUrl, provider, type, source: 'official' });

export const KR_SITE_CCTVS: CCTVData[] = [
  cam('jeju-yongduam', '용두암 해안', '제주시', 33.5165, 126.5120, vurix('100003'), NJ(1), JEJU_DISASTER),
  cam('jeju-tapdong', '탑동 해안', '제주시', 33.5170, 126.5235, vurix('100001'), NJ(2), JEJU_DISASTER),
  cam('jeju-seogwipo-port', '서귀포항', '서귀포시', 33.2400, 126.5650, nj(35), NJ(3), '나우제주', 'port'),
  cam('jeju-beophwan-port', '법환포구', '서귀포시', 33.2370, 126.5170, vurix('100007'), NJ(4), JEJU_DISASTER),
  cam('jeju-beophwan-coast', '법환 해안', '서귀포시', 33.2355, 126.5115, vurix('100008'), NJ(5), JEJU_DISASTER),
  cam('jeju-jungmun', '중문 해안', '서귀포시', 33.2445, 126.4125, vurix('100010'), NJ(6), JEJU_DISASTER),
  cam('jeju-onpyeong', '온평 해안', '서귀포시 성산읍', 33.4040, 126.9060, vurix('100011'), NJ(7), JEJU_DISASTER),
  cam('jeju-sinchang', '신창 해안', '제주시 한경면', 33.3460, 126.1720, vurix('100004'), NJ(8), JEJU_DISASTER),
  cam('jeju-hwasun', '화순 해안', '서귀포시 안덕면', 33.2370, 126.3350, vurix('100012'), NJ(9), JEJU_DISASTER),
  cam('halla-wanggwanneung', '한라산 왕관릉', '한라산', 33.3700, 126.5390, halla('100002'), NJ(11), HALLA),
  cam('halla-witsae-oreum', '한라산 윗세오름', '한라산', 33.3610, 126.4980, halla('100003'), NJ(12), HALLA),
  cam('halla-eoseungsaengak', '한라산 어승생악', '한라산', 33.3920, 126.4870, halla('100004'), NJ(13), HALLA),
  cam('halla-1100-road', '한라산 1100도로', '한라산', 33.3570, 126.4630, halla('100005'), NJ(14), HALLA),
  cam('jeju-airport-nj', '제주국제공항', '제주시', 33.5070, 126.4930, nj(33), NJ(15), '나우제주', 'city'),
  cam('jeju-seongsan-nj', '성산일출봉', '서귀포시 성산읍', 33.4590, 126.9400, nj(34), NJ(16), '나우제주', 'landmark'),
];

/** 위 카메라 중 명소를 바로 비추는 것 → 명소 한글 이름(world-landmarks.tsv) */
export const KR_SITE_LANDMARK_OF: Record<string, string> = {
  'jeju-seongsan-nj': '성산일출봉',
  'halla-wanggwanneung': '한라산',
  'halla-witsae-oreum': '한라산',
  'halla-eoseungsaengak': '한라산',
};
