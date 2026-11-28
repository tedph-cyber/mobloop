import type { Channels } from './stretch.ts';

export interface WavOptions {
  /** total frames to write; defaults to the source length */
  frames?: number;
  /** linear fade applied over the final N frames, so a cut never clicks */
  fadeOutFrames?: number;
}

function ascii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

/**
 * 16-bit PCM WAV.
 *
 * The source is a seamless loop, so writing `frames` longer than it simply
 * repeats it. When the requested length stops mid-loop the last few frames are
 * faded out (the caller decides how many), which keeps the file from ending on
 * a click while leaving a whole-loop export perfectly seamless.
 */
export function encodeWav(channels: Channels, sampleRate: number, options: WavOptions = {}): Blob {
  const channelCount = Math.max(1, channels.length);
  const srcLen = channels[0]?.length ?? 0;
  const frames = Math.max(1, Math.round(options.frames ?? srcLen));
  const fade = Math.max(0, Math.min(Math.round(options.fadeOutFrames ?? 0), frames));
  const dataBytes = frames * channelCount * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  ascii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  ascii(view, 8, 'WAVE');
  ascii(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channelCount, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channelCount * 2, true);
  view.setUint16(32, channelCount * 2, true);
  view.setUint16(34, 16, true);
  ascii(view, 36, 'data');
  view.setUint32(40, dataBytes, true);

  const fadeStart = frames - fade;
  let offset = 44;
  for (let frame = 0; frame < frames; frame++) {
    const i = srcLen > 0 ? frame % srcLen : 0;
    const gain = fade > 0 && frame >= fadeStart ? (frames - frame) / fade : 1;
    for (let c = 0; c < channelCount; c++) {
      const sample = (channels[c]?.[i] ?? 0) * gain;
      const clamped = sample < -1 ? -1 : sample > 1 ? 1 : sample;
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
