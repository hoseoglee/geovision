import { create } from 'zustand';

/** 위성사진 전후 비교 창의 대상 — 사건 카드·상세 패널·도구 메뉴 어디서 열어도 같은 창 하나를 쓴다 */
export interface SatCompareTarget {
  lat: number;
  lng: number;
  /** 창 제목에 쓸 장소/사건 이름 */
  label: string;
  /** 사건 시각(ms). 없으면 "오늘 기준 N일 전" 으로 비교 */
  eventTime?: number;
  /** 사건 종류 — 보여줄 범위(km) 기본값을 정하는 데만 쓴다 */
  kind?: string;
  km?: number;
}

interface SatCompareState {
  target: SatCompareTarget | null;
  /** 닫을 때 포커스를 돌려줄 요소(연 버튼) */
  returnFocus: HTMLElement | null;
  open: (target: SatCompareTarget, from?: HTMLElement | null) => void;
  close: () => void;
}

export const useSatCompareStore = create<SatCompareState>((set, get) => ({
  target: null,
  returnFocus: null,
  open: (target, from) => set({ target, returnFocus: from ?? (document.activeElement as HTMLElement | null) }),
  close: () => {
    const el = get().returnFocus;
    set({ target: null, returnFocus: null });
    if (el && el.isConnected) requestAnimationFrame(() => el.focus({ preventScroll: true }));
  },
}));

/** 사건 종류별 보여줄 범위(한 변 km) — 국지 사건은 좁게, 해협·재난은 넓게 */
export function kmForKind(kind?: string): number {
  switch (kind) {
    case 'conflict': case 'airraid': case 'grid': return 20;
    case 'quake': case 'earthquake': case 'tsunami': return 40;
    case 'chokepoint': case 'chokepointFlow': case 'disaster': case 'gdacs': return 60;
    default: return 30;
  }
}

/** 위성사진 비교가 의미 있는 사건 종류 — 땅 위 한 지점에서 눈에 보이는 변화가 생길 수 있는 것만 */
export const SAT_COMPARE_KINDS = new Set([
  'quake', 'earthquake', 'disaster', 'gdacs', 'conflict', 'chokepoint', 'chokepointFlow', 'tsunami', 'airraid', 'grid',
  'military_base', 'nuclear_plant', 'port', 'refinery', 'desalination',
]);
