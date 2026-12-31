import { create } from 'zustand';
import { useRadioStore } from './useRadioStore';
import { PUBLIC, PUBLIC_DATA } from '@/publicMode';

/** 뉴스 TV 채널 — server/newstv.mjs 가 만드는 짧은 키 그대로 */
export interface NewsTvChannel {
  id: string;
  n: string; // 이름
  cc: string; // 나라 코드
  lat: number | null;
  lng: number | null;
  u: string; // HLS 주소(유튜브면 빈 값)
  yt?: string; // 유튜브 생방송 영상 ID
  ext?: string; // 다른 사이트 안 재생을 막은 방송 — 이 주소를 새 창으로 연다
  px: 0 | 1; // 1 = 우리 서버를 거쳐 재생
  q: string; // 화질(예: 720p)
  lb: string; // 'Not 24/7', 'Geo-blocked' 등
  hp: string;
  logo: string;
  major: 0 | 1; // 주요 뉴스 채널
}

interface NewsTvState {
  channels: NewsTvChannel[];
  loaded: 'none' | 'loading' | 'ok' | 'error';
  updatedAt: number;
  current: NewsTvChannel | null;
  load: () => Promise<void>;
  select: (c: NewsTvChannel | null) => void;
}

export const newsTvPlayUrl = (c: NewsTvChannel) =>
  c.px ? `${import.meta.env.BASE_URL}api/newstv/stream?id=${encodeURIComponent(c.id)}` : c.u;

export const useNewsTvStore = create<NewsTvState>((set, get) => ({
  channels: [],
  loaded: 'none',
  updatedAt: 0,
  current: null,
  load: async () => {
    if (get().loaded === 'loading' || get().loaded === 'ok') return;
    set({ loaded: 'loading' });
    try {
      // 공개판(2026-12-18): 정적 목록 — 서버 중계가 필요한 채널은 빠져 있다
      const r = await fetch(PUBLIC ? `${PUBLIC_DATA}newstv.json` : `${import.meta.env.BASE_URL}api/newstv/channels`);
      if (!r.ok) throw new Error(String(r.status));
      const j = await r.json() as { updatedAt: number; channels: NewsTvChannel[] };
      set({ channels: (j.channels || []).filter((c) => !PUBLIC || !c.px), updatedAt: j.updatedAt || 0, loaded: 'ok' });
    } catch { set({ loaded: 'error' }); }
  },
  // 한 번에 한 소리만 — 뉴스를 틀면 라디오는 멈춘다
  select: (c) => {
    if (c && useRadioStore.getState().current) useRadioStore.getState().select(null);
    set({ current: c });
  },
}));

// 라디오를 틀면 뉴스 영상은 닫는다
useRadioStore.subscribe((s, prev) => {
  if (s.current && s.current !== prev.current && useNewsTvStore.getState().current) useNewsTvStore.setState({ current: null });
});
