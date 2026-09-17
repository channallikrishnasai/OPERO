export interface ApplicationEntry {
  executable: string;
  args: string[];
  searchPaths: string[];
}

export const WINDOWS_REGISTRY: Record<string, ApplicationEntry> = {
  'vscode': {
    executable: 'Code.exe',
    args: [],
    searchPaths: [
      '${LOCALAPPDATA}\\Programs\\Microsoft VS Code\\Code.exe',
      '${PROGRAMFILES}\\Microsoft VS Code\\Code.exe',
      '${PROGRAMFILES(X86)}\\Microsoft VS Code\\Code.exe',
    ],
  },
  'chrome': {
    executable: 'chrome.exe',
    args: [],
    searchPaths: [
      '${LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe',
      '${PROGRAMFILES}\\Google\\Chrome\\Application\\chrome.exe',
      '${PROGRAMFILES(X86)}\\Google\\Chrome\\Application\\chrome.exe',
    ],
  },
  'notepad': {
    executable: 'notepad.exe',
    args: [],
    searchPaths: [
      '${WINDIR}\\System32\\notepad.exe',
    ],
  },
  'explorer': {
    executable: 'explorer.exe',
    args: [],
    searchPaths: [
      '${WINDIR}\\explorer.exe',
    ],
  },
  'whatsapp': {
    executable: 'WhatsApp.exe',
    args: [],
    searchPaths: [
      '${LOCALAPPDATA}\\WhatsApp\\WhatsApp.exe',
      '${PROGRAMFILES}\\WhatsApp\\WhatsApp.exe',
      '${PROGRAMFILES(X86)}\\WhatsApp\\WhatsApp.exe',
    ],
  },
};

export const ALIAS_MAP: Record<string, string> = {
  'vs code': 'vscode',
  'visual studio code': 'vscode',
  'code': 'vscode',
  'chrome': 'chrome',
  'google chrome': 'chrome',
  'notepad': 'notepad',
  'file explorer': 'explorer',
  'explorer': 'explorer',
  'windows explorer': 'explorer',
  'whatsapp': 'whatsapp',
  'whatsapp desktop': 'whatsapp',
};

export function normalizeApplicationName(input: string): string {
  return input.trim().toLowerCase();
}

export function resolveApplication(input: string): ApplicationEntry | null {
  const normalized = normalizeApplicationName(input);
  const key = ALIAS_MAP[normalized];
  if (key && WINDOWS_REGISTRY[key]) {
    return WINDOWS_REGISTRY[key];
  }
  if (WINDOWS_REGISTRY[normalized]) {
    return WINDOWS_REGISTRY[normalized];
  }
  return null;
}
