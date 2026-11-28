import { useStore } from '../state/store.ts';

const PRESETS = [1, 2, 4, 8, 16];

export function BarPills() {
  const sourceBpm = useStore((s) => s.sourceBpm);
  const beatsPerBar = useStore((s) => s.beatsPerBar);
  const region = useStore((s) => s.region);
  const setBars = useStore((s) => s.setBars);

  const bars = sourceBpm > 0 ? ((region.end - region.start) * sourceBpm) / 60 / beatsPerBar : 0;
  const disabled = sourceBpm <= 0;

  return (
    <div className="pills" role="group" aria-label="Loop length in bars">
      {PRESETS.map((value) => (
        <button
          key={value}
          type="button"
          className={Math.abs(bars - value) < 0.02 ? 'pill on' : 'pill'}
          onClick={() => setBars(value)}
          disabled={disabled}
          aria-pressed={Math.abs(bars - value) < 0.02}
        >
          {value}
        </button>
      ))}
    </div>
  );
}
