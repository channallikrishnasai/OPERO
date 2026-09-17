'use client';

export function OperoFooter() {
  return (
    <div
      style={{
        height: '22px',
        background: '#000d14',
        borderTop: '1px solid #0d3347',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 14px',
        fontSize: '8px',
        color: '#3a8a9a',
        letterSpacing: '0.05em',
        flexShrink: 0,
      }}
    >
      <span>[F4] Mute · [F11] Fullscreen</span>
      <span style={{ color: '#007a99' }}>By OPERO</span>
    </div>
  );
}
