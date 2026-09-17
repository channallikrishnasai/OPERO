import { describe, it, expect } from 'vitest';
import type { VisionProvider, GroundingRequest, GroundingResult } from '../types';

describe('Vision types', () => {
  it('GroundingRequest has required fields', () => {
    const req: GroundingRequest = {
      screenshot: 'base64',
      target: 'button',
      width: 1280,
      height: 720,
    };
    expect(req.screenshot).toBe('base64');
    expect(req.target).toBe('button');
    expect(req.width).toBe(1280);
    expect(req.height).toBe(720);
  });

  it('GroundingResult has all fields', () => {
    const result: GroundingResult = {
      found: true,
      target: 'button',
      x: 100,
      y: 200,
      confidence: 0.9,
      bounds: { x: 50, y: 150, width: 100, height: 100 },
      explanation: 'Found button',
      uncertain: false,
    };
    expect(result.found).toBe(true);
    expect(result.x).toBe(100);
    expect(result.confidence).toBe(0.9);
    expect(result.uncertain).toBe(false);
  });

  it('VisionProvider interface is satisfied by mock', () => {
    const mock: VisionProvider = {
      name: 'mock',
      isAvailable: true,
      ground: async () => ({
        found: false, target: '', x: 0, y: 0, confidence: 0,
        explanation: 'mock', uncertain: true,
      }),
    };
    expect(mock.name).toBe('mock');
    expect(mock.isAvailable).toBe(true);
  });
});
