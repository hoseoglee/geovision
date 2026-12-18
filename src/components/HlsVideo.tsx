import { useEffect, useRef, useState } from 'react';
import { t, useLang } from '@/i18n/publicI18n';

/**
 * HLS(m3u8) 실시간 영상 — 국내 ITS CCTV·미국 주 교통국(511NY·511MN) 카메라.
 * hls.js 를 필요할 때만 불러 쓴다(첫 화면 번들에 넣지 않음). MSE 가 없는 브라우저만 기본 재생.
 */
export default function HlsVideo({ src, width, height, title, maxHeight }: { src: string; width: number; height: number; title: string; /** 동시 보기일 때 해상도 상한 */ maxHeight?: number }) {
  useLang();
  const capRef = useRef(maxHeight);
  capRef.current = maxHeight;
  const hlsRef = useRef<{ levels: { height: number }[]; autoLevelCapping: number } | null>(null);
  const applyCap = () => {
    const h = hlsRef.current; if (!h) return;
    const cap = capRef.current;
    if (!cap) { h.autoLevelCapping = -1; return; }
    let idx = -1;
    h.levels.forEach((l, i) => { if (l.height && l.height <= cap) idx = i; });
    h.autoLevelCapping = idx >= 0 ? idx : 0;
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(applyCap, [maxHeight]);
  const ref = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const video = ref.current; if (!video) return;
    setErr(null);
    let destroy: (() => void) | undefined;
    let cancelled = false;
    const native = () => {
      video.src = src;
      video.play().catch(() => { /* 자동 재생이 막혀도 컨트롤로 재생 가능 */ });
    };
    // hls.js(MSE) 우선 — 최신 Chrome 은 HLS 를 'maybe'(기본 재생 가능)라 답하지만 MPEG-TS 를 못 읽는다
    // (DEMUXER_ERROR_COULD_NOT_PARSE, 2026-12-13 미국 주 교통국 영상에서 확인). MSE 가 없는 iOS Safari 등만 기본 재생.
    import('hls.js').then(({ default: Hls }) => {
      if (cancelled) return;
      if (!Hls.isSupported()) {
        if (video.canPlayType('application/vnd.apple.mpegurl')) native();
        else setErr('이 브라우저는 실시간 영상(HLS)을 재생할 수 없습니다');
        return;
      }
      const hls = new Hls({ lowLatencyMode: true, maxBufferLength: 10, capLevelToPlayerSize: true });
      hlsRef.current = hls;
      hls.on(Hls.Events.ERROR, (_e, data) => { if (data.fatal) setErr('영상을 불러오지 못했습니다 — 잠시 뒤 다시 열어 보세요'); });
      hls.loadSource(src);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => { applyCap(); video.play().catch(() => {}); });
      destroy = () => { hlsRef.current = null; hls.destroy(); };
    }).catch(() => {
      if (video.canPlayType('application/vnd.apple.mpegurl')) native();
      else setErr('영상 재생 모듈을 불러오지 못했습니다');
    });
    return () => { cancelled = true; destroy?.(); video.removeAttribute('src'); video.load(); };
  }, [src]);

  return (
    <div className="relative" style={{ width, height }}>
      <video ref={ref} width={width} height={height} muted playsInline controls className="block bg-black" style={{ width, height }} title={title} />
      {err && (
        <div role="alert" className="absolute inset-0 flex items-center justify-center bg-black/70 px-4 text-center text-[11px] text-zinc-300 font-sans">
          {t(err)}
        </div>
      )}
      <div className="absolute top-2 left-2 text-[8px] px-1.5 py-0.5 rounded bg-black/60 text-zinc-300">{src.includes('/api/kr/hls') ? t('ITS 실시간') : t('실시간')}</div>
    </div>
  );
}
