import { useEffect, useState } from 'react';
import { PUBLIC_DATA } from '@/publicMode';
import { dateLocale, LANGS, setLang, gap, t, useLang, type Lang } from '@/i18n/publicI18n';

/** 화면 언어 고르기 — 첫 화면과 같은 저장값(gv.lang)을 쓴다 */
export function LanguageSelect() {
  const lang = useLang();
  return (
    <label className="flex items-center gap-2">
      <span className="text-[11.5px] font-medium text-zinc-400 shrink-0">{t('언어')} · Language</span>
      <select
        value={lang}
        onChange={(e) => setLang(e.target.value as Lang)}
        className="flex-1 min-w-0 h-8 rounded-lg bg-zinc-900 border border-white/15 px-2 text-[12.5px] text-zinc-100 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
      >
        {LANGS.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select>
    </label>
  );
}

/** 공개판 '이 사이트에 대해' (2026-12-18) — 무엇을 보여 주는지, 카메라·지도 출처, 이용 안내 */
type Meta = { updatedAt?: number; total?: number; sources?: Record<string, number> };
export default function PublicAbout() {
  useLang();
  const [meta, setMeta] = useState<Meta | null>(null);
  useEffect(() => {
    fetch(`${PUBLIC_DATA}meta.json`).then((r) => (r.ok ? r.json() : null)).then(setMeta).catch(() => setMeta(null));
  }, []);
  const when = meta?.updatedAt ? new Date(meta.updatedAt).toLocaleString(dateLocale(), { dateStyle: 'medium', timeStyle: 'short' }) : null;
  return (
    <div className="space-y-3 text-[12.5px] leading-relaxed text-zinc-300">
      <LanguageSelect />
      <p>
        {t('세계 여러 나라의 정부·도로청, 관광 웹캠, 유튜브 라이브 방송이 누구나 볼 수 있게 공개한 카메라를 지구본 위에 모았습니다.')}
        {gap()}{t('지도에서 점을 누르거나 목록에서 이름을 누르면 바로 보입니다.')}
      </p>
      {meta?.total ? (
        <p className="text-zinc-400">
          {t('카메라 {n}대', { n: meta.total.toLocaleString() })}{when ? ` · ${t('목록 갱신 {w}', { w: when })}` : ''} ({t('몇 시간마다 새로 받습니다')})
        </p>
      ) : null}
      <div>
        <h4 className="text-[11.5px] font-medium text-zinc-400 mb-1">{t('보는 방법')}</h4>
        <ul className="list-disc pl-4 space-y-0.5 text-zinc-400">
          <li>{t('지구본을 한 지역 가까이 확대하면 그 지역 카메라가 더 나타납니다.')}</li>
          <li>{t("'실시간'은 영상, '정지화면'은 몇십 초마다 바뀌는 사진, 'Windy'는 하루 타임랩스입니다.")}</li>
          <li>{t('일부 카메라는 원본 사이트에서만 재생됩니다 — 창의 [원본 사이트] 링크로 엽니다.')}</li>
        </ul>
      </div>
      <div>
        <h4 className="text-[11.5px] font-medium text-zinc-400 mb-1">{t('출처')}</h4>
        <p className="text-zinc-400">
          {t('각국 도로·교통 기관 공개 카메라(미국 각 주 511·Caltrans, 영국 TfL, 서울 UTIC, 일본 국토교통성 등), Windy Webcams, YouTube 라이브, EarthCam·SkylineWebcams 공개 페이지.')}
          {gap()}{t('지도')}: Esri World Imagery, © OpenStreetMap contributors, © CARTO. {t('3D 엔진')}: CesiumJS.
        </p>
      </div>
      <p className="text-[11px] text-zinc-500">
        {t('영상·사진의 권리는 각 제공처에 있으며, 이 사이트는 공개된 주소를 연결해 보여 줄 뿐 저장하지 않습니다.')}
        {gap()}{t('보안 설정이 안 된 개인 카메라는 싣지 않습니다. 카메라가 멈추거나 위치가 다를 수 있습니다.')}
      </p>
    </div>
  );
}
