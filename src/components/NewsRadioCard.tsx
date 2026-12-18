import { useEffect, useRef, useState } from 'react';
import { t, useLang } from '@/i18n/publicI18n';
import { ChevronDown, ChevronUp, ExternalLink, LocateFixed, Pause, Play, Radio, Volume2, VolumeX, X, LoaderCircle } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useRadioStore, radioPlayUrl, countryKo } from '@/store/useRadioStore';

/**
 * 뉴스 라디오 재생 창 (2026-12-13) — 실시간 방송만. 왼쪽 메뉴 [뉴스·라디오] 카드의 목록이나 지도 점에서 고르면
 * 화면 오른쪽 아래에 이 창이 뜨고 바로 재생한다. 방송 고르기(나라별 목록·검색)는 NewsRadioPanel 로 옮겼다(사용자 요청).
 * 한 번에 한 방송만(오디오 요소 하나).
 * 출처 Radio Browser(radio-browser.info, 공개 무료 DB) — 서버가 12시간마다 스트림을 직접 열어 확인한 것만 보여 준다.
 */
const BTN = 'w-10 h-10 flex items-center justify-center rounded-lg text-zinc-300 hover:text-zinc-50 hover:bg-white/10 active:bg-white/15 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300';

export default function NewsRadioCard() {
  useLang();
  const setCameraTarget = useAppStore((s) => s.setCameraTarget);
  const { current, status, minimized, select, setStatus, setMinimized } = useRadioStore();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [volume, setVolume] = useState(() => { const v = Number(localStorage.getItem('gv.radioVol')); return Number.isFinite(v) && v > 0 ? v : 0.8; });
  const [muted, setMuted] = useState(false);

  // 방송 바꾸기 — 오디오 요소 하나를 다시 쓴다(동시에 두 방송이 나오지 않게)
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    let destroy: (() => void) | undefined;
    let cancelled = false;
    a.pause();
    if (!current) { a.removeAttribute('src'); a.load(); return; }
    const src = radioPlayUrl(current);
    const start = () => a.play().catch((e) => { if (!cancelled) setStatus(e?.name === 'NotAllowedError' ? 'paused' : 'error'); });
    setStatus('loading');
    if (current.hls && !a.canPlayType('application/vnd.apple.mpegurl')) {
      import('hls.js').then(({ default: Hls }) => {
        if (cancelled) return;
        if (!Hls.isSupported()) { setStatus('error'); return; }
        const hls = new Hls({ lowLatencyMode: false, maxBufferLength: 20 });
        hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal && !cancelled) setStatus('error'); });
        hls.loadSource(src);
        hls.attachMedia(a);
        hls.on(Hls.Events.MANIFEST_PARSED, () => { start(); });
        destroy = () => hls.destroy();
      }).catch(() => setStatus('error'));
    } else {
      a.src = src;
      start();
    }
    return () => { cancelled = true; destroy?.(); a.pause(); a.removeAttribute('src'); a.load(); };
  }, [current, setStatus]);

  useEffect(() => {
    const a = audioRef.current; if (!a) return;
    a.volume = volume; a.muted = muted;
    try { localStorage.setItem('gv.radioVol', String(volume)); } catch { /* 저장 못 해도 재생은 됨 */ }
  }, [volume, muted]);

  const togglePlay = () => {
    const a = audioRef.current; if (!a || !current) return;
    if (a.paused) { setStatus('loading'); a.play().catch(() => setStatus('error')); } else a.pause();
  };
  const close = () => select(null);
  const playing = status === 'playing';
  const statusText = status === 'loading' ? t('연결 중…') : status === 'error' ? t('지금 이 방송을 열 수 없습니다 — 다른 방송을 골라 보세요') : status === 'paused' ? t('일시 정지됨') : '';

  const playBtn = (
    <button type="button" onClick={togglePlay} disabled={!current} aria-label={playing ? t('일시 정지') : t('재생')}
      className="w-11 h-11 shrink-0 flex items-center justify-center rounded-full bg-zinc-100 text-zinc-900 disabled:opacity-40 hover:bg-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-300">
      {status === 'loading' ? <LoaderCircle size={18} className="animate-spin" aria-hidden="true" /> : playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" className="ml-0.5" />}
    </button>
  );

  // 오디오 요소는 카드가 접히거나 닫혀도 같은 것 하나를 유지한다
  return (
    <>
      <audio
        ref={audioRef}
        preload="none"
        className="hidden"
        onPlaying={() => setStatus('playing')}
        onPause={() => { if (useRadioStore.getState().status !== 'error') setStatus('paused'); }}
        onWaiting={() => setStatus('loading')}
        onError={() => { if (useRadioStore.getState().current) setStatus('error'); }}
      />
    {current && (
    <div role="dialog" aria-labelledby="radio-title"
      className="fixed z-[45] left-2 right-2 bottom-[5.5rem] md:left-auto md:right-4 md:bottom-24 md:w-[360px]
        rounded-2xl border border-white/15 bg-zinc-950/90 backdrop-blur-xl shadow-2xl flex flex-col ">
      <div className="flex items-center gap-2 pl-4 pr-2 pt-2 pb-1">
        <Radio size={16} aria-hidden="true" className="text-sky-300 shrink-0" />
        <h2 id="radio-title" className="flex-1 text-[14px] font-semibold text-zinc-50">
          {t('뉴스 라디오')}
        </h2>
        <button type="button" onClick={() => setMinimized(!minimized)} aria-expanded={!minimized} aria-label={minimized ? t('뉴스 라디오 펼치기') : t('뉴스 라디오 접기')} className={BTN}>
          {minimized ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
        <button type="button" onClick={close} aria-label={t('라디오 끄기')} className={BTN}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {/* 지금 듣는 방송 */}
      {current ? (
        <div className="mx-3 mb-2 p-3 rounded-xl bg-white/[0.05] border border-white/10">
          <div className="flex items-center gap-3">
            {playBtn}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-1.5">
                <span className={`inline-flex items-center gap-1 px-1.5 py-px rounded text-[10.5px] font-semibold ${playing ? 'bg-red-500/90 text-white' : 'bg-white/10 text-zinc-300'}`}>
                  <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${playing ? 'bg-white animate-pulse' : 'bg-zinc-400'}`} />{t('실시간')}
                </span>
                <span className="text-[13.5px] font-semibold text-zinc-50 truncate" title={current.n}>{current.n}</span>
              </div>
              <p className="mt-0.5 text-[11.5px] text-zinc-400 truncate">
                {countryKo(current)}{current.st ? ` · ${current.st}` : ''}{current.lang ? ` · ${current.lang}` : ''}{current.br ? ` · ${current.br}kbps` : ''}
              </p>
            </div>
          </div>
          {statusText && <p role="status" className={`mt-2 text-[11.5px] ${status === 'error' ? 'text-amber-300' : 'text-zinc-400'}`}>{statusText}</p>}
          {!minimized && (
            <div className="mt-2 flex items-center gap-1">
              <button type="button" onClick={() => setMuted(!muted)} aria-label={muted ? t('소리 켜기') : t('소리 끄기')} className={BTN}>
                {muted || volume === 0 ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
              </button>
              <input type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} aria-label={t('음량')}
                onChange={(e) => { setVolume(Number(e.target.value)); setMuted(false); }}
                className="flex-1 h-10 accent-sky-300 cursor-pointer" />
              <button type="button" onClick={() => setCameraTarget({ latitude: current.lat, longitude: current.lng, height: current.ap ? 3_000_000 : 1_500_000 })}
                aria-label={t('지도에서 이 방송국 위치 보기')} title={t('지도에서 위치 보기')} className={BTN}>
                <LocateFixed size={16} aria-hidden="true" />
              </button>
              {current.hp && (
                <a href={current.hp} target="_blank" rel="noopener noreferrer" aria-label={t('{name} 누리집 열기 (새 창)', { name: current.n })} title={t('방송국 누리집')} className={BTN}>
                  <ExternalLink size={16} aria-hidden="true" />
                </a>
              )}
            </div>
          )}
          {!minimized && current.ap === 1 && <p className="mt-1 text-[10.5px] text-zinc-500">{t('정확한 송출 위치 정보가 없어 나라 중심 근처에 표시했습니다(옅은 점).')}</p>}
        </div>
      ) : null}
    </div>
    )}
    </>
  );
}
