import { buildLoopFromSlice, type LoopBuild } from './loop.ts';

interface Pending {
  resolve: (value: LoopBuild) => void;
  reject: (reason: unknown) => void;
}

let worker: Worker | null = null;
let broken = false;
let nextId = 1;
const pending = new Map<number, Pending>();

function failAll(reason: unknown): void {
  for (const entry of pending.values()) entry.reject(reason);
  pending.clear();
}

function ensureWorker(): Worker | null {
  if (broken) return null;
  if (worker) return worker;
  try {
    const instance = new Worker(new URL('./render.worker.ts', import.meta.url), { type: 'module' });
    instance.onmessage = (event: MessageEvent<{ id: number; ok: boolean; result?: LoopBuild; error?: string }>) => {
      const { id, ok, result, error } = event.data;
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      if (ok && result) entry.resolve(result);
      else entry.reject(new Error(error ?? 'render failed'));
    };
    instance.onerror = (event) => {
      broken = true;
      worker = null;
      failAll(event);
    };
    worker = instance;
    return instance;
  } catch {
    broken = true;
    return null;
  }
}

/**
 * Stretch + seam a loop off the main thread.
 *
 * The arrays are transferred, so the caller must hand over throw-away slices.
 */
export function renderLoop(
  channels: Float32Array[],
  loopSrcLen: number,
  speed: number,
  crossfadeSrc: number,
): Promise<LoopBuild> {
  const instance = ensureWorker();
  if (!instance) {
    return new Promise((resolve, reject) => {
      // give the browser one frame to paint the "rendering" state first
      setTimeout(() => {
        try {
          resolve(buildLoopFromSlice(channels, loopSrcLen, speed, crossfadeSrc));
        } catch (error) {
          reject(error);
        }
      }, 0);
    });
  }

  return new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    const transfer = channels.map((channel) => channel.buffer) as Transferable[];
    instance.postMessage({ id, channels, loopSrcLen, speed, crossfadeSrc }, transfer);
  });
}
