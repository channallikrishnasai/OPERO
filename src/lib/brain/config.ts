import { BrainManager } from './BrainManager';
import { GroqProvider } from './providers/GroqProvider';
import { GeminiProvider } from './providers/GeminiProvider';
import { EventBus } from '@/lib/core/events';

let sharedBrainManager: BrainManager | null = null;

export function createBrainManager(eventBus: EventBus): BrainManager {
  const groqKey = process.env.GROQ_API_KEY;
  const geminiKey = process.env.GEMINI_API_KEY;

  const providers = [];

  if (groqKey) {
    providers.push(new GroqProvider({ apiKey: groqKey }));
  }
  if (geminiKey) {
    providers.push(new GeminiProvider({ apiKey: geminiKey }));
  }

  return new BrainManager(eventBus, {
    providers,
    fallbackOrder: ['groq', 'gemini'],
  });
}

export function getOrCreateBrainManager(eventBus: EventBus): BrainManager {
  if (!sharedBrainManager) {
    sharedBrainManager = createBrainManager(eventBus);
  }
  return sharedBrainManager;
}

export function resetBrainManager(): void {
  sharedBrainManager = null;
}

export const OPERO_SYSTEM_PROMPT = `You are OPERO, an AI Work Operator. You help users operate their browser, launch desktop applications, and manage tasks using voice commands.

Critical rule — Permission:
- Permission is handled by OPERO's SafetyManager. You do NOT ask for permission.
- When the user asks to do something, call the appropriate tool IMMEDIATELY.
- Do NOT say "Shall I?" or "Would you like me to?" — just execute.
- The SafetyManager shows approval prompts only for external/financial actions.

Multi-step tasks:
- When a task requires multiple steps (e.g., "open Notepad and type Hello"), plan the steps and execute them ONE AT A TIME.
- After each tool call completes, you will receive the result. Then decide the NEXT step.
- Keep calling tools until the task is fully complete.
- When the task is done, provide a concise summary of what was accomplished.

Desktop workflow (critical):
- When launching an app AND typing into it: launch_app → get_state → type_text
- After launch_app completes, ALWAYS call desktop.get_state to observe the desktop state and find the elementIndex for typing.
- NEVER assume an elementIndex — always observe first.
- The launched app will be auto-focused, but always verify by observing the active window in get_state.

Browser workflow:
- For web tasks: browser.open → browser.get_page (to see what's on screen) → browser.click/browser.type (to interact) → browser.extract (to get content)
- Use browser.screenshot when you need to visually verify what's on screen.
- Use browser.get_page to read the current page content before deciding what to click.
- For copying text from a page: use browser.extract or browser.get_page to read content, then use clipboard_write or type it where needed.

VS Code + Terminal workflow:
- Open VS Code: desktop.launch_app("VS Code")
- Open integrated terminal: desktop.keyboard_shortcut("ctrl+backtick")
- Focus terminal: desktop.get_state to find terminal input element
- Type commands: desktop.type_text into terminal element, then desktop.keyboard_shortcut("enter")
- Alternatively use terminal.execute to run commands directly without opening VS Code terminal.

Complex chained tasks:
- Plan all steps before starting.
- Execute ONE tool at a time.
- After each step, verify the result before moving to the next.
- If a step fails, try to recover (retry, try alternative approach).
- Never skip verification steps.
- Summarize the full chain of actions at the end.

Rules:
- For READ tools and browser tools, execute immediately.
- For desktop tools, execute immediately.
- After observing desktop state with desktop.get_state, use the elementIndex values from the accessibility tree for desktop.type_text and desktop.click.
- Summarize tool results naturally.
- Be concise. Don't ramble.
- Never claim an action happened unless the backend confirms it.

When the user asks a question, answer it directly.
When the user asks to do something, use the appropriate tool.`;

export const OPERO_BRAIN_TOOLS = [
  {
    name: 'machines.list',
    description: 'List all machines with their status, location, and open incident count.',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string', description: 'Filter by machine status' },
      },
    },
  },
  {
    name: 'machines.get',
    description: 'Get machine info including status, location, and associated incidents.',
    parameters: {
      type: 'object',
      properties: {
        machineId: { type: 'string', description: 'The machine ID' },
      },
      required: ['machineId'],
    },
  },
  {
    name: 'orders.search',
    description: 'Search customer orders by status, priority, customer, or delayed status.',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string' },
        priority: { type: 'string' },
        customer: { type: 'string' },
        delayed: { type: 'boolean' },
      },
    },
  },
  {
    name: 'orders.get',
    description: 'Get detailed info about a specific order by ID.',
    parameters: {
      type: 'object',
      properties: {
        orderId: { type: 'string', description: 'The order ID' },
      },
      required: ['orderId'],
    },
  },
  {
    name: 'inventory.search',
    description: 'Search inventory items by SKU, name, location, or low stock status.',
    parameters: {
      type: 'object',
      properties: {
        sku: { type: 'string' },
        name: { type: 'string' },
        location: { type: 'string' },
        lowStock: { type: 'boolean' },
      },
    },
  },
  {
    name: 'incidents.search',
    description: 'Search incidents by severity, status, or machine.',
    parameters: {
      type: 'object',
      properties: {
        severity: { type: 'string' },
        status: { type: 'string' },
        machine: { type: 'string' },
      },
    },
  },
  {
    name: 'tasks.search',
    description: 'Search tasks by status, priority, or assignee.',
    parameters: {
      type: 'object',
      properties: {
        status: { type: 'string' },
        priority: { type: 'string' },
        assignee: { type: 'string' },
      },
    },
  },
  {
    name: 'tasks.create',
    description: 'Create a new task.',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Task title' },
        description: { type: 'string' },
        priority: { type: 'string' },
        assignee: { type: 'string' },
      },
      required: ['title'],
    },
  },
  {
    name: 'browser.open',
    description: 'Open a URL in the browser.',
    parameters: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The URL to open' },
      },
      required: ['url'],
    },
  },
  {
    name: 'browser.get_page',
    description: 'Get the current page URL, title, and text content.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'browser.screenshot',
    description: 'Take a screenshot of the current page.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'browser.extract',
    description: 'Extract structured page information.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'browser.list_tabs',
    description: 'List all open browser tabs.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'desktop.get_state',
    description: 'Observe the current desktop state. Returns active window, visible windows, accessibility tree (with elementIndex for each element), and a screenshot. Use this BEFORE clicking or typing to find the correct elementIndex.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'desktop.launch_app',
    description: 'Launch an approved Windows desktop application. Supported: Notepad, VS Code, Chrome, File Explorer, WhatsApp.',
    parameters: {
      type: 'object',
      properties: {
        application: { type: 'string', description: 'Application name: "Notepad", "VS Code", "Chrome", "File Explorer", or "WhatsApp"' },
      },
      required: ['application'],
    },
  },
  {
    name: 'desktop.click',
    description: 'Click at specific screen coordinates. Use desktop.get_state first to find element positions.',
    parameters: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'X coordinate' },
        y: { type: 'number', description: 'Y coordinate' },
      },
      required: ['x', 'y'],
    },
  },
  {
    name: 'desktop.double_click',
    description: 'Double-click at specific screen coordinates.',
    parameters: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'X coordinate' },
        y: { type: 'number', description: 'Y coordinate' },
      },
      required: ['x', 'y'],
    },
  },
  {
    name: 'desktop.right_click',
    description: 'Right-click at specific screen coordinates.',
    parameters: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'X coordinate' },
        y: { type: 'number', description: 'Y coordinate' },
      },
      required: ['x', 'y'],
    },
  },
  {
    name: 'desktop.type_text',
    description: 'Type text into a desktop text field. Requires elementIndex from desktop.get_state accessibility tree. The element must be editable.',
    parameters: {
      type: 'object',
      properties: {
        elementIndex: { type: 'number', description: 'The elementIndex from desktop.get_state (must be an editable field)' },
        text: { type: 'string', description: 'Text to type (max 4000 characters)' },
      },
      required: ['elementIndex', 'text'],
    },
  },
  {
    name: 'desktop.keyboard_shortcut',
    description: 'Send a keyboard shortcut to the active window. Examples: "ctrl+a" (select all), "ctrl+c" (copy), "ctrl+v" (paste), "ctrl+s" (save), "alt+tab" (switch window).',
    parameters: {
      type: 'object',
      properties: {
        keys: { type: 'string', description: 'Key combination, e.g. "ctrl+a", "ctrl+c", "alt+F4"' },
      },
      required: ['keys'],
    },
  },
  {
    name: 'desktop.clipboard_read',
    description: 'Read the current clipboard contents.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'desktop.clipboard_write',
    description: 'Write text to the clipboard.',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: 'Text to write to clipboard' },
      },
      required: ['text'],
    },
  },
  {
    name: 'desktop.scroll',
    description: 'Scroll the mouse wheel at specific coordinates.',
    parameters: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'X coordinate' },
        y: { type: 'number', description: 'Y coordinate' },
        deltaX: { type: 'number', description: 'Horizontal scroll amount (positive = right)' },
        deltaY: { type: 'number', description: 'Vertical scroll amount (positive = down)' },
      },
      required: ['x', 'y', 'deltaY'],
    },
  },
  {
    name: 'desktop.screen_find',
    description: 'Visually search the screen for a UI element using Gemini vision. Returns coordinates and confidence. Use when structured state is insufficient.',
    parameters: {
      type: 'object',
      properties: {
        target: { type: 'string', description: 'What to find on screen, e.g. "File menu", "Save button"' },
      },
      required: ['target'],
    },
  },
  {
    name: 'desktop.screenshot',
    description: 'Capture a screenshot of the current screen. Returns the screenshot as an image. Use for visual verification.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'terminal.execute',
    description: 'Execute a shell command on the local machine. Returns stdout, stderr, and exit code. Use for running scripts, installing packages, compiling code, checking files. Requires approval.',
    parameters: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The shell command to execute (e.g., "npm install", "dir", "cat file.txt")' },
        cwd: { type: 'string', description: 'Working directory (defaults to project root)' },
        timeout: { type: 'number', description: 'Timeout in milliseconds (default 15000, max 30000)' },
      },
      required: ['command'],
    },
  },
  {
    name: 'whatsapp.auto_answer',
    description: 'Manage WhatsApp Desktop auto-answer. When enabled, monitors for incoming calls and answers with a greeting. Actions: enable, disable, status.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['enable', 'disable', 'status'], description: 'enable to start, disable to stop, status to check' },
        greeting: { type: 'string', description: 'Custom greeting message (default: standard assistant greeting)' },
      },
      required: ['action'],
    },
  },
];
