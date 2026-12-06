import { useEffect, useRef, useState } from 'react';
import { player, usePlayer } from '../lib/player';
import { accentColor, currentTheme, useSettings } from '../lib/settings';
import { formatTime } from '../lib/utils';

/*
 * The seek line doubles as the sound visualizer.
 *
 * It reads a *copy* of the audio (captureStream) instead of routing the <audio> element through Web Audio,
 * so the sound still goes straight to the chosen / default output device and turning the visualizer on
 * can never break Bluetooth switching.
 */
let ctx: AudioContext | null = null;
let analyser: AnalyserNode | null = null;
let stream: MediaStream | null = null;
let streamSrc = '';
let pending: MediaStream | null = null;
let pendingSrc = '';

/** Close the whole audio graph (paused / hidden / visualizer off): no audio thread kept running. */
function teardown() {
  stream?.getTracks().forEach((t) => t.stop());
  pending?.getTracks().forEach((t) => t.stop());
  pending = null;
  pendingSrc = '';
  stream = null;
  streamSrc = '';
  analyser = null;
  if (ctx) void ctx.close().catch(() => {});
  ctx = null;
}

function getAnalyser(): AnalyserNode | null {
  const audio = player.audio as HTMLAudioElement & { captureStream?: () => MediaStream };
  if (!audio.captureStream) return null;
  // One fresh graph per song: a long-lived graph can go deaf after the song changes (Chromium quirk).
  if (ctx && streamSrc !== audio.currentSrc) teardown();
  if (ctx) return analyser;
  // Start one capture and wait for its audio track to appear (it can take a moment after Play);
  // re-capturing every frame would keep resetting it.
  if (!pending || pendingSrc !== audio.currentSrc) {
    pending?.getTracks().forEach((t) => t.stop());
    try {
      pending = audio.captureStream();
      pendingSrc = audio.currentSrc;
    } catch {
      pending = null;
      return null;
    }
  }
  const s = pending;
  const track = s.getAudioTracks().filter((t) => t.readyState === 'live').pop();
  if (!track) return null; // not producing audio yet; check again next frame
  pending = null;
  ctx = new AudioContext({ latencyHint: 'playback' });
  analyser = ctx.createAnalyser();
  analyser.fftSize = 4096;
  analyser.smoothingTimeConstant = 0.6;
  ctx.createMediaStreamSource(new MediaStream([track])).connect(analyser);
  // Silent sink keeps the graph running; nothing audible comes out of it.
  const mute = ctx.createGain();
  mute.gain.value = 0;
  analyser.connect(mute).connect(ctx.destination);
  stream = s;
  streamSrc = audio.currentSrc;
  return analyser;
}

function idle() {
  teardown();
}

const MAX_BARS = 220;

export function SeekWave() {
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const playing = usePlayer((s) => s.isPlaying);
  const hasTrack = usePlayer((s) => s.index >= 0);
  const { visualizer, vizStyle, theme, accent } = useSettings();
  const [drag, setDrag] = useState<number | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const levels = useRef(new Float32Array(MAX_BARS));
  const shown = drag ?? position;
  const progress = duration > 0 ? Math.min(1, shown / duration) : 0;
  // Values the animation loop reads without restarting.
  const live = useRef({ progress, hover: null as number | null });
  live.current = { progress, hover: hover };
  const drawRef = useRef<() => void>(() => {});
  // Minimized / hidden window: stop the bars and the audio analysis entirely.
  const [visible, setVisible] = useState(!document.hidden);
  useEffect(() => {
    const on = () => setVisible(!document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const g = canvas.getContext('2d')!;
    const color = accentColor();
    const t = currentTheme();
    const rest = t.light ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.18)';
    const ahead = color + '73'; // hover preview of where a click would seek to
    let freq = new Uint8Array(0);
    let raf = 0;
    let bars = 120;
    const lv = levels.current;

    function size() {
      const r = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(r.width * dpr));
      const h = Math.max(1, Math.round(r.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      // About one bar every 3.5 CSS pixels: 100+ bars on a normal window.
      bars = Math.max(64, Math.min(MAX_BARS, Math.floor(r.width / 3.5)));
      return dpr;
    }

    /** Row of small bars with rounded tops; each bar is one slice of the spectrum (bass left, highs right). */
    function draw() {
      const dpr = size();
      const W = canvas.width;
      const H = canvas.height;
      const { progress: p, hover: hv } = live.current;
      g.clearRect(0, 0, W, H);
      const pitch = W / bars;
      const bw = Math.max(1.5 * dpr, pitch * 0.6);
      const minH = Math.min(bw, 2.5 * dpr); // quiet / paused: a row of small squares
      // Bars stand on a centre line with an upside-down copy below it: a faint reflection ("bars"),
      // or full strength ("mirror").
      const mid = H / 2;
      const gap = 1 * dpr;
      // Never below the resting size (the canvas can be tiny for a moment while the layout settles).
      const maxH = Math.max(minH, mid - gap - dpr);
      if (H < 4 || W < 4) return;
      const reflection = vizStyle === 'mirror' ? 1 : 0.38;
      // Build one path per colour (played / hover preview / rest) for the bars and one for their
      // reflections: ~6 fills per frame instead of two per bar.
      const groups = [color, ahead, rest].map(() => ({ up: new Path2D(), down: new Path2D() }));
      for (let i = 0; i < bars; i++) {
        const x = i * pitch + (pitch - bw) / 2;
        const c = (i + 0.5) / bars;
        const v = visualizer ? lv[i] : 0;
        const h = minH + v * (maxH - minH);
        const grp = groups[c <= p ? 0 : hv != null && c <= hv ? 1 : 2];
        const r = Math.max(0, Math.min(bw / 2, h / 2));
        const flat = Math.min(r, dpr * 0.5);
        grp.up.roundRect(x, mid - gap / 2 - h, bw, h, [r, r, flat, flat]); // rounded top
        grp.down.roundRect(x, mid + gap / 2, bw, h, [flat, flat, r, r]); // inverted copy below
      }
      [color, ahead, rest].forEach((fill, k) => {
        g.fillStyle = fill;
        g.globalAlpha = 1;
        g.fill(groups[k].up);
        g.globalAlpha = reflection;
        g.fill(groups[k].down);
      });
      g.globalAlpha = 1;
      // Playhead.
      if (hasTrack) {
        const px = Math.max(dpr, Math.min(W - dpr, p * W));
        g.fillStyle = t.light ? '#15171c' : '#ffffff';
        g.beginPath();
        g.roundRect(px - dpr, 0, 2 * dpr, H, dpr);
        g.fill();
      }
    }
    drawRef.current = draw;

    function analyse(a: AnalyserNode) {
      if (freq.length !== a.frequencyBinCount) freq = new Uint8Array(a.frequencyBinCount);
      a.getByteFrequencyData(freq);
      let raw = 0;
      for (let k = 0; k < freq.length; k += 8) raw += freq[k];
      deaf = raw === 0 ? deaf + 1 : 0;
      const binHz = a.context.sampleRate / a.fftSize;
      const lo = 35;
      const hi = 16000;
      let energy = 0;
      for (let i = 0; i < bars; i++) {
        const f0 = lo * Math.pow(hi / lo, i / bars);
        const f1 = lo * Math.pow(hi / lo, (i + 1) / bars);
        const b0 = f0 / binHz;
        const b1 = f1 / binHz;
        let m: number;
        if (b1 - b0 < 1) {
          // Narrower than one FFT bin (low notes): interpolate between bins.
          const b = (b0 + b1) / 2;
          const k = Math.floor(b);
          m = freq[k] + ((freq[k + 1] ?? freq[k]) - freq[k]) * (b - k);
        } else {
          m = 0;
          for (let k = Math.floor(b0); k < Math.ceil(b1) && k < freq.length; k++) m = Math.max(m, freq[k]);
        }
        // Gate the noise floor and tilt up the highs so the whole row moves, not just the bass.
        const tilt = 1 + (i / bars) * 0.75;
        const v = Math.min(1, Math.pow(Math.max(0, m - 60) / 195, 1.5) * tilt);
        lv[i] = v > lv[i] ? lv[i] + (v - lv[i]) * 0.75 : lv[i] * 0.84;
        energy += lv[i];
      }
      return energy;
    }

    let lastFrame = 0;
    let deaf = 0; // frames of pure silence from the capture while playing
    function frame(now: number) {
      // 30 fps is plenty for bars and halves the work of 60.
      if (now - lastFrame < 32) {
        raf = requestAnimationFrame(frame);
        return;
      }
      lastFrame = now;
      const a = visualizer && playing && visible ? getAnalyser() : null;
      let energy = 0;
      if (a) {
        energy = analyse(a);
        // A capture made right as playback starts can stay silent: rebuild it after ~1.5 s of nothing.
        if (deaf > 45) {
          deaf = 0;
          teardown();
        }
      }
      else
        for (let i = 0; i < bars; i++) {
          lv[i] *= 0.84;
          energy += lv[i];
        }
      draw();
      const wanted = visualizer && playing && visible;
      if (!a && energy < 0.02 && !wanted) {
        // Settled into the resting row: stop animating until playback resumes.
        lv.fill(0);
        draw();
        idle();
        return;
      }
      raf = requestAnimationFrame(frame);
    }

    if ((visualizer && playing && visible) || lv.some((v) => v > 0.02)) raf = requestAnimationFrame(frame);
    else {
      draw();
      idle();
    }
    const ro = new ResizeObserver(() => draw());
    ro.observe(canvas);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [visualizer, vizStyle, playing, theme, accent, hasTrack, drag != null, visible]);

  // While not animating, redraw when the position / hover changes.
  useEffect(() => {
    drawRef.current();
  }, [progress, hover]);

  function ratioAt(clientX: number) {
    const r = boxRef.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  }

  return (
    <div className="flex items-center gap-2 w-full">
      <span className="w-11 text-right text-[11.5px] text-ink-faint tabular-nums">{formatTime(shown)}</span>
      <div
        ref={boxRef}
        className={`relative flex-1 h-11 ${hasTrack && duration ? 'cursor-pointer' : ''}`}
        onPointerMove={(e) => hasTrack && duration && setHover(ratioAt(e.clientX))}
        onPointerLeave={() => setHover(null)}
      >
        <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden />
        {hover != null && duration > 0 && (
          <span
            className="absolute -top-6 -translate-x-1/2 px-1.5 py-0.5 rounded-md bg-bg-active text-[11px] tabular-nums text-ink pointer-events-none"
            style={{ left: `${hover * 100}%` }}
          >
            {formatTime(hover * duration)}
          </span>
        )}
        {/* Invisible slider on top does the seeking (mouse, keyboard, accessibility). */}
        <input
          type="range"
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-default"
          min={0}
          max={duration || 1}
          step={0.1}
          value={Math.min(shown, duration || 1)}
          disabled={!hasTrack || !duration}
          onChange={(e) => setDrag(Number(e.target.value))}
          onPointerUp={() => {
            if (drag != null) player.seek(drag);
            setDrag(null);
          }}
          onKeyUp={() => {
            if (drag != null) player.seek(drag);
            setDrag(null);
          }}
          aria-label="Seek"
        />
      </div>
      <span className="w-11 text-[11.5px] text-ink-faint tabular-nums">{formatTime(duration)}</span>
    </div>
  );
}
