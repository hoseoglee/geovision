import { useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { t, useLang } from '@/i18n/publicI18n';
import { withTicket } from '@/relayTicket';

/**
 * HLS(m3u8) 실시간 영상 — 국내 ITS CCTV·미국 주 교통국(511NY·511MN) 카메라.
 * hls.js 를 필요할 때만 불러 쓴다(첫 화면 번들에 넣지 않음). MSE 가 없는 브라우저만 기본 재생.
 */
export default function HlsVideo({ src, width, height, title, maxHeight, sound = true, badge }: { badge?: string; src: string; width: number; height: number; title: string; /** 동시 보기일 때 해상도 상한 */ maxHeight?: number; /** 소리 있게 시작(기본). 동시 보기 칸은 false */ sound?: boolean }) {
  useLang();
  const [mutedFallback, setMutedFallback] = useState(false);
  const soundRef = useRef(sound);
  soundRef.current = sound;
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
    setMutedFallback(false);
    // 소리 있게 먼저(2026-12-18 사용자 요청) — 브라우저가 막으면 소리 없이 틀고 [소리 켜기]
    const start = () => {
      video.muted = !soundRef.current;
      video.play().catch((e) => {
        if (cancelled || video.muted || e?.name !== 'NotAllowedError') return; // 그 밖의 실패는 컨트롤로 재생 가능
        video.muted = true;
        video.play().then(() => { if (!cancelled) setMutedFallback(true); }).catch(() => {});
      });
    };
    let s = src;
    const native = () => { video.src = s; start(); };
    // hls.js(MSE) 우선 — 최신 Chrome 은 HLS 를 'maybe'(기본 재생 가능)라 답하지만 MPEG-TS 를 못 읽는다
    // (DEMUXER_ERROR_COULD_NOT_PARSE, 2026-12-13 미국 주 교통국 영상에서 확인). MSE 가 없는 iOS Safari 등만 기본 재생.
    // 공개판 중계 주소면 출입증을 먼저 받아 붙인다
    withTicket(src).then((u) => { s = u; return import('hls.js'); }).then(({ default: Hls }) => {
      if (cancelled) return;
      if (!Hls.isSupported()) {
        if (video.canPlayType('application/vnd.apple.mpegurl')) native();
        else setErr('이 브라우저는 실시간 영상(HLS)을 재생할 수 없습니다');
        return;
      }
      const hls = new Hls({ lowLatencyMode: true, maxBufferLength: 10, capLevelToPlayerSize: true });
      hlsRef.current = hls;
      hls.on(Hls.Events.ERROR, (_e, data) => { if (data.fatal) setErr('영상을 불러오지 못했습니다 — 잠시 뒤 다시 열어 보세요'); });
      hls.loadSource(s);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, () => { applyCap(); start(); });
      destroy = () => { hlsRef.current = null; hls.destroy(); };
    }).catch(() => {
      if (video.canPlayType('application/vnd.apple.mpegurl')) native();
      else setErr('영상 재생 모듈을 불러오지 못했습니다');
    });
    return () => { cancelled = true; destroy?.(); video.removeAttribute('src'); video.load(); };
  }, [src]);

  return (
    <div className="relative" style={{ width, height }}>
      <video ref={ref} width={width} height={height} muted={!sound} playsInline controls className="block bg-black" style={{ width, height }} title={title} />
      {mutedFallback && !err && (
        <button type="button" onClick={() => { const v = ref.current; if (v) v.muted = false; setMutedFallback(false); }}
          className="absolute top-2 right-2 h-9 px-3 flex items-center gap-1.5 rounded-lg bg-black/70 text-[12px] text-zinc-100 hover:bg-black/85 font-sans focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
          <Volume2 size={14} aria-hidden="true" />{t('소리 켜기')}
        </button>
      )}
      {err && (
        <div role="alert" className="absolute inset-0 flex items-center justify-center bg-black/70 px-4 text-center text-[11px] text-zinc-300 font-sans">
          {t(err)}
        </div>
      )}
      <div className="pointer-events-none absolute top-2 left-2 text-[10px] px-2 py-0.5 rounded bg-black/60 text-zinc-200 font-sans">{t(badge ?? (src.includes('/api/kr/hls') ? 'ITS 실시간' : '실시간'))}</div>
    </div>
  );
}
