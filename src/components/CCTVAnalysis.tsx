import { useState, useCallback } from 'react';
import type { CCTVData } from '@/providers/CCTVProvider';

interface AnalysisResult {
  analysis: string;
  crowdDensity: string;
  trafficLevel: string;
  weather: string;
  timestamp: number;
  simulated?: boolean;
}

const BADGE_COLORS: Record<string, string> = {
  low: 'bg-green-900/50 text-green-400 border-green-500/40',
  medium: 'bg-yellow-900/50 text-yellow-400 border-yellow-500/40',
  high: 'bg-red-900/50 text-red-400 border-red-500/40',
  normal: 'bg-green-900/50 text-green-400 border-green-500/40',
  light: 'bg-green-900/50 text-green-400 border-green-500/40',
  moderate: 'bg-yellow-900/50 text-yellow-400 border-yellow-500/40',
  heavy: 'bg-red-900/50 text-red-400 border-red-500/40',
  congested: 'bg-red-900/50 text-red-400 border-red-500/40',
  clear: 'bg-cyan-900/50 text-cyan-400 border-cyan-500/40',
  sunny: 'bg-yellow-900/50 text-yellow-300 border-yellow-500/40',
  cloudy: 'bg-zinc-800/50 text-zinc-400 border-zinc-500/40',
  overcast: 'bg-zinc-800/50 text-zinc-400 border-zinc-500/40',
  rainy: 'bg-blue-900/50 text-blue-400 border-blue-500/40',
  foggy: 'bg-zinc-800/50 text-zinc-300 border-zinc-400/40',
  snowy: 'bg-white/10 text-white border-white/30',
  unknown: 'bg-zinc-800/50 text-zinc-500 border-zinc-600/40',
};

function getBadgeClass(value: string): string {
  return BADGE_COLORS[value] ?? BADGE_COLORS['unknown'];
}

export default function CCTVAnalysis({ cctv }: { cctv: CCTVData }) {
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const analyze = useCallback(async () => {
    setLoading(true);
    setError(null);
    setResult(null);

    try {
      // 정지 이미지(썸네일)가 있는 카메라만 분석한다. 없으면 분석하지 않는다 — 예전엔 가짜 분석문을 만들어 보여줬다(2026-12-06 제거)
      // 공공 교통 카메라·EarthCam·Skyline 은 imageUrl 이 정지화면이다(싱가포르처럼 서버 내부 주소면 제외)
      const imageUrl = cctv.thumbnailUrl || (cctv.imageUrl?.startsWith('http') ? cctv.imageUrl : undefined);
      if (!imageUrl) {
        setError('이 카메라는 정지 이미지를 얻을 수 없어 AI 분석을 할 수 없습니다.');
        return;
      }

      const res = await fetch(import.meta.env.BASE_URL + 'api/ai/analyze-cctv', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageUrl,
          cameraName: cctv.name,
          location: `${cctv.city}, ${cctv.country}`,
        }),
      });

      if (!res.ok) {
        setError(`분석 서버 응답 오류 (HTTP ${res.status}) — 잠시 후 다시 시도하세요.`);
        return;
      }

      const data = await res.json();
      setResult(data);
    } catch {
      setError('분석 서버에 연결할 수 없습니다.');
    } finally {
      setLoading(false);
    }
  }, [cctv]);

  return (
    <div className="border-t border-zinc-700/40">
      {/* Analyze button */}
      {!result && !loading && (
        <div className="px-3 py-2">
          <button
            onClick={analyze}
            disabled={loading}
            className="w-full flex items-center justify-center gap-1.5 text-[10px] font-bold
              py-1.5 rounded border transition-all hover:brightness-125
              text-purple-400 border-purple-500/40 bg-purple-900/30 hover:bg-purple-800/40"
          >
            <span className="text-xs">◉</span>
            <span>AI ANALYZE</span>
          </button>
        </div>
      )}

      {/* Loading state */}
      {loading && (
        <div className="px-3 py-3 text-center">
          <span className="text-purple-400 text-[10px] font-bold tracking-widest animate-pulse">
            ANALYZING FEED...
          </span>
        </div>
      )}

      {/* Error state */}
      {error && (
        <div className="px-3 py-2">
          <div className="text-red-400 text-[10px]">{error}</div>
          <button
            onClick={analyze}
            className="mt-1 text-[9px] text-zinc-500 hover:text-zinc-300 underline"
          >
            RETRY
          </button>
        </div>
      )}

      {/* Result */}
      {result && (
        <div className="px-3 py-2 space-y-2">
          {/* Simulated badge */}
          {result.simulated && (
            <div className="text-[8px] text-yellow-500 tracking-wider font-bold">
              ⚠ SIMULATED — YouTube 스트림은 이미지 추출 불가
            </div>
          )}

          {/* Badges */}
          <div className="flex flex-wrap gap-1">
            <span className={`text-[8px] px-1.5 py-0.5 rounded border ${getBadgeClass(result.crowdDensity)}`}>
              CROWD: {result.crowdDensity.toUpperCase()}
            </span>
            <span className={`text-[8px] px-1.5 py-0.5 rounded border ${getBadgeClass(result.trafficLevel)}`}>
              TRAFFIC: {result.trafficLevel.toUpperCase()}
            </span>
            <span className={`text-[8px] px-1.5 py-0.5 rounded border ${getBadgeClass(result.weather)}`}>
              WEATHER: {result.weather.toUpperCase()}
            </span>
          </div>

          {/* Analysis text */}
          <div className="text-[9px] text-zinc-300 leading-relaxed">
            {result.analysis.replace('[SIMULATED] ', '').replace(`${cctv.name}: `, '')}
          </div>

          {/* Timestamp */}
          <div className="text-[8px] text-zinc-600">
            {new Date(result.timestamp).toLocaleTimeString('en-US', { hour12: false })}
          </div>

          {/* Re-analyze button */}
          <button
            onClick={analyze}
            className="text-[9px] text-purple-500 hover:text-purple-300 underline"
          >
            RE-ANALYZE
          </button>
        </div>
      )}
    </div>
  );
}
