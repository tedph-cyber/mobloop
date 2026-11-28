import { clamp, timeStretch, type Channels } from './stretch.ts';

/** Source samples of "post-roll" we like to keep after the out point. */
const PAD = 2048;
const MAX_CROSSFADE_MS = 250;

export interface LoopPlan {
  /** first sample of the slice inside the full file */
  startSample: number;
  /** how many samples to hand to the stretcher (loop + post-roll) */
  sliceLen: number;
  /** how many of those samples make up the musical loop */
  loopSrcLen: number;
  /** samples available after the out point */
  postSamples: number;
  crossfadeSrc: number;
}

/**
 * Work out how much source audio we need before touching any DSP.
 * Kept separate so the main thread and the worker agree on the numbers.
 */
export function planLoop(
  totalSamples: number,
  sampleRate: number,
  startSec: number,
  endSec: number,
  crossfadeMs: number,
): LoopPlan {
  const maxStart = Math.max(0, totalSamples - 1);
  const startSample = clamp(Math.round(startSec * sampleRate), 0, maxStart);
  const endSample = clamp(Math.round(endSec * sampleRate), startSample + 1, totalSamples);
  const loopSrcLen = endSample - startSample;

  const maxCrossfade = Math.min(loopSrcLen - 1, Math.round((MAX_CROSSFADE_MS / 1000) * sampleRate));
  const crossfadeSrc = clamp(Math.round((crossfadeMs / 1000) * sampleRate), 0, Math.max(0, maxCrossfade));

  // We prefer real audio from *after* the out point to seam the loop. When the
  // loop ends near the end of the file there simply isn't any, and the builder
  // falls back to shortening the loop by the crossfade instead.
  const available = totalSamples - endSample;
  const postSamples = crossfadeSrc > 0 ? Math.min(crossfadeSrc + PAD, available) : 0;

  return {
    startSample,
    sliceLen: loopSrcLen + postSamples,
    loopSrcLen,
    postSamples,
    crossfadeSrc,
  };
}

export interface LoopBuild {
  channels: Channels;
  /** exact number of samples in the finished loop */
  loopLen: number;
  /** true when the loop had to be trimmed because no post-roll audio existed */
  shortened: boolean;
}

/**
 * Seam the loop.
 *
 * `sliced` is [loop ... postRoll]. After stretching, the first `cf` samples of
 * the loop are a crossfade *from the natural continuation of the phrase* into
 * the phrase start. That gives a continuous waveform across the wrap point
 * while keeping the loop exactly 4 bars long (no drift against the click).
 *
 * When there is no post-roll (loop at the end of the file) we fall back to the
 * classic trick: blend the loop's own tail into its head and shorten slightly.
 */
export function buildLoopFromSlice(
  sliced: Channels,
  loopSrcLen: number,
  speed: number,
  crossfadeSrc: number,
): LoopBuild {
  const sliceLen = sliced[0]?.length ?? 0;
  if (sliceLen === 0 || loopSrcLen <= 0) {
    return { channels: [], loopLen: 0, shortened: false };
  }

  const stretched = timeStretch(sliced, speed);
  // A very short slice comes back unstretched (the stretcher needs two frames of
  // material), so clamp to what actually exists. Without this the tail read can
  // run off the end and write NaN into the buffer.
  const targetLen = Math.max(1, Math.round(loopSrcLen / speed));
  const loopLen = Math.min(stretched[0].length, targetLen);
  const trimmed = loopLen < targetLen;
  const postOut = Math.max(0, stretched[0].length - loopLen);

  const wanted = Math.round(crossfadeSrc / speed);
  // Prefer post-roll material (keeps the loop exactly N bars). Without it, fall
  // back to blending the loop's own tail into its head, which costs `cf` samples.
  // Cap that at 0.05 % of the loop so a 4-bar loop stays 4 bars in practice.
  const exact = wanted > 0 && postOut >= wanted;
  const fallbackCap = Math.max(8, Math.round(loopLen * 0.0005));
  const cf = exact
    ? wanted
    : Math.min(Math.max(0, wanted), fallbackCap, Math.max(0, loopLen - 8));

  if (cf < 8) {
    return { channels: stretched.map((c) => c.slice(0, loopLen)), loopLen, shortened: trimmed };
  }

  const outLen = exact ? loopLen : loopLen - cf;
  const offset = exact ? loopLen : outLen;

  const channels = stretched.map((src) => {
    const dst = src.slice(0, outLen);
    const denom = Math.max(1, cf - 1);
    for (let i = 0; i < cf; i++) {
      const t = i / denom;
      // equal-power: no dip when the two halves are uncorrelated
      const head = Math.sin((Math.PI / 2) * t);
      const tail = Math.cos((Math.PI / 2) * t);
      dst[i] = src[i] * head + src[offset + i] * tail;
    }
    return dst;
  });

  return { channels, loopLen: outLen, shortened: !exact || trimmed };
}
