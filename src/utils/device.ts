/**
 * 메모리가 적은 기기(아이패드·아이폰·안드로이드 폰) 판별 (2026-12-13).
 * 아이패드 사파리는 데스크톱 사파리처럼 'Macintosh' 로 자기를 밝히므로 터치 지점 수로 가린다.
 * iOS 사파리는 탭 하나가 쓸 수 있는 메모리가 작아 넘으면 경고 없이 페이지를 다시 연다("문제가 반복적으로 발생") —
 * 이런 기기에서는 지구본이 붙잡아 두는 자료(3D 건물 캐시·카메라 수)를 줄인다.
 */
const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
export const IS_IOS = /iPad|iPhone|iPod/.test(ua)
  || (typeof navigator !== 'undefined' && navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const LOW_MEMORY_DEVICE = IS_IOS || /Android|Mobile/i.test(ua);
