'use client';

import type { PendingApproval } from '@/hooks/useVoiceRuntime';

interface OperoApprovalOverlayProps {
  approval: PendingApproval;
  onApprove: (approvalId: string, status: string) => void;
  onReject: (approvalId: string, status: string) => void;
}

export function OperoApprovalOverlay({
  approval,
  onApprove,
  onReject,
}: OperoApprovalOverlayProps) {
  return (
    <div
      className="opero-fade-in"
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 50,
        background: 'rgba(3, 3, 8, 0.4)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
      }}
    >
      <div
        className="opero-scale-in"
        style={{
          width: 'min(400px, 85vw)',
          padding: '28px',
          borderRadius: '20px',
          background: 'rgba(8, 8, 18, 0.85)',
          border: '1px solid rgba(251, 191, 36, 0.15)',
          boxShadow: '0 0 60px rgba(251, 191, 36, 0.06), 0 24px 48px rgba(0, 0, 0, 0.4)',
          backdropFilter: 'blur(40px) saturate(1.4)',
          WebkitBackdropFilter: 'blur(40px) saturate(1.4)',
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: '20px' }}>
          <div
            style={{
              width: '40px',
              height: '40px',
              borderRadius: '50%',
              background: 'rgba(251, 191, 36, 0.08)',
              border: '1px solid rgba(251, 191, 36, 0.15)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: '12px',
              animation: 'opero-approval-warn 2s ease-in-out infinite',
            }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
              <line x1="12" x2="12" y1="9" y2="13" />
              <line x1="12" x2="12.01" y1="17" y2="17" />
            </svg>
          </div>
          <div
            style={{
              fontSize: '10px',
              fontWeight: 600,
              letterSpacing: '0.2em',
              textTransform: 'uppercase',
              color: 'rgba(251, 191, 36, 0.6)',
              marginBottom: '6px',
            }}
          >
            Approval Required
          </div>
          <div
            style={{
              fontSize: '15px',
              fontWeight: 600,
              color: 'rgba(226, 232, 240, 0.9)',
              marginBottom: '4px',
            }}
          >
            {approval.toolName}
          </div>
          <div
            style={{
              fontSize: '12px',
              color: 'rgba(226, 232, 240, 0.45)',
              lineHeight: '1.5',
            }}
          >
            {approval.description}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px' }}>
          <button
            onClick={() => onApprove(approval.approvalId, 'APPROVED')}
            style={{
              flex: 1,
              padding: '10px',
              borderRadius: '10px',
              border: '1px solid rgba(52, 211, 153, 0.2)',
              background: 'rgba(52, 211, 153, 0.08)',
              color: '#34d399',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              letterSpacing: '0.05em',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(52, 211, 153, 0.15)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(52, 211, 153, 0.08)';
            }}
          >
            Approve
          </button>
          <button
            onClick={() => onReject(approval.approvalId, 'REJECTED')}
            style={{
              flex: 1,
              padding: '10px',
              borderRadius: '10px',
              border: '1px solid rgba(248, 113, 113, 0.2)',
              background: 'rgba(248, 113, 113, 0.08)',
              color: '#f87171',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              letterSpacing: '0.05em',
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.background = 'rgba(248, 113, 113, 0.15)';
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.background = 'rgba(248, 113, 113, 0.08)';
            }}
          >
            Reject
          </button>
        </div>
      </div>
    </div>
  );
}
