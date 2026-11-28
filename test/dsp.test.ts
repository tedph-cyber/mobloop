import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectTempo } from '../src/audio/bpm.ts';
import { buildLoopFromSlice, planLoop } from '../src/audio/loop.ts';
import { timeStretch } from '../src/audio/stretch.ts';
import { encodeWav } from '../src/audio/wav.ts';

const SR = 44100;

function tone(seconds: number, freq = 220, amp = 0.5): Float32Array {
  const out = new Float32Array(Math.round(SR * seconds));
  for (let i = 0; i < out.length; i++) out[i] = Math.sin((2 * Math.PI * freq * i) / SR) * amp;
  return out;
}

/** Drums-ish pulse: decaying low sine with a click on the attack. */
function clickTrack(bpm: number, seconds: number): Float32Array {
  const out = new Float32Array(Math.round(SR * seconds));
  const beat = 60 / bpm;
  for (let i = 0; i < out.length; i++) {
    const phase = (i / SR) % beat;
    if (phase < 0.09) {
      const env = Math.exp(-phase * 42);
      out[i] = Math.sin(2 * Math.PI * 72 * phase) * env * 0.7 + (phase < 0.006 ? 0.35 : 0);
    }
  }
  return out;
}

function rms(data: Float32Array, from: number, to: number): number {
  let sum = 0;
  const end = Math.min(data.length, to);
  for (let i = from; i < end; i++) sum += data[i] * data[i];
  return Math.sqrt(sum / Math.max(1, end - from));
}

/** Period of the strongest pulse, in seconds, from an onset envelope. */
function pulsePeriod(signal: Float32Array): number {
  const hop = 256;
  const frames = Math.floor(signal.length / hop);
  const env = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = 0; i < hop; i++) {
      const v = signal[f * hop + i];
      sum += v * v;
    }
    env[f] = Math.sqrt(sum / hop);
  }
  const onset = new Float32Array(frames);
  for (let f = 1; f < frames; f++) onset[f] = Math.max(0, env[f] - env[f - 1]);

  const hopSec = hop / SR;
  const minLag = Math.max(2, Math.floor(0.15 / hopSec));
  const maxLag = Math.ceil(2.5 / hopSec);
  const scores: number[] = [];
  for (let lag = minLag; lag <= maxLag && lag < frames; lag++) {
    let dot = 0;
    let ea = 0;
    let eb = 0;
    for (let i = 0; i + lag < frames; i++) {
      dot += onset[i] * onset[i + lag];
      ea += onset[i] * onset[i];
      eb += onset[i + lag] * onset[i + lag];
    }
    scores.push(dot / Math.sqrt(ea * eb + 1e-12));
  }
  const max = Math.max(...scores);
  for (let k = 0; k < scores.length; k++) {
    if (scores[k] >= max * 0.85) return (minLag + k) * hopSec;
  }
  return 0;
}

test('timeStretch returns the exact expected length', () => {
  const input = [tone(4)];
  for (const speed of [0.8, 1, 1.25, 1.5]) {
    const out = timeStretch(input, speed);
    const expected = Math.round(input[0].length / speed);
    assert.ok(
      Math.abs(out[0].length - expected) <= 1,
      `speed ${speed}: got ${out[0].length}, expected ${expected}`,
    );
    assert.ok(out[0].every((v) => Number.isFinite(v)), 'no NaN/Infinity');
  }
});

test('timeStretch actually changes the pulse spacing', () => {
  const source = clickTrack(120, 8);
  assert.ok(Math.abs(pulsePeriod(source) - 0.5) < 0.03, 'source is 0.5 s');

  const fast = timeStretch([source], 1.25)[0];
  const slow = timeStretch([source], 0.8)[0];

  assert.ok(Math.abs(pulsePeriod(fast) - 0.4) < 0.03, '1.25x -> 0.4 s pulses');
  assert.ok(Math.abs(pulsePeriod(slow) - 0.625) < 0.03, '0.8x -> 0.625 s pulses');
});

test('timeStretch does not fade in the head', () => {
  const source = tone(2, 220, 0.5);
  const out = timeStretch([source], 1.3)[0];
  const head = rms(out, 0, 512);
  const middle = rms(out, out.length >> 1, (out.length >> 1) + 512);
  assert.ok(head > middle * 0.8, `head ${head.toFixed(3)} vs middle ${middle.toFixed(3)}`);
});

test('buildLoop keeps the exact bar length and a continuous seam', () => {
  const source = [tone(3, 220)];
  const plan = planLoop(source[0].length, SR, 1, 2.5, 6);
  const slice = [source[0].slice(plan.startSample, plan.startSample + plan.sliceLen)];
  const built = buildLoopFromSlice(slice, plan.loopSrcLen, 1, plan.crossfadeSrc);

  assert.equal(built.loopLen, Math.round(1.5 * SR));
  assert.equal(built.channels[0].length, built.loopLen);
  assert.equal(built.shortened, false);

  const channel = built.channels[0];
  const seam = Math.abs(channel[channel.length - 1] - channel[0]);
  assert.ok(seam < 0.06, `seam jump ${seam.toFixed(4)} should be inaudible`);

  // the crossfade must not fade in the downbeat
  assert.ok(rms(channel, 0, 256) > 0.2, 'start is full level');
});

test('buildLoop trims when the loop ends at the end of the file', () => {
  const source = [tone(3, 220)];
  const plan = planLoop(source[0].length, SR, 1, 3, 6);
  assert.equal(plan.postSamples, 0);

  const slice = [source[0].slice(plan.startSample, plan.startSample + plan.sliceLen)];
  const built = buildLoopFromSlice(slice, plan.loopSrcLen, 1, plan.crossfadeSrc);

  assert.equal(built.shortened, true);
  assert.ok(built.loopLen < Math.round(2 * SR), 'trimmed by the crossfade');
  assert.ok(
    Math.abs(built.loopLen - Math.round(2 * SR)) < Math.round(2 * SR) * 0.001,
    'the trim is under 0.1%, so it still counts as 2 bars',
  );

  const channel = built.channels[0];
  const seam = Math.abs(channel[channel.length - 1] - channel[0]);
  assert.ok(seam < 0.06, `seam jump ${seam.toFixed(4)}`);
});

test('a tiny loop at the end of the file never produces NaN', () => {
  const source = [tone(0.5, 220)];
  // 80 ms ending exactly at EOF: below the stretcher's two-frame minimum and
  // with zero post-roll, which is the only way the length clamp can trigger.
  const plan = planLoop(source[0].length, SR, 0.42, 0.5, 20);
  assert.equal(plan.postSamples, 0, 'this test needs a loop that ends at EOF');
  const slice = [source[0].slice(plan.startSample, plan.startSample + plan.sliceLen)];

  for (const speed of [0.5, 1, 2]) {
    const built = buildLoopFromSlice(slice, plan.loopSrcLen, speed, plan.crossfadeSrc);
    assert.ok(built.loopLen > 0, `speed ${speed} produced an empty loop`);
    assert.equal(built.channels[0].length, built.loopLen, 'reported length matches data');
    assert.ok(
      built.channels[0].every((v) => Number.isFinite(v)),
      `speed ${speed} produced NaN`,
    );
    if (speed < 1) {
      assert.equal(built.shortened, true, 'a clamped (short) loop must be reported as shortened');
    }
  }

  // crossfade off takes the early-return branch, which is where the honest flag
  // actually matters (the regular branch already reports `!exact`)
  const noSeam = buildLoopFromSlice(slice, plan.loopSrcLen, 0.5, 0);
  assert.equal(noSeam.shortened, true, 'off-crossfade clamp must still be reported');
  assert.equal(noSeam.channels[0].length, noSeam.loopLen);
  assert.ok(noSeam.channels[0].every((v) => Number.isFinite(v)));
});

test('detectTempo finds the pulse', () => {
  for (const bpm of [96, 120, 128]) {
    const estimate = detectTempo([clickTrack(bpm, 20)], SR);
    assert.ok(
      Math.abs(estimate.bpm - bpm) < 2.5,
      `expected ~${bpm}, got ${estimate.bpm.toFixed(1)}`,
    );
    assert.ok(estimate.confidence > 0.1, 'some confidence');
  }
});

test('detectTempo gives up on silence', () => {
  const estimate = detectTempo([new Float32Array(SR * 5)], SR);
  assert.equal(estimate.bpm, 0);
});

test('encodeWav writes a valid 16-bit header', async () => {
  const blob = encodeWav([new Float32Array(100)], 44100, { frames: 200 });
  const view = new DataView(await blob.arrayBuffer());

  const ascii = (at: number, length: number) =>
    Array.from({ length }, (_, i) => String.fromCharCode(view.getUint8(at + i))).join('');

  assert.equal(ascii(0, 4), 'RIFF');
  assert.equal(ascii(8, 4), 'WAVE');
  assert.equal(ascii(36, 4), 'data');
  assert.equal(view.getUint16(22, true), 1, 'mono');
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint32(40, true), 200 * 2, 'requested frame count');
});

test('encodeWav fills a duration and fades only the cut', async () => {
  const source = new Float32Array(400).fill(0.5);
  const blob = encodeWav([source], 8000, { frames: 600, fadeOutFrames: 80 });
  const view = new DataView(await blob.arrayBuffer());

  assert.equal(view.getUint32(40, true), 600 * 2, 'length follows the request, not the loop');

  const at = (i: number) => view.getInt16(44 + i * 2, true) / 32767;
  assert.ok(at(0) > 0.49, 'full level at the start');
  assert.ok(at(500) > 0.49, 'still full just before the fade');
  assert.ok(at(560) < at(520), 'ramps down');
  assert.ok(Math.abs(at(599)) < 0.02, 'silent at the very end');
});

test('a whole-loop export needs no fade', async () => {
  const source = new Float32Array(400).fill(0.5);
  const blob = encodeWav([source], 8000, { frames: 800, fadeOutFrames: 0 });
  const view = new DataView(await blob.arrayBuffer());
  const last = view.getInt16(44 + 799 * 2, true) / 32767;
  assert.ok(last > 0.49, 'the loop seam stays intact');
});
