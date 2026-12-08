import { smoothstep } from "./ocean-math";

/**
 * 俯视视角的海洋生物造型。
 *
 * 每个物种只是一份数据：身体半宽轮廓 + 成对鳍 + 尾型 + 斑纹 + 摆动参数。
 * 仿真（ocean-spine）与光栅化（ocean-raster）都只读这份数据，
 * 所以新增一个物种不需要改渲染逻辑。
 */
export type OceanCreatureId = "shark" | "whale" | "turtle" | "manta";

/** 成对鳍：鳍根前后缘、鳍尖位置与外伸长度，均为体长比例 */
export type OceanFin = {
  lead: number;
  trail: number;
  tipS: number;
  reach: number;
  /** 后缘内凹的镰刀形 */
  falcate?: boolean;
};

/** 月牙形尾叶：在身体一侧的（s 沿脊柱，r 外伸）坐标里描述 */
export type OceanTailLobe = {
  tipS: number;
  tipR: number;
  lead: number;
  trail: number;
};

export type OceanTail =
  | { kind: "forked"; reach: number }
  | { kind: "lobes"; upper: OceanTailLobe; lower: OceanTailLobe }
  | { kind: "ribbon" };

export type OceanMarking = "none" | "bars" | "ridges" | "spots" | "scutes";

export type OceanCreatureShape = {
  id: OceanCreatureId;
  label: string;
  /** 俯视半宽，s ∈ [0, 1] 从吻端到尾端，返回体长比例 */
  halfWidth: (s: number) => number;
  fins: OceanFin[];
  tail: OceanTail;
  /** 背鳍在背上形成的高光区间 */
  dorsal?: [number, number];
  eye?: [number, number];
  /** 眼睛离脊线多远（占半宽的比例） */
  eyeAcross?: number;
  gills?: [number, number];
  /** 头部平切而不是圆头 */
  flatHead?: boolean;
  marking: OceanMarking;
  /** 浅色主题下的字符基色 */
  tint: [number, number, number];
  /** 行波摆动：振幅（体长比例）、向尾部放大的指数、沿身体的波数 */
  wave: { amp: number; power: number; k: number };
  /** 鳍的拍动幅度与节奏 */
  flap: { amp: number; rate: number };
  /** 体长 400px 时的巡游速度（px/s） */
  cruise: number;
  /** 转向敏捷度上限（rad/s） */
  agility: number;
  /** 摆尾基础频率 */
  beat: number;
};

/** 由若干 (s, 半宽) 控制点插值出一条平滑轮廓 */
function outline(points: readonly (readonly [number, number])[]): (s: number) => number {
  return (s: number) => {
    for (let i = 1; i < points.length; i += 1) {
      const [s1, w1] = points[i];
      if (s > s1) continue;
      const [s0, w0] = points[i - 1];
      return w0 + (w1 - w0) * smoothstep(s0, s1, s);
    }
    return points[points.length - 1][1];
  };
}

/** 流线型鲨鱼：尖吻、纺锤身、细尾柄 */
function sharkHalfWidth(s: number): number {
  if (s < 0.13) return 0.09 * Math.pow(Math.sin(((s / 0.13) * Math.PI) / 2), 0.95);
  if (s < 0.3) return 0.09 + 0.016 * smoothstep(0.13, 0.3, s);
  if (s < 0.84) return 0.019 + 0.087 * Math.pow(1 - (s - 0.3) / 0.54, 1.25);
  const k = (s - 0.84) / 0.16;
  // 浮点误差会让尾柄末端略微为负，钳回 0
  return Math.max(0, 0.019 * (1 - k) + 0.012 * Math.sin(k * Math.PI));
}

const whaleHalfWidth = outline([
  [0, 0.05],
  [0.04, 0.09],
  [0.1, 0.115],
  [0.2, 0.13],
  [0.32, 0.128],
  [0.45, 0.11],
  [0.6, 0.08],
  [0.75, 0.05],
  [0.88, 0.026],
  [1, 0.014]
]);

/** 俯视海龟：窄头、椭圆背甲、短尾 */
const turtleHalfWidth = outline([
  [0, 0.03],
  [0.05, 0.05],
  [0.12, 0.052],
  [0.16, 0.1],
  [0.26, 0.165],
  [0.4, 0.19],
  [0.55, 0.185],
  [0.7, 0.15],
  [0.82, 0.09],
  [0.9, 0.045],
  [0.96, 0.02],
  [1, 0.008]
]);

/** 俯视蝠鲼：宽头、身体迅速收成一条细长尾 */
const mantaHalfWidth = outline([
  [0, 0.055],
  [0.05, 0.075],
  [0.12, 0.09],
  [0.25, 0.105],
  [0.38, 0.095],
  [0.5, 0.07],
  [0.6, 0.04],
  [0.7, 0.02],
  [0.85, 0.012],
  [1, 0.006]
]);

const WHALE_FLUKES = {
  upper: { tipS: 0.99, tipR: 0.24, lead: 0.86, trail: 0.965 },
  lower: { tipS: 0.985, tipR: 0.2, lead: 0.87, trail: 0.96 }
};

export const OCEAN_SHAPES: Record<OceanCreatureId, OceanCreatureShape> = {
  shark: {
    id: "shark",
    label: "礁鲨",
    halfWidth: sharkHalfWidth,
    fins: [
      { lead: 0.15, trail: 0.43, tipS: 0.55, reach: 0.26, falcate: true },
      { lead: 0.57, trail: 0.65, tipS: 0.69, reach: 0.085 }
    ],
    tail: { kind: "forked", reach: 0.085 },
    dorsal: [0.33, 0.47],
    eye: [0.1, 0.14],
    gills: [0.19, 0.29],
    marking: "bars",
    tint: [38, 110, 190],
    wave: { amp: 0.05, power: 1.8, k: 5.2 },
    flap: { amp: 0.06, rate: 0.5 },
    cruise: 46,
    agility: 0.9,
    beat: 2.2
  },
  whale: {
    id: "whale",
    label: "座头鲸",
    halfWidth: whaleHalfWidth,
    fins: [{ lead: 0.2, trail: 0.4, tipS: 0.52, reach: 0.3 }],
    tail: { kind: "lobes", upper: WHALE_FLUKES.upper, lower: WHALE_FLUKES.lower },
    dorsal: [0.62, 0.7],
    eye: [0.07, 0.11],
    eyeAcross: 0.8,
    marking: "ridges",
    tint: [24, 84, 158],
    wave: { amp: 0.035, power: 2.2, k: 3.6 },
    flap: { amp: 0.08, rate: 0.4 },
    cruise: 30,
    agility: 0.45,
    beat: 1.2
  },
  turtle: {
    id: "turtle",
    label: "海龟",
    halfWidth: turtleHalfWidth,
    fins: [
      { lead: 0.17, trail: 0.33, tipS: 0.44, reach: 0.28 },
      { lead: 0.72, trail: 0.84, tipS: 0.92, reach: 0.11 }
    ],
    tail: { kind: "ribbon" },
    eye: [0.03, 0.07],
    eyeAcross: 0.35,
    marking: "scutes",
    tint: [18, 132, 140],
    wave: { amp: 0.008, power: 1.5, k: 3 },
    flap: { amp: 0.22, rate: 1.1 },
    cruise: 24,
    agility: 0.7,
    beat: 1.6
  },
  manta: {
    id: "manta",
    label: "蝠鲼",
    halfWidth: mantaHalfWidth,
    fins: [{ lead: 0.06, trail: 0.6, tipS: 0.36, reach: 0.46 }],
    tail: { kind: "ribbon" },
    eye: [0.04, 0.08],
    eyeAcross: 0.75,
    marking: "spots",
    tint: [72, 96, 190],
    wave: { amp: 0.012, power: 1.4, k: 2.6 },
    flap: { amp: 0.18, rate: 0.9 },
    cruise: 36,
    agility: 0.6,
    beat: 1.4
  }
};

export const OCEAN_CREATURE_IDS = Object.keys(OCEAN_SHAPES) as OceanCreatureId[];

export function getOceanShape(id: OceanCreatureId): OceanCreatureShape {
  const shape = OCEAN_SHAPES[id];
  if (!shape) {
    throw new Error(`未知海洋生物造型: ${id}`);
  }
  return shape;
}

/** 身体与附肢离脊线最远能到多远（体长比例），用于光栅化时圈定包围盒 */
export function shapeReach(shape: OceanCreatureShape): number {
  let reach = 0;
  for (const fin of shape.fins) {
    reach = Math.max(reach, fin.reach * (1 + shape.flap.amp));
  }
  if (shape.tail.kind === "forked") {
    reach = Math.max(reach, shape.tail.reach);
  } else if (shape.tail.kind === "lobes") {
    reach = Math.max(reach, shape.tail.upper.tipR, shape.tail.lower.tipR);
  }
  for (let i = 0; i <= 20; i += 1) {
    reach = Math.max(reach, shape.halfWidth(i / 20));
  }
  return reach;
}
