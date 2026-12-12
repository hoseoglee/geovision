import { useState } from 'react';
import { reportYtFailure, youtubeIdOf, type CCTVData } from '@/providers/CCTVProvider';
import HlsVideo from './HlsVideo';
import YouTubeLive from './YouTubeLive';
import SnapshotView from './SnapshotView';

/** 카메라 한 대 재생 — 동시 보기 칸에서 쓴다(큰 CCTV 창과 같은 판단 순서) */
export default function CamPlayer({ cctv, width, height }: { cctv: CCTVData; width: number; height: number }) {
  const [imgError, setImgError] = useState(false);
  const title = `CCTV: ${cctv.name}`;
  const isWindy = cctv.source === 'windy';
  const ytId = youtubeIdOf(cctv.embedUrl);
  if (cctv.hlsUrl) return <HlsVideo src={cctv.hlsUrl} width={width} height={height} title={title} />;
  if (cctv.imageUrl || cctv.videoUrl || (cctv.pageUrl && !cctv.embedUrl)) return <SnapshotView cctv={cctv} width={width} height={height} />;
  if (isWindy && cctv.embedUrl?.includes('webcams.windy.com')) return <iframe src={cctv.embedUrl} width={width} height={height} allow="autoplay" className="block" title={title} />;
  if (isWindy && cctv.thumbnailUrl && !imgError) {
    return <img src={cctv.thumbnailUrl} alt={cctv.name} className="block object-cover" style={{ width, height }} onError={() => setImgError(true)} />;
  }
  if (ytId) return <YouTubeLive videoId={ytId} width={width} height={height} title={title} onFail={(code) => reportYtFailure(cctv, ytId, code)} />;
  return <iframe src={cctv.embedUrl} width={width} height={height} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="block" title={title} />;
}
