'use client';

export function OperoContentPanel() {
  return (
    <div
      style={{
        flex: 1,
        minHeight: 0,
        background: '#00060a',
        borderTop: '1px solid #0d3347',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          padding: '6px 12px',
          fontSize: '8px',
          fontWeight: 600,
          letterSpacing: '0.2em',
          color: '#3a8a9a',
          textTransform: 'uppercase',
          borderBottom: '1px solid #0d334710',
          flexShrink: 0,
        }}
      >
        ◈ CONTENT
      </div>
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '8px 12px',
          fontSize: '11px',
          color: '#5ab8cc',
          lineHeight: 1.6,
        }}
      >
        <div style={{ color: '#3a8a9a', fontStyle: 'italic' }}>
          Dynamic content will appear here...
        </div>
      </div>
    </div>
  );
}
