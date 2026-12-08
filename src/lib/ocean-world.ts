import { clamp, createSeededRandom } from "./ocean-math";
import {
  createOceanScene,
  resizeOceanScene,
  stepOceanScene,
  type OceanPointer,
  type OceanSceneState
} from "./ocean-engine";
import { createOceanRaster, rasterizeCreatures, type OceanRaster } from "./ocean-raster";
import { createSchool, resizeSchool, stepSchool, type OceanFish } from "./ocean-school";
import { createCreatures, resizeCreatures, stepCreatures, type OceanCreature } from "./ocean-spine";

/**
 * 背景世界：脊柱驱动的大型生物 + boids 小鱼群 + 海面/海床/气泡等布景。
 * 这里只做状态与推进，绘制在 scripts/ocean-background.ts。
 */
export type OceanWorld = {
  width: number;
  height: number;
  compact: boolean;
  cellW: number;
  cellH: number;
  cols: number;
  rows: number;
  time: number;
  rand: () => number;
  raster: OceanRaster;
  creatures: OceanCreature[];
  fish: OceanFish[];
  scene: OceanSceneState;
};

/** 字符格尺寸：格子越小轮廓越细腻，背景也越退后 */
export function oceanGrid(width: number, height: number) {
  const cellW = clamp(Math.round(Math.max(0, width) / 200), 6, 7);
  const cellH = Math.round(cellW * 1.45);
  return {
    cellW,
    cellH,
    cols: Math.ceil(Math.max(0, width) / cellW),
    rows: Math.ceil(Math.max(0, height) / cellH)
  };
}

export function createOceanWorld(width: number, height: number, seed = 20261208): OceanWorld {
  const grid = oceanGrid(width, height);
  const rand = createSeededRandom(seed);
  const compact = width > 0 && width < 640;

  return {
    width: Math.max(0, width),
    height: Math.max(0, height),
    compact,
    ...grid,
    time: 0,
    rand,
    raster: createOceanRaster(grid.cols, grid.rows, grid.cellW, grid.cellH),
    creatures: createCreatures(width, height, rand, compact),
    fish: createSchool(width, height, grid.cellW, grid.cellH, rand, compact),
    scene: createOceanScene(width, height, seed)
  };
}

export function resizeOceanWorld(world: OceanWorld, width: number, height: number): void {
  const prevWidth = world.width;
  const prevHeight = world.height;
  const nextWidth = Math.max(0, width);
  const nextHeight = Math.max(0, height);
  const grid = oceanGrid(nextWidth, nextHeight);

  world.width = nextWidth;
  world.height = nextHeight;
  world.compact = nextWidth > 0 && nextWidth < 640;
  world.cellW = grid.cellW;
  world.cellH = grid.cellH;
  world.cols = grid.cols;
  world.rows = grid.rows;
  if (world.raster.cols !== grid.cols || world.raster.rows !== grid.rows) {
    world.raster = createOceanRaster(grid.cols, grid.rows, grid.cellW, grid.cellH);
  }

  resizeCreatures(world.creatures, prevWidth, prevHeight, nextWidth, nextHeight);
  resizeSchool(world.fish, prevWidth, prevHeight, nextWidth, nextHeight);
  world.scene = resizeOceanScene(world.scene, nextWidth, nextHeight);
}

export function stepOceanWorld(world: OceanWorld, dtSeconds: number, pointer: OceanPointer): void {
  const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, 0.1);
  if (dt === 0) return;
  world.time += dt;
  const env = { width: world.width, height: world.height, time: world.time, pointer };

  stepCreatures(world.creatures, dt, env, world.rand);
  stepSchool(
    world.fish,
    dt,
    {
      ...env,
      cellW: world.cellW,
      cellH: world.cellH,
      creatures: world.creatures
    },
    world.rand
  );
  world.scene = stepOceanScene(world.scene, dt, pointer);
}

/** 先空跑一段时间，让鱼群和生物进入自然状态（用于静态帧） */
export function settleOceanWorld(world: OceanWorld, seconds = 4): void {
  const steps = Math.round(seconds * 60);
  const idle: OceanPointer = { x: 0, y: 0, active: false };
  for (let i = 0; i < steps; i += 1) {
    stepOceanWorld(world, 1 / 60, idle);
  }
}

/** 把当前帧的大型生物光栅化进字符格，绘制前调用 */
export function rasterizeOceanWorld(world: OceanWorld): void {
  rasterizeCreatures(world.raster, world.creatures, world.time);
}
