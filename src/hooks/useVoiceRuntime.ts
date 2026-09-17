'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { SYSTEM_PROMPT, VOICE_AGENT_CONFIG } from '@/lib/voice/agent-config';
import { eventBus } from '@/lib/core/events';
import { Orchestrator } from '@/lib/orchestrator/Orchestrator';
import { timingLogger } from '@/lib/core/timing';
import { AckBrain } from '@/lib/voice/AckBrain';
import { getReasoningMode, type ReasoningMode } from '@/lib/reasoning-mode';
import { MissionController, createProductionMissionDeps, MissionStatus } from '@/lib/mission';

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
  displayName: string;
  status: 'started' | 'completed' | 'failed' | 'waiting_approval';
  summary: string;
  timestamp: Date;
}

export interface TranscriptEntry {
  role: 'user' | 'agent';
  text: string;
  timestamp: Date;
}

export interface PendingApproval {
  approvalId: string;
  toolName: string;
  description: string;
  callId: string;
}

export interface VoiceRuntime {
  state: VoiceState;
  transcript: TranscriptEntry[];
  toolActivities: ToolActivity[];
  error: string | null;
  pendingApproval: PendingApproval | null;
  startVoice: () => Promise<void>;
  stopVoice: () => void;
  stopMission: () => void;
  handleApprovalResolved: (approvalId: string, status: string, toolResult?: unknown) => void;
}

const ASSEMBLYAI_WS_URL = 'wss://agents.assemblyai.com/v1/ws';
const ASSEMBLYAI_SAMPLE_RATE = 24000;

function userFacingName(toolName: string, input?: Record<string, unknown>): string {
  const app = (input?.application as string) || '';
  const url = (input?.url as string) || '';
  const target = (input?.target as string) || '';
  const orderId = (input?.orderId as string) || '';
  const title = (input?.title as string) || '';

  const names: Record<string, string> = {
    'computer.open_application': `Opening ${app || 'application'}`,
    'desktop.launch_app': `Launching ${app || 'application'}`,
    'desktop.get_state': 'Checking desktop',
    'desktop.click': `Clicking ${target || 'element'}`,
    'desktop.type_text': `Typing in ${target || 'field'}`,
    'browser.open': `Opening ${url || 'website'}`,
    'browser.navigate': `Navigating to ${url || 'website'}`,
    'browser.click': `Clicking ${target || 'element'}`,
    'browser.type': `Typing in ${target || 'field'}`,
    'browser.press': 'Pressing key',
    'browser.scroll': 'Scrolling',
    'browser.back': 'Going back',
    'browser.screenshot': 'Taking screenshot',
    'browser.extract': 'Reading page',
    'browser.get_page': 'Reading page',
    'browser.list_tabs': 'Listing tabs',
    'browser.new_tab': 'Opening new tab',
    'browser.switch_tab': 'Switching tab',
    'browser.close_tab': 'Closing tab',
    'orders.search': 'Searching orders',
    'orders.get': 'Getting order',
    'orders.update': `Updating order ${orderId}`,
    'orders.reassign': `Reassigning order ${orderId}`,
    'inventory.search': 'Searching inventory',
    'inventory.reserve': 'Reserving inventory',
    'machines.list': 'Listing machines',
    'machines.get': 'Getting machine info',
    'incidents.search': 'Searching incidents',
    'tasks.search': 'Searching tasks',
    'tasks.create': `Creating task: ${title}`,
    'tasks.update': 'Updating task',
    'brain': 'Reasoning',
  };

  return names[toolName] || toolName.replace(/[._]/g, ' ');
}

function sanitizeError(error: string): string {
  if (error.includes('AssemblyAI error:')) return 'Voice connection error. Please try again.';
  if (error.includes('WebSocket closed:')) return 'Connection lost. Please try again.';
  if (error.includes('Failed to get voice token')) return 'Could not connect to voice service.';
  if (error.includes('Failed to start voice')) return 'Could not start voice session.';
  if (error.includes('No token received')) return 'Authentication failed. Please try again.';
  if (error.length > 60) return 'Something went wrong. Please try again.';
  return error;
}

export function useVoiceRuntime(): VoiceRuntime {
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
  const lastAgentEntryRef = useRef<TranscriptEntry | null>(null);
  const missionControllerRef = useRef<MissionController | null>(null);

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

  const updateState = useCallback((newState: VoiceState) => {
    setState(newState);
  }, []);

  const addToolActivity = useCallback((activity: ToolActivity) => {
    setToolActivities((prev) => {
      const existing = prev.findIndex((a) => a.id === activity.id);
      if (existing >= 0) {
        const updated = [...prev];
        updated[existing] = activity;
        return updated;
      }
      return [activity, ...prev].slice(0, 8);
    });
  }, []);

  const addTranscript = useCallback((entry: TranscriptEntry) => {
    setTranscript((prev) => {
      if (entry.role === 'agent') {
        const last = prev[prev.length - 1];
        if (last?.role === 'agent') {
          last.text = entry.text;
          lastAgentEntryRef.current = last;
          return [...prev];
        }
      }
      if (entry.role === 'user') {
        const last = prev[prev.length - 1];
        if (last?.role === 'user' && last.text === entry.text) {
          return prev;
        }
      }
      const updated = [...prev, entry].slice(-15);
      if (entry.role === 'agent') {
        lastAgentEntryRef.current = updated[updated.length - 1];
      }
      return updated;
    });
  }, []);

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
    lastAgentEntryRef.current = null;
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

    addToolActivity({
      id: `brain-${Date.now()}`,
      toolName: 'brain',
      displayName: 'Understanding request',
      status: 'started',
      summary: 'Reasoning...',
      timestamp: new Date(),
    });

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

        addToolActivity({
          id: tc.id,
          toolName: tc.name,
          displayName: userFacingName(tc.name, tc.arguments),
          status: 'started',
          summary: `Executing ${tc.name}...`,
          timestamp: new Date(),
        });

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
          addToolActivity({
            id: tc.id,
            toolName: tc.name,
            displayName: userFacingName(tc.name, tc.arguments),
            status: 'waiting_approval',
            summary: toolResult.description || `Waiting for approval`,
            timestamp: new Date(),
          });
          isReasoningRef.current = false;
          updateState('LISTENING');
          return;
        }

        addToolActivity({
          id: tc.id,
          toolName: tc.name,
          displayName: userFacingName(tc.name, tc.arguments),
          status: toolResult.success ? 'completed' : 'failed',
          summary: toolResult.success ? 'Done' : 'Failed',
          timestamp: new Date(),
        });

        const followUpHistory = [
          ...history,
          { role: 'user', content: userText },
          { role: 'assistant', content: null, tool_calls: [{ id: tc.id, type: 'function', function: { name: tc.name, arguments: JSON.stringify(tc.arguments) } }] },
          { role: 'tool', tool_call_id: tc.id, content: JSON.stringify(toolResult) },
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

    addToolActivity({
      id: `brain-${Date.now()}`,
      toolName: 'brain',
      displayName: 'Understanding request',
      status: 'started',
      summary: 'Reasoning...',
      timestamp: new Date(),
    });

    try {
      // Create MissionController with production deps
      const missionDeps = createProductionMissionDeps({
        sessionId: sessionId ?? undefined,
        turnId: turnId ?? undefined,
        emit: (event) => {
          // Map mission events to UI tool activities
          if (event.type === 'action_planned') {
            const action = event.data as { tool: string; input: Record<string, unknown> };
            addToolActivity({
              id: `step-${Date.now()}`,
              toolName: action.tool,
              displayName: userFacingName(action.tool, action.input),
              status: 'started',
              summary: `Executing ${action.tool}...`,
              timestamp: new Date(),
            });
          } else if (event.type === 'step_completed') {
            const data = event.data as { step: number; tool: string };
            addToolActivity({
              id: `step-${data.step}`,
              toolName: data.tool,
              displayName: userFacingName(data.tool),
              status: 'completed',
              summary: 'Done',
              timestamp: new Date(),
            });
          } else if (event.type === 'step_failed') {
            const data = event.data as { step: number; tool: string; error?: string };
            addToolActivity({
              id: `step-${data.step}`,
              toolName: data.tool ?? 'unknown',
              displayName: userFacingName(data.tool ?? 'unknown'),
              status: 'failed',
              summary: data.error ?? 'Failed',
              timestamp: new Date(),
            });
          } else if (event.type === 'approval_requested') {
            const data = event.data as { tool: string; approvalId?: string };
            setPendingApproval({
              approvalId: data.approvalId ?? '',
              toolName: data.tool,
              description: `Execute ${data.tool}`,
              callId: `approval-${Date.now()}`,
            });
            addToolActivity({
              id: `approval-${Date.now()}`,
              toolName: data.tool,
              displayName: userFacingName(data.tool),
              status: 'waiting_approval',
              summary: 'Waiting for approval',
              timestamp: new Date(),
            });
          }
        },
      });

      missionControllerRef.current = missionDeps as unknown as MissionController;
      const mc = new MissionController(missionDeps);
      missionControllerRef.current = mc;

      const result = await mc.start(userText);

      // Convert mission result to voice response
      let finalText: string;
      switch (result.status) {
        case MissionStatus.COMPLETE:
          finalText = `Done. Completed ${result.stepsCompleted} step${result.stepsCompleted !== 1 ? 's' : ''}.`;
          break;
        case MissionStatus.FAILED:
          finalText = `I wasn't able to complete that task. ${result.stepsCompleted > 0 ? `Completed ${result.stepsCompleted} step(s) before failing.` : ''}`;
          break;
        case MissionStatus.UNCERTAIN:
          finalText = `I made progress but couldn't fully verify the result. Completed ${result.stepsCompleted} step(s).`;
          break;
        case MissionStatus.STOPPED:
          finalText = 'Mission stopped.';
          break;
        default:
          finalText = 'Task completed.';
      }

      addTranscript({ role: 'agent', text: finalText, timestamp: new Date() });
      sendReply(finalText);
    } catch (err) {
      console.error('[VoiceOperator] OPERO reasoning failed:', err);
      const fallback = 'Sorry, I encountered an error processing that. Could you try again?';
      addTranscript({ role: 'agent', text: fallback, timestamp: new Date() });
      sendReply(fallback);
    } finally {
      missionControllerRef.current = null;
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
          setError(sanitizeError(`AssemblyAI error: ${msg.code || 'unknown'} - ${msg.message || 'No message'}`));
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
                if (last.text === msg.text) return prev;
                return [...prev.slice(0, -1), { role: 'user' as const, text: msg.text, timestamp: last.timestamp }].slice(-15);
              }
              return [...prev, { role: 'user' as const, text: msg.text, timestamp: new Date() }].slice(-15);
            });
          }
          break;

        case 'transcript.agent.delta':
          if (msg.delta) {
            setTranscript((prev) => {
              const last = prev[prev.length - 1];
              if (last?.role === 'agent') {
                return [...prev.slice(0, -1), { role: 'agent' as const, text: last.text + msg.delta, timestamp: last.timestamp }].slice(-15);
              }
              return [...prev, { role: 'agent' as const, text: msg.delta, timestamp: new Date() }].slice(-15);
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
            displayName: userFacingName(msg.name, msg.arguments as Record<string, unknown>),
            status: 'started',
            summary: userFacingName(msg.name, msg.arguments as Record<string, unknown>),
            timestamp: new Date(),
          };
          addToolActivity(toolActivity);
          updateState('THINKING');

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
                addToolActivity({
                  ...toolActivity,
                  status: 'waiting_approval',
                  summary: result.description || 'Waiting for approval',
                });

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
                addToolActivity({
                  ...toolActivity,
                  status: result.success ? 'completed' : 'failed',
                  summary: result.success ? 'Done' : 'Failed',
                });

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
              addToolActivity({
                ...toolActivity,
                status: 'failed',
                summary: 'Failed',
              });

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
    [state, updateState, addToolActivity, addTranscript, playAudioChunk, flushPendingToolResults, handleBrainReasoning, handleOperoReasoning]
  );

  const stopVoice = useCallback(() => {
    // Stop mission first (graceful abort)
    missionControllerRef.current?.stop();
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

  const stopMission = useCallback(() => {
    missionControllerRef.current?.stop();
    setPendingApproval(null);
  }, []);

  const handleApprovalResolved = useCallback((approvalId: string, status: string, toolResult?: unknown) => {
    if (pendingApproval && pendingApproval.approvalId === approvalId) {
      if (status === 'APPROVED') {
        orchestratorRef.current?.safetyManager.approve(approvalId);
        // Resume MissionController if paused for approval
        missionControllerRef.current?.approve();
      } else {
        orchestratorRef.current?.safetyManager.reject(approvalId);
        // Stop mission on rejection
        missionControllerRef.current?.stop();
      }

      addToolActivity({
        id: pendingApproval.callId,
        toolName: pendingApproval.toolName,
        displayName: userFacingName(pendingApproval.toolName),
        status: status === 'APPROVED' ? 'completed' : 'failed',
        summary: status === 'APPROVED' ? 'Approved' : 'Rejected',
        timestamp: new Date(),
      });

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
    lastAgentEntryRef.current = null;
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
        ws.send(JSON.stringify(sessionUpdate));
      };

      ws.onmessage = handleWebSocketMessage;

      ws.onerror = () => {
        setError('Connection error. Please try again.');
        updateState('ERROR');
      };

      ws.onclose = (event) => {
        if (readyRef.current) {
          updateState('DISCONNECTED');
          cleanup();
        } else if (event.code !== 1000) {
          setError('Connection lost. Please try again.');
          updateState('ERROR');
          cleanup();
        }
      };
    } catch (err) {
      setError(sanitizeError(err instanceof Error ? err.message : 'Failed to start voice'));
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

  return {
    state,
    transcript,
    toolActivities,
    error,
    pendingApproval,
    startVoice,
    stopVoice,
    stopMission,
    handleApprovalResolved,
  };
}
