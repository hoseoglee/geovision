import { useEffect, useRef, useState } from 'react';
import { t, useLang } from '@/i18n/publicI18n';
import { ChevronDown, ChevronUp, ExternalLink, LoaderCircle, Tv, Volume2, X } from 'lucide-react';
import { useNewsTvStore, newsTvPlayUrl } from '@/store/useNewsTvStore';
import { countryKo } from '@/store/useRadioStore';
import YouTubeLive from './YouTubeLive';

/**
 * 뉴스 TV 재생 창 (2026-12-13) — [뉴스·라디오] 카드에서 고른 채널을 화면 오른쪽 아래에서 보여 준다.
 * 카드를 닫아도 계속 나오고, X 로 닫는다. 한 번에 한 채널(라디오를 틀면 닫힌다).
 * 방송사 공개 HLS 는 hls.js, 유튜브 공식 생방송은 YouTube 플레이어(끝난 방송 감지 포함).
 */
const BTN = 'w-10 h-10 flex items-center justify-center rounded-lg text-zinc-300 hover:text-zinc-50 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300';

function useBoxWidth() {
  const calc = () => (window.matchMedia('(min-width: 768px)').matches ? 420 : Math.min(window.innerWidth - 16, 480));
  const [w, setW] = useState(calc);
  useEffect(() => {
    const on = () => setW(calc());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return w;
}

function HlsNews({ src, title }: { src: string; title: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'loading' | 'playing' | 'muted' | 'error'>('loading');
  useEffect(() => {
    const v = ref.current; if (!v) return;
    let destroy: (() => void) | undefined;
    let cancelled = false;
    setState('loading');
    // 소리 있게 먼저 — 브라우저가 막으면 소리 없이 틀고 [소리 켜기] 를 보여 준다
    const start = () => {
      v.muted = false;
      v.play().then(() => !cancelled && setState('playing')).catch((e) => {
        if (cancelled) return;
        if (e?.name === 'NotAllowedError') { v.muted = true; v.play().then(() => setState('muted')).catch(() => setState('error')); }
        else setState('error');
      });
    };
    import('hls.js').then(({ default: Hls }) => {
      if (cancelled) return;
      if (!Hls.isSupported()) {
        if (v.canPlayType('application/vnd.apple.mpegurl')) { v.src = src; start(); } else setState('error');
        return;
      }
      const hls = new Hls({ maxBufferLength: 20, capLevelToPlayerSize: true });
      hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal && !cancelled) setState('error'); });
      hls.loadSource(src);
      hls.attachMedia(v);
      hls.on(Hls.Events.MANIFEST_PARSED, start);
      destroy = () => hls.destroy();
    }).catch(() => setState('error'));
    return () => { cancelled = true; destroy?.(); v.pause(); v.removeAttribute('src'); v.load(); };
  }, [src]);
  return (
    <div className="relative aspect-video bg-black">
      <video ref={ref} playsInline controls className="w-full h-full block" title={title} />
      {state === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none" role="status">
          <LoaderCircle size={22} aria-hidden="true" className="animate-spin text-zinc-300" /><span className="sr-only">{t('연결 중')}</span>
        </div>
      )}
      {state === 'muted' && (
        <button type="button" onClick={() => { const v = ref.current; if (v) { v.muted = false; setState('playing'); } }}
          className="absolute top-2 left-2 h-9 px-3 flex items-center gap-1.5 rounded-lg bg-black/70 text-[12px] text-zinc-100 hover:bg-black/85 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
          <Volume2 size={14} aria-hidden="true" />{t('소리 켜기')}
        </button>
      )}
      {state === 'error' && (
        <div role="alert" className="absolute inset-0 flex items-center justify-center bg-black/75 px-6 text-center text-[12px] text-zinc-300">
          {t('지금 이 채널을 열 수 없습니다 — 방송이 잠시 끊겼거나 나라 제한일 수 있습니다. 다른 채널을 골라 보세요.')}
        </div>
      )}
    </div>
  );
}

export default function NewsTvPlayer() {
  useLang();
  const cur = useNewsTvStore((s) => s.current);
  const select = useNewsTvStore((s) => s.select);
  const w = useBoxWidth();
  // 접으면 영상은 숨기고 소리는 계속(라디오 창과 같은 동작)
  const [mini, setMini] = useState(false);
  useEffect(() => {
    if (!cur) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('[data-side-card]')) select(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cur, select]);
  if (!cur) return null;
  const sub = [countryKo({ cc: cur.cc, cn: cur.cc }), cur.yt ? t('유튜브 공식 생방송') : cur.q].filter(Boolean).join(' · ');
  return (
    <div role="dialog" aria-label={t('뉴스 보기 — {name}', { name: cur.n })}
      className="fixed z-[45] left-2 right-2 bottom-[5.5rem] md:left-auto md:right-4 md:bottom-24 md:w-[420px]
        rounded-2xl overflow-hidden border border-white/15 bg-zinc-950/95 backdrop-blur-xl shadow-2xl">
      <div className="flex items-center gap-2 pl-4 pr-2 pt-2 pb-1">
        <Tv size={16} aria-hidden="true" className="text-sky-300 shrink-0" />
        <h2 className="text-[14px] font-semibold text-zinc-50 shrink-0">{t('뉴스')}</h2>
        <span className="inline-flex items-center gap-1 px-1.5 py-px rounded text-[10.5px] font-semibold bg-red-500/90 text-white shrink-0">
          <span aria-hidden="true" className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />{t('실시간')}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-[13px] font-semibold text-zinc-50 truncate" title={cur.n}>{cur.n}</span>
          <span className="block text-[11px] text-zinc-400 truncate">{sub}</span>
        </span>
        <button type="button" onClick={() => setMini(!mini)} aria-expanded={!mini} aria-label={mini ? t('뉴스 영상 펼치기') : t('뉴스 영상 접기 — 소리는 계속 나옵니다')} className={BTN}>
          {mini ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}
        </button>
        {cur.hp && (
          <a href={cur.yt ? `https://www.youtube.com/watch?v=${cur.yt}` : cur.hp} target="_blank" rel="noopener noreferrer"
            aria-label={t(cur.yt ? '{name} 유튜브에서 열기 (새 창)' : '{name} 누리집에서 열기 (새 창)', { name: cur.n })} title={cur.yt ? t('유튜브에서 보기') : t('방송사 누리집')} className={BTN}>
            <ExternalLink size={16} aria-hidden="true" />
          </a>
        )}
        <button type="button" onClick={() => select(null)} aria-label={t('뉴스 창 닫기')} className={BTN}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      <div className={mini ? 'h-0 overflow-hidden' : ''}>
      {cur.yt
        ? <YouTubeLive key={cur.yt} videoId={cur.yt} width={w} height={Math.round((w * 9) / 16)} title={cur.n} />
        : <HlsNews key={cur.id} src={newsTvPlayUrl(cur)} title={cur.n} />}
      </div>
    </div>
  );
}
