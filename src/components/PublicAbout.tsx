import { useEffect, useState } from 'react';
import { PUBLIC_DATA } from '@/publicMode';

/** 공개판 '이 사이트에 대해' (2026-12-18) — 무엇을 보여 주는지, 카메라·지도 출처, 이용 안내 */
type Meta = { updatedAt?: number; total?: number; sources?: Record<string, number> };
export default function PublicAbout() {
  const [meta, setMeta] = useState<Meta | null>(null);
  useEffect(() => {
    fetch(`${PUBLIC_DATA}meta.json`).then((r) => (r.ok ? r.json() : null)).then(setMeta).catch(() => setMeta(null));
  }, []);
  const when = meta?.updatedAt ? new Date(meta.updatedAt).toLocaleString('ko-KR', { dateStyle: 'medium', timeStyle: 'short' }) : null;
  return (
    <div className="space-y-3 text-[12.5px] leading-relaxed text-zinc-300">
      <p>
        세계 여러 나라의 정부·도로청, 관광 웹캠, 유튜브 라이브 방송이 <b className="text-zinc-100">누구나 볼 수 있게 공개한 카메라</b>를
        지구본 위에 모았습니다. 지도에서 점을 누르거나 목록에서 이름을 누르면 바로 보입니다.
      </p>
      {meta?.total ? (
        <p className="text-zinc-400">
          카메라 {meta.total.toLocaleString()}대{when ? ` · 목록 갱신 ${when}` : ''} (몇 시간마다 새로 받습니다)
        </p>
      ) : null}
      <div>
        <h4 className="text-[11.5px] font-medium text-zinc-400 mb-1">보는 방법</h4>
        <ul className="list-disc pl-4 space-y-0.5 text-zinc-400">
          <li>지구본을 한 지역 가까이 확대하면 그 지역 카메라가 더 나타납니다.</li>
          <li>'실시간'은 영상, '정지화면'은 몇십 초마다 바뀌는 사진, 'Windy'는 하루 타임랩스입니다.</li>
          <li>일부 카메라는 원본 사이트에서만 재생됩니다 — 창의 [원본 사이트] 링크로 엽니다.</li>
        </ul>
      </div>
      <div>
        <h4 className="text-[11.5px] font-medium text-zinc-400 mb-1">출처</h4>
        <p className="text-zinc-400">
          각국 도로·교통 기관 공개 카메라(미국 각 주 511·Caltrans, 영국 TfL, 서울 UTIC, 일본 국토교통성 등),
          Windy Webcams, YouTube 라이브, EarthCam·SkylineWebcams 공개 페이지.
          지도: Esri World Imagery, © OpenStreetMap contributors, © CARTO. 3D 엔진: CesiumJS.
        </p>
      </div>
      <p className="text-[11px] text-zinc-500">
        영상·사진의 권리는 각 제공처에 있으며, 이 사이트는 공개된 주소를 연결해 보여 줄 뿐 저장하지 않습니다.
        보안 설정이 안 된 개인 카메라는 싣지 않습니다. 카메라가 멈추거나 위치가 다를 수 있습니다.
      </p>
    </div>
  );
}
