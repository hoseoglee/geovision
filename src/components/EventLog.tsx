import { memo, useEffect, useRef, useState } from 'react';
import { useAppStore } from '@/store/useAppStore';
import { useProviderHealthStore } from '@/store/useProviderHealthStore';

interface LogEntry {
  id: number;
  time: string;
  type: 'SAT' | 'ADS-B' | 'AIS' | 'SEISMIC' | 'SYS';
  message: string;
  severity: 'info' | 'warn' | 'critical';
}

const TYPE_COLORS: Record<string, string> = {
  SAT: 'text-cyan-400',
  'ADS-B': 'text-yellow-400',
  AIS: 'text-blue-400',
  SEISMIC: 'text-red-400',
  SYS: 'text-zinc-400',
};

const SEVERITY_BG: Record<string, string> = {
  info: '',
  warn: 'bg-yellow-900/20',
  critical: 'bg-red-900/30',
};

// 실제 데이터 소스 상태 변화만 기록한다 (2026-12-06: 템플릿+난수로 만든 가짜 이벤트 생성 제거)

/** 최근 이벤트 로그 패널 */
export default memo(function EventLog() {
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [, setNextId] = useState(0);
  const activeLayers = useAppStore((s) => s.activeLayers);


  // Inject real provider health change events into the log
  const lastHealthEventId = useRef(0);
  const healthEvents = useProviderHealthStore((s) => s.events);

  useEffect(() => {
    const newEvents = healthEvents.filter((e) => e.id > lastHealthEventId.current);
    if (newEvents.length === 0) return;
    lastHealthEventId.current = newEvents[newEvents.length - 1].id;

    setNextId((prev) => {
      let id = prev;
      const entries: LogEntry[] = newEvents.map((e) => {
        const severity: LogEntry['severity'] =
          e.newStatus === 'error' ? 'critical' :
          e.newStatus === 'degraded' || e.newStatus === 'simulated' ? 'warn' : 'info';
        const now = new Date(e.timestamp);
        return {
          id: ++id,
          time: now.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' }),
          type: 'SYS' as const,
          message: e.message,
          severity,
        };
      });
      setLogs((prevLogs) => [...entries.reverse(), ...prevLogs].slice(0, 12));
      return id;
    });
  }, [healthEvents]);

  return (
    <div className="w-52 pointer-events-none" style={{ contain: 'layout style paint' }}>
      <div className="bg-zinc-900/70 backdrop-blur-sm border border-zinc-700/30 rounded font-mono">
        <div className="px-3 py-1.5 border-b border-zinc-700/30">
          <div className="text-zinc-500 text-[9px] tracking-widest">EVENT LOG</div>
        </div>
        <div className="max-h-48 overflow-hidden px-2 py-1 space-y-0.5">
          {logs.length === 0 && (
            <div className="text-[10px] text-zinc-500 px-1 py-1">No events yet — data source changes appear here.</div>
          )}
          {logs.map((log) => (
            <div key={log.id} className={`text-[9px] px-1 py-0.5 rounded ${SEVERITY_BG[log.severity]}`}>
              <span className="text-zinc-600">{log.time}</span>{' '}
              <span className={TYPE_COLORS[log.type]}>[{log.type}]</span>{' '}
              <span className="text-zinc-400">{log.message}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
})
