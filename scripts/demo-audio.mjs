import { writeFileSync } from 'node:fs';

/** 16 s, 120 BPM stereo demo: kick, snare, hats and a moving pad. */
export function makeDemoWav(path, seconds = 16) {
  const sr = 44100;
  const frames = sr * seconds;
  const beat = 0.5;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);

  for (let i = 0; i < frames; i++) {
    const t = i / sr;
    const inBeat = t % beat;
    let v = 0;

    if (inBeat < 0.12) {
      const env = Math.exp(-inBeat * 38);
      v += Math.sin(2 * Math.PI * (58 - inBeat * 90) * inBeat) * env * 0.8;
    }
    const beatIndex = Math.floor(t / beat) % 4;
    if ((beatIndex === 1 || beatIndex === 3) && inBeat < 0.1) {
      const env = Math.exp(-inBeat * 55);
      v += (Math.random() * 2 - 1) * env * 0.35;
      v += Math.sin(2 * Math.PI * 190 * inBeat) * env * 0.25;
    }
    if (inBeat > 0.24 && inBeat < 0.3) {
      const env = Math.exp(-(inBeat - 0.24) * 90);
      v += (Math.random() * 2 - 1) * env * 0.14;
    }
    const bar = Math.floor(t / (beat * 4));
    const root = [110, 130.81, 98, 146.83][bar % 4];
    const swell = 0.06 * (0.55 + 0.45 * Math.sin(2 * Math.PI * t * 0.25));
    v += Math.sin(2 * Math.PI * root * t) * swell;
    v += Math.sin(2 * Math.PI * root * 1.5 * t) * swell * 0.7;
    v += Math.sin(2 * Math.PI * root * 2 * t) * swell * 0.45;

    v = Math.tanh(v * 1.1);
    left[i] = v * 0.85;
    right[i] = v * 0.85 * (0.9 + 0.1 * Math.sin(2 * Math.PI * t * 0.5));
  }

  const data = Buffer.alloc(frames * 4);
  for (let i = 0; i < frames; i++) {
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(left[i] * 32767))), i * 4);
    data.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(right[i] * 32767))), i * 4 + 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(2, 22);
  header.writeUInt32LE(sr, 24);
  header.writeUInt32LE(sr * 4, 28);
  header.writeUInt16LE(4, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([header, data]));
}
