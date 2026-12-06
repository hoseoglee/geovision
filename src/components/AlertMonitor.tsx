import { useEffect, useRef } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useAlertStore } from '@/store/useAlertStore';
import { shallow } from 'zustand/shallow';
import { playAlertSound } from '@/utils/alertSound';

/** 뮤트 상태를 항상 최신 값으로 읽는 헬퍼 */
function playSoundIfNotMuted(severity: 'critical' | 'warning' | 'info') {
  if (!useAlertStore.getState().muted) {
    playAlertSound(severity);
  }
}

/**
 * 알람 모니터 — 백그라운드에서 데이터를 감시하고 특이사항 발생 시 알람 생성
 */
export default function AlertMonitor() {
  const dataCounts = useAppStore((s) => s.dataCounts, shallow);
  const lastUpdated = useAppStore((s) => s.lastUpdated);
  const fps = useAppStore((s) => s.fps);
  const activeLayers = useAppStore((s) => s.activeLayers);
  const addAlert = useAlertStore((s) => s.addAlert);

  const prevCountsRef = useRef<Record<string, number>>({});
  const lastCheckRef = useRef(0);

  // 데이터 카운트 변화 감시
  useEffect(() => {
    const prev = prevCountsRef.current;
    const now = Date.now();

    if (now - lastCheckRef.current < 3000) return;
    lastCheckRef.current = now;

    if (prev.flights && dataCounts.flights) {
      const drop = (prev.flights - dataCounts.flights) / prev.flights;
      if (drop > 0.2 && prev.flights > 100) {
        addAlert({
          severity: 'warning',
          category: 'flight',
          title: 'ADS-B Feed Anomaly',
          message: `Aircraft count dropped ${Math.round(drop * 100)}%: ${prev.flights.toLocaleString()} → ${dataCounts.flights.toLocaleString()}. Possible radar/transponder issue.`,
        });
        playSoundIfNotMuted('warning');
      }
    }

    if (prev.ships && dataCounts.ships) {
      const drop = (prev.ships - dataCounts.ships) / prev.ships;
      if (drop > 0.3 && prev.ships > 50) {
        addAlert({
          severity: 'warning',
          category: 'ship',
          title: 'AIS Signal Loss',
          message: `Vessel count dropped ${Math.round(drop * 100)}%: ${prev.ships} → ${dataCounts.ships}. Possible dark zone.`,
        });
        playSoundIfNotMuted('warning');
      }
    }

    if (!prev.satellites && dataCounts.satellites && dataCounts.satellites > 0) {
      addAlert({
        severity: 'info',
        category: 'satellite',
        title: 'Satellite Feed Online',
        message: `CelesTrak TLE data loaded: ${dataCounts.satellites.toLocaleString()} objects tracked.`,
      });
      playSoundIfNotMuted('info');
    }

    prevCountsRef.current = { ...dataCounts };
  }, [dataCounts]);

  // FPS 감시 — 시작 직후(지구본·타일 로딩) 15초는 건너뛰고, 회복(25fps+)되면 이전 경고를 자동 확인 처리
  const mountedAtRef = useRef(Date.now());
  useEffect(() => {
    if (fps >= 25) {
      const { alerts, acknowledgeAlert } = useAlertStore.getState();
      alerts
        .filter((a) => !a.acknowledged && a.title === 'Performance Degradation')
        .forEach((a) => acknowledgeAlert(a.id));
      return;
    }
    if (Date.now() - mountedAtRef.current < 15000) return;
    if (fps > 0 && fps < 15) {
      addAlert({
        severity: 'warning',
        category: 'system',
        title: 'Performance Degradation',
        message: `Frame rate critical: ${fps} FPS. Consider disabling overlays.`,
      });
      playSoundIfNotMuted('warning');
    }
  }, [fps]);

  // 데이터 소스 연결 끊김 감시
  useEffect(() => {
    const checkInterval = setInterval(() => {
      const now = Date.now();
      for (const [source, ts] of Object.entries(lastUpdated)) {
        if (!activeLayers.includes(source)) continue;
        const elapsed = now - ts;

        if (elapsed > 120000) {
          addAlert({
            severity: 'critical',
            category: 'system',
            title: `${source.toUpperCase()} Feed Lost`,
            message: `No data from ${source} for ${Math.round(elapsed / 60000)} minutes. Connection may be down.`,
          });
          playSoundIfNotMuted('critical');
        } else if (elapsed > 60000) {
          addAlert({
            severity: 'warning',
            category: 'system',
            title: `${source.toUpperCase()} Feed Delayed`,
            message: `${source} data is ${Math.round(elapsed / 1000)}s stale.`,
          });
          playSoundIfNotMuted('warning');
        }
      }
    }, 30000);

    return () => clearInterval(checkInterval);
  }, [lastUpdated, activeLayers]);

  // 2026-12-06: 무작위 시나리오로 가짜 경고(원전·사이버·트랜스폰더 등)를 띄우던 시뮬레이션 제거 — 실제 데이터 변화에서 나온 경고만 표시

  return null;
}
