import { EventBus } from '@/lib/core/events';
import { SessionId, TurnId, ToolCallId } from '@/lib/core/types';
import { timingLogger } from '@/lib/core/timing';
import { VerificationCheck, VerificationContext, VerificationResult, VerificationManagerConfig } from './types';

export class VerificationManager {
  private checks: VerificationCheck[];
  private timeoutMs: number;

  constructor(
    private eventBus: EventBus,
    config: VerificationManagerConfig
  ) {
    this.checks = config.checks;
    this.timeoutMs = config.timeoutMs ?? 5000;
  }

  async verify(
    sessionId: SessionId,
    turnId: TurnId,
    callId: ToolCallId,
    toolName: string,
    input: Record<string, unknown>,
    result: unknown
  ): Promise<VerificationResult> {
    const context: VerificationContext = {
      sessionId,
      turnId,
      callId,
      toolName,
      input,
      result,
      timestamp: Date.now(),
    };

    this.eventBus.publish('verification.started', {
      sessionId,
      turnId,
      callId,
      timestamp: Date.now(),
    });

    timingLogger.log({
      event: 'verification.started',
      timestamp: performance.now(),
      sessionId,
      turnId,
      toolCallId: callId,
    });

    const applicableChecks = this.checks.filter((check) =>
      this.isCheckApplicable(check.name, toolName)
    );

    if (applicableChecks.length === 0) {
      this.eventBus.publish('verification.completed', {
        sessionId,
        turnId,
        callId,
        success: true,
        timestamp: Date.now(),
      });

      return { success: true, verified: true, reason: 'No checks applicable' };
    }

    for (const check of applicableChecks) {
      try {
        const checkResult = await Promise.race([
          check.check(context),
          this.timeoutPromise(check.name),
        ]);

        if (!checkResult.success || !checkResult.verified) {
          this.eventBus.publish('verification.failed', {
            sessionId,
            turnId,
            callId,
            reason: checkResult.reason ?? `Check ${check.name} failed`,
            timestamp: Date.now(),
          });

          timingLogger.log({
            event: 'verification.failed',
            timestamp: performance.now(),
            sessionId,
            turnId,
            toolCallId: callId,
            metadata: { check: check.name, reason: checkResult.reason },
          });

          return checkResult;
        }
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);

        this.eventBus.publish('verification.failed', {
          sessionId,
          turnId,
          callId,
          reason: `Check ${check.name} error: ${errorMessage}`,
          timestamp: Date.now(),
        });

        return {
          success: false,
          verified: false,
          reason: `Verification error: ${errorMessage}`,
        };
      }
    }

    this.eventBus.publish('verification.completed', {
      sessionId,
      turnId,
      callId,
      success: true,
      timestamp: Date.now(),
    });

    timingLogger.log({
      event: 'verification.completed',
      timestamp: performance.now(),
      sessionId,
      turnId,
      toolCallId: callId,
    });

    return { success: true, verified: true, reason: 'All checks passed' };
  }

  private isCheckApplicable(checkName: string, toolName: string): boolean {
    const toolCategory = toolName.split('.')[0];

    const checkMapping: Record<string, string[]> = {
      'browser.verify': ['browser'],
      'desktop.verify': ['desktop'],
      'tool.verify': ['orders', 'inventory', 'machines', 'incidents', 'tasks'],
    };

    const applicableCategories = checkMapping[checkName];
    if (!applicableCategories) {
      return true;
    }

    return applicableCategories.includes(toolCategory);
  }

  private timeoutPromise(checkName: string): Promise<never> {
    return new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error(`Verification check ${checkName} timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);
    });
  }
}
