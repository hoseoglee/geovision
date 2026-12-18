// 공개판(Vercel, 2026-12-18) — CCTV + 지도 + 세계 뉴스·라디오(정적 목록, 바로 재생되는 방송만). `vite build --mode public` 일 때 켜진다.
// 서버(max geovision) 없이 돈다: 카메라 목록·재생 상태는 max 가 내보낸 정적 파일(data/)에서 읽고,
// 서버 중계(원본 사이트 영상·국내 ITS)·AI 분석·고장 신고처럼 서버가 꼭 필요한 기능은 끈다.
export const PUBLIC = import.meta.env.VITE_PUBLIC === '1';
/** 공개판 정적 데이터 위치 (scripts/export-public-cctv.mjs 가 만든다) */
export const PUBLIC_DATA = `${import.meta.env.BASE_URL}data/`;
/** 공개판 지도 조각 크기(도) — 내보내기 스크립트와 같아야 한다 */
export const PUBLIC_TILE_DEG = 2;
export const tileKeyOf = (lat: number, lng: number) => `${Math.floor(lat / PUBLIC_TILE_DEG)}_${Math.floor(lng / PUBLIC_TILE_DEG)}`;
