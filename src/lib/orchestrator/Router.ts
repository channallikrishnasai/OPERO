import { RiskTier, ExecutionIntent, SessionId, TurnId } from '@/lib/core/types';

export interface RouteResult {
  intent: ExecutionIntent;
  category: 'read' | 'write' | 'application' | 'browser' | 'desktop' | 'mission' | 'external' | 'system';
  requiresApproval: boolean;
}

const BLOCKED_PATTERNS = [
  /delete\s+(all|everything|system)/i,
  /format\s+(c:|disk)/i,
  /rm\s+-rf\s+\//i,
  /shutdown/i,
  /kill\s+system/i,
];

const BLOCKED_TOOLS = new Set([
  'system.shutdown',
  'system.format',
  'system.delete_all',
]);

export class Router {
  classify(
    sessionId: SessionId,
    turnId: TurnId,
    toolName: string,
    input: Record<string, unknown>
  ): RouteResult {
    const riskTier = this.assessRisk(toolName, input);
    const category = this.categorize(toolName);
    const requiresApproval = riskTier === RiskTier.APPROVAL || riskTier === RiskTier.HIGH;

    return {
      intent: {
        sessionId,
        turnId,
        toolName,
        input,
        riskTier,
        description: this.describe(toolName, input),
      },
      category,
      requiresApproval,
    };
  }

  private assessRisk(toolName: string, input: Record<string, unknown>): RiskTier {
    const inputStr = JSON.stringify(input).toLowerCase();
    const toolStr = toolName.toLowerCase();

    for (const pattern of BLOCKED_PATTERNS) {
      if (pattern.test(inputStr) || pattern.test(toolStr)) {
        return RiskTier.BLOCK;
      }
    }

    if (BLOCKED_TOOLS.has(toolName)) {
      return RiskTier.BLOCK;
    }

    // TIER 0 — AUTO EXECUTE (SAFE)
    // Local computer actions, browser operations, read operations
    // These are reversible and have no external side effects
    if (this.isAutoExecute(toolName)) {
      return RiskTier.SAFE;
    }

    // TIER 2 — FINANCIAL / DESTRUCTIVE / HIGH IMPACT
    // Payments, permanent deletion, security changes
    if (this.isCriticalAction(toolName, input)) {
      return RiskTier.HIGH;
    }

    // TIER 1 — EXTERNAL SIDE EFFECT
    // Actions that send data externally, make commitments, or affect other people
    if (this.isExternalAction(toolName)) {
      return RiskTier.APPROVAL;
    }

    // Default: auto-execute for unknown tools (local actions are safe)
    return RiskTier.SAFE;
  }

  private isAutoExecute(toolName: string): boolean {
    // All browser tools — local, reversible, no external side effects
    if (toolName.startsWith('browser.')) return true;

    // Desktop observation — read-only
    if (toolName === 'desktop.get_state') return true;

    // Application launches — local, reversible
    if (toolName === 'computer.open_application') return true;
    if (toolName === 'desktop.launch_app') return true;

    // All read-only data tools
    if (toolName.startsWith('orders.search')) return true;
    if (toolName.startsWith('orders.get')) return true;
    if (toolName.startsWith('inventory.search')) return true;
    if (toolName.startsWith('machines.')) return true;
    if (toolName.startsWith('incidents.')) return true;
    if (toolName.startsWith('tasks.search')) return true;

    return false;
  }

  private isCriticalAction(toolName: string, input: Record<string, unknown>): boolean {
    const inputStr = JSON.stringify(input).toLowerCase();

    // Financial operations
    if (toolName.includes('payment') || toolName.includes('transfer') || toolName.includes('purchase')) {
      return true;
    }
    if (inputStr.includes('payment') || inputStr.includes('transfer') || inputStr.includes('purchase')) {
      return true;
    }

    // Destructive operations
    if (toolName.includes('delete') && !toolName.includes('close_tab')) {
      return true;
    }
    if (inputStr.includes('delete') || inputStr.includes('remove permanently')) {
      return true;
    }

    // Security/credential changes
    if (toolName.includes('password') || toolName.includes('security') || toolName.includes('credential')) {
      return true;
    }

    return false;
  }

  private isExternalAction(toolName: string): boolean {
    // External messaging/communication tools (when implemented)
    if (toolName.startsWith('whatsapp.')) return true;
    if (toolName.startsWith('email.')) return true;
    if (toolName.startsWith('instagram.')) return true;
    if (toolName.startsWith('calendar.')) return true;
    if (toolName.startsWith('social.')) return true;

    // Data modification tools that create external commitments
    if (toolName === 'orders.reassign') return true;
    if (toolName === 'inventory.reserve') return true;
    if (toolName === 'tasks.create') return true;
    if (toolName === 'tasks.update') return true;
    if (toolName === 'orders.update') return true;

    return false;
  }

  private categorize(toolName: string): RouteResult['category'] {
    if (toolName.startsWith('browser.')) return 'browser';
    if (toolName.startsWith('desktop.') || toolName.startsWith('computer.')) return 'desktop';
    if (toolName.startsWith('orders.') || toolName.startsWith('inventory.')) return 'write';
    if (toolName.startsWith('machines.') || toolName.startsWith('incidents.')) return 'read';
    if (toolName.startsWith('tasks.')) return 'write';
    if (toolName.startsWith('whatsapp.') || toolName.startsWith('email.') || toolName.startsWith('instagram.')) return 'external';
    return 'system';
  }

  private describe(toolName: string, input: Record<string, unknown>): string {
    const descriptions: Record<string, string> = {
      'computer.open_application': `Open ${input.application || 'application'}`,
      'desktop.launch_app': `Launch ${input.application || 'application'}`,
      'browser.open': `Open ${input.url || 'website'}`,
      'browser.navigate': `Navigate to ${input.url || 'website'}`,
      'browser.click': `Click ${input.target || 'element'}`,
      'browser.type': `Type in ${input.target || 'field'}`,
      'orders.update': `Update order ${input.orderId || ''}`,
      'orders.reassign': `Reassign order ${input.orderId || ''} to ${input.assignee || ''}`,
      'inventory.reserve': `Reserve ${input.quantity || ''} units`,
      'tasks.create': `Create task: ${input.title || ''}`,
      'tasks.update': `Update task ${input.taskId || ''}`,
    };

    return descriptions[toolName] || toolName;
  }
}
