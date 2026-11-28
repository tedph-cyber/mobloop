import { useEffect, useState } from 'react';
import { formatBars, formatBpm } from '../lib/music.ts';
import { useStore } from '../state/store.ts';

export function LibraryPage() {
  const library = useStore((s) => s.library);
  const busy = useStore((s) => s.libraryBusy);
  const fileName = useStore((s) => s.fileName);
  const hasAudio = useStore((s) => s.channels !== null);
  const saveToLibrary = useStore((s) => s.saveToLibrary);
  const loadLibraryItem = useStore((s) => s.loadLibraryItem);
  const deleteLibraryEntry = useStore((s) => s.deleteLibraryEntry);
  const refreshLibrary = useStore((s) => s.refreshLibrary);

  const [name, setName] = useState(() => (fileName ?? '').replace(/\.[^.]+$/, ''));

  useEffect(() => {
    void refreshLibrary();
  }, [refreshLibrary]);

  useEffect(() => {
    setName((fileName ?? '').replace(/\.[^.]+$/, ''));
  }, [fileName]);

  return (
    <section className="page" aria-label="Saved loops">
      <div className="page-block">
        <div className="lib-save">
          <input
            className="lib-name-input"
            value={name}
            placeholder="Loop name"
            aria-label="Loop name"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && hasAudio) void saveToLibrary(name);
            }}
          />
          <button
            type="button"
            className="lib-save-btn"
            disabled={busy || !hasAudio}
            onClick={() => void saveToLibrary(name)}
          >
            {busy ? 'Saving…' : 'Save current'}
          </button>
        </div>

        {library.length === 0 ? (
          <p className="sheet-note">
            Nothing saved yet. Choose a phrase on the Loop tab, drag out the loop, set the tempo,
            then save it here. Your audio stays on this device.
          </p>
        ) : (
          <ul className="lib-list">
            {library.map((entry) => (
              <li key={entry.id} className="lib-item">
                <button
                  type="button"
                  className="lib-open"
                  onClick={() => void loadLibraryItem(entry.id)}
                >
                  <span className="lib-wave-wrap">
                    {entry.peaks && entry.peaks.length > 0 ? (
                      <svg
                        className="lib-wave"
                        viewBox="0 0 56 28"
                        preserveAspectRatio="none"
                        fill="currentColor"
                        aria-hidden="true"
                      >
                        {entry.peaks.map((value, index) => (
                          <rect
                            key={index}
                            x={index + 0.1}
                            y={14 - value * 13}
                            width={0.8}
                            height={Math.max(0.9, value * 26)}
                            rx={0.4}
                          />
                        ))}
                      </svg>
                    ) : (
                      <span className="lib-wave-empty" aria-hidden="true" />
                    )}
                  </span>
                  <span className="lib-text">
                    <span className="lib-title">{entry.name}</span>
                    <span className="lib-meta">
                      {entry.bars > 0 ? `${formatBars(entry.bars)} · ` : ''}
                      {formatBpm(entry.targetBpm)} BPM · {entry.loopDuration.toFixed(1)}s
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="lib-del"
                  aria-label={`Delete ${entry.name}`}
                  onClick={() => void deleteLibraryEntry(entry.id)}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="sheet-note">
        Loading a saved loop switches the console to it — your current loop is kept in the list only
        if you saved it.
      </p>
    </section>
  );
}
