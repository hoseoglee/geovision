import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { Check, ChevronDown, Lock, ChevronLeft, ChevronRight, History, Star, Video, X } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';
import { useCorrelationStore } from '@/store/useCorrelationStore';
import { useDarkVesselStore } from '@/store/useDarkVesselStore';
import { useIntelStore } from '@/store/useIntelStore';
import { NewsClusterButton } from './NewsClusterTimelapse';
import { OilPricePanelToggle } from './OilPricePanel';
import { BeforeAfterToggle } from './BeforeAfterSlider';
import { GROUPS as LAYER_GROUPS, keyHint } from './LayerSelector';
import HeatmapControls from './HeatmapControls';
import FilterControls from './FilterControls';
import Legend from './Legend';
import { OVERLAYS } from './OverlaySelector';
import { fetchFeedStatus, type FeedStatusEntry } from '@/providers/feedClient';
import { LAYER_FEED } from '@/providers/IntelFeedsProvider';
import { GeofenceControls } from './GeofencePanel';
import { CCTV_KINDS } from '@/providers/CCTVProvider';
import { MeasurementControls } from './MeasurementPanel';
import { PUBLIC } from '@/publicMode';
import PublicAbout from './PublicAbout';
import PublicAccount from './PublicAccount';
import { useMe } from '@/lib/me';
const AdminPanel = lazy(() => import('./AdminPanel'));
import SuggestPlace from './SuggestPlace';
import AuditLog from './AuditLog';
import AnalyticsDashboard from './AnalyticsDashboard';
import { TopEventsLauncher } from './intel/TopEventsPanel';
import { LandmarksLauncher } from './intel/LandmarksCard';
import { FavoritesLauncher } from './intel/FavoritesCard';
import CyberKevPanel from './intel/CyberKevPanel';
import { MenuCardItem } from './intel/SideCard';
import { NewsRadioMenu } from './NewsRadioPanel';
import ErrorBoundary from './ErrorBoundary';
import { t, useLang } from '@/i18n/publicI18n';

/** 첫 화면에 보여줄 핵심 레이어 — 나머지는 "더 보기"의 전체 레이어 목록에서 */
const CORE_LAYERS: { id: string; label: string }[] = [
  { id: 'earthquakes', label: '세계 지진' },
  { id: 'gdacs', label: '세계 재난' },
  { id: 'outages', label: '인터넷 끊김' },
  { id: 'newsSpikes', label: '보도 급증' },
  { id: 'chokepointFlow', label: '해협 통항' },
  { id: 'outbreaks', label: '감염병' },
  { id: 'mil', label: '군용기' },
  { id: 'flights', label: '항공기' },
  { id: 'ships', label: '선박' },
];

/** '지도에 표시' 메뉴 줄 — 지금 켜진 것을 한 줄로 */
function LayersMenu() {
  const active = useAppStore((s) => s.activeLayers);
  const cctvOn = useAppStore((s) => s.activeOverlays.includes('cctv'));
  const overlays = useAppStore((s) => s.activeOverlays);
  const allLayers = LAYER_GROUPS.flatMap((g) => g.layers).filter((l) => !l.overlay);
  const on = [
    ...allLayers.filter((l) => active.includes(l.id)).map((l) => CORE_LAYERS.find((c) => c.id === l.id)?.label ?? l.label),
    ...(cctvOn ? ['CCTV'] : []),
    ...OVERLAYS.filter((o) => o.id !== 'cctv' && overlays.includes(o.id)).map((o) => o.label),
  ];
  return (
    <MenuCardItem
      id="layers"
      title="지도에 표시"
      badge={<span className="text-zinc-400">{on.length}개 켜짐</span>}
      line={on.length ? on.join(' · ') : '켜진 것이 없습니다 — 눌러서 고르세요'}
    >
      <CoreLayers />
      <MoreLayerChips />
      <div className="mt-4"><Legend /></div>
    </MenuCardItem>
  );
}

/** cctvOnly: 공개판 — 지진·항공기 같은 레이어 칩 없이 CCTV 칩만 */
function CoreLayers({ cctvOnly = false }: { cctvOnly?: boolean }) {
  useLang();
  const active = useAppStore((s) => s.activeLayers);
  const toggle = useAppStore((s) => s.toggleLayer);
  const cctvOn = useAppStore((s) => s.activeOverlays.includes('cctv'));
  const toggleOverlay = useAppStore((s) => s.toggleOverlay);
  const landmarkOnly = useAppStore((s) => s.cctvLandmarkOnly);
  const setLandmarkOnly = useAppStore((s) => s.setCctvLandmarkOnly);
  const landmarkOn = cctvOn && landmarkOnly;
  const cctvKinds = useAppStore((s) => s.cctvKinds);
  const toggleCctvKind = useAppStore((s) => s.toggleCctvKind);
  const onlyCctvKind = useAppStore((s) => s.onlyCctvKind);
  // 폰엔 마우스 올림이 없어 title 설명이 안 보인다 → 마지막으로 누른 종류의 설명을 칩 아래 한 줄로
  const [lastKind, setLastKind] = useState<string | null>(null);
  // 내 근처 CCTV 찾기는 2026-12-18 메뉴 밖(지도 위 버튼, NearbyCctvButton)으로 옮겼다
  return (
    <section aria-labelledby="core-layers-title">
      <h3 id="core-layers-title" className="sr-only">{t('지도에 표시')}</h3>
      <p className="text-[11px] text-zinc-500 mb-1.5">{t('눌러서 켜고 끕니다 · 켜진 항목은 흰색과 체크 표시')}</p>
      {/* 9개 칩이 3줄로 고르게 — flex-wrap 은 마지막 줄에 칩 하나만 남겨 균형이 깨졌다 */}
      <div className="grid grid-cols-3 gap-1.5">
        {(cctvOnly ? [] : CORE_LAYERS).map((l) => {
          const on = active.includes(l.id);
          return (
            <button
              key={l.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(l.id)}
              className={`px-1.5 py-1 rounded-full text-[12px] whitespace-nowrap text-center border transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                ${on ? 'bg-zinc-100 text-zinc-900 border-zinc-100' : 'bg-white/[0.04] text-zinc-300 border-white/15 hover:bg-white/10'}`}
            >
              <span className="inline-flex items-center gap-1">
                {on && <Check size={11} aria-hidden="true" />}
                {l.label}
              </span>
            </button>
          );
        })}
        {/* CCTV 는 예전에 "더 보기 > 전체 레이어" 깊숙이 있었다(2026-12-12 사용자 지적) → 첫 화면 칩으로 */}
        <button
          type="button"
          aria-pressed={cctvOn}
          onClick={() => toggleOverlay('cctv')}
          className={`col-span-2 px-1.5 py-1 rounded-full text-[12px] whitespace-nowrap text-center border transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
            ${cctvOn ? 'bg-zinc-100 text-zinc-900 border-zinc-100' : 'bg-white/[0.04] text-zinc-300 border-white/15 hover:bg-white/10'}`}
        >
          <span className="inline-flex items-center gap-1">
            {cctvOn ? <Check size={11} aria-hidden="true" /> : <Video size={12} aria-hidden="true" />}
            {t('CCTV 실시간 영상')}
          </span>
        </button>
        {/* 랜드마크를 비추는 CCTV 만(2026-12-12) — 지도에서는 금색 별·★ 이름으로 구분된다 */}
        <button
          type="button"
          aria-pressed={landmarkOn}
          onClick={() => setLandmarkOnly(!landmarkOn)}
          title={t('랜드마크를 비추는 CCTV 만 보기')}
          className={`px-1.5 py-1 rounded-full text-[12px] whitespace-nowrap text-center border transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
            ${landmarkOn ? 'bg-amber-300 text-zinc-900 border-amber-300' : 'bg-white/[0.04] text-amber-200 border-amber-300/40 hover:bg-white/10'}`}
        >
          <span className="inline-flex items-center gap-1">
            {landmarkOn ? <Check size={11} aria-hidden="true" /> : <Star size={12} aria-hidden="true" />}
            {t('랜드마크만')}
          </span>
        </button>
      </div>
      {/* CCTV 종류 고르기(2026-12-12) — 명소·교통·항만·전경·동물·날씨기타을 따로 켜고 끈다. 근처 목록에도 같이 적용 */}
      <div className="mt-1.5" role="group" aria-labelledby="cctv-kinds-title">
        <p id="cctv-kinds-title" className="text-[11px] text-zinc-400 mb-1">{t('CCTV 종류')} <span className="text-zinc-500">· {cctvOn ? t('보고 싶은 것만 켜 두세요') : t('CCTV 가 꺼져 있습니다 — 누르면 그 종류만 켜집니다')}</span></p>
        <div className="grid grid-cols-3 gap-1">
          {CCTV_KINDS.map((k) => {
            const on = cctvOn && cctvKinds.includes(k.id);
            return (
              <button
                key={k.id}
                type="button"
                aria-pressed={on}
                title={t(k.hint)}
                aria-label={t(on ? '{k} CCTV 끄기 — {h}' : '{k} CCTV 켜기 — {h}', { k: t(k.label), h: t(k.hint) })}
                onClick={() => { setLastKind(k.id); (cctvOn ? toggleCctvKind(k.id) : onlyCctvKind(k.id)); }}
                className={`px-1 py-1 rounded-full text-[12px] whitespace-nowrap text-center border transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300
                  ${on ? 'bg-zinc-100 text-zinc-900 border-zinc-100' : `bg-white/[0.04] border-white/15 hover:bg-white/10 ${cctvOn ? 'text-zinc-300' : 'text-zinc-500'}`}`}
              >
                <span className="inline-flex items-center gap-1">
                  {on && <Check size={11} aria-hidden="true" />}
                  {t(k.label)}
                </span>
              </button>
            );
          })}
        </div>
        {(() => {
          const shown = CCTV_KINDS.find((k) => k.id === lastKind) ?? (cctvOn && cctvKinds.length === 1 ? CCTV_KINDS.find((k) => k.id === cctvKinds[0]) : undefined);
          return shown ? (
            <p className="mt-1 text-[10.5px] leading-snug text-zinc-500" aria-live="polite">{t(shown.label)} — {t(shown.hint)}</p>
          ) : null;
        })()}
      </div>
    </section>
  );
}

const CHIP = 'px-1.5 py-1 rounded-full text-[12px] whitespace-nowrap text-center border transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300';
const CHIP_ON = 'bg-zinc-100 text-zinc-900 border-zinc-100';
const CHIP_OFF = 'bg-white/[0.04] text-zinc-300 border-white/15 hover:bg-white/10';

/** 예전 '더 보기 > 전체 레이어'(체크박스 목록)를 '지도에 표시' 와 같은 칩으로 합친 것(2026-12-12 사용자 요청) */
function MoreLayerChips() {
  const active = useAppStore((s) => s.activeLayers);
  const toggle = useAppStore((s) => s.toggleLayer);
  const overlays = useAppStore((s) => s.activeOverlays);
  const toggleOverlay = useAppStore((s) => s.toggleOverlay);
  const counts = useAppStore((s) => s.dataCounts);
  const [status, setStatus] = useState<Record<string, FeedStatusEntry> | null>(null);
  // 폰엔 마우스 올림 설명이 안 보여, 마지막으로 누른 칩의 설명을 묶음 아래 한 줄로
  const [info, setInfo] = useState<{ group: string; text: string } | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => fetchFeedStatus(60_000).then((s) => { if (alive && s) setStatus(s); });
    load();
    const t = setInterval(load, 120_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  const core = new Set(CORE_LAYERS.map((l) => l.id));
  // '지도 위 정보' 24개는 한 묶음이 너무 길어 배경·기상 / 시설로 나눈다(디자인 검토)
  const FACILITY = new Set(['military', 'nuclear', 'ports', 'pipelines', 'refineries', 'desalination', 'cables', 'sensorCoverage', 'traffic', 'terrain3d']);
  const ov = (o: (typeof OVERLAYS)[number]) => ({ id: o.id, label: o.label, hint: '', source: undefined as string | undefined, overlay: o.id });
  const groups = [
    ...LAYER_GROUPS.map((g) => ({ title: g.title, items: g.layers.filter((l) => !core.has(l.id) && !l.overlay) })),
    { title: '배경·기상', items: OVERLAYS.filter((o) => o.id !== 'cctv' && !FACILITY.has(o.id)).map(ov) },
    { title: '시설·인프라', items: OVERLAYS.filter((o) => FACILITY.has(o.id)).map(ov) },
  ].filter((g) => g.items.length);
  const isOn = (l: { id: string; overlay?: string }) => (l.overlay ? overlays.includes(l.id) : active.includes(l.id));
  // 켜진 것이 있는 묶음만 처음부터 펼친다
  const [openG, setOpenG] = useState<Set<string>>(() => new Set(groups.filter((g) => g.items.some(isOn)).map((g) => g.title)));
  const flip = (t: string) => setOpenG((p) => { const n = new Set(p); if (n.has(t)) n.delete(t); else n.add(t); return n; });
  return (
    <div className="mt-3">
      <p className="text-[11px] text-zinc-500 mb-1">더 많은 항목 · 묶음을 눌러 펼칩니다</p>
      {groups.map((g) => {
        const onN = g.items.filter(isOn).length;
        const opened = openG.has(g.title);
        return (
        <section key={g.title} aria-label={g.title} className="border-t border-white/[0.06]">
          <button type="button" aria-expanded={opened} onClick={() => flip(g.title)}
            className="w-full flex items-center gap-2 py-2 text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 rounded">
            <h4 className="text-[12px] font-medium text-zinc-200">{g.title}</h4>
            <span className="text-[11px] text-zinc-500">{onN ? <span className="text-zinc-200">{onN}개 켜짐</span> : `${g.items.length}개`}</span>
            <ChevronDown size={14} aria-hidden="true" className={`ml-auto text-zinc-500 transition-transform ${opened ? 'rotate-180' : ''}`} />
          </button>
          {opened && (
          <div className="grid grid-cols-3 gap-1.5 pb-2">
            {g.items.map((l) => {
              const isOverlay = !!l.overlay;
              const on = isOn(l);
              const key = isOverlay ? null : keyHint(status?.[LAYER_FEED[l.id] ?? l.id]);
              const locked = !!key?.full && !on;
              const n = counts[l.id];
              const keyText = key ? (key.full ? '준비 중 — 데이터 연결 후 켤 수 있어요' : '일부 출처는 준비 중') : '';
              const desc = [l.hint, l.source && `출처 ${l.source}`, keyText].filter(Boolean).join(' · ');
              return (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={on}
                  aria-disabled={locked || undefined}
                  title={desc || l.label}
                  onClick={() => {
                    if (desc) setInfo({ group: g.title, text: `${l.label} — ${desc}` });
                    if (locked) return;
                    if (isOverlay) toggleOverlay(l.id); else toggle(l.id);
                  }}
                  className={`${CHIP} ${locked ? 'bg-transparent text-zinc-500 border-dashed border-white/20 cursor-not-allowed' : on ? CHIP_ON : CHIP_OFF}`}
                >
                  <span className="inline-flex items-center gap-1 max-w-full">
                    {on && <Check size={11} aria-hidden="true" className="shrink-0" />}
                    {locked && <Lock size={10} aria-hidden="true" className="shrink-0" />}
                    <span className="truncate">{l.label}</span>
                    {on && !isOverlay && n !== undefined && <span className="shrink-0 text-[10px] tabular-nums text-zinc-500">{n === 0 ? '없음' : n.toLocaleString()}</span>}
                  </span>
                  {locked && <span className="sr-only"> (준비 중 — 아직 켤 수 없음)</span>}
                </button>
              );
            })}
          </div>
          )}
          {opened && info?.group === g.title && <p className="-mt-1 pb-2 text-[10.5px] leading-snug text-zinc-400" aria-live="polite">{info.text}</p>}
        </section>
        );
      })}
    </div>
  );
}

function Fold({ title, hint, children, defaultOpen = false }: { title: string; hint?: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between py-1 text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 rounded"
      >
        <span>
          <span className="text-[12.5px] font-medium text-zinc-200">{title}</span>
          {hint && <span className="block text-[10.5px] text-zinc-500">{hint}</span>}
        </span>
        <ChevronDown size={14} aria-hidden="true" className={`text-zinc-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="mt-2 ml-1 pl-3 border-l border-white/10 space-y-4">{children}</div>}
    </section>
  );
}

function Switch({ label, on, onToggle, hint }: { label: string; on: boolean; onToggle: () => void; hint?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onToggle}
      className="w-full flex items-center justify-between gap-2 py-1 text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300 rounded"
    >
      <span>
        <span className="text-[12px] text-zinc-300">{label}</span>
        {hint && <span className="block text-[10.5px] text-zinc-500">{hint}</span>}
      </span>
      <span className={`relative w-8 h-4 rounded-full shrink-0 transition-colors ${on ? 'bg-zinc-200' : 'bg-zinc-700'}`} aria-hidden="true">
        <span className={`absolute top-0.5 w-3 h-3 rounded-full bg-zinc-900 transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}

/** 상관관계 엔진 — 시뮬레이션 데이터 위에서 도는 실험 기능이라 "더 보기 > 실험 기능" 안에 둔다 */
function CorrelationStatus() {
  const isRunning = useCorrelationStore((s) => s.isRunning);
  const startEngine = useCorrelationStore((s) => s.startEngine);
  const stopEngine = useCorrelationStore((s) => s.stopEngine);
  return (
    <Switch
      label="상관관계 엔진"
      hint="일부 시뮬레이션 데이터 기반 — 참고용"
      on={isRunning}
      onToggle={() => (isRunning ? stopEngine() : startEngine())}
    />
  );
}

function DarkVesselControls() {
  const enabled = useDarkVesselStore((s) => s.enabled);
  const toggleEnabled = useDarkVesselStore((s) => s.toggleEnabled);
  const analyticsVisible = useDarkVesselStore((s) => s.analyticsVisible);
  const toggleAnalytics = useDarkVesselStore((s) => s.toggleAnalytics);
  return (
    <>
      <Switch label="신호 끊긴 선박 감시" hint="참고용" on={enabled} onToggle={toggleEnabled} />
      <Switch label="해협 통과 분석 창" on={analyticsVisible} onToggle={toggleAnalytics} />
    </>
  );
}

function MoreSection({ flat = false }: { flat?: boolean }) {
  const scanLine = useIntelStore((s) => s.scanLine);
  const toggleScanLine = useIntelStore((s) => s.toggleScanLine);
  const extras = useIntelStore((s) => s.extrasVisible);
  const toggleExtras = useIntelStore((s) => s.toggleExtras);
  const lab = useIntelStore((s) => s.labVisible);
  const toggleLab = useIntelStore((s) => s.toggleLab);
  const showBorders = useAppStore((s) => s.showBorders);
  const toggleBorders = useAppStore((s) => s.toggleBorders);
  const setIss = useAppStore((s) => s.setIssLiveStream);

  return (
    flat ? <div className="flex flex-col gap-1">
      <Fold title="화면 효과" hint="열화상·야간투시 필터, 밀도 지도, 스캔 라인">
        <FilterControls />
        <HeatmapControls />
        <Switch label="국경선·지명(나라·시도·시군구)" on={showBorders} onToggle={toggleBorders} />
        <Switch label="스캔 라인 효과" on={scanLine} onToggle={toggleScanLine} />
        <Switch label="시계·FPS·연결 상태 표시" on={extras} onToggle={toggleExtras} />
      </Fold>
      <Fold title="도구" hint="거리 측정, 감시 구역, 통계, 위성사진 비교">
        <MeasurementControls />
        <GeofenceControls />
        <AnalyticsDashboard />
        <BeforeAfterToggle />
        <button
          type="button"
          onClick={() => setIss(true)}
          className="w-full text-left text-[12px] text-zinc-300 hover:text-zinc-50 py-1"
        >
          국제우주정거장 생중계 열기 ›
        </button>
      </Fold>
      <Fold title="실험 기능" hint="검증되지 않은 분석 — 참고용">
        <Switch label="실험 패널 표시 (상관관계·정보전·신호 끊긴 선박)" on={lab} onToggle={toggleLab} />
        <CorrelationStatus />
        <DarkVesselControls />
        <div className="space-y-1">
          <p className="text-[11px] text-zinc-500">보도 타임랩스</p>
          <NewsClusterButton />
        </div>
        <div className="space-y-1">
          <p className="text-[11px] text-zinc-500">유가</p>
          <OilPricePanelToggle />
        </div>
      </Fold>
    </div> : <Fold title="더 보기" hint="화면 효과 · 측정 · 실험 기능">
      <Fold title="화면 효과" hint="열화상·야간투시 필터, 밀도 지도, 스캔 라인">
        <FilterControls />
        <HeatmapControls />
        <Switch label="국경선·지명(나라·시도·시군구)" on={showBorders} onToggle={toggleBorders} />
        <Switch label="스캔 라인 효과" on={scanLine} onToggle={toggleScanLine} />
        <Switch label="시계·FPS·연결 상태 표시" on={extras} onToggle={toggleExtras} />
      </Fold>
      <Fold title="도구" hint="거리 측정, 감시 구역, 통계, 위성사진 비교">
        <MeasurementControls />
        <GeofenceControls />
        <AnalyticsDashboard />
        <BeforeAfterToggle />
        <button
          type="button"
          onClick={() => setIss(true)}
          className="w-full text-left text-[12px] text-zinc-300 hover:text-zinc-50 py-1"
        >
          국제우주정거장 생중계 열기 ›
        </button>
      </Fold>
      <Fold title="실험 기능" hint="검증되지 않은 분석 — 참고용">
        <Switch label="실험 패널 표시 (상관관계·정보전·신호 끊긴 선박)" on={lab} onToggle={toggleLab} />
        <CorrelationStatus />
        <DarkVesselControls />
        <div className="space-y-1">
          <p className="text-[11px] text-zinc-500">보도 타임랩스</p>
          <NewsClusterButton />
        </div>
        <div className="space-y-1">
          <p className="text-[11px] text-zinc-500">유가</p>
          <OilPricePanelToggle />
        </div>
      </Fold>
    </Fold>
  );
}

export default function ControlPanel() {
  useLang();
  const isAdmin = PUBLIC && !!useMe().me?.admin;
  const [collapsed, setCollapsed] = useState(false);
  const setHistoryOpen = useIntelStore((s) => s.setHistoryOpen);
  const historyOpen = useIntelStore((s) => s.historyOpen);
  // 폰에서는 이 패널이 기본으로 숨겨져 레이어를 켜고 끌 방법이 없었다(2026-12-12) → 아래 사건 시트의 [지도 메뉴] 로 서랍처럼 연다
  const mobileOpen = useIntelStore((s) => s.mobilePanelOpen);
  const setMobileOpen = useIntelStore((s) => s.setMobilePanelOpen);
  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMobileOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen, setMobileOpen]);

  return (
    <>
    {mobileOpen && (
      <div className="md:hidden fixed inset-0 z-[55] bg-black/50" aria-hidden="true" onClick={() => setMobileOpen(false)} />
    )}
    <div
      className={`fixed top-0 left-0 h-full ${mobileOpen ? 'flex z-[60] w-[min(20rem,86vw)]' : 'hidden z-50'} md:flex md:z-50 md:w-auto`}
      role={mobileOpen ? 'dialog' : undefined}
      aria-modal={mobileOpen || undefined}
      aria-label={mobileOpen ? t('지도 메뉴') : undefined}
    >
      {/* data-map-occluder: 지도 라벨 정리가 이 패널 오른쪽 끝까지는 라벨을 두지 않는다 */}
      <div
        data-map-occluder="left"
        className={`h-full ${mobileOpen ? 'bg-zinc-900/[0.97]' : 'bg-zinc-900/85'} backdrop-blur-md border-r border-white/10
          transition-all duration-300 overflow-hidden flex flex-col
          w-full ${collapsed ? 'md:w-0 md:opacity-0' : 'md:w-80'}`}
        aria-hidden={!mobileOpen && collapsed}
      >
        <div className="px-4 pt-3 pb-2 border-b border-white/10 flex-shrink-0 flex items-start gap-2">
          <div className="flex-1 min-w-0">
            <h2 className="text-zinc-50 text-[15px] font-semibold">GeoVision</h2>
            <p className="text-zinc-500 text-[11px] mt-0.5">{PUBLIC ? t('전 세계 공개 카메라 지도') : '지금 세계에서 일어나는 일'}</p>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="md:hidden -mr-1 w-11 h-11 -mt-1.5 flex items-center justify-center rounded-lg text-zinc-300 hover:text-zinc-50"
            aria-label={t('지도 메뉴 닫기')}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* 폰: 레이어 칩을 맨 위로(flex order), PC: 원래 순서(md:order-none) */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-3 flex flex-col gap-2 scrollbar-thin scrollbar-thumb-zinc-700">
          {PUBLIC ? (
            <>
              <ErrorBoundary label="CCTV"><LandmarksLauncher /></ErrorBoundary>
              <ErrorBoundary label={t('즐겨찾기')}><FavoritesLauncher /></ErrorBoundary>
              <MenuCardItem id="cctv-map" title={t('지도에 표시할 카메라')} line={t('종류 고르기 · 랜드마크만')}>
                <CoreLayers cctvOnly />
              </MenuCardItem>
              {/* 세계 뉴스 TV·라디오(2026-12-18 사용자 요청) — hermes 와 같은 메뉴, 서버 중계 없이 바로 재생되는 방송만 */}
              <ErrorBoundary label={t('뉴스·라디오')}><NewsRadioMenu /></ErrorBoundary>
              <MenuCardItem id="suggest" title={t('장소 추천')} openLabel={t('열기')} line={t('보고 싶은 곳을 알려 주면 카메라를 찾아 더합니다')}>
                <SuggestPlace />
              </MenuCardItem>
              <MenuCardItem id="about" title={t('이 사이트에 대해')} openLabel={t('열기')} line={t('카메라 출처 · 이용 안내 · 언어')}>
                <PublicAbout />
              </MenuCardItem>
              {/* 관리자 계정으로 로그인했을 때만(2026-12-18) — 사용자 관리·이용 기록·추천 */}
              {isAdmin && (
                <MenuCardItem id="admin" title="관리자" openLabel="열기" line="사용자 관리 · 본 카메라·검색·추천 기록">
                  <Suspense fallback={<p className="text-[12px] text-zinc-500">불러오는 중…</p>}><ErrorBoundary label="관리자"><AdminPanel /></ErrorBoundary></Suspense>
                </MenuCardItem>
              )}
              <MenuCardItem id="account" title={t('내 계정')} openLabel={t('열기')} line={t('로그아웃 · 계정 지우기')}>
                <PublicAccount />
              </MenuCardItem>
            </>
          ) : (<>
          {/* 폰에서는 사건 목록·7일 다시 보기가 아래 시트에 있으므로 서랍에는 지도 설정만 */}
          <div className="hidden md:block"><TopEventsLauncher /></div>
          {/* CCTV(랜드마크·국가별 관광명소·전체 리스트) — 사건 아래. 폰 서랍에서도 보인다 */}
          <ErrorBoundary label="CCTV"><LandmarksLauncher /></ErrorBoundary>
          <ErrorBoundary label={t('즐겨찾기')}><FavoritesLauncher /></ErrorBoundary>
          <button
            type="button"
            onClick={() => setHistoryOpen(!historyOpen)}
            aria-pressed={historyOpen}
            className="hidden md:flex w-full items-center gap-2 px-3 py-2 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.08]
              text-[12.5px] text-zinc-200 focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
          >
            <History size={14} aria-hidden="true" className="text-zinc-400" />
            <span className="flex-1 text-left">지난 7일 사건 다시 보기</span>
            <ChevronRight size={14} aria-hidden="true" className="text-zinc-500" />
          </button>
          {/* 2026-12-12: 왼쪽은 메뉴 줄만, 내용은 오른쪽 별도 카드로 */}
          <LayersMenu />
          {/* 뉴스·라디오(2026-12-13 사용자 요청) — '지도에 표시' 안에 묻혀 있던 뉴스 라디오를 별도 메뉴로, 뉴스 TV 와 함께 */}
          <ErrorBoundary label="뉴스·라디오"><NewsRadioMenu /></ErrorBoundary>
          <MenuCardItem id="cyber" title="사이버 취약점" line="최근 7일 · 미국 CISA 의 '실제 악용 확인' 목록">
            <CyberKevPanel defaultOpen />
          </MenuCardItem>
          <MenuCardItem id="suggest" title="장소 추천" openLabel="열기" line="추천 받기 · 공개판에 들어온 추천과 처리 결과">
            <SuggestPlace />
          </MenuCardItem>
          <MenuCardItem id="audit" title="가입·추천 감사 기록" openLabel="열기" line="공개판 가입·로그인·실패·추천·반영 기록">
            <AuditLog />
          </MenuCardItem>
          <MenuCardItem id="more" title="더 보기" line="화면 효과 · 도구 · 실험 기능">
            <MoreSection flat />
          </MenuCardItem>
          </>)}
        </div>
      </div>

      <button
        type="button"
        onClick={() => setCollapsed((prev) => !prev)}
        className="hidden md:flex self-start mt-3 bg-zinc-900/85 backdrop-blur-md border border-white/10 text-zinc-300 hover:text-zinc-50
          w-7 h-7 items-center justify-center rounded-r focus:outline-none focus-visible:ring-1 focus-visible:ring-zinc-300"
        aria-label={collapsed ? t('메뉴 펼치기') : t('메뉴 접기')}
        aria-expanded={!collapsed}
      >
        {collapsed ? <ChevronRight size={14} aria-hidden="true" /> : <ChevronLeft size={14} aria-hidden="true" />}
      </button>
    </div>
    </>
  );
}
