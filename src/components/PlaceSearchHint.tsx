import { MapPin } from 'lucide-react';
import { openPlaceSearch } from '@/lib/placeSearch';
import { t } from '@/i18n/publicI18n';

/** 목록에 없는 곳을 찾았을 때 막다른 길이 되지 않게 — 그 장소 주변 카메라 찾기로 잇는다 (2026-12-23) */
export default function PlaceSearchHint({ q }: { q: string }) {
  return (
    <button type="button" onClick={() => openPlaceSearch(q)}
      className="w-full min-h-[44px] flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-white/15 bg-white/[0.06] text-[12.5px] text-zinc-100 hover:bg-white/[0.12] focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
      <MapPin size={14} aria-hidden="true" className="shrink-0 text-amber-200" />
      <span className="min-w-0 break-words">{t("'{q}' 주변 카메라를 지도에서 찾기", { q })}</span>
    </button>
  );
}
