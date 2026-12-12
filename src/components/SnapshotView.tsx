import { useEffect, useState } from 'react';
import type { CCTVData } from '@/providers/CCTVProvider';

/** 정지화면 CCTV(공공 교통 카메라·EarthCam·Skyline) — 30초마다 새 사진을 받는다.
 *  런던 TfL 처럼 짧은 영상 조각이 있으면 영상을 반복 재생한다.
 *  EarthCam·Skyline 은 외부 영상 재생을 막아 두어 [원본 사이트에서 보기]로 실제 영상을 연다. */
export default function SnapshotView({ cctv, width, height, refreshMul = 1 }: { cctv: CCTVData; width: number; height: number; /** 동시 보기일 때 새로 받는 간격 배수 */ refreshMul?: number }) {
  const every = 30_000 * refreshMul;
  const [tick, setTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const [useVideo, setUseVideo] = useState(!!cctv.videoUrl);
  useEffect(() => {
    setFailed(false); setUseVideo(!!cctv.videoUrl);
    const t = setInterval(() => setTick((n) => n + 1), every);
    return () => clearInterval(t);
  }, [cctv.id, cctv.videoUrl, every]);

  // 사이트 쪽 캐시를 피하려고 주소 끝에 시각을 붙인다(Skyline 대표 사진은 하루 단위라 붙이지 않는다)
  const bust = cctv.source === 'skyline' ? '' : `${cctv.imageUrl?.includes('?') ? '&' : '?'}t=${Math.floor(Date.now() / every)}`;
  const src = `${cctv.imageUrl}${bust}`;
  const label = cctv.source === 'skyline' ? '사이트 대표 사진 · 실제 영상은 원본에서' : cctv.source === 'earthcam' ? '정지화면 · 실제 영상은 원본에서' : useVideo ? '최근 영상 조각 · 몇 분마다 갱신' : `정지화면 · ${every / 1000}초마다 새로 받음`;

  // 사진 없이 공식 페이지로만 볼 수 있는 카메라(예: 스페이스니들 PanoCam)
  if (!cctv.imageUrl && !cctv.videoUrl && cctv.pageUrl) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-6 text-center bg-zinc-900" style={{ width, height }}>
        <p className="text-[13px] text-zinc-200">이 카메라는 {cctv.provider || '원본'} 페이지에서만 볼 수 있습니다.</p>
        {/* 사이트가 끼워넣기를 막아 두었으므로 작은 별도 창으로 연다(창이 막히면 새 탭) */}
        <a href={cctv.pageUrl} target="_blank" rel="noopener noreferrer"
          onClick={(e) => { if (window.open(cctv.pageUrl, `cam-${cctv.id}`, 'popup,width=1100,height=760')) e.preventDefault(); }}
          className="text-[13px] px-3 py-1.5 rounded-lg bg-emerald-600/90 text-white hover:bg-emerald-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">
          별도 창으로 보기 ↗
        </a>
      </div>
    );
  }

  return (
    <div className="relative" style={{ width, height }}>
      {useVideo && cctv.videoUrl ? (
        <video key={`${cctv.id}-${tick}`} src={cctv.videoUrl} autoPlay muted loop playsInline
          className="block object-cover" style={{ width, height }} onError={() => setUseVideo(false)} />
      ) : !failed ? (
        <img key={`${cctv.id}-${tick}`} src={src} alt={cctv.name} referrerPolicy="no-referrer"
          className="block object-cover" style={{ width, height }} onError={() => setFailed(true)} />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-400 text-xs">
          <span>사진을 불러오지 못했습니다.</span>
          <button className="px-2 py-1 rounded border border-zinc-600 hover:bg-zinc-800" onClick={() => { setFailed(false); setTick((n) => n + 1); }}>다시 불러오기</button>
        </div>
      )}
      <div className="pointer-events-none absolute top-2 left-2 text-[9px] px-1.5 py-0.5 rounded bg-black/65 text-zinc-200">
        {cctv.provider || cctv.source} · {label}
      </div>
      {cctv.pageUrl && (
        <a href={cctv.pageUrl} target="_blank" rel="noopener noreferrer"
          className="absolute bottom-2 right-2 text-[11px] px-2.5 py-1 rounded bg-emerald-600/90 text-white hover:bg-emerald-500">
          원본 사이트에서 보기 ↗
        </a>
      )}
    </div>
  );
}
