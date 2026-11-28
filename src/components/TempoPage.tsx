import { useEffect, useRef, useState } from 'react';
import { formatBpm } from '../lib/music.ts';
import { useStore } from '../state/store.ts';
import { TempoBlock } from './TempoBlock.tsx';

const PRESETS = [
  { label: '−10%', factor: 0.9 },
  { label: '−5%', factor: 0.95 },
  { label: 'orig', factor: 1 },
  { label: '+5%', factor: 1.05 },
  { label: '+10%', factor: 1.1 },
];

export function TempoPage() {
  const sourceBpm = useStore((s) => s.sourceBpm);
  const detectedBpm = useStore((s) => s.detectedBpm);
  const targetBpm = useStore((s) => s.targetBpm);
  const detecting = useStore((s) => s.detecting);
  const setSourceBpm = useStore((s) => s.setSourceBpm);
  const scaleSourceBpm = useStore((s) => s.scaleSourceBpm);
  const setTargetBpm = useStore((s) => s.setTargetBpm);
  const retryDetection = useStore((s) => s.retryDetection);

  const [text, setText] = useState(sourceBpm > 0 ? formatBpm(sourceBpm) : '');
  const [focused, setFocused] = useState(false);
  const [taps, setTaps] = useState(0);
  const tapTimes = useRef<number[]>([]);
  const tapTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!focused) setText(sourceBpm > 0 ? formatBpm(sourceBpm) : '');
  }, [sourceBpm, focused]);

  useEffect(
    () => () => {
      window.clearTimeout(tapTimer.current);
    },
    [],
  );

  const tap = () => {
    const now = performance.now();
    const list = [...tapTimes.current.filter((t) => now - t < 3000), now];
    tapTimes.current = list;
    setTaps(list.length);
    if (list.length >= 2) {
      const gaps: number[] = [];
      for (let i = 1; i < list.length; i++) gaps.push(list[i] - list[i - 1]);
      const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
      if (avg > 120) setSourceBpm(Math.round((60000 / avg) * 10) / 10);
    }
    window.clearTimeout(tapTimer.current);
    tapTimer.current = window.setTimeout(() => {
      tapTimes.current = [];
      setTaps(0);
    }, 3000);
  };

  const ratio = sourceBpm > 0 ? targetBpm / sourceBpm : 1;

  return (
    <section className="page" aria-label="Tempo">
      <TempoBlock />

      <div className="page-block">
        <div className="sheet-row">
          <span className="label">
            Source tempo
            <small>{detectedBpm > 0 ? `detected ${formatBpm(detectedBpm)}` : 'no pulse found'}</small>
          </span>
          <div className="stepper">
            <button type="button" onClick={() => setSourceBpm(sourceBpm - 1)} aria-label="Source BPM down">
              −
            </button>
            <input
              value={text}
              inputMode="decimal"
              aria-label="Source BPM"
              placeholder="—"
              onFocus={() => setFocused(true)}
              onBlur={() => {
                setFocused(false);
                setText(sourceBpm > 0 ? formatBpm(sourceBpm) : '');
              }}
              onChange={(event) => {
                setText(event.target.value);
                const value = Number.parseFloat(event.target.value);
                if (Number.isFinite(value) && value > 0) setSourceBpm(value);
              }}
            />
            <button type="button" onClick={() => setSourceBpm(sourceBpm + 1)} aria-label="Source BPM up">
              +
            </button>
          </div>
        </div>

        <div className="sheet-row stack">
          <span className="label">
            Wrong by an octave?
            <small>half or double time</small>
          </span>
          <div className="mini">
            <button type="button" onClick={() => scaleSourceBpm(2)} disabled={sourceBpm <= 0}>
              ×2
            </button>
            <button type="button" onClick={() => scaleSourceBpm(0.5)} disabled={sourceBpm <= 0}>
              ÷2
            </button>
            <button type="button" className="wide" onClick={tap}>
              {taps > 1 ? `Tap ${taps}` : 'Tap tempo'}
            </button>
            <button type="button" className="wide" onClick={retryDetection} disabled={detecting}>
              {detecting ? 'Listening…' : 'Detect'}
            </button>
          </div>
        </div>

        <div className="sheet-row stack">
          <span className="label">
            Adjust target
            <small>relative to the source tempo</small>
          </span>
          <div className="mini">
            {PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                className={Math.abs(ratio - preset.factor) < 0.004 ? 'on' : ''}
                disabled={sourceBpm <= 0}
                onClick={() => setTargetBpm(Math.round(sourceBpm * preset.factor * 10) / 10)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="sheet-row">
          <span className="label">Reset</span>
          <div className="mini">
            <button
              type="button"
              className="wide"
              onClick={() => setTargetBpm(sourceBpm > 0 ? sourceBpm : 120)}
            >
              Original tempo
            </button>
          </div>
        </div>
      </div>

      <p className="sheet-note">
        Tempo changes are time-stretched, so the pitch stays put. A 4-bar loop stays 4 bars — only
        how long it takes to play changes.
      </p>
    </section>
  );
}
