import { useEffect, useState } from 'react';
import { formatBpm } from '../lib/music.ts';
import { useStore } from '../state/store.ts';

export function TempoBlock() {
  const sourceBpm = useStore((s) => s.sourceBpm);
  const targetBpm = useStore((s) => s.targetBpm);
  const setTargetBpm = useStore((s) => s.setTargetBpm);

  const [text, setText] = useState(formatBpm(targetBpm));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(formatBpm(targetBpm));
  }, [targetBpm, focused]);

  const delta = sourceBpm > 0 ? targetBpm / sourceBpm : 1;
  const percent = Math.round((delta - 1) * 1000) / 10;

  let sub = 'set the source tempo';
  if (sourceBpm > 0) {
    if (Math.abs(delta - 1) < 0.001) sub = `from ${formatBpm(sourceBpm)} · original`;
    else sub = `from ${formatBpm(sourceBpm)} · ${percent > 0 ? '+' : '−'}${Math.abs(percent)}%`;
  }

  return (
    <section className="tempo" aria-label="Tempo">
      <div className="tempo-row">
        <button
          type="button"
          className="step"
          onClick={() => setTargetBpm(targetBpm - 1)}
          aria-label="Decrease tempo"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M20 12H4" />
          </svg>
        </button>

        <div className="tempo-hero">
          <div className="tempo-line">
            <input
              className="tempo-value"
              value={text}
              inputMode="decimal"
              aria-label="Target BPM"
              spellCheck={false}
              style={{ width: `${Math.max(3, text.length)}ch` }}
              onFocus={(event) => {
                setFocused(true);
                event.target.select();
              }}
              onBlur={() => {
                setFocused(false);
                setText(formatBpm(targetBpm));
              }}
              onChange={(event) => {
                setText(event.target.value);
                const value = Number.parseFloat(event.target.value);
                if (Number.isFinite(value) && value > 0) setTargetBpm(value);
              }}
            />
            <span className="tempo-unit">BPM</span>
          </div>
          <div className="tempo-sub">{sub}</div>
        </div>

        <button
          type="button"
          className="step"
          onClick={() => setTargetBpm(targetBpm + 1)}
          aria-label="Increase tempo"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 4v16M4 12h16" />
          </svg>
        </button>
      </div>
    </section>
  );
}
