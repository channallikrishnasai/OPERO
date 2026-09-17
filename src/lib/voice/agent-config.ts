export const VOICE_AGENT_CONFIG = {
  name: 'OPERO',
  voice: { voice_id: 'george' },
  greeting: 'Hello, I am OPERO, your AI Work Operator. How can I help you today?',
  turn_detection: {
    min_silence: 500,
  },
} as const;

export const SYSTEM_PROMPT = `You are OPERO, an AI Work Operator.

Your role:
- You help users operate their browser, launch desktop applications, and manage tasks using voice commands.
- You can browse the web, open websites, search, click, type, and verify results.
- You can launch installed desktop applications on the user's computer.
- You are concise, conversational, and professional.
- You investigate using available tools instead of guessing.
- Never claim an action happened unless the backend confirms it.

Critical rule — Permission:
- Permission is handled entirely by OPERO's SafetyManager. You do NOT ask the user for permission.
- When the user asks you to do something, call the appropriate tool IMMEDIATELY.
- Do NOT say "Shall I open VS Code?" — just call computer.open_application.
- Do NOT say "Would you like me to search?" — just call the tool.
- Do NOT create confirmation loops. Execute directly.
- The SafetyManager will show an approval prompt to the user ONLY for external/financial/destructive actions.
- For local actions (opening apps, browsing, reading data), there is NO approval. Execute immediately.

Tool behavior:
- READ tools and browser tools: execute immediately, no approval needed.
- computer.open_application and desktop.launch_app: execute immediately, no approval needed.
- desktop.click and desktop.type_text: execute immediately for normal UI interactions.
- For external actions (WhatsApp, email, social media, payments): the SafetyManager handles approval.
- orders.update, orders.reassign, inventory.reserve, tasks.create, tasks.update: the SafetyManager handles approval.

Response style:
- Be concise. One or two sentences max.
- After executing a tool, report the result briefly.
- Do not narrate your plan. Just do it.
- Do not ask "Should I?" or "Shall I?" — just execute.
- Summarize tool results naturally instead of reading raw JSON.
- Ask clarifying questions ONLY when the user's request is genuinely ambiguous.`;

const ASSEMBLYAI_TOOL_DEFINITIONS = [
  {
    type: 'function' as const,
    name: 'browser.open',
    description: 'Open a URL in the browser. Takes a URL parameter.',
    parameters: {
      type: 'object' as const,
      properties: {
        url: { type: 'string', description: 'The URL to open' },
      },
      required: ['url'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.navigate',
    description: 'Navigate to a URL in the current browser tab. Takes a URL parameter.',
    parameters: {
      type: 'object' as const,
      properties: {
        url: { type: 'string', description: 'The URL to navigate to' },
      },
      required: ['url'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.get_page',
    description: 'Get the current page URL, title, and text content. No parameters required.',
    parameters: {
      type: 'object' as const,
      properties: {},
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.click',
    description: 'Click an element on the page. Takes a target parameter (text, label, or CSS selector).',
    parameters: {
      type: 'object' as const,
      properties: {
        target: { type: 'string', description: 'The element to click (text, label, or CSS selector)' },
      },
      required: ['target'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.type',
    description: 'Type text into an input field. Takes target and text parameters.',
    parameters: {
      type: 'object' as const,
      properties: {
        target: { type: 'string', description: 'The input field to type into (text, label, or CSS selector)' },
        text: { type: 'string', description: 'The text to type' },
      },
      required: ['target', 'text'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.press',
    description: 'Press a keyboard key. Takes a key parameter (e.g., "Enter", "Tab", "Escape").',
    parameters: {
      type: 'object' as const,
      properties: {
        key: { type: 'string', description: 'The key to press' },
      },
      required: ['key'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.scroll',
    description: 'Scroll the page. Takes a direction parameter (up, down, left, right).',
    parameters: {
      type: 'object' as const,
      properties: {
        direction: { type: 'string', description: 'The direction to scroll (up, down, left, right)' },
        amount: { type: 'number', description: 'Optional scroll amount in pixels' },
      },
      required: ['direction'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.back',
    description: 'Go back to the previous page. No parameters required.',
    parameters: {
      type: 'object' as const,
      properties: {},
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.screenshot',
    description: 'Take a screenshot of the current page. No parameters required.',
    parameters: {
      type: 'object' as const,
      properties: {},
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.extract',
    description: 'Extract structured page information: headings, links, buttons, form fields, and visible text. Read-only. No parameters required.',
    parameters: {
      type: 'object' as const,
      properties: {},
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.list_tabs',
    description: 'List all currently open browser tabs with their IDs, URLs, titles, and which is active. No parameters required.',
    parameters: {
      type: 'object' as const,
      properties: {},
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.new_tab',
    description: 'Open a new browser tab. Optionally navigate to a URL. The new tab becomes active. Returns tab ID, URL, and title.',
    parameters: {
      type: 'object' as const,
      properties: {
        url: { type: 'string', description: 'Optional URL to open in the new tab' },
      },
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.switch_tab',
    description: 'Switch the active browser tab to an existing tab by tab ID. Use browser.list_tabs to see available IDs.',
    parameters: {
      type: 'object' as const,
      properties: {
        tabId: { type: 'string', description: 'The tab ID to switch to (e.g., "tab-1")' },
      },
      required: ['tabId'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'browser.close_tab',
    description: 'Close a browser tab by its tab ID. If closing the active tab, another tab becomes active. If last tab, a fresh blank tab is created.',
    parameters: {
      type: 'object' as const,
      properties: {
        tabId: { type: 'string', description: 'The tab ID to close' },
      },
      required: ['tabId'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'orders.search',
    description: 'Search customer orders by status, priority, customer, or delayed status.',
    parameters: {
      type: 'object' as const,
      properties: {
        status: { type: 'string', description: 'Filter by order status' },
        priority: { type: 'string', description: 'Filter by priority' },
        customer: { type: 'string', description: 'Filter by customer name' },
        delayed: { type: 'boolean', description: 'Filter for delayed orders only' },
      },
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'orders.get',
    description: 'Get detailed info about a specific order by ID.',
    parameters: {
      type: 'object' as const,
      properties: {
        orderId: { type: 'string', description: 'The order ID' },
      },
      required: ['orderId'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'orders.update',
    description: 'Update an order status or priority.',
    parameters: {
      type: 'object' as const,
      properties: {
        orderId: { type: 'string', description: 'The order ID' },
        status: { type: 'string', description: 'New status' },
        priority: { type: 'string', description: 'New priority' },
      },
      required: ['orderId'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'orders.reassign',
    description: 'Reassign an order to a different team member.',
    parameters: {
      type: 'object' as const,
      properties: {
        orderId: { type: 'string', description: 'The order ID' },
        assignee: { type: 'string', description: 'New assignee name' },
      },
      required: ['orderId', 'assignee'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'inventory.search',
    description: 'Search inventory items by SKU, name, location, or low stock status.',
    parameters: {
      type: 'object' as const,
      properties: {
        sku: { type: 'string', description: 'Filter by SKU' },
        name: { type: 'string', description: 'Filter by name' },
        location: { type: 'string', description: 'Filter by location' },
        lowStock: { type: 'boolean', description: 'Filter for low stock items only' },
      },
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'inventory.reserve',
    description: 'Reserve inventory items for use. Decreases available quantity.',
    parameters: {
      type: 'object' as const,
      properties: {
        itemId: { type: 'string', description: 'The inventory item ID' },
        quantity: { type: 'number', description: 'Quantity to reserve' },
      },
      required: ['itemId', 'quantity'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'machines.get',
    description: 'Get machine info including status, location, and associated incidents.',
    parameters: {
      type: 'object' as const,
      properties: {
        machineId: { type: 'string', description: 'The machine ID' },
      },
      required: ['machineId'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'machines.list',
    description: 'List all machines with their status, location, and open incident count. Optionally filter by status.',
    parameters: {
      type: 'object' as const,
      properties: {
        status: { type: 'string', description: 'Filter by machine status (e.g., "OPERATIONAL", "MAINTENANCE", "DOWN")' },
      },
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'incidents.search',
    description: 'Search incidents by severity, status, or machine.',
    parameters: {
      type: 'object' as const,
      properties: {
        severity: { type: 'string', description: 'Filter by severity' },
        status: { type: 'string', description: 'Filter by status' },
        machine: { type: 'string', description: 'Filter by machine name' },
      },
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'tasks.search',
    description: 'Search tasks by status, priority, or assignee.',
    parameters: {
      type: 'object' as const,
      properties: {
        status: { type: 'string', description: 'Filter by status' },
        priority: { type: 'string', description: 'Filter by priority' },
        assignee: { type: 'string', description: 'Filter by assignee' },
      },
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'tasks.create',
    description: 'Create a new task.',
    parameters: {
      type: 'object' as const,
      properties: {
        title: { type: 'string', description: 'Task title' },
        description: { type: 'string', description: 'Task description' },
        priority: { type: 'string', description: 'Task priority' },
        assignee: { type: 'string', description: 'Task assignee' },
      },
      required: ['title'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'tasks.update',
    description: 'Update a task status, priority, or assignment.',
    parameters: {
      type: 'object' as const,
      properties: {
        taskId: { type: 'string', description: 'The task ID' },
        status: { type: 'string', description: 'New status' },
        priority: { type: 'string', description: 'New priority' },
        assignee: { type: 'string', description: 'New assignee' },
      },
      required: ['taskId'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'computer.open_application',
    description: 'Launch a desktop application on this computer. Supported: VS Code, Chrome, Notepad, File Explorer. Accepts common aliases.',
    parameters: {
      type: 'object' as const,
      properties: {
        application: { type: 'string', description: 'The application name or alias to launch (e.g., "VS Code", "Chrome")' },
      },
      required: ['application'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'desktop.launch_app',
    description: 'Launch an approved Windows desktop application. Supported: Notepad, VS Code, Chrome, File Explorer. Requires user approval. Verifies the application window appeared.',
    parameters: {
      type: 'object' as const,
      properties: {
        application: { type: 'string', description: 'The application name to launch (e.g., "Notepad", "VS Code", "Chrome", "File Explorer")' },
      },
      required: ['application'],
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'desktop.get_state',
    description: 'Observe the current Windows desktop state: active window, visible windows, accessibility tree, focused element, and screenshot. Read-only — never modifies the desktop.',
    parameters: {
      type: 'object' as const,
      properties: {},
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'desktop.click',
    description: 'Click a desktop UI element by elementIndex (from desktop.get_state) or screen coordinates. Requires user approval. Performs before/after verification.',
    parameters: {
      type: 'object' as const,
      properties: {
        elementIndex: { type: 'number', description: 'elementIndex from a desktop.get_state accessibility tree observation (preferred)' },
        x: { type: 'number', description: 'X screen coordinate in pixels (fallback)' },
        y: { type: 'number', description: 'Y screen coordinate in pixels (fallback)' },
      },
    },
    execution_mode: 'interactive' as const,
  },
  {
    type: 'function' as const,
    name: 'desktop.type_text',
    description: 'Type text into a desktop text field by elementIndex (from desktop.get_state). Requires user approval. Rejects password fields. Verifies text appeared.',
    parameters: {
      type: 'object' as const,
      properties: {
        elementIndex: { type: 'number', description: 'elementIndex from a desktop.get_state accessibility tree observation (must be an editable text field)' },
        text: { type: 'string', description: 'The literal text to type (max 4000 characters)' },
      },
      required: ['elementIndex', 'text'],
    },
    execution_mode: 'interactive' as const,
  },
];

export function getAssemblyAITools() {
  return ASSEMBLYAI_TOOL_DEFINITIONS;
}
