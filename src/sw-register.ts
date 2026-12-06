/** 예전(Vercel) 배포에서 등록된 Service Worker 가 남아 있으면 해제한다. */
export function unregisterServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.getRegistrations()
    .then((regs) => regs.filter((r) => r.scope.includes('/geovision/')).forEach((r) => r.unregister()))
    .catch(() => {});
}
