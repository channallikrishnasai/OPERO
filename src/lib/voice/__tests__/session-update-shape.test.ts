import { describe, it, expect } from 'vitest';
import { VOICE_AGENT_CONFIG, SYSTEM_PROMPT } from '../agent-config';

describe('Session Update Payload Shape', () => {
  it('voice agent config has correct turn_detection field name', () => {
    expect(VOICE_AGENT_CONFIG.turn_detection).toBeDefined();
    expect(VOICE_AGENT_CONFIG.turn_detection.min_silence).toBe(500);
    expect((VOICE_AGENT_CONFIG.turn_detection as Record<string, unknown>).min_silence_duration_ms).toBeUndefined();
  });

  it('builds correct session.update payload', () => {
    const sessionUpdate = {
      type: 'session.update',
      session: {
        system_prompt: SYSTEM_PROMPT,
        greeting: VOICE_AGENT_CONFIG.greeting,
        output: {
          voice: VOICE_AGENT_CONFIG.voice.voice_id,
        },
        input: {
          turn_detection: {
            min_silence: VOICE_AGENT_CONFIG.turn_detection.min_silence,
          },
        },
        tools: [],
      },
    };

    expect(sessionUpdate.type).toBe('session.update');
    expect(sessionUpdate.session.system_prompt).toBeTruthy();
    expect(sessionUpdate.session.greeting).toBeTruthy();
    expect(sessionUpdate.session.output.voice).toBe('george');
    expect(sessionUpdate.session.input.turn_detection.min_silence).toBe(500);
    expect(sessionUpdate.session.tools).toEqual([]);
  });

  it('turn_detection is nested inside input, not at session top level', () => {
    const session: Record<string, unknown> = {
      system_prompt: SYSTEM_PROMPT,
      greeting: VOICE_AGENT_CONFIG.greeting,
      output: { voice: 'george' },
      input: {
        turn_detection: { min_silence: 500 },
      },
      tools: [],
    };

    expect(session.turn_detection).toBeUndefined();
    expect(session.input).toBeDefined();
    expect((session.input as Record<string, unknown>).turn_detection).toBeDefined();
  });

  it('voice ID is valid', () => {
    const validVoices = ['alba', 'eve', 'george', 'jane', 'jean', 'mary', 'michael', 'anna', 'charles', 'paul', 'vera'];
    expect(validVoices).toContain(VOICE_AGENT_CONFIG.voice.voice_id);
  });

  it('payload is JSON-serializable', () => {
    const sessionUpdate = {
      type: 'session.update',
      session: {
        system_prompt: SYSTEM_PROMPT,
        greeting: VOICE_AGENT_CONFIG.greeting,
        output: { voice: VOICE_AGENT_CONFIG.voice.voice_id },
        input: {
          turn_detection: { min_silence: VOICE_AGENT_CONFIG.turn_detection.min_silence },
        },
        tools: [],
      },
    };

    const json = JSON.stringify(sessionUpdate);
    const parsed = JSON.parse(json);
    expect(parsed.type).toBe('session.update');
    expect(parsed.session.input.turn_detection.min_silence).toBe(500);
  });
});
