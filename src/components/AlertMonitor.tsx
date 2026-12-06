import { useEffect, useRef } from 'react';
import { useAlertStore } from '@/store/useAlertStore';
import { useIntelStore } from '@/store/useIntelStore';
import { playAlertSound } from '@/utils/alertSound';
import { useTopEventsPolling } from './intel/TopEventsPanel';

/**
 * 알림 감시 — 서버가 고른 실제 사건(api/events/top)만 본다.
 * 2026-12-06: 화면 데이터 개수 변화·시뮬레이션 상관관계에서 만들던 경고(선박 신호 손실, 항로 이탈 등)는 제거.
 * 새로 나타난 심각/주의 사건이 생기면 useIntelStore.alerts 에 쌓이고, 여기서는 소리만 낸다(기본 음소거).
 */
export default function AlertMonitor() {
  useTopEventsPolling();
  const alerts = useIntelStore((s) => s.alerts);
  const announced = useRef(new Set<string>());

  useEffect(() => {
    const fresh = alerts.filter((a) => !a.acknowledged && !announced.current.has(a.id));
    if (fresh.length === 0) return;
    fresh.forEach((a) => announced.current.add(a.id));
    if (useAlertStore.getState().muted) return;
    playAlertSound(fresh.some((a) => a.event.severity === 'critical') ? 'critical' : 'warning');
  }, [alerts]);

  return null;
}
