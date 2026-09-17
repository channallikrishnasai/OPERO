import { EventBus } from '@/lib/core/events';
import { SessionId, TurnId, ToolCallId, ExecutionResult } from '@/lib/core/types';
import { timingLogger } from '@/lib/core/timing';
import { ExecutionRequest, ExecutionContext, ExecutionManagerConfig, ExecutionTimedResult } from './types';

type ToolExecutor = (toolName: string, input: Record<string, unknown>) => Promise<unknown>;

export class ExecutionManager {
  private maxRetries: number;
  private retryDelayMs: number;
  private timeoutMs: number;
  private activeExecutions = new Map<ToolCallId, Promise<ExecutionTimedResult>>();
  private toolExecutor: ToolExecutor;

  constructor(
    private eventBus: EventBus,
    toolExecutor: ToolExecutor,
    config: ExecutionManagerConfig = {}
  ) {
    this.toolExecutor = toolExecutor;
    this.maxRetries = config.maxRetries ?? 2;
    this.retryDelayMs = config.retryDelayMs ?? 500;
    this.timeoutMs = config.timeoutMs ?? 30000;
  }

  get activeCount(): number {
    return this.activeExecutions.size;
  }

  async execute(request: ExecutionRequest): Promise<ExecutionTimedResult> {
    const context: ExecutionContext = {
      sessionId: request.sessionId,
      turnId: request.turnId,
      callId: request.callId,
      toolName: request.toolName,
      input: request.input,
      approved: request.approved ?? true,
      startTime: performance.now(),
    };

    timingLogger.log({
      event: 'tool.execute',
      timestamp: performance.now(),
      sessionId: context.sessionId,
      turnId: context.turnId,
      toolCallId: context.callId,
    });

    this.eventBus.publish('tool.started', {
      sessionId: context.sessionId,
      turnId: context.turnId,
      callId: context.callId,
      toolName: context.toolName,
      timestamp: Date.now(),
    });

    const executionPromise = this.executeWithRetry(context);

    this.activeExecutions.set(context.callId, executionPromise);

    try {
      const result = await executionPromise;

      timingLogger.log({
        event: 'tool.completed',
        timestamp: performance.now(),
        sessionId: context.sessionId,
        turnId: context.turnId,
        toolCallId: context.callId,
        duration: result.durationMs,
      });

      this.eventBus.publish('tool.completed', {
        sessionId: context.sessionId,
        turnId: context.turnId,
        callId: context.callId,
        toolName: context.toolName,
        success: result.success,
        timestamp: Date.now(),
      });

      return result;
    } catch (error) {
      const errorObj = error instanceof Error
        ? { code: 'EXECUTION_ERROR', message: error.message }
        : { code: 'UNKNOWN_ERROR', message: String(error) };

      this.eventBus.publish('tool.failed', {
        sessionId: context.sessionId,
        turnId: context.turnId,
        callId: context.callId,
        toolName: context.toolName,
        error: errorObj.message,
        timestamp: Date.now(),
      });

      return {
        success: false,
        error: errorObj,
        durationMs: performance.now() - context.startTime,
        toolName: context.toolName,
      };
    } finally {
      this.activeExecutions.delete(context.callId);
    }
  }

  private async executeWithRetry(context: ExecutionContext): Promise<ExecutionTimedResult> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        return await this.executeSingle(context);
      } catch (error) {
        lastError = error instanceof Error ? error : new Error(String(error));

        if (attempt < this.maxRetries) {
          await this.delay(this.retryDelayMs * (attempt + 1));
        }
      }
    }

    const errorMessage = lastError?.message ?? 'Execution failed after retries';

    this.eventBus.publish('tool.failed', {
      sessionId: context.sessionId,
      turnId: context.turnId,
      callId: context.callId,
      toolName: context.toolName,
      error: errorMessage,
      timestamp: Date.now(),
    });

    return {
      success: false,
      error: { code: 'RETRY_EXHAUSTED', message: errorMessage },
      durationMs: performance.now() - context.startTime,
      toolName: context.toolName,
    };
  }

  private async executeSingle(context: ExecutionContext): Promise<ExecutionTimedResult> {
    const result = await Promise.race([
      this.toolExecutor(context.toolName, context.input),
      this.timeoutPromise(),
    ]);

    return {
      success: true,
      data: result,
      durationMs: performance.now() - context.startTime,
      toolName: context.toolName,
    };
  }

  private timeoutPromise(): Promise<never> {
    return new Promise((_, reject) => {
      setTimeout(() => {
        reject(new Error(`Execution timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);
    });
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  cancel(callId: ToolCallId): boolean {
    const execution = this.activeExecutions.get(callId);
    if (execution) {
      this.activeExecutions.delete(callId);
      return true;
    }
    return false;
  }
}
