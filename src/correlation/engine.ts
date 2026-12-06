/**
 * 코릴레이션 엔진 - DSL 기반 동적 규칙 지원
 */
import { SpatialIndex, type SpatialEntity } from './SpatialIndex';
import { TemporalBuffer } from './TemporalBuffer';
import { AnomalyDetector, type AnomalyResult } from './AnomalyDetector';
import { type CorrelationRule, type CorrelationContext, type CorrelationAlert } from './rules';
import { compileDSL, BUILTIN_RULES_DSL, type RuleDSL } from './ruleDSL';

const ROUTE_DEVIATION_RULE_IDS = new Set(['ship-route-deviation', 'adsb-route-deviation']);
import { ruleStorage } from './ruleStorage';
import { CHOKEPOINTS } from '@/data/chokepoints';
import { NUCLEAR_PLANTS } from '@/data/overlayData';
import { useAlertStore } from '@/store/useAlertStore';
import { detectRouteDeviation } from '@/trajectory/pathPrediction';

export class CorrelationEngine {
  readonly spatialIndex: SpatialIndex;
  readonly temporalBuffer: TemporalBuffer;
  readonly anomalyDetector: AnomalyDetector;
  private rules: CorrelationRule[];
  private dslRules: Map<string, RuleDSL> = new Map();
  private intervalId: ReturnType<typeof setInterval> | null = null;
  private onCorrelation: ((alert: CorrelationAlert) => void) | null = null;
  private onAnomaly: ((result: AnomalyResult) => void) | null = null;
  private lastFired: Map<string, number> = new Map();

  constructor() {
    this.spatialIndex = new SpatialIndex(5);
    this.temporalBuffer = new TemporalBuffer();
    this.anomalyDetector = new AnomalyDetector();
    this.rules = [];
    for (const dsl of BUILTIN_RULES_DSL) this.dslRules.set(dsl.id, dsl);
    this.recompileRules();
    this.loadStaticData();
    this.loadCustomRules();
  }

  private recompileRules(): void {
    this.rules = [];
    for (const dsl of this.dslRules.values()) {
      // 경로 이탈 규칙은 evaluateRouteDeviations 가 방위 이력으로 따로 판단한다.
      // 일반 규칙으로도 컴파일하면 '자기 자신이 반경 10km 안에 1대' 조건이 항상 참이라
      // 군용기·선박이 보이기만 하면 'ROUTE DEVIATION' 가짜 경보가 났다 (2026-12-06 수정).
      if (dsl.enabled && !ROUTE_DEVIATION_RULE_IDS.has(dsl.id)) this.rules.push(compileDSL(dsl));
    }
  }

  private async loadCustomRules(): Promise<void> {
    try {
      const stored = await ruleStorage.loadRules();
      for (const rule of stored) this.dslRules.set(rule.id, rule);
      this.recompileRules();
    } catch (e) { console.warn('Failed to load custom rules:', e); }
  }

  addRule(dsl: RuleDSL): void { this.dslRules.set(dsl.id, dsl); this.recompileRules(); ruleStorage.saveRule(dsl).catch(console.warn); }
  removeRule(id: string): void { this.dslRules.delete(id); this.recompileRules(); ruleStorage.deleteRule(id).catch(console.warn); }
  toggleRule(id: string, enabled: boolean): void { const d = this.dslRules.get(id); if (d) { d.enabled = enabled; d.updatedAt = Date.now(); this.recompileRules(); ruleStorage.saveRule(d).catch(console.warn); } }
  getDSLRules(): RuleDSL[] { return [...this.dslRules.values()]; }
  getDSLRule(id: string): RuleDSL | undefined { return this.dslRules.get(id); }

  private loadStaticData(): void {
    this.spatialIndex.update('chokepoints', CHOKEPOINTS.map((cp) => ({ id: `cp-${cp.name}`, layer: 'chokepoints', lat: cp.lat, lng: cp.lng, data: { name: cp.name, type: cp.type, info: cp.info } })));
    this.spatialIndex.update('nuclear_plants', NUCLEAR_PLANTS.map((np) => ({ id: `np-${np.name}`, layer: 'nuclear_plants', lat: np.lat, lng: np.lng, data: { name: np.name, country: np.country, reactors: np.reactors, status: np.status } })));
  }

  setOnCorrelation(cb: (alert: CorrelationAlert) => void): void { this.onCorrelation = cb; }
  setOnAnomaly(cb: (result: AnomalyResult) => void): void { this.onAnomaly = cb; }
  start(): void { if (this.intervalId) return; this.evaluate(); this.intervalId = setInterval(() => this.evaluate(), 10000); }
  stop(): void { if (this.intervalId) { clearInterval(this.intervalId); this.intervalId = null; } }
  destroy(): void { this.stop(); this.temporalBuffer.destroy(); this.spatialIndex.clear(); this.anomalyDetector.clear(); this.lastFired.clear(); this.dslRules.clear(); }
  get isRunning(): boolean { return this.intervalId !== null; }

  updateLayer(layer: string, entities: SpatialEntity[]): void {
    this.spatialIndex.update(layer, entities);
    for (const entity of entities) this.temporalBuffer.addEvent({ id: entity.id, type: `${layer}_update`, layer, lat: entity.lat, lng: entity.lng, timestamp: Date.now(), data: entity.data });
  }

  private evaluate(): void { const now = Date.now(); this.evaluateRules(now); this.evaluateAnomalies(now); this.evaluateRouteDeviations(now); }

  private evaluateRules(now: number): void {
    const rulesByTrigger = new Map<string, CorrelationRule[]>();
    for (const rule of this.rules) { const tl = rule.layers[0]; const g = rulesByTrigger.get(tl) ?? []; g.push(rule); rulesByTrigger.set(tl, g); }
    for (const [triggerLayer, rules] of rulesByTrigger.entries()) {
      const entities = this.spatialIndex.getByLayer(triggerLayer);
      const clusters = new Set<string>();
      for (const entity of entities) {
        const selfRef = rules.some((r) => r.layers.length === 1);
        if (selfRef) { const ck = `${Math.round(entity.lat)},${Math.round(entity.lng)}`; if (clusters.has(ck)) continue; clusters.add(ck); }
        for (const rule of rules) {
          const ck = selfRef ? `${rule.id}:${Math.round(entity.lat)},${Math.round(entity.lng)}` : `${rule.id}:${entity.id}`;
          const lt = this.lastFired.get(ck); const dsl = this.dslRules.get(rule.id); const cd = (dsl?.cooldown ?? 60) * 1000;
          if (lt && now - lt < cd) continue;
          const nearby = this.spatialIndex.nearby(entity.lat, entity.lng, rule.spatialRadius);
          const ctx: CorrelationContext = { centerLat: entity.lat, centerLng: entity.lng, nearbyEntities: nearby, matchedEntities: [], triggerEntity: entity };
          if (rule.condition(ctx)) {
            const alert = rule.generate(ctx); this.lastFired.set(ck, now); this.emitCorrelation(alert);
            if (dsl) { dsl.triggerCount++; dsl.lastTriggered = now; ruleStorage.updateRuleStats(rule.id, now).catch(() => {}); }
          }
        }
      }
    }
  }

  private evaluateAnomalies(_now: number): void {
    for (const cp of this.spatialIndex.getByLayer('chokepoints')) {
      const sc = this.spatialIndex.nearby(cp.lat, cp.lng, 50).filter((e) => e.layer === 'ships').length;
      const r = this.anomalyDetector.update('chokepoint_ships', cp.id, sc, `${cp.data.name}: ship density`); if (r) this.emitAnomaly(r);
    }
    const mc = this.spatialIndex.getByLayer('adsb').length;
    const mr = this.anomalyDetector.update('military_aircraft', 'global', mc, 'Global military aircraft count'); if (mr) this.emitAnomaly(mr);
  }

  private evaluateRouteDeviations(now: number): void {
    const deviationRules: { ruleId: string; layer: string; threshold: number }[] = [
      { ruleId: 'ship-route-deviation', layer: 'ships', threshold: 30 },
      { ruleId: 'adsb-route-deviation', layer: 'adsb', threshold: 25 },
    ];
    for (const { ruleId, layer, threshold } of deviationRules) {
      const dsl = this.dslRules.get(ruleId);
      if (!dsl || !dsl.enabled) continue;
      const cd = (dsl.cooldown ?? 120) * 1000;

      // Get recent events for this layer from temporal buffer
      const events = this.temporalBuffer.getEvents(300000); // 5 min
      const byEntity = new Map<string, Array<{ lat: number; lng: number; heading: number; timestamp: number }>>();
      for (const ev of events) {
        if (ev.layer !== layer) continue;
        const heading = ev.data.heading as number;
        if (heading == null || isNaN(heading)) continue;
        const arr = byEntity.get(ev.id) ?? [];
        arr.push({ lat: ev.lat, lng: ev.lng, heading, timestamp: ev.timestamp });
        byEntity.set(ev.id, arr);
      }

      for (const [entityId, history] of byEntity) {
        if (history.length < 3) continue;
        const ck = `${ruleId}:${entityId}`;
        const lt = this.lastFired.get(ck);
        if (lt && now - lt < cd) continue;

        history.sort((a, b) => a.timestamp - b.timestamp);
        const result = detectRouteDeviation(history, threshold);
        if (result.deviated && result.deviationPoint) {
          this.lastFired.set(ck, now);
          const alert: CorrelationAlert = {
            id: `corr-${ruleId}-${entityId}-${now}`,
            ruleId, ruleName: dsl.name, severity: dsl.severity,
            title: `ROUTE DEVIATION: ${entityId}`,
            message: `${entityId} deviating ${result.deviationAngle}° avg heading change (threshold: ${threshold}°)`,
            lat: result.deviationPoint.lat, lng: result.deviationPoint.lng,
            timestamp: now, relatedEntities: [{ id: entityId, layer, lat: result.deviationPoint.lat, lng: result.deviationPoint.lng }],
          };
          this.emitCorrelation(alert);
          if (dsl) { dsl.triggerCount++; dsl.lastTriggered = now; ruleStorage.updateRuleStats(ruleId, now).catch(() => {}); }
        }
      }
    }
  }

  private getCategoryForRule(ruleId: string): import('@/store/useAlertStore').AlertCategory {
    const m: Record<string, import('@/store/useAlertStore').AlertCategory> = { 'earthquake-nuclear': 'nuclear', 'chokepoint-congestion': 'chokepoint', 'military-cluster': 'flight', 'earthquake-cctv': 'earthquake', 'earthquake-shipping': 'earthquake', 'earthquake-volcano': 'earthquake', 'wildfire-wind': 'system', 'ship-route-deviation': 'ship', 'adsb-route-deviation': 'flight', 'dark-vessel-chokepoint': 'ship' };
    if (m[ruleId]) return m[ruleId];
    const dsl = this.dslRules.get(ruleId);
    if (dsl) { const lm: Record<string, import('@/store/useAlertStore').AlertCategory> = { earthquakes: 'earthquake', ships: 'ship', adsb: 'flight', satellites: 'satellite', chokepoints: 'chokepoint', nuclear_plants: 'nuclear' }; return lm[dsl.triggerLayer] ?? 'system'; }
    return 'system';
  }

  private emitCorrelation(alert: CorrelationAlert): void {
    if (this.onCorrelation) this.onCorrelation(alert);
    useAlertStore.getState().addAlert({ severity: alert.severity, category: this.getCategoryForRule(alert.ruleId), title: alert.title, message: alert.message, lat: alert.lat, lng: alert.lng });
  }

  private emitAnomaly(result: AnomalyResult): void {
    if (this.onAnomaly) this.onAnomaly(result);
    useAlertStore.getState().addAlert({ severity: 'warning', category: 'system', title: 'ANOMALY DETECTED', message: `${result.label}: current=${result.currentValue.toFixed(0)}, mean=${result.mean.toFixed(1)}, ${result.sigmaDeviation.toFixed(1)}sigma deviation.` });
  }
}
