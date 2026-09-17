/**
 * VisionProvider — abstraction for screen grounding.
 *
 * Takes a screenshot + natural-language target description,
 * returns structured coordinate grounding.
 */

export interface GroundingRequest {
  /** Base64-encoded PNG screenshot */
  screenshot: string;
  /** Natural-language target to locate (e.g. "Notepad File menu") */
  target: string;
  /** Screenshot width in pixels */
  width: number;
  /** Screenshot height in pixels */
  height: number;
}

export interface GroundingResult {
  /** Whether the target was found */
  found: boolean;
  /** Echo of the requested target */
  target: string;
  /** Center x coordinate of the located target (in screenshot pixel space) */
  x: number;
  /** Center y coordinate of the located target (in screenshot pixel space) */
  y: number;
  /** Confidence score 0-1 */
  confidence: number;
  /** Bounding box of the located target */
  bounds?: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  /** Human-readable explanation */
  explanation: string;
  /** Whether the result is uncertain (confidence below threshold) */
  uncertain: boolean;
}

export interface VisionProvider {
  readonly name: string;
  readonly isAvailable: boolean;

  /**
   * Analyze a screenshot and locate a UI target.
   * Returns structured grounding information.
   */
  ground(request: GroundingRequest): Promise<GroundingResult>;
}
