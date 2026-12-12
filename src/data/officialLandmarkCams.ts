// 사람이 고른 공식 랜드마크 카메라 (자동 생성 아님 — 직접 고쳐도 됨)
// 유튜브·Windy 에 없고 명소가 자기 사이트에서 보여 주는 카메라.
// 공식 페이지가 끼워넣기를 막으면(X-Frame-Options) 우회하지 않고 공식 페이지로 연결, 공식 플레이어가 허용하면 그 플레이어를 넣는다.
import type { CCTVData } from '../providers/CCTVProvider';

export const OFFICIAL_LANDMARK_CCTVS: CCTVData[] = [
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
