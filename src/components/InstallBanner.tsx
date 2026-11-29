export function InstallBanner({
  ios,
  canInstall,
  onInstall,
  onDismiss,
}: {
  ios: boolean;
  canInstall: boolean;
  onInstall: () => void;
  onDismiss: () => void;
}) {
  return (
    <aside className="install">
      <img className="install-mark" src="/logo.svg" alt="" width={26} height={26} />
      <div className="install-text">
        <strong>Install mobloop</strong>
        <span>
          {ios ? 'Tap Share, then “Add to Home Screen”' : 'Full screen, and it works offline'}
        </span>
      </div>
      {!ios && canInstall && (
        <button type="button" className="install-btn" onClick={onInstall}>
          Install
        </button>
      )}
      <button type="button" className="install-close" onClick={onDismiss} aria-label="Dismiss install banner">
        ✕
      </button>
    </aside>
  );
}
