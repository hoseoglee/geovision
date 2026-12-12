import { create } from 'zustand';
import { useAppStore } from './useAppStore';

// 서버 계약: /private/.../intel/API_CONTRACT.md — api/events/top, api/region, api/ask, api/history/events
export type EventKind = 'quake' | 'disaster' | 'outage' | 'gpsjam' | 'news' | 'emergency'
  | 'chokepoint' | 'conflict' | 'airspace' | 'grid' | 'outbreak' | 'food' | 'bgp' | 'tsunami' | 'airraid' | 'fx'
  | 'kralert' | 'krwarn' | 'krquake';
export type Severity = 'critical' | 'warning' | 'info';

export interface IntelEvent {
  id: string;
  kind: EventKind;
  title: string;
  /** 무슨 일인지 한 줄 (보도 급증: "러시아·군 — 교전·공격 관련 보도") */
  topic?: string;
  /** topic 이 AI 한 줄이 아니라 유형·행위자로 만든 임시 문구 */
  topicAuto?: boolean;
  summary?: string;
  lat: number;
  lng: number;
  time: number;
  score: number;
  severity: Severity;
  sources: { name: string; url: string }[];
  confirmedBy: { kind: string; title: string }[];
  layers: string[];
  firstSeen?: number;
  /** 상태형 사건(진행 중) — time 은 시작/자료 시각이라 오래돼도 지금 유효 */
  ongoing?: boolean;
}

export interface IntelAlert {
  id: string;
  event: IntelEvent;
  receivedAt: number;
  acknowledged: boolean;
}

export const API = (path: string) => `${import.meta.env.BASE_URL}api/${path}`;

/** 사건 종류별로 적당한 카메라 높이(km) — 지진은 좁게, 인터넷 차단은 나라 단위로 넓게 */
export const ALT_BY_KIND: Record<EventKind, number> = {
  quake: 800,
  disaster: 1500,
  outage: 2500,
  gpsjam: 1200,
  news: 1500,
  emergency: 400,
  chokepoint: 600,
  conflict: 900,
  airspace: 2500,
  grid: 2500,
  outbreak: 3000,
  food: 3000,
  bgp: 3000,
  tsunami: 3000,
  airraid: 1500,
  fx: 4000,
  kralert: 250,
  krwarn: 700,
  krquake: 600,
};

type FlyTarget = { lat: number; lng: number; altKm?: number };

/**
 * 카메라 이동 + 관련 레이어 켜기.
 * F1 이 useAppStore 에 flyToAndShow 를 추가하면 그것을 쓰고, 아직 없으면 기존 API 로 대체한다.
 */
export function flyTo(target: FlyTarget, layers: string[] = []) {
  const app = useAppStore.getState() as ReturnType<typeof useAppStore.getState> & {
    flyToAndShow?: (t: FlyTarget, l?: string[]) => void;
  };
  if (typeof app.flyToAndShow === 'function') {
    app.flyToAndShow(target, layers);
    return;
  }
  app.setCameraTarget({
    longitude: target.lng,
    latitude: target.lat,
    height: (target.altKm ?? 1500) * 1000,
  });
  const active = useAppStore.getState().activeLayers;
  for (const l of layers) {
    if (!active.includes(l)) useAppStore.getState().toggleLayer(l);
  }
}

/** 사건으로 이동하고 그 지점의 지역 요약을 연다 */
export function focusEvent(ev: IntelEvent) {
  flyTo({ lat: ev.lat, lng: ev.lng, altKm: ALT_BY_KIND[ev.kind] ?? 1500 }, ev.layers);
  useAppStore.getState().setAreaBriefingTarget({ lat: ev.lat, lng: ev.lng });
  useAppStore.getState().setMapFocus({ id: ev.id, lat: ev.lat, lng: ev.lng, label: ev.title });
  useIntelStore.getState().setSelectedEventId(ev.id);
}
/** 지역 브리핑 안에서 근처 사건을 눌렀을 때 — 지도만 그곳으로 옮겨 짚고, 브리핑은 원래 지역에 둔다 */
export function showEventOnMap(ev: IntelEvent) {
  flyTo({ lat: ev.lat, lng: ev.lng, altKm: Math.min(ALT_BY_KIND[ev.kind] ?? 1500, 600) }, ev.layers);
  useAppStore.getState().setMapFocus({ id: ev.id, lat: ev.lat, lng: ev.lng, label: ev.title });
  useIntelStore.getState().setSelectedEventId(ev.id);
}

const SEEN_KEY = 'geovision-intel-seen';
function loadSeen(): string[] {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '[]'); } catch { return []; }
}

interface IntelState {
  events: IntelEvent[];
  /** 우리나라 최근 24시간(재난문자·기상특보·국내 지진) — 세계 순위와 별도 */
  domestic: IntelEvent[];
  updatedAt: number | null;
  lastCheckedAt: number | null;
  loading: boolean;
  error: string | null;
  selectedEventId: string | null;

  alerts: IntelAlert[];
  seenIds: string[];
  /** 첫 로딩에서는 알림을 띄우지 않는다(이미 있던 사건을 "새 사건"으로 오인하지 않게) */
  primed: boolean;

  historyOpen: boolean;
  /** 장식·실험 기능(스캔라인, FPS, 정보전 감지 등) 표시 여부 — 기본 끔 */
  scanLine: boolean;
  extrasVisible: boolean;
  labVisible: boolean;
  mobileSheetOpen: boolean;
  /** 폰(<768px)에서 왼쪽 메뉴(레이어·범례·도구)를 서랍으로 연 상태 */
  mobilePanelOpen: boolean;

  fetchTop: () => Promise<void>;
  setSelectedEventId: (id: string | null) => void;
  acknowledgeAlert: (id: string) => void;
  acknowledgeAll: () => void;
  setHistoryOpen: (v: boolean) => void;
  toggleScanLine: () => void;
  toggleExtras: () => void;
  toggleLab: () => void;
  setMobileSheetOpen: (v: boolean) => void;
  setMobilePanelOpen: (v: boolean) => void;
}

export const useIntelStore = create<IntelState>((set, get) => ({
  events: [],
  domestic: [],
  updatedAt: null,
  lastCheckedAt: null,
  loading: false,
  error: null,
  selectedEventId: null,
  alerts: [],
  seenIds: loadSeen(),
  primed: false,
  historyOpen: false,
  scanLine: false,
  extrasVisible: false,
  labVisible: false,
  mobileSheetOpen: false,
  mobilePanelOpen: false,

  fetchTop: async () => {
    if (get().loading) return;
    set({ loading: true });
    try {
      const res = await fetch(API('events/top?limit=10'));
      if (!res.ok) throw new Error(`서버 응답 ${res.status}`);
      const body = await res.json();
      const items: IntelEvent[] = (body.items || []).map((e: IntelEvent) => ({
        ...e,
        sources: e.sources || [],
        confirmedBy: e.confirmedBy || [],
        layers: e.layers || [],
      }));
      const domestic: IntelEvent[] = (body.domestic || []).map((e: IntelEvent) => ({
        ...e, sources: e.sources || [], confirmedBy: e.confirmedBy || [], layers: e.layers || [],
      }));
      set({ domestic });
      const { seenIds, primed, alerts } = get();
      const seen = new Set(seenIds);
      // 같은 사건이 id 만 바뀌어 다시 올 수 있어 종류+제목으로도 중복을 거른다
      const known = new Set(alerts.map((a) => `${a.event.kind}|${a.event.title}`));
      const fresh = items.filter(
        (e) => (e.severity === 'critical' || e.severity === 'warning') && !seen.has(e.id)
          && !known.has(`${e.kind}|${e.title}`),
      );
      const newAlerts: IntelAlert[] = primed
        ? fresh.map((e) => ({ id: e.id, event: e, receivedAt: Date.now(), acknowledged: false }))
        : [];
      // 첫 로딩의 critical/warning 도 목록(알림 센터)에는 넣되 확인된 상태로 둔다
      const baseline: IntelAlert[] = primed
        ? []
        : fresh.map((e) => ({ id: e.id, event: e, receivedAt: Date.now(), acknowledged: true }));
      const nextSeen = Array.from(new Set([...seenIds, ...items.map((e) => e.id)])).slice(-500);
      try { localStorage.setItem(SEEN_KEY, JSON.stringify(nextSeen)); } catch { /* ignore */ }
      set({
        events: items,
        updatedAt: body.updatedAt ?? Date.now(),
        lastCheckedAt: Date.now(),
        error: null,
        loading: false,
        primed: true,
        seenIds: nextSeen,
        alerts: [...newAlerts, ...baseline, ...alerts].slice(0, 50),
      });
    } catch (e) {
      set({
        loading: false,
        lastCheckedAt: Date.now(),
        error: e instanceof Error ? e.message : '불러오지 못했습니다',
      });
    }
  },
  setSelectedEventId: (id) => set({ selectedEventId: id }),
  acknowledgeAlert: (id) =>
    set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, acknowledged: true } : a)) })),
  acknowledgeAll: () => set((s) => ({ alerts: s.alerts.map((a) => ({ ...a, acknowledged: true })) })),
  setHistoryOpen: (v) => set({ historyOpen: v }),
  toggleScanLine: () => set((s) => ({ scanLine: !s.scanLine })),
  toggleExtras: () => set((s) => ({ extrasVisible: !s.extrasVisible })),
  toggleLab: () => set((s) => ({ labVisible: !s.labVisible })),
  setMobileSheetOpen: (v) => set({ mobileSheetOpen: v }),
  setMobilePanelOpen: (v) => set({ mobilePanelOpen: v, ...(v ? { mobileSheetOpen: false } : {}) }),
}));
