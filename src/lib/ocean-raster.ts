import { clamp, hash3, smoothstep } from "./ocean-math";
import {
  getOceanShape,
  OCEAN_CREATURE_IDS,
  shapeReach,
  type OceanCreatureShape,
  type OceanMarking
} from "./ocean-species";
import { SPINE_NODES, type OceanCreature } from "./ocean-spine";

/**
 * 把脊柱 + 造型轮廓光栅化成字符格：
 * 每个格子先取中心点，再补 4 个子采样点判断覆盖度，
 * 完全覆盖的格子按明暗选字符，边缘格子用淡字符做抗锯齿。
 */
export const FLAG_BODY = 1;
export const FLAG_EDGE = 2;
export const FLAG_FIN = 3;
export const FLAG_RIDGE = 4;
export const FLAG_EYE = 5;
export const FLAG_MARK = 6;
export const FLAG_SPOT = 7;
export const FLAG_FLECK = 8;

export type OceanRaster = {
  cols: number;
  rows: number;
  cellW: number;
  cellH: number;
  /** 每格命中的部位，0 表示空 */
  flag: Uint8Array;
  /** 明暗 0..1；边缘格存的是覆盖度 */
  shade: Float32Array;
  /** 锚定在皮肤上的随机键，字符随身体一起游动而不闪烁 */
  key: Uint32Array;
  depth: Float32Array;
  /** 物种下标 */
  kind: Uint8Array;
};

export function createOceanRaster(
  cols: number,
  rows: number,
  cellW: number,
  cellH: number
): OceanRaster {
  const n = Math.max(0, cols) * Math.max(0, rows);
  return {
    cols,
    rows,
    cellW,
    cellH,
    flag: new Uint8Array(n),
    shade: new Float32Array(n),
    key: new Uint32Array(n),
    depth: new Float32Array(n),
    kind: new Uint8Array(n)
  };
}

// 子采样点偏移（4 组 x/y）
const SUBSAMPLES = [0.25, 0.3, 0.75, 0.3, 0.25, 0.72, 0.75, 0.72];

// 当前生物的渲染用脊柱与弧长，避免逐采样分配内存
const spine = new Float32Array(SPINE_NODES * 2);
const arc = new Float32Array(SPINE_NODES);
let arcTotal = 1;
let shape: OceanCreatureShape = getOceanShape("shark");
let cellW = 12;
let cellH = 18;
let finFlex = 1;
let bank = 0;
let hitFlag = 0;
let hitShade = 0;
let hitS = 0;
let hitV = 0;
let hitDist = 0;
/** 最近一次采样命中的脊柱段下标，子采样只在它附近找 */
let hitK = 0;

function inTriangle(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): boolean {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/** 尾叶内部判定：s 沿身体，r 为该侧离脊线的距离，均为体长比例 */
function inLobe(s: number, r: number, lobe: { tipS: number; tipR: number; lead: number; trail: number }): boolean {
  if (r < 0 || r > lobe.tipR) return false;
  const k = r / lobe.tipR;
  const lead = lobe.lead + (lobe.tipS - lobe.lead) * k;
  const trail = lobe.trail + (lobe.tipS - lobe.trail) * k * k;
  return s >= lead && s <= trail;
}

/** 浅色斑点：晶格大小跟着字符格走，保证每个斑点正好落在一格里 */
function spotted(s: number, v: number, L: number): number {
  if (s < 0.03 || s > 0.84) return 0;
  const head = s < 0.2;
  const pu = cellW * (head ? 1.5 : 1.9);
  const pv = cellH * (head ? 1.15 : 1.45);
  const gu = (s * L) / pu;
  const gv = v / pv;
  const cu = Math.floor(gu);
  const cv = Math.floor(gv);
  // 随机留空，避免看起来像规整的网格
  if (hash3(cu, cv, 29) < 0.14) return 0;
  const du = (gu - cu - 0.25 - 0.5 * hash3(cu, cv, 5)) * pu;
  const dv = (gv - cv - 0.25 - 0.5 * hash3(cu, cv, 17)) * pv;
  const r = head ? 3.2 : 4.1;
  if (du * du + dv * dv >= r * r) return 0;
  return head ? FLAG_FLECK : FLAG_SPOT;
}

function markingFlag(marking: OceanMarking, s: number, v: number, L: number, across: number): number {
  switch (marking) {
    case "bars": {
      // 背上的波状横纹，向头部渐隐
      if (s < 0.2 || s > 0.9 || across > 0.85) return 0;
      const wobble = 0.35 * Math.sin((v / L) * 25 + s * 5);
      const bar = Math.sin(s * Math.PI * 2 * 9 + wobble);
      return bar > 0.65 - 0.5 * smoothstep(0.2, 0.42, s) + 0.4 * smoothstep(0.8, 0.9, s)
        ? FLAG_MARK
        : 0;
    }
    case "spots":
      return spotted(s, v, L);
    case "scutes": {
      // 背甲盾片：横向环纹加一条脊线
      if (s < 0.16 || s > 0.88) return 0;
      const ring = Math.abs(((s * 7) % 1) - 0.5) > 0.41;
      return ring || across < 0.07 ? FLAG_MARK : 0;
    }
    default:
      return 0;
  }
}

/**
 * 判断一个点落在当前生物的哪个部位。
 * 身体坐标：s 沿脊柱（0 吻端 → 1 尾端），v 为离脊线的带符号距离。
 * from/to 限定搜索的脊柱段范围：格心已经定位过最近段，
 * 同一格内的子采样点只需在附近几段里找，省掉大部分重复计算。
 */
function sampleCreature(px: number, py: number, L: number, from = 0, to = SPINE_NODES - 2): boolean {
  let best = Infinity;
  let bestS = 0;
  let bestSign = 1;
  let bestNx = 0;
  let bestNy = 0;
  let ahead = false;

  for (let k = from; k <= to; k += 1) {
    const ax = spine[k * 2];
    const ay = spine[k * 2 + 1];
    const sx = spine[(k + 1) * 2] - ax;
    const sy = spine[(k + 1) * 2 + 1] - ay;
    const len2 = sx * sx + sy * sy || 1;
    const raw = ((px - ax) * sx + (py - ay) * sy) / len2;
    const u = clamp(raw, 0, 1);
    const qx = ax + sx * u;
    const qy = ay + sy * u;
    const d2 = (px - qx) ** 2 + (py - qy) ** 2;
    if (d2 < best) {
      best = d2;
      hitK = k;
      const len = Math.sqrt(len2);
      bestS = (arc[k] + u * len) / arcTotal;
      bestSign = sx * (py - ay) - sy * (px - ax) >= 0 ? 1 : -1;
      bestNx = (-sy / len) * bestSign;
      bestNy = (sx / len) * bestSign;
      ahead = k === 0 && raw < 0;
    }
  }

  const a = Math.sqrt(best);
  const s = bestS;
  const u = s * L;
  const w = shape.halfWidth(s) * L;
  hitDist = a;
  hitS = s;
  hitV = a * bestSign;
  // 平头在吻端前方直接切掉
  if (shape.flatHead && ahead) return false;

  if (a <= w) {
    const across = a / (w || 1);
    // 圆背从左上方受光，两侧逐渐转入阴影
    const facing = (bestNx * -0.6 + bestNy * -0.8) * across;
    let shade = 0.58 - across * across * 0.42 + facing * 0.26;
    let flag = FLAG_BODY;

    if (shape.dorsal && s > shape.dorsal[0] && s < shape.dorsal[1] && across < 0.3) {
      // 背鳍迎光
      flag = FLAG_RIDGE;
      shade = 1;
    } else if (shape.eye && s > shape.eye[0] && s < shape.eye[1] && across > (shape.eyeAcross ?? 0.6)) {
      flag = FLAG_EYE;
      shade = 0;
    } else if (shape.gills && s > shape.gills[0] && s < shape.gills[1] && across > 0.58) {
      // 五道鳃裂
      const span = shape.gills[1] - shape.gills[0];
      if (Math.floor(((s - shape.gills[0]) / span) * 5) % 2 === 0) shade *= 0.45;
    } else {
      const mark = markingFlag(shape.marking, s, a * bestSign, L, across);
      if (mark) {
        flag = mark;
      } else if (
        shape.marking === "ridges" &&
        s > 0.2 &&
        s < 0.8 &&
        (across < 0.09 || Math.abs(across - 0.5) < 0.07)
      ) {
        // 背脊隆起处受光
        shade = Math.min(1, shade + 0.14);
      }
    }

    hitFlag = flag;
    hitShade = shade;
    return true;
  }

  // 成对鳍：转弯时内侧的鳍缩短、外侧的张开
  const tipScale = finFlex * (bestSign > 0 ? 1 - bank : 1 + bank);
  for (const fin of shape.fins) {
    const tip = L * fin.reach * tipScale;
    if (
      inTriangle(u, a, L * fin.lead, 0, L * fin.trail, 0, L * fin.tipS, tip) &&
      // 镰刀形鳍的后缘内凹
      !(
        fin.falcate &&
        inTriangle(
          u,
          a,
          L * fin.trail,
          0,
          L * (fin.trail + (fin.tipS - fin.trail) * 0.33),
          tip * 0.55,
          L * fin.tipS,
          tip
        )
      )
    ) {
      hitFlag = FLAG_FIN;
      hitShade = 0.38 + 0.22 * (1 - clamp(a / tip, 0, 1));
      return true;
    }
  }

  const tail = shape.tail;
  if (tail.kind === "forked") {
    if (inTriangle(u, a, L * 0.86, 0, L * 0.95, 0, L, L * tail.reach)) {
      hitFlag = FLAG_FIN;
      hitShade = 0.36;
      return true;
    }
  } else if (tail.kind === "lobes") {
    const lobe = bestSign > 0 ? tail.upper : tail.lower;
    if (inLobe(s, a / L, lobe)) {
      hitFlag = FLAG_FIN;
      hitShade = 0.3 + 0.2 * (1 - a / (L * lobe.tipR));
      return true;
    }
  }

  return false;
}

export function rasterizeCreatures(
  raster: OceanRaster,
  creatures: readonly OceanCreature[],
  time: number
): void {
  const { flag, shade, key, depth, kind, cols, rows, cellW: cw, cellH: ch } = raster;
  flag.fill(0);
  if (cols === 0 || rows === 0) return;
  cellW = cw;
  cellH = ch;

  for (const creature of creatures) {
    const L = creature.length;
    const nodes = creature.nodes;
    const current = getOceanShape(creature.species);
    shape = current;
    const kindIndex = OCEAN_CREATURE_IDS.indexOf(creature.species);
    const swim = clamp(creature.speed / 60, 0.4, 1.4);

    // 行波摆动：越靠尾部幅度越大
    for (let k = 0; k < SPINE_NODES; k += 1) {
      const s = k / (SPINE_NODES - 1);
      const a = Math.max(0, k - 1);
      const b = Math.min(SPINE_NODES - 1, k + 1);
      let tx = nodes[a * 2] - nodes[b * 2];
      let ty = nodes[a * 2 + 1] - nodes[b * 2 + 1];
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl;
      ty /= tl;
      const amp = L * current.wave.amp * (0.1 + 0.9 * Math.pow(s, current.wave.power)) * swim;
      const off = amp * Math.sin(creature.phase - s * current.wave.k);
      spine[k * 2] = nodes[k * 2] - ty * off;
      spine[k * 2 + 1] = nodes[k * 2 + 1] + tx * off;
    }

    arc[0] = 0;
    for (let k = 1; k < SPINE_NODES; k += 1) {
      arc[k] =
        arc[k - 1] +
        Math.hypot(spine[k * 2] - spine[(k - 1) * 2], spine[k * 2 + 1] - spine[(k - 1) * 2 + 1]);
    }
    arcTotal = arc[SPINE_NODES - 1] || 1;

    bank = clamp(creature.turn * 0.45, -0.35, 0.35);
    finFlex = 1 + current.flap.amp * Math.sin(creature.phase * current.flap.rate);

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let k = 0; k < SPINE_NODES; k += 1) {
      minX = Math.min(minX, spine[k * 2]);
      maxX = Math.max(maxX, spine[k * 2]);
      minY = Math.min(minY, spine[k * 2 + 1]);
      maxY = Math.max(maxY, spine[k * 2 + 1]);
    }

    const reach = L * (shapeReach(current) + 0.06);
    const c0 = Math.max(0, Math.floor((minX - reach) / cw));
    const c1 = Math.min(cols - 1, Math.floor((maxX + reach) / cw));
    const r0 = Math.max(0, Math.floor((minY - reach) / ch));
    const r1 = Math.min(rows - 1, Math.floor((maxY + reach) / ch));
    if (c0 > c1 || r0 > r1) continue;

    const skipBeyond = reach + Math.hypot(cw, ch);

    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) {
        const x = c * cw;
        const y = r * ch;
        const centerHit = sampleCreature(x + cw / 2, y + ch / 2, L);
        if (!centerHit && hitDist > skipBeyond) continue;
        const cellFlag = hitFlag;
        const cellShade = hitShade;
        const s = hitS;
        const v = hitV;

        let hits = centerHit ? 1 : 0;
        const from = Math.max(0, hitK - 2);
        const to = Math.min(SPINE_NODES - 2, hitK + 2);
        for (let k = 0; k < SUBSAMPLES.length; k += 2) {
          if (sampleCreature(x + SUBSAMPLES[k] * cw, y + SUBSAMPLES[k + 1] * ch, L, from, to)) hits += 1;
        }
        if (hits === 0) continue;
        const coverage = hits / 5;

        const i = r * cols + c;
        // 键锚定在身体坐标上，字符纹理随皮肤一起游动
        key[i] = (hash3(Math.round(s * 52), Math.round(v / (cw * 0.9)), creature.id) * 4294967295) >>> 0;
        depth[i] = creature.depth;
        kind[i] = kindIndex;

        if (centerHit && coverage >= 0.6) {
          flag[i] = cellFlag;
          const flicker = (hash3(c, r, Math.floor(time * 6)) - 0.5) * 0.06;
          shade[i] = clamp(cellShade + flicker, 0, 1);
        } else {
          flag[i] = FLAG_EDGE;
          shade[i] = coverage;
        }
      }
    }
  }
}
