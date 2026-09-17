import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('opero', {
  runtime: {
    version: () => Promise.resolve('0.1.0'),
    platform: () => Promise.resolve(process.platform),
  },
  tools: {
    execute: (request: { tool: string; input: Record<string, unknown>; callId?: string }) =>
      ipcRenderer.invoke('tools:execute', request),
  },
});
