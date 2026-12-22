import { Moon, Sun, Sunset } from 'lucide-react';
import { sunState } from '@/lib/sun';
import { t, useLang } from '@/i18n/publicI18n';

const LOOK = { day: [Sun, '지금 낮', 'text-amber-200'], twilight: [Sunset, '해 뜨거나 질 무렵', 'text-orange-300'], night: [Moon, '지금 밤', 'text-sky-200'] } as const;

/** 카메라가 있는 곳의 낮·밤 */
export default function SunBadge({ lat, lng }: { lat: number; lng: number }) {
  useLang();
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const [Icon, label, color] = LOOK[sunState(lat, lng)];
  return <span title={t('현지 해 높이로 계산합니다. 사진이 조금 늦게 바뀌는 카메라는 다르게 보일 수 있습니다.')} className="inline-flex shrink-0 items-center gap-1 text-[11px] text-zinc-400 whitespace-nowrap"><Icon size={12} aria-hidden="true" className={color} />{t(label)}</span>;
}
