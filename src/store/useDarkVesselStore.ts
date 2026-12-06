import { create } from 'zustand';
import { computeDarkGaps, type DarkGapEvent } from '@/darkvessel/DarkVesselDetector';
import { checkShipGates, CHOKEPOINT_GATES } from '@/darkvessel/ChokepointGateManager';

export type { DarkGapEvent };

export interface PassageEvent {
  id: string;
  chokepointName: string;
  mmsi: string;
  shipName: string;
  shipType: string;
  timestamp: number;
  direction: 'inbound' | 'outbound';
  lat: number;
  lng: number;
}

interface ShipTrack {
  name: string;
  type: string;
  /** 마지막 AIS 수신 시각 — 서버가 준 선박별 t (없으면 수신 시각) */
  lastSeenTime: number;
  /** 이 선박이 마지막으로 feed 응답에 들어 있던 시각 (화면 영역 밖으로 나간 선박 구분용) */
  polledAt: number;
  lat: number;
  lng: number;
}

/** 이보다 오래 feed 응답에 안 나온 선박은 '화면 밖'으로 보고 추적에서 뺀다 (bbox 폴링이라 사라진 ≠ 신호 끊김) */
const TRACK_STALE_MS = 2 * 60 * 1000;

const PASSAGE_LS_KEY = 'geovision-passage-events';
const PASSAGE_MAX_AGE = 7 * 24 * 60 * 60 * 1000; // 7 days
const CHOKEPOINT_COOLDOWN_MS = 4 * 60 * 60 * 1000; // 4 hours per ship per chokepoint

function loadPassageEvents(): PassageEvent[] {
  try {
    const raw = localStorage.getItem(PASSAGE_LS_KEY);
    if (!raw) return [];
    const all: PassageEvent[] = JSON.parse(raw);
    const cutoff = Date.now() - PASSAGE_MAX_AGE;
    return all.filter((e) => e.timestamp >= cutoff);
  } catch { return []; }
}

function savePassageEvents(events: PassageEvent[]): void {
  try {
    localStorage.setItem(PASSAGE_LS_KEY, JSON.stringify(events));
  } catch { /* ignore */ }
}

interface DarkVesselState {
  enabled: boolean;
  analyticsVisible: boolean;
  darkGaps: DarkGapEvent[];
  passageEvents: PassageEvent[];
  // Internal tracking (not exposed to React)
  _shipTracks: Map<string, ShipTrack>;
  _prevZones: Map<string, Set<string>>; // mmsi -> set of gate names ship was inside
  _chokepointCooldowns: Map<string, number>; // `${mmsi}:${gate}` -> last passage timestamp

  toggleEnabled: () => void;
  toggleAnalytics: () => void;
  updateShip: (mmsi: string, name: string, type: string, lat: number, lng: number, heading: number, speed: number, reportTime?: number) => void;
  tick: () => void;
  getPassagesByChokepoint: (chokepointName: string) => PassageEvent[];
  getDailyPassageCounts: (chokepointName: string, days: number) => { date: string; inbound: number; outbound: number }[];
}

export const useDarkVesselStore = create<DarkVesselState>((set, get) => ({
  enabled: true,
  analyticsVisible: false,
  darkGaps: [],
  passageEvents: loadPassageEvents(),
  _shipTracks: new Map(),
  _prevZones: new Map(),
  _chokepointCooldowns: new Map(),

  toggleEnabled: () => set((s) => ({ enabled: !s.enabled })),
  toggleAnalytics: () => set((s) => ({ analyticsVisible: !s.analyticsVisible })),

  updateShip: (mmsi, name, type, lat, lng, heading, speed, reportTime) => {
    const state = get();
    if (!state.enabled) return;

    // Update track — 신호 끊김 판단은 서버가 준 실제 AIS 수신 시각(t)으로 한다.
    // 예전엔 '브라우저가 마지막으로 본 시각'이라 화면 밖으로 나간 선박도 30분 뒤 'DARK'로 잘못 표시됐다.
    const now = Date.now();
    state._shipTracks.set(mmsi, { name, type, lastSeenTime: reportTime ?? now, polledAt: now, lat, lng });

    // Chokepoint passage detection
    if (speed < 1) return; // stationary ships don't count
    const gates = checkShipGates(lat, lng, heading);
    const prevZones = state._prevZones.get(mmsi) ?? new Set<string>();
    const newZones = new Set(gates.map((g) => g.gateName));

    const newPassages: PassageEvent[] = [];
    for (const candidate of gates) {
      if (!prevZones.has(candidate.gateName)) {
        // Ship just entered this zone
        const cooldownKey = `${mmsi}:${candidate.gateName}`;
        const lastPassage = state._chokepointCooldowns.get(cooldownKey) ?? 0;
        if (Date.now() - lastPassage < CHOKEPOINT_COOLDOWN_MS) continue;

        state._chokepointCooldowns.set(cooldownKey, Date.now());
        newPassages.push({
          id: `${mmsi}-${candidate.gateName}-${Date.now()}`,
          chokepointName: candidate.gateName,
          mmsi,
          shipName: name,
          shipType: type,
          timestamp: Date.now(),
          direction: candidate.direction,
          lat,
          lng,
        });
      }
    }

    state._prevZones.set(mmsi, newZones);

    if (newPassages.length > 0) {
      const updated = [...get().passageEvents, ...newPassages].slice(-500);
      savePassageEvents(updated);
      set({ passageEvents: updated });
    }
  },

  tick: () => {
    const state = get();
    if (!state.enabled) return;
    const cutoff = Date.now() - TRACK_STALE_MS;
    for (const [mmsi, tr] of state._shipTracks) {
      if (tr.polledAt < cutoff) state._shipTracks.delete(mmsi);
    }
    const darkGaps = computeDarkGaps(state._shipTracks);
    set({ darkGaps });
  },

  getPassagesByChokepoint: (chokepointName) => {
    return get().passageEvents.filter((e) => e.chokepointName === chokepointName);
  },

  getDailyPassageCounts: (chokepointName, days = 7) => {
    const events = get().passageEvents.filter((e) => e.chokepointName === chokepointName);
    const result: { date: string; inbound: number; outbound: number }[] = [];
    const now = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().slice(0, 10);
      const dayEvents = events.filter((e) => new Date(e.timestamp).toISOString().slice(0, 10) === dateStr);
      result.push({
        date: dateStr,
        inbound: dayEvents.filter((e) => e.direction === 'inbound').length,
        outbound: dayEvents.filter((e) => e.direction === 'outbound').length,
      });
    }
    return result;
  },
}));

// Auto-tick every 60 seconds + sync to CorrelationEngine
if (typeof window !== 'undefined') {
  setInterval(() => {
    useDarkVesselStore.getState().tick();
    // Sync detected dark vessels to CorrelationEngine as 'dark_vessels' layer
    import('@/store/useCorrelationStore').then(({ useCorrelationStore }) => {
      const engine = useCorrelationStore.getState().engine;
      if (!engine) return;
      const { darkGaps } = useDarkVesselStore.getState();
      if (!darkGaps.length) return;
      engine.updateLayer(
        'dark_vessels',
        darkGaps.map((gap) => ({
          id: gap.id,
          layer: 'dark_vessels',
          lat: gap.lastKnownLat,
          lng: gap.lastKnownLng,
          data: {
            mmsi: gap.mmsi,
            shipName: gap.shipName,
            shipType: gap.shipType,
            gapDurationMs: gap.gapDurationMs,
            isOngoing: gap.isOngoing,
          },
        }))
      );
    }).catch(() => {/* engine may not be initialized yet */});
  }, 60000);
}

// Export gate names for UI
export { CHOKEPOINT_GATES };
