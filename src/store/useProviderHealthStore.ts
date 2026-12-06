import { create } from 'zustand';

export type ProviderStatus = 'healthy' | 'degraded' | 'error' | 'simulated' | 'offline';

export interface ProviderHealth {
  status: ProviderStatus;
  lastSuccess: number | null;
  lastError: string | null;
  dataCount: number;
  isSimulated: boolean;
  /** ms since last successful fetch */
  latency: number | null;
  /** 데이터 자체의 시각 — 서버가 원천에서 마지막으로 받아 온 시각 (클라이언트 수신 시각 아님) */
  dataUpdatedAt: number | null;
  /** 원천 이름 (예: OpenSky, USGS) */
  source: string | null;
}

export const PROVIDER_KEYS = [
  'satellites', 'flights', 'ships', 'earthquakes', 'adsb', 'emergency',
  'gdacs', 'outages', 'gpsjam', 'newsSpikes',
  'weather', 'typhoon', 'volcano', 'wildfire', 'cctv',
] as const;

export type ProviderKey = typeof PROVIDER_KEYS[number];

/** 사람이 읽는 레이어 이름 (한국어) */
export const PROVIDER_LABELS: Record<ProviderKey, string> = {
  satellites: '위성',
  flights: '항공기',
  ships: '선박(AIS)',
  earthquakes: '지진',
  adsb: '군용기',
  emergency: '비상 신호',
  gdacs: '재난 경보',
  outages: '인터넷 차단',
  gpsjam: 'GPS 교란',
  newsSpikes: '보도 급증',
  weather: '기상',
  typhoon: '태풍',
  volcano: '화산',
  wildfire: '산불',
  cctv: 'CCTV',
};

/** 짧은 표기 (상단 점 막대) */
export const PROVIDER_SHORT: Record<ProviderKey, string> = {
  satellites: 'SAT', flights: 'FLT', ships: 'AIS', earthquakes: 'EQ', adsb: 'MIL',
  emergency: 'SOS', gdacs: 'GDACS', outages: 'NET', gpsjam: 'GPS', newsSpikes: 'NEWS',
  weather: 'WX', typhoon: 'TY', volcano: 'VOL', wildfire: 'FIRE', cctv: 'CAM',
};

/** MenuIcon id (단색 선 아이콘) */
export const PROVIDER_ICONS: Record<ProviderKey, string> = {
  satellites: 'satellites', flights: 'flights', ships: 'ships', earthquakes: 'earthquakes',
  adsb: 'mil', emergency: 'emergency', gdacs: 'gdacs', outages: 'outages', gpsjam: 'gpsjam',
  newsSpikes: 'newsSpikes', weather: 'weather', typhoon: 'typhoon', volcano: 'volcano',
  wildfire: 'wildfire', cctv: 'cctv',
};

const defaultHealth = (): ProviderHealth => ({
  status: 'offline',
  lastSuccess: null,
  lastError: null,
  dataCount: 0,
  isSimulated: false,
  latency: null,
  dataUpdatedAt: null,
  source: null,
});

interface ProviderHealthState {
  health: Record<ProviderKey, ProviderHealth>;
  detailOpen: boolean;
  /** Event log entries for status changes */
  events: ProviderHealthEvent[];

  reportSuccess: (key: ProviderKey, count: number, latency: number, simulated?: boolean, info?: { dataUpdatedAt?: number | null; source?: string | null }) => void;
  reportError: (key: ProviderKey, error: string, info?: { dataUpdatedAt?: number | null; source?: string | null }, stale?: boolean) => void;
  setOffline: (key: ProviderKey) => void;
  toggleDetail: () => void;
}

export interface ProviderHealthEvent {
  id: number;
  timestamp: number;
  provider: ProviderKey;
  oldStatus: ProviderStatus;
  newStatus: ProviderStatus;
  message: string;
}

let eventId = 0;

export const useProviderHealthStore = create<ProviderHealthState>((set) => ({
  health: Object.fromEntries(
    PROVIDER_KEYS.map((k) => [k, defaultHealth()])
  ) as Record<ProviderKey, ProviderHealth>,
  detailOpen: false,
  events: [],

  reportSuccess: (key, count, latency, simulated = false, info) =>
    set((state) => {
      const prev = state.health[key];
      const newStatus: ProviderStatus = simulated ? 'simulated' : 'healthy';
      const events = [...state.events];

      if (prev.status !== newStatus) {
        events.push({
          id: ++eventId,
          timestamp: Date.now(),
          provider: key,
          oldStatus: prev.status,
          newStatus,
          message: simulated
            ? `${PROVIDER_LABELS[key]} 시뮬레이션 데이터`
            : `${PROVIDER_LABELS[key]} 데이터 수신 정상`,
        });
        // Keep last 50 events
        if (events.length > 50) events.shift();
      }

      return {
        events,
        health: {
          ...state.health,
          [key]: {
            status: newStatus,
            lastSuccess: Date.now(),
            lastError: null,
            dataCount: count,
            isSimulated: simulated,
            latency,
            dataUpdatedAt: info?.dataUpdatedAt ?? prev.dataUpdatedAt,
            source: info?.source ?? prev.source,
          },
        },
      };
    }),

  reportError: (key, error, info, stale = false) =>
    set((state) => {
      const prev = state.health[key];
      // stale: 받아 오기는 됐지만 원천 데이터가 오래됨 → '실패'가 아니라 '지연'
      const newStatus: ProviderStatus = stale || prev.lastSuccess
        ? 'degraded' // had data before, now failing
        : 'error';   // never had data
      const events = [...state.events];

      if (prev.status !== newStatus) {
        events.push({
          id: ++eventId,
          timestamp: Date.now(),
          provider: key,
          oldStatus: prev.status,
          newStatus,
          message: stale ? `${PROVIDER_LABELS[key]} ${error}` : `${PROVIDER_LABELS[key]} 수집 실패: ${error}`,
        });
        if (events.length > 50) events.shift();
      }

      return {
        events,
        health: {
          ...state.health,
          [key]: {
            ...prev,
            status: newStatus,
            lastError: error,
            dataUpdatedAt: info?.dataUpdatedAt ?? prev.dataUpdatedAt,
            source: info?.source ?? prev.source,
          },
        },
      };
    }),

  setOffline: (key) =>
    set((state) => {
      const prev = state.health[key];
      if (prev.status === 'offline') return state;

      const events = [...state.events];
      events.push({
        id: ++eventId,
        timestamp: Date.now(),
        provider: key,
        oldStatus: prev.status,
        newStatus: 'offline',
        message: `${PROVIDER_LABELS[key]} 레이어 꺼짐`,
      });
      if (events.length > 50) events.shift();

      return {
        events,
        health: {
          ...state.health,
          [key]: { ...defaultHealth() },
        },
      };
    }),

  toggleDetail: () => set((s) => ({ detailOpen: !s.detailOpen })),
}));
