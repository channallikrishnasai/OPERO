export interface WindowInfo {
  hwnd: number;
  title: string;
  processName: string;
  pid: number;
  bounds: { x: number; y: number; width: number; height: number };
  isActive: boolean;
  isVisible: boolean;
}

export interface AccessibilityNode {
  elementIndex: number;
  controlType: string;
  name: string;
  value: string | null;
  states: string[];
  bounds: { x: number; y: number; width: number; height: number };
  actions: string[];
  children: AccessibilityNode[];
}

export interface DesktopObservation {
  activeWindow: WindowInfo | null;
  windowList: WindowInfo[];
  accessibilityTree: AccessibilityNode | null;
  focusedElement: { elementIndex: number; controlType: string; name: string } | null;
  screenshot: string | null;
  screenshotWidth: number;
  screenshotHeight: number;
  timestamp: number;
  error?: string;
}

export type CompanionRequest =
  | {
      command: 'get_state';
      screenshotMaxWidth?: number;
      screenshotMaxHeight?: number;
      maxTreeNodes?: number;
      maxTreeDepth?: number;
      screenshotOnly?: boolean;
    }
  | {
      command: 'click';
      elementIndex?: number;
      x?: number;
      y?: number;
    }
  | {
      command: 'type_text';
      elementIndex: number;
      text: string;
    }
  | {
      command: 'keyboard_shortcut';
      keys: string;
    }
  | {
      command: 'clipboard_read';
    }
  | {
      command: 'clipboard_write';
      text: string;
    }
  | {
      command: 'scroll';
      x?: number;
      y?: number;
      clicks: number;
    }
  | {
      command: 'right_click';
      x?: number;
      y?: number;
    }
  | {
      command: 'double_click';
      x?: number;
      y?: number;
    }
  | {
      command: 'window_manage';
      action: 'minimize' | 'maximize' | 'restore' | 'close' | 'focus' | 'move' | 'resize';
      hwnd?: number;
      title?: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
    }
  | {
      command: 'window_list';
    };

export interface WindowListResult {
  windows: WindowInfo[];
  activeHwnd: number | null;
  tree: null;
  screenshot: null;
}

export interface ClickResult {
  method: 'uia_invoke' | 'uia_toggle' | 'uia_click' | 'coordinate';
  elementIndex?: number;
  x?: number;
  y?: number;
  beforeActiveWindow?: string;
  afterActiveWindow?: string;
  changed: boolean;
}

export interface ClickVerification {
  status: 'SUCCESS' | 'UNCERTAIN' | 'FAILED';
  reason: string;
  focusedChanged: boolean;
  targetChanged: boolean;
  windowChanged: boolean;
  treeChanged: boolean;
  beforeFocused?: { elementIndex: number; controlType: string; name: string } | null;
  afterFocused?: { elementIndex: number; controlType: string; name: string } | null;
  beforeTarget?: { name: string; value: string | null; states: string[] } | null;
  afterTarget?: { name: string; value: string | null; states: string[] } | null;
}

export interface TypeTextResult {
  method: 'uia_value' | 'clipboard_paste';
  elementIndex: number;
  textLength: number;
  beforeValue: string | null;
  afterValue: string | null;
  verificationNote?: string;
}

export interface TypeTextVerification {
  status: 'SUCCESS' | 'UNCERTAIN' | 'FAILED';
  reason: string;
  beforeValue: string | null;
  afterValue: string | null;
  valueChanged: boolean;
  textAppeared: boolean;
}

export interface KeyboardShortcutResult {
  keys: string;
  method: 'sendinput';
}

export interface ClipboardResult {
  text: string;
}

export interface ScrollResult {
  clicks: number;
  x: number | null;
  y: number | null;
  method: 'sendinput';
}

export interface RightClickResult {
  x: number | null;
  y: number | null;
  method: 'sendinput';
}

export interface DoubleClickResult {
  x: number | null;
  y: number | null;
  method: 'sendinput';
}

export interface WindowManageResult {
  action: string;
  hwnd?: number;
  title?: string;
  success: boolean;
}

export interface CompanionResponse {
  success: boolean;
  data?: DesktopObservation | ClickResult | TypeTextResult | KeyboardShortcutResult | ClipboardResult | ScrollResult | RightClickResult | DoubleClickResult | WindowManageResult;
  error?: string;
}

export const DEFAULT_MAX_TREE_NODES = 500;
export const DEFAULT_MAX_TREE_DEPTH = 8;
export const DEFAULT_SCREENSHOT_MAX_WIDTH = 1280;
export const DEFAULT_SCREENSHOT_MAX_HEIGHT = 720;
export const DEFAULT_TEXT_LIMIT = 200;
export const MAX_TYPE_TEXT_LENGTH = 4000;
