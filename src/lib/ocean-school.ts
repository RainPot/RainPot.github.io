import { angleDiff, clamp, oceanCurrent } from "./ocean-math";
import { SPINE_NODES, type OceanCreature } from "./ocean-spine";

/**
 * 小鱼群：Reynolds boids（分离 / 对齐 / 聚合），
 * 会躲开大型生物的前半身和鼠标，恐慌会在鱼群内部扩散。
 */
export type OceanFish = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  species: number;
  /** 0 平静 → 1 惊慌，会传给邻居 */
  alarm: number;
  /** 摆尾相位 */
  phase: number;
  /** 平滑后的角速度（rad/s），急转时鳞片反光 */
  turn: number;
  /** 0.55 远 → 1 近 */
  depth: number;
  /** 鱼群卷成诱饵球时的旋转方向 */
  millDir: 1 | -1;
};

export type OceanSchoolSpecies = {
  name: string;
  cruise: number;
  maxSpeed: number;
  minSpeed: number;
  schoolSize: [number, number];
  /** 个体间距，单位是字符格（x, y），保证每条鱼独占一格 */
  spacing: [number, number];
  align: number;
  cohesion: number;
  jitter: number;
  /** 绕局部中心的切向牵引，大于 0 时鱼群会卷成旋转的球 */
  mill: number;
  /** 纵向阻尼：真实鱼群基本平游 */
  verticalDrag: number;
  weight: number;
};

export const SCHOOL_SPECIES: OceanSchoolSpecies[] = [
  {
    name: "沙丁鱼",
    cruise: 36,
    maxSpeed: 64,
    minSpeed: 18,
    schoolSize: [12, 20],
    spacing: [1.8, 1.1],
    align: 1.6,
    cohesion: 1.6,
    jitter: 40,
    mill: 70,
    verticalDrag: 0.5,
    weight: 3
  },
  {
    name: "鳀鱼",
    cruise: 46,
    maxSpeed: 78,
    minSpeed: 22,
    schoolSize: [14, 22],
    spacing: [1.5, 1.0],
    align: 3.2,
    cohesion: 0.45,
    jitter: 30,
    mill: 0,
    verticalDrag: 1.4,
    weight: 3
  },
  {
    name: "银汉鱼",
    cruise: 40,
    maxSpeed: 70,
    minSpeed: 20,
    schoolSize: [8, 14],
    spacing: [2.0, 1.1],
    align: 2.4,
    cohesion: 1.1,
    jitter: 35,
    mill: 0,
    verticalDrag: 1.6,
    weight: 2
  }
];

export type OceanSchoolEnv = {
  width: number;
  height: number;
  time: number;
  cellW: number;
  cellH: number;
  pointer: { x: number; y: number; active: boolean };
  creatures: readonly OceanCreature[];
};

const SEPARATION_K = 420;
const ALIGN_K = 1.4;
const COHESION_K = 1;
const FLEE_K = 1100;
/** 正后方约 53° 是视野盲区 */
const BLIND_COS = -0.6;
const TOTAL_WEIGHT = SCHOOL_SPECIES.reduce((sum, item) => sum + item.weight, 0);

function pickSpecies(rand: () => number): number {
  let r = rand() * TOTAL_WEIGHT;
  for (let i = 0; i < SCHOOL_SPECIES.length; i += 1) {
    r -= SCHOOL_SPECIES[i].weight;
    if (r <= 0) return i;
  }
  return 0;
}

export function schoolSize(width: number, height: number, compact: boolean): number {
  const area = Math.max(0, width) * Math.max(0, height);
  return compact
    ? clamp(Math.round(area / 9000), 16, 60)
    : clamp(Math.round(area / 5200), 36, 150);
}

export function createSchool(
  width: number,
  height: number,
  cellW: number,
  cellH: number,
  rand: () => number,
  compact = width < 640
): OceanFish[] {
  const total = schoolSize(width, height, compact);
  const fish: OceanFish[] = [];

  while (fish.length < total) {
    const species = pickSpecies(rand);
    const sp = SCHOOL_SPECIES[species];
    const size = Math.min(
      Math.floor(sp.schoolSize[0] + rand() * (sp.schoolSize[1] - sp.schoolSize[0] + 1)),
      total - fish.length
    );
    const millDir: 1 | -1 = rand() < 0.5 ? 1 : -1;
    const cx = width * (0.06 + rand() * 0.88);
    const cy = height * (0.08 + rand() * 0.84);
    // 鱼群以平游为主，初始朝向集中在水平方向
    const dir = (rand() < 0.5 ? 0 : Math.PI) + (rand() - 0.5);
    const spreadX = sp.spacing[0] * cellW * Math.sqrt(size);
    const spreadY = sp.spacing[1] * cellH * Math.sqrt(size) * 0.6;

    for (let k = 0; k < size; k += 1) {
      fish.push({
        x: cx + (rand() * 2 - 1) * spreadX,
        y: cy + (rand() * 2 - 1) * spreadY,
        vx: Math.cos(dir) * sp.cruise,
        vy: Math.sin(dir) * sp.cruise,
        species,
        alarm: 0,
        phase: rand() * Math.PI * 2,
        turn: 0,
        depth: 0.55 + rand() * 0.45,
        millDir
      });
    }
  }

  return fish;
}

export function resizeSchool(
  fish: OceanFish[],
  prevWidth: number,
  prevHeight: number,
  width: number,
  height: number
): void {
  const scaleX = prevWidth > 0 && width > 0 ? width / prevWidth : 1;
  const scaleY = prevHeight > 0 && height > 0 ? height / prevHeight : 1;
  for (const f of fish) {
    f.x = clamp(f.x * scaleX, -60, width + 60);
    f.y = clamp(f.y * scaleY, -60, height + 60);
  }
}

export function stepSchool(
  fish: OceanFish[],
  dtSeconds: number,
  env: OceanSchoolEnv,
  rand: () => number
): void {
  const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, 0.1);
  if (dt === 0) return;

  const { width: W, height: H, time, pointer, creatures, cellW, cellH } = env;
  const perception = Math.max(cellH * 3, cellW * 5.5);
  const perception2 = perception * perception;
  const foreignSep = cellW * 3;
  const calmDecay = Math.exp(-dt * 0.7);
  const contagion = Math.min(1, dt * 6);
  const current = { x: 0, y: 0 };

  for (let i = 0; i < fish.length; i += 1) {
    const f = fish[i];
    const sp = SCHOOL_SPECIES[f.species];
    // 受惊的鱼想要更多空间：鱼群在大鱼周围炸开，威胁过去后再合拢
    const spread = 1 + 1.8 * f.alarm;
    const sepX = sp.spacing[0] * cellW * spread;
    const sepY = sp.spacing[1] * cellH * spread;

    const speed = Math.hypot(f.vx, f.vy) || 1;
    const hx = f.vx / speed;
    const hy = f.vy / speed;

    let ax = 0;
    let ay = 0;
    let sx = 0;
    let sy = 0;
    let avx = 0;
    let avy = 0;
    let cx = 0;
    let cy = 0;
    let n = 0;
    let neighbourAlarm = 0;

    for (let j = 0; j < fish.length; j += 1) {
      if (j === i) continue;
      const o = fish[j];
      const dx = o.x - f.x;
      const dy = o.y - f.y;
      const d2 = dx * dx + dy * dy;
      if (d2 >= perception2 || d2 < 1e-6) continue;
      const d = Math.sqrt(d2);
      // 正后方是盲区
      if ((dx * hx + dy * hy) / d <= BLIND_COS) continue;

      // 椭圆形个体空间：横向宽、纵向窄
      const qx = dx / sepX;
      const qy = dy / sepY;
      const q2 = qx * qx + qy * qy;
      if (q2 < 1) {
        const q = Math.sqrt(q2) || 1e-3;
        const k = (1 - q) / q;
        sx -= qx * k;
        sy -= qy * k;
      }

      if (o.species === f.species) {
        avx += o.vx;
        avy += o.vy;
        cx += dx;
        cy += dy;
        n += 1;
      } else if (d < foreignSep) {
        // 不同鱼种各自成群
        const k = ((1 - d / foreignSep) / d) * 0.6;
        sx -= dx * k;
        sy -= dy * k;
      }
      if (o.alarm > neighbourAlarm) neighbourAlarm = o.alarm;
    }

    ax += sx * SEPARATION_K;
    ay += sy * SEPARATION_K;
    if (n > 0) {
      const alignK = ALIGN_K * sp.align;
      const cohesionK = COHESION_K * sp.cohesion * (1 - 0.8 * f.alarm);
      ax += (avx / n - f.vx) * alignK + (cx / n) * cohesionK;
      ay += (avy / n - f.vy) * alignK + (cy / n) * cohesionK;
      if (sp.mill > 0) {
        // 绕局部中心旋转，鱼群卷成诱饵球
        const cl = Math.hypot(cx, cy) || 1;
        ax += (-cy / cl) * f.millDir * sp.mill * (1 - f.alarm);
        ay += (cx / cl) * f.millDir * sp.mill * (1 - f.alarm);
      }
    }

    // 躲开大型生物：距离取到它前半身最近的一点，身体两侧也会留出余量
    let fear = 0;
    for (const creature of creatures) {
      const fearRange = creature.length * 0.6 + 60;
      const nodes = creature.nodes;
      let best = Infinity;
      let bx = 0;
      let by = 0;
      for (let k = 0; k <= 12 && k < SPINE_NODES; k += 3) {
        const nx = nodes[k * 2];
        const ny = nodes[k * 2 + 1];
        const d2 = (f.x - nx) ** 2 + (f.y - ny) ** 2;
        if (d2 < best) {
          best = d2;
          bx = nx;
          by = ny;
        }
      }
      const d = Math.sqrt(best);
      if (d >= fearRange || d < 1e-3) continue;
      let w = 1 - d / fearRange;
      w *= w;
      const awayX = (f.x - bx) / d;
      const awayY = (f.y - by) / d;
      // 喷泉效应：从大鱼前进方向的哪一侧就往哪一侧闪
      const shx = Math.cos(creature.heading);
      const shy = Math.sin(creature.heading);
      const side = shx * (f.y - nodes[1]) - shy * (f.x - nodes[0]) >= 0 ? 1 : -1;
      ax += (awayX * 0.7 - shy * side * 0.9) * FLEE_K * w;
      ay += (awayY * 0.7 + shx * side * 0.9) * FLEE_K * w;
      fear = Math.max(fear, Math.sqrt(w));
    }

    if (pointer.active) {
      const pointerRange = 130;
      const dx = f.x - pointer.x;
      const dy = f.y - pointer.y;
      const d = Math.hypot(dx, dy);
      if (d < pointerRange && d > 1e-3) {
        const w = (1 - d / pointerRange) ** 2;
        ax += (dx / d) * FLEE_K * w;
        ay += (dy / d) * FLEE_K * w;
        fear = Math.max(fear, Math.sqrt(w) * 0.8);
      }
    }

    // 恐慌：直接威胁会拉满，邻居之间逐跳衰减传播，自己也会慢慢平复
    let alarm = Math.max(f.alarm * calmDecay, fear);
    const relayed = neighbourAlarm * 0.86;
    if (relayed > alarm) alarm += (relayed - alarm) * contagion;
    f.alarm = alarm;

    // 软边界
    const margin = 36;
    if (f.x < margin) ax += (margin - f.x) * 7;
    else if (f.x > W - margin) ax -= (f.x - (W - margin)) * 7;
    if (f.y < margin) ay += (margin - f.y) * 7;
    else if (f.y > H - margin) ay -= (f.y - (H - margin)) * 7;

    // 洋流与个体的小躁动
    oceanCurrent(f.x, f.y, time, current);
    ax += current.x * 0.5 + (rand() - 0.5) * sp.jitter;
    ay += current.y * 0.5 + (rand() - 0.5) * sp.jitter;
    // 除逃命外尽量平游
    ay -= f.vy * sp.verticalDrag * (1 - 0.7 * f.alarm);

    // 向偏好速度靠拢，越恐慌游得越快
    const preferred = sp.cruise * (1 + 1.3 * f.alarm);
    ax += (preferred - speed) * hx * 1.6;
    ay += (preferred - speed) * hy * 1.6;

    const before = Math.atan2(f.vy, f.vx);
    f.vx += ax * dt;
    f.vy += ay * dt;
    const maxSpeed = sp.maxSpeed * (1 + 1.8 * f.alarm);
    const s = Math.hypot(f.vx, f.vy);
    if (s > maxSpeed) {
      f.vx *= maxSpeed / s;
      f.vy *= maxSpeed / s;
    } else if (s < sp.minSpeed && s > 1e-3) {
      f.vx *= sp.minSpeed / s;
      f.vy *= sp.minSpeed / s;
    }
    f.turn += (angleDiff(before, Math.atan2(f.vy, f.vx)) / dt - f.turn) * Math.min(1, dt * 8);
    f.phase += dt * (7 + Math.hypot(f.vx, f.vy) * 0.12);
    f.x = clamp(f.x + f.vx * dt, -60, W + 60);
    f.y = clamp(f.y + f.vy * dt, -60, H + 60);
  }
}
