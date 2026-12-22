import { closeSideCard } from '@/components/intel/SideCard';
import { useAppStore } from '@/store/useAppStore';

export const PLACE_SEARCH = 'gv:place-search';
/** 카메라 목록에서 못 찾은 말을 장소 검색으로 넘긴다 — 검색 창을 열고 바로 찾는다(SearchRoutePanel 이 받는다) */
export function openPlaceSearch(q: string) {
  if (window.matchMedia('(max-width: 767px)').matches) closeSideCard();
  useAppStore.getState().setSearchRouteOpen(true);
  window.dispatchEvent(new CustomEvent(PLACE_SEARCH, { detail: q }));
}
