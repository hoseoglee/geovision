import { useState } from 'react';
import { camName } from '@/i18n/camNames';
import { reportYtFailure, windyPlayerUrl, withSound, youtubeIdOf, type CCTVData } from '@/providers/CCTVProvider';
import HlsVideo from './HlsVideo';
import KnpsVideo from './KnpsVideo';
import YouTubeLive from './YouTubeLive';
import SnapshotView from './SnapshotView';
import { viewLoad } from '@/lib/viewLoad';

/** 카메라 한 대 재생 — 동시 보기 칸에서 쓴다(큰 CCTV 창과 같은 판단 순서) */
export default function CamPlayer({ cctv, width, height, load = 1 }: { cctv: CCTVData; width: number; height: number; /** 동시에 보는 대수 — 많을수록 화질을 낮춘다 */ load?: number }) {
  const q = viewLoad(load);
  const [imgError, setImgError] = useState(false);
  const title = `CCTV: ${camName(cctv)}`;
  const isWindy = cctv.source === 'windy';
  const ytId = youtubeIdOf(cctv.embedUrl);
  if (cctv.knpsAlias) return <KnpsVideo alias={cctv.knpsAlias} width={width} height={height} title={title} />;
  if (cctv.hlsUrl) return <HlsVideo src={cctv.hlsUrl} badge={cctv.liveBadge} width={width} height={height} title={title} maxHeight={load > 1 ? q.maxHeight : undefined} sound={load <= 1} />;
  if (cctv.imageUrl || cctv.videoUrl || (cctv.pageUrl && !cctv.embedUrl)) return <SnapshotView cctv={cctv} width={width} height={height} refreshMul={q.refreshMul} />;
  if (isWindy && cctv.embedUrl?.includes('webcams.windy.com')) return <iframe src={windyPlayerUrl(cctv.embedUrl)} width={width} height={height} allow="autoplay" className="block" title={title} />;
  if (isWindy && cctv.thumbnailUrl && !imgError) {
    return <img src={cctv.thumbnailUrl} alt={camName(cctv)} className="block object-cover" style={{ width, height }} onError={() => setImgError(true)} />;
  }
  if (ytId) return <YouTubeLive videoId={ytId} width={width} height={height} title={title} renderScale={q.scale} qualityHint={load > 1 ? q.ytHint : undefined} sound={load <= 1} onFail={(code) => reportYtFailure(cctv, ytId, code)} />;
  return <iframe src={load <= 1 ? withSound(cctv.embedUrl) : cctv.embedUrl} width={width} height={height} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen className="block" title={title} />;
}
