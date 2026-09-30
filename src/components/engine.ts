import { DEFAULT_APPEARANCE, DEFAULT_SETTINGS, PALETTES, type Settings } from "./settings";

/*
 * CHNG Camera renderer.
 *
 * Each frame is downsampled onto a coarse grid and compared to the previous
 * frame's luminance. Cells whose luminance moved by more than the sensitivity
 * threshold get one small dot of ink on the paper (black on white, or white on
 * black in dark mode); everything else is left to the fade. The dot is
 * nudged off its cell centre along the local flow direction, which follows the
 * image contour (perpendicular to the luminance gradient) and is bent by a
 * drifting noise field. That displacement is what keeps the stipple organic
 * instead of a mechanical grid.
 *
 * Cost control: dots are quantized into a small number of alpha buckets and
 * accumulated into one Path2D each, so a frame costs ~ALPHA_BUCKETS fill
 * calls instead of one per cell.
 */

const NOISE_SIZE = 256;
const NOISE_MASK = NOISE_SIZE - 1;
const ALPHA_BUCKETS = 12;
/*
 * Safety valve for the frame budget. Every cell above the motion threshold
 * costs both a pass through the inner loop and a stroked segment, and a bright
 * noisy scene puts most cells over it. Measured worst case (no culling) is
 * ~4ms of JS here, leaving room for the sample read and rasterization. Only
 * binds when Detail is pushed high on a large viewport.
 */
const MAX_CELLS = 60_000;
const MAX_DPR = 2;

/* Delta above the threshold that counts as full brightness. */
const FULL_DELTA = 42;
/* Luminance gradient magnitude at which strokes fully follow the contour. */
const CONTOUR_KNEE = 14;

const TAU = Math.PI * 2;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (t: number) => t * t * (3 - 2 * t);

/*
 * Tileable value noise, baked once into a lookup table and quantized to bytes.
 * Sampling is a single array read, which matters because the flow field is
 * evaluated twice per cell and there can be tens of thousands of cells a frame.
 * The byte quantization also lets the trig below live in 256-entry tables.
 */
function buildNoiseTable(): Uint8Array {
  const out = new Float32Array(NOISE_SIZE * NOISE_SIZE);
  let seed = 0x2f6e2b1;
  const rand = () => {
    seed ^= seed << 13;
    seed >>>= 0;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    seed >>>= 0;
    return seed / 4294967296;
  };

  const octaves = [
    { freq: 4, amp: 0.5 },
    { freq: 8, amp: 0.25 },
    { freq: 16, amp: 0.15 },
    { freq: 32, amp: 0.1 },
  ];

  for (const { freq, amp } of octaves) {
    const grid = new Float32Array(freq * freq);
    for (let i = 0; i < grid.length; i++) grid[i] = rand();
    const scale = NOISE_SIZE / freq;
    for (let y = 0; y < NOISE_SIZE; y++) {
      const gy = y / scale;
      const gy0 = Math.floor(gy);
      const y0 = gy0 % freq;
      const y1 = (y0 + 1) % freq;
      const fy = smoothstep(gy - gy0);
      for (let x = 0; x < NOISE_SIZE; x++) {
        const gx = x / scale;
        const gx0 = Math.floor(gx);
        const x0 = gx0 % freq;
        const x1 = (x0 + 1) % freq;
        const fx = smoothstep(gx - gx0);
        const a = grid[y0 * freq + x0];
        const b = grid[y0 * freq + x1];
        const c = grid[y1 * freq + x0];
        const d = grid[y1 * freq + x1];
        const top = a + (b - a) * fx;
        const bot = c + (d - c) * fx;
        out[y * NOISE_SIZE + x] += (top + (bot - top) * fy) * amp;
      }
    }
  }

  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) {
    bytes[i] = Math.max(0, Math.min(255, Math.round(out[i] * 255)));
  }
  return bytes;
}

/* cos/sin of the flow angle for each quantized noise byte. */
const FLOW_COS = new Float32Array(256);
const FLOW_SIN = new Float32Array(256);
for (let b = 0; b < 256; b++) {
  const angle = (b / 256) * Math.PI * 2;
  FLOW_COS[b] = Math.cos(angle);
  FLOW_SIN[b] = Math.sin(angle);
}

export type Source = { el: HTMLVideoElement; mirror: boolean } | null;

export type Palette = { paper: readonly [number, number, number]; ink: string };

export type Renderer = {
  setSource: (source: Source) => void;
  setSettings: (settings: Settings) => void;
  /* Repaints the canvas in the new paper, since old ink would not fade into it. */
  setPalette: (palette: Palette) => void;
  resize: () => void;
  clear: () => void;
  start: () => void;
  stop: () => void;
};

export function createRenderer(canvas: HTMLCanvasElement): Renderer {
  const sample = document.createElement("canvas");
  const mainCtx = canvas.getContext("2d", { alpha: false });
  const sampleCtx = sample.getContext("2d", { willReadFrequently: true });
  if (!mainCtx || !sampleCtx) throw new Error("Canvas 2D is unavailable in this browser.");
  const ctx = mainCtx;
  const sctx = sampleCtx;

  const noise = buildNoiseTable();
  const paths: Path2D[] = [];

  // Rebuilt only when the turbulence setting changes: cos/sin of the rotation
  // each quantized noise byte maps to, so the per-cell path needs no trig.
  const turbCos = new Float32Array(256);
  const turbSin = new Float32Array(256);
  let turbBuiltFor = Number.NaN;

  function buildTurbTables(amount: number) {
    if (turbBuiltFor === amount) return;
    for (let b = 0; b < 256; b++) {
      const angle = ((b / 255) * 2 - 1) * amount;
      turbCos[b] = Math.cos(angle);
      turbSin[b] = Math.sin(angle);
    }
    turbBuiltFor = amount;
  }

  let settings: Settings = DEFAULT_SETTINGS;
  let palette: Palette = PALETTES[DEFAULT_APPEARANCE];
  let paperFill = `rgb(${palette.paper.join(", ")})`;
  let source: Source = null;
  let raf = 0;
  let running = false;

  let cssW = 1;
  let cssH = 1;
  let cols = 0;
  let rows = 0;
  let spacing = 8;
  let luma: Float32Array = new Float32Array(0);
  let prev: Float32Array = new Float32Array(0);
  let hasPrev = false;
  let frame = 0;

  /* Recompute the grid from the current detail setting + canvas size. */
  function layoutGrid() {
    let sp = lerp(13, 4.2, clamp01(settings.detail));
    let c = Math.max(2, Math.ceil(cssW / sp));
    let r = Math.max(2, Math.ceil(cssH / sp));
    // Safety valve: a dense grid on a very large viewport would blow the frame
    // budget, so back the spacing off until the cell count is affordable.
    while (c * r > MAX_CELLS) {
      sp *= 1.12;
      c = Math.max(2, Math.ceil(cssW / sp));
      r = Math.max(2, Math.ceil(cssH / sp));
    }
    spacing = sp;
    if (c === cols && r === rows) return;
    cols = c;
    rows = r;
    sample.width = cols;
    sample.height = rows;
    luma = new Float32Array(cols * rows);
    prev = new Float32Array(cols * rows);
    hasPrev = false;
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(MAX_DPR, window.devicePixelRatio || 1);
    cssW = w;
    cssH = h;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    layoutGrid();
    clear();
  }

  function clear() {
    ctx.globalAlpha = 1;
    ctx.fillStyle = paperFill;
    ctx.fillRect(0, 0, cssW, cssH);
    hasPrev = false;
  }

  /* Downsample the video onto the grid, cropped to cover (never stretched). */
  function drawSample(video: HTMLVideoElement, mirror: boolean) {
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const targetAR = cols / rows;
    const srcAR = vw / vh;
    let sw: number;
    let sh: number;
    if (srcAR > targetAR) {
      sh = vh;
      sw = vh * targetAR;
    } else {
      sw = vw;
      sh = vw / targetAR;
    }
    const sx = (vw - sw) / 2;
    const sy = (vh - sh) / 2;

    sctx.save();
    if (mirror) {
      sctx.translate(cols, 0);
      sctx.scale(-1, 1);
    }
    sctx.drawImage(video, sx, sy, sw, sh, 0, 0, cols, rows);
    sctx.restore();
  }

  function render() {
    const src = source;
    if (!src || src.el.readyState < 2 || src.el.videoWidth === 0) return;

    layoutGrid();

    const fade = lerp(0.6, 0.035, clamp01(settings.trail));
    const brightnessMul = lerp(0.35, 1.9, clamp01(settings.brightness));
    const threshold = lerp(26, 2.5, clamp01(settings.sensitivity));
    const dotRadius = lerp(0.5, 2.2, clamp01(settings.weight));
    const turbAmount = lerp(0.06, 1.25, clamp01(settings.turbulence));
    // How far a dot may wander from its cell centre along the flow direction.
    const driftDist = spacing * lerp(0.1, 0.95, clamp01(settings.turbulence));
    buildTurbTables(turbAmount);

    ctx.globalAlpha = 1;
    const [pr, pg, pb] = palette.paper;
    ctx.fillStyle = `rgba(${pr}, ${pg}, ${pb}, ${fade})`;
    ctx.fillRect(0, 0, cssW, cssH);

    drawSample(src.el, src.mirror);
    const data = sctx.getImageData(0, 0, cols, rows).data;

    for (let i = 0, p = 0; i < luma.length; i++, p += 4) {
      luma[i] = (data[p] * 77 + data[p + 1] * 151 + data[p + 2] * 28) / 256;
    }

    if (!hasPrev) {
      prev.set(luma);
      hasPrev = true;
      return;
    }

    frame++;
    const drift = frame * 0.35;
    // Noise is sampled in table space; this keeps the field's spatial scale
    // roughly constant as the grid spacing changes.
    const fieldScale = spacing / 5;

    for (let b = 0; b < ALPHA_BUCKETS; b++) paths[b] = new Path2D();

    const half = spacing / 2;
    for (let y = 1; y < rows - 1; y++) {
      for (let x = 1; x < cols - 1; x++) {
        const i = y * cols + x;
        const delta = Math.abs(luma[i] - prev[i]);
        if (delta < threshold) continue;

        const strength = Math.min(1, (delta - threshold) / FULL_DELTA);
        const alpha = strength * brightnessMul;
        if (alpha < 0.012) continue;

        // Sobel on the current luminance field.
        const tl = luma[i - cols - 1];
        const tc = luma[i - cols];
        const tr = luma[i - cols + 1];
        const ml = luma[i - 1];
        const mr = luma[i + 1];
        const bl = luma[i + cols - 1];
        const bc = luma[i + cols];
        const br = luma[i + cols + 1];
        const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
        const gy = bl + 2 * bc + br - (tl + 2 * tc + tr);
        const gm = Math.sqrt(gx * gx + gy * gy);

        const nu = (x * fieldScale + drift) | 0;
        const nv = (y * fieldScale) | 0;
        const flowByte = noise[(nv & NOISE_MASK) * NOISE_SIZE + (nu & NOISE_MASK)];
        const fcos = FLOW_COS[flowByte];
        const fsin = FLOW_SIN[flowByte];

        // Follow the contour where there's a real edge, fall back to the noise
        // field in flat areas where the gradient is only sensor noise. The
        // contour direction is the gradient turned 90°, so it needs no atan2.
        const contourW = gm / (gm + CONTOUR_KNEE);
        const ccos = gm > 0 ? -gy / gm : fcos;
        const csin = gm > 0 ? gx / gm : fsin;
        const iw = 1 - contourW;
        const vx = contourW * ccos + iw * fcos;
        const vy = contourW * csin + iw * fsin;

        // Bend the blended direction by the turbulence field (a rotation, so
        // again no trig per cell).
        const turbByte = noise[((nv + 131) & NOISE_MASK) * NOISE_SIZE + ((nu + 97) & NOISE_MASK)];
        const tcos = turbCos[turbByte];
        const tsin = turbSin[turbByte];
        const rx = vx * tcos - vy * tsin;
        const ry = vx * tsin + vy * tcos;

        // Blending two unit vectors can shorten (or cancel) the result, so
        // renormalize before using it to displace the dot.
        const rl = Math.sqrt(rx * rx + ry * ry);
        if (rl < 1e-4) continue;
        const inv = 1 / rl;

        const offset = driftDist * (0.3 + 0.7 * strength);
        const radius = dotRadius * (0.6 + 0.7 * strength);
        const px = x * spacing + half + rx * inv * offset;
        const py = y * spacing + half + ry * inv * offset;

        let bucket = (alpha * ALPHA_BUCKETS) | 0;
        if (bucket >= ALPHA_BUCKETS) bucket = ALPHA_BUCKETS - 1;
        const path = paths[bucket];
        // moveTo first: consecutive arcs in one Path2D would otherwise be
        // joined by straight lines.
        path.moveTo(px + radius, py);
        path.arc(px, py, radius, 0, TAU);
      }
    }

    ctx.fillStyle = palette.ink;
    for (let b = 0; b < ALPHA_BUCKETS; b++) {
      ctx.globalAlpha = Math.min(1, (b + 0.5) / ALPHA_BUCKETS);
      ctx.fill(paths[b]);
    }
    ctx.globalAlpha = 1;

    prev.set(luma);
  }

  function loop() {
    render();
    raf = window.requestAnimationFrame(loop);
  }

  return {
    setSource(next) {
      source = next;
      hasPrev = false;
    },
    setSettings(next) {
      settings = next;
    },
    setPalette(next) {
      palette = next;
      paperFill = `rgb(${next.paper.join(", ")})`;
      clear();
    },
    resize,
    clear,
    start() {
      if (running) return;
      running = true;
      raf = window.requestAnimationFrame(loop);
    },
    stop() {
      running = false;
      if (raf) window.cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}
