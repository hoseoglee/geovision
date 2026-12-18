import { useEffect, useState, useSyncExternalStore } from 'react';
import { LayoutGrid, Play, Star } from 'lucide-react';
import { MenuCardItem } from './SideCard';
import { cleanName } from './common';
import {
  MULTI_MAX, getAllCCTVs, loadNearbyCams, resolvePublicCam, setMultiCCTVs, subscribeAllCCTVs, toExtraCCTV, type CCTVData,
} from '@/providers/CCTVProvider';
import { fillFromCams, getFavSync, getFavVer, getFavs, removeFav, subscribeFavs, type FavCam } from '@/providers/favorites';
import { flyTo } from '@/store/useIntelStore';
import { useAppStore } from '@/store/useAppStore';
import { PUBLIC } from '@/publicMode';
import { t, useLang } from '@/i18n/publicI18n';
import { ensureCamNames, useCamNames } from '@/i18n/camNames';
import { countryKo } from '@/utils/country';

/** 즐겨찾기 한 줄 → 재생할 카메라. 지도에 받아 둔 것 → 그 지역 자료에서 새로 찾기 → 넣을 때 저장해 둔 정보 순 */
async function camOf(f: FavCam): Promise<CCTVData | null> {
  const found = () => getAllCCTVs().find((c) => c.id === f.id) ?? null;
  const now = found();
  if (now) return now;
  if (Number.isFinite(f.lat) && Number.isFinite(f.lng)) {
    if (PUBLIC) {
      const r = await resolvePublicCam(f.id, f.lat, f.lng);
      if (r) return toExtraCCTV(r);
    } else {
      // 재생 주소가 바뀌는 카메라(국내 도로 등)가 있어 새로 받아 본다
      await loadNearbyCams(f.lat, f.lng, 5).catch(() => {});
      const c = found();
      if (c) return c;
    }
  }
  return f.cam ?? null;
}

const useFavs = () => {
  useSyncExternalStore(subscribeFavs, getFavVer);
  return getFavs();
};

/**
 * 즐겨찾기 (2026-12-18 사용자 요청: 개인별 즐겨찾기) — 왼쪽 메뉴 한 줄 → 카드.
 * 카메라 영상 창의 별을 누르면 여기에 모이고, 로그인한 계정에 저장돼 다른 기기에서도 같은 목록이 보인다.
 */
export function FavoritesLauncher() {
  useLang();
  const favs = useFavs();
  const sync = getFavSync();
  return (
    <MenuCardItem
      id="favorites"
      title={t('즐겨찾기')}
      badge={<span className="text-yellow-300">{t('{n}대', { n: favs.length })}</span>}
      line={favs.length ? t('별표한 카메라 — 누르면 바로 재생') : t('카메라 이름 옆 별을 누르면 여기에 모입니다')}
    >
      <FavoritesList favs={favs} sync={sync} />
    </MenuCardItem>
  );
}

function FavoritesList({ favs, sync }: { favs: FavCam[]; sync: ReturnType<typeof getFavSync> }) {
  useCamNames();
  const setMapFocus = useAppStore((s) => s.setMapFocus);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  // 예전에 이 기기에만 저장했던 것(id 만)은 지도에 그 카메라가 들어오면 이름·위치를 채운다
  const all = useSyncExternalStore(subscribeAllCCTVs, getAllCCTVs);
  useEffect(() => { fillFromCams(all); }, [all]);
  useEffect(() => { ensureCamNames(favs); }, [favs]);

  const play = async (f: FavCam) => {
    setBusy(f.id); setMsg('');
    const c = await camOf(f);
    setBusy(null);
    if (!c) { setMsg(t('이 카메라를 지금은 찾을 수 없습니다. 목록에서 빠졌을 수 있습니다.')); return; }
    flyTo({ lat: c.lat, lng: c.lng, altKm: 4 });
    setMapFocus({ id: `cctv:${c.id}`, lat: c.lat, lng: c.lng, label: cleanName(c) });
    setMultiCCTVs([c]);
  };
  const playAll = async () => {
    setBusy('*'); setMsg('');
    const cams = (await Promise.all(favs.slice(0, MULTI_MAX).map(camOf))).filter((c): c is CCTVData => !!c);
    setBusy(null);
    if (cams.length) setMultiCCTVs(cams);
    else setMsg(t('이 카메라를 지금은 찾을 수 없습니다. 목록에서 빠졌을 수 있습니다.'));
  };

  const syncLine = sync === 'account'
    ? (PUBLIC ? t('내 계정에 저장됩니다 — 다른 기기에서 로그인해도 같은 목록이 보입니다.') : t('서버에 저장됩니다 — 다른 기기에서도 같은 목록이 보입니다.'))
    : sync === 'loading' ? t('저장된 목록을 불러오는 중입니다…')
      : t('지금은 서버에 연결되지 않아 이 기기에만 저장합니다. 연결되면 자동으로 올립니다.');

  if (!favs.length) {
    return (
      <div className="py-3 space-y-2 text-[12.5px] text-zinc-300 leading-relaxed [word-break:keep-all]">
        <p>{t('아직 즐겨찾기한 카메라가 없습니다.')}</p>
        <p className="flex items-start gap-1.5 text-zinc-400">
          <Star size={14} className="mt-0.5 shrink-0 text-yellow-400" aria-hidden="true" />
          <span>{t('카메라를 재생한 뒤 이름 옆의 별을 누르면 여기에 모입니다.')}</span>
        </p>
        <p className="text-[11.5px] text-zinc-500">{syncLine}</p>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      <p className="text-[11.5px] text-zinc-400 leading-snug [word-break:keep-all]">{syncLine}</p>
      {favs.length > 1 && (
        <button type="button" onClick={playAll} disabled={busy !== null}
          className="w-full flex items-center justify-center gap-1.5 h-9 rounded-lg border border-white/15 bg-white/[0.06] text-[12.5px] text-zinc-100 hover:bg-white/[0.12] disabled:opacity-60 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
          <LayoutGrid size={14} aria-hidden="true" />
          {busy === '*' ? t('불러오는 중…') : t('모두 함께 보기 ({n}대)', { n: Math.min(favs.length, MULTI_MAX) })}
        </button>
      )}
      {msg && <p role="status" className="text-[12px] text-amber-300">{msg}</p>}
      <ul className="divide-y divide-white/5">
        {favs.map((f) => {
          const known = Number.isFinite(f.lat);
          const label = known ? cleanName({ ...(f.cam ?? {}), name: f.name, city: f.city } as CCTVData) : f.id;
          const where = [f.city, f.country ? countryKo(f.country) : ''].filter(Boolean).join(' · ');
          return (
            <li key={f.id} className="flex items-center gap-1">
              <button type="button" onClick={() => play(f)} disabled={!known || busy !== null}
                aria-label={t('{name} 재생', { name: label })}
                className="flex-1 min-w-0 flex items-center gap-2 py-2 pr-1 text-left rounded-md hover:bg-white/[0.06] disabled:opacity-60 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
                <Play size={13} aria-hidden="true" className="shrink-0 ml-1 text-emerald-300" />
                <span className="min-w-0 flex flex-col leading-tight">
                  <span className="truncate text-[12.5px] text-zinc-100">{label}</span>
                  <span className="truncate text-[11px] text-zinc-500">
                    {busy === f.id ? t('불러오는 중…') : known ? where : t('위치 정보를 찾는 중입니다')}
                  </span>
                </span>
              </button>
              <button type="button" onClick={() => removeFav(f.id)}
                aria-label={t('{name} 즐겨찾기에서 빼기', { name: label })} title={t('즐겨찾기에서 빼기')}
                className="w-10 h-10 shrink-0 flex items-center justify-center rounded-md text-yellow-400 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
                <Star size={15} fill="currentColor" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
