'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { SYSTEM_PROMPT, VOICE_AGENT_CONFIG } from '@/lib/voice/agent-config';
import { ApprovalPanel } from './ApprovalPanel';
import { eventBus } from '@/lib/core/events';
import { Orchestrator } from '@/lib/orchestrator/Orchestrator';
import { timingLogger } from '@/lib/core/timing';
import { AckBrain } from '@/lib/voice/AckBrain';
import { getReasoningMode, type ReasoningMode } from '@/lib/reasoning-mode';

interface OperoToolsExecuteRequest {
  tool: string;
  input: Record<string, unknown>;
  callId?: string;
}

interface OperoToolsExecuteResponse {
  success: boolean;
  data?: unknown;
  requiresApproval?: boolean;
  approvalId?: string;
  action?: string;
  description?: string;
  riskLevel?: string;
  error?: { code: string; message: string };
}

declare global {
  interface Window {
    opero?: {
      runtime: { version: () => Promise<string>; platform: () => Promise<string> };
      tools: { execute: (req: OperoToolsExecuteRequest) => Promise<OperoToolsExecuteResponse> };
    };
  }
}

export type VoiceState =
  | 'IDLE'
  | 'CONNECTING'
  | 'LISTENING'
  | 'THINKING'
  | 'SPEAKING'
  | 'ERROR'
  | 'DISCONNECTED';

export interface ToolActivity {
  id: string;
  toolName: string;
  status: 'started' | 'completed' | 'failed' | 'waiting_approval';
  summary: string;
  timestamp: Date;
}

export interface TranscriptEntry {
  role: 'user' | 'agent';
  text: string;
  timestamp: Date;
}

interface PendingApproval {
  approvalId: string;
  toolName: string;
  description: string;
  callId: string;
}

interface VoiceOperatorProps {
  onStateChange?: (state: VoiceState) => void;
  onToolActivity?: (activity: ToolActivity) => void;
  onTranscript?: (entry: TranscriptEntry) => void;
}

const ASSEMBLYAI_WS_URL = 'wss://agents.assemblyai.com/v1/ws';

export function VoiceOperator({
  onStateChange,
  onToolActivity,
  onTranscript,
}: VoiceOperatorProps) {
  const [state, setState] = useState<VoiceState>('IDLE');
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [toolActivities, setToolActivities] = useState<ToolActivity[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pendingApproval, setPendingApproval] = useState<PendingApproval | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioWorkletNodeRef = useRef<AudioWorkletNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const outputContextRef = useRef<AudioContext | null>(null);
  const playbackTimeRef = useRef(0);
  const scheduledSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const readyRef = useRef(false);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processedCallsRef = useRef<Set<string>>(new Set());
  const pendingToolResultsRef = useRef<Array<{ callId: string; result: string }>>([]);
  const lastEventRef = useRef<string | null>(null);
  const orchestratorRef = useRef<Orchestrator | null>(null);
  const ackBrainRef = useRef<AckBrain | null>(null);
  const pendingAckRef = useRef<string | null>(null);
  const userTranscriptRef = useRef<string>('');
  const isReasoningRef = useRef(false);
  const reasoningModeRef = useRef<ReasoningMode>('opero');

  const ASSEMBLYAI_SAMPLE_RATE = 24000;

  useEffect(() => {
    orchestratorRef.current = new Orchestrator(eventBus);
    ackBrainRef.current = new AckBrain(eventBus);
    reasoningModeRef.current = getReasoningMode();
    return () => {
      orchestratorRef.current?.stopSession();
      orchestratorRef.current = null;
      ackBrainRef.current = null;
    };
  }, []);

  const updateState = useCallback(
    (newState: VoiceState) => {
      setState(newState);
      onStateChange?.(newState);
    },
    [onStateChange]
  );

  const addToolActivity = useCallback(
    (activity: ToolActivity) => {
      setToolActivities((prev) => [activity, ...prev].slice(0, 10));
      onToolActivity?.(activity);
    },
    [onToolActivity]
  );

  const addTranscript = useCallback(
    (entry: TranscriptEntry) => {
      setTranscript((prev) => [...prev, entry].slice(-20));
      onTranscript?.(entry);
    },
    [onTranscript]
  );

  const flushPendingToolResults = useCallback(() => {
    if (lastEventRef.current !== 'reply.done' || pendingToolResultsRef.current.length === 0) return;
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    for (const pending of pendingToolResultsRef.current) {
      ws.send(JSON.stringify({ type: 'tool.result', call_id: pending.callId, result: pending.result }));
    }
    pendingToolResultsRef.current = [];
  }, []);

  const cleanup = useCallback(() => {
    readyRef.current = false;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    sourceRef.current?.disconnect();
    audioWorkletNodeRef.current?.disconnect();
    audioContextRef.current?.close().catch(() => {});
    outputContextRef.current?.close().catch(() => {});
    scheduledSourcesRef.current.forEach((s) => {
      try { s.stop(); } catch {}
    });
    scheduledSourcesRef.current.clear();
    processedCallsRef.current.clear();
    pendingToolResultsRef.current = [];
    lastEventRef.current = null;
    pendingAckRef.current = null;
    userTranscriptRef.current = '';
    isReasoningRef.current = false;
    ackBrainRef.current?.reset();
    mediaStreamRef.current = null;
    audioContextRef.current = null;
    audioWorkletNodeRef.current = null;
    outputContextRef.current = null;
    sourceRef.current = null;
    playbackTimeRef.current = 0;
  }, []);

  const playAudioChunk = useCallback((base64Audio: string) => {
    const raw = atob(base64Audio);
    const pcm16 = new Int16Array(raw.length / 2);
    for (let i = 0; i < pcm16.length; i++) {
      pcm16[i] = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8);
    }
    const float32 = new Float32Array(pcm16.length);
    for (let i = 0; i < pcm16.length; i++) {
      float32[i] = pcm16[i] / 32768;
    }

    if (!outputContextRef.current) {
      outputContextRef.current = new AudioContext({ sampleRate: ASSEMBLYAI_SAMPLE_RATE });
    }
    const ctx = outputContextRef.current;

    if (ctx.state === 'suspended') {
      ctx.resume();
    }

    const audioBuffer = ctx.createBuffer(1, float32.length, ASSEMBLYAI_SAMPLE_RATE);
    audioBuffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    scheduledSourcesRef.current.add(source);
    source.onended = () => {
      scheduledSourcesRef.current.delete(source);
    };

    const now = ctx.currentTime;
    if (playbackTimeRef.current < now) {
      playbackTimeRef.current = now;
    }

    source.start(playbackTimeRef.current);
    playbackTimeRef.current += audioBuffer.duration;
  }, []);

  const sendReply = useCallback((text: string) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: 'reply.create', instructions: text }));
  }, []);

  const handleBrainReasoning = useCallback(async (userText: string) => {
    if (isReasoningRef.current || !userText.trim()) return;
    isReasoningRef.current = true;
    updateState('THINKING');

    const thinkingActivity: ToolActivity = {
      id: `brain-${Date.now()}`,
      toolName: 'brain',
      status: 'started',
      summary: 'Reasoning...',
      timestamp: new Date(),
    };
    addToolActivity(thinkingActivity);

    try {
      const history = transcript
        .filter((e) => e.role === 'user' || e.role === 'agent')
        .slice(-10)
        .map((e) => ({ role: e.role === 'user' ? 'user' : 'assistant', content: e.text }));

      const response = await fetch('/api/brain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: userText, history }),
      });

      const result = await response.json();

      if (!result.success) {
        throw new Error(result.error || 'Brain reasoning failed');
      }

      if (result.toolCalls && result.toolCalls.length > 0) {
        const tc = result.toolCalls[0];

        const toolActivity: ToolActivity = {
          id: tc.id,
          toolName: tc.name,
          status: 'started',
          summary: `Executing ${tc.name}...`,
          timestamp: new Date(),
        };
        addToolActivity(toolActivity);

        const ipcAvailable = typeof window !== 'undefined' && !!window.opero?.tools?.execute;
        const toolExecute = ipcAvailable
          ? window.opero!.tools.execute
          : (req: OperoToolsExecuteRequest) =>
              fetch('/api/tools', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(req),
              }).then((r) => r.json() as Promise<OperoToolsExecuteResponse>);

        const toolResult = await toolExecute({
          tool: tc.name,
          input: tc.arguments,
          callId: tc.id,
        });

        if (toolResult.requiresApproval) {
          setPendingApproval({
            approvalId: toolResult.approvalId!,
            toolName: tc.name,
            description: toolResult.description || `Execute ${tc.name}`,
            callId: tc.id,
          });
          const completedActivity: ToolActivity = {
            ...toolActivity,
            status: 'waiting_approval',
            summary: `${tc.name}: Waiting for approval`,
          };
          addToolActivity(completedActivity);
          sendReply(`I need your approval to ${toolResult.description || tc.name}.`);
          isReasoningRef.current = false;
          updateState('LISTENING');
          return;
        }

        const completedActivity: ToolActivity = {
          ...toolActivity,
          status: toolResult.success ? 'completed' : 'failed',
          summary: toolResult.success
            ? `${tc.name}: ${Array.isArray(toolResult.data) ? toolResult.data.length + ' results' : 'completed'}`
            : `${tc.name}: ${(toolResult.error as { message?: string })?.message || 'failed'}`,
        };
        addToolActivity(completedActivity);

        const followUpHistory = [
          ...history,
          { role: 'user', content: userText },
          { role: 'assistant', content: null, tool_calls: [{ id: tc.id, type: 'function', function: { name: tc.name, arguments: JSON.stringify(tc.arguments) } }] },
          { role: 'tool', content: JSON.stringify(toolResult) },
        ];

        const followUpResponse = await fetch('/api/brain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ transcript: 'Summarize the tool result for the user.', history: followUpHistory }),
        });

        const followUpResult = await followUpResponse.json();
        const finalText = followUpResult.success && followUpResult.content
          ? followUpResult.content
          : toolResult.success
            ? `Done. ${JSON.stringify(toolResult.data)}`
            : `Failed: ${(toolResult.error as { message?: string })?.message || 'unknown error'}`;

        addTranscript({ role: 'agent', text: finalText, timestamp: new Date() });
        sendReply(finalText);
      } else {
        const text = result.content || "I'm not sure how to help with that.";
        addTranscript({ role: 'agent', text, timestamp: new Date() });
        sendReply(text);
      }
    } catch (err) {
      console.error('[VoiceOperator] Brain reasoning failed:', err);
      const fallback = 'Sorry, I encountered an error processing that. Could you try again?';
      addTranscript({ role: 'agent', text: fallback, timestamp: new Date() });
      sendReply(fallback);
    } finally {
      isReasoningRef.current = false;
      updateState('LISTENING');
    }
  }, [transcript, updateState, addToolActivity, addTranscript, sendReply]);

  const handleOperoReasoning = useCallback(async (userText: string) => {
    if (isReasoningRef.current || !userText.trim()) return;
    isReasoningRef.current = true;
    updateState('THINKING');

    const orch = orchestratorRef.current;
    const ackBrain = ackBrainRef.current;
    const sessionId = orch?.sessionId;

    const turnId = orch?.handleUserTurn(userText);

    if (ackBrain && turnId && sessionId) {
      ackBrain.setTurnContext(sessionId, turnId);
      const ackText = ackBrain.onUserTurnStarted();
      if (ackText) {
        pendingAckRef.current = ackText;
        sendReply(ackText);
        ackBrain.onAckSent(ackText);
      }
    }

    const thinkingActivity: ToolActivity = {
      id: `brain-${Date.now()}`,
      toolName: 'brain',
      status: 'started',
      summary: 'Reasoning...',
      timestamp: new Date(),
    };
    addToolActivity(thinkingActivity);

    try {
      const history = transcript
        .filter((e) => e.role === 'user' || e.role === 'agent')
        .slice(-10)
        .map((e) => ({ role: e.role === 'user' ? 'user' : 'assistant', content: e.text }));

      const brainResponse = await fetch('/api/brain', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript: userText, history, sessionId, turnId }),
      });

      const brainResult = await brainResponse.json();

      if (!brainResult.success) {
        throw new Error(brainResult.error || 'Brain reasoning failed');
      }

      if (brainResult.toolCalls && brainResult.toolCalls.length > 0) {
        const tc = brainResult.toolCalls[0];

        const toolActivity: ToolActivity = {
          id: tc.id,
          toolName: tc.name,
          status: 'started',
          summary: `Executing ${tc.name}...`,
          timestamp: new Date(),
        };
        addToolActivity(toolActivity);

        const execResponse = await fetch('/api/brain/execute', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tool: tc.name,
            input: tc.arguments,
            callId: tc.id,
            sessionId,
            turnId,
          }),
        });

        const execResult = await execResponse.json();

        if (execResult.requiresApproval) {
          setPendingApproval({
            approvalId: execResult.approvalId,
            toolName: tc.name,
            description: execResult.description || `Execute ${tc.name}`,
            callId: tc.id,
          });
          const approvalActivity: ToolActivity = {
            ...toolActivity,
            status: 'waiting_approval',
            summary: `${tc.name}: Waiting for approval`,
          };
          addToolActivity(approvalActivity);
          sendReply(`I need your approval to ${execResult.description || tc.name}.`);
          isReasoningRef.current = false;
          updateState('LISTENING');
          return;
        }

        const completedActivity: ToolActivity = {
          ...toolActivity,
          status: execResult.success ? 'completed' : 'failed',
          summary: execResult.success
            ? `${tc.name}: ${Array.isArray(execResult.data) ? execResult.data.length + ' results' : 'completed'}`
            : `${tc.name}: ${(execResult.error as { message?: string })?.message || 'failed'}`,
        };
        addToolActivity(completedActivity);

        const followUpHistory = [
          ...history,
          { role: 'user', content: userText },
          { role: 'assistant', content: null, tool_calls: [{ id: tc.id, type: 'function', function: { name: tc.name, arguments: JSON.stringify(tc.arguments) } }] },
          { role: 'tool', content: JSON.stringify(execResult) },
        ];

        const followUpResponse = await fetch('/api/brain', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ transcript: 'Summarize the tool result for the user.', history: followUpHistory, sessionId, turnId }),
        });

        const followUpResult = await followUpResponse.json();
        const finalText = followUpResult.success && followUpResult.content
          ? followUpResult.content
          : execResult.success
            ? `Done. ${JSON.stringify(execResult.data)}`
            : `Failed: ${(execResult.error as { message?: string })?.message || 'unknown error'}`;

        addTranscript({ role: 'agent', text: finalText, timestamp: new Date() });
        sendReply(finalText);
      } else {
        const text = brainResult.content || "I'm not sure how to help with that.";
        addTranscript({ role: 'agent', text, timestamp: new Date() });
        sendReply(text);
      }
    } catch (err) {
      console.error('[VoiceOperator] OPERO reasoning failed:', err);
      const fallback = 'Sorry, I encountered an error processing that. Could you try again?';
      addTranscript({ role: 'agent', text: fallback, timestamp: new Date() });
      sendReply(fallback);
    } finally {
      if (turnId && sessionId) {
        orch?.turnController.complete(sessionId);
      }
      isReasoningRef.current = false;
      updateState('LISTENING');
    }
  }, [transcript, updateState, addToolActivity, addTranscript, sendReply]);

  const handleWebSocketMessage = useCallback(
    (event: MessageEvent) => {
      const msg = JSON.parse(event.data);
      lastEventRef.current = msg.type;

      const orch = orchestratorRef.current;
      const sessionId = orch?.sessionId;

      switch (msg.type) {
        case 'session.ready':
          readyRef.current = true;
          updateState('LISTENING');
          break;

        case 'session.updated':
          break;

        case 'session.error':
          console.error('[VoiceOperator] AssemblyAI session.error:', JSON.stringify({ code: msg.code, message: msg.message }));
          setError(`AssemblyAI error: ${msg.code || 'unknown'} - ${msg.message || 'No message'}`);
          updateState('ERROR');
          break;

        case 'session.ended':
          readyRef.current = false;
          processedCallsRef.current.clear();
          updateState('DISCONNECTED');
          break;

        case 'transcript.user.delta':
          if (state === 'SPEAKING') break;
          if (msg.text) {
            userTranscriptRef.current = msg.text;
            setTranscript((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'user') {
                return [...prev.slice(0, -1), { role: 'user' as const, text: msg.text, timestamp: last.timestamp }].slice(-20);
              }
              return [...prev, { role: 'user' as const, text: msg.text, timestamp: new Date() }].slice(-20);
            });
          }
          break;

        case 'transcript.agent.delta':
          if (msg.delta) {
            setTranscript((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'agent') {
                return [...prev.slice(0, -1), { role: 'agent' as const, text: last.text + msg.delta, timestamp: last.timestamp }].slice(-20);
              }
              return [...prev, { role: 'agent' as const, text: msg.delta, timestamp: new Date() }].slice(-20);
            });
          }
          break;

        case 'reply.started':
          if (state === 'IDLE' || state === 'ERROR' || state === 'DISCONNECTED') break;
          updateState('SPEAKING');
          playbackTimeRef.current = 0;
          break;

        case 'reply.audio':
          if (msg.data) {
            playAudioChunk(msg.data);
          }
          break;

        case 'reply.done':
          timingLogger.log({ event: 'voice.reply.done', timestamp: performance.now(), sessionId: sessionId ?? undefined });
          flushPendingToolResults();
          if (state !== 'SPEAKING' && state !== 'THINKING') break;
          if (msg.status === 'interrupted') {
            scheduledSourcesRef.current.forEach((s) => {
              try { s.stop(); } catch {}
            });
            scheduledSourcesRef.current.clear();
            playbackTimeRef.current = 0;
          }
          if (scheduledSourcesRef.current.size === 0) {
            updateState('LISTENING');
          } else {
            const checkInterval = setInterval(() => {
              if (scheduledSourcesRef.current.size === 0) {
                clearInterval(checkInterval);
                updateState('LISTENING');
              }
            }, 100);
          }
          break;

        case 'tool.call': {
          if (state !== 'LISTENING' && state !== 'THINKING' && state !== 'SPEAKING') {
            break;
          }
          if (processedCallsRef.current.has(msg.call_id)) {
            break;
          }
          processedCallsRef.current.add(msg.call_id);

          timingLogger.log({ event: 'tool.call.received', timestamp: performance.now(), sessionId: sessionId ?? undefined, toolCallId: msg.call_id, metadata: { toolName: msg.name } });

          const toolActivity: ToolActivity = {
            id: msg.call_id,
            toolName: msg.name,
            status: 'started',
            summary: `Investigating ${msg.name}...`,
            timestamp: new Date(),
          };
          addToolActivity(toolActivity);
          updateState('THINKING');

          const turnId = orch?.turnController.currentTurn ?? 'unknown';

          if (orch && sessionId) {
            orch.handleToolCall(turnId, msg.call_id, msg.name, msg.arguments as Record<string, unknown>).then((result) => {
              if (result.ack && wsRef.current?.readyState === WebSocket.OPEN) {
                pendingAckRef.current = result.ack;
                wsRef.current.send(JSON.stringify({ type: 'reply.create', instructions: result.ack }));
              }

              if (result.requiresApproval) {
                setPendingApproval({
                  approvalId: result.approvalId!,
                  toolName: msg.name,
                  description: `Execute ${msg.name}`,
                  callId: msg.call_id,
                });
              }
            });
          }

          const ipcAvailable = typeof window !== 'undefined' && !!window.opero?.tools?.execute;
          const toolExecute: (req: OperoToolsExecuteRequest) => Promise<OperoToolsExecuteResponse> = ipcAvailable
            ? window.opero!.tools.execute
            : (req: OperoToolsExecuteRequest) =>
                fetch('/api/tools', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(req),
                }).then((r) => r.json() as Promise<OperoToolsExecuteResponse>);

          toolExecute({
            tool: msg.name,
            input: msg.arguments as Record<string, unknown>,
            callId: msg.call_id,
          })
            .then((result) => {
              timingLogger.log({ event: 'tool.execution.completed', timestamp: performance.now(), sessionId: sessionId ?? undefined, toolCallId: msg.call_id, metadata: { success: result.success } });

              if (result.requiresApproval) {
                const approvalActivity: ToolActivity = {
                  ...toolActivity,
                  status: 'waiting_approval',
                  summary: `${msg.name}: Waiting for approval`,
                };
                addToolActivity(approvalActivity);

                setPendingApproval({
                  approvalId: result.approvalId!,
                  toolName: result.action!,
                  description: result.description!,
                  callId: msg.call_id,
                });

                const toolResultPayload = {
                  type: 'tool.result',
                  call_id: msg.call_id,
                  result: JSON.stringify({
                    success: false,
                    requiresApproval: true,
                    approvalId: result.approvalId,
                    description: result.description,
                  }),
                };
                pendingToolResultsRef.current.push({ callId: msg.call_id, result: toolResultPayload.result });
                flushPendingToolResults();
              } else {
                const completedActivity: ToolActivity = {
                  ...toolActivity,
                  status: result.success ? 'completed' : 'failed',
                  summary: result.success
                    ? `${msg.name}: ${Array.isArray(result.data) ? result.data.length + ' results' : 'completed'}`
                    : `${msg.name}: ${(result.error as { message?: string })?.message || 'failed'}`,
                };
                addToolActivity(completedActivity);

                const toolResultPayload = {
                  type: 'tool.result',
                  call_id: msg.call_id,
                  result: JSON.stringify(result),
                };
                pendingToolResultsRef.current.push({ callId: msg.call_id, result: toolResultPayload.result });
                flushPendingToolResults();
              }
            })
            .catch((err: unknown) => {
              timingLogger.log({ event: 'tool.execution.failed', timestamp: performance.now(), sessionId: sessionId ?? undefined, toolCallId: msg.call_id, metadata: { error: err instanceof Error ? err.message : 'Unknown' } });
              const failedActivity: ToolActivity = {
                ...toolActivity,
                status: 'failed',
                summary: `${msg.name}: request failed`,
              };
              addToolActivity(failedActivity);

              const errorResult = JSON.stringify({
                success: false,
                error: { code: 'EXECUTION_ERROR', message: err instanceof Error ? err.message : 'Tool execution failed.' },
              });
              pendingToolResultsRef.current.push({ callId: msg.call_id, result: errorResult });
              flushPendingToolResults();
            });
          break;
        }

        case 'input.speech.started':
          pendingAckRef.current = null;
          timingLogger.log({ event: 'voice.speech.started', timestamp: performance.now(), sessionId: sessionId ?? undefined });
          if (state === 'SPEAKING') {
            scheduledSourcesRef.current.forEach((s) => {
              try { s.stop(); } catch {}
            });
            scheduledSourcesRef.current.clear();
            playbackTimeRef.current = 0;
            updateState('LISTENING');
          }
          break;

        case 'input.speech.stopped': {
          const accumulatedText = userTranscriptRef.current.trim();
          if (accumulatedText && !isReasoningRef.current) {
            if (reasoningModeRef.current === 'opero') {
              handleOperoReasoning(accumulatedText);
            } else {
              handleBrainReasoning(accumulatedText);
            }
          }
          userTranscriptRef.current = '';
          break;
        }
      }
    },
    [updateState, addToolActivity, addTranscript, playAudioChunk, flushPendingToolResults, handleBrainReasoning, handleOperoReasoning]
  );

  const stopVoice = useCallback(() => {
    orchestratorRef.current?.stop();
    scheduledSourcesRef.current.forEach((s) => {
      try { s.stop(); } catch {}
    });
    scheduledSourcesRef.current.clear();
    playbackTimeRef.current = 0;
    setPendingApproval(null);
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'session.end' }));
    }
    setTimeout(() => {
      wsRef.current?.close();
      cleanup();
      orchestratorRef.current?.stopSession();
      updateState('IDLE');
    }, 500);
  }, [updateState, cleanup]);

  const handleApprovalResolved = useCallback((approvalId: string, status: string, toolResult?: unknown) => {
    if (pendingApproval && pendingApproval.approvalId === approvalId) {
      if (status === 'APPROVED') {
        orchestratorRef.current?.safetyManager.approve(approvalId);
      } else {
        orchestratorRef.current?.safetyManager.reject(approvalId);
      }

      const completedActivity: ToolActivity = {
        id: pendingApproval.callId,
        toolName: pendingApproval.toolName,
        status: status === 'APPROVED' ? 'completed' : 'failed',
        summary: status === 'APPROVED'
          ? `${pendingApproval.toolName}: Approved and executed`
          : `${pendingApproval.toolName}: Rejected`,
        timestamp: new Date(),
      };
      addToolActivity(completedActivity);

      if (status === 'APPROVED' && wsRef.current?.readyState === WebSocket.OPEN) {
        const resultPayload = {
          type: 'tool.result',
          call_id: pendingApproval.callId,
          result: JSON.stringify(toolResult ?? { success: true, data: { approved: true } }),
        };
        wsRef.current.send(JSON.stringify(resultPayload));
      }

      setPendingApproval(null);
    }
  }, [pendingApproval, addToolActivity]);

  const startVoice = useCallback(async () => {
    setError(null);
    setTranscript([]);
    setToolActivities([]);
    readyRef.current = false;
    updateState('CONNECTING');

    const orch = orchestratorRef.current;
    if (orch) {
      orch.startSession();
    }

    try {
      const tokenResponse = await fetch('/api/assemblyai/token');
      const tokenData = await tokenResponse.json();

      if (!tokenResponse.ok) {
        throw new Error(tokenData.error || 'Failed to get voice token');
      }

      if (!tokenData.token) {
        throw new Error('No token received from server');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: false,
        },
      });
      mediaStreamRef.current = stream;

      const inputCtx = new AudioContext();
      sourceRef.current = inputCtx.createMediaStreamSource(stream);

      await inputCtx.audioWorklet.addModule(
        'data:text/javascript,' +
          encodeURIComponent(
            `class PCMProcessor extends AudioWorkletProcessor {
              constructor(options) {
                super();
                const { inputSampleRate, targetSampleRate } = options.processorOptions || {};
                this.inputSampleRate = inputSampleRate || 48000;
                this.targetSampleRate = targetSampleRate || 24000;
                this.ratio = this.inputSampleRate / this.targetSampleRate;
              }
              process(inputs) {
                const input = inputs[0]?.[0];
                if (!input) return true;
                const outLength = Math.floor(input.length / this.ratio);
                const pcm16 = new Int16Array(outLength);
                for (let i = 0; i < outLength; i++) {
                  const sample = input[Math.floor(i * this.ratio)] ?? 0;
                  pcm16[i] = Math.max(-32768, Math.min(32767, Math.round(sample * 32767)));
                }
                this.port.postMessage(pcm16.buffer, [pcm16.buffer]);
                return true;
              }
            }
            registerProcessor('pcm-processor', PCMProcessor);`
          )
      );

      audioWorkletNodeRef.current = new AudioWorkletNode(
        inputCtx,
        'pcm-processor',
        {
          processorOptions: {
            inputSampleRate: inputCtx.sampleRate,
            targetSampleRate: 24000,
          },
        }
      );

      audioWorkletNodeRef.current.port.onmessage = (event) => {
        if (readyRef.current && wsRef.current?.readyState === WebSocket.OPEN) {
          const b64 = btoa(String.fromCharCode(...new Uint8Array(event.data)));
          wsRef.current.send(
            JSON.stringify({
              type: 'input.audio',
              audio: b64,
            })
          );
        }
      };

      sourceRef.current.connect(audioWorkletNodeRef.current);
      audioContextRef.current = inputCtx;

      const wsUrl = new URL(ASSEMBLYAI_WS_URL);
      wsUrl.searchParams.set('token', tokenData.token);
      const ws = new WebSocket(wsUrl.toString());
      wsRef.current = ws;

      ws.onopen = () => {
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
        console.log('[VoiceOperator] Sending session.update:', JSON.stringify(sessionUpdate, null, 2));
        ws.send(JSON.stringify(sessionUpdate));
      };

      ws.onmessage = handleWebSocketMessage;

      ws.onerror = () => {
        setError('WebSocket connection error');
        updateState('ERROR');
      };

      ws.onclose = (event) => {
        if (readyRef.current) {
          updateState('DISCONNECTED');
          cleanup();
        } else if (event.code !== 1000) {
          setError(`WebSocket closed: ${event.code} ${event.reason}`);
          updateState('ERROR');
          cleanup();
        }
      };
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start voice');
      updateState('ERROR');
      cleanup();
    }
  }, [updateState, handleWebSocketMessage, cleanup]);

  useEffect(() => {
    return () => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'session.end' }));
      }
      wsRef.current?.close();
      cleanup();
    };
  }, [cleanup]);

  const stateConfig: Record<VoiceState, { label: string; color: string; icon: string }> = {
    IDLE: { label: 'Ready', color: 'text-slate-400', icon: '○' },
    CONNECTING: { label: 'Connecting...', color: 'text-yellow-400', icon: '◎' },
    LISTENING: { label: 'Listening', color: 'text-green-400', icon: '●' },
    THINKING: { label: 'Investigating...', color: 'text-blue-400', icon: '◎' },
    SPEAKING: { label: 'Speaking', color: 'text-purple-400', icon: '♫' },
    ERROR: { label: 'Error', color: 'text-red-400', icon: '✕' },
    DISCONNECTED: { label: 'Disconnected', color: 'text-slate-500', icon: '○' },
  };

  const config = stateConfig[state];

  return (
    <div className="card">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <span className="text-cyan-400">🎙</span>
          Voice Operator
        </h2>
        <span className={`text-sm font-medium ${config.color}`}>
          {config.icon} {config.label}
        </span>
      </div>

      {error && (
        <div className="mb-4 p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-red-400 text-sm font-mono">
          {error}
        </div>
      )}

      <div className="flex gap-3 mb-4">
        {(state === 'IDLE' || state === 'ERROR' || state === 'DISCONNECTED') && (
          <button
            onClick={startVoice}
            className="flex-1 py-3 px-4 rounded-lg bg-green-600 hover:bg-green-500 text-white font-medium transition-colors"
          >
            Start Voice Session
          </button>
        )}
        {(state === 'CONNECTING' ||
          state === 'LISTENING' ||
          state === 'THINKING' ||
          state === 'SPEAKING') && (
          <button
            onClick={stopVoice}
            className="flex-1 py-3 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-white font-medium transition-colors"
          >
            End Session
          </button>
        )}
      </div>

      {transcript.length > 0 && (
        <div className="mb-4">
          <h3 className="text-sm font-medium text-slate-500 mb-2">Transcript</h3>
          <div className="max-h-40 overflow-y-auto space-y-1">
            {transcript.map((entry, i) => (
              <div
                key={i}
                className={`text-sm ${
                  entry.role === 'user' ? 'text-slate-300' : 'text-cyan-300'
                }`}
              >
                <span className="text-xs text-slate-600">
                  {entry.role === 'user' ? 'You' : 'OPERO'}:
                </span>{' '}
                {entry.text}
              </div>
            ))}
          </div>
        </div>
      )}

      {toolActivities.length > 0 && (
        <div className="mb-4">
          <h3 className="text-sm font-medium text-slate-500 mb-2">Tool Activity</h3>
          <div className="max-h-32 overflow-y-auto space-y-1">
            {toolActivities.map((activity) => (
              <div
                key={activity.id}
                className="flex items-center gap-2 text-sm"
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    activity.status === 'started'
                      ? 'bg-yellow-400 animate-pulse'
                      : activity.status === 'waiting_approval'
                      ? 'bg-amber-400 animate-pulse'
                      : activity.status === 'completed'
                      ? 'bg-green-400'
                      : 'bg-red-400'
                  }`}
                />
                <span className="text-slate-400">{activity.toolName}</span>
                <span className="text-slate-600 truncate">{activity.summary}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <ApprovalPanel onApprovalResolved={handleApprovalResolved} />
    </div>
  );
}
