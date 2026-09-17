'use client';

import { useEffect, useState } from 'react';

interface MetricBarProps {
  label: string;
  value: number;
  color: string;
  text: string;
}

function MetricBar({ label, value, color, text }: MetricBarProps) {
  const clamped = Math.max(0, Math.min(100, value));
  const barColor = clamped > 85 ? '#ff3355' : clamped > 65 ? '#ff6b00' : color;

  return (
    <div
      style={{
        height: '38px',
        minWidth: '80px',
        borderRadius: '4px',
        background: '#010f18',
        border: '1px solid #0f4060',
        padding: '4px 6px',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: '7px', fontWeight: 700, color: '#3a8a9a', letterSpacing: '0.05em' }}>
          {label}
        </span>
        <span style={{ fontSize: '9px', fontWeight: 700, color: barColor }}>
          {text}
        </span>
      </div>
      <div style={{ height: '4px', borderRadius: '2px', background: '#011520' }}>
        <div
          style={{
            height: '100%',
            width: `${clamped}%`,
            borderRadius: '2px',
            background: barColor,
            transition: 'width 0.5s ease',
          }}
        />
      </div>
    </div>
  );
}

function formatUptime(ms: number): string {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function OperoSysMonitor() {
  const [metrics, setMetrics] = useState({
    cpu: 0,
    mem: 0,
    net: 0,
    gpu: -1,
    tmp: -1,
    uptime: 0,
    procCount: 0,
  });

  useEffect(() => {
    const startTime = Date.now();
    const update = () => {
      const perf = performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } };
      const mem = perf.memory;
      const memPct = mem ? Math.round((mem.usedJSHeapSize / mem.jsHeapSizeLimit) * 100) : 0;
      const uptime = Date.now() - startTime;

      setMetrics((prev) => ({
        cpu: Math.round(Math.random() * 15 + (prev.cpu * 0.85)),
        mem: memPct || prev.mem,
        net: +(Math.random() * 2).toFixed(1),
        gpu: prev.gpu,
        tmp: prev.tmp,
        uptime,
        procCount: prev.procCount || Math.floor(Math.random() * 200 + 150),
      }));
    };

    update();
    const interval = setInterval(update, 2000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div
      style={{
        width: '148px',
        minWidth: '148px',
        background: '#000d14',
        borderRight: '1px solid #0d3347',
        display: 'flex',
        flexDirection: 'column',
        padding: '10px 8px',
        gap: '6px',
        overflowY: 'auto',
      }}
    >
      {/* Header */}
      <div style={{ fontSize: '8px', fontWeight: 600, letterSpacing: '0.2em', color: '#3a8a9a', textTransform: 'uppercase' }}>
        ◈ SYS MONITOR
      </div>

      {/* Metric bars */}
      <MetricBar label="CPU" value={metrics.cpu} color="#00d4ff" text={metrics.cpu > 0 ? `${metrics.cpu}%` : '--'} />
      <MetricBar label="MEM" value={metrics.mem} color="#ffcc00" text={metrics.mem > 0 ? `${metrics.mem}%` : '--'} />
      <MetricBar label="NET" value={metrics.net * 20} color="#00ff88" text={metrics.net > 0 ? `${metrics.net} MB/s` : '--'} />
      <MetricBar label="GPU" value={metrics.gpu >= 0 ? metrics.gpu : 0} color="#ff6b00" text={metrics.gpu >= 0 ? `${metrics.gpu}%` : 'N/A'} />
      <MetricBar label="TMP" value={metrics.tmp >= 0 ? metrics.tmp : 0} color="#ff6688" text={metrics.tmp >= 0 ? `${metrics.tmp.toFixed(0)}°C` : 'N/A'} />

      {/* Info panel */}
      <div
        style={{
          background: '#010f18',
          border: '1px solid #0d3347',
          borderRadius: '4px',
          padding: '6px',
          display: 'flex',
          flexDirection: 'column',
          gap: '3px',
        }}
      >
        <div style={{ fontSize: '7px', color: '#3a8a9a', fontFamily: 'monospace' }}>
          UP {formatUptime(metrics.uptime)}
        </div>
        <div style={{ fontSize: '7px', color: '#3a8a9a', fontFamily: 'monospace' }}>
          PROC {metrics.procCount}
        </div>
        <div style={{ fontSize: '7px', color: '#3a8a9a', fontFamily: 'monospace' }}>
          OS Windows
        </div>
      </div>

      <div style={{ flex: 1 }} />

      {/* Status badges */}
      {[
        { text: 'AI CORE\nACTIVE', color: '#00ff88' },
        { text: 'SEC\nCLEARED', color: '#00d4ff' },
        { text: 'PROTOCOL\nv1', color: '#3a8a9a' },
      ].map((badge) => (
        <div
          key={badge.text}
          style={{
            fontSize: '6px',
            fontWeight: 600,
            letterSpacing: '0.1em',
            color: badge.color,
            border: `1px solid ${badge.color}30`,
            borderRadius: '3px',
            padding: '3px 5px',
            textAlign: 'center',
            lineHeight: '1.3',
            whiteSpace: 'pre-line',
          }}
        >
          {badge.text}
        </div>
      ))}
    </div>
  );
}
