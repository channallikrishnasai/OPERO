import { ToolDefinition, ToolPermission, ToolResult } from '../types';
import { logToolExecution } from '../logger';
import { ActionStatus } from '@prisma/client';
import { captureScreenshot } from '@/lib/desktop/runtime';
import { getVisionProvider } from '@/lib/vision';
import type { GroundingResult } from '@/lib/vision';

interface ScreenFindInput {
  target: string;
}

interface ScreenFindOutput {
  found: boolean;
  target: string;
  x: number;
  y: number;
  confidence: number;
  bounds?: { x: number; y: number; width: number; height: number };
  explanation: string;
  uncertain: boolean;
  /** Screenshot capture timestamp (ms since epoch) */
  capturedAt: number;
  /** Grounding completion timestamp (ms since epoch) */
  groundedAt: number;
  /** Screenshot dimensions for reference */
  screenshotWidth: number;
  screenshotHeight: number;
}

/** Maximum age of a screenshot before it is considered stale (ms). */
const MAX_SCREENSHOT_AGE_MS = 5000;

function validateInput(input: ScreenFindInput): string | null {
  if (!input.target || typeof input.target !== 'string') {
    return 'target is required (natural-language description of the UI element to find)';
  }
  if (input.target.length < 2) {
    return 'target must be at least 2 characters';
  }
  if (input.target.length > 200) {
    return 'target must be at most 200 characters';
  }
  return null;
}

function buildError(
  target: string,
  code: string,
  message: string,
  capturedAt: number,
  groundedAt: number,
): ToolResult<ScreenFindOutput> {
  return {
    success: false,
    data: {
      found: false,
      target,
      x: 0,
      y: 0,
      confidence: 0,
      explanation: message,
      uncertain: true,
      capturedAt,
      groundedAt,
      screenshotWidth: 0,
      screenshotHeight: 0,
    },
    error: { code, message },
  };
}

async function execute(input: ScreenFindInput): Promise<ToolResult<ScreenFindOutput>> {
  const validationError = validateInput(input);
  if (validationError) {
    await logToolExecution({
      toolName: 'desktop.screen_find',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: validationError, target: input.target },
    });
    return buildError(input.target ?? '', 'INVALID_INPUT', validationError, 0, 0);
  }

  const target = input.target;
  const groundingStart = Date.now();

  try {
    // 1. Capture fresh screenshot
    const screenshotResult = await captureScreenshot();
    const capturedAt = screenshotResult.timestamp;

    if (!screenshotResult.screenshot) {
      await logToolExecution({
        toolName: 'desktop.screen_find',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: 'Screenshot capture failed', target },
      });
      return buildError(target, 'SCREENSHOT_FAILED', 'Screenshot capture failed', capturedAt, groundingStart);
    }

    // 2. Stale frame protection — reject screenshots older than threshold
    const screenshotAge = Date.now() - capturedAt;
    if (screenshotAge > MAX_SCREENSHOT_AGE_MS) {
      await logToolExecution({
        toolName: 'desktop.screen_find',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: 'Stale screenshot', target, age: screenshotAge },
      });
      return buildError(
        target,
        'STALE_FRAME',
        `Screenshot is stale (${screenshotAge}ms old, max ${MAX_SCREENSHOT_AGE_MS}ms)`,
        capturedAt,
        groundingStart,
      );
    }

    // 3. Check vision provider availability
    const vision = getVisionProvider();
    if (!vision.isAvailable) {
      await logToolExecution({
        toolName: 'desktop.screen_find',
        entityType: 'Desktop',
        status: ActionStatus.FAILED,
        details: { error: 'Vision provider not configured', target },
      });
      return buildError(
        target,
        'VISION_UNAVAILABLE',
        'Vision provider not configured (no GEMINI_API_KEY)',
        capturedAt,
        groundingStart,
      );
    }

    // 4. Ground target via vision provider
    const groundingResult: GroundingResult = await vision.ground({
      screenshot: screenshotResult.screenshot,
      target,
      width: screenshotResult.width,
      height: screenshotResult.height,
    });

    const groundedAt = Date.now();

    // 5. Tool-level coordinate validation (defense-in-depth)
    //
    // The provider already validates, but we double-check at the tool boundary
    // to ensure no coordinates leak outside the screenshot area.
    if (groundingResult.found) {
      const x = groundingResult.x;
      const y = groundingResult.y;
      const w = screenshotResult.width;
      const h = screenshotResult.height;

      const inBounds = x >= 0 && x < w && y >= 0 && y < h;

      if (!inBounds) {
        groundingResult.found = false;
        groundingResult.uncertain = true;
        groundingResult.explanation =
          `Coordinates (${x}, ${y}) are outside screenshot bounds (${w}x${h})`;
      }

      // Validate bounds box if present
      if (groundingResult.bounds && groundingResult.found) {
        const b = groundingResult.bounds;
        const boundsValid =
          b.x >= 0 && b.y >= 0 && b.width > 0 && b.height > 0 &&
          b.x + b.width <= w && b.y + b.height <= h;
        if (!boundsValid) {
          // Drop invalid bounds but keep the result
          groundingResult.bounds = undefined;
        }
      }
    }

    const output: ScreenFindOutput = {
      found: groundingResult.found,
      target: groundingResult.target,
      x: groundingResult.x,
      y: groundingResult.y,
      confidence: groundingResult.confidence,
      bounds: groundingResult.bounds,
      explanation: groundingResult.explanation,
      uncertain: groundingResult.uncertain,
      capturedAt,
      groundedAt,
      screenshotWidth: screenshotResult.width,
      screenshotHeight: screenshotResult.height,
    };

    await logToolExecution({
      toolName: 'desktop.screen_find',
      entityType: 'Desktop',
      status: groundingResult.found ? ActionStatus.COMPLETED : ActionStatus.FAILED,
      details: {
        target,
        found: groundingResult.found,
        x: groundingResult.x,
        y: groundingResult.y,
        confidence: groundingResult.confidence,
        uncertain: groundingResult.uncertain,
        explanation: groundingResult.explanation,
        screenshotMs: capturedAt - groundingStart,
        groundingMs: groundedAt - capturedAt,
        totalMs: groundedAt - groundingStart,
      },
    });

    return { success: true, data: output };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';

    await logToolExecution({
      toolName: 'desktop.screen_find',
      entityType: 'Desktop',
      status: ActionStatus.FAILED,
      details: { error: message, target },
    });

    return {
      success: false,
      data: {
        found: false,
        target,
        x: 0,
        y: 0,
        confidence: 0,
        explanation: `Screen grounding failed: ${message}`,
        uncertain: true,
        capturedAt: 0,
        groundedAt: groundingStart,
        screenshotWidth: 0,
        screenshotHeight: 0,
      },
      error: { code: 'GROUNDING_FAILED', message },
    };
  }
}

export const desktopScreenFindTool: ToolDefinition<ScreenFindInput, ScreenFindOutput> = {
  name: 'desktop.screen_find',
  description:
    'Locate a UI element on screen using visual analysis. Provide a natural-language description of the target (e.g. "Notepad File menu", "Chrome address bar", "Submit button"). Captures a fresh screenshot, sends it through vision analysis, and returns the coordinates of the target. Does NOT click — use desktop.click with the returned coordinates to interact. Returns found:false if the target cannot be located. Returns uncertain:true if confidence is low.',
  permission: ToolPermission.READ,
  inputSchema: {
    type: 'object',
    properties: {
      target: {
        type: 'string',
        description: 'Natural-language description of the UI element to locate (e.g. "Notepad File menu", "Chrome address bar")',
      },
    },
    required: ['target'],
  },
  execute,
};
