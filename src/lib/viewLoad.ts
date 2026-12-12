/**
 * 동시에 여러 대를 볼 때 트래픽을 줄이는 기준 (2026-12-13 사용자 요청: "여러 채널을 보면 화질을 조금씩 떨어뜨리도록").
 * - YouTube: 플레이어를 작은 크기로 만들고 화면에서만 키운다 → YouTube 가 작은 플레이어에 맞춰 낮은 화질을 고른다
 *   (setPlaybackQuality 는 요즘 YouTube 가 무시하는 경우가 많아 크기로 유도한다).
 * - HLS: 최대 해상도 상한.  - 사진 카메라: 새로 받는 간격을 늘린다.
 */
export function viewLoad(n: number) {
  if (n <= 1) return { scale: 1, maxHeight: 1080, ytHint: 'hd1080', refreshMul: 1, label: '' };
  if (n <= 2) return { scale: 0.85, maxHeight: 720, ytHint: 'hd720', refreshMul: 1, label: '' };
  if (n <= 4) return { scale: 0.7, maxHeight: 480, ytHint: 'large', refreshMul: 2, label: '화질 조금 낮춤' };
  if (n <= 9) return { scale: 0.55, maxHeight: 360, ytHint: 'medium', refreshMul: 3, label: '화질 낮춤' };
  return { scale: 0.42, maxHeight: 240, ytHint: 'small', refreshMul: 4, label: '화질 많이 낮춤' };
}
