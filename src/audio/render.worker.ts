/// <reference lib="webworker" />
import { buildLoopFromSlice } from './loop.ts';

interface RenderRequest {
  id: number;
  channels: Float32Array[];
  loopSrcLen: number;
  speed: number;
  crossfadeSrc: number;
}

const scope = self as unknown as DedicatedWorkerGlobalScope;

scope.onmessage = (event: MessageEvent<RenderRequest>) => {
  const { id, channels, loopSrcLen, speed, crossfadeSrc } = event.data;
  try {
    const result = buildLoopFromSlice(channels, loopSrcLen, speed, crossfadeSrc);
    const transfer = result.channels.map((channel) => channel.buffer) as Transferable[];
    scope.postMessage({ id, ok: true, result }, transfer);
  } catch (error) {
    scope.postMessage({ id, ok: false, error: String(error) });
  }
};
