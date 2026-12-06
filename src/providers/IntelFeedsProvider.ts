/**
 * 의사결정용 신규 레이어 feed (2026-12-06) — 모두 서버 api/feeds/* 경유, 가짜 데이터 없음.
 */
import { fetchFeed, getFeedMeta, type FeedResponse } from './feedClient';

export interface GdacsItem {
  id: string; type: 'EQ' | 'TC' | 'FL' | 'VO' | 'WF' | 'DR' | string; name: string;
  alertLevel: 'Green' | 'Orange' | 'Red' | string; lat: number; lng: number;
  from?: string; to?: string; country?: string; url?: string; severity?: string | number;
}

export interface OutageItem {
  code: string; name: string; entityType: 'country' | 'region' | 'asn' | string;
  level: 'critical' | 'warning' | string; since?: number | string; lat: number; lng: number;
  datasources?: string[];
}

export interface GpsJamItem { h3: string; lat: number; lng: number; pctBad: number; total: number }

export interface NewsSpikeItem {
  place: string; lat: number; lng: number; count2h: number; baseline2h: number;
  ratio: number; conflict?: number; topUrls?: string[]; spike: boolean;
}

/** 레이어 id → 서버 feed 이름 */
export const LAYER_FEED: Record<string, string> = {
  gdacs: 'gdacs', outages: 'outages', gpsjam: 'gpsjam', newsSpikes: 'news',
  mil: 'mil', emergency: 'emergency', flights: 'flights', ships: 'ships',
  earthquakes: 'quakes', satellites: 'tle',
};

function valid<T extends { lat: number; lng: number }>(r: FeedResponse<T>): FeedResponse<T> {
  return { ...r, items: r.items.filter((i) => typeof i?.lat === 'number' && typeof i?.lng === 'number' && isFinite(i.lat) && isFinite(i.lng)) };
}

export const fetchGdacs = async () => valid(await fetchFeed<GdacsItem>('gdacs', { ttlMs: 120_000 }));
export const fetchOutages = async () => valid(await fetchFeed<OutageItem>('outages', { ttlMs: 120_000 }));
export const fetchGpsJam = async () => valid(await fetchFeed<GpsJamItem>('gpsjam', { ttlMs: 20 * 60_000 }));
export const fetchNewsSpikes = async () => valid(await fetchFeed<NewsSpikeItem>('news', { ttlMs: 120_000 }));

export function getIntelMeta(feed: string) {
  return getFeedMeta(feed);
}

export const GDACS_TYPE_KO: Record<string, string> = {
  EQ: '지진', TC: '열대성 저기압', FL: '홍수', VO: '화산', WF: '산불', DR: '가뭄',
};
export const GDACS_LEVEL_KO: Record<string, string> = { Red: '적색(심각)', Orange: '주황(주의)', Green: '녹색(경미)' };
