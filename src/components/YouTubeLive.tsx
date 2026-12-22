import { useEffect, useRef, useState } from 'react';
import { Volume2 } from 'lucide-react';
import { t, useLang } from '@/i18n/publicI18n';

/**
 * YouTube 라이브 CCTV 재생 — 그냥 iframe 을 꽂는 대신 YouTube 공식 플레이어 API 를 써서 실패를 알아챈다.
 * 왜 (2026-12-12): 라이브는 끝나면 영상 ID 가 바뀌고, 점검(몇 시간 간격) 사이에 끝난 것은
 * YouTube 오류 화면이 그대로 떴다. 실패하면 → 최신 정지 화면 + 'YouTube에서 보기' 로 바꾸고 서버에 신고한다.
 */

type YTPlayer = { destroy(): void; mute(): void; unMute(): void; playVideo(): void; getPlayerState?(): number; setPlaybackQuality?(q: string): void };
type YTNamespace = { Player: new (el: HTMLElement, opts: unknown) => YTPlayer };
declare global {
  interface Window { YT?: YTNamespace; onYouTubeIframeAPIReady?: () => void }
}

let apiPromise: Promise<YTNamespace> | null = null;
function loadApi(): Promise<YTNamespace> {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => { prev?.(); if (window.YT) resolve(window.YT); };
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api';
    s.async = true;
    s.onerror = () => { apiPromise = null; reject(new Error('api')); };
    document.head.appendChild(s);
  });
  return apiPromise;
}

// 오류 코드 → 사용자에게 보여 줄 말 (https://developers.google.com/youtube/iframe_api_reference#onError)
const REASON: Record<number, string> = {
  100: '방송이 끝났거나 비공개로 바뀐 영상입니다',
  101: '영상 주인이 다른 사이트에서의 재생을 막아 두었습니다',
  150: '방송이 끝났거나, 영상 주인이 다른 사이트에서의 재생을 막아 두었습니다',
  153: '재생 요청 정보가 빠져 YouTube 가 재생을 거절했습니다',
  5: '이 기기의 플레이어가 영상을 열지 못했습니다',
  2: '영상 주소가 올바르지 않습니다',
  [-1]: '응답이 없어 재생을 멈췄습니다 (방송이 끊겼을 수 있습니다)',
  [-2]: 'YouTube 플레이어를 불러오지 못했습니다 (네트워크 확인)',
};

const START_TIMEOUT_MS = 25_000;

export default function YouTubeLive({ videoId, width, height, title, onFail, onRetry, renderScale = 1, qualityHint, sound = true }: {
  videoId: string; width: number; height: number; title: string;
  /** 소리 있게 시작(기본). 동시 보기 칸은 false — 여러 대 소리가 겹치지 않게 */
  sound?: boolean;
  /** 1 보다 작으면 플레이어를 그만큼 작게 만들고 화면에서만 키운다(동시 보기 트래픽 절약) */
  renderScale?: number;
  /** YouTube 에 건네는 화질 희망값(무시될 수 있음) */
  qualityHint?: string;
  /** '다시 시도'를 누를 때 — 바깥 창의 '재생 불가' 표시를 되돌린다 */
  onRetry?: () => void;
  /** 재생 실패 시 1회 호출 — 코드: YouTube 오류 코드, -1 = 시간 초과, -2 = API 로드 실패 */
  onFail?: (code: number) => void;
}) {
  useLang();
  const hostRef = useRef<HTMLDivElement>(null);
  const [failCode, setFailCode] = useState<number | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [thumbTick, setThumbTick] = useState(() => Date.now());
  const [thumbOk, setThumbOk] = useState(true);
  const retryRef = useRef<HTMLButtonElement>(null);
  const loadingRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  // 브라우저가 소리 있는 자동 재생을 막아 소리 없이 튼 상태 → [소리 켜기] 표시
  const [mutedFallback, setMutedFallback] = useState(false);
  const soundRef = useRef(sound);
  soundRef.current = sound;

  useEffect(() => { setFailCode(null); setThumbOk(true); }, [videoId]);
  useEffect(() => { setPlaying(false); setMutedFallback(false); }, [videoId, attempt]);
  // 다시 시도 직후: 누른 버튼이 사라지므로 '다시 연결하는 중' 표시로 키보드 초점을 옮긴다
  useEffect(() => { if (attempt > 0) loadingRef.current?.focus({ preventScroll: true }); }, [attempt]);

  // 크기가 바뀌면 플레이어를 새로 만들지 않고 크기만 바꾼다(동시 보기 창 크기 조절 중 영상이 끊기던 문제, 2026-12-13)
  const playerRef = useRef<YTPlayer | null>(null);
  const sw = Math.round(width * renderScale), sh = Math.round(height * renderScale);
  const sizeRef = useRef({ width: sw, height: sh });
  sizeRef.current = { width: sw, height: sh };
  const hintRef = useRef(qualityHint);
  hintRef.current = qualityHint;
  useEffect(() => {
    const host = hostRef.current; if (!host) return;
    let player: YTPlayer | null = null;
    let done = false;
    let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
    const fail = (code: number) => {
      if (done) return; done = true;
      clearTimeout(timer);
      setFailCode(code); setThumbTick(Date.now());
      onFail?.(code);
    };
    const timer = setTimeout(() => fail(-1), START_TIMEOUT_MS);
    const el = document.createElement('div');
    host.replaceChildren(el);
    loadApi().then((YT) => {
      if (done) return;
      player = new YT.Player(el, {
        width: sizeRef.current.width, height: sizeRef.current.height, videoId,
        playerVars: { autoplay: 1, mute: soundRef.current ? 0 : 1, playsinline: 1, rel: 0 },
        events: {
          onReady: (e: { target: YTPlayer }) => {
            const p = e.target;
            if (hintRef.current) try { p.setPlaybackQuality?.(hintRef.current); } catch { /* 지원 안 함 */ }
            if (!soundRef.current) { p.mute(); p.playVideo(); return; }
            // 소리 있게 먼저 시도(2026-12-18 사용자 요청) — 브라우저가 막아 2.5초 안에 재생이 안 되면 소리 없이 틀고 [소리 켜기]
            p.unMute(); p.playVideo();
            fallbackTimer = setTimeout(() => {
              let st = -1; try { st = p.getPlayerState?.() ?? -1; } catch { /* 이미 제거됨 */ }
              if (st !== 1 && st !== 3) { try { p.mute(); p.playVideo(); setMutedFallback(true); } catch { /* 이미 제거됨 */ } }
            }, 2500);
          },
          // 1=재생 중, 3=버퍼링 — 둘 다 '살아 있음'으로 보고 시간 초과 감시를 끈다
          onStateChange: (e: { data: number }) => { if (e.data === 1 || e.data === 3) { done = true; clearTimeout(timer); setPlaying(true); } },
          onError: (e: { data: number }) => fail(e.data),
        },
      });
      playerRef.current = player;
    }).catch(() => fail(-2));
    return () => { playerRef.current = null; done = true; clearTimeout(timer); clearTimeout(fallbackTimer); try { player?.destroy(); } catch { /* 이미 제거됨 */ } host.replaceChildren(); };
    // onFail 은 매 렌더 새 함수라 의존성에서 뺀다 (재생성 → 플레이어 재시작 방지)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, attempt]);
  useEffect(() => { try { (playerRef.current as unknown as { setSize?: (w: number, h: number) => void })?.setSize?.(sw, sh); } catch { /* 아직 준비 전 */ } }, [sw, sh]);
  useEffect(() => { if (qualityHint) try { playerRef.current?.setPlaybackQuality?.(qualityHint); } catch { /* 지원 안 함 */ } }, [qualityHint]);

  // 실패 화면의 정지 화면은 1분마다 새로 받는다 (YouTube 라이브 미리보기는 몇 분 간격으로 갱신됨)
  useEffect(() => {
    if (failCode === null) return;
    const t = setInterval(() => setThumbTick(Date.now()), 60_000);
    retryRef.current?.focus({ preventScroll: true });
    return () => clearInterval(t);
  }, [failCode]);

  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  return (
    <div className="relative bg-black" style={{ width, height }}>
      <div style={{ width, height, overflow: 'hidden' }} hidden={failCode !== null}>
        <div ref={hostRef} style={{ width: sw, height: sh, transform: renderScale < 1 ? `scale(${width / sw}, ${height / sh})` : undefined, transformOrigin: '0 0' }} title={title} />
      </div>
      {mutedFallback && failCode === null && (
        <button type="button" onClick={() => { try { playerRef.current?.unMute(); } catch { /* 준비 전 */ } setMutedFallback(false); }}
          className="absolute top-2 right-2 h-9 px-3 flex items-center gap-1.5 rounded-lg bg-black/70 text-[12px] text-zinc-100 hover:bg-black/85 font-sans focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
          <Volume2 size={14} aria-hidden="true" />{t('소리 켜기')}
        </button>
      )}
      {attempt === 0 && failCode === null && !playing && (
        // 처음 여는 동안 검은 화면만 보여 고장처럼 보였다(2026-12-19 디자인 검토) — 유튜브 재생 버튼을 가리지 않게 구석에 작게
        <div role="status" className="absolute left-2 top-2 flex items-center gap-1.5 px-2 py-1 rounded-md bg-black/80 text-[11px] text-zinc-300 font-sans pointer-events-none">
          <svg className="animate-spin" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.2-8.56" /></svg>
          {t('영상 불러오는 중…')}
        </div>
      )}
      {attempt > 0 && failCode === null && !playing && (
        <div ref={loadingRef} tabIndex={-1} role="status" className="absolute inset-0 flex items-center justify-center gap-2 bg-black/60 text-[11px] text-zinc-300 font-sans outline-none pointer-events-none">
          <svg className="animate-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M21 12a9 9 0 1 1-6.2-8.56" /></svg>
          {t('다시 연결하는 중…')}
        </div>
      )}
      {failCode !== null && (
        <div className="absolute inset-0 font-sans">
          {thumbOk && (
            <img
              src={`https://i.ytimg.com/vi/${videoId}/hqdefault_live.jpg?t=${thumbTick}`}
              alt=""
              className="absolute inset-0 w-full h-full object-cover opacity-40"
              onError={() => setThumbOk(false)}
            />
          )}
          <div className={`absolute inset-0 flex items-center justify-center ${width < 260 ? 'px-1' : 'px-4'}`}>
          <div className={`flex flex-col items-center rounded-lg bg-black/75 border border-white/10 text-center ${width < 260 ? 'gap-1 p-1.5' : 'gap-3 px-5 py-4 max-w-[90%]'}`}>
            <p role="alert" className={`font-medium text-zinc-100 ${width < 260 ? 'text-[11px] leading-tight' : 'text-[13px] leading-relaxed'}`}>
              {t('여기서는 재생할 수 없습니다')}
              <span className={width < 260 ? 'sr-only' : 'block text-[11px] font-normal text-zinc-400 mt-1'}>{t(REASON[failCode] ?? '알 수 없는 이유로 재생이 멈췄습니다')}</span>
            </p>
            <div className="flex gap-2">
              <a
                href={watchUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t('YouTube에서 보기')}
                className="inline-flex items-center gap-1 whitespace-nowrap text-[11px] px-2 sm:px-3 py-2.5 min-h-[40px] sm:py-1.5 sm:min-h-0 rounded bg-red-600 text-white hover:bg-red-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
              >
                {width < 260 ? 'YouTube' : t('YouTube에서 보기')}
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true"><path d="M7 17 17 7M8 7h9v9" /></svg>
              </a>
              <button
                ref={retryRef}
                type="button"
                onClick={() => { setFailCode(null); setThumbOk(true); setAttempt((a) => a + 1); onRetry?.(); }}
                className="whitespace-nowrap text-[11px] px-2 sm:px-3 py-2.5 min-h-[40px] sm:py-1.5 sm:min-h-0 rounded border border-zinc-500 text-zinc-200 hover:bg-zinc-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"
              >
                {t('다시 시도')}
              </button>
            </div>
          </div>
          </div>
        </div>
      )}
    </div>
  );
}
