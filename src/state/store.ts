import { create } from 'zustand';
import { detectTempo } from '../audio/bpm.ts';
import { extractChannels, LoopPlayer } from '../audio/engine.ts';
import { planLoop } from '../audio/loop.ts';
import { renderLoop } from '../audio/loopClient.ts';
import {
  clearProject,
  listLibrary,
  loadProject,
  readLibraryItem,
  removeLibraryItem,
  saveBlob,
  saveLibraryItem,
  saveMeta,
  type LibraryEntry,
  type StoredMeta,
} from '../audio/persist.ts';
import { clamp, type Channels } from '../audio/stretch.ts';
import { encodeWav } from '../audio/wav.ts';
import { formatDurationTag } from '../lib/music.ts';

export const player = new LoopPlayer();

export interface Region {
  start: number;
  end: number;
}

export interface Store {
  fileName: string | null;
  fileBlob: Blob | null;
  channels: Channels | null;
  sampleRate: number;
  duration: number;

  sourceBpm: number;
  detectedBpm: number;
  confidence: number;
  targetBpm: number;
  beatsPerBar: number;
  gridOffset: number;

  region: Region;
  crossfadeMs: number;
  snap: boolean;

  playing: boolean;
  rendering: boolean;
  loading: boolean;
  detecting: boolean;
  shortened: boolean;
  loopDuration: number;
  error: string | null;
  notice: string | null;

  library: LibraryEntry[];
  libraryBusy: boolean;

  loadFile: (file: File, restore?: StoredMeta | null) => Promise<void>;
  refreshLibrary: () => Promise<void>;
  saveToLibrary: (name: string) => Promise<void>;
  loadLibraryItem: (id: string) => Promise<void>;
  deleteLibraryEntry: (id: string) => Promise<void>;
  retryDetection: () => void;
  setSourceBpm: (value: number) => void;
  scaleSourceBpm: (factor: number) => void;
  setTargetBpm: (value: number) => void;
  setRegion: (start: number, end: number) => void;
  setBars: (bars: number) => void;
  halve: () => void;
  double: () => void;
  nudge: (beats: number) => void;
  setBeatsPerBar: (value: number) => void;
  setCrossfade: (ms: number) => void;
  setSnap: (value: boolean) => void;
  togglePlay: () => void;
  exportWav: (seconds: number) => void;
  reset: () => void;
  hydrate: () => Promise<void>;
  dismiss: () => void;
}

const MIN_LOOP = 0.15;

const initialState = {
  fileName: null as string | null,
  fileBlob: null as Blob | null,
  channels: null as Channels | null,
  sampleRate: 0,
  duration: 0,
  sourceBpm: 0,
  detectedBpm: 0,
  confidence: 0,
  targetBpm: 120,
  beatsPerBar: 4,
  gridOffset: 0,
  region: { start: 0, end: 0 },
  crossfadeMs: 6,
  snap: true,
  playing: false,
  rendering: false,
  loading: false,
  detecting: false,
  shortened: false,
  loopDuration: 0,
  error: null as string | null,
  notice: null as string | null,
  library: [] as LibraryEntry[],
  libraryBusy: false,
};

export const useStore = create<Store>((set, get) => ({
  ...initialState,

  async loadFile(file, restore = null) {
    const token = ++loadToken;
    set({ loading: true, error: null, notice: null });
    player.stop();
    try {
      void player.unlock();
      const ctx = player.context();
      const bytes = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(bytes);
      if (token !== loadToken) return;

      const channels = extractChannels(decoded);
      const duration = decoded.duration;
      const fallbackEnd = Math.min(duration, Math.max(MIN_LOOP, 8));
      const region = restore ? fitRegion(restore.region, duration) : { start: 0, end: fallbackEnd };

      set({
        fileName: file.name,
        fileBlob: file,
        channels,
        sampleRate: decoded.sampleRate,
        duration,
        region,
        sourceBpm: restore?.sourceBpm ?? 0,
        detectedBpm: restore?.detectedBpm ?? 0,
        targetBpm: restore?.targetBpm ?? 120,
        beatsPerBar: restore?.beatsPerBar ?? 4,
        gridOffset: restore?.gridOffset ?? 0,
        crossfadeMs: restore?.crossfadeMs ?? 6,
        confidence: 0,
        loading: false,
        playing: false,
        shortened: false,
        loopDuration: 0,
      });

      scheduleRebuild(true);
      void saveBlob(file);
      if (restore) scheduleSave();
      else void runDetection(token);
    } catch (error) {
      if (token !== loadToken) return;
      set({
        loading: false,
        error:
          error instanceof Error && error.message
            ? `Could not read that file (${error.message})`
            : 'Could not read that file',
      });
    }
  },

  retryDetection() {
    void runDetection(loadToken);
  },

  setSourceBpm(value) {
    set({ sourceBpm: clamp(value, 20, 400) });
    scheduleRebuild();
    scheduleSave();
  },

  scaleSourceBpm(factor) {
    const bpm = get().sourceBpm;
    if (bpm <= 0) return;
    set({ sourceBpm: clamp(bpm * factor, 20, 400) });
    scheduleRebuild(true);
    scheduleSave();
  },

  setTargetBpm(value) {
    set({ targetBpm: clamp(value, 20, 300) });
    scheduleRebuild();
    scheduleSave();
  },

  setRegion(start, end) {
    const duration = get().duration;
    if (duration <= 0) return;
    const minSpan = Math.min(MIN_LOOP, duration);
    const a = clamp(start, 0, Math.max(0, duration - minSpan));
    const b = clamp(end, Math.min(a + minSpan, duration), duration);
    set({ region: { start: a, end: b } });
    scheduleRebuild();
    scheduleSave();
  },

  setBars(bars) {
    const { sourceBpm, beatsPerBar, duration, region } = get();
    if (sourceBpm <= 0 || duration <= 0) return;
    const span = Math.min(duration, (bars * beatsPerBar * 60) / sourceBpm);
    const start = clamp(region.start, 0, Math.max(0, duration - span));
    set({ region: { start, end: start + span } });
    scheduleRebuild(true);
    scheduleSave();
  },

  halve() {
    const { region } = get();
    const span = (region.end - region.start) / 2;
    if (span < MIN_LOOP) return;
    set({ region: { start: region.start, end: region.start + span } });
    scheduleRebuild(true);
    scheduleSave();
  },

  double() {
    const { region, duration } = get();
    const span = Math.min((region.end - region.start) * 2, duration - region.start);
    if (span < MIN_LOOP) return;
    set({ region: { start: region.start, end: region.start + span } });
    scheduleRebuild(true);
    scheduleSave();
  },

  nudge(beats) {
    const { region, sourceBpm, duration } = get();
    const span = region.end - region.start;
    const step = sourceBpm > 0 ? (60 / sourceBpm) * beats : 0.05;
    const start = clamp(region.start + step, 0, Math.max(0, duration - span));
    set({ region: { start, end: start + span } });
    scheduleRebuild();
    scheduleSave();
  },

  setBeatsPerBar(value) {
    set({ beatsPerBar: clamp(Math.round(value), 2, 16) });
    scheduleSave();
  },

  setCrossfade(ms) {
    set({ crossfadeMs: clamp(Math.round(ms), 0, 40) });
    scheduleRebuild();
    scheduleSave();
  },

  setSnap(value) {
    set({ snap: value });
  },

  togglePlay() {
    if (!player.getBuffer()) return;
    // Trust the engine as well as the flag: if a source outlived a pause, the
    // first tap must silence it instead of layering another loop on top.
    if (get().playing || player.hasSound) {
      player.stop();
      set({ playing: false });
    } else {
      player.play();
      set({ playing: true });
    }
  },

  exportWav(seconds) {
    const buffer = player.getBuffer();
    if (!buffer) return;
    const sampleRate = buffer.sampleRate;
    const loopLen = Math.max(1, buffer.length);
    const frames = Math.max(1, Math.round(clamp(seconds, 0.5, 600) * sampleRate));
    // A cut that lands mid-loop gets a 20 ms fade; a whole-loop export stays
    // sample-perfect so it still loops in a DAW.
    const remainder = frames % loopLen;
    const fadeOutFrames = remainder === 0 ? 0 : Math.min(Math.round(0.02 * sampleRate), remainder);
    const blob = encodeWav(extractChannels(buffer), sampleRate, { frames, fadeOutFrames });

    const state = get();
    const base = (state.fileName ?? 'loop').replace(/\.[^.]+$/, '');
    const bpm = state.sourceBpm > 0 ? `-${Math.round(state.targetBpm)}bpm` : '';
    const bars =
      state.sourceBpm > 0
        ? `-${trimNumber(((state.region.end - state.region.start) * state.sourceBpm) / 60 / state.beatsPerBar)}bar`
        : '';
    const length = `-${formatDurationTag(frames / sampleRate)}`;
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${base}${bars}${bpm}${length}-loop.wav`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 15000);
    flash('WAV exported');
  },

  reset() {
    player.stop();
    set({ ...initialState, region: { start: 0, end: 0 } });
    void clearProject();
  },

  async refreshLibrary() {
    set({ library: await listLibrary() });
  },

  async saveToLibrary(name) {
    const state = get();
    if (!state.fileBlob || !state.channels || state.libraryBusy) return;
    set({ libraryBusy: true });

    const bars =
      state.sourceBpm > 0
        ? ((state.region.end - state.region.start) * state.sourceBpm) / 60 / state.beatsPerBar
        : 0;

    const entry: LibraryEntry = {
      id: newId(),
      name:
        (name ?? '').trim() ||
        (state.fileName ?? 'loop').replace(/\.[^.]+$/, '') ||
        'loop',
      savedAt: Date.now(),
      bars,
      sourceBpm: state.sourceBpm,
      targetBpm: state.targetBpm,
      loopDuration: state.loopDuration,
      region: state.region,
      peaks: player.getBuffer() ? loopPeaks(player.getBuffer() as AudioBuffer) : [],
    };

    const ok = await saveLibraryItem(entry, metaFrom(state), state.fileBlob);
    const library = await listLibrary();
    set({ libraryBusy: false, library });
    flash(ok ? 'Saved to library' : 'Not enough storage for that loop');
  },

  async loadLibraryItem(id) {
    const item = await readLibraryItem(id);
    if (!item) {
      set({ library: await listLibrary() });
      flash('That loop could not be opened');
      return;
    }
    const file = new File([item.blob], item.meta.fileName, {
      type: item.blob.type || 'audio/mpeg',
    });
    await get().loadFile(file, item.meta);
  },

  async deleteLibraryEntry(id) {
    await removeLibraryItem(id);
    set({ library: await listLibrary() });
  },

  async hydrate() {
    if (hydrated) return;
    hydrated = true;
    const saved = await loadProject();    if (!saved) return;
    const blob = saved.blob;
    const file = new File([blob], saved.fileName, { type: blob.type || 'audio/mpeg' });
    await useStore.getState().loadFile(file, saved);
  },

  dismiss() {
    set({ error: null, notice: null });
  },
}));

/* ------------------------------------------------------------------ */

let rebuildTimer: ReturnType<typeof setTimeout> | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
let renderToken = 0;
let loadToken = 0;
let hydrated = false;

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}

/** 56 normalised peaks from the rendered loop, for the library thumbnail. */
function loopPeaks(buffer: AudioBuffer, buckets = 56): number[] {
  const data = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(data.length / buckets));
  const out: number[] = [];
  for (let i = 0; i < buckets; i++) {
    let peak = 0;
    const from = i * step;
    const to = Math.min(data.length, from + step);
    for (let j = from; j < to; j++) {
      const value = Math.abs(data[j]);
      if (value > peak) peak = value;
    }
    out.push(peak);
  }
  const max = Math.max(...out, 1e-6);
  return out.map((value) => Math.round((value / max) * 100) / 100);
}

function newId(): string {  // crypto.randomUUID is missing on plain-http LAN origins, which is exactly how
  // you test this on a phone, so fall back instead of throwing.
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `l-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function metaFrom(state: Store): StoredMeta {
  return {
    fileName: state.fileName ?? 'audio',
    sourceBpm: state.sourceBpm,
    detectedBpm: state.detectedBpm,
    targetBpm: state.targetBpm,
    beatsPerBar: state.beatsPerBar,
    gridOffset: state.gridOffset,
    crossfadeMs: state.crossfadeMs,
    region: state.region,
    savedAt: Date.now(),
  };
}

let noticeTimer: ReturnType<typeof setTimeout> | undefined;

function flash(message: string): void {
  useStore.setState({ notice: message });
  if (noticeTimer) clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => {
    if (useStore.getState().notice === message) useStore.setState({ notice: null });
  }, 2600);
}

function trimNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function fitRegion(region: Region, duration: number): Region {
  const minSpan = Math.min(MIN_LOOP, duration);
  const start = clamp(region.start, 0, Math.max(0, duration - minSpan));
  const end = clamp(region.end, Math.min(start + minSpan, duration), duration);
  return { start, end };
}

async function runDetection(token: number): Promise<void> {
  const state = useStore.getState();
  if (!state.channels || state.duration <= 0) return;
  useStore.setState({ detecting: true });
  await nextFrame();
  if (token !== loadToken) return;

  const current = useStore.getState();
  if (!current.channels) return;
  const from = current.duration > 90 ? Math.min(current.duration * 0.2, 45) : 0;
  const result = detectTempo(current.channels, current.sampleRate, from, 60);
  if (token !== loadToken) return;

  if (result.bpm <= 0) {
    useStore.setState({ detecting: false, sourceBpm: 0, detectedBpm: 0, confidence: 0 });
    scheduleRebuild(true);
    scheduleSave();
    return;
  }

  const beat = 60 / result.bpm;
  const bars = 4;
  const span = Math.min(current.duration, bars * current.beatsPerBar * beat);
  const start = clamp(result.offset, 0, Math.max(0, current.duration - span));

  useStore.setState({
    detecting: false,
    sourceBpm: result.bpm,
    detectedBpm: result.bpm,
    targetBpm: result.bpm,
    confidence: result.confidence,
    gridOffset: result.offset,
    region: { start, end: start + span },
  });
  scheduleRebuild(true);
  scheduleSave();
}

function scheduleRebuild(immediate = false): void {
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => {
    void rebuild();
  }, immediate ? 0 : 220);
}

async function rebuild(): Promise<void> {
  const state = useStore.getState();
  if (!state.channels || !state.sampleRate) return;
  const span = state.region.end - state.region.start;
  if (span < MIN_LOOP) return;

  const speed = state.sourceBpm > 0 ? clamp(state.targetBpm / state.sourceBpm, 0.35, 3) : 1;
  const plan = planLoop(
    state.channels[0].length,
    state.sampleRate,
    state.region.start,
    state.region.end,
    state.crossfadeMs,
  );
  if (plan.loopSrcLen < 64) return;

  const token = ++renderToken;
  useStore.setState({ rendering: true });

  // throw-away copies: they get transferred to the worker
  const slice = state.channels.map((channel) =>
    channel.slice(plan.startSample, plan.startSample + plan.sliceLen),
  );

  try {
    const built = await renderLoop(slice, plan.loopSrcLen, speed, plan.crossfadeSrc);
    if (token !== renderToken) return;
    if (!built.channels.length) throw new Error('empty render');

    const buffer = player.toAudioBuffer(built.channels, state.sampleRate);
    player.setBuffer(buffer, player.isPlaying);
    useStore.setState({
      rendering: false,
      loopDuration: buffer.duration,
      shortened: built.shortened,
      error: null,
    });
  } catch (error) {
    if (token !== renderToken) return;
    useStore.setState({
      rendering: false,
      error: error instanceof Error ? error.message : 'Could not build the loop',
    });
  }
}

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const state = useStore.getState();
    if (!state.fileBlob) return;
    void saveMeta(metaFrom(state));
  }, 900);
}

/**
 * Last line of defence: when the UI is paused, nothing may be sounding. Mobile
 * audio interruptions can leave a scheduled source alive after `stop()`, and a
 * reload used to be the only cure. The 300 ms grace period keeps this from
 * cutting a normal 20 ms fade short.
 */
let pausedSince: number | null = null;

useStore.subscribe((state, previous) => {
  if (previous.playing && !state.playing) pausedSince = Date.now();
  else if (!previous.playing && state.playing) pausedSince = null;
});

if (typeof window !== 'undefined') {
  window.setInterval(() => {
    if (useStore.getState().playing) return;
    if (pausedSince === null) return;
    if (Date.now() - pausedSince < 300) return;
    if (player.hasSound) player.hardStop();
  }, 400);
}
