import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, RefreshCw, ShieldAlert, ShieldCheck, ShieldQuestion, X } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

// 노출된 내 카메라 점검 (2026-12-12)
// Insecam 같은 사이트가 남의 카메라를 찾는 방법(인터넷 전체를 훑어 열린 카메라 수집)을 '내 집 주소'에만 되짚어 본다.
// 서버: server/exposure.mjs · 집 스캔: scripts/exposure-scan.py(6시간마다)

type Port = { port: number; label: string; risk: 'high' | 'check' | 'expected' };
type Side = { ip: string; ports: Port[]; camCpes: string[]; vulns: string[]; lookupOk: boolean; lookupError?: string };
interface Result {
  level: 'safe' | 'check' | 'danger' | 'unknown';
  scannedAt: number | null;
  home: Side | null;
  upnp: { responded: boolean; mappings: { externalPort: number; protocol: string; internalClient: string; internalPort: number; description: string }[]; error?: string };
  lan: { ip: string; ports: number[]; banner: string; likelyCamera: boolean; isGateway: boolean; exposedVia: string[] }[];
  lanDevices: number | null;
  here: { kind: 'home' | 'private' } | ({ kind: 'other' } & Side);
}

const LEVEL = {
  safe: { icon: ShieldCheck, color: 'text-emerald-300', box: 'border-emerald-400/40 bg-emerald-500/10', title: '안전합니다', desc: '밖(인터넷)에서 들여다볼 수 있는 카메라가 발견되지 않았습니다.' },
  check: { icon: ShieldQuestion, color: 'text-amber-300', box: 'border-amber-300/40 bg-amber-400/10', title: '확인이 필요합니다', desc: '카메라는 아니지만 밖에서 열려 있는 문이 있습니다. 아래 목록을 확인해 주세요.' },
  danger: { icon: ShieldAlert, color: 'text-[#ff6b61]', box: 'border-[#ff453a]/50 bg-[#ff453a]/10', title: '카메라가 밖에서 보일 수 있습니다', desc: '카메라용 통로가 인터넷 쪽으로 열려 있습니다. 아래 "고치는 방법"을 따라 닫아 주세요.' },
  unknown: { icon: ShieldQuestion, color: 'text-zinc-300', box: 'border-white/15 bg-white/[0.04]', title: '아직 점검 전입니다', desc: '집 네트워크 점검은 6시간마다 자동으로 돌아갑니다. 잠시 후 다시 열어 주세요.' },
} as const;

const RISK_STYLE = { high: 'text-[#ff6b61]', check: 'text-amber-300', expected: 'text-zinc-400' };
const RISK_TEXT = { high: '위험 — 카메라용', check: '확인 필요', expected: '정상 — 이 서버(Hermes)' };

function ago(ms: number) {
  const m = Math.round((Date.now() - ms) / 60_000);
  if (m < 1) return '방금';
  if (m < 60) return `${m}분 전`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}시간 전` : `${Math.round(h / 24)}일 전`;
}

function PortList({ side }: { side: Side }) {
  if (!side.lookupOk) return <p className="text-[12px] text-zinc-400">외부 기록을 가져오지 못했습니다({side.lookupError}). [다시 점검]을 눌러 주세요.</p>;
  if (side.ports.length === 0) return <p className="text-[12px] text-zinc-300">밖에서 열린 문이 기록되어 있지 않습니다.</p>;
  return (
    <ul className="space-y-1">
      {side.ports.map((p) => (
        <li key={p.port} className="flex items-baseline gap-2 text-[12.5px]">
          <span className="font-mono text-zinc-200 w-12 shrink-0">{p.port}</span>
          <span className="text-zinc-300 flex-1">{p.label}</span>
          <span className={`text-[11.5px] ${RISK_STYLE[p.risk]}`}>{RISK_TEXT[p.risk]}</span>
        </li>
      ))}
      {side.camCpes.length > 0 && <li className="text-[12px] text-[#ff6b61]">카메라 장비로 식별됨: {side.camCpes.join(', ')}</li>}
      {side.vulns.length > 0 && <li className="text-[12px] text-amber-300">알려진 보안 약점 {side.vulns.length}건: {side.vulns.slice(0, 5).join(', ')}</li>}
    </ul>
  );
}

export default function ExposureCheckPanel() {
  const open = useAppStore((s) => s.exposureOpen);
  const setOpen = useAppStore((s) => s.setExposureOpen);
  const [data, setData] = useState<Result | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [more, setMore] = useState(false);

  const load = useCallback(async () => {
    setState('loading');
    try {
      const r = await fetch(`${import.meta.env.BASE_URL}api/exposure`, { cache: 'no-store' });
      if (!r.ok) throw new Error(String(r.status));
      setData(await r.json());
      setState('ready');
    } catch { setState('error'); }
  }, []);

  useEffect(() => { if (open) load(); }, [open, load]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  if (!open) return null;
  const lv = LEVEL[data?.level ?? 'unknown'];
  const Icon = lv.icon;
  const cams = data?.lan.filter((c) => c.likelyCamera) ?? [];

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="exposure-title"
      className="fixed inset-0 z-[70] flex items-end md:items-center justify-center bg-black/50" onClick={() => setOpen(false)}>
      <div onClick={(e) => e.stopPropagation()}
        className="w-full md:w-[440px] max-h-[86vh] m-2 rounded-2xl bg-zinc-900 border border-white/10 shadow-2xl flex flex-col">
        <div className="flex items-center gap-2 px-4 pt-3.5 pb-2">
          <ShieldCheck size={16} className="text-sky-300" aria-hidden="true" />
          <h2 id="exposure-title" className="text-[14.5px] font-semibold text-zinc-50 flex-1">내 카메라 노출 점검</h2>
          <button type="button" onClick={load} disabled={state === 'loading'} aria-label="결과 새로고침" title="결과 새로고침 — 점검은 6시간마다 자동"
            className="p-1.5 rounded-lg text-zinc-300 hover:bg-white/10 disabled:opacity-40 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
            <RefreshCw size={15} className={state === 'loading' ? 'animate-spin' : ''} aria-hidden="true" />
          </button>
          <button type="button" autoFocus onClick={() => setOpen(false)} aria-label="닫기"
            className="p-1.5 rounded-lg text-zinc-300 hover:bg-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto px-4 pb-4 space-y-3">
          {state === 'loading' && !data && <p className="text-[13px] text-zinc-300 py-6 text-center">집 주소가 밖에서 어떻게 보이는지 확인하고 있습니다…</p>}
          {state === 'error' && (
            <div className="py-4 text-center space-y-2">
              <p className="text-[13px] text-zinc-300">점검 결과를 가져오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.</p>
              <button type="button" onClick={load} className="px-3 py-1.5 rounded-lg border border-white/15 text-[12.5px] text-zinc-100">다시 불러오기</button>
            </div>
          )}

          {data && (
            <>
              {/* 1. 결론 */}
              <div className={`rounded-xl border p-3 ${lv.box}`}>
                <p className={`flex items-center gap-1.5 text-[14px] font-semibold ${lv.color}`}><Icon size={16} aria-hidden="true" />{lv.title}</p>
                <p className="text-[12.5px] text-zinc-200 mt-1 leading-relaxed">{lv.desc}</p>
              </div>

              {/* 2. 쉬운 요약 세 줄 */}
              <ul className="space-y-2 text-[12.5px] text-zinc-200 leading-relaxed">
                <li>
                  <span className="text-zinc-400">집 안 카메라 · </span>
                  {cams.length === 0
                    ? <>집 와이파이에서 카메라를 찾지 못했습니다{data.lanDevices ? ` (기기 ${data.lanDevices}대 확인)` : ''}.</>
                    : <>카메라로 보이는 기기 {cams.length}대 — {cams.some((c) => c.exposedVia.length) ? <b className="text-[#ff6b61]">밖으로 연결된 것이 있습니다</b> : '밖으로 연결된 것은 없습니다'}.</>}
                </li>
                <li>
                  <span className="text-zinc-400">공유기 자동 문 열기(UPnP) · </span>
                  {!data.upnp.responded ? '꺼져 있거나 응답하지 않습니다 — 안전한 상태입니다.'
                    : data.upnp.mappings.length === 0 ? '켜져 있지만 열린 문은 없습니다.'
                    : <b className="text-amber-300">{data.upnp.mappings.length}개 문이 열려 있습니다.</b>}
                </li>
                <li>
                  <span className="text-zinc-400">인터넷에서 본 집 주소 · </span>
                  {data.home ? (data.home.ports.filter((p) => p.risk !== 'expected').length === 0 && data.home.camCpes.length === 0
                    ? '이 서버 말고 열린 문이 없습니다.'
                    : <b className="text-amber-300">아래 목록을 확인해 주세요.</b>) : '아직 확인 전입니다.'}
                </li>
              </ul>

              {data.scannedAt && <p className="text-[11px] text-zinc-500">집 네트워크 점검: {ago(data.scannedAt)} · 6시간마다 자동</p>}

              {/* 3. 자세히 */}
              <button type="button" aria-expanded={more} onClick={() => setMore((v) => !v)}
                className="w-full flex items-center justify-between py-1.5 text-[12.5px] text-zinc-300 border-t border-white/10 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 rounded">
                좀 더 자세히 <ChevronDown size={14} className={`transition-transform ${more ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              {more && (
                <div className="space-y-3">
                  {data.home && (
                    <section>
                      <h3 className="text-[12px] font-semibold text-zinc-300 mb-1">집 주소 {data.home.ip} 에서 밖으로 열린 문</h3>
                      <PortList side={data.home} />
                    </section>
                  )}
                  {data.here.kind === 'other' && (
                    <section>
                      <h3 className="text-[12px] font-semibold text-zinc-300 mb-1">지금 접속한 곳 {data.here.ip}</h3>
                      <p className="text-[11.5px] text-zinc-500 mb-1">집이 아닌 곳(회사·카페 등)의 주소입니다. 여기 카메라가 있다면 참고하세요.</p>
                      <PortList side={data.here} />
                    </section>
                  )}
                  {data.upnp.mappings.length > 0 && (
                    <section>
                      <h3 className="text-[12px] font-semibold text-zinc-300 mb-1">공유기가 자동으로 열어 둔 문</h3>
                      <ul className="space-y-0.5 text-[12px] text-zinc-300">
                        {data.upnp.mappings.map((m, i) => <li key={i} className="font-mono">{m.externalPort}/{m.protocol} → {m.internalClient}:{m.internalPort} <span className="font-sans text-zinc-500">{m.description}</span></li>)}
                      </ul>
                    </section>
                  )}
                  {data.lan.length > 0 && (
                    <section>
                      <h3 className="text-[12px] font-semibold text-zinc-300 mb-1">집 안에서 찾은 영상 장비</h3>
                      <ul className="space-y-1 text-[12px] text-zinc-300">
                        {data.lan.map((c) => (
                          <li key={c.ip}>
                            <span className="font-mono">{c.ip}</span> · 포트 {c.ports.join(', ')}{c.banner && ` · ${c.banner}`}
                            {c.exposedVia.length > 0 && <span className="text-[#ff6b61]"> · 밖으로 열림({c.exposedVia.join(', ')})</span>}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  <section>
                    <h3 className="text-[12px] font-semibold text-zinc-300 mb-1">고치는 방법</h3>
                    <ol className="list-decimal ml-4 space-y-1 text-[12px] text-zinc-300 leading-relaxed">
                      <li>카메라 관리자 비밀번호를 처음 설정된 값에서 바꿉니다. Insecam 은 기본 비밀번호 그대로인 카메라를 모읍니다.</li>
                      <li>공유기 설정(보통 192.168.0.1)에서 <b>포트 포워딩</b>에 카메라 주소가 있으면 지우고, <b>UPnP</b> 를 끕니다.</li>
                      <li>밖에서 볼 때는 제조사 앱(클라우드 연결)이나 Tailscale 처럼 문을 열지 않는 방법을 씁니다.</li>
                      <li>카메라·녹화기 펌웨어를 최신으로 올립니다.</li>
                    </ol>
                    <p className="text-[11px] text-zinc-500 mt-1.5">점검은 내 집 주소와 지금 접속한 주소만 봅니다. 외부 기록은 Shodan InternetDB(인터넷 전체를 훑은 공개 기록)를 조회만 합니다.</p>
                  </section>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
