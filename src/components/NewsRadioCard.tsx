import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, LocateFixed, Pause, Play, Radio, Search, Volume2, VolumeX, X, LoaderCircle } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useRadioStore, radioPlayUrl, countryKo, type RadioStation } from '@/store/useRadioStore';
import { RADIO_LAYER } from '@/hooks/useNewsRadioGlobe';

/**
 * 전세계 뉴스 라디오 (2026-12-13) — 실시간 방송만. 레이어를 켜면 카드가 뜨고,
 * 지도 점을 누르거나 목록에서 고르면 바로 재생한다. 한 번에 한 방송만(오디오 요소 하나).
 * 출처 Radio Browser(radio-browser.info, 공개 무료 DB) — 서버가 12시간마다 스트림을 직접 열어 확인한 것만 보여 준다.
 */
const BTN = 'w-10 h-10 flex items-center justify-center rounded-lg text-zinc-300 hover:text-zinc-50 hover:bg-white/10 active:bg-white/15 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300';

function norm(t: string) { return t.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, ''); }

export default function NewsRadioCard() {
  const layerOn = useAppStore((s) => s.activeLayers.includes(RADIO_LAYER));
  const toggleLayer = useAppStore((s) => s.toggleLayer);
  const setCameraTarget = useAppStore((s) => s.setCameraTarget);
  const { stations, loaded, current, status, minimized, select, setStatus, setMinimized, load } = useRadioStore();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [volume, setVolume] = useState(() => { const v = Number(localStorage.getItem('gv.radioVol')); return Number.isFinite(v) && v > 0 ? v : 0.8; });
  const [muted, setMuted] = useState(false);
  const [q, setQ] = useState('');

  useEffect(() => { if (layerOn) load(); }, [layerOn, load]);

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

  // 레이어를 끄면 소리도 끈다
  useEffect(() => { if (!layerOn && current) select(null); }, [layerOn, current, select]);

  const results = useMemo(() => {
    const t = norm(q.trim());
    if (!t) {
      // 처음엔 주요 공영·뉴스 방송부터(투표 많은 순)
      return stations.filter((s) => s.cast).sort((a, b) => b.v - a.v).slice(0, 40);
    }
    const out: RadioStation[] = [];
    for (const s of stations) {
      const hay = norm(`${s.n} ${s.cn} ${countryKo(s)} ${s.cc} ${s.lang} ${s.st}`);
      if (hay.includes(t)) out.push(s);
    }
    return out.sort((a, b) => (norm(b.n).includes(t) ? 1 : 0) - (norm(a.n).includes(t) ? 1 : 0) || b.cast - a.cast || b.v - a.v).slice(0, 80);
  }, [q, stations]);

  const play = (s: RadioStation) => {
    if (current?.id === s.id) { togglePlay(); return; }
    select(s);
    setCameraTarget({ latitude: s.lat, longitude: s.lng, height: s.ap ? 3_000_000 : 1_500_000 });
  };
  const togglePlay = () => {
    const a = audioRef.current; if (!a || !current) return;
    if (a.paused) { setStatus('loading'); a.play().catch(() => setStatus('error')); } else a.pause();
  };
  const close = () => { select(null); toggleLayer(RADIO_LAYER); };
  const playing = status === 'playing';
  const statusText = status === 'loading' ? '연결 중…' : status === 'error' ? '지금 이 방송을 열 수 없습니다 — 다른 방송을 골라 보세요' : status === 'paused' ? '일시 정지됨' : '';

  const playBtn = (
    <button type="button" onClick={togglePlay} disabled={!current} aria-label={playing ? '일시 정지' : '재생'}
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
    {layerOn && (
    <div role="dialog" aria-labelledby="radio-title"
      className="fixed z-[45] left-2 right-2 bottom-[5.5rem] md:left-auto md:right-4 md:bottom-24 md:w-[360px]
        rounded-2xl border border-white/15 bg-zinc-950/90 backdrop-blur-xl shadow-2xl flex flex-col max-h-[52vh] md:max-h-[min(560px,calc(100vh-200px))]">
      <div className="flex items-center gap-2 pl-4 pr-2 pt-2 pb-1">
        <Radio size={16} aria-hidden="true" className="text-sky-300 shrink-0" />
        <h2 id="radio-title" className="flex-1 text-[14px] font-semibold text-zinc-50">
          뉴스 라디오 <span className="ml-1 text-[11.5px] font-normal text-zinc-400">{loaded === 'ok' ? `실시간 방송 ${stations.length.toLocaleString()}곳` : loaded === 'error' ? '목록을 불러오지 못했습니다' : '불러오는 중…'}</span>
        </h2>
        <button type="button" onClick={() => setMinimized(!minimized)} aria-expanded={!minimized} aria-label={minimized ? '뉴스 라디오 펼치기' : '뉴스 라디오 접기'} className={BTN}>
          {minimized ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
        <button type="button" onClick={close} aria-label="뉴스 라디오 끄기 — 소리와 지도 점을 모두 끕니다" className={BTN}>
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
                  <span aria-hidden="true" className={`w-1.5 h-1.5 rounded-full ${playing ? 'bg-white animate-pulse' : 'bg-zinc-400'}`} />실시간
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
              <button type="button" onClick={() => setMuted(!muted)} aria-label={muted ? '소리 켜기' : '소리 끄기'} className={BTN}>
                {muted || volume === 0 ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
              </button>
              <input type="range" min={0} max={1} step={0.05} value={muted ? 0 : volume} aria-label="음량"
                onChange={(e) => { setVolume(Number(e.target.value)); setMuted(false); }}
                className="flex-1 h-10 accent-sky-300 cursor-pointer" />
              <button type="button" onClick={() => setCameraTarget({ latitude: current.lat, longitude: current.lng, height: current.ap ? 3_000_000 : 1_500_000 })}
                aria-label="지도에서 이 방송국 위치 보기" title="지도에서 위치 보기" className={BTN}>
                <LocateFixed size={16} aria-hidden="true" />
              </button>
              {current.hp && (
                <a href={current.hp} target="_blank" rel="noopener noreferrer" aria-label={`${current.n} 누리집 열기 (새 창)`} title="방송국 누리집" className={BTN}>
                  <ExternalLink size={16} aria-hidden="true" />
                </a>
              )}
            </div>
          )}
          {!minimized && current.ap === 1 && <p className="mt-1 text-[10.5px] text-zinc-500">정확한 송출 위치 정보가 없어 나라 중심 근처에 표시했습니다(옅은 점).</p>}
        </div>
      ) : !minimized && (
        <p className="px-4 pb-2 text-[12px] text-zinc-400">지도의 하늘색 점을 누르거나 아래에서 방송을 고르면 바로 들을 수 있습니다.</p>
      )}

      {!minimized && (
        <>
          <div className="px-3 pb-2">
            <label className="flex items-center gap-2 h-10 px-3 rounded-lg bg-white/[0.06] border border-white/10 focus-within:border-sky-300/60">
              <Search size={15} aria-hidden="true" className="text-zinc-400 shrink-0" />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="방송국·나라 검색 (예: BBC, KBS, 일본)"
                aria-label="방송국 또는 나라 이름으로 찾기" className="flex-1 min-w-0 bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none" />
              {q && <button type="button" onClick={() => setQ('')} aria-label="검색어 지우기" className="w-10 h-10 -mr-3 flex items-center justify-center text-zinc-400 hover:text-zinc-100"><X size={14} aria-hidden="true" /></button>}
            </label>
            <p className="mt-1 px-1 text-[11px] text-zinc-500">{q ? `${results.length >= 80 ? '80곳 이상' : `${results.length}곳`} 찾음` : '주요 공영·뉴스 방송'}</p>
          </div>
          <ul className="flex-1 min-h-0 overflow-y-auto px-2 pb-2 scrollbar-thin scrollbar-thumb-zinc-700" aria-label="방송 목록">
            {loaded === 'loading' && <li className="px-2 py-3 text-[12.5px] text-zinc-400">방송 목록을 불러오는 중입니다…</li>}
            {loaded === 'ok' && results.length === 0 && <li className="px-2 py-3 text-[12.5px] text-zinc-400">찾는 방송이 없습니다. 나라 이름(예: 영국, Japan)으로도 찾아보세요.</li>}
            {results.map((s) => {
              const on = current?.id === s.id;
              return (
                <li key={s.id}>
                  <button type="button" onClick={() => play(s)} aria-current={on ? 'true' : undefined}
                    className={`w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl text-left border focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                      ${on ? 'bg-sky-400/15 border-sky-300/60' : 'border-transparent hover:bg-white/[0.06] active:bg-white/[0.1]'}`}>
                    {on && playing ? <Volume2 size={15} aria-hidden="true" className="text-sky-300 shrink-0" /> : <Play size={14} aria-hidden="true" className="text-zinc-500 shrink-0" />}
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] text-zinc-100 truncate">{s.n}</span>
                      <span className="block text-[11px] text-zinc-500 truncate">{countryKo(s)}{s.lang ? ` · ${s.lang}` : ''}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="px-4 pb-2.5 text-[10.5px] text-zinc-500">출처 Radio Browser(공개 방송 목록) · 12시간마다 지금 송출 중인지 직접 확인한 실시간 방송만</p>
        </>
      )}
    </div>
    )}
    </>
  );
}
