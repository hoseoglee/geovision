// 사람이 고른 공식 랜드마크 카메라 (자동 생성 아님 — 직접 고쳐도 됨)
// 유튜브·Windy 에 없고 명소가 자기 사이트에서만 보여 주는 카메라. 다른 사이트에 끼워 넣지 않고 공식 페이지로 연결한다.
import type { CCTVData } from '../providers/CCTVProvider';

export const OFFICIAL_LANDMARK_CCTVS: CCTVData[] = [
  {
    id: 'official-us-space-needle-panocam',
    name: 'Space Needle PanoCam (공식 360° 카메라)',
    city: '시애틀 스페이스니들',
    country: 'US',
    lat: 47.6205,
    lng: -122.3493,
    embedUrl: '',
    pageUrl: 'https://www.spaceneedle.com/webcam',
    provider: 'Space Needle 공식',
    type: 'landmark',
    source: 'official',
  },
];
