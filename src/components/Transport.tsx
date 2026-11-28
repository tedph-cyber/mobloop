import { useEffect, useRef } from 'react';
import { formatBars, formatBpm } from '../lib/music.ts';
import { player, useStore } from '../state/store.ts';

const RING_LENGTH = 213.6;

export function Transport({ onExport }: { onExport: () => void }) {
  const playing = useStore((s) => s.playing);
  const rendering = useStore((s) => s.rendering);
  const loopDuration = useStore((s) => s.loopDuration);
  const sourceBpm = useStore((s) => s.sourceBpm);
  const targetBpm = useStore((s) => s.targetBpm);
  const beatsPerBar = useStore((s) => s.beatsPerBar);
  const region = useStore((s) => s.region);
  const togglePlay = useStore((s) => s.togglePlay);

  const progressRef = useRef<SVGCircleElement>(null);
  const ready = loopDuration > 0;
  const bars = sourceBpm > 0 ? ((region.end - region.start) * sourceBpm) / 60 / beatsPerBar : 0;

  useEffect(() => {
    const circle = progressRef.current;
    if (!circle) return;
    if (!playing) {
      circle.style.strokeDashoffset = String(RING_LENGTH);
      return;
    }
    let raf = 0;
    const tick = () => {
      const duration = player.duration || 1;
      const progress = Math.min(1, Math.max(0, player.position() / duration));
      circle.style.strokeDashoffset = String(RING_LENGTH * (1 - progress));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, loopDuration]);

  const state = rendering ? 'Building loop…' : playing ? 'Looping active' : ready ? 'Ready' : 'Preparing…';

  return (
    <footer className="transport">
      <div className="transport-inner">
        <div className="transport-left">
          <div className="play-wrap">
            <svg className="play-ring" viewBox="0 0 76 76" aria-hidden="true">
              <circle className="track" cx="38" cy="38" r="34" />
              <circle ref={progressRef} className="progress" cx="38" cy="38" r="34" />
            </svg>
            <button
              type="button"
              className="play"
              onClick={togglePlay}
              disabled={!ready}
              aria-label={playing ? 'Stop' : 'Play'}
            >
              {playing ? (
                <span className="stop" />
              ) : (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M8 5v14l11-7z" />
                </svg>
              )}
            </button>
          </div>

          <div className="readout">
            <strong>
              {sourceBpm > 0 ? `${formatBars(bars)} · ` : ''}
              {formatBpm(targetBpm)} BPM
            </strong>
            <span>{state}</span>
          </div>
        </div>

        <button type="button" className="export-btn" onClick={onExport} disabled={!ready}>
          Export
        </button>
      </div>
    </footer>
  );
}
