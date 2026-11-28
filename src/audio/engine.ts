import type { Channels } from './stretch.ts';

export function extractChannels(buffer: AudioBuffer): Channels {
  const channels: Channels = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    channels.push(buffer.getChannelData(c));
  }
  return channels;
}

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/**
 * The transport.
 *
 * Every source ever started is tracked in `voices` until it actually ends, so
 * `stop()` can silence all of them — not just the one we think is current. That
 * matters on mobile: after an audio interruption the context can come back with
 * a source still scheduled, and a transport that only remembers one node leaves
 * it playing under a paused UI until the page is reloaded.
 */
export class LoopPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private voice: Voice | null = null;
  private voices = new Set<Voice>();
  private buffer: AudioBuffer | null = null;
  private startedAt = 0;
  private volume = 0.9;

  context(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.master.gain.value = this.volume;
      this.master.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  get sampleRate(): number {
    return this.context().sampleRate;
  }

  get isPlaying(): boolean {
    return this.voice !== null;
  }

  /** Any source still alive, including one that outlived its voice slot. */
  get hasSound(): boolean {
    return this.voices.size > 0;
  }

  get duration(): number {
    return this.buffer?.duration ?? 0;
  }

  getBuffer(): AudioBuffer | null {
    return this.buffer;
  }

  async unlock(): Promise<void> {
    const ctx = this.context();
    if (ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        /* iOS refuses until the next real gesture */
      }
    }
  }

  toAudioBuffer(channels: Channels, sampleRate: number): AudioBuffer {
    const ctx = this.context();
    const length = Math.max(1, channels[0]?.length ?? 1);
    const buffer = ctx.createBuffer(Math.max(1, channels.length), length, sampleRate);
    for (let c = 0; c < channels.length; c++) {
      buffer.getChannelData(c).set(channels[c]);
    }
    return buffer;
  }

  setBuffer(buffer: AudioBuffer, restart: boolean): void {
    this.buffer = buffer;
    if (restart && this.voice) this.play();
  }

  play(): void {
    const buffer = this.buffer;
    if (!buffer || buffer.length === 0) return;
    const ctx = this.context();
    void this.unlock();

    // crossfade anything still sounding, so a rebuild never clicks
    this.fadeOutAll(0.012);

    const now = ctx.currentTime;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1, now + 0.008);
    gain.connect(this.master as GainNode);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = 0;
    source.loopEnd = buffer.duration;
    source.connect(gain);
    source.start(now);

    const voice: Voice = { source, gain };
    this.voices.add(voice);
    this.voice = voice;
    this.startedAt = now;

    source.onended = () => {
      this.voices.delete(voice);
      try {
        gain.disconnect();
      } catch {
        /* already gone */
      }
      if (this.voice === voice) this.voice = null;
    };
  }

  /** Graceful pause: 20 ms fade, then every source is stopped. */
  stop(): void {
    this.voice = null;
    this.fadeOutAll(0.02);
  }

  /** Immediate silence. Used as a safety net, never for normal UI actions. */
  hardStop(): void {
    this.voice = null;
    for (const voice of this.voices) {
      try {
        voice.source.stop();
      } catch {
        /* already stopped */
      }
      try {
        voice.gain.disconnect();
      } catch {
        /* already gone */
      }
    }
    this.voices.clear();
  }

  toggle(): void {
    if (this.voice) this.stop();
    else this.play();
  }

  /** Seconds into the current loop iteration. */
  position(): number {
    const duration = this.buffer?.duration ?? 0;
    if (!this.ctx || !this.voice || duration <= 0) return 0;
    const elapsed = this.ctx.currentTime - this.startedAt;
    return ((elapsed % duration) + duration) % duration;
  }

  setVolume(value: number): void {
    this.volume = Math.max(0, Math.min(1, value));
    if (this.master) this.master.gain.value = this.volume;
  }

  private fadeOutAll(fadeSec: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    for (const voice of this.voices) {
      try {
        const gain = voice.gain.gain;
        gain.cancelScheduledValues(now);
        gain.setValueAtTime(gain.value, now);
        gain.linearRampToValueAtTime(0, now + fadeSec);
      } catch {
        /* ignore */
      }
      try {
        voice.source.stop(now + fadeSec + 0.005);
      } catch {
        /* already stopped */
      }
    }
  }
}
