import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { clamp } from '../audio/stretch.ts';
import { formatBars, snapToGrid } from '../lib/music.ts';
import { player, useStore, type Region } from '../state/store.ts';

const RULER_H = 26;
const BAR_STEP = 4;
const MINT = '#00e599';
const MUTED_WAVE = '#3b4a41';
const MUTED_TEXT = '#849589';

function computePeaks(
  channels: Float32Array[],
  startSample: number,
  endSample: number,
  columns: number,
): Float32Array {
  const out = new Float32Array(columns * 2);
  const span = Math.max(1, endSample - startSample);
  const per = span / columns;
  const stride = Math.max(1, Math.floor(per / 30));
  const count = Math.max(1, channels.length);
  for (let x = 0; x < columns; x++) {
    const from = Math.floor(startSample + x * per);
    const to = Math.min(endSample, Math.ceil(startSample + (x + 1) * per));
    let min = 0;
    let max = 0;
    for (let i = from; i < to; i += stride) {
      let v = 0;
      for (let c = 0; c < channels.length; c++) v += channels[c][i];
      v /= count;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    out[x * 2] = min;
    out[x * 2 + 1] = max;
  }
  return out;
}

type Gesture = { kind: 'in' | 'out' | 'move' | 'new'; anchor: number; base: Region };
type Pinch = { distance: number; span: number; anchor: number; filePos: number };

export function Waveform() {
  const channels = useStore((s) => s.channels);
  const duration = useStore((s) => s.duration);
  const region = useStore((s) => s.region);
  const sourceBpm = useStore((s) => s.sourceBpm);
  const targetBpm = useStore((s) => s.targetBpm);
  const beatsPerBar = useStore((s) => s.beatsPerBar);
  const gridOffset = useStore((s) => s.gridOffset);
  const snap = useStore((s) => s.snap);
  const playing = useStore((s) => s.playing);
  const setRegion = useStore((s) => s.setRegion);

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gestureRef = useRef<Gesture | null>(null);
  const pinchRef = useRef<Pinch | null>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const drawRef = useRef<() => void>(() => {});

  const [size, setSize] = useState({ width: 0, height: 0 });
  const [view, setView] = useState({ a: 0, b: 1 });
  const [fontsReady, setFontsReady] = useState(false);

  useEffect(() => {
    setView({ a: 0, b: 1 });
  }, [duration]);

  useEffect(() => {
    let cancelled = false;
    void document.fonts?.ready.then(() => {
      if (!cancelled) setFontsReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const columns = Math.max(8, Math.floor(size.width / BAR_STEP));
  const peaks = useMemo(() => {
    if (!channels || duration <= 0 || size.width < 2) return null;
    const total = channels[0].length;
    const startSample = Math.floor(view.a * total);
    const endSample = Math.max(startSample + 1, Math.ceil(view.b * total));
    return computePeaks(channels, startSample, endSample, columns);
  }, [channels, duration, view.a, view.b, columns, size.width]);

  const minSpan = duration > 0 ? Math.min(1, Math.max(0.0004, 0.5 / duration)) : 0.01;

  const zoomAt = useCallback(
    (anchor: number, factor: number) => {
      setView((v) => {
        const span = v.b - v.a;
        const next = clamp(span * factor, minSpan, 1);
        const filePos = v.a + anchor * span;
        const a = clamp(filePos - anchor * next, 0, Math.max(0, 1 - next));
        return { a, b: a + next };
      });
    },
    [minSpan],
  );

  const timeAt = (clientX: number): number => {
    const el = canvasRef.current;
    if (!el || duration <= 0) return 0;
    const rect = el.getBoundingClientRect();
    const f = clamp((clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    return (view.a + f * (view.b - view.a)) * duration;
  };

  const applyDrag = (clientX: number) => {
    const gesture = gestureRef.current;
    if (!gesture) return;
    const t = timeAt(clientX);
    if (gesture.kind === 'move') {
      const span = gesture.base.end - gesture.base.start;
      const raw = gesture.base.start + (t - gesture.anchor);
      const start = clamp(
        snapToGrid(raw, gridOffset, sourceBpm, 4, snap),
        0,
        Math.max(0, duration - span),
      );
      setRegion(start, start + span);
      return;
    }
    const snapped = snapToGrid(t, gridOffset, sourceBpm, 4, snap);
    if (gesture.kind === 'new') {
      const a = Math.min(gesture.anchor, snapped);
      const b = Math.max(gesture.anchor, snapped);
      if (b - a >= 0.05) setRegion(a, b);
      return;
    }
    if (gesture.kind === 'in') {
      setRegion(Math.min(snapped, gesture.base.end - 0.05), gesture.base.end);
    } else {
      setRegion(gesture.base.start, Math.max(snapped, gesture.base.start + 0.05));
    }
  };

  const startPinch = () => {
    const pointers = [...pointersRef.current.values()];
    if (pointers.length !== 2) return;
    const dx = pointers[0].x - pointers[1].x;
    const dy = pointers[0].y - pointers[1].y;
    const distance = Math.max(1, Math.hypot(dx, dy));
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const midX = (pointers[0].x + pointers[1].x) / 2;
    const anchor = clamp((midX - rect.left) / Math.max(1, rect.width), 0, 1);
    const span = view.b - view.a;
    pinchRef.current = { distance, span, anchor, filePos: view.a + anchor * span };
    gestureRef.current = null;
  };

  const onPointerDown = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (duration <= 0) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const el = canvasRef.current;
    if (!el) return;
    el.setPointerCapture(event.pointerId);
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointersRef.current.size === 2) {
      startPinch();
      return;
    }
    if (pointersRef.current.size > 2) return;

    event.preventDefault();

    const t = timeAt(event.clientX);
    const pxPerSecond = size.width / Math.max(1e-6, (view.b - view.a) * duration);
    const base: Region = { start: region.start, end: region.end };

    if (Math.abs(t - region.end) * pxPerSecond <= 22) {
      gestureRef.current = { kind: 'out', anchor: t, base };
    } else if (Math.abs(t - region.start) * pxPerSecond <= 22) {
      gestureRef.current = { kind: 'in', anchor: t, base };
    } else if (t > region.start && t < region.end) {
      gestureRef.current = { kind: 'move', anchor: t, base };
    } else {
      gestureRef.current = {
        kind: 'new',
        anchor: snapToGrid(t, gridOffset, sourceBpm, 4, snap),
        base,
      };
    }
    applyDrag(event.clientX);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (pointersRef.current.has(event.pointerId)) {
      pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    const pinch = pinchRef.current;
    if (pinch && pointersRef.current.size === 2) {
      const pointers = [...pointersRef.current.values()];
      const dx = pointers[0].x - pointers[1].x;
      const dy = pointers[0].y - pointers[1].y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const next = clamp((pinch.span * pinch.distance) / distance, minSpan, 1);
      const a = clamp(pinch.filePos - pinch.anchor * next, 0, Math.max(0, 1 - next));
      setView({ a, b: a + next });
      return;
    }
    if (!gestureRef.current) return;
    applyDrag(event.clientX);
  };

  const onPointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    pointersRef.current.delete(event.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    if (pointersRef.current.size === 0) gestureRef.current = null;
    const el = canvasRef.current;
    if (el && el.hasPointerCapture(event.pointerId)) el.releasePointerCapture(event.pointerId);
  };

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = el.getBoundingClientRect();
      const anchor = clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
      zoomAt(anchor, event.deltaY > 0 ? 1.16 : 1 / 1.16);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas || size.width < 4 || size.height < 4) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const w = size.width;
    const h = size.height;
    const pixelWidth = Math.round(w * dpr);
    const pixelHeight = Math.round(h * dpr);
    if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
      canvas.width = pixelWidth;
      canvas.height = pixelHeight;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (!peaks || duration <= 0) return;

    const span = Math.max(1e-9, view.b - view.a);
    const viewStart = view.a * duration;
    const viewEnd = view.b * duration;
    const xOf = (time: number) => ((time / duration - view.a) / span) * w;

    const waveTop = RULER_H + 8;
    const waveHeight = h - waveTop - 10;
    const midY = waveTop + waveHeight / 2;
    const amp = waveHeight / 2;

    /* --- beat ruler --- */
    const beat = sourceBpm > 0 ? 60 / sourceBpm : 0;
    if (beat > 0) {
      const barSec = beat * beatsPerBar;
      const pxPerBar = (barSec / span / duration) * w;
      const labelStep = Math.max(1, Math.ceil(30 / Math.max(1, pxPerBar)));
      const pxPerBeat = (beat / span / duration) * w;
      const firstBar = Math.ceil((viewStart - gridOffset) / barSec);
      ctx.textBaseline = 'alphabetic';
      ctx.font = `500 11px "JetBrains Mono", ui-monospace, monospace`;
      for (let n = firstBar; n < firstBar + 3000; n++) {
        const t = gridOffset + n * barSec;
        if (t > viewEnd) break;
        if (t < viewStart) continue;
        const x = xOf(t);
        const inLoop = t >= region.start - 1e-6 && t < region.end;
        if (n % labelStep === 0) {
          ctx.fillStyle = inLoop ? MINT : MUTED_TEXT;
          ctx.fillText(String(n + 1), x + 3, 16);
        }
        ctx.fillStyle = inLoop ? 'rgba(0,229,153,0.6)' : '#232a34';
        if (pxPerBeat > 7) {
          for (let b = 1; b < beatsPerBar; b++) {
            const bx = xOf(t + b * beat);
            if (bx < -4 || bx > w + 4) continue;
            ctx.beginPath();
            ctx.arc(bx, 20, 1, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }

    /* --- waveform --- */
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.8;
    const paint = (from: number, to: number, colour: string) => {
      ctx.strokeStyle = colour;
      for (let i = Math.max(0, from); i < Math.min(columns, to); i++) {
        const low = peaks[i * 2];
        const high = peaks[i * 2 + 1];
        const x = i * BAR_STEP + BAR_STEP / 2;
        const y1 = midY - high * amp;
        const y2 = midY - low * amp;
        ctx.beginPath();
        ctx.moveTo(x, y1);
        ctx.lineTo(x, Math.max(y2, y1 + 1.4));
        ctx.stroke();
      }
    };

    paint(0, columns, MUTED_WAVE);

    const selA = xOf(region.start);
    const selB = xOf(region.end);
    const clipA = Math.max(0, selA);
    const clipB = Math.min(w, selB);

    if (clipB > clipA) {
      ctx.fillStyle = 'rgba(0,229,153,0.10)';
      ctx.fillRect(clipA, RULER_H, clipB - clipA, h - RULER_H);
      ctx.fillStyle = 'rgba(0,229,153,0.32)';
      ctx.fillRect(clipA, RULER_H, clipB - clipA, 1);
      ctx.fillRect(clipA, h - 1, clipB - clipA, 1);

      ctx.save();
      ctx.beginPath();
      ctx.rect(clipA, RULER_H, clipB - clipA, h - RULER_H);
      ctx.clip();
      paint(0, columns, MINT);
      ctx.restore();
    }

    /* --- handles --- */
    const drawHandle = (x: number) => {
      if (x < -20 || x > w + 20) return;
      ctx.strokeStyle = MINT;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, RULER_H);
      ctx.lineTo(x, h);
      ctx.stroke();

      const cw = 12;
      const chh = 32;
      const cy = (RULER_H + h) / 2;
      ctx.beginPath();
      ctx.roundRect(x - cw / 2, cy - chh / 2, cw, chh, 3);
      ctx.fillStyle = '#141c24';
      ctx.fill();
      ctx.strokeStyle = MINT;
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.lineWidth = 1;
      for (let k = -1; k <= 1; k++) {
        ctx.beginPath();
        ctx.moveTo(x - 3, cy + k * 3);
        ctx.lineTo(x + 3, cy + k * 3);
        ctx.stroke();
      }
    };
    drawHandle(selA);
    drawHandle(selB);

    /* --- bars badge --- */
    const bars = sourceBpm > 0 ? ((region.end - region.start) * sourceBpm) / 60 / beatsPerBar : 0;
    if (bars > 0 && clipB - clipA > 84) {
      const label = formatBars(bars);
      ctx.font = `600 11px "JetBrains Mono", ui-monospace, monospace`;
      const textWidth = ctx.measureText(label).width;
      const bw = textWidth + 20;
      const bh = 22;
      const bx = (clipA + clipB) / 2 - bw / 2;
      const by = RULER_H + 8;
      ctx.beginPath();
      ctx.roundRect(bx, by, bw, bh, 8);
      ctx.fillStyle = 'rgba(11,20,28,0.95)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,229,153,0.4)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = MINT;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, bx + bw / 2, by + bh / 2 + 0.5);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
    }

    /* --- playhead --- */
    if (playing) {
      const speed = sourceBpm > 0 ? targetBpm / sourceBpm : 1;
      const sourceTime = region.start + player.position() * speed;
      const x = xOf(sourceTime);
      if (x >= -2 && x <= w + 2) {
        ctx.save();
        ctx.shadowColor = 'rgba(255,255,255,0.75)';
        ctx.shadowBlur = 8;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x - 0.5, RULER_H, 1, h - RULER_H);
        ctx.restore();
        ctx.beginPath();
        ctx.arc(x, RULER_H + 3, 3, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
    }
  }, [
    peaks,
    columns,
    size.width,
    size.height,
    view.a,
    view.b,
    duration,
    region.start,
    region.end,
    sourceBpm,
    targetBpm,
    gridOffset,
    beatsPerBar,
    playing,
    fontsReady,
  ]);

  useEffect(() => {
    drawRef.current = draw;
    draw();
  }, [draw]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      drawRef.current();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  return (
    <div className="wave">
      <div className="wave-stage" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="wave-canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          aria-label="Waveform. Drag to choose the loop, pinch to zoom."
        />
      </div>
    </div>
  );
}
