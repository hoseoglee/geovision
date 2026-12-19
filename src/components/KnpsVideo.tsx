import { useEffect, useId, useState } from 'react';
import { t, useLang } from '@/i18n/publicI18n';

/**
 * 국립공원공단 실시간 카메라 — 공단은 WebRTC(Unreal Media Server)로만 내보내고, 플레이어 페이지는 끼워넣기를 막는다(X-Frame-Options).
 * 그래서 페이지 대신 공단이 공개한 재생 스크립트(live.knps.or.kr, CORS 허용)를 불러 영상만 받는다 — 공단 페이지와 같은 호출.
 */
const SCRIPTS = ['https://live.knps.or.kr/play/rtc/webrtcadapter.js', 'https://live.knps.or.kr/play/rtc/unrealwebrtcplayer_knps.js'];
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
  useEffect(() => {
    let player: Player | null = null, dead = false;
    setErr(false); setPlaying(false);
    loadPlayer().then(() => {
      if (dead) return;
      const Ctor = (window as unknown as { UnrealWebRTCPlayer: new (...a: unknown[]) => Player }).UnrealWebRTCPlayer;
      player = new Ctor(id, alias, '', 'live.knps.or.kr', '448', true, true, 'tcp');
      player.Play();
    }).catch(() => !dead && setErr(true));
    return () => { dead = true; try { player?.Stop(); } catch { /* 이미 끊김 */ } };
  }, [alias, id]);
  return (
    <div className="relative bg-black" style={{ width, height }}>
      <video id={id} autoPlay muted playsInline title={title} className="block w-full h-full object-contain"
        onPlaying={() => setPlaying(true)} onError={() => setErr(true)} />
      {!playing && !err && (
        <div className="pointer-events-none absolute left-2 bottom-2 rounded-full bg-black/60 px-2.5 py-1 text-[11px] text-white/80">{t('영상 불러오는 중…')}</div>
      )}
      {err && <div className="absolute inset-0 grid place-items-center text-sm text-white/70">{t('영상을 불러오지 못했습니다')}</div>}
    </div>
  );
}
