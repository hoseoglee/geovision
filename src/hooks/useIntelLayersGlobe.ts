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
  /** 가까운 라벨을 하나로 묶을 때 쓰는 이름 — "공역 제한 ×6" */
  kind: string;
  /** 이미 지역별로 묶은 레이어 — 화면에서는 실제로 겹칠 때만 묶는다 */
  tight?: boolean;
  intervalMs: number;
  fetch: () => Promise<FeedResponse<T>>;
  /** 그린 항목 수를 돌려준다 */
  render: (items: T[], ctx: Ctx) => number;
}

const pos = (lng: number, lat: number, h = 0) => Cesium.Cartesian3.fromDegrees(lng, lat, h);
const color = (css: string, a = 1) => Cesium.Color.fromCssColorString(css).withAlpha(a);
const tag = (entity: SelectedEntity): IntelId => ({ __intel: entity });

/* ── 라벨 정리(declutter) ──
 * 렌더러는 라벨 '후보'만 모아 두고, 실제 라벨은 화면 좌표 기준으로 매번 다시 배치한다.
 *  - 화면에서 가까운 같은 레이어 라벨은 하나로 묶어 "공역 제한 ×6" 처럼 보여 준다(세계 좌표 150km 기준은
 *    멀리서 보면 여전히 겹치고 가까이서 보면 과하게 지워서 화면 좌표로 바꿨다).
 *  - 카메라가 멀면 레이어마다 중요도 상위 몇 개만 라벨을 단다 — 지구 전체 화면에서 라벨이 지도를 덮지 않게.
 *  - 왼쪽 사이드바에 가려지는 자리에는 라벨을 두지 않는다(보이지 않는 라벨이 클릭을 가로채지 않게).
 * 비용: postRender 에서 150ms 간격, 카메라·데이터·사이드바가 그대로면 건너뛴다. 레이어당 후보 수백 개 수준이라
 * 화면 좌표 변환만으로 충분히 가볍다. 지평선 가림도 여기서 같이 판단하므로 Globe 의 가림 처리는 이 컬렉션을 건너뛴다.
 */
interface LabelCand {
  p: Cesium.Cartesian3; text: string; css: string; id: IntelId;
  far?: number; offsetY: number; importance: number; seq: number;
  /** 미리 묶인 항목이면 그 수와 묶기 전 이름("강풍주의보") — 화면에서 다시 묶일 때 합계로 보여 준다 */
  count: number; base: string;
}
interface LabelLayer { kind: string; cands: LabelCand[]; tight: boolean }
const labelLayers = new Map<Cesium.LabelCollection, LabelLayer>();
let declutterDirty = true;

/** 사이드바가 이 위치보다 오른쪽 화면만 남긴다 */
const OCCLUDER_SELECTOR = '[data-map-occluder="left"]';
/** 위쪽 검색창·버튼 — 라벨이 그 밑에 깔리면 읽을 수 없으므로 그 자리는 이미 찬 칸으로 본다 */
const TOP_OCCLUDER_SELECTOR = '[data-map-occluder="top"]';
/** 같은 레이어 라벨을 묶는 화면 거리(px) — 가로는 라벨 글자 폭을 감안해 넓게 */
const CLUSTER_DX = 96;
const CLUSTER_DY = 24;
/** 이 높이 위에서는 레이어당 상위 N개만 라벨 */
const FAR_HEIGHT_M = 4_000_000;
const FAR_TOP_N = 8;

function addLabel(ctx: Ctx, p: Cesium.Cartesian3, text: string, css: string, id: IntelId,
  opts: { far?: number; offsetY?: number; importance?: number; count?: number; base?: string } = {}) {
  const layer = labelLayers.get(ctx.labels);
  if (!layer) return;
  layer.cands.push({
    p, text, css, id, far: opts.far, offsetY: opts.offsetY ?? -12, importance: opts.importance ?? 0, seq: layer.cands.length,
    count: opts.count ?? 1, base: opts.base ?? text,
  });
}

/** tight: 같은 글자라도 넓게 묶지 않는다 — 미리 지역별로 묶어 둔 링 레이어에서 라벨 하나가 먼 링까지 대표하지 않게 */
function registerLabelLayer(labels: Cesium.LabelCollection, kind: string, tight = false) {
  // Globe.tsx 의 지평선 가림 처리가 이 컬렉션의 show 를 건드리지 않게 표시
  (labels as unknown as { __declutter: boolean }).__declutter = true;
  labelLayers.set(labels, { kind, cands: [], tight });
}
function finishLabelLayer(labels: Cesium.LabelCollection) {
  const layer = labelLayers.get(labels);
  if (!layer) return;
  // 렌더 순서보다 중요도가 우선, 같으면 먼저 그린(피드가 정렬해 준) 순서
  layer.cands.sort((a, b) => b.importance - a.importance || a.seq - b.seq);
  declutterDirty = true;
}
function unregisterLabelLayer(labels: Cesium.LabelCollection) {
  labelLayers.delete(labels);
}

const LABEL_FONT = '500 12px "Pretendard", "Apple SD Gothic Neo", sans-serif';
const LABEL_BG = Cesium.Color.BLACK.withAlpha(0.62);
const LABEL_PAD = new Cesium.Cartesian2(5, 3);

type Cluster = { c: LabelCand; x: number; y: number; n: number; text: string; mixed: boolean; oy: number };

/** 한 레이어 안에서 화면상 가까운 후보를 묶는다 */
function clusterLayer(scene: Cesium.Scene, layer: LabelLayer,
  occluder: { isPointVisible: (p: Cesium.Cartesian3) => boolean },
  leftEdge: number, width: number, height: number, far: boolean): Cluster[] {
  const cam = scene.camera.positionWC;
  const clusters: Cluster[] = [];
  for (const c of layer.cands) {
    if (c.far && Cesium.Cartesian3.distance(cam, c.p) > c.far) continue;
    if (!occluder.isPointVisible(c.p)) continue;
    const w = toWindow(scene, c.p, scratchWin);
    if (!w || w.x < leftEdge || w.x > width + 40 || w.y < -20 || w.y > height + 40) continue;
    // 같은 글자("공역 제한")는 낱개로 여러 번 보여도 정보가 늘지 않으므로 더 넓게 묶는다
    const near = clusters.find((k) => {
      const same = !layer.tight && k.c.text === c.text;
      return Math.abs(k.x - w.x) < (same ? CLUSTER_DX * 2.2 : CLUSTER_DX) && Math.abs(k.y - w.y) < (same ? CLUSTER_DY * 5 : CLUSTER_DY);
    });
    if (near) { near.n += c.count; if (near.c.base !== c.base) near.mixed = true; continue; }
    if (far && clusters.length >= FAR_TOP_N) continue;
    clusters.push({ c, x: w.x, y: w.y, n: c.count, text: c.text, mixed: false, oy: c.offsetY });
  }
  // 같은 종류끼리만 묶였으면 그 이름을 살린다("강풍주의보 ×4"), 섞였으면 레이어 이름("기상특보 ×6")
  for (const k of clusters) if (k.n > 1) k.text = `${k.mixed ? layer.kind : k.c.base} ×${k.n}`;
  return clusters;
}

/** 라벨 상자 대략 크기 — 한글·한자는 12px, 그 밖은 7px 폭 + 배경 여백 */
function labelBox(k: Cluster, oy = k.oy) {
  let w = 10;
  for (const ch of k.text) w += ch.charCodeAt(0) > 0x2e80 ? 12 : 7;
  const bottom = k.y + oy;
  return { l: k.x - w / 2, r: k.x + w / 2, t: bottom - 20, b: bottom };
}

/** 묶인 결과를 라벨 컬렉션에 반영 — 라벨 객체는 재사용(매번 지우고 만들면 글자 텍스처를 다시 굽는다) */
function applyClusters(labels: Cesium.LabelCollection, clusters: Cluster[]) {
  for (let i = 0; i < clusters.length; i++) {
    const { c, text, oy } = clusters[i];
    let lb = i < labels.length ? labels.get(i) : undefined;
    if (!lb) {
      lb = labels.add({
        position: c.p,
        text,
        font: LABEL_FONT,
        showBackground: true,
        backgroundColor: LABEL_BG,
        backgroundPadding: LABEL_PAD,
        style: Cesium.LabelStyle.FILL,
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      });
    }
    if (lb.text !== text) lb.text = text;
    if (!Cesium.Cartesian3.equals(lb.position, c.p)) lb.position = c.p;
    if ((lb as unknown as { __css?: string }).__css !== c.css) {
      lb.fillColor = color(c.css);
      (lb as unknown as { __css?: string }).__css = c.css;
    }
    if (lb.pixelOffset.y !== oy) lb.pixelOffset = new Cesium.Cartesian2(0, oy);
    lb.id = c.id;
    lb.show = true;
  }
  for (let i = clusters.length; i < labels.length; i++) labels.get(i).show = false;
}

/** 레이어끼리 라벨이 겹치면 우선순위가 높은 레이어가 자리를 갖는다(낮은 쪽은 점만 남고 누르면 상세가 나온다) */
const KIND_PRIORITY = ['비상 신호', '쓰나미', '재난 경보', '분쟁', '공습경보', '감염병', '인터넷 차단', '해협 통항',
  '식량 위기', '전력망 이상', '공역 제한', '보도 급증', '인터넷 경로', '통화 약세'];
const kindRank = (k: string) => { const i = KIND_PRIORITY.indexOf(k); return i < 0 ? KIND_PRIORITY.length : i; };

const toWindow = ((Cesium.SceneTransforms as any).worldToWindowCoordinates
  ?? (Cesium.SceneTransforms as any).wgs84ToWindowCoordinates) as (sc: Cesium.Scene, p: Cesium.Cartesian3, r?: Cesium.Cartesian2) => Cesium.Cartesian2 | undefined;

/** 선택한 사건의 강조 라벨(Globe.tsx) 자리 — 레이어 라벨이 같은 글을 바로 옆에 또 겹쳐 쓰지 않도록 먼저 비워 둔다 */
let selectedAnchor: Cesium.Cartesian3 | null = null;
export function setSelectedLabelAnchor(p: Cesium.Cartesian3 | null) { selectedAnchor = p; declutterDirty = true; }

/** 뷰어당 한 번 — postRender 에 라벨 재배치를 건다 */
const declutterInstalled = new WeakSet<Cesium.Viewer>();
function installDeclutter(viewer: Cesium.Viewer) {
  if (declutterInstalled.has(viewer)) return;
  declutterInstalled.add(viewer);
  const scene = viewer.scene;
  // EllipsoidalOccluder 는 런타임에 export 되지만 타입 정의에서 빠져 있다
  const occluder = new (Cesium as any).EllipsoidalOccluder(Cesium.Ellipsoid.WGS84, scene.camera.positionWC);
  let lastMs = 0;
  let lastCam: Cesium.Cartesian3 | undefined;
  let lastEdge = -1;
  let lastW = 0, lastH = 0;
  let lastTop = '';
  const run = () => {
    const now = performance.now();
    if (now - lastMs < 150 || labelLayers.size === 0) return;
    const canvas = scene.canvas;
    const cRect = canvas.getBoundingClientRect();
    const panel = document.querySelector(OCCLUDER_SELECTOR);
    const pRect = panel?.getBoundingClientRect();
    // 접힌 사이드바는 폭 0 — 그대로 0 이 된다
    const edge = pRect && pRect.width > 0 ? Math.max(0, pRect.right - cRect.left) + 12 : 0;
    // 위쪽 가림 상자(캔버스 좌표, 여백 6px) — 검색 답변이 펼쳐지면 상자가 커진다
    const tops = [...document.querySelectorAll(TOP_OCCLUDER_SELECTOR)].map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ l: r.left - cRect.left - 6, r: r.right - cRect.left + 6, t: r.top - cRect.top - 6, b: r.bottom - cRect.top + 6 }));
    const topKey = tops.map((r) => `${r.l | 0},${r.r | 0},${r.t | 0},${r.b | 0}`).join(';');
    const cam = scene.camera.positionWC;
    const moved = !lastCam || !Cesium.Cartesian3.equalsEpsilon(cam, lastCam, 0, 1);
    if (!moved && !declutterDirty && edge === lastEdge && topKey === lastTop && cRect.width === lastW && cRect.height === lastH) return;
    lastMs = now;
    lastCam = Cesium.Cartesian3.clone(cam, lastCam);
    lastEdge = edge; lastTop = topKey; lastW = cRect.width; lastH = cRect.height;
    declutterDirty = false;
    occluder.cameraPosition = cam;
    const far = scene.camera.positionCartographic.height > FAR_HEIGHT_M;
    const layers = [...labelLayers].filter(([labels]) => !labels.isDestroyed() && labels.show)
      .sort((a, b) => kindRank(a[1].kind) - kindRank(b[1].kind));
    // 레이어 간 자리다툼은 중요도(심각>주의>참고) 먼저, 같으면 레이어 우선순위 — 1위 사건 라벨이 덜 중요한 라벨에 밀리지 않게
    const all = layers.flatMap(([labels, layer], li) =>
      clusterLayer(scene, layer, occluder, edge, cRect.width, cRect.height, far).map((k) => ({ k, labels, li })));
    all.sort((a, b) => Math.floor(b.k.c.importance) - Math.floor(a.k.c.importance) || a.li - b.li);
    const placed: { l: number; r: number; t: number; b: number }[] = [...tops];
    if (selectedAnchor && occluder.isPointVisible(selectedAnchor)) {
      const w = toWindow(scene, selectedAnchor, scratchWin);
      if (w) placed.push({ l: w.x - 130, r: w.x + 130, t: w.y - 60, b: w.y + 18 });
    }
    const kept = new Map<Cesium.LabelCollection, Cluster[]>(layers.map(([labels]) => [labels, []]));
    const hits = (bx: { l: number; r: number; t: number; b: number }) =>
      bx.t < 0 || placed.some((q) => bx.l < q.r && bx.r > q.l && bx.t < q.b && bx.b > q.t);
    for (const { k, labels } of all) {
      // 위 자리가 막히면(검색창 밑·다른 라벨) 점 아래로 한 번 더 시도 — 그래도 막히면 점만 남긴다
      let bx = labelBox(k);
      if (hits(bx)) {
        const below = -k.c.offsetY + 20;
        bx = labelBox(k, below);
        if (hits(bx)) continue;
        k.oy = below;
      }
      placed.push(bx);
      kept.get(labels)!.push(k);
    }
    for (const [labels, list] of kept) applyClusters(labels, list);
    // 카메라가 멈춘 직후 마지막 배치를 화면에 반영
    scene.requestRender();
  };
  scene.postRender.addEventListener(run);
  // 사이드바 접기/펼치기는 카메라를 움직이지 않으므로 크기 변화로 다시 배치
  // 검색창 답변이 펼쳐질 때도 같은 이유로 다시 배치
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => { declutterDirty = true; if (!viewer.isDestroyed()) scene.requestRender(); });
    document.querySelectorAll(`${OCCLUDER_SELECTOR}, ${TOP_OCCLUDER_SELECTOR}`).forEach((el) => ro.observe(el));
  }
}

function sourceDetails(ctx: Ctx, label: string): Record<string, string> {
  return { 출처: ctx.source || label, '데이터 시각': ctx.updatedAt ? fmtTimeKo(ctx.updatedAt) : '미상' };
}

const GDACS_LEVEL_STYLE: Record<string, { css: string; size: number; far: number; rank: number }> = {
  Red: { css: RED, size: 16, far: 2.5e7, rank: 2 },
  Orange: { css: ORANGE, size: 12, far: 1.2e7, rank: 1 },
  Green: { css: GREEN, size: 8, far: 4e6, rank: 0 },
};

const gdacsSpec: LayerSpec<GdacsItem> = {
  id: 'gdacs',
  kind: '재난 경보',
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
      addLabel(ctx, p, g.name || typeKo, st.css, id, { far: st.far, importance: st.rank });
    }
    return items.length;
  },
};

const outagesSpec: LayerSpec<OutageItem> = {
  id: 'outages',
  kind: '인터넷 차단',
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
      addLabel(ctx, p, `${o.name} · 인터넷 차단`, css, id, { far: critical ? 2e7 : 8e6, offsetY: -16, importance: critical ? 1 : 0 });
    }
    return items.length;
  },
};

/** 교란 비율 2% 미만은 정상 범위로 보고 그리지 않는다 (gpsjam.org 기준과 동일) */
const GPSJAM_MIN = 0.02;

const gpsjamSpec: LayerSpec<GpsJamItem> = {
  id: 'gpsjam',
  kind: 'GPS 교란',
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
  kind: '보도 급증',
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
        addLabel(ctx, p, `${nw.place} 보도 ×${ratio.toFixed(1)}`, '#e5c6ff', id, { far: 1.5e7, importance: 1 + Math.min(ratio, 50) / 100 });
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
  kind: '비상 신호',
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
      addLabel(ctx, p, `${cs} ${sq} ${meaning}`, '#ff8a80', id, { offsetY: -14, importance: sq === '7500' ? 2 : 1 });
    }
    return items.length;
  },
};

/* ── 추가 피드 10종: 서버가 같은 모양(title·summary·level·label·details)으로 주므로 렌더러 하나로 그린다 ── */
interface ExtraStyle {
  feed: string; kind: string; css: string; entityType: SelectedEntity['type']; sourceName: string; intervalMs: number;
  /** 라벨을 붙일 최소 단계 — 항목이 많은 레이어는 심각한 것만 */
  labelFrom: 'critical' | 'warning' | 'info';
  ring?: boolean;
  /** 점 색이 어두워 라벨 글자로 읽기 어려울 때, 또는 같은 색 다른 레이어와 라벨을 구분할 때 */
  labelCss?: string;
  /** 채운 점에 1px 흰 테두리 — 같은 빨강 링(국내 지진)과 모양으로 구분 */
  whiteOutline?: boolean;
  /** 같은 이름(label) 항목을 이 거리(km) 안에서 링 하나로 묶는다 — 특보처럼 이웃 구역이 줄줄이 같은 내용일 때 */
  groupKm?: number;
  /** 이 거리보다 멀면 라벨 없이 점·링만 — 지정 없으면 단계별 기본값 */
  labelFar?: number;
}

const toRad = Math.PI / 180;
function distKm(aLat: number, aLng: number, bLat: number, bLng: number) {
  const dLat = (bLat - aLat) * toRad, dLng = (bLng - aLng) * toRad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * toRad) * Math.cos(bLat * toRad) * Math.sin(dLng / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
type Grouped = ExtraFeedItem & { count: number };
/** 같은 label 이면서 첫 항목에서 km 안인 것끼리 하나로 — 위치는 평균, 단계는 가장 높은 것 */
function groupNearby(items: ExtraFeedItem[], km: number): Grouped[] {
  const groups: { seed: ExtraFeedItem; members: ExtraFeedItem[] }[] = [];
  for (const it of items) {
    const g = it.label ? groups.find((x) => x.seed.label === it.label && distKm(x.seed.lat, x.seed.lng, it.lat, it.lng) <= km) : undefined;
    if (g) g.members.push(it); else groups.push({ seed: it, members: [it] });
  }
  return groups.map(({ seed, members }) => {
    if (members.length === 1) return { ...seed, count: 1 };
    const areas = members.map((m) => String(m.details?.구역 ?? m.title.replace(/^[^—]*—\s*/, '')));
    return {
      ...seed,
      id: `${seed.id}+${members.length}`,
      lat: members.reduce((a, m) => a + m.lat, 0) / members.length,
      lng: members.reduce((a, m) => a + m.lng, 0) / members.length,
      title: `${seed.label} — ${members.length}개 구역`,
      summary: areas.join(', '),
      details: { ...(seed.details ?? {}), 구역: areas.join(', '), '묶인 구역 수': members.length },
      count: members.length,
    };
  });
}
const LEVEL_ORDER = { info: 0, warning: 1, critical: 2 } as const;
const LEVEL_SIZE = { info: 7, warning: 11, critical: 15 } as const;
const LEVEL_FAR = { info: 5e6, warning: 1.2e7, critical: 2.5e7 } as const;

function extraSpec(id: string, st: ExtraStyle): LayerSpec<ExtraFeedItem> {
  return {
    id,
    kind: st.kind,
    tight: !!st.groupKm,
    intervalMs: st.intervalMs,
    fetch: () => fetchExtraFeed(st.feed, Math.min(st.intervalMs, 5 * 60_000) - 5_000),
    render: (items, ctx) => {
      // 덜 중요한 것을 먼저 그려 심각한 점이 위에 오게, 라벨은 심각한 것부터 자리를 차지하게
      const sorted = [...items].sort((a, b) => LEVEL_ORDER[b.level ?? 'info'] - LEVEL_ORDER[a.level ?? 'info']);
      const list: Grouped[] = st.groupKm ? groupNearby(sorted, st.groupKm) : sorted.map((it) => ({ ...it, count: 1 }));
      for (const it of list) {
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
          // 묶인 링은 조금 크게 — 여러 구역을 대표한다는 표시
          pixelSize: LEVEL_SIZE[lvl] + 8 + (it.count > 1 ? 4 : 0),
          color: color(st.css, 0.1),
          outlineColor: color(st.css, lvl === 'info' ? 0.6 : 0.95),
          outlineWidth: 2.5,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        } : {
          position: p, id: idTag,
          pixelSize: LEVEL_SIZE[lvl],
          color: color(st.css, lvl === 'info' ? 0.55 : 0.9),
          outlineColor: st.whiteOutline ? Cesium.Color.WHITE.withAlpha(0.9) : lvl === 'critical' ? Cesium.Color.WHITE : color(st.css, 0.4),
          outlineWidth: st.whiteOutline ? 1 : lvl === 'critical' ? 2 : 1,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        });
        if (it.label && LEVEL_ORDER[lvl] >= LEVEL_ORDER[st.labelFrom]) {
          addLabel(ctx, p, it.count > 1 ? `${it.label} ×${it.count}` : it.label, st.labelCss ?? st.css, idTag, {
            far: st.labelFar ?? LEVEL_FAR[lvl], offsetY: st.ring ? -16 : -12, importance: LEVEL_ORDER[lvl], count: it.count, base: it.label,
          });
        }
      }
      return items.length;
    },
  };
}

// 색은 의미 체계를 따른다: 빨강=생명·안전 위협, 주황=공급·물류 차질, 회색=배경 상태·참고.
// 초록(=정상)·청록·보라·파랑은 다른 의미/기존 레이어와 겹쳐 쓰지 않는다. 같은 색끼리는 점/링 모양과 라벨로 구분.
const EXTRA_SPECS: LayerSpec<ExtraFeedItem>[] = [
  extraSpec('chokepointFlow', { feed: 'chokepoints', kind: '해협 통항', css: ORANGE, entityType: 'chokepointFlow', sourceName: 'IMF PortWatch', intervalMs: 30 * 60_000, labelFrom: 'info' }),
  extraSpec('conflict', { feed: 'conflict', kind: '분쟁', css: RED, entityType: 'conflict', sourceName: 'ACLED·UCDP', intervalMs: 15 * 60_000, labelFrom: 'critical' }),
  extraSpec('notam', { feed: 'notam', kind: '공역 제한', css: '#a1a1aa', labelCss: '#d4d4d8', entityType: 'airspace', sourceName: 'EASA·FAA', intervalMs: 15 * 60_000, labelFrom: 'warning', ring: true }),
  extraSpec('grid', { feed: 'grid', kind: '전력망 이상', css: '#ffb340', entityType: 'grid', sourceName: 'ENTSO-E·EIA', intervalMs: 10 * 60_000, labelFrom: 'warning' }),
  extraSpec('outbreaks', { feed: 'outbreaks', kind: '감염병', css: '#e879f9', entityType: 'outbreak', sourceName: 'WHO', intervalMs: 30 * 60_000, labelFrom: 'warning', ring: true }), // 재난문자(빨간 점)·국내 지진·제재 선박(빨간 고리)과 구분되게 자홍 고리
  extraSpec('food', { feed: 'food', kind: '식량 위기', css: '#c8823c', labelCss: '#e0a96d', entityType: 'food', sourceName: 'FEWS NET', intervalMs: 60 * 60_000, labelFrom: 'warning', ring: true }),
  extraSpec('bgp', { feed: 'bgp', kind: '인터넷 경로', css: '#d4d4d8', entityType: 'bgp', sourceName: 'Cloudflare Radar', intervalMs: 15 * 60_000, labelFrom: 'warning' }),
  extraSpec('tsunami', { feed: 'tsunami', kind: '쓰나미', css: RED, entityType: 'tsunami', sourceName: 'NOAA tsunami.gov', intervalMs: 2 * 60_000, labelFrom: 'info', ring: true }),
  extraSpec('airraid', { feed: 'airraid', kind: '공습경보', css: '#ff375f', entityType: 'airraid', sourceName: 'alerts.in.ua', intervalMs: 60_000, labelFrom: 'warning' }),
  extraSpec('fx', { feed: 'fx', kind: '통화 약세', css: '#e5e5ea', entityType: 'fx', sourceName: 'ECB·ExchangeRate-API', intervalMs: 60 * 60_000, labelFrom: 'warning' }),
  // 한국 — 재난문자(빨강: 생명·안전), 기상특보(주황: 생활 차질), 국내 지진(빨강 링)
  // 재난문자=흰 테두리 채운 점 + 빨강 라벨, 국내 지진=빈 링 + 옅은 빨강 라벨 — 같은 빨강이라도 모양·라벨 색으로 갈린다
  extraSpec('kralert', { feed: 'kralert', kind: '재난문자', css: RED, entityType: 'kralert', sourceName: '국민재난안전포털', intervalMs: 3 * 60_000, labelFrom: 'warning', whiteOutline: true }),
  // 특보는 이웃 구역이 같은 내용으로 줄줄이 발효돼 링이 겹친다 → 80km 안 같은 특보는 링 하나, 예비특보까지 라벨, 4,000km 밖은 링만
  extraSpec('krwarn', { feed: 'krwarn', kind: '기상특보', css: ORANGE, entityType: 'krwarn', sourceName: '기상청', intervalMs: 10 * 60_000, labelFrom: 'info', ring: true, groupKm: 80, labelFar: 4e6 }),
  extraSpec('krquake', { feed: 'krquake', kind: '국내 지진', css: RED, labelCss: '#ff8a80', entityType: 'krquake', sourceName: '기상청', intervalMs: 5 * 60_000, labelFrom: 'info', ring: true }),
  // 제재 목록(OpenSanctions·OFAC) × AIS — 선박 아이콘 위에 빨간 링, IMO 일치·MMSI+이름 일치는 critical, MMSI만 일치는 warning
  extraSpec('sanctionedShips', { feed: 'sanctionships', kind: '제재 선박', css: RED, entityType: 'sanctionedShip', sourceName: 'OpenSanctions·OFAC·AIS', intervalMs: 60_000, labelFrom: 'warning', ring: true }),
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
      unregisterLabelLayer(current.labels);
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
      installDeclutter(v);
      registerLabelLayer(labels, spec.kind, spec.tight);
      const n = spec.render(res.items, { points, labels, updatedAt: res.updatedAt, source: res.source });
      finishLabelLayer(labels);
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
