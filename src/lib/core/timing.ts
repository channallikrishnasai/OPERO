import { TimingEntry } from './types';

class TimingLogger {
  private entries: TimingEntry[] = [];
  private sessionStart: number = 0;

  startSession(sessionId: string): void {
    this.sessionStart = performance.now();
    this.entries = [];
    this.log({
      event: 'session.started',
      timestamp: this.sessionStart,
      sessionId,
    });
  }

  log(entry: TimingEntry): void {
    const relative = entry.timestamp - (this.sessionStart || entry.timestamp);
    const relativeStr = (relative / 1000).toFixed(3);
    console.log(
      `[OPERO TIMING] ${relativeStr}s ${entry.event}`,
      entry.turnId ? `turn=${entry.turnId}` : '',
      entry.toolCallId ? `tool=${entry.toolCallId}` : '',
      entry.duration ? `duration=${entry.duration}ms` : '',
      entry.metadata ? JSON.stringify(entry.metadata) : ''
    );
    this.entries.push(entry);
  }

  logWithLatency(event: string, startTimestamp: number, context: Partial<TimingEntry> = {}): void {
    const duration = performance.now() - startTimestamp;
    this.log({
      event,
      timestamp: performance.now(),
      duration: Math.round(duration),
      ...context,
    });
  }

  getEntries(): readonly TimingEntry[] {
    return this.entries;
  }

  getSessionSummary(): { totalEntries: number; totalDuration: number } {
    if (this.entries.length === 0) return { totalEntries: 0, totalDuration: 0 };
    const last = this.entries[this.entries.length - 1];
    return {
      totalEntries: this.entries.length,
      totalDuration: Math.round(last.timestamp - this.sessionStart),
    };
  }

  reset(): void {
    this.entries = [];
    this.sessionStart = 0;
  }
}

export const timingLogger = new TimingLogger();
