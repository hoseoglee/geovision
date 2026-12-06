/**
 * 의사결정용 신규 레이어 렌더링 (2026-12-06)
 *  - gdacs 재난 경보 / outages 인터넷 차단 / gpsjam GPS 교란 / newsSpikes 보도 급증 / emergency 비상 신호
 * 성능 원칙(Globe.tsx 와 동일): PointPrimitiveCollection·LabelCollection 사용, 데이터 변경 후 requestRender,
 * 지구 뒷면은 Globe 의 지평선 가림 처리(occlusionColls)에 맡긴다. 레이어가 켜져 있을 때만 폴링한다.
 * 클릭: 각 점/라벨의 id 에 { __intel: SelectedEntity } 를 달아 두고 Globe 클릭 핸들러가 getIntelPick 으로 읽는다.
 */
import { useEffect, type MutableRefObject } from 'react';
import * as Cesium from 'cesium';
import { useAppStore, type SelectedEntity } from '@/store/useAppStore';
import type { FeedResponse } from '@/providers/feedClient';
import { fmtTimeKo } from '@/providers/feedClient';
import {
  fetchGdacs, fetchOutages, fetchGpsJam, fetchNewsSpikes,
  GDACS_TYPE_KO, GDACS_LEVEL_KO, fetchExtraFeed,
  type GdacsItem, type OutageItem, type GpsJamItem, type NewsSpikeItem, type ExtraFeedItem,
} from '@/providers/IntelFeedsProvider';
import { fetchFeed } from '@/providers/feedClient';
import { SQUAWK_MEANING_KO } from '@/providers/AdsbProvider';

export type OcclusionColl = Cesium.PointPrimitiveCollection | Cesium.LabelCollection;

interface IntelId { __intel: SelectedEntity }

/** 화면에 올라가 있는 인텔 점 컬렉션 (근접 클릭 판정용) */
const liveCollections = new Set<Cesium.PointPrimitiveCollection>();

export function getIntelPick(picked: unknown): SelectedEntity | null {
  const id = (picked as { id?: unknown } | undefined)?.id as IntelId | undefined;
  return id && typeof id === 'object' && '__intel' in id ? id.__intel : null;
}

const scratchWin = new Cesium.Cartesian2();
/** 작은 점은 정확히 맞히기 어렵다 → 화면 반경 안 가장 가까운 인텔 점 */
export function nearestIntel(scene: Cesium.Scene, pos: Cesium.Cartesian2, radiusPx = 14): SelectedEntity | null {
  const toWin = ((Cesium.SceneTransforms as any).worldToWindowCoordinates
    ?? (Cesium.SceneTransforms as any).wgs84ToWindowCoordinates) as (sc: Cesium.Scene, p: Cesium.Cartesian3, r?: Cesium.Cartesian2) => Cesium.Cartesian2 | undefined;
  let best: SelectedEntity | null = null;
  let bestD = radiusPx * radiusPx;
  for (const coll of liveCollections) {
    if (!coll.show) continue;
    for (let i = 0; i < coll.length; i++) {
      const pt = coll.get(i);
      if (!pt.show) continue;
      const w = toWin(scene, pt.position, scratchWin);
      if (!w) continue;
      const dx = w.x - pos.x, dy = w.y - pos.y, d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = getIntelPick(pt); }
    }
  }
  return best;
}

const RED = '#ff453a';
const ORANGE = '#ff9f0a';
const GREEN = '#34d399';
const PURPLE = '#bf5af2';
const YELLOW = '#ffd60a';

interface Ctx {
  points: Cesium.PointPrimitiveCollection;
  labels: Cesium.LabelCollection;
  updatedAt: number;
  source: string;
}

interface LayerSpec<T> {
  id: string;
  intervalMs: number;
  fetch: () => Promise<FeedResponse<T>>;
  /** 그린 항목 수를 돌려준다 */
  render: (items: T[], ctx: Ctx) => number;
}

const pos = (lng: number, lat: number, h = 0) => Cesium.Cartesian3.fromDegrees(lng, lat, h);
const color = (css: string, a = 1) => Cesium.Color.fromCssColorString(css).withAlpha(a);
const tag = (entity: SelectedEntity): IntelId => ({ __intel: entity });

// 라벨 겹침 줄이기 — 같은 레이어에서 이미 라벨을 단 곳 150km 안이면 점만 그리고 라벨은 생략(점을 누르면 상세가 나온다).
// 앞에 그린 항목이 라벨을 가져가므로 피드가 중요도순으로 오면 중요한 것이 남는다.
const placedLabels = new WeakMap<Cesium.LabelCollection, Cesium.Cartesian3[]>();
function addLabel(ctx: Ctx, p: Cesium.Cartesian3, text: string, css: string, id: IntelId, opts: { far?: number; offsetY?: number } = {}) {
  const placed = placedLabels.get(ctx.labels) ?? [];
  if (placed.some((q) => Cesium.Cartesian3.distance(p, q) < 150_000)) return;
  placed.push(p);
  placedLabels.set(ctx.labels, placed);
  ctx.labels.add({
    position: p,
    text,
    id,
    // 외곽선 대신 반투명 배경 — 작은 한글 라벨이 외곽선에 뭉개지지 않게
    font: '500 12px "Pretendard", "Apple SD Gothic Neo", sans-serif',
    fillColor: color(css),
    showBackground: true,
    backgroundColor: Cesium.Color.BLACK.withAlpha(0.62),
    backgroundPadding: new Cesium.Cartesian2(5, 3),
    style: Cesium.LabelStyle.FILL,
    verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
    pixelOffset: new Cesium.Cartesian2(0, opts.offsetY ?? -12),
    distanceDisplayCondition: opts.far ? new Cesium.DistanceDisplayCondition(0, opts.far) : undefined,
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
  });
}

function sourceDetails(ctx: Ctx, label: string): Record<string, string> {
  return { 출처: ctx.source || label, '데이터 시각': ctx.updatedAt ? fmtTimeKo(ctx.updatedAt) : '미상' };
}

const GDACS_LEVEL_STYLE: Record<string, { css: string; size: number; far: number }> = {
  Red: { css: RED, size: 16, far: 2.5e7 },
  Orange: { css: ORANGE, size: 12, far: 1.2e7 },
  Green: { css: GREEN, size: 8, far: 4e6 },
};

const gdacsSpec: LayerSpec<GdacsItem> = {
  id: 'gdacs',
  intervalMs: 5 * 60_000,
  fetch: fetchGdacs,
  render: (items, ctx) => {
    for (const g of items) {
      const st = GDACS_LEVEL_STYLE[g.alertLevel] ?? GDACS_LEVEL_STYLE.Green;
      const typeKo = GDACS_TYPE_KO[g.type] ?? g.type;
      const entity: SelectedEntity = {
        type: 'gdacs',
        name: g.name || `${typeKo} 경보`,
        details: {
          유형: typeKo,
          '경보 단계': GDACS_LEVEL_KO[g.alertLevel] ?? g.alertLevel,
          ...(g.country ? { 국가: g.country } : {}),
          ...(g.from ? { 시작: fmtTimeKo(g.from) } : {}),
          ...(g.to ? { '최근 갱신': fmtTimeKo(g.to) } : {}),
          ...(g.severity !== undefined && g.severity !== '' ? { 심각도: String(g.severity) } : {}),
          위도: g.lat.toFixed(3),
          경도: g.lng.toFixed(3),
          ...sourceDetails(ctx, 'GDACS'),
        },
        url: g.url,
        newsQuery: `${g.name} ${typeKo}`,
      };
      const id = tag(entity);
      const p = pos(g.lng, g.lat);
      ctx.points.add({
        position: p, id,
        pixelSize: st.size,
        color: color(st.css, 0.9),
        outlineColor: Cesium.Color.WHITE.withAlpha(0.8),
        outlineWidth: 1.5,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      addLabel(ctx, p, g.name || typeKo, st.css, id, { far: st.far });
    }
    return items.length;
  },
};

const outagesSpec: LayerSpec<OutageItem> = {
  id: 'outages',
  intervalMs: 5 * 60_000,
  fetch: fetchOutages,
  render: (items, ctx) => {
    const unitKo: Record<string, string> = { country: '국가', region: '지역', asn: '통신망(ASN)' };
    for (const o of items) {
      const critical = o.level === 'critical';
      const css = critical ? RED : ORANGE;
      const entity: SelectedEntity = {
        type: 'outage',
        name: `${o.name} 인터넷 차단`,
        details: {
          수준: critical ? '심각' : '경고',
          단위: unitKo[o.entityType] ?? o.entityType,
          코드: o.code,
          ...(o.since ? { '감지 시작': fmtTimeKo(typeof o.since === 'number' && o.since < 1e12 ? o.since * 1000 : o.since) } : {}),
          ...(o.datasources?.length ? { '감지 신호': o.datasources.join(', ') } : {}),
          ...sourceDetails(ctx, 'IODA'),
        },
        url: `https://ioda.inetintel.cc.gatech.edu/${o.entityType === 'asn' ? 'asn' : o.entityType}/${encodeURIComponent(o.code)}`,
        newsQuery: `${o.name} internet outage`,
      };
      const id = tag(entity);
      const p = pos(o.lng, o.lat);
      // 링: 채우기는 거의 투명, 테두리만 진하게
      ctx.points.add({
        position: p, id,
        pixelSize: critical ? 24 : 18,
        color: color(css, 0.12),
        outlineColor: color(css, 0.95),
        outlineWidth: 3,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      addLabel(ctx, p, `${o.name} · 인터넷 차단`, css, id, { far: critical ? 2e7 : 8e6, offsetY: -16 });
    }
    return items.length;
  },
};

/** 교란 비율 2% 미만은 정상 범위로 보고 그리지 않는다 (gpsjam.org 기준과 동일) */
const GPSJAM_MIN = 0.02;

const gpsjamSpec: LayerSpec<GpsJamItem> = {
  id: 'gpsjam',
  intervalMs: 30 * 60_000,
  fetch: fetchGpsJam,
  render: (items, ctx) => {
    let n = 0;
    const yellow = Cesium.Color.fromCssColorString(YELLOW);
    const red = Cesium.Color.fromCssColorString(RED);
    for (const c of items) {
      if (!(c.pctBad >= GPSJAM_MIN)) continue;
      const t = Math.min(1, (c.pctBad - GPSJAM_MIN) / 0.2);
      const col = Cesium.Color.lerp(yellow, red, t, new Cesium.Color());
      col.alpha = Math.min(0.8, 0.25 + c.pctBad * 1.6);
      const entity: SelectedEntity = {
        type: 'gpsjam',
        name: 'GPS 교란 지역',
        details: {
          '교란 항공기 비율': `${(c.pctBad * 100).toFixed(1)}%`,
          '관측 항공기 수': c.total,
          'H3 셀': c.h3,
          위도: c.lat.toFixed(2),
          경도: c.lng.toFixed(2),
          ...sourceDetails(ctx, 'gpsjam'),
          참고: '하루 단위 집계 — 전날 데이터',
        },
        url: `https://gpsjam.org/?lat=${c.lat.toFixed(2)}&lon=${c.lng.toFixed(2)}&z=6`,
        newsQuery: 'GPS jamming',
      };
      ctx.points.add({
        position: pos(c.lng, c.lat), id: tag(entity),
        pixelSize: 9,
        color: col,
        scaleByDistance: new Cesium.NearFarScalar(2e5, 3.2, 1.5e7, 0.9),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      n++;
    }
    return n;
  },
};

const newsSpec: LayerSpec<NewsSpikeItem> = {
  id: 'newsSpikes',
  intervalMs: 5 * 60_000,
  fetch: fetchNewsSpikes,
  render: (items, ctx) => {
    // 급증 아닌 것을 먼저 그려 급증 점이 위에 오게
    const sorted = [...items].sort((a, b) => Number(a.spike) - Number(b.spike));
    for (const nw of sorted) {
      const ratio = Number(nw.ratio) || 0;
      const urls = (nw.topUrls ?? []).filter(Boolean);
      const entity: SelectedEntity = {
        type: 'news',
        name: `${nw.place} 보도 ${nw.spike ? '급증' : '증가'}`,
        details: {
          '최근 2시간 보도': nw.count2h,
          '평소 2시간 보도': typeof nw.baseline2h === 'number' ? nw.baseline2h.toFixed(1) : String(nw.baseline2h),
          '평소 대비': `×${ratio.toFixed(1)}`,
          ...(typeof nw.conflict === 'number' ? { '분쟁 관련 비중': `${Math.round(nw.conflict * 100)}%` } : {}),
          ...Object.fromEntries(urls.slice(0, 3).map((u, i) => [`기사 ${i + 1}`, u])),
          ...sourceDetails(ctx, 'GDELT'),
        },
        url: urls[0],
        newsQuery: nw.place,
      };
      const id = tag(entity);
      const p = pos(nw.lng, nw.lat);
      if (nw.spike) {
        ctx.points.add({
          position: p, id,
          pixelSize: 8 + Math.min(ratio, 12) * 1.4,
          color: color(PURPLE, 0.55),
          outlineColor: color(PURPLE, 1),
          outlineWidth: 2,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
        addLabel(ctx, p, `${nw.place} 보도 ×${ratio.toFixed(1)}`, '#e5c6ff', id, { far: 1.5e7 });
      } else {
        ctx.points.add({
          position: p, id,
          pixelSize: 5,
          color: Cesium.Color.fromCssColorString('#a1a1aa').withAlpha(0.45),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
      }
    }
    return items.length;
  },
};

interface EmergencyItem { hex: string; callsign?: string; type?: string; lat: number; lng: number; alt?: number; heading?: number; squawk?: string }

const emergencySpec: LayerSpec<EmergencyItem> = {
  id: 'emergency',
  intervalMs: 60_000,
  fetch: async () => {
    const r = await fetchFeed<EmergencyItem>('emergency', { ttlMs: 50_000 });
    return { ...r, items: r.items.filter((i) => typeof i?.lat === 'number' && typeof i?.lng === 'number') };
  },
  render: (items, ctx) => {
    for (const a of items) {
      const sq = String(a.squawk ?? '');
      const meaning = SQUAWK_MEANING_KO[sq] ?? '비상 스쿼크';
      const cs = (a.callsign || '').trim() || a.hex;
      const altM = a.alt ?? 0;
      const entity: SelectedEntity = {
        type: 'emergency',
        name: `${cs} — ${meaning}`,
        details: {
          스쿼크: `${sq} (${meaning})`,
          호출부호: (a.callsign || '').trim() || '없음',
          HEX: a.hex,
          ...(a.type ? { 기종: a.type } : {}),
          고도: `${Math.round(altM).toLocaleString()} m`,
          ...(typeof a.heading === 'number' ? { 방위: `${Math.round(a.heading)}°` } : {}),
          위도: a.lat.toFixed(3),
          경도: a.lng.toFixed(3),
          ...sourceDetails(ctx, 'adsb.lol'),
        },
        url: a.hex ? `https://globe.adsb.lol/?icao=${encodeURIComponent(a.hex)}` : undefined,
        newsQuery: `${cs} emergency squawk ${sq}`,
      };
      const id = tag(entity);
      const p = pos(a.lng, a.lat, Math.max(0, altM));
      ctx.points.add({
        position: p, id,
        pixelSize: 13,
        color: color(RED, 1),
        outlineColor: Cesium.Color.WHITE,
        outlineWidth: 2,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
      // 비상 신호는 거리와 무관하게 항상 라벨 표시
      addLabel(ctx, p, `${cs} ${sq} ${meaning}`, '#ff8a80', id, { offsetY: -14 });
    }
    return items.length;
  },
};

/* ── 추가 피드 10종: 서버가 같은 모양(title·summary·level·label·details)으로 주므로 렌더러 하나로 그린다 ── */
interface ExtraStyle {
  feed: string; css: string; entityType: SelectedEntity['type']; sourceName: string; intervalMs: number;
  /** 라벨을 붙일 최소 단계 — 항목이 많은 레이어는 심각한 것만 */
  labelFrom: 'critical' | 'warning' | 'info';
  ring?: boolean;
}
const LEVEL_ORDER = { info: 0, warning: 1, critical: 2 } as const;
const LEVEL_SIZE = { info: 7, warning: 11, critical: 15 } as const;
const LEVEL_FAR = { info: 5e6, warning: 1.2e7, critical: 2.5e7 } as const;

function extraSpec(id: string, st: ExtraStyle): LayerSpec<ExtraFeedItem> {
  return {
    id,
    intervalMs: st.intervalMs,
    fetch: () => fetchExtraFeed(st.feed, Math.min(st.intervalMs, 5 * 60_000) - 5_000),
    render: (items, ctx) => {
      // 덜 중요한 것을 먼저 그려 심각한 점이 위에 오게, 라벨은 심각한 것부터 자리를 차지하게
      const sorted = [...items].sort((a, b) => LEVEL_ORDER[b.level ?? 'info'] - LEVEL_ORDER[a.level ?? 'info']);
      for (const it of sorted) {
        const lvl = it.level ?? 'info';
        const entity: SelectedEntity = {
          type: st.entityType,
          name: it.title,
          details: {
            ...(it.summary ? { 요약: it.summary } : {}),
            ...(it.details ?? {}),
            위도: it.lat.toFixed(3),
            경도: it.lng.toFixed(3),
            ...sourceDetails(ctx, st.sourceName),
          },
          url: it.url,
          newsQuery: it.title.replace(/^[^—]*—\s*/, ''),
        };
        const idTag = tag(entity);
        const p = pos(it.lng, it.lat);
        ctx.points.add(st.ring ? {
          position: p, id: idTag,
          pixelSize: LEVEL_SIZE[lvl] + 8,
          color: color(st.css, 0.1),
          outlineColor: color(st.css, lvl === 'info' ? 0.6 : 0.95),
          outlineWidth: 2.5,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        } : {
          position: p, id: idTag,
          pixelSize: LEVEL_SIZE[lvl],
          color: color(st.css, lvl === 'info' ? 0.55 : 0.9),
          outlineColor: lvl === 'critical' ? Cesium.Color.WHITE : color(st.css, 0.4),
          outlineWidth: lvl === 'critical' ? 2 : 1,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
        if (it.label && LEVEL_ORDER[lvl] >= LEVEL_ORDER[st.labelFrom]) {
          addLabel(ctx, p, it.label, st.css, idTag, { far: LEVEL_FAR[lvl], offsetY: st.ring ? -16 : -12 });
        }
      }
      return items.length;
    },
  };
}

const EXTRA_SPECS: LayerSpec<ExtraFeedItem>[] = [
  extraSpec('chokepointFlow', { feed: 'chokepoints', css: '#40c8e0', entityType: 'chokepointFlow', sourceName: 'IMF PortWatch', intervalMs: 30 * 60_000, labelFrom: 'info' }),
  extraSpec('conflict', { feed: 'conflict', css: '#ff453a', entityType: 'conflict', sourceName: 'ACLED·UCDP', intervalMs: 15 * 60_000, labelFrom: 'critical' }),
  extraSpec('notam', { feed: 'notam', css: '#ffd60a', entityType: 'airspace', sourceName: 'EASA·FAA', intervalMs: 15 * 60_000, labelFrom: 'warning', ring: true }),
  extraSpec('grid', { feed: 'grid', css: '#f5a524', entityType: 'grid', sourceName: 'ENTSO-E·EIA', intervalMs: 10 * 60_000, labelFrom: 'warning' }),
  extraSpec('outbreaks', { feed: 'outbreaks', css: '#30d158', entityType: 'outbreak', sourceName: 'WHO', intervalMs: 30 * 60_000, labelFrom: 'warning' }),
  extraSpec('food', { feed: 'food', css: '#d4a373', entityType: 'food', sourceName: 'FEWS NET', intervalMs: 60 * 60_000, labelFrom: 'warning', ring: true }),
  extraSpec('bgp', { feed: 'bgp', css: '#bf5af2', entityType: 'bgp', sourceName: 'Cloudflare Radar', intervalMs: 15 * 60_000, labelFrom: 'warning' }),
  extraSpec('tsunami', { feed: 'tsunami', css: '#0a84ff', entityType: 'tsunami', sourceName: 'NOAA tsunami.gov', intervalMs: 2 * 60_000, labelFrom: 'info', ring: true }),
  extraSpec('airraid', { feed: 'airraid', css: '#ff375f', entityType: 'airraid', sourceName: 'alerts.in.ua', intervalMs: 60_000, labelFrom: 'warning' }),
  extraSpec('fx', { feed: 'fx', css: '#e5e5ea', entityType: 'fx', sourceName: 'ECB·ExchangeRate-API', intervalMs: 60 * 60_000, labelFrom: 'warning' }),
];

export const INTEL_LAYER_IDS = ['gdacs', 'outages', 'gpsjam', 'newsSpikes', 'emergency', ...EXTRA_SPECS.map((s) => s.id)] as const;

function useFeedLayer<T>(
  viewerRef: MutableRefObject<Cesium.Viewer | null>,
  occlusionColls: MutableRefObject<Set<OcclusionColl>>,
  spec: LayerSpec<T>,
) {
  const active = useAppStore((s) => s.activeLayers.includes(spec.id));

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const { setDataCounts, setLastUpdated } = useAppStore.getState();
    if (!active) {
      setDataCounts(spec.id, 0);
      return;
    }

    let cancelled = false;
    let current: { points: Cesium.PointPrimitiveCollection; labels: Cesium.LabelCollection } | null = null;

    const clear = () => {
      if (!current) return;
      const v = viewerRef.current;
      occlusionColls.current.delete(current.points);
      occlusionColls.current.delete(current.labels);
      liveCollections.delete(current.points);
      if (v && !v.isDestroyed()) {
        v.scene.primitives.remove(current.points);
        v.scene.primitives.remove(current.labels);
      }
      current = null;
    };

    const update = async () => {
      const res = await spec.fetch();
      const v = viewerRef.current;
      if (cancelled || !v || v.isDestroyed()) return;
      clear();
      const points = new Cesium.PointPrimitiveCollection();
      const labels = new Cesium.LabelCollection({ scene: v.scene });
      const n = spec.render(res.items, { points, labels, updatedAt: res.updatedAt, source: res.source });
      v.scene.primitives.add(points);
      v.scene.primitives.add(labels);
      current = { points, labels };
      occlusionColls.current.add(points);
      occlusionColls.current.add(labels);
      liveCollections.add(points);
      setDataCounts(spec.id, n);
      if (res.updatedAt) setLastUpdated(spec.id, res.updatedAt);
      v.scene.requestRender();
    };

    update();
    const timer = setInterval(update, spec.intervalMs);
    return () => {
      cancelled = true;
      clearInterval(timer);
      clear();
      viewerRef.current?.scene.requestRender();
    };
  }, [active, viewerRef, occlusionColls, spec]);
}

export function useIntelLayersGlobe(
  viewerRef: MutableRefObject<Cesium.Viewer | null>,
  occlusionColls: MutableRefObject<Set<OcclusionColl>>,
) {
  useFeedLayer(viewerRef, occlusionColls, gpsjamSpec);
  useFeedLayer(viewerRef, occlusionColls, outagesSpec);
  useFeedLayer(viewerRef, occlusionColls, newsSpec);
  useFeedLayer(viewerRef, occlusionColls, gdacsSpec);
  useFeedLayer(viewerRef, occlusionColls, emergencySpec);
  // 스펙 배열은 모듈 상수라 호출 순서·개수가 고정 — 훅 규칙에 어긋나지 않는다
  for (const spec of EXTRA_SPECS) useFeedLayer(viewerRef, occlusionColls, spec);
}
