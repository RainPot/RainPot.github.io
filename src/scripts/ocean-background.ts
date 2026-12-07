import { getOceanSpriteById } from "../lib/ocean-creatures";
import {
  buildSeabedLine,
  buildSurfaceWaveLine,
  createOceanScene,
  resizeOceanScene,
  selectSpriteFrame,
  stepOceanScene,
  type OceanPointer,
  type OceanSceneState
} from "../lib/ocean-engine";

const FONT_FAMILY = '"JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const mountedCanvases = new WeakSet<HTMLCanvasElement>();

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

function renderScene(ctx: CanvasRenderingContext2D, state: OceanSceneState) {
  const { width, height, time } = state;
  if (width <= 0 || height <= 0) return;

  ctx.clearRect(0, 0, width, height);

  // 顶部海面波纹字符带
  const waveFontSize = state.compact ? 11 : 13;
  const charWidth = waveFontSize * 0.6;
  const waveCols = Math.ceil(width / charWidth) + 2;
  const surfaceLine = buildSurfaceWaveLine(waveCols, time);
  const subSurfaceLine = buildSurfaceWaveLine(waveCols, time + 1.8);
  drawAsciiLines(ctx, [surfaceLine], 0, 6, waveFontSize, "#5aa2de", 0.34);
  drawAsciiLines(ctx, [subSurfaceLine], -4, 20, waveFontSize - 1, "#83beef", 0.2);

  // 按景深从远到近绘制游动生物
  const layerOrder = ["far", "mid", "near"] as const;
  for (const layer of layerOrder) {
    for (const swimmer of state.swimmers) {
      if (swimmer.layer !== layer) continue;
      const sprite = getOceanSpriteById(swimmer.spriteId);
      const frame = selectSpriteFrame(sprite, swimmer.facing, swimmer.phase);
      const bobY = Math.sin(time * swimmer.bobFreq + swimmer.phase) * swimmer.bobAmp;
      drawAsciiLines(
        ctx,
        frame,
        swimmer.x + swimmer.offsetX,
        swimmer.y + bobY + swimmer.offsetY,
        swimmer.fontSize,
        swimmer.color,
        swimmer.opacity
      );
    }
  }

  // 海床基线与珊瑚、海草
  const seabedFontSize = state.compact ? 11 : 13;
  const seabedCols = Math.ceil(width / (seabedFontSize * 0.6)) + 2;
  const seabedY = height - 18;
  drawAsciiLines(ctx, [buildSeabedLine(seabedCols)], 0, seabedY, seabedFontSize, "#3c86c4", 0.36);

  for (const item of state.floorItems) {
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
  for (const bubble of state.bubbles) {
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

export function mountOceanCanvas(canvas: HTMLCanvasElement): () => void {
  if (mountedCanvases.has(canvas)) {
    return () => {};
  }
  mountedCanvases.add(canvas);

  const ctx = canvas.getContext("2d");
  if (!ctx) return () => {};

  const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointer: OceanPointer = { x: 0, y: 0, active: false };

  let width = window.innerWidth;
  let height = window.innerHeight;
  let state = createOceanScene(width, height);
  let rafId = 0;
  let lastTimestamp = 0;

  const syncSize = () => {
    width = window.innerWidth;
    height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    state = resizeOceanScene(state, width, height);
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
    state = stepOceanScene(state, dt, pointer);
    renderScene(ctx, state);
    rafId = window.requestAnimationFrame(tick);
  };

  const startOrDrawStatic = () => {
    stopLoop();
    renderScene(ctx, state);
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
    renderScene(ctx, state);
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
