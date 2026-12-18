import { Anchor, Car, Check, CircleEllipsis, Landmark, Mountain, PawPrint, Video } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { CCTV_KINDS, CCTV_KIND_COLOR, type CctvKind } from '@/providers/CCTVProvider';
import { t, useLang } from '@/i18n/publicI18n';

const ICON: Record<CctvKind, LucideIcon> = {
  landmark: Landmark, traffic: Car, port: Anchor, scenic: Mountain, animal: PawPrint, webcam: CircleEllipsis,
};

/**
 * 지도 위 CCTV 종류 토글 (2026-12-18 사용자 요청: "도로교통·항만·관광명소 등 메인화면에서 토글버튼으로 필터").
 * 예전엔 왼쪽 메뉴 안(폰은 서랍을 열어야)에만 있었다. 같은 상태(cctvKinds)를 써서 메뉴·근처 목록과 늘 같다.
 * - 전체가 켜진 상태에서 하나를 누르면 그 종류'만' 본다(필터로 쓰는 사람의 기대). 그다음부터는 하나씩 더하고 뺀다.
 * - 마지막 하나를 끄면 지도가 비므로 '전체'로 돌아간다. CCTV 가 꺼져 있으면 누른 종류만 켜고 CCTV 도 켠다.
 */
export default function CctvKindBar({ className = '' }: { className?: string }) {
  useLang();
  const cctvOn = useAppStore((s) => s.activeOverlays.includes('cctv'));
  const kinds = useAppStore((s) => s.cctvKinds);
  const toggle = useAppStore((s) => s.toggleCctvKind);
  const only = useAppStore((s) => s.onlyCctvKind);
  const all = useAppStore((s) => s.allCctvKinds);
  const allOn = cctvOn && kinds.length >= CCTV_KINDS.length;
  const press = (k: CctvKind) => {
    if (!cctvOn || allOn) return only(k);
    if (kinds.length === 1 && kinds[0] === k) return all();
    toggle(k);
  };
  const chip = 'shrink-0 inline-flex items-center gap-1 h-9 px-3 md:h-8 md:px-2.5 rounded-full border text-[12.5px] whitespace-nowrap transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300';
  const on = 'bg-zinc-100 text-zinc-900 border-zinc-100';
  const off = 'bg-zinc-950/85 text-zinc-300 border-white/15 hover:bg-zinc-800';
  return (
    <div
      role="group"
      aria-label={t('CCTV 종류 필터')}
      title={t('하나를 누르면 그 종류만 보입니다. 더 누르면 함께 보입니다')}
      className={`flex items-center gap-1.5 overflow-x-auto max-md:[mask-image:linear-gradient(to_right,black_85%,transparent)] max-md:pr-6 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden p-1 rounded-full bg-zinc-950/60 backdrop-blur-md border border-white/10 shadow-lg ${className}`}
    >
      <button type="button" aria-pressed={allOn} onClick={all}
        title={t('모든 종류의 CCTV 보기')}
        className={`${chip} ${allOn ? on : off}`}>
        {allOn ? <Check size={13} aria-hidden="true" /> : <Video size={13} aria-hidden="true" />}
        {t('전체')}
      </button>
      {CCTV_KINDS.map((k) => {
        const isOn = cctvOn && !allOn && kinds.includes(k.id);
        const Icon = ICON[k.id];
        return (
          <button key={k.id} type="button" aria-pressed={isOn} onClick={() => press(k.id)}
            title={`${t(k.label)} — ${t(k.hint)}`}
            aria-label={t(isOn ? '{k} CCTV 끄기 — {h}' : '{k} CCTV 켜기 — {h}', { k: t(k.label), h: t(k.hint) })}
            className={`${chip} ${isOn ? on : off}`}>
            {isOn ? <Check size={13} aria-hidden="true" /> : <Icon size={13} aria-hidden="true" />}
            {/* 지도 점과 같은 색 — 어떤 점이 이 종류인지 바로 잇는다 */}
            <span className="w-2 h-2 rounded-full border border-black/60 shrink-0" style={{ background: CCTV_KIND_COLOR[k.id] }} aria-hidden="true" />
            {t(k.label)}
          </button>
        );
      })}
    </div>
  );
}
