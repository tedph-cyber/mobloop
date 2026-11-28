/**
 * WSOLA time-scale modification.
 *
 * Changes duration without changing pitch. This is what makes "play this
 * phrase at 120 BPM instead of 96" work without chipmunking the vocal.
 *
 * The trick: overlap-add short Hann frames, but slide each new frame a few
 * milliseconds to the position that best correlates with the natural
 * continuation of the previous one. That keeps transients aligned instead of
 * smearing them, which is what plain resampling / naive OLA does.
 */

export type Channels = Float32Array[];

const FRAME = 2048; // analysis+synthesis window, ~46 ms at 44.1 kHz
const HOP = FRAME >> 1; // 50 % overlap -> Hann windows sum to exactly 1
const TEMPLATE = 512; // correlation template length
const MAX_SHIFT = 320; // how far to hunt for a better-aligned frame
const COARSE = 8; // coarse search step, then refine

/** Periodic Hann window. */
function hann(size: number): Float32Array {
  const w = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  }
  return w;
}

const WINDOW = hann(FRAME);

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * @param input  per-channel sample data, all channels the same length
 * @param speed  1 = unchanged, 1.25 = 25 % faster (output is shorter)
 */
export function timeStretch(input: Channels, speed: number): Channels {
  if (input.length === 0) return [];
  const inLen = input[0].length;
  const rate = clamp(speed, 0.35, 3);
  if (Math.abs(rate - 1) < 0.002 || inLen < FRAME * 2) {
    return input.map((c) => c.slice());
  }

  const outLen = Math.max(1, Math.round(inLen / rate));
  // Output advances HOP per frame, so the input must advance `rate` times as
  // far for the whole slice to be consumed exactly once.
  const analysisHop = HOP * rate;

  // A mono guide signal drives the alignment search; both channels then reuse
  // the same offsets so stereo imaging never collapses.
  const mono = new Float32Array(inLen);
  const inv = 1 / input.length;
  for (const channel of input) {
    for (let i = 0; i < inLen; i++) mono[i] += channel[i] * inv;
  }

  const out = input.map(() => new Float32Array(outLen + FRAME));
  const weight = new Float32Array(outLen + FRAME);

  const at = (i: number): number => (i >= 0 && i < inLen ? mono[i] : 0);

  let previous = 0;
  let outPos = 0;
  let frameIndex = 0;

  while (outPos < outLen) {
    const ideal = Math.round(frameIndex * analysisHop);

    // Where the previous frame naturally continues to.
    const templateStart = previous + HOP;
    let templateEnergy = 0;
    for (let i = 0; i < TEMPLATE; i++) {
      const v = at(templateStart + i);
      templateEnergy += v * v;
    }

    let bestShift = 0;
    if (templateEnergy > 1e-6) {
      let bestScore = -Infinity;
      const score = (shift: number): number => {
        const base = ideal + shift;
        let dot = 0;
        let energy = 0;
        for (let i = 0; i < TEMPLATE; i++) {
          const candidate = at(base + i);
          const template = at(templateStart + i);
          dot += candidate * template;
          energy += candidate * candidate;
        }
        return dot / Math.sqrt(energy * templateEnergy + 1e-9);
      };

      for (let s = -MAX_SHIFT; s <= MAX_SHIFT; s += COARSE) {
        const value = score(s);
        if (value > bestScore) {
          bestScore = value;
          bestShift = s;
        }
      }
      // refine around the coarse winner, sample by sample
      const centre = bestShift;
      for (let s = centre - COARSE + 1; s < centre + COARSE; s++) {
        if (s === centre || s < -MAX_SHIFT || s > MAX_SHIFT) continue;
        const value = score(s);
        if (value > bestScore) {
          bestScore = value;
          bestShift = s;
        }
      }
    }

    const chosen = clamp(ideal + bestShift, 0, Math.max(0, inLen - 1));

    for (let c = 0; c < out.length; c++) {
      const src = input[c];
      const dst = out[c];
      for (let i = 0; i < FRAME; i++) {
        const idx = chosen + i;
        if (idx >= inLen) break;
        dst[outPos + i] += WINDOW[i] * src[idx];
      }
    }
    for (let i = 0; i < FRAME; i++) {
      const idx = outPos + i;
      if (idx >= weight.length) break;
      // mirror the data loop exactly: never bank weight for samples that were
      // never written, or the tail of the slice gets divided back down to zero
      if (chosen + i >= inLen) break;
      weight[idx] += WINDOW[i];
    }

    previous = chosen;
    outPos += HOP;
    frameIndex++;
  }

  return out.map((dst) => {
    for (let i = 0; i < outLen; i++) {
      const w = weight[i];
      // Interior overlap sums to 1; the head/tail only have one window covering
      // them, so divide by what actually landed there. Otherwise the downbeat
      // would fade in over the first ~10 ms.
      if (w > 1e-4) dst[i] /= w;
    }
    return dst.slice(0, outLen);
  });
}
