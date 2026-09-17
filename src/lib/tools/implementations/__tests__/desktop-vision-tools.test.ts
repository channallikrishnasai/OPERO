import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/desktop/runtime', () => ({
  captureScreenshot: vi.fn(),
}));

vi.mock('@/lib/vision', () => ({
  getVisionProvider: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({
  prisma: { actionLog: { create: vi.fn().mockResolvedValue({}) } },
}));

import { captureScreenshot } from '@/lib/desktop/runtime';
import { getVisionProvider } from '@/lib/vision';
import { desktopScreenshotTool } from '../desktop.screenshot';
import { desktopScreenFindTool } from '../desktop.screen_find';
import type { GroundingResult } from '@/lib/vision';

const mockCapture = captureScreenshot as ReturnType<typeof vi.fn>;
const mockGetVision = getVisionProvider as ReturnType<typeof vi.fn>;

// =============================================================================
// desktop.screenshot
// =============================================================================
describe('desktop.screenshot', () => {
  beforeEach(() => vi.clearAllMocks());

  it('captures and returns screenshot data', async () => {
    mockCapture.mockResolvedValue({ screenshot: 'base64data', width: 1280, height: 720, timestamp: Date.now() });
    const result = await desktopScreenshotTool.execute({});
    expect(result.success).toBe(true);
    expect(result.data.screenshot).toBe('base64data');
    expect(result.data.width).toBe(1280);
    expect(result.data.height).toBe(720);
  });

  it('returns failure when screenshot is null', async () => {
    mockCapture.mockResolvedValue({ screenshot: null, width: 0, height: 0, timestamp: 0 });
    const result = await desktopScreenshotTool.execute({});
    expect(result.success).toBe(false);
    expect(result.error?.code).toBe('SCREENSHOT_FAILED');
  });

  it('has READ permission', () => {
    expect(desktopScreenshotTool.permission).toBe('READ');
  });
});

// =============================================================================
// desktop.screen_find
// =============================================================================
describe('desktop.screen_find', () => {
  beforeEach(() => vi.clearAllMocks());

  const freshScreenshot = (ts?: number) => ({
    screenshot: 'data',
    width: 1280,
    height: 720,
    timestamp: ts ?? Date.now(),
  });

  const mockVision = (groundResult: GroundingResult) => ({
    name: 'test',
    isAvailable: true,
    ground: vi.fn().mockResolvedValue(groundResult),
  });

  // --- Input validation ---
  describe('Input validation', () => {
    it('rejects empty target', async () => {
      const r = await desktopScreenFindTool.execute({ target: '' });
      expect(r.success).toBe(false);
      expect(r.error?.code).toBe('INVALID_INPUT');
    });

    it('rejects target < 2 chars', async () => {
      const r = await desktopScreenFindTool.execute({ target: 'a' });
      expect(r.success).toBe(false);
    });

    it('rejects target > 200 chars', async () => {
      const r = await desktopScreenFindTool.execute({ target: 'x'.repeat(201) });
      expect(r.success).toBe(false);
    });
  });

  // --- Screenshot failure ---
  describe('Screenshot failure', () => {
    it('returns failure when screenshot is null', async () => {
      mockCapture.mockResolvedValue({ screenshot: null, width: 0, height: 0, timestamp: 0 });
      const r = await desktopScreenFindTool.execute({ target: 'button' });
      expect(r.success).toBe(false);
      expect(r.error?.code).toBe('SCREENSHOT_FAILED');
    });
  });

  // --- Stale frame ---
  describe('Stale frame protection', () => {
    it('rejects stale screenshots (>5s old)', async () => {
      mockCapture.mockResolvedValue(freshScreenshot(Date.now() - 10000));
      const r = await desktopScreenFindTool.execute({ target: 'button' });
      expect(r.success).toBe(false);
      expect(r.error?.code).toBe('STALE_FRAME');
    });

    it('accepts fresh screenshots', async () => {
      mockCapture.mockResolvedValue(freshScreenshot());
      mockGetVision.mockReturnValue(mockVision({
        found: true, target: 'button', x: 100, y: 200, confidence: 0.9,
        explanation: 'Found', uncertain: false,
      }));

      const r = await desktopScreenFindTool.execute({ target: 'button' });
      expect(r.success).toBe(true);
      expect(r.data.found).toBe(true);
    });
  });

  // --- Vision unavailable ---
  describe('Vision unavailable', () => {
    it('returns failure when provider not available', async () => {
      mockCapture.mockResolvedValue(freshScreenshot());
      mockGetVision.mockReturnValue({ name: 'test', isAvailable: false, ground: vi.fn() });

      const r = await desktopScreenFindTool.execute({ target: 'button' });
      expect(r.success).toBe(false);
      expect(r.error?.code).toBe('VISION_UNAVAILABLE');
    });
  });

  // --- Grounding results ---
  describe('Grounding results', () => {
    it('returns found with valid coordinates', async () => {
      mockCapture.mockResolvedValue(freshScreenshot());
      mockGetVision.mockReturnValue(mockVision({
        found: true, target: 'File menu', x: 50, y: 30, confidence: 0.95,
        bounds: { x: 20, y: 15, width: 60, height: 30 },
        explanation: 'Located', uncertain: false,
      }));

      const r = await desktopScreenFindTool.execute({ target: 'File menu' });
      expect(r.success).toBe(true);
      expect(r.data.found).toBe(true);
      expect(r.data.x).toBe(50);
      expect(r.data.y).toBe(30);
      expect(r.data.confidence).toBe(0.95);
      expect(r.data.uncertain).toBe(false);
      expect(r.data.bounds).toEqual({ x: 20, y: 15, width: 60, height: 30 });
    });

    it('returns not-found', async () => {
      mockCapture.mockResolvedValue(freshScreenshot());
      mockGetVision.mockReturnValue(mockVision({
        found: false, target: 'nonexistent', x: 0, y: 0, confidence: 0,
        explanation: 'Not visible', uncertain: true,
      }));

      const r = await desktopScreenFindTool.execute({ target: 'nonexistent' });
      expect(r.success).toBe(true);
      expect(r.data.found).toBe(false);
      expect(r.data.uncertain).toBe(true);
    });

    it('returns timestamps for staleness tracking', async () => {
      const ts = Date.now();
      mockCapture.mockResolvedValue(freshScreenshot(ts));
      mockGetVision.mockReturnValue(mockVision({
        found: true, target: 'btn', x: 10, y: 10, confidence: 0.9,
        explanation: 'ok', uncertain: false,
      }));

      const r = await desktopScreenFindTool.execute({ target: 'btn' });
      expect(r.data.capturedAt).toBe(ts);
      expect(r.data.groundedAt).toBeGreaterThanOrEqual(ts);
      expect(r.data.screenshotWidth).toBe(1280);
      expect(r.data.screenshotHeight).toBe(720);
    });

    it('rejects out-of-bounds coordinates at tool level', async () => {
      mockCapture.mockResolvedValue(freshScreenshot());
      mockGetVision.mockReturnValue(mockVision({
        found: true, target: 'off-screen', x: 2000, y: 100, confidence: 0.9,
        explanation: 'Found', uncertain: false,
      }));

      const r = await desktopScreenFindTool.execute({ target: 'off-screen' });
      expect(r.data.found).toBe(false);
      expect(r.data.uncertain).toBe(true);
      expect(r.data.explanation).toContain('outside screenshot bounds');
    });

    it('drops invalid bounds but keeps result', async () => {
      mockCapture.mockResolvedValue(freshScreenshot());
      mockGetVision.mockReturnValue(mockVision({
        found: true, target: 'btn', x: 100, y: 100, confidence: 0.9,
        bounds: { x: -10, y: 90, width: 40, height: 20 },
        explanation: 'Found', uncertain: false,
      }));

      const r = await desktopScreenFindTool.execute({ target: 'btn' });
      expect(r.data.found).toBe(true);
      expect(r.data.bounds).toBeUndefined();
    });
  });

  it('has READ permission', () => {
    expect(desktopScreenFindTool.permission).toBe('READ');
  });
});
