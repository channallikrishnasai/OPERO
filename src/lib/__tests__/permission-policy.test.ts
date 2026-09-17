import { describe, it, expect, beforeEach } from 'vitest';
import { Router } from '@/lib/orchestrator/Router';
import { SafetyManager } from '@/lib/safety/SafetyManager';
import { EventBus } from '@/lib/core/events';
import { RiskTier } from '@/lib/core/types';

describe('Permission Policy — Risk Tiers', () => {
  let router: Router;
  let eventBus: EventBus;
  let safety: SafetyManager;

  beforeEach(() => {
    router = new Router();
    eventBus = new EventBus();
    safety = new SafetyManager(eventBus);
  });

  describe('TIER 0 — AUTO EXECUTE (no approval)', () => {
    const autoTools = [
      { name: 'computer.open_application', input: { application: 'VS Code' }, desc: 'open VS Code' },
      { name: 'desktop.launch_app', input: { application: 'Chrome' }, desc: 'launch Chrome' },
      { name: 'desktop.get_state', input: {}, desc: 'observe desktop' },
      { name: 'desktop.keyboard_shortcut', input: { keys: 'ctrl+c' }, desc: 'keyboard shortcut' },
      { name: 'desktop.clipboard_read', input: {}, desc: 'read clipboard' },
      { name: 'desktop.clipboard_write', input: { text: 'hello' }, desc: 'write clipboard' },
      { name: 'desktop.scroll', input: { clicks: 3 }, desc: 'scroll wheel' },
      { name: 'desktop.right_click', input: { x: 100, y: 200 }, desc: 'right click' },
      { name: 'desktop.double_click', input: { x: 100, y: 200 }, desc: 'double click' },
      { name: 'desktop.window_manage', input: { action: 'minimize', title: 'Notepad' }, desc: 'window manage' },
      { name: 'desktop.screenshot', input: {}, desc: 'capture screenshot' },
      { name: 'desktop.screen_find', input: { target: 'button' }, desc: 'screen find' },
      { name: 'browser.open', input: { url: 'https://example.com' }, desc: 'open website' },
      { name: 'browser.navigate', input: { url: 'https://google.com' }, desc: 'navigate to URL' },
      { name: 'browser.click', input: { target: 'Sign In' }, desc: 'click element' },
      { name: 'browser.type', input: { target: 'Search', text: 'hello' }, desc: 'type in field' },
      { name: 'browser.press', input: { key: 'Enter' }, desc: 'press key' },
      { name: 'browser.scroll', input: { direction: 'down' }, desc: 'scroll page' },
      { name: 'browser.back', input: {}, desc: 'go back' },
      { name: 'browser.screenshot', input: {}, desc: 'take screenshot' },
      { name: 'browser.extract', input: {}, desc: 'extract page info' },
      { name: 'browser.get_page', input: {}, desc: 'read page' },
      { name: 'browser.list_tabs', input: {}, desc: 'list tabs' },
      { name: 'browser.new_tab', input: {}, desc: 'open new tab' },
      { name: 'browser.switch_tab', input: { tabId: 'tab-1' }, desc: 'switch tab' },
      { name: 'browser.close_tab', input: { tabId: 'tab-1' }, desc: 'close tab' },
      { name: 'orders.search', input: {}, desc: 'search orders' },
      { name: 'orders.get', input: { orderId: '123' }, desc: 'get order' },
      { name: 'inventory.search', input: {}, desc: 'search inventory' },
      { name: 'machines.list', input: {}, desc: 'list machines' },
      { name: 'machines.get', input: { machineId: 'm1' }, desc: 'get machine' },
      { name: 'incidents.search', input: {}, desc: 'search incidents' },
      { name: 'tasks.search', input: {}, desc: 'search tasks' },
    ];

    for (const tool of autoTools) {
      it(`${tool.desc} (${tool.name}) → no approval needed`, () => {
        const route = router.classify('s1', 't1', tool.name, tool.input);
        expect(route.intent.riskTier).toBe(RiskTier.SAFE);
        expect(route.requiresApproval).toBe(false);

        const check = safety.checkApproval(route.intent, 'call-1');
        expect(check.allowed).toBe(true);
        expect(check.requiresApproval).toBe(false);
        expect(check.approvalId).toBeUndefined();
      });
    }
  });

  describe('TIER 1 — EXTERNAL SIDE EFFECT (approval required)', () => {
    const externalTools = [
      { name: 'orders.update', input: { orderId: '123', status: 'shipped' }, desc: 'update order' },
      { name: 'orders.reassign', input: { orderId: '123', assignee: 'Alice' }, desc: 'reassign order' },
      { name: 'inventory.reserve', input: { itemId: 'i1', quantity: 5 }, desc: 'reserve inventory' },
      { name: 'tasks.create', input: { title: 'Fix bug' }, desc: 'create task' },
      { name: 'tasks.update', input: { taskId: 't1', status: 'done' }, desc: 'update task' },
    ];

    for (const tool of externalTools) {
      it(`${tool.desc} (${tool.name}) → approval required`, () => {
        const route = router.classify('s1', 't1', tool.name, tool.input);
        expect(route.intent.riskTier).toBe(RiskTier.APPROVAL);
        expect(route.requiresApproval).toBe(true);

        const check = safety.checkApproval(route.intent, 'call-1');
        expect(check.allowed).toBe(false);
        expect(check.requiresApproval).toBe(true);
        expect(check.approvalId).toBeDefined();
      });
    }
  });

  describe('TIER 2 — EXTERNAL MESSAGING (approval required, future tools)', () => {
    const messagingTools = [
      { name: 'whatsapp.send_message', input: { to: 'Rahul', message: 'Hello' }, desc: 'send WhatsApp message' },
      { name: 'whatsapp.make_call', input: { to: 'Rahul' }, desc: 'make WhatsApp call' },
      { name: 'email.send', input: { to: 'a@b.com', subject: 'Hi' }, desc: 'send email' },
      { name: 'instagram.comment', input: { postId: '123', text: 'Nice!' }, desc: 'Instagram comment' },
    ];

    for (const tool of messagingTools) {
      it(`${tool.desc} (${tool.name}) → approval required`, () => {
        const route = router.classify('s1', 't1', tool.name, tool.input);
        expect(route.intent.riskTier).toBe(RiskTier.APPROVAL);
        expect(route.requiresApproval).toBe(true);

        const check = safety.checkApproval(route.intent, 'call-1');
        expect(check.allowed).toBe(false);
        expect(check.requiresApproval).toBe(true);
      });
    }
  });

  describe('BLOCKED — dangerous actions', () => {
    const blockedCases = [
      { input: { command: 'delete all files' }, desc: 'delete all' },
      { input: { command: 'format c:' }, desc: 'format disk' },
      { input: { command: 'shutdown' }, desc: 'shutdown' },
    ];

    for (const tc of blockedCases) {
      it(`blocks: ${tc.desc}`, () => {
        const route = router.classify('s1', 't1', 'system.execute', tc.input);
        expect(route.intent.riskTier).toBe(RiskTier.BLOCK);
        expect(route.requiresApproval).toBe(false);

        const check = safety.checkApproval(route.intent, 'call-1');
        expect(check.allowed).toBe(false);
        expect(check.requiresApproval).toBe(false);
      });
    }
  });

  describe('Approval lifecycle', () => {
    it('exactly one approval per request', () => {
      const route = router.classify('s1', 't1', 'orders.reassign', { orderId: '1', assignee: 'A' });
      const check = safety.checkApproval(route.intent, 'call-1');
      expect(check.requiresApproval).toBe(true);
      expect(check.approvalId).toBeDefined();
    });

    it('approval executes once', () => {
      const route = router.classify('s1', 't1', 'orders.reassign', { orderId: '1', assignee: 'A' });
      const check = safety.checkApproval(route.intent, 'call-1');
      const approved = safety.approve(check.approvalId!);
      expect(approved).toBe(true);
    });

    it('approval cannot execute twice', () => {
      const route = router.classify('s1', 't1', 'orders.reassign', { orderId: '1', assignee: 'A' });
      const check = safety.checkApproval(route.intent, 'call-1');
      safety.approve(check.approvalId!);
      const secondApprove = safety.approve(check.approvalId!);
      expect(secondApprove).toBe(false);
    });

    it('auto action never creates approval', () => {
      const route = router.classify('s1', 't1', 'computer.open_application', { application: 'VS Code' });
      const check = safety.checkApproval(route.intent, 'call-1');
      expect(check.requiresApproval).toBe(false);
      expect(check.approvalId).toBeUndefined();
    });
  });

  describe('Tool permissions align with risk tiers', () => {
    it('browser tools are EXECUTE (auto-execute)', async () => {
      const {
        browserOpenTool, browserNavigateTool, browserClickTool,
        browserTypeTool, browserPressTool, browserScrollTool, browserBackTool,
      } = await import('@/lib/tools/implementations');
      expect(browserOpenTool.permission).toBe('EXECUTE');
      expect(browserNavigateTool.permission).toBe('EXECUTE');
      expect(browserClickTool.permission).toBe('EXECUTE');
      expect(browserTypeTool.permission).toBe('EXECUTE');
      expect(browserPressTool.permission).toBe('EXECUTE');
      expect(browserScrollTool.permission).toBe('EXECUTE');
      expect(browserBackTool.permission).toBe('EXECUTE');
    });

    it('desktop tools are EXECUTE (auto-execute)', async () => {
      const {
        desktopLaunchAppTool, desktopClickTool, desktopTypeTextTool, computerOpenApplicationTool,
        desktopKeyboardShortcutTool, desktopClipboardReadTool, desktopClipboardWriteTool,
        desktopScrollTool, desktopRightClickTool, desktopDoubleClickTool, desktopWindowManageTool,
        desktopScreenshotTool, desktopScreenFindTool,
      } = await import('@/lib/tools/implementations');
      expect(desktopLaunchAppTool.permission).toBe('EXECUTE');
      expect(desktopClickTool.permission).toBe('EXECUTE');
      expect(desktopTypeTextTool.permission).toBe('EXECUTE');
      expect(computerOpenApplicationTool.permission).toBe('READ');
      expect(desktopKeyboardShortcutTool.permission).toBe('EXECUTE');
      expect(desktopClipboardReadTool.permission).toBe('READ');
      expect(desktopClipboardWriteTool.permission).toBe('EXECUTE');
      expect(desktopScrollTool.permission).toBe('EXECUTE');
      expect(desktopRightClickTool.permission).toBe('EXECUTE');
      expect(desktopDoubleClickTool.permission).toBe('EXECUTE');
      expect(desktopWindowManageTool.permission).toBe('EXECUTE');
      expect(desktopScreenshotTool.permission).toBe('READ');
      expect(desktopScreenFindTool.permission).toBe('READ');
    });

    it('external commitment tools are APPROVE', async () => {
      const {
        ordersReassignTool, inventoryReserveTool, tasksCreateTool, tasksUpdateTool,
      } = await import('@/lib/tools/implementations');
      expect(ordersReassignTool.permission).toBe('APPROVE');
      expect(inventoryReserveTool.permission).toBe('APPROVE');
      expect(tasksCreateTool.permission).toBe('APPROVE');
      expect(tasksUpdateTool.permission).toBe('APPROVE');
    });
  });
});
