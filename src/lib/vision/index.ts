/**
 * Vision module — screen grounding abstraction.
 */

export type { VisionProvider, GroundingRequest, GroundingResult } from './types';
export { GeminiVisionProvider } from './GeminiVisionProvider';

import { GeminiVisionProvider } from './GeminiVisionProvider';
import type { VisionProvider } from './types';

let defaultProvider: VisionProvider | null = null;

export function getVisionProvider(): VisionProvider {
  if (!defaultProvider) {
    const apiKey = process.env.GEMINI_API_KEY ?? '';
    defaultProvider = new GeminiVisionProvider({ apiKey });
  }
  return defaultProvider;
}

export function setVisionProvider(provider: VisionProvider): void {
  defaultProvider = provider;
}
