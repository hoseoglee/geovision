import { useEffect, useState } from 'react';
import type { CCTVData } from '@/providers/CCTVProvider';
import HlsVideo from './HlsVideo';
import YouTubeLive from './YouTubeLive';

/** 원본 사이트에서만 보이던 카메라의 실제 영상(2026-12-13) — 서버가 원본 페이지에서 영상 주소를 찾아 중계한다(server/camstream.mjs) */
type OriginStream = { type: 'hls'; url: string } | { type: 'youtube'; id: string } | { type: 'none'; reason?: string };
const streamCache = new Map<string, { at: number; p: Promise<OriginStream> }>();
function originStream(page: string): Promise<OriginStream> {
  const hit = streamCache.get(page);
  // 영상 주소에 붙은 토큰이 몇 분 뒤 만료될 수 있어 1분만 기억한다
  if (hit && Date.now() - hit.at < 60_000) return hit.p;
  const p = fetch(`${import.meta.env.BASE_URL}api/cctv/stream?page=${encodeURIComponent(page)}`)
    .then((r) => (r.ok ? r.json() : { type: 'none' }) as Promise<OriginStream>)
    .catch(() => ({ type: 'none' }) as OriginStream);
  streamCache.set(page, { at: Date.now(), p });
  return p;
}
/** 관광 웹캠(EarthCam·Skyline·색인 사이트)이나 사진 없이 페이지만 있는 카메라만 찾아본다 — 도로청 교통 카메라는 원래 사진이다 */
const tryOrigin = (c: CCTVData) => !!c.pageUrl && !c.videoUrl && (c.source === 'skyline' || c.source === 'earthcam' || !c.imageUrl);

/** 정지화면 CCTV(공공 교통 카메라·EarthCam·Skyline) — 30초마다 새 사진을 받는다.
 *  런던 TfL 처럼 짧은 영상 조각이 있으면 영상을 반복 재생한다.
 *  EarthCam·Skyline 등은 원본 페이지의 실제 영상을 서버가 찾아 중계하면 그 영상을, 못 찾으면 사진 + [원본 사이트에서 보기]. */
export default function SnapshotView(props: { cctv: CCTVData; width: number; height: number; /** 동시 보기일 때 새로 받는 간격 배수 */ refreshMul?: number }) {
  const { cctv, width, height } = props;
  const [stream, setStream] = useState<OriginStream | null>(null);
  const want = tryOrigin(cctv);
  useEffect(() => {
    setStream(null);
    if (!want || !cctv.pageUrl) return;
    let alive = true;
    originStream(cctv.pageUrl).then((r) => { if (alive) setStream(r); });
    return () => { alive = false; };
  }, [cctv.id, cctv.pageUrl, want]);

  if (stream?.type === 'hls' || stream?.type === 'youtube') {
    return (
      <div className="relative" style={{ width, height }}>
        {stream.type === 'hls'
          ? <HlsVideo key={cctv.id} src={`${import.meta.env.BASE_URL}${stream.url}`} width={width} height={height} title={`CCTV: ${cctv.name}`} />
          : <YouTubeLive key={cctv.id} videoId={stream.id} width={width} height={height} title={`CCTV: ${cctv.name}`} />}
        <div className="pointer-events-none absolute bottom-2 left-2 text-[9px] px-1.5 py-0.5 rounded bg-black/65 text-zinc-200">
          {cctv.provider || cctv.source} · 원본 사이트 영상을 이곳에서 재생
        </div>
        {cctv.pageUrl && (
          <a href={cctv.pageUrl} target="_blank" rel="noopener noreferrer"
            className="absolute top-2 right-2 text-[10.5px] px-2 py-0.5 rounded bg-black/65 text-zinc-200 hover:bg-black/80 hover:text-white">
            원본 ↗
          </a>
        )}
      </div>
    );
  }
  return <Snapshot {...props} finding={want && stream === null} />;
}

function Snapshot({ cctv, width, height, refreshMul = 1, finding }: { cctv: CCTVData; width: number; height: number; refreshMul?: number; finding: boolean }) {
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
  const label = finding ? '실제 영상을 찾는 중…' : cctv.source === 'skyline' ? '사이트 대표 사진 · 실제 영상은 원본에서' : cctv.source === 'earthcam' ? '정지화면 · 실제 영상은 원본에서' : useVideo ? '최근 영상 조각 · 몇 분마다 갱신' : `정지화면 · ${every / 1000}초마다 새로 받음`;

  // 사진 없이 공식 페이지로만 볼 수 있는 카메라(예: 스페이스니들 PanoCam)
  if (!cctv.imageUrl && !cctv.videoUrl && cctv.pageUrl) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-6 text-center bg-zinc-900" style={{ width, height }}>
        <p className="text-[13px] text-zinc-200" aria-live="polite">{finding ? '원본 사이트에서 실제 영상을 찾는 중입니다…' : `이 카메라는 ${cctv.provider || '원본'} 페이지에서만 볼 수 있습니다.`}</p>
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
