// 사람이 고른 랜드마크 카메라 (자동 생성 아님 — 직접 고쳐도 됨). 썸네일로 실제 명소가 보이는지 확인한 것만
// 유튜브·Windy 에 없고 명소가 자기 사이트에서 보여 주는 카메라.
// 공식 페이지가 끼워넣기를 막으면(X-Frame-Options) 우회하지 않고 공식 페이지로 연결, 공식 플레이어가 허용하면 그 플레이어를 넣는다.
import type { CCTVData } from '../providers/CCTVProvider';

export const OFFICIAL_LANDMARK_CCTVS: CCTVData[] = [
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
