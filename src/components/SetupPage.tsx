import { useStore } from '../state/store.ts';

const CROSSFADES = [0, 3, 6, 12, 20];

export function SetupPage({ onPick }: { onPick: () => void }) {
  const snap = useStore((s) => s.snap);
  const crossfadeMs = useStore((s) => s.crossfadeMs);
  const shortened = useStore((s) => s.shortened);
  const sourceBpm = useStore((s) => s.sourceBpm);

  const setSnap = useStore((s) => s.setSnap);
  const setCrossfade = useStore((s) => s.setCrossfade);
  const nudge = useStore((s) => s.nudge);
  const reset = useStore((s) => s.reset);
  const setTargetBpm = useStore((s) => s.setTargetBpm);

  return (
    <section className="page" aria-label="Setup">
      <div className="page-block">
        <div className="sheet-row">
          <span className="label">
            Nudge loop
            <small>move the whole loop</small>
          </span>
          <div className="mini">
            <button type="button" onClick={() => nudge(-0.25)}>
              ← ¼
            </button>
            <button type="button" onClick={() => nudge(0.25)}>
              ¼ →
            </button>
          </div>
        </div>

        <div className="sheet-row">
          <span className="label">
            Snap to grid
            <small>edges land on ¼ beats</small>
          </span>
          <div className="mini">
            <button type="button" className={snap ? 'on' : ''} onClick={() => setSnap(!snap)}>
              {snap ? 'On' : 'Off'}
            </button>
          </div>
        </div>

        <div className="sheet-row stack">
          <span className="label">
            Seam crossfade
            <small>smooths the loop point</small>
          </span>
          <div className="mini">
            {CROSSFADES.map((value) => (
              <button
                key={value}
                type="button"
                className={crossfadeMs === value ? 'on' : ''}
                onClick={() => setCrossfade(value)}
              >
                {value === 0 ? 'off' : `${value}ms`}
              </button>
            ))}
          </div>
        </div>

        <div className="sheet-row">
          <span className="label">Tempo</span>
          <div className="mini">
            <button
              type="button"
              className="wide"
              onClick={() => setTargetBpm(sourceBpm > 0 ? sourceBpm : 120)}
            >
              Reset to original
            </button>
          </div>
        </div>
      </div>

      {shortened && (
        <p className="sheet-note">
          This loop runs to the end of the file, so the seam is borrowed from its own tail and
          trimmed by a few milliseconds.
        </p>
      )}

      <div className="sheet-actions">
        <button type="button" className="primary" onClick={onPick}>
          Replace audio
        </button>
        <button type="button" className="ghost" onClick={reset}>
          Clear and start over
        </button>
      </div>

      <p className="sheet-note">
        Drag the waveform to choose a loop, pinch to zoom. Keyboard: space, ← →, [ ].
      </p>
    </section>
  );
}
