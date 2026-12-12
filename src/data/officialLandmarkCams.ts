// 사람이 고른 랜드마크 카메라 (자동 생성 아님 — 직접 고쳐도 됨). 썸네일로 실제 명소가 보이는지 확인한 것만
// 유튜브·Windy 에 없고 명소가 자기 사이트에서 보여 주는 카메라.
// 공식 페이지가 끼워넣기를 막으면(X-Frame-Options) 우회하지 않고 공식 페이지로 연결, 공식 플레이어가 허용하면 그 플레이어를 넣는다.
import type { CCTVData } from '../providers/CCTVProvider';

export const OFFICIAL_LANDMARK_CCTVS: CCTVData[] = [
  // 2026-12-13 사용자 지정(ISS·삿포로·도쿄만·한강·하네다) + 북극권 실시간 방송 — 모두 방송 중·외부 재생 허용 확인
  { id: 'curated-4QJEibrt9B8', name: 'ISS Live 24/7 (Dream Trips)', city: '국제우주정거장(ISS)', country: 'US', lat: 29.5593, lng: -95.09, embedUrl: 'https://www.youtube.com/embed/4QJEibrt9B8?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-tj4knR4r1UU', name: 'NASA Live Stream of Earth from Space (afarTV)', city: '국제우주정거장(ISS)', country: 'US', lat: 29.5593, lng: -95.09, embedUrl: 'https://www.youtube.com/embed/tj4knR4r1UU?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-1NnJYU17ulc', name: 'ISS 고화질 공식 중계 (NASA)', city: '국제우주정거장(ISS)', country: 'US', lat: 29.5593, lng: -95.09, embedUrl: 'https://www.youtube.com/embed/1NnJYU17ulc?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-zY-ep8L9KGQ', name: 'ISS 공식 중계 (NASA)', city: '국제우주정거장(ISS)', country: 'US', lat: 29.5593, lng: -95.09, embedUrl: 'https://www.youtube.com/embed/zY-ep8L9KGQ?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-wRYonRnKsKw', name: 'いまの札幌・すすきの交差点', city: '삿포로 스스키노', country: 'JP', lat: 43.0556, lng: 141.3533, embedUrl: 'https://www.youtube.com/embed/wRYonRnKsKw?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-piVjjJP_0C4', name: 'Sapporo 札幌市中央区交差点', city: '삿포로 스스키노', country: 'JP', lat: 43.056, lng: 141.351, embedUrl: 'https://www.youtube.com/embed/piVjjJP_0C4?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-TPIzbMwlrOI', name: 'Sapporo Tanukikoji 8-chome', city: '삿포로 스스키노', country: 'JP', lat: 43.0572, lng: 141.347, embedUrl: 'https://www.youtube.com/embed/TPIzbMwlrOI?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-_k-5U7IeK8g', name: 'Tokyo Bay 4K (Tokyo Views LIVE)', city: '레인보우브리지', country: 'JP', lat: 35.6365, lng: 139.7633, embedUrl: 'https://www.youtube.com/embed/_k-5U7IeK8g?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-hlbh4P0Mz8M', name: 'Odaiba Live Camera (ODAIBA TOKYO LIVE)', city: '레인보우브리지', country: 'JP', lat: 35.6365, lng: 139.7633, embedUrl: 'https://www.youtube.com/embed/hlbh4P0Mz8M?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-kGG1CaeQ9oM', name: 'お台場・レインボーブリッジ (FNN)', city: '레인보우브리지', country: 'JP', lat: 35.6365, lng: 139.7633, embedUrl: 'https://www.youtube.com/embed/kGG1CaeQ9oM?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-beGhDI8tJ0Y', name: 'Tokyo Bay Gate Bridge 4K', city: '레인보우브리지', country: 'JP', lat: 35.628, lng: 139.77, embedUrl: 'https://www.youtube.com/embed/beGhDI8tJ0Y?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-GJhnjzX5xYI', name: 'Odaiba Tokyo Aqua Symphony', city: '레인보우브리지', country: 'JP', lat: 35.63, lng: 139.775, embedUrl: 'https://www.youtube.com/embed/GJhnjzX5xYI?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-jF8-FvIj4-E', name: '[실시간 한강] Seoul Vibes', city: '서울 한강', country: 'KR', lat: 37.528, lng: 127.01, embedUrl: 'https://www.youtube.com/embed/jF8-FvIj4-E?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-vk5BHoDxXf0', name: '서울 실시간 4K 한강 (여의도·마포)', city: '서울 한강', country: 'KR', lat: 37.527, lng: 126.933, embedUrl: 'https://www.youtube.com/embed/vk5BHoDxXf0?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-qZSIqs5I1ic', name: 'Haneda Live ATC 24/7 (항공무선·3D 레이더)', city: '하네다 공항', country: 'JP', lat: 35.5494, lng: 139.7798, embedUrl: 'https://www.youtube.com/embed/qZSIqs5I1ic?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-2PIdi3Xa7TY', name: '羽田空港 T2 (日テレNEWS)', city: '하네다 공항', country: 'JP', lat: 35.5494, lng: 139.7798, embedUrl: 'https://www.youtube.com/embed/2PIdi3Xa7TY?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-2f9NOSw-FqM', name: '羽田空港 第1ターミナル (TBS)', city: '하네다 공항', country: 'JP', lat: 35.5494, lng: 139.7798, embedUrl: 'https://www.youtube.com/embed/2f9NOSw-FqM?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-VVa_nZtUofE', name: 'Ilulissat Iceberg Cam 4K', city: '그린란드 일룰리사트 빙하', country: 'GL', lat: 69.2198, lng: -51.0986, embedUrl: 'https://www.youtube.com/embed/VVa_nZtUofE?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-K1hOwBEISCY', name: 'Nuuk Airport', city: '그린란드 일룰리사트 빙하', country: 'GL', lat: 64.1909, lng: -51.6781, embedUrl: 'https://www.youtube.com/embed/K1hOwBEISCY?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-xdfXJJImEDM', name: 'Kangerlussuaq Airport', city: '그린란드 일룰리사트 빙하', country: 'GL', lat: 67.0122, lng: -50.7116, embedUrl: 'https://www.youtube.com/embed/xdfXJJImEDM?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-bZCw70JhhGI', name: 'Sisimiut Airport', city: '그린란드 일룰리사트 빙하', country: 'GL', lat: 66.9513, lng: -53.7293, embedUrl: 'https://www.youtube.com/embed/bZCw70JhhGI?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-Bq0jBJ4GPQQ', name: 'Churchill Cape East (Wapusk)', city: '처칠 북극곰', country: 'CA', lat: 58.7684, lng: -94.165, embedUrl: 'https://www.youtube.com/embed/Bq0jBJ4GPQQ?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-dF6frKSZZU8', name: 'Arctic Tundra Cape South (Wapusk)', city: '처칠 북극곰', country: 'CA', lat: 58.7684, lng: -94.165, embedUrl: 'https://www.youtube.com/embed/dF6frKSZZU8?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-O52zDyxg5QI', name: 'Fairbanks Aurora Camera', city: '알래스카 페어뱅크스', country: 'US', lat: 64.8378, lng: -147.7164, embedUrl: 'https://www.youtube.com/embed/O52zDyxg5QI?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-2t3hVTdetkA', name: 'UAF 대형동물 연구기지 사향소 캠', city: '알래스카 페어뱅크스', country: 'US', lat: 64.87, lng: -147.86, embedUrl: 'https://www.youtube.com/embed/2t3hVTdetkA?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-t11wTQi37B4', name: 'Swedish Lapland Arctic Circle Cam', city: '스웨덴 라플란드', country: 'SE', lat: 66.6, lng: 19.8, embedUrl: 'https://www.youtube.com/embed/t11wTQi37B4?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  { id: 'curated-iMqrD-HBDGo', name: 'Skarsvåg Live (노르카프 근처)', city: '노르카프', country: 'NO', lat: 71.11, lng: 25.82, embedUrl: 'https://www.youtube.com/embed/iMqrD-HBDGo?autoplay=1&mute=1', type: 'landmark', source: 'youtube' },
  {
    // 2026-12-12 사용자 지적: 기존 'Niagara Falls LIVE Cam 2'는 폭포가 아닌 집 앞 거리 → 썸네일로 호스슈 폭포 확인한 방송으로 교체
    id: 'curated-niagara-horseshoe-7gBzLGlJnwk',
    name: 'Niagara Falls Live (호스슈 폭포)',
    city: '나이아가라 폭포(캐나다)',
    country: 'CA',
    lat: 43.0799,
    lng: -79.0747,
    embedUrl: 'https://www.youtube.com/embed/7gBzLGlJnwk?autoplay=1&mute=1',
    type: 'landmark',
    source: 'youtube',
  },
  {
    id: 'official-us-space-needle-panocam',
    name: 'Space Needle PanoCam (공식 360° 카메라)',
    city: '시애틀 스페이스니들',
    country: 'US',
    lat: 47.6205,
    lng: -122.3493,
    // 공식 페이지(spaceneedle.com/webcam)는 SAMEORIGIN 으로 막혀 있고, 그 페이지가 안에 쓰는 PanoCam 플레이어는 끼워넣기 허용
    // (2026-12-12 확인 — 하루 약 20장 갱신)
    embedUrl: 'https://spaceneedledev.com/panocam/index.html',
    pageUrl: 'https://www.spaceneedle.com/webcam',
    provider: 'Space Needle 공식',
    type: 'landmark',
    source: 'official',
  },
];

/** 목록(world-landmarks.tsv)에 없던 명소 — 주요 명소 카드에 함께 보인다(2026-12-13) */
export const EXTRA_LANDMARKS: { cc: string; country: string; name: string; lat: number; lng: number }[] = [
  // ISS 는 위치가 계속 바뀌어 지도 자리는 휴스턴 관제센터로 둔다
  { cc: 'SPACE', country: '우주', name: '국제우주정거장(ISS)', lat: 29.5593, lng: -95.09 },
  { cc: 'JP', country: '일본', name: '삿포로 스스키노', lat: 43.0556, lng: 141.3533 },
  { cc: 'JP', country: '일본', name: '하네다 공항', lat: 35.5494, lng: 139.7798 },
  { cc: 'KR', country: '한국', name: '서울 한강', lat: 37.528, lng: 127.01 },
  { cc: 'GL', country: '그린란드', name: '그린란드 일룰리사트 빙하', lat: 69.2198, lng: -51.0986 },
  { cc: 'US', country: '미국', name: '알래스카 페어뱅크스', lat: 64.8378, lng: -147.7164 },
  { cc: 'SE', country: '스웨덴', name: '스웨덴 라플란드', lat: 66.6, lng: 19.8 },
  // 아래 둘은 world-landmarks.tsv 에도 있다(채우기 결과가 반영되면 중복 없이 그쪽을 쓴다)
  { cc: 'CA', country: '캐나다', name: '처칠 북극곰', lat: 58.7684, lng: -94.165 },
  { cc: 'NO', country: '노르웨이', name: '노르카프', lat: 71.171, lng: 25.7838 },
];
