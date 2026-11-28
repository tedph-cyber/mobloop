import { clamp, type Channels } from './stretch.ts';

export interface TempoEstimate {
  bpm: number;
  /** seconds from the start of the file to the first detected beat */
  offset: number;
  /** 0..1, how clearly a pulse stood out */
  confidence: number;
}

const TARGET_RATE = 12000;
const FRAME_SEC = 0.046;
const HOP_SEC = 0.0116;
const ANALYSIS_SEC = 60;
const MIN_BPM = 55;
const MAX_BPM = 210;

/**
 * Tempo estimation from an onset envelope.
 *
 * No network, no model, no worker: downsample to ~12 kHz, take the log-energy
 * flux per frame, remove the slow loudness drift, then autocorrelate across
 * musically plausible lags. A mild prior around 120 BPM keeps it from locking
 * onto half/double time. Phase is recovered by adding up onset strength across
 * every candidate beat position.
 */
export function detectTempo(
  channels: Channels,
  sampleRate: number,
  fromSec = 0,
  lengthSec = ANALYSIS_SEC,
): TempoEstimate {
  const empty: TempoEstimate = { bpm: 0, offset: 0, confidence: 0 };
  const total = channels[0]?.length ?? 0;
  if (!channels.length || total < sampleRate * 2) return empty;

  const ds = Math.max(1, Math.round(sampleRate / TARGET_RATE));
  const dsRate = sampleRate / ds;

  const from = clamp(Math.round(fromSec * sampleRate), 0, Math.max(0, total - sampleRate));
  const want = Math.min(Math.round(lengthSec * sampleRate), total - from);
  const n = Math.floor(want / ds);
  if (n < dsRate) return empty;

  const channelCount = channels.length;
  const mono = new Float32Array(n);
  const scale = 1 / (ds * channelCount);
  for (let i = 0; i < n; i++) {
    const base = from + i * ds;
    let sum = 0;
    for (let d = 0; d < ds; d++) {
      const idx = base + d;
      for (let c = 0; c < channelCount; c++) sum += channels[c][idx];
    }
    mono[i] = sum * scale;
  }

  const frameSize = Math.max(64, Math.round(dsRate * FRAME_SEC));
  const hopSize = Math.max(16, Math.round(dsRate * HOP_SEC));
  const frames = Math.floor((n - frameSize) / hopSize) + 1;
  if (frames < 64) return empty;

  // 1. short-time energy, then 2. positive log-energy difference = onsets
  const energy = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    const base = f * hopSize;
    let sum = 0;
    for (let i = 0; i < frameSize; i++) {
      const v = mono[base + i];
      sum += v * v;
    }
    energy[f] = sum / frameSize;
  }

  const flux = new Float64Array(frames);
  for (let f = 1; f < frames; f++) {
    const a = Math.log(energy[f] + 1e-9);
    const b = Math.log(energy[f - 1] + 1e-9);
    flux[f] = Math.max(0, a - b);
  }

  // remove the local average so a loud chorus doesn't dominate
  const radius = Math.max(2, Math.round(0.35 / HOP_SEC));
  const prefix = new Float64Array(frames + 1);
  for (let f = 0; f < frames; f++) prefix[f + 1] = prefix[f] + flux[f];
  const onset = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    const lo = Math.max(0, f - radius);
    const hi = Math.min(frames, f + radius + 1);
    const mean = (prefix[hi] - prefix[lo]) / (hi - lo);
    onset[f] = Math.max(0, flux[f] - mean);
  }

  let peak = 0;
  for (let f = 0; f < frames; f++) peak = Math.max(peak, onset[f]);
  if (peak <= 1e-7) return empty;
  for (let f = 0; f < frames; f++) onset[f] /= peak;

  // 3. autocorrelation over plausible beat periods
  const minLag = Math.max(2, Math.floor(60 / MAX_BPM / HOP_SEC));
  const maxLag = Math.min(frames - 2, Math.ceil(60 / MIN_BPM / HOP_SEC));
  if (maxLag <= minLag + 2) return empty;

  const scores = new Float64Array(maxLag + 2);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let dot = 0;
    let ea = 0;
    let eb = 0;
    const limit = frames - lag;
    for (let i = 0; i < limit; i++) {
      const a = onset[i];
      const b = onset[i + lag];
      dot += a * b;
      ea += a * a;
      eb += b * b;
    }
    scores[lag] = dot / Math.sqrt(ea * eb + 1e-12);
  }

  let bestLag = minLag;
  let bestValue = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = 60 / (lag * HOP_SEC);
    const prior = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.85, 2));
    const value = scores[lag] * prior;
    if (value > bestValue) {
      bestValue = value;
      bestLag = lag;
    }
  }

  let refined = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const a = scores[bestLag - 1];
    const b = scores[bestLag];
    const c = scores[bestLag + 1];
    const denom = a - 2 * b + c;
    if (Math.abs(denom) > 1e-9) refined = bestLag + (0.5 * (a - c)) / denom;
  }

  const bpm = 60 / (refined * HOP_SEC);
  if (!Number.isFinite(bpm) || bpm < MIN_BPM - 5 || bpm > MAX_BPM + 5) return empty;

  // 4. phase: which offset makes the most onsets land on a beat?
  const period = refined;
  let bestPhase = 0;
  let bestSum = -Infinity;
  for (let p = 0; p < period; p += 0.25) {
    let sum = 0;
    let count = 0;
    for (let t = p; t < frames - 1; t += period) {
      const i = Math.floor(t);
      const frac = t - i;
      sum += onset[i] * (1 - frac) + onset[i + 1] * frac;
      count++;
    }
    const avg = sum / Math.max(1, count);
    if (avg > bestSum) {
      bestSum = avg;
      bestPhase = p;
    }
  }

  const beatSec = period * HOP_SEC;
  const frameCentre = frameSize / (2 * dsRate);
  const rawOffset = bestPhase * HOP_SEC + frameCentre + fromSec;
  const offset = ((rawOffset % beatSec) + beatSec) % beatSec;

  const median = medianOf(scores, minLag, maxLag);
  const confidence = clamp((bestValue - median) / Math.max(1e-6, 1 - median), 0, 1);

  return {
    // People type integer BPMs. 0.15 BPM is 0.09 % — below hearing, so report
    // "120" instead of "120.1" rather than pretending to more precision.
    bpm: Math.abs(bpm - Math.round(bpm)) < 0.15 ? Math.round(bpm) : Math.round(bpm * 10) / 10,
    offset,
    confidence: Math.round(confidence * 100) / 100,
  };
}

function medianOf(values: Float64Array, from: number, to: number): number {
  const copy = Array.from(values.subarray(from, to + 1)).sort((a, b) => a - b);
  if (!copy.length) return 0;
  const mid = copy.length >> 1;
  return copy.length % 2 ? copy[mid] : (copy[mid - 1] + copy[mid]) / 2;
}
