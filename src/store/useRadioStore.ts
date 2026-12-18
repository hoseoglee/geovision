import { create } from 'zustand';
import { PUBLIC, PUBLIC_DATA } from '@/publicMode';
import { regionName } from '@/i18n/publicI18n';

/** 뉴스 라디오 방송국 — server/radio.mjs 가 만드는 짧은 키 그대로 */
export interface RadioStation {
  id: string;
  n: string; // 이름
  cc: string; // 나라 코드
  cn: string; // 나라(영문)
  st: string; // 주·지역
  lang: string;
  lat: number;
  lng: number;
  ap: 0 | 1; // 1 = 좌표가 없어 나라 중심 근처에 둔 대략 위치
  u: string; // 스트림 주소
  hls: 0 | 1;
  px: 0 | 1; // 1 = 우리 서버를 거쳐 재생(http 전용·CORS 막힌 HLS)
  hp: string;
  fav: string;
  br: number;
  codec: string;
  v: number;
  cast: 0 | 1; // 주요 공영·뉴스 방송
}

export type RadioStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

interface RadioState {
  stations: RadioStation[];
  loaded: 'none' | 'loading' | 'ok' | 'error';
  updatedAt: number;
  current: RadioStation | null;
  status: RadioStatus;
  /** 카드를 접어 한 줄로만 */
  minimized: boolean;
  load: () => Promise<void>;
  select: (s: RadioStation | null) => void;
  setStatus: (s: RadioStatus) => void;
  setMinimized: (v: boolean) => void;
}

export const radioPlayUrl = (s: RadioStation) =>
  s.px ? `${import.meta.env.BASE_URL}api/radio/stream?id=${encodeURIComponent(s.id)}` : s.u;

let regionKo: Intl.DisplayNames | null = null;
/** 나라 이름을 한국어로(공개판은 고른 화면 언어로) — 코드가 이상하면 원래 영문 이름 */
export function countryKo(s: Pick<RadioStation, 'cc' | 'cn'>): string {
  if (PUBLIC) return regionName(s.cc) || s.cn || s.cc || '—';
  try {
    regionKo ??= new Intl.DisplayNames(['ko'], { type: 'region' });
    return (s.cc && regionKo.of(s.cc)) || s.cn || '나라 정보 없음';
  } catch { return s.cn || '나라 정보 없음'; }
}

export const useRadioStore = create<RadioState>((set, get) => ({
  stations: [],
  loaded: 'none',
  updatedAt: 0,
  current: null,
  status: 'idle',
  minimized: false,
  load: async () => {
    if (get().loaded === 'loading' || get().loaded === 'ok') return;
    set({ loaded: 'loading' });
    try {
      // 공개판(2026-12-18): 서버가 없어 max 가 내보낸 정적 목록(바로 재생되는 방송만)을 읽는다
      const r = await fetch(PUBLIC ? `${PUBLIC_DATA}radio.json` : `${import.meta.env.BASE_URL}api/radio/stations`);
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json() as { updatedAt: number; stations: RadioStation[] };
      set({ stations: (j.stations || []).filter((x) => !PUBLIC || !x.px), updatedAt: j.updatedAt || 0, loaded: 'ok' });
    } catch { set({ loaded: 'error' }); }
  },
  select: (s) => set({ current: s, status: s ? 'loading' : 'idle', minimized: false }),
  setStatus: (status) => set({ status }),
  setMinimized: (minimized) => set({ minimized }),
}));
