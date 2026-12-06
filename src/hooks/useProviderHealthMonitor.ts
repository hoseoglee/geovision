import { useEffect } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useProviderHealthStore, type ProviderKey } from '@/store/useProviderHealthStore';
import { getFeedMeta, fetchFeedStatus, type FeedMeta } from '@/providers/feedClient';
import { getProviderMeta as getWeatherMeta } from '@/providers/WeatherProvider';
import { getProviderMeta as getTyphoonMeta } from '@/providers/TyphoonProvider';
import { getProviderMeta as getVolcanoMeta } from '@/providers/VolcanoProvider';
import { getProviderMeta as getWildfireMeta } from '@/providers/WildfireProvider';
import { getProviderMeta as getCctvMeta } from '@/providers/CCTVProvider';

type Meta = Pick<FeedMeta, 'error' | 'latency' | 'updatedAt' | 'source'>;

/** 서버 feed 를 쓰는 레이어 → feed 이름 (api/feeds/status 의 키) */
const SERVER_FEED: Partial<Record<ProviderKey, string>> = {
  satellites: 'tle',
  flights: 'flights',
  ships: 'ships',
  earthquakes: 'quakes',
  adsb: 'mil',
  emergency: 'emergency',
  gdacs: 'gdacs',
  outages: 'outages',
  gpsjam: 'gpsjam',
  newsSpikes: 'news',
};

/** 브라우저가 직접 원천을 부르는 레이어 */
const CLIENT_META: Partial<Record<ProviderKey, () => Meta>> = {
  weather: getWeatherMeta,
  typhoon: getTyphoonMeta,
  volcano: getVolcanoMeta,
  wildfire: getWildfireMeta,
  cctv: getCctvMeta,
};

/** 레이어가 켜져 있는지 — 레이어(activeLayers) 또는 오버레이(activeOverlays) */
function isActive(key: ProviderKey, layers: string[], overlays: string[]): boolean {
  switch (key) {
    case 'adsb': return layers.includes('mil') || overlays.includes('adsb');
    case 'satellites': case 'flights': case 'ships': case 'earthquakes':
    case 'emergency': case 'gdacs': case 'outages': case 'gpsjam': case 'newsSpikes':
      return layers.includes(key);
    default: return overlays.includes(key);
  }
}

const KEYS = [...Object.keys(SERVER_FEED), ...Object.keys(CLIENT_META)] as ProviderKey[];

/**
 * 레이어별 수집 상태를 감시한다 (App 에서 1회 호출).
 * - 서버 feed 레이어: api/feeds/status 의 출처·updatedAt(원천 수집 시각) + 브라우저 fetch 오류
 * - 브라우저 직접 레이어: 각 provider 의 meta
 * 시뮬레이션 데이터는 더 이상 없으므로 'simulated' 상태는 나오지 않는다.
 */
export function useProviderHealthMonitor() {
  useEffect(() => {
    let stopped = false;

    const tick = async () => {
      const { activeLayers, activeOverlays, dataCounts, lastUpdated } = useAppStore.getState();
      const anyServerActive = KEYS.some((k) => SERVER_FEED[k] && isActive(k, activeLayers, activeOverlays));
      const status = anyServerActive ? await fetchFeedStatus(60_000) : null;
      if (stopped) return;
      const { reportSuccess, reportError, setOffline } = useProviderHealthStore.getState();

      for (const key of KEYS) {
        if (!isActive(key, activeLayers, activeOverlays)) { setOffline(key); continue; }
        const feed = SERVER_FEED[key];
        const meta: Meta = feed ? getFeedMeta(feed) : CLIENT_META[key]!();
        const st = feed ? status?.[feed] : undefined;
        const info = {
          dataUpdatedAt: st?.updatedAt || meta.updatedAt || null,
          source: st?.source || meta.source || null,
        };
        const count = dataCounts[key === 'adsb' ? 'mil' : key] ?? dataCounts[key] ?? 0;
        // 원천 주기의 3배 넘게 갱신이 없으면 '정상'이 아니라 지연으로 표시
        const interval = st?.intervalSec ?? 0;
        const stale = interval > 0 && info.dataUpdatedAt && Date.now() - info.dataUpdatedAt > interval * 3000
          ? `원천 데이터 지연 (${Math.round((Date.now() - info.dataUpdatedAt) / 60000)}분 전)` : null;
        const err = meta.error || (st && !st.ok ? (st.error || '원천 수집 실패') : null);
        if (err) {
          reportError(key, err, info);
        } else if (stale) {
          if (useProviderHealthStore.getState().health[key].dataCount !== count) reportSuccess(key, count, meta.latency, false, info);
          reportError(key, stale, info, true);
        } else if (meta.updatedAt || st || meta.latency || lastUpdated[key]) {
          reportSuccess(key, count, meta.latency, false, info);
        }
      }
    };

    tick();
    const interval = setInterval(tick, 5000);
    return () => { stopped = true; clearInterval(interval); };
  }, []);
}
