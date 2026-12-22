import { useEffect, useState } from 'react';
import { camName } from '@/i18n/camNames';
import type { CCTVData } from '@/providers/CCTVProvider';
import HlsVideo from './HlsVideo';
import { PUBLIC } from '@/publicMode';
import { t, useLang } from '@/i18n/publicI18n';
import YouTubeLive from './YouTubeLive';

/** 원본 사이트에서만 보이던 카메라의 실제 영상(2026-12-13) — 서버가 원본 페이지에서 영상 주소를 찾아 중계한다(server/camstream.mjs).
 *  글자 읽기로 못 찾으면 서버 옆 실제 브라우저(scripts/cam-sniff.mjs)가 페이지를 열어 찾는다 → 그동안은 'pending'(몇 초 뒤 다시 물음).
 *  그래도 영상 주소가 없으면 'shot' = 브라우저가 플레이어 화면을 몇 초마다 찍어 보내는 화면 중계. */
type OriginStream = { type: 'hls'; url: string } | { type: 'youtube'; id: string } | { type: 'mp4' | 'image' | 'mjpeg' | 'shot'; url: string }
  | { type: 'pending'; reason?: string } | { type: 'none'; reason?: string };
const streamCache = new Map<string, { at: number; p: Promise<OriginStream> }>();
function originStream(page: string): Promise<OriginStream> {
  const hit = streamCache.get(page);
  // 영상 주소에 붙은 토큰이 몇 분 뒤 만료될 수 있어 1분만 기억한다
  if (hit && Date.now() - hit.at < 60_000) return hit.p;
  const p = fetch(`${import.meta.env.BASE_URL}api/cctv/stream?page=${encodeURIComponent(page)}`)
    .then((r) => (r.ok ? r.json() : { type: 'none' }) as Promise<OriginStream>)
    .catch(() => ({ type: 'none' }) as OriginStream);
  streamCache.set(page, { at: Date.now(), p });
  p.then((r) => { if (r.type === 'pending') streamCache.delete(page); });
  return p;
}
/** 브라우저가 찾는 동안 3초 간격으로 다시 묻는다(최대 약 60초) */
async function originStreamWait(page: string, alive: () => boolean): Promise<OriginStream> {
  for (let i = 0; i < 20 && alive(); i++) {
    const r = await originStream(page);
    if (r.type !== 'pending') return r;
    await new Promise((ok) => setTimeout(ok, 3000));
  }
  return { type: 'none', reason: '시간 초과' };
}
/** 관광 웹캠(EarthCam·Skyline·색인 사이트)이나 사진 없이 페이지만 있는 카메라만 찾아본다 — 도로청 교통 카메라는 원래 사진이다 */
// 공개판엔 원본 페이지를 대신 읽어 줄 서버가 없다 → 사진 + [원본 사이트에서 보기]
const tryOrigin = (c: CCTVData) => !PUBLIC && !!c.pageUrl && !c.videoUrl && (c.source === 'skyline' || c.source === 'earthcam' || !c.imageUrl);

/** 정지화면 CCTV(공공 교통 카메라·EarthCam·Skyline) — 30초마다 새 사진을 받는다.
 *  런던 TfL 처럼 짧은 영상 조각이 있으면 영상을 반복 재생한다.
 *  EarthCam·Skyline 등은 원본 페이지의 실제 영상을 서버가 찾아 중계하면 그 영상을, 못 찾으면 사진 + [원본 사이트에서 보기]. */
export default function SnapshotView(props: { cctv: CCTVData; width: number; height: number; /** 동시 보기일 때 새로 받는 간격 배수 */ refreshMul?: number }) {
  useLang();
  const { cctv, width, height } = props;
  const [stream, setStream] = useState<OriginStream | null>(null);
  const want = tryOrigin(cctv);
  useEffect(() => {
    setStream(null);
    if (!want || !cctv.pageUrl) return;
    let alive = true;
    originStreamWait(cctv.pageUrl, () => alive).then((r) => { if (alive) setStream(r); });
    return () => { alive = false; };
  }, [cctv.id, cctv.pageUrl, want]);

  if (stream && stream.type !== 'none' && stream.type !== 'pending') {
    const base = import.meta.env.BASE_URL;
    return (
      <div className="relative" style={{ width, height }}>
        {stream.type === 'hls' ? <HlsVideo key={cctv.id} src={`${base}${stream.url}`} width={width} height={height} title={`CCTV: ${camName(cctv)}`} />
          : stream.type === 'youtube' ? <YouTubeLive key={cctv.id} videoId={stream.id} width={width} height={height} title={`CCTV: ${camName(cctv)}`} />
          : stream.type === 'mp4' ? <video key={cctv.id} src={`${base}${stream.url}`} autoPlay loop playsInline controls className="block object-contain bg-black" style={{ width, height }} />
          : <RefreshImage key={cctv.id} src={`${base}${stream.url}`} every={stream.type === 'shot' ? 2500 : stream.type === 'mjpeg' ? 0 : 20_000} width={width} height={height} alt={camName(cctv)}
              note={stream.type === 'shot' ? t('화면 중계 · 원본 플레이어를 몇 초마다 찍어 보여 줍니다') : stream.type === 'image' ? t('원본 사이트 사진 · 20초마다 새로 받음') : undefined} />}
        <div className="pointer-events-none absolute bottom-2 left-2 text-[9px] px-1.5 py-0.5 rounded bg-black/65 text-zinc-200">
          {t('{p} 제공', { p: t(cctv.provider || cctv.source) })}
        </div>
        {cctv.pageUrl && (
          <a href={cctv.pageUrl} target="_blank" rel="noopener noreferrer"
            className="absolute top-2 right-2 text-[10.5px] px-2 py-0.5 rounded bg-black/65 text-zinc-200 hover:bg-black/80 hover:text-white">
            {t('원본')} ↗
          </a>
        )}
      </div>
    );
  }
  return <Snapshot {...props} finding={want && stream === null} />;
}

/** 몇 초마다 새로 받는 사진(화면 중계·사진형 웹캠). every=0 이면 MJPEG 처럼 한 번 열어 두면 계속 바뀌는 주소 */
function RefreshImage({ src, every, width, height, alt, note }: { src: string; every: number; width: number; height: number; alt: string; note?: string }) {
  const [shown, setShown] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [waiting, setWaiting] = useState(true);
  useEffect(() => {
    if (!every) { setShown(src); setWaiting(false); return; }
    let alive = true;
    // 다음 사진을 미리 받아 다 받은 뒤에 바꿔 끼운다 — 깜빡임 없이. 202(아직 준비 중)면 빈 사진이 오므로 무시
    const url = `${src}${src.includes('?') ? '&' : '?'}t=${Date.now()}`;
    fetch(url).then(async (r) => {
      if (!alive) return;
      if (r.status === 200) { const b = URL.createObjectURL(await r.blob()); setShown((old) => { if (old?.startsWith('blob:')) URL.revokeObjectURL(old); return b; }); setWaiting(false); }
    }).catch(() => {}).finally(() => { if (alive) setTimeout(() => alive && setTick((n) => n + 1), every); });
    return () => { alive = false; };
  }, [src, every, tick]);
  useEffect(() => () => { if (shown?.startsWith('blob:')) URL.revokeObjectURL(shown); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      {shown ? <img src={shown} alt={alt} className="block object-contain bg-black" style={{ width, height }} />
        : <div className="flex items-center justify-center bg-zinc-900 text-[13px] text-zinc-300" style={{ width, height }} aria-live="polite">{waiting ? t('원본 화면을 불러오는 중입니다…') : ''}</div>}
      {note && <div className="pointer-events-none absolute top-2 left-2 text-[9px] px-1.5 py-0.5 rounded bg-black/65 text-zinc-200">{note}</div>}
    </>
  );
}

function Snapshot({ cctv, width, height, refreshMul = 1, finding }: { cctv: CCTVData; width: number; height: number; refreshMul?: number; finding: boolean }) {
  const every = 30_000 * refreshMul;
  // 크게 보기에서 칸 비율이 영상(16:9)과 많이 다르면 잘리지 않게 전체를 보인다(폰 세로)
  const fit = Math.abs(width / height - 16 / 9) > 0.15 ? 'object-contain' : 'object-cover';
  const [tick, setTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const [useVideo, setUseVideo] = useState(!!cctv.videoUrl);
  useEffect(() => {
    setFailed(false); setUseVideo(!!cctv.videoUrl);
    // 안 보이는 탭에서는 새 사진을 받지 않는다(데이터·배터리)
    const t = setInterval(() => { if (!document.hidden) setTick((n) => n + 1); }, every);
    return () => clearInterval(t);
  }, [cctv.id, cctv.videoUrl, every]);

  // 사이트 쪽 캐시를 피하려고 주소 끝에 시각을 붙인다(Skyline 대표 사진은 하루 단위라 붙이지 않는다)
  const bust = cctv.source === 'skyline' ? '' : `${cctv.imageUrl?.includes('?') ? '&' : '?'}t=${Math.floor(Date.now() / every)}`;
  const src = `${cctv.imageUrl}${bust}`;
  const label = finding ? t('실제 영상을 찾는 중…') : cctv.source === 'skyline' ? t('사이트 대표 사진 · 실제 영상은 원본에서') : cctv.source === 'earthcam' ? t('정지화면 · 실제 영상은 원본에서') : useVideo ? t('최근 영상 조각 · 몇 분마다 갱신') : t('정지화면 · {n}초마다 새로 받음', { n: every / 1000 });

  // 사진 없이 공식 페이지로만 볼 수 있는 카메라(예: 스페이스니들 PanoCam)
  if (!cctv.imageUrl && !cctv.videoUrl && cctv.pageUrl) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-6 text-center bg-zinc-900" style={{ width, height }}>
        <p className="text-[13px] text-zinc-200" aria-live="polite">{finding ? t('원본 사이트에서 실제 영상을 찾는 중입니다… (길면 1분)') : t('이 카메라는 {p} 페이지에서만 볼 수 있습니다.', { p: cctv.provider || t('원본') })}</p>
        {/* 사이트가 끼워넣기를 막아 두었으므로 작은 별도 창으로 연다(창이 막히면 새 탭) */}
        <a href={cctv.pageUrl} target="_blank" rel="noopener noreferrer"
          onClick={(e) => { if (window.open(cctv.pageUrl, `cam-${cctv.id}`, 'popup,width=1100,height=760')) e.preventDefault(); }}
          className="text-[13px] px-3 py-1.5 rounded-lg bg-emerald-600/90 text-white hover:bg-emerald-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300">
          {t('별도 창으로 보기')} ↗
        </a>
      </div>
    );
  }

  return (
    <div className="relative" style={{ width, height }}>
      {useVideo && cctv.videoUrl ? (
        <video key={`${cctv.id}-${tick}`} src={cctv.videoUrl} autoPlay muted loop playsInline
          className={`block bg-black ${fit}`} style={{ width, height }} onError={() => setUseVideo(false)} />
      ) : !failed ? (
        <img key={`${cctv.id}-${tick}`} src={src} alt={camName(cctv)} referrerPolicy="no-referrer"
          className={`block bg-black ${fit}`} style={{ width, height }} onError={() => setFailed(true)} />
      ) : (
        <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-zinc-400 text-xs">
          <span>{t('사진을 불러오지 못했습니다.')}</span>
          <button className="px-2 py-1 rounded border border-zinc-600 hover:bg-zinc-800" onClick={() => { setFailed(false); setTick((n) => n + 1); }}>{t('다시 불러오기')}</button>
        </div>
      )}
      <div className="pointer-events-none absolute top-2 left-2 text-[11px] px-2 py-0.5 rounded bg-black/70 text-zinc-100">
        {label} · {t(cctv.provider || cctv.source)}
      </div>
      {cctv.pageUrl && (
        <a href={cctv.pageUrl} target="_blank" rel="noopener noreferrer"
          className="absolute bottom-2 right-2 text-[11px] px-2.5 py-1 rounded bg-emerald-600/90 text-white hover:bg-emerald-500">
          {t('원본 사이트에서 보기')} ↗
        </a>
      )}
    </div>
  );
}
