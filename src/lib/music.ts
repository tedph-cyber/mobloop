export function beatSeconds(bpm: number): number {
  return bpm > 0 ? 60 / bpm : 0;
}

export function barCount(spanSeconds: number, bpm: number, beatsPerBar: number): number {
  if (bpm <= 0 || beatsPerBar <= 0) return 0;
  return (spanSeconds * bpm) / 60 / beatsPerBar;
}

export function formatBars(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  if (value < 10) return `${value.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')} bars`;
  return `${value.toFixed(1)} bars`;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  const whole = Math.floor(rest);
  const tenths = Math.floor((rest - whole) * 10);
  return `${minutes}:${String(whole).padStart(2, '0')}.${tenths}`;
}

/** mm:ss for duration fields and file names. */
export function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const total = Math.round(seconds);
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return `${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

/** Accepts "90", "1:30" or "01:30". Returns null when it is not a duration. */
export function parseClock(text: string): number | null {
  const cleaned = text.trim();
  if (!cleaned) return null;
  if (cleaned.includes(':')) {
    const parts = cleaned.split(':');
    if (parts.length !== 2) return null;
    const minutes = Number(parts[0]);
    const seconds = Number(parts[1]);
    if (!Number.isFinite(minutes) || !Number.isFinite(seconds)) return null;
    if (minutes < 0 || seconds < 0) return null;
    return minutes * 60 + seconds;
  }
  const value = Number(cleaned);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

/** "32s" / "1m30s", for the exported file name. */
export function formatDurationTag(seconds: number): string {
  const total = Math.max(1, Math.round(seconds));
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  if (minutes === 0) return `${rest}s`;
  return rest === 0 ? `${minutes}m` : `${minutes}m${rest}s`;
}

export function formatBpm(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** Snap a time to the nearest 1/`division` of a beat. */
export function snapToGrid(
  time: number,
  offset: number,
  bpm: number,
  division: number,
  enabled: boolean,
): number {
  if (!enabled || bpm <= 0) return time;
  const step = 60 / bpm / division;
  return offset + Math.round((time - offset) / step) * step;
}
