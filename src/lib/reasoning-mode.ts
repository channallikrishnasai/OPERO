export type ReasoningMode = 'opero' | 'assemblyai';

const MODE_KEY = 'OPERO_REASONING_MODE';

export function getReasoningMode(): ReasoningMode {
  if (typeof process !== 'undefined' && process.env) {
    const raw = process.env[MODE_KEY];
    if (raw === 'assemblyai') return 'assemblyai';
  }
  return 'opero';
}

export function isOperoReasoning(): boolean {
  return getReasoningMode() === 'opero';
}

export function isAssemblyAIReasoning(): boolean {
  return getReasoningMode() === 'assemblyai';
}

export function getReasoningModeForClient(): ReasoningMode {
  if (typeof window !== 'undefined') {
    const stored = window.localStorage.getItem(MODE_KEY);
    if (stored === 'assemblyai' || stored === 'opero') return stored;
  }
  return getReasoningMode();
}
