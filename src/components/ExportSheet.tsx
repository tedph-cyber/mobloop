import { useState } from 'react';
import { clamp } from '../audio/stretch.ts';
import { formatBars, formatBpm, formatClock, parseClock } from '../lib/music.ts';
import { player, useStore } from '../state/store.ts';
import { Sheet } from './Sheet.tsx';

const MAX_SECONDS = 600;

export function ExportSheet({ onClose }: { onClose: () => void }) {
  const loopDuration = useStore((s) => s.loopDuration);
  const sourceBpm = useStore((s) => s.sourceBpm);
  const targetBpm = useStore((s) => s.targetBpm);
  const beatsPerBar = useStore((s) => s.beatsPerBar);
  const region = useStore((s) => s.region);
  const sampleRate = useStore((s) => s.sampleRate);
  const exportWav = useStore((s) => s.exportWav);

  const [seconds, setSeconds] = useState(() =>
    clamp((loopDuration > 0 ? loopDuration : 8) * 2, 0.5, MAX_SECONDS),
  );
  const [text, setText] = useState(() => formatClock(clamp(loopDuration * 2 || 16, 0.5, MAX_SECONDS)));

  const apply = (value: number) => {
    const next = clamp(value, 0.5, MAX_SECONDS);
    setSeconds(next);
    setText(formatClock(next));
  };

  const presets = [
    { label: '1 loop', value: Math.max(0.5, loopDuration) },
    { label: '30s', value: 30 },
    { label: '1m', value: 60 },
    { label: '2m', value: 120 },
    { label: '5m', value: 300 },
  ];

  const bars = sourceBpm > 0 ? ((region.end - region.start) * sourceBpm) / 60 / beatsPerBar : 0;
  const loops = loopDuration > 0 ? seconds / loopDuration : 0;
  const channels = player.getBuffer()?.numberOfChannels ?? 2;
  const megabytes = (seconds * sampleRate * channels * 2) / (1024 * 1024);

  return (
    <Sheet title="Export" onClose={onClose}>
      <div className="sheet-row">
        <span className="label">
          Loop
          <small>
            {sourceBpm > 0 ? `${formatBars(bars)} · ${formatBpm(targetBpm)} BPM` : 'no grid'}
          </small>
        </span>
        <span className="value">{loopDuration.toFixed(2)}s</span>
      </div>

      <div className="sheet-row stack">
        <span className="label">
          Length
          <small>how long the file should last</small>
        </span>

        <div className="mini">
          {presets.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className={Math.abs(seconds - preset.value) < 0.05 ? 'on' : ''}
              onClick={() => apply(preset.value)}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className="length-row">
          <input
            className="length-input"
            value={text}
            inputMode="numeric"
            aria-label="Export length, minutes and seconds"
            onFocus={(event) => event.target.select()}
            onChange={(event) => {
              setText(event.target.value);
              const parsed = parseClock(event.target.value);
              if (parsed !== null) setSeconds(clamp(parsed, 0.5, MAX_SECONDS));
            }}
            onBlur={() => setText(formatClock(seconds))}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
            }}
          />
          <span className="length-hint">mm:ss</span>
          <span className="length-meta">
            {loops.toFixed(1)} loops · ≈ {megabytes.toFixed(1)} MB
          </span>
        </div>
      </div>

      <div className="sheet-row">
        <span className="label">
          Format
          <small>16-bit PCM</small>
        </span>
        <span className="value">WAV · {(sampleRate / 1000).toFixed(1)} kHz</span>
      </div>

      <div className="sheet-actions">
        <button
          type="button"
          className="primary"
          onClick={() => {
            exportWav(seconds);
            onClose();
          }}
          disabled={loopDuration <= 0}
        >
          Download WAV
        </button>
      </div>
    </Sheet>
  );
}
