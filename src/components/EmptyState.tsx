export function EmptyState({ onPick, busy }: { onPick: () => void; busy?: boolean }) {
  return (
    <div className="empty">
      <div className="brandmark">
        <img className="mark" src="/logo.svg" alt="" width={32} height={32} />
        <span className="word">mobloop</span>
      </div>

      <h1>Loop the good part.</h1>
      <p className="lede">Drop a phrase, set the tempo. The pitch stays put.</p>

      <button type="button" className="pick" onClick={onPick} disabled={busy}>
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v8M8 12h8" strokeLinecap="round" />
        </svg>
        {busy ? 'Reading audio…' : 'Choose audio file'}
      </button>

      <p className="offline">
        <span className="dot" aria-hidden="true" />
        Works offline. Your audio never leaves this device.
      </p>

      <div className="steps">
        <span>Load a file</span>
        <span className="arrow">→</span>
        <span>Drag out a loop</span>
        <span className="arrow">→</span>
        <span>Set the tempo</span>
      </div>
    </div>
  );
}
