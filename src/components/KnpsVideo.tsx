import { useEffect, useId, useState } from 'react';
import { t, useLang } from '@/i18n/publicI18n';

/**
 * 국립공원공단 실시간 카메라 — 공단은 WebRTC(Unreal Media Server)로만 내보내고, 플레이어 페이지는 끼워넣기를 막는다(X-Frame-Options).
 * 그래서 페이지 대신 공단이 공개한 재생 스크립트(live.knps.or.kr, CORS 허용)를 불러 영상만 받는다 — 공단 페이지와 같은 호출.
 */
const SCRIPTS = ['https://live.knps.or.kr/play/rtc/webrtcadapter.js', 'https://live.knps.or.kr/play/rtc/unrealwebrtcplayer_knps.js'];
// WebRTC 는 연결이 멈춰도 오류를 내지 않아 '불러오는 중'이 끝없이 남는다 → 이 시간 안에 안 나오면 실패로 본다
const TIMEOUT_MS = 15000;
let loading: Promise<void> | null = null;
function loadPlayer(): Promise<void> {
  if (!loading) {
    loading = SCRIPTS.reduce((p, src) => p.then(() => new Promise<void>((ok, fail) => {
      const s = document.createElement('script');
      s.src = src; s.onload = () => ok(); s.onerror = () => fail(new Error(src));
      document.head.appendChild(s);
    })), Promise.resolve()).catch((e) => { loading = null; throw e; });
  }
  return loading;
}
type Player = { Play: () => void; Stop: () => void };

export default function KnpsVideo({ alias, width, height, title }: { alias: string; width: number; height: number; title: string }) {
  useLang();
  const id = `knps-${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const [err, setErr] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let player: Player | null = null, dead = false;
    setErr(false); setPlaying(false);
    const timer = window.setTimeout(() => { if (!dead) setErr(true); }, TIMEOUT_MS);
    loadPlayer().then(() => {
      if (dead) return;
      const Ctor = (window as unknown as { UnrealWebRTCPlayer: new (...a: unknown[]) => Player }).UnrealWebRTCPlayer;
      player = new Ctor(id, alias, '', 'live.knps.or.kr', '448', true, true, 'tcp');
      player.Play();
    }).catch(() => !dead && setErr(true));
    return () => { dead = true; window.clearTimeout(timer); try { player?.Stop(); } catch { /* 이미 끊김 */ } };
  }, [alias, id, attempt]);
  return (
    <div className="relative bg-black" style={{ width, height }}>
      <video id={id} autoPlay muted playsInline title={title} className="block w-full h-full object-contain"
        onPlaying={() => { setPlaying(true); setErr(false); }} />
      {!playing && !err && (
        <div className="pointer-events-none absolute left-2 bottom-2 rounded bg-black/60 px-2 py-0.5 text-[11px] text-zinc-200 font-sans">{t('영상 불러오는 중…')}</div>
      )}
      {err && !playing && (
        <div role="alert" className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 px-4 text-center text-[11px] text-zinc-300 font-sans">
          {t('영상을 불러오지 못했습니다 — 잠시 뒤 다시 열어 보세요')}
          <button type="button" onClick={() => setAttempt((n) => n + 1)}
            className="h-8 px-3 rounded-lg bg-zinc-800 text-zinc-100 hover:bg-zinc-700 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">{t('다시 시도')}</button>
        </div>
      )}
      <div className="pointer-events-none absolute top-2 left-2 text-[10px] px-2 py-0.5 rounded bg-black/60 text-zinc-200 font-sans">{t('국립공원 실시간')}</div>
    </div>
  );
}
