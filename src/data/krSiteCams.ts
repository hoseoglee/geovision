// 국내 기관·시설이 자기 사이트에서 공개하는 실시간 카메라 (사람이 고른 목록 — 직접 고쳐도 됨)
// hlsUrl 은 원본 주소, 또는 기한 있는 토큰이 붙는 곳은 'kbs:9989'·'muju:07' 같은 열쇠(서버가 새 주소를 받는다). hermes 에서는 서버 중계(api/kr/hls)를 거치고, 공개판(https)은 https 원본만 바로 재생한다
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
/** 원본 사이트의 플레이어 페이지를 그대로 띄우는 카메라(WebRTC 등 영상 주소를 직접 쓸 수 없는 곳) */
const page = (id: string, name: string, city: string, lat: number, lng: number, url: string, provider: string): CCTVData =>
  ({ id, name, city, country: 'KR', lat, lng, embedUrl: url, pageUrl: url, provider, type: 'webcam', source: 'official' });
const yt = (id: string, name: string, city: string, lat: number, lng: number, v: string): CCTVData =>
  ({ id, name, city, country: 'KR', lat, lng, embedUrl: `https://www.youtube.com/embed/${v}?autoplay=1&mute=1`, pageUrl: `https://www.youtube.com/watch?v=${v}`, provider: 'YouTube 라이브', type: 'webcam', source: 'youtube' });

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
  // ── 2026-12-19 pyony.com/cctv 링크를 따라가 찾은 카메라 ──
  // KBS 재난감시 CCTV — 주소에 하루짜리 토큰 + 출처 검사 → 서버가 새 주소를 받아 중계(hlsUrl 'kbs:<id>'). 공개판은 중계가 없어 제외
  cam("kbs-9952", "강릉 강릉방송총국", "강원 강릉 용강동", 37.75207, 128.89116, 'kbs:9952', "https://d.kbs.co.kr/special/cctvShare?cctvId=9952", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9995", "강릉 주문진방파제", "강원 강릉 주문진방파제", 37.89341, 128.83350, 'kbs:9995', "https://d.kbs.co.kr/special/cctvShare?cctvId=9995", "KBS 재난감시 CCTV", 'port'),
  cam("kbs-9986", "속초 등대전망대", "강원 속초 등대전망대", 38.21339, 128.60010, 'kbs:9986', "https://d.kbs.co.kr/special/cctvShare?cctvId=9986", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9989", "평창 대관령", "강원 평창 대관령", 37.69804, 128.75528, 'kbs:9989', "https://d.kbs.co.kr/special/cctvShare?cctvId=9989", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9972", "가평 가평2교(북한강)", "경기 가평 가평2교(북한강)", 37.83101, 127.52289, 'kbs:9972', "https://d.kbs.co.kr/special/cctvShare?cctvId=9972", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9974", "구리 왕숙천", "경기 구리 수택동(왕숙천)", 37.59938, 127.15023, 'kbs:9974', "https://d.kbs.co.kr/special/cctvShare?cctvId=9974", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9956", "파주 감악산", "경기 파주 감악산 일대", 37.94170, 126.97020, 'kbs:9956', "https://d.kbs.co.kr/special/cctvShare?cctvId=9956", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9977", "밀양 삼랑진(낙동강)", "경남 밀양 삼랑진(낙동강)", 35.38455, 128.82520, 'kbs:9977', "https://d.kbs.co.kr/special/cctvShare?cctvId=9977", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9985", "창원 마산연안여객선터미널", "경남 창원 마산항", 35.19785, 128.57600, 'kbs:9985', "https://d.kbs.co.kr/special/cctvShare?cctvId=9985", "KBS 재난감시 CCTV", 'port'),
  cam("kbs-9988", "포항 두호동", "경북 포항 두호동 해안로", 36.06269, 129.38959, 'kbs:9988', "https://d.kbs.co.kr/special/cctvShare?cctvId=9988", "KBS 재난감시 CCTV", 'port'),
  cam("kbs-9969", "대구 동구 신천", "대구 동구 신천동(신천)", 35.87561, 128.60973, 'kbs:9969', "https://d.kbs.co.kr/special/cctvShare?cctvId=9969", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9970", "대전 유성구 갑천", "대전 유성 구성동(갑천)", 36.37241, 127.37385, 'kbs:9970', "https://d.kbs.co.kr/special/cctvShare?cctvId=9970", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9957", "독도", "독도", 37.23936, 131.86860, 'kbs:9957', "https://d.kbs.co.kr/special/cctvShare?cctvId=9957", "KBS 파노라마 CCTV", 'webcam'),
  cam("kbs-9967", "부산 동래구 세병교(온천천)", "부산 동래 세병교(온천천)", 35.19768, 129.08250, 'kbs:9967', "https://d.kbs.co.kr/special/cctvShare?cctvId=9967", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9991", "부산 수영만", "부산 수영 민락항 앞", 35.15376, 129.13121, 'kbs:9991', "https://d.kbs.co.kr/special/cctvShare?cctvId=9991", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9999", "서울 강남구 강남대로", "서울 강남 강남대로", 37.50135, 127.02620, 'kbs:9999', "https://d.kbs.co.kr/special/cctvShare?cctvId=9999", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9996", "서울 강남구 대치역사거리", "서울 강남 대치역사거리", 37.49451, 127.06284, 'kbs:9996', "https://d.kbs.co.kr/special/cctvShare?cctvId=9996", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-109242", "서울 용산 남산송신소", "서울 남산", 37.55167, 126.99083, 'kbs:109242', "https://d.kbs.co.kr/special/cctvShare?cctvId=109242", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9966", "서울 노원구 중랑천", "서울 노원 월계동(중랑천)", 37.63238, 127.06270, 'kbs:9966', "https://d.kbs.co.kr/special/cctvShare?cctvId=9966", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9965", "서울 마포구 성산교", "서울 마포 성산교(홍제천)", 37.56269, 126.89992, 'kbs:9965', "https://d.kbs.co.kr/special/cctvShare?cctvId=9965", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9998", "서울 반포한강시민공원", "서울 서초 반포한강공원", 37.51172, 126.99712, 'kbs:9998', "https://d.kbs.co.kr/special/cctvShare?cctvId=9998", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9990", "서울 서초구 서초대로", "서울 서초 서초대로", 37.49714, 127.02434, 'kbs:9990', "https://d.kbs.co.kr/special/cctvShare?cctvId=9990", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9973", "서울 서초구 양재천", "서울 서초 양재동(양재천)", 37.47327, 127.03796, 'kbs:9973', "https://d.kbs.co.kr/special/cctvShare?cctvId=9973", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9961", "여의도", "서울 영등포 여의도", 37.52219, 126.91993, 'kbs:9961', "https://d.kbs.co.kr/special/cctvShare?cctvId=9961", "KBS 파노라마 CCTV", 'webcam'),
  cam("kbs-9959", "한강", "서울 용산 한강", 37.52775, 127.00512, 'kbs:9959', "https://d.kbs.co.kr/special/cctvShare?cctvId=9959", "KBS 파노라마 CCTV", 'webcam'),
  cam("kbs-9962", "서울광장", "서울 중구 서울광장", 37.56557, 126.97800, 'kbs:9962', "https://d.kbs.co.kr/special/cctvShare?cctvId=9962", "KBS 파노라마 CCTV", 'webcam'),
  cam("kbs-9955", "울산 총국", "울산 남구 달동 일대", 35.54420, 129.32654, 'kbs:9955', "https://d.kbs.co.kr/special/cctvShare?cctvId=9955", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9958", "연평도", "인천 옹진 연평도", 37.66200, 125.69450, 'kbs:9958', "https://d.kbs.co.kr/special/cctvShare?cctvId=9958", "KBS 파노라마 CCTV", 'webcam'),
  cam("kbs-9981", "인천 연안부두", "인천 제물포 연안부두", 37.45414, 126.59862, 'kbs:9981', "https://d.kbs.co.kr/special/cctvShare?cctvId=9981", "KBS 재난감시 CCTV", 'port'),
  cam("kbs-9978", "나주 나주대교(영산강)", "전남광주 나주 나주대교(영산강)", 35.03719, 126.73217, 'kbs:9978', "https://d.kbs.co.kr/special/cctvShare?cctvId=9978", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9992", "목포 북항", "전남광주 목포 죽교동 북항", 34.80420, 126.36520, 'kbs:9992', "https://d.kbs.co.kr/special/cctvShare?cctvId=9992", "KBS 재난감시 CCTV", 'port'),
  cam("kbs-9983", "가거도", "전남광주 신안 가거도", 34.05293, 125.12927, 'kbs:9983', "https://d.kbs.co.kr/special/cctvShare?cctvId=9983", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9993", "여수 거문도", "전남광주 여수 거문도", 34.02316, 127.30738, 'kbs:9993', "https://d.kbs.co.kr/special/cctvShare?cctvId=9993", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9994", "여수 오동도", "전남광주 여수 오동도 앞", 34.74098, 127.75570, 'kbs:9994', "https://d.kbs.co.kr/special/cctvShare?cctvId=9994", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9984", "완도 완도항", "전남광주 완도 완도항", 34.32091, 126.74886, 'kbs:9984', "https://d.kbs.co.kr/special/cctvShare?cctvId=9984", "KBS 재난감시 CCTV", 'port'),
  cam("kbs-9979", "군산 비응항", "전북 군산 비응항", 35.93531, 126.52654, 'kbs:9979', "https://d.kbs.co.kr/special/cctvShare?cctvId=9979", "KBS 재난감시 CCTV", 'port'),
  cam("kbs-9971", "남원 뱀사골(지리산)", "전북 남원 뱀사골(지리산)", 35.37289, 127.57957, 'kbs:9971', "https://d.kbs.co.kr/special/cctvShare?cctvId=9971", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9951", "전주 KBS전주방송총국", "전북 전주 효자동3가", 35.82290, 127.10504, 'kbs:9951', "https://d.kbs.co.kr/special/cctvShare?cctvId=9951", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9954", "제주 제주방송총국", "제주 도남동 일대", 33.48906, 126.51950, 'kbs:9954', "https://d.kbs.co.kr/special/cctvShare?cctvId=9954", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9982", "마라도", "제주 서귀포 마라도", 33.11392, 126.26838, 'kbs:9982', "https://d.kbs.co.kr/special/cctvShare?cctvId=9982", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9976", "공주 금강교 (금강)", "충남 공주 금강교(금강)", 36.47092, 127.12639, 'kbs:9976', "https://d.kbs.co.kr/special/cctvShare?cctvId=9976", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9980", "태안 신진항", "충남 태안 근흥면 신진항", 36.67788, 126.13653, 'kbs:9980', "https://d.kbs.co.kr/special/cctvShare?cctvId=9980", "KBS 재난감시 CCTV", 'port'),
  cam("kbs-9975", "단양 도담삼봉", "충북 단양 도담삼봉", 37.00052, 128.34193, 'kbs:9975', "https://d.kbs.co.kr/special/cctvShare?cctvId=9975", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9968", "청주 무심천", "충북 청주 사직동(무심천)", 36.63583, 127.48227, 'kbs:9968', "https://d.kbs.co.kr/special/cctvShare?cctvId=9968", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9953", "성산일출봉", "제주 서귀포 성산일출봉", 33.45800, 126.94250, 'kbs:9953', "https://d.kbs.co.kr/special/cctvShare?cctvId=9953", "KBS 재난감시 CCTV", 'webcam'),
  cam("kbs-9960", "격렬비열도", "충남 태안 격렬비열도", 36.61800, 125.55900, 'kbs:9960', "https://d.kbs.co.kr/special/cctvShare?cctvId=9960", "KBS 재난감시 CCTV", 'webcam'),
  // 국립공원공단 — WebRTC 라 공단 플레이어 페이지를 그대로 띄운다(끼워넣기 허용). 장터목(7)·한려해상 각산(13)은 원본 오류로 뺐다
  page("knps-1", "지리산 천왕봉 (중산리에서)", "지리산 국립공원", 35.3370, 127.7306, "https://www.knps.or.kr/common/cctv/cctv1.do", '국립공원공단'),
  page("knps-3", "설악산 울산바위 (권금성에서)", "설악산 국립공원", 38.1880, 128.4860, "https://www.knps.or.kr/common/cctv/cctv3.do", '국립공원공단'),
  page("knps-4", "북한산 백운대 (수유동에서)", "북한산 국립공원", 37.6588, 126.9779, "https://www.knps.or.kr/common/cctv/cctv4.do", '국립공원공단'),
  page("knps-5", "소백산 연화봉", "소백산 국립공원", 36.9430, 128.4700, "https://www.knps.or.kr/common/cctv/cctv5.do", '국립공원공단'),
  page("knps-6", "태백산 천제단", "태백산 국립공원", 37.0957, 128.9150, "https://www.knps.or.kr/common/cctv/cctv6.do", '국립공원공단'),
  page("knps-8", "설악산 대청봉", "설악산 국립공원", 38.1192, 128.4655, "https://www.knps.or.kr/common/cctv/cctv8.do", '국립공원공단'),
  page("knps-9", "주왕산 절재", "주왕산 국립공원", 36.3830, 129.1500, "https://www.knps.or.kr/common/cctv/cctv9.do", '국립공원공단'),
  page("knps-10", "덕유산 설천봉", "덕유산 국립공원", 35.8680, 127.7430, "https://www.knps.or.kr/common/cctv/cctv10.do", '국립공원공단'),
  page("knps-11", "오대산 두로령", "오대산 국립공원", 37.7590, 128.5980, "https://www.knps.or.kr/common/cctv/cctv11.do", '국립공원공단'),
  page("knps-12", "다도해 조도", "다도해해상 국립공원", 34.3000, 126.0200, "https://www.knps.or.kr/common/cctv/cctv12.do", '국립공원공단'),
  page("knps-14", "북한산 사패산", "북한산 국립공원", 37.7180, 127.0110, "https://www.knps.or.kr/common/cctv/cctv14.do", '국립공원공단'),
  page("knps-15", "무등산 장불재", "무등산 국립공원", 35.1250, 126.9800, "https://www.knps.or.kr/common/cctv/cctv15.do", '국립공원공단'),
  page("knps-16", "계룡산 신선봉", "계룡산 국립공원", 36.3500, 127.2120, "https://www.knps.or.kr/common/cctv/cctv16.do", '국립공원공단'),
  page("knps-17", "치악산 상원사", "치악산 국립공원", 37.3150, 128.0550, "https://www.knps.or.kr/common/cctv/cctv17.do", '국립공원공단'),
  page("knps-21", "변산반도 죽막", "변산반도 국립공원", 35.6190, 126.4680, "https://www.knps.or.kr/common/cctv/cctv21.do", '국립공원공단'),
  page("knps-22", "태안해안 학암포", "태안해안 국립공원", 36.8880, 126.2050, "https://www.knps.or.kr/common/cctv/cctv22.do", '국립공원공단'),
  page("knps-23", "내장산 108단풍길", "내장산 국립공원", 35.4880, 126.8900, "https://www.knps.or.kr/common/cctv/cctv23.do", '국립공원공단'),
  // 무주 덕유산리조트 — 주소에 약 9시간짜리 토큰, http 전용 → 서버가 새 주소를 받아 중계('muju:NN'). 09·12 는 영상 조각이 안 와 뺐다
  cam("muju-01", "무주 덕유산리조트 만선하우스", '무주', 35.8900, 127.7370, 'muju:01', 'https://www.mdysresort.com/guide/webcam.asp', '무주 덕유산리조트'),
  cam("muju-02", "무주 덕유산리조트 만선봉", '무주', 35.8800, 127.7450, 'muju:02', 'https://www.mdysresort.com/guide/webcam.asp', '무주 덕유산리조트'),
  cam("muju-03", "무주 덕유산리조트 하이디하우스", '무주', 35.8890, 127.7390, 'muju:03', 'https://www.mdysresort.com/guide/webcam.asp', '무주 덕유산리조트'),
  cam("muju-04", "무주 덕유산리조트 서역기행", '무주', 35.8850, 127.7400, 'muju:04', 'https://www.mdysresort.com/guide/webcam.asp', '무주 덕유산리조트'),
  cam("muju-05", "무주 덕유산리조트 설천하우스", '무주', 35.8920, 127.7360, 'muju:05', 'https://www.mdysresort.com/guide/webcam.asp', '무주 덕유산리조트'),
  cam("muju-06", "무주 덕유산리조트 설천 상단", '무주', 35.8700, 127.7420, 'muju:06', 'https://www.mdysresort.com/guide/webcam.asp', '무주 덕유산리조트'),
  cam("muju-07", "무주 덕유산리조트 설천봉 정상", '무주', 35.8680, 127.7430, 'muju:07', 'https://www.mdysresort.com/guide/webcam.asp', '무주 덕유산리조트'),
  cam("muju-08", "무주 덕유산리조트 모차르트 슬로프", '무주', 35.8870, 127.7380, 'muju:08', 'https://www.mdysresort.com/guide/webcam.asp', '무주 덕유산리조트'),
  cam("muju-10", "무주 덕유산리조트 실크로드 슬로프", '무주', 35.8800, 127.7410, 'muju:10', 'https://www.mdysresort.com/guide/webcam.asp', '무주 덕유산리조트'),
  cam("muju-11", "무주 덕유산리조트 웹캠 11", '무주', 35.8900, 127.7375, 'muju:11', 'https://www.mdysresort.com/guide/webcam.asp', '무주 덕유산리조트'),
  // 용평리조트 — 고정 https 주소(CORS 허용) → 공개판도 바로 재생
  cam("yongpyong-08", "용평리조트 베이스 전경·레드 슬로프", '평창', 37.6440, 128.6810, "https://live.yongpyong.co.kr/cam08/index.m3u8", 'https://www.yongpyong.co.kr/kor/guide/realTimeNews/ypResortWebcam.do', '용평리조트'),
  cam("yongpyong-10", "용평리조트 핑크 슬로프", '평창', 37.6420, 128.6800, "https://live.yongpyong.co.kr/cam10/index.m3u8", 'https://www.yongpyong.co.kr/kor/guide/realTimeNews/ypResortWebcam.do', '용평리조트'),
  cam("yongpyong-11", "용평리조트 옐로우 슬로프", '평창', 37.6430, 128.6830, "https://live.yongpyong.co.kr/cam11/index.m3u8", 'https://www.yongpyong.co.kr/kor/guide/realTimeNews/ypResortWebcam.do', '용평리조트'),
  cam("yongpyong-04", "용평리조트 메가그린 슬로프", '평창', 37.6380, 128.6790, "https://live.yongpyong.co.kr/cam04/index.m3u8", 'https://www.yongpyong.co.kr/kor/guide/realTimeNews/ypResortWebcam.do', '용평리조트'),
  cam("yongpyong-01", "용평리조트 발왕산 스카이워크", '평창', 37.6250, 128.6750, "https://live.yongpyong.co.kr/cam01/index.m3u8", 'https://www.yongpyong.co.kr/kor/guide/realTimeNews/ypResortWebcam.do', '용평리조트'),
  cam("yongpyong-02", "용평리조트 발왕산 천년주목숲길", '평창', 37.6260, 128.6760, "https://live.yongpyong.co.kr/cam02/index.m3u8", 'https://www.yongpyong.co.kr/kor/guide/realTimeNews/ypResortWebcam.do', '용평리조트'),
  cam("yongpyong-05", "용평리조트 진입로", '평창', 37.6470, 128.6850, "https://live.yongpyong.co.kr/cam05/index.m3u8", 'https://www.yongpyong.co.kr/kor/guide/realTimeNews/ypResortWebcam.do', '용평리조트'),
  // 서울시 교통정보(TOPIS)·한강홍수통제소 — 고정 https 주소
  cam('seoul-topis-ch96', '시청 앞 세종대로 교차로', '서울 중구', 37.5662, 126.9772, 'https://topiscctv.eseoul.go.kr/sd1/ch96.stream/playlist.m3u8', 'https://tv.seoul.go.kr/onair/seoul24.do', '서울시', 'city'),
  cam('seoul-topis-ch61', '서울광장·광교 방향', '서울 중구', 37.5657, 126.9784, 'https://topiscctv.eseoul.go.kr/sd1/ch61.stream/playlist.m3u8', 'https://tv.seoul.go.kr/onair/seoul24.do', '서울시', 'city'),
  cam('hrfco-116009', '한강대교', '서울 용산', 37.5170, 126.9590, 'https://lw.hrfco.go.kr/live/cctv116009/hls.m3u8', 'https://hrfco.go.kr/sumun/cctvPopup.do?Obscd=116009', '한강홍수통제소'),
  cam('hrfco-116011', '잠수교', '서울 서초', 37.5120, 126.9960, 'https://lw.hrfco.go.kr/live/cctv116011/hls.m3u8', 'https://hrfco.go.kr/sumun/cctvPopup.do?Obscd=116011', '한강홍수통제소'),
  // 유튜브 실시간 — pyony 의 원래 영상은 끝나 같은 채널(또는 같은 장소)의 현재 방송으로
  yt("kryt-LMQIGSohTSk", "부산 광안리 광안대교", "부산 수영", 35.1532, 129.1187, "LMQIGSohTSk"),
  yt("kryt-NBZdNZYF1gI", "부산 송정해수욕장", "부산 해운대", 35.1786, 129.1997, "NBZdNZYF1gI"),
  yt("kryt-RVvYQghFCXk", "서울 반포대교", "서울 서초", 37.5130, 126.9960, "RVvYQghFCXk"),
  yt("kryt-GRwcf4_ZDYo", "롯데월드 매직아일랜드", "서울 송파", 37.5110, 127.1010, "GRwcf4_ZDYo"),
  yt("kryt-kXBzruPvoUk", "이 시각 서울광장", "서울 중구", 37.5657, 126.9779, "kXBzruPvoUk"),
];

/** 위 카메라 중 명소를 바로 비추는 것 → 명소 한글 이름(world-landmarks.tsv) */
export const KR_SITE_LANDMARK_OF: Record<string, string> = {
  'jeju-seongsan-nj': '성산일출봉',
  'halla-wanggwanneung': '한라산',
  'halla-witsae-oreum': '한라산',
  'halla-eoseungsaengak': '한라산',
  'kbs-9953': '성산일출봉',
  'kbs-9957': '독도',
  'kbs-9998': '반포대교 달빛무지개분수',
  'kryt-RVvYQghFCXk': '반포대교 달빛무지개분수',
  'kryt-LMQIGSohTSk': '광안대교',
  'kryt-GRwcf4_ZDYo': '롯데월드타워',
  'knps-3': '설악산',
  'knps-8': '설악산',
};
