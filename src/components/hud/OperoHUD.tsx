'use client';

import { useEffect } from 'react';
import { useVoiceRuntime, type VoiceState } from '@/hooks/useVoiceRuntime';
import { OperoActivity } from './OperoActivity';
import { OperoControls } from './OperoControls';
import { OperoApprovalOverlay } from './OperoApprovalOverlay';

interface OperoHUDProps {
  onStateChange?: (state: VoiceState) => void;
  onTranscript?: (entries: Array<{ role: string; text: string }>) => void;
}

export function OperoHUD({ onStateChange, onTranscript }: OperoHUDProps) {
  const {
    state: voiceState,
    transcript,
    toolActivities,
    error,
    pendingApproval,
    startVoice,
    stopVoice,
    stopMission,
    handleApprovalResolved,
  } = useVoiceRuntime();

  useEffect(() => {
    onStateChange?.(voiceState);
  }, [voiceState, onStateChange]);

  useEffect(() => {
    onTranscript?.(transcript);
  }, [transcript, onTranscript]);

  return (
    <>
      <OperoActivity activities={toolActivities} />
      <OperoControls
        voiceState={voiceState}
        onStart={startVoice}
        onStop={stopVoice}
        onStopMission={stopMission}
      />
      {pendingApproval && (
        <OperoApprovalOverlay
          approval={pendingApproval}
          onApprove={handleApprovalResolved}
          onReject={handleApprovalResolved}
        />
      )}
    </>
  );
}
