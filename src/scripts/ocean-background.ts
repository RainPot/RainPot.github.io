import { getOceanSpriteById } from "../lib/ocean-creatures";
import {
  buildSeabedLine,
  buildSurfaceWaveLine,
  selectSpriteFrame,
  type OceanPointer,
  type OceanSceneState
} from "../lib/ocean-engine";
import { clamp } from "../lib/ocean-math";
import {
  FLAG_EDGE,
  FLAG_EYE,
  FLAG_FIN,
  FLAG_FLECK,
  FLAG_MARK,
  FLAG_RIDGE,
  FLAG_SPOT
} from "../lib/ocean-raster";
import { getOceanShape, OCEAN_CREATURE_IDS } from "../lib/ocean-species";
import {
  createOceanWorld,
  rasterizeOceanWorld,
  resizeOceanWorld,
  settleOceanWorld,
  stepOceanWorld,
  type OceanWorld
} from "../lib/ocean-world";

const FONT_FAMILY = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const mountedCanvases = new WeakSet<HTMLCanvasElement>();

// 受光面用稀疏字符，背光面用密集字符，让纹理本身参与明暗
const SKIN_RAMP = ":;t%SX8#@";
const FIN_GLYPHS = "%;tS:";
const RIDGE_GLYPHS = "@8%";
const MARK_GLYPHS = "#%@";
const SPOT_GLYPHS = "oo°";
const FLECK_GLYPHS = "·°·";
const EDGE_HEAVY = ":;";
const EDGE_LIGHT = ".'`";

const FISH_ALPHAS = [0.26, 0.36, 0.48, 0.6, 0.72];
const FISH_RGB = "43, 127, 208";

/** 字符透明度档位：纯字符成画，背景不能压过正文 */
const LEVELS = 6;
const MAX_GLYPH_ALPHA = 0.9;
/** 字符颜色比造型基色深一档，浅底上才读得出明暗 */
const GLYPH_DARKEN = 0.5;

type FishLayer = {
  stamp: Uint32Array;
  glyphs: string[];
  buckets: number[][];
  frame: number;
};

type RenderLayers = {
  fish: FishLayer;
  glyphBuckets: number[][];
  glyphStyles: string[];
};

function createRenderLayers(): RenderLayers {
  return {
    fish: {
      stamp: new Uint32Array(0),
      glyphs: [],
      buckets: FISH_ALPHAS.map(() => []),
      frame: 0
    },
    glyphBuckets: OCEAN_CREATURE_IDS.flatMap(() => Array.from({ length: LEVELS }, () => [] as number[])),
    glyphStyles: OCEAN_CREATURE_IDS.flatMap((id) => {
      const [r, g, b] = getOceanShape(id).tint;
      return Array.from({ length: LEVELS }, (_, level) => {
        const alpha = ((level + 1) / LEVELS) * MAX_GLYPH_ALPHA;
        return `rgba(${Math.round(r * GLYPH_DARKEN)}, ${Math.round(g * GLYPH_DARKEN)}, ${Math.round(
          b * GLYPH_DARKEN
        )}, ${alpha.toFixed(3)})`;
      });
    })
  };
}

function drawAsciiLines(
  ctx: CanvasRenderingContext2D,
  lines: readonly string[],
  x: number,
  y: number,
  fontSize: number,
  color: string,
  alpha: number
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = `500 ${fontSize}px ${FONT_FAMILY}`;
  ctx.textBaseline = "top";
  const lineHeight = fontSize * 1.16;

  for (let i = 0; i < lines.length; i += 1) {
    ctx.fillText(lines[i], x, y + i * lineHeight);
  }
  ctx.restore();
}

function drawSurface(ctx: CanvasRenderingContext2D, scene: OceanSceneState) {
  const { width, time } = scene;
  const waveFontSize = scene.compact ? 11 : 13;
  const charWidth = waveFontSize * 0.6;
  const waveCols = Math.ceil(width / charWidth) + 2;
  const surfaceLine = buildSurfaceWaveLine(waveCols, time);
  const subSurfaceLine = buildSurfaceWaveLine(waveCols, time + 1.8);
  drawAsciiLines(ctx, [surfaceLine], 0, 6, waveFontSize, "#5aa2de", 0.34);
  drawAsciiLines(ctx, [subSurfaceLine], -4, 20, waveFontSize - 1, "#83beef", 0.2);
}

function drawSeabed(ctx: CanvasRenderingContext2D, scene: OceanSceneState) {
  const { width, height, time } = scene;

  // 海床基线与珊瑚、海草
  const seabedFontSize = scene.compact ? 11 : 13;
  const seabedCols = Math.ceil(width / (seabedFontSize * 0.6)) + 2;
  const seabedY = height - 18;
  drawAsciiLines(ctx, [buildSeabedLine(seabedCols)], 0, seabedY, seabedFontSize, "#3c86c4", 0.36);

  for (const item of scene.floorItems) {
    const sprite = getOceanSpriteById(item.spriteId);
    const frame = selectSpriteFrame(sprite, "right", item.phase);
    const lineHeight = item.fontSize * 1.14;
    const itemHeight = frame.length * lineHeight;
    const swayX = item.species === "seaweed" ? Math.sin(time * 0.9 + item.phase) * 2.5 : 0;
    const baseX = item.xRatio * width + swayX;
    const baseY = seabedY - itemHeight + 3;

    drawAsciiLines(ctx, frame, baseX, baseY, item.fontSize, item.color, item.opacity);
  }

  // 螺旋上升的气泡
  for (const bubble of scene.bubbles) {
    const wobbleX = Math.sin(bubble.phase) * bubble.wobbleAmp;
    drawAsciiLines(
      ctx,
      [bubble.char],
      bubble.x + wobbleX + bubble.offsetX,
      bubble.y,
      bubble.fontSize,
      "#3c93db",
      bubble.opacity
    );
  }
}

function fishGlyph(fish: { vx: number; vy: number }): string {
  const speed = Math.hypot(fish.vx, fish.vy) || 1;
  if (Math.abs(fish.vy) / speed < 0.55) return "-";
  return fish.vx * fish.vy > 0 ? "/" : "\\";
}

/** 小鱼群：每格一条鱼，按亮度分档绘制；被生物占据的格子让给生物 */
function drawFish(ctx: CanvasRenderingContext2D, world: OceanWorld, layer: FishLayer) {
  const { raster, fish, cellW, cellH } = world;
  const { cols, rows, flag } = raster;
  if (cols === 0 || rows === 0) return;

  if (layer.stamp.length !== flag.length) {
    layer.stamp = new Uint32Array(flag.length);
    layer.glyphs = new Array<string>(flag.length).fill("-");
  }
  const frame = ++layer.frame;
  for (const bucket of layer.buckets) bucket.length = 0;

  for (const f of fish) {
    const c = Math.floor(f.x / cellW);
    const r = Math.floor(f.y / cellH);
    if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
    const i = r * cols + c;
    if (layer.stamp[i] === frame || flag[i]) continue;
    layer.stamp[i] = frame;
    layer.glyphs[i] = fishGlyph(f);

    // 远的鱼更淡，急转或受惊时闪一下
    const glint = clamp(Math.abs(f.turn) / 3.5, 0, 1);
    const brightness = 0.3 + (0.4 * (f.depth - 0.55)) / 0.45 + 0.3 * Math.max(glint, f.alarm);
    layer.buckets[clamp(Math.floor(brightness * FISH_ALPHAS.length), 0, FISH_ALPHAS.length - 1)].push(i);
  }

  ctx.font = `600 ${Math.round(cellH * 0.74)}px ${FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let b = 0; b < layer.buckets.length; b += 1) {
    const bucket = layer.buckets[b];
    if (bucket.length === 0) continue;
    ctx.fillStyle = `rgba(${FISH_RGB}, ${FISH_ALPHAS[b]})`;
    for (const i of bucket) {
      ctx.fillText(layer.glyphs[i], (i % cols) * cellW + cellW / 2, ((i / cols) | 0) * cellH + cellH / 2 + 1);
    }
  }
}

/** 字符明暗：受光面稀疏且淡，背光面密集且深；边缘格按覆盖度做抗锯齿 */
function glyphIntensity(flag: number, shade: number, depth: number): number {
  const base = 0.45 + 0.3 * depth;
  switch (flag) {
    case FLAG_EDGE:
      return base * (0.35 + 0.45 * shade);
    case FLAG_FIN:
      return base * 0.85;
    case FLAG_RIDGE:
      return base * 0.5;
    case FLAG_EYE:
      return Math.min(1, base * 1.4);
    case FLAG_MARK:
      return Math.min(1, base * 1.25);
    case FLAG_SPOT:
    case FLAG_FLECK:
      return base * 0.5;
    default:
      return base * (0.6 + 0.5 * (1 - shade));
  }
}

function creatureGlyph(flag: number, shade: number, key: number): string {
  const pick = (set: string) => set[(key >>> 8) % set.length];
  switch (flag) {
    case FLAG_EDGE:
      return shade >= 0.5 ? pick(EDGE_HEAVY) : pick(EDGE_LIGHT);
    case FLAG_FIN:
      return pick(FIN_GLYPHS);
    case FLAG_RIDGE:
      return pick(RIDGE_GLYPHS);
    case FLAG_EYE:
      return "o";
    case FLAG_MARK:
      return pick(MARK_GLYPHS);
    case FLAG_SPOT:
      return pick(SPOT_GLYPHS);
    case FLAG_FLECK:
      return pick(FLECK_GLYPHS);
    default: {
      const jitter = ((key >>> 4) % 3) - 1;
      return SKIN_RAMP[clamp(Math.floor((1 - shade) * 8.99) + jitter, 0, SKIN_RAMP.length - 1)];
    }
  }
}

/**
 * 大型生物：逐格绘制光栅化出来的字符，按物种与透明度分档，减少 fillStyle 切换。
 * 字符尽量撑满格子，密排之后剪影才由字符本身连出来。
 */
function drawCreatures(ctx: CanvasRenderingContext2D, world: OceanWorld, layers: RenderLayers) {
  const { cols, cellW, cellH, flag, shade, key, depth, kind } = world.raster;
  if (cols === 0) return;

  const { glyphBuckets } = layers;
  for (const bucket of glyphBuckets) bucket.length = 0;

  for (let i = 0; i < flag.length; i += 1) {
    const cellFlag = flag[i];
    if (!cellFlag) continue;
    const level = clamp(
      Math.floor(glyphIntensity(cellFlag, shade[i], depth[i]) * LEVELS),
      0,
      LEVELS - 1
    );
    glyphBuckets[kind[i] * LEVELS + level].push(i);
  }

  ctx.font = `700 ${Math.round(cellH * 0.92)}px ${FONT_FAMILY}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let b = 0; b < glyphBuckets.length; b += 1) {
    const bucket = glyphBuckets[b];
    if (bucket.length === 0) continue;
    ctx.fillStyle = layers.glyphStyles[b];
    for (const i of bucket) {
      ctx.fillText(
        creatureGlyph(flag[i], shade[i], key[i]),
        (i % cols) * cellW + cellW / 2,
        ((i / cols) | 0) * cellH + cellH / 2
      );
    }
  }
}

function renderWorld(ctx: CanvasRenderingContext2D, world: OceanWorld, layers: RenderLayers) {
  if (world.width <= 0 || world.height <= 0) return;

  ctx.clearRect(0, 0, world.width, world.height);
  drawSurface(ctx, world.scene);
  rasterizeOceanWorld(world);
  drawFish(ctx, world, layers.fish);
  drawCreatures(ctx, world, layers);
  drawSeabed(ctx, world.scene);
}

export function mountOceanCanvas(canvas: HTMLCanvasElement): () => void {
  if (mountedCanvases.has(canvas)) {
    return () => {};
  }
  mountedCanvases.add(canvas);

  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};

  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointer: OceanPointer = { x: 0, y: 0, active: false };
  const layers = createRenderLayers();

  let world = createOceanWorld(window.innerWidth, window.innerHeight);
  let rafId = 0;
  let lastTimestamp = 0;
  let settled = false;

  const syncSize = () => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    resizeOceanWorld(world, width, height);
  };

  const stopLoop = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId);
      rafId = 0;
    }
    lastTimestamp = 0;
  };

  const tick = (timestamp: number) => {
    if (document.hidden || motionQuery.matches) {
      rafId = 0;
      return;
    }

    const dt = lastTimestamp === 0 ? 0.016 : (timestamp - lastTimestamp) / 1000;
    lastTimestamp = timestamp;
    stepOceanWorld(world, dt, pointer);
    renderWorld(ctx, world, layers);
    rafId = window.requestAnimationFrame(tick);
  };

  const startOrDrawStatic = () => {
    stopLoop();
    if (motionQuery.matches && !settled) {
      // 关闭动效时先让鱼群游开，再只画一帧
      settleOceanWorld(world);
      settled = true;
    }
    renderWorld(ctx, world, layers);
    if (!document.hidden && !motionQuery.matches) {
      rafId = window.requestAnimationFrame(tick);
    }
  };

  const handlePointerMove = (event: PointerEvent) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.active = true;
  };

  const handlePointerLeave = () => {
    pointer.active = false;
  };

  const handleResize = () => {
    syncSize();
    renderWorld(ctx, world, layers);
  };

  const handleVisibilityChange = () => {
    if (document.hidden) {
      stopLoop();
    } else {
      startOrDrawStatic();
    }
  };

  const handleMotionChange = () => {
    startOrDrawStatic();
  };

  syncSize();
  startOrDrawStatic();

  window.addEventListener("pointermove", handlePointerMove, { passive: true });
  window.addEventListener("pointerleave", handlePointerLeave, { passive: true });
  window.addEventListener("resize", handleResize, { passive: true });
  document.addEventListener("visibilitychange", handleVisibilityChange);
  motionQuery.addEventListener("change", handleMotionChange);

  return () => {
    stopLoop();
    window.removeEventListener("pointermove", handlePointerMove);
    window.removeEventListener("pointerleave", handlePointerLeave);
    window.removeEventListener("resize", handleResize);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
    motionQuery.removeEventListener("change", handleMotionChange);
    mountedCanvases.delete(canvas);
  };
}

export function initOceanBackground() {
  const canvas = document.querySelector<HTMLCanvasElement>("[data-ocean-canvas]");
  if (!canvas) return;
  mountOceanCanvas(canvas);
}

if (typeof window !== "undefined") {
  initOceanBackground();
  document.addEventListener("astro:page-load", initOceanBackground);
}
