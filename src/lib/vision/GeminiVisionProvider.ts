/**
 * GeminiVisionProvider — screen grounding via Gemini's multimodal API.
 *
 * Sends a screenshot as inline image data and asks Gemini to locate
 * the requested UI target. Returns validated coordinates.
 *
 * Grounding pipeline:
 *   screenshot → Gemini API → parse response → normalize → validate coordinates → GroundingResult
 *
 * The provider OBSERVES ONLY. It never clicks or performs actions.
 */

import type { VisionProvider, GroundingRequest, GroundingResult } from './types';

/** Short, direct grounding prompt. Model must return ONLY JSON. */
const GROUNDING_PROMPT = [
  'Locate the requested UI element in this Windows desktop screenshot.',
  '',
  'Return ONLY a JSON object. No markdown fences, no prose outside the JSON.',
  '',
  'Schema:',
  '{"found":bool,"x":int,"y":int,"confidence":float,"bounds":{"x":int,"y":int,"width":int,"height":int},"explanation":str}',
  '',
  'Rules:',
  '- x,y = center of the element in pixel coordinates',
  '- bounds = tight bounding box around the element',
  '- confidence = 0.0 to 1.0',
  '- found = true only if you can clearly identify the element',
  '- found = false if the element is genuinely absent from the screenshot',
  '- Coordinates must be within the screenshot dimensions',
  '- Do not invent coordinates for absent elements',
].join('\n');

interface GeminiConfig {
  apiKey: string;
  model?: string;
}

/** Transient error codes that warrant a single retry. */
const RETRYABLE_HTTP_CODES = new Set([429, 500, 502, 503, 504]);

/** Maximum time (ms) to wait for the Gemini API response. */
const GEMINI_TIMEOUT_MS = 25_000;

export class GeminiVisionProvider implements VisionProvider {
  readonly name = 'gemini-vision';
  private apiKey: string;
  private model: string;

  constructor(config: GeminiConfig) {
    this.apiKey = config.apiKey;
    this.model = config.model ?? 'gemini-2.5-flash';
  }

  get isAvailable(): boolean {
    return !!this.apiKey;
  }

  async ground(request: GroundingRequest): Promise<GroundingResult> {
    if (!this.isAvailable) {
      return {
        found: false,
        target: request.target,
        x: 0,
        y: 0,
        confidence: 0,
        explanation: 'Vision provider not configured (no API key)',
        uncertain: true,
      };
    }

    const startTime = performance.now();

    try {
      const userPrompt = [
        `Find: "${request.target}"`,
        `Screenshot: ${request.width}x${request.height} pixels`,
      ].join('\n');

      const body = {
        contents: [
          {
            role: 'user',
            parts: [
              { text: GROUNDING_PROMPT },
              {
                inlineData: {
                  mimeType: 'image/png',
                  data: request.screenshot,
                },
              },
              { text: userPrompt },
            ],
          },
        ],
        generationConfig: {
          temperature: 0,
          maxOutputTokens: 1024,
        },
      };

      const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;

      let response: Response;
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

        response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);
      } catch (error) {
        const msg = error instanceof Error ? error.message : 'Unknown error';
        const lowerMsg = msg.toLowerCase();
        if (lowerMsg.includes('abort') || lowerMsg.includes('timeout') || lowerMsg.includes('fetch')) {
          return this.buildFailure(request, `Vision request timed out (${GEMINI_TIMEOUT_MS}ms)`, startTime);
        }
        // Transient network error — retry once
        return this.retryOnce(body, request, startTime);
      }

      // Handle HTTP errors
      if (!response.ok) {
        const status = response.status;
        const errorText = await response.text().catch(() => 'unknown');

        if (RETRYABLE_HTTP_CODES.has(status)) {
          return this.retryOnce(body, request, startTime);
        }

        return this.buildFailure(
          request,
          `Gemini API error ${status}: ${errorText.slice(0, 200)}`,
          startTime,
        );
      }

      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';

      if (!text) {
        return this.buildFailure(request, 'Gemini returned empty response', startTime);
      }

      const latencyMs = performance.now() - startTime;
      console.log(`[Vision] Gemini grounding: ${latencyMs.toFixed(0)}ms`);

      return this.parseAndNormalize(text, request, startTime);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return this.buildFailure(request, `Vision analysis failed: ${message}`, startTime);
    }
  }

  /**
   * Single retry for transient failures (network reset, 429, 5xx).
   * On 429, falls back to gemini-flash-lite-latest which has separate rate limits.
   * Uses a short 1s backoff. Only retries once.
   */
  private async retryOnce(
    body: unknown,
    request: GroundingRequest,
    startTime: number,
  ): Promise<GroundingResult> {
    await new Promise((r) => setTimeout(r, 1000));

    // On rate limit, try the lite model as fallback
    const retryModel = this.model === 'gemini-2.5-flash'
      ? 'gemini-flash-lite-latest'
      : this.model;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${retryModel}:generateContent?key=${this.apiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: controller.signal,
        },
      );

      clearTimeout(timeoutId);

      if (!response.ok) {
        return this.buildFailure(request, `Retry failed: Gemini API error ${response.status}`, startTime);
      }

      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? '';

      if (!text) {
        return this.buildFailure(request, 'Retry failed: Gemini returned empty response', startTime);
      }

      return this.parseAndNormalize(text, request, startTime);
    } catch {
      return this.buildFailure(request, 'Retry failed: network error', startTime);
    }
  }

  /**
   * Parse raw model text and normalize into GroundingResult.
   *
   * Normalization strategy:
   * - Extract JSON from markdown fences or raw text
   * - Validate coordinate types and ranges
   * - Derive `found` from coordinate validity + confidence, not blindly from model's boolean
   * - Validate bounds against screenshot dimensions
   * - Reject invalid coordinates (no clamping)
   */
  private parseAndNormalize(
    text: string,
    request: GroundingRequest,
    startTime: number,
  ): GroundingResult {
    const latencyMs = performance.now() - startTime;

    // 1. Extract JSON — handle markdown fences, raw JSON, or JSON embedded in minimal prose
    const jsonStr = this.extractJson(text);
    if (!jsonStr) {
      return this.buildFailure(request, 'No structured JSON in model response', startTime);
    }

    // 2. Parse JSON
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(jsonStr);
    } catch {
      return this.buildFailure(request, 'Model response is not valid JSON', startTime);
    }

    // 3. Extract and validate fields
    const x = typeof parsed.x === 'number' ? parsed.x : NaN;
    const y = typeof parsed.y === 'number' ? parsed.y : NaN;
    const confidence = typeof parsed.confidence === 'number' ? parsed.confidence : NaN;
    const explanation = typeof parsed.explanation === 'string' ? parsed.explanation : '';
    const modelSaysFound = Boolean(parsed.found);

    // 4. Validate coordinates are numbers and within screenshot bounds
    const coordsValid =
      !isNaN(x) && !isNaN(y) &&
      x >= 0 && x < request.width &&
      y >= 0 && y < request.height;

    const confidenceValid = !isNaN(confidence) && confidence > 0;

    // 5. Parse bounds if present
    let bounds: GroundingResult['bounds'];
    if (parsed.bounds && typeof parsed.bounds === 'object') {
      const b = parsed.bounds as Record<string, unknown>;
      const bx = typeof b.x === 'number' ? b.x : NaN;
      const by = typeof b.y === 'number' ? b.y : NaN;
      const bw = typeof b.width === 'number' ? b.width : NaN;
      const bh = typeof b.height === 'number' ? b.height : NaN;

      if (
        !isNaN(bx) && !isNaN(by) && !isNaN(bw) && !isNaN(bh) &&
        bx >= 0 && by >= 0 && bw > 0 && bh > 0 &&
        bx + bw <= request.width && by + bh <= request.height
      ) {
        bounds = { x: bx, y: by, width: bw, height: bh };
      }
      // Invalid bounds are silently omitted (not an error)
    }

    // 6. Derive found — trust coordinate evidence over model's boolean
    //
    // If the model returns valid coordinates + confidence > 0,
    // we consider the target found even if the model said found=false.
    // The model sometimes adds caveats that flip the boolean while still
    // providing accurate coordinates.
    //
    // If coordinates are invalid or missing, found=false regardless of
    // what the model claims.
    const derivedFound = coordsValid && confidenceValid && confidence >= 0.5;

    // 7. Uncertain when: not derived as found, OR confidence below threshold
    const uncertain = !derivedFound || confidence < 0.5;

    const result: GroundingResult = {
      found: derivedFound,
      target: request.target,
      x: derivedFound ? x : 0,
      y: derivedFound ? y : 0,
      confidence: confidenceValid ? confidence : 0,
      bounds,
      explanation: derivedFound
        ? explanation || `Located at (${x}, ${y}) with ${Math.round(confidence * 100)}% confidence`
        : explanation || 'Target not found in screenshot',
      uncertain,
    };

    console.log(
      `[Vision] Grounding result: found=${result.found} x=${result.x} y=${result.y} ` +
      `conf=${result.confidence.toFixed(2)} uncertain=${result.uncertain} latency=${latencyMs.toFixed(0)}ms ` +
      `modelSaysFound=${modelSaysFound}`,
    );

    return result;
  }

  /**
   * Extract JSON from model response text.
   * Handles:
   * - Raw JSON: {"found": true, ...}
   * - Markdown fenced: ```json\n{...}\n```
   * - JSON embedded in minimal prose (extracts the first { ... } block)
   *
   * Returns the JSON string or null if no valid JSON found.
   */
  private extractJson(text: string): string | null {
    // Strip markdown code fences if present
    const fenceMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?\s*```/);
    if (fenceMatch) {
      const inner = fenceMatch[1].trim();
      if (inner.startsWith('{')) return inner;
    }

    // Try raw JSON — find the first { ... } block
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) return jsonMatch[0];

    return null;
  }

  private buildFailure(
    request: GroundingRequest,
    explanation: string,
    startTime: number,
  ): GroundingResult {
    const latencyMs = performance.now() - startTime;
    console.log(`[Vision] Grounding FAILED: ${explanation} (${latencyMs.toFixed(0)}ms)`);
    return {
      found: false,
      target: request.target,
      x: 0,
      y: 0,
      confidence: 0,
      explanation,
      uncertain: true,
    };
  }
}
