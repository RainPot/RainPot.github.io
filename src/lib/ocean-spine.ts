import { angleDiff, clamp, TAU } from "./ocean-math";
import { getOceanShape, type OceanCreatureId } from "./ocean-species";

/** 脊柱节点数：吻端在前，尾端在后 */
export const SPINE_NODES = 20;
/** 相邻两节之间允许的最大弯折角，防止身体对折 */
const MAX_BEND = 0.16;
/** 字符格是竖长条，竖直游动的身体会被拉瘦，所以让它们偏向平游 */
const LEVEL_BIAS = 0.35;

export type OceanCreature = {
  id: number;
  species: OceanCreatureId;
  length: number;
  /** 脊柱节点坐标：[x0, y0, x1, y1, ...] */
  nodes: Float32Array;
  heading: number;
  speed: number;
  /** 摆尾相位，驱动身体行波 */
  phase: number;
  /** 平滑后的角速度（rad/s），转弯时鳍会随之倾斜 */
  turn: number;
  wander: number;
  orbitDir: 1 | -1;
  orbitRadius: number;
  /** 0 远 → 1 近 */
  depth: number;
};

export type OceanCreatureEnv = {
  width: number;
  height: number;
  time: number;
  pointer: { x: number; y: number; active: boolean };
};

/** 登场阵容：size 是相对最大体型的比例，越小越远 */
export type OceanCastMember = { species: OceanCreatureId; size: number };

// 目前只让鲨鱼登场；鲸鱼、海龟、蝠鲼的造型仍留在 ocean-species 里，
// 想加回来只需在这里补一行
const DESKTOP_CAST: OceanCastMember[] = [
  { species: "shark", size: 1 },
  { species: "shark", size: 0.74 },
  { species: "shark", size: 0.58 }
];

const COMPACT_CAST: OceanCastMember[] = [
  { species: "shark", size: 0.85 },
  { species: "shark", size: 0.55 }
];

export function createCreatures(
  width: number,
  height: number,
  rand: () => number,
  compact = width < 640
): OceanCreature[] {
  const minSide = Math.max(1, Math.min(width, height));
  const baseLength = clamp(minSide * 0.48, 190, 470);
  const cast = compact ? COMPACT_CAST : DESKTOP_CAST;

  const creatures = cast.map((member, index) => {
    const length = baseLength * member.size;
    const orbitRadius = minSide * (0.28 + rand() * 0.12);
    const angle = (index / cast.length) * TAU + (rand() - 0.5) * 0.8;
    const orbitDir: 1 | -1 = index % 2 === 0 ? 1 : -1;
    const x = width / 2 + Math.cos(angle) * orbitRadius * (width / minSide) * 0.9;
    const y = height / 2 + Math.sin(angle) * orbitRadius;
    // 初始朝向取水平：字符格竖长，竖直的身体会被拉瘦，看不出体型
    const heading = (orbitDir > 0 ? 0 : Math.PI) + (rand() - 0.5) * 0.5;
    const nodes = new Float32Array(SPINE_NODES * 2);
    const seg = length / (SPINE_NODES - 1);
    for (let n = 0; n < SPINE_NODES; n += 1) {
      nodes[n * 2] = x - Math.cos(heading) * seg * n;
      nodes[n * 2 + 1] = y - Math.sin(heading) * seg * n;
    }

    const shape = getOceanShape(member.species);
    return {
      id: index + 1,
      species: member.species,
      length,
      nodes,
      heading,
      speed: shape.cruise * (length / 400),
      phase: rand() * TAU,
      turn: 0,
      wander: 0,
      orbitDir,
      orbitRadius,
      depth: clamp(member.size, 0, 1)
    };
  });

  // 体型小的（远的）排在前面，大的游在上层
  return creatures.sort((a, b) => a.length - b.length);
}

export function resizeCreatures(
  creatures: OceanCreature[],
  prevWidth: number,
  prevHeight: number,
  width: number,
  height: number
): void {
  const scaleX = prevWidth > 0 && width > 0 ? width / prevWidth : 1;
  const scaleY = prevHeight > 0 && height > 0 ? height / prevHeight : 1;
  for (const creature of creatures) {
    for (let k = 0; k < SPINE_NODES; k += 1) {
      creature.nodes[k * 2] *= scaleX;
      creature.nodes[k * 2 + 1] *= scaleY;
    }
    creature.orbitRadius *= Math.min(scaleX, scaleY);
  }
}

/**
 * 推进一步：漫游 + 绕场巡游 + 互相避让 + 让开鼠标 + 出画折返，
 * 吻端按限速转向前进，其余节点像链条一样被带着走。
 */
export function stepCreatures(
  creatures: OceanCreature[],
  dtSeconds: number,
  env: OceanCreatureEnv,
  rand: () => number
): void {
  const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, 0.1);
  if (dt === 0) return;

  const { width, height, time, pointer } = env;
  const minSide = Math.max(1, Math.min(width, height));
  const cx = width / 2;
  const cy = height / 2;

  for (const creature of creatures) {
    const shape = getOceanShape(creature.species);
    const L = creature.length;
    const nodes = creature.nodes;
    const hx = nodes[0];
    const hy = nodes[1];

    // 惯性
    let dx = Math.cos(creature.heading);
    let dy = Math.sin(creature.heading);

    // 漫游：吻端前方一个缓慢漂移的方向偏移
    creature.wander = clamp(creature.wander + (rand() - 0.5) * dt * 3.2, -1.1, 1.1);
    dx += Math.cos(creature.heading + creature.wander) * 0.45;
    dy += Math.sin(creature.heading + creature.wander) * 0.45;

    // 巡游：绕画面中心走一条松散的环线
    const rx = (hx - cx) / (width / minSide || 1);
    const ry = hy - cy;
    const r = Math.hypot(rx, ry) || 1;
    const radius = creature.orbitRadius * (1 + 0.15 * Math.sin(time * 0.05 + creature.id));
    const radial = clamp((radius - r) / radius, -1, 1);
    dx += ((-ry / r) * creature.orbitDir + (rx / r) * radial * 0.9) * 0.55;
    dy += ((rx / r) * creature.orbitDir + (ry / r) * radial * 0.9) * 0.55;

    // 给其他生物让出空间
    for (const other of creatures) {
      if (other === creature) continue;
      for (let k = 0; k < SPINE_NODES; k += 4) {
        const ox = hx - other.nodes[k * 2];
        const oy = hy - other.nodes[k * 2 + 1];
        const d = Math.hypot(ox, oy);
        const range = (L + other.length) * 0.45;
        if (d < range && d > 1e-3) {
          const w = (1 - d / range) * 3;
          dx += (ox / d) * w;
          dy += (oy / d) * w;
        }
      }
    }

    // 鼠标靠近时缓缓让开
    if (pointer.active) {
      const pointerRange = L * 0.45 + 80;
      const px = hx - pointer.x;
      const py = hy - pointer.y;
      const d = Math.hypot(px, py);
      if (d < pointerRange && d > 1e-3) {
        const w = (1 - d / pointerRange) * 1.8;
        dx += (px / d) * w;
        dy += (py / d) * w;
      }
    }

    // 吻端出画后折返，身体偶尔会探出画外但不会游走不归
    const over = Math.max(-hx, hx - width, -hy, hy - height);
    if (over > -L * 0.05) {
      const w = clamp((over + L * 0.05) / (L * 0.35), 0, 1) * 3.5;
      const toX = cx - hx;
      const toY = cy - hy;
      const d = Math.hypot(toX, toY) || 1;
      dx += (toX / d) * w;
      dy += (toY / d) * w;
    }

    // 大型生物不能原地掉头：转弯半径随速度变大
    const desired = Math.atan2(dy * LEVEL_BIAS, dx);
    const agility = Math.min(shape.agility, creature.speed / (L * 0.22));
    const maxTurn = agility * dt;
    const turned = clamp(angleDiff(creature.heading, desired), -maxTurn, maxTurn);
    creature.heading += turned;
    creature.turn += (turned / dt - creature.turn) * Math.min(1, dt * 3);

    const cruise = shape.cruise * (L / 400);
    creature.speed += (cruise - creature.speed) * Math.min(1, dt * 1.1);
    creature.phase += dt * (shape.beat + creature.speed / 24);

    nodes[0] += Math.cos(creature.heading) * creature.speed * dt;
    nodes[1] += Math.sin(creature.heading) * creature.speed * dt;

    // 逐节跟随：每节只相对上一节偏转有限角度，身体最多弯成 C 形
    const seg = L / (SPINE_NODES - 1);
    let prevAngle = creature.heading + Math.PI;
    for (let k = 1; k < SPINE_NODES; k += 1) {
      const px = nodes[(k - 1) * 2];
      const py = nodes[(k - 1) * 2 + 1];
      let angle = Math.atan2(nodes[k * 2 + 1] - py, nodes[k * 2] - px);
      angle = prevAngle + clamp(angleDiff(prevAngle, angle), -MAX_BEND, MAX_BEND);
      nodes[k * 2] = px + Math.cos(angle) * seg;
      nodes[k * 2 + 1] = py + Math.sin(angle) * seg;
      prevAngle = angle;
    }
  }
}
