import {
  getOceanSpriteById,
  mirrorAsciiFrame,
  type OceanFacing,
  type OceanSpecies,
  type OceanSpriteDefinition
} from "./ocean-creatures";

export type OceanLayer = "far" | "mid" | "near" | "floor";

export type OceanPointer = {
  x: number;
  y: number;
  active: boolean;
};

export type OceanSwimmer = {
  id: string;
  spriteId: string;
  species: OceanSpecies;
  layer: Exclude<OceanLayer, "floor">;
  facing: OceanFacing;
  x: number;
  y: number;
  vx: number;
  bobAmp: number;
  bobFreq: number;
  phase: number;
  animSpeed: number;
  fontSize: number;
  opacity: number;
  color: string;
  offsetX: number;
  offsetY: number;
};

export type OceanBubble = {
  id: string;
  x: number;
  y: number;
  vy: number;
  wobbleAmp: number;
  wobbleFreq: number;
  phase: number;
  char: "." | "o" | "O";
  fontSize: number;
  opacity: number;
  offsetX: number;
};

export type OceanFloorItem = {
  id: string;
  spriteId: string;
  species: "coral" | "seaweed";
  xRatio: number;
  fontSize: number;
  opacity: number;
  color: string;
  phase: number;
  animSpeed: number;
};

export type OceanSceneState = {
  width: number;
  height: number;
  compact: boolean;
  time: number;
  swimmers: OceanSwimmer[];
  bubbles: OceanBubble[];
  floorItems: OceanFloorItem[];
};

const MAX_DT = 0.1;
const WRAP_MARGIN = 340;
const POINTER_RADIUS = 135;
const MAX_POINTER_OFFSET = 22;

const LAYER_CONFIG: Record<
  Exclude<OceanLayer, "floor">,
  {
    fontSize: [number, number];
    opacity: number;
    speed: [number, number];
    yRange: [number, number];
    color: string;
  }
> = {
  far: {
    fontSize: [10, 12],
    opacity: 0.34,
    speed: [9, 15],
    yRange: [0.12, 0.74],
    color: "#76b0e4"
  },
  mid: {
    fontSize: [12, 14],
    opacity: 0.5,
    speed: [14, 22],
    yRange: [0.16, 0.78],
    color: "#3d89cf"
  },
  near: {
    fontSize: [15, 18],
    opacity: 0.58,
    speed: [16, 25],
    yRange: [0.24, 0.8],
    color: "#1b64ad"
  }
};

type SwimmerBlueprint = {
  spriteId: string;
  layer: Exclude<OceanLayer, "floor">;
  fontSize?: [number, number];
  speed?: [number, number];
  yRange?: [number, number];
  facing?: OceanFacing;
};

const DESKTOP_BLUEPRINTS: SwimmerBlueprint[] = [
  // 远景小鱼群
  { spriteId: "small-fish-dart", layer: "far" },
  { spriteId: "small-fish-minnow", layer: "far" },
  { spriteId: "small-fish-dart", layer: "far" },
  { spriteId: "small-fish-minnow", layer: "far" },
  { spriteId: "small-fish-round", layer: "far" },
  { spriteId: "small-fish-dart", layer: "far" },
  { spriteId: "small-fish-minnow", layer: "far" },
  { spriteId: "small-fish-round", layer: "far" },
  // 中景：热带鱼、水母、海龟
  { spriteId: "tropical-angel", layer: "mid" },
  { spriteId: "tropical-puffer", layer: "mid" },
  { spriteId: "tropical-clown", layer: "mid" },
  { spriteId: "small-fish-round", layer: "mid" },
  { spriteId: "jellyfish-moon", layer: "mid", speed: [5, 9], yRange: [0.16, 0.65] },
  { spriteId: "jellyfish-mini", layer: "mid", speed: [6, 10], yRange: [0.18, 0.68] },
  { spriteId: "jellyfish-moon", layer: "mid", speed: [5, 9], yRange: [0.2, 0.66] },
  { spriteId: "turtle-sea", layer: "mid", fontSize: [13, 15], speed: [11, 16], yRange: [0.24, 0.72] },
  // 近景：鲸鱼与鲨鱼缓慢巡游
  { spriteId: "whale-blue", layer: "near", fontSize: [16, 18], speed: [14, 19], yRange: [0.3, 0.66] },
  { spriteId: "shark-reef", layer: "near", fontSize: [15, 17], speed: [18, 24], yRange: [0.28, 0.74] },
  { spriteId: "tropical-angel", layer: "near", fontSize: [14, 16] }
];

const COMPACT_BLUEPRINTS: SwimmerBlueprint[] = [
  { spriteId: "small-fish-dart", layer: "far" },
  { spriteId: "small-fish-minnow", layer: "far" },
  { spriteId: "tropical-angel", layer: "mid" },
  { spriteId: "tropical-puffer", layer: "mid" },
  { spriteId: "jellyfish-moon", layer: "mid", speed: [5, 9], yRange: [0.16, 0.62] },
  { spriteId: "jellyfish-mini", layer: "mid", speed: [6, 10], yRange: [0.2, 0.66] },
  { spriteId: "turtle-sea", layer: "mid", fontSize: [13, 14], speed: [10, 15], yRange: [0.26, 0.7] },
  { spriteId: "whale-blue", layer: "near", fontSize: [14, 15], speed: [13, 18], yRange: [0.34, 0.68] },
  { spriteId: "shark-reef", layer: "near", fontSize: [14, 15], speed: [16, 22], yRange: [0.3, 0.72] }
];

const FLOOR_SPRITE_IDS = [
  "coral-branch",
  "seaweed-ribbon",
  "coral-brain",
  "seaweed-tall",
  "coral-fan",
  "seaweed-ribbon",
  "coral-tube",
  "seaweed-tall",
  "coral-branch",
  "seaweed-ribbon",
  "coral-fan",
  "seaweed-tall"
];

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function between(rand: () => number, [min, max]: readonly [number, number]): number {
  return min + rand() * (max - min);
}

export function createOceanScene(
  rawWidth: number,
  rawHeight: number,
  seed = 20261207
): OceanSceneState {
  const width = Math.max(0, rawWidth);
  const height = Math.max(0, rawHeight);
  const compact = width > 0 && width < 640;
  const rand = createSeededRandom(seed);

  const blueprints = compact ? COMPACT_BLUEPRINTS : DESKTOP_BLUEPRINTS;
  const swimmers: OceanSwimmer[] = blueprints.map((bp, index) => {
    const sprite = getOceanSpriteById(bp.spriteId);
    const layerStyle = LAYER_CONFIG[bp.layer];
    const facing: OceanFacing = bp.facing ?? (rand() > 0.5 ? "right" : "left");
    const speedMag = between(rand, bp.speed ?? layerStyle.speed);
    const vx = facing === "right" ? speedMag : -speedMag;
    const span = width + WRAP_MARGIN;

    return {
      id: `${bp.spriteId}-${index}`,
      spriteId: bp.spriteId,
      species: sprite.species,
      layer: bp.layer,
      facing,
      x: width > 0 ? -WRAP_MARGIN * 0.4 + rand() * span : 0,
      y: height * between(rand, bp.yRange ?? layerStyle.yRange),
      vx,
      bobAmp: sprite.species === "jellyfish" ? between(rand, [8, 16]) : between(rand, [3, 9]),
      bobFreq: sprite.species === "jellyfish" ? between(rand, [0.55, 0.95]) : between(rand, [0.35, 0.75]),
      phase: rand() * Math.PI * 2,
      animSpeed: sprite.species === "whale" ? 0.55 : between(rand, [0.8, 1.5]),
      fontSize: between(rand, bp.fontSize ?? layerStyle.fontSize),
      opacity: layerStyle.opacity,
      color: layerStyle.color,
      offsetX: 0,
      offsetY: 0
    };
  });

  const bubbleCount = compact ? 10 : 18;
  const bubbleChars: readonly ("." | "o" | "O")[] = [".", "o", "o", "O"];
  const bubbles: OceanBubble[] = Array.from({ length: bubbleCount }, (_, index) => ({
    id: `bubble-${index}`,
    x: width * (0.04 + rand() * 0.92),
    y: height * (0.1 + rand() * 0.84),
    vy: between(rand, [18, 34]),
    wobbleAmp: between(rand, [4, 12]),
    wobbleFreq: between(rand, [0.8, 1.8]),
    phase: rand() * Math.PI * 2,
    char: bubbleChars[index % bubbleChars.length],
    fontSize: between(rand, [10, 14]),
    opacity: between(rand, [0.28, 0.52]),
    offsetX: 0
  }));

  const floorSubset = compact
    ? FLOOR_SPRITE_IDS.filter((_, index) => index % 2 === 0)
    : FLOOR_SPRITE_IDS;

  const floorItems: OceanFloorItem[] = floorSubset.map((spriteId, index) => {
    const sprite = getOceanSpriteById(spriteId);
    const isCoral = sprite.species === "coral";
    return {
      id: `${spriteId}-floor-${index}`,
      spriteId,
      species: isCoral ? "coral" : "seaweed",
      xRatio: (index + 0.2 + rand() * 0.6) / floorSubset.length,
      fontSize: between(rand, [11, 14]),
      opacity: isCoral ? 0.48 : 0.46,
      color: isCoral ? "#d97a68" : "#3a949c",
      phase: rand() * Math.PI * 2,
      animSpeed: between(rand, [0.45, 0.8])
    };
  });

  return {
    width,
    height,
    compact,
    time: 0,
    swimmers,
    bubbles,
    floorItems
  };
}

export function resizeOceanScene(
  state: OceanSceneState,
  rawWidth: number,
  rawHeight: number
): OceanSceneState {
  const width = Math.max(0, rawWidth);
  const height = Math.max(0, rawHeight);
  const scaleX = state.width > 0 && width > 0 ? width / state.width : 1;
  const scaleY = state.height > 0 && height > 0 ? height / state.height : 1;

  return {
    ...state,
    width,
    height,
    compact: width > 0 && width < 640,
    swimmers: state.swimmers.map((swimmer) => ({
      ...swimmer,
      x: swimmer.x * scaleX,
      y: swimmer.y * scaleY
    })),
    bubbles: state.bubbles.map((bubble) => ({
      ...bubble,
      x: bubble.x * scaleX,
      y: bubble.y * scaleY
    }))
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function stepOceanScene(
  state: OceanSceneState,
  dtSeconds: number,
  pointer: OceanPointer = { x: 0, y: 0, active: false }
): OceanSceneState {
  const dt = clamp(Number.isFinite(dtSeconds) ? dtSeconds : 0, 0, MAX_DT);
  const nextTime = state.time + dt;
  const decay = Math.exp(-dt * 4.5);

  const swimmers = state.swimmers.map((swimmer) => {
    let x = swimmer.x + swimmer.vx * dt;
    if (state.width > 0) {
      if (swimmer.facing === "right" && x > state.width + WRAP_MARGIN) {
        x = -WRAP_MARGIN;
      } else if (swimmer.facing === "left" && x < -WRAP_MARGIN) {
        x = state.width + WRAP_MARGIN;
      }
    }

    let offsetX = swimmer.offsetX * decay;
    let offsetY = swimmer.offsetY * decay;

    if (pointer.active && state.width > 0 && state.height > 0) {
      const dx = x + offsetX - pointer.x;
      const dy = swimmer.y + offsetY - pointer.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.001 && dist < POINTER_RADIUS) {
        const strength = (1 - dist / POINTER_RADIUS) * 42 * dt;
        offsetX = clamp(offsetX + (dx / dist) * strength, -MAX_POINTER_OFFSET, MAX_POINTER_OFFSET);
        offsetY = clamp(offsetY + (dy / dist) * strength, -MAX_POINTER_OFFSET, MAX_POINTER_OFFSET);
      }
    }

    return {
      ...swimmer,
      x,
      phase: swimmer.phase + swimmer.animSpeed * dt,
      offsetX,
      offsetY
    };
  });

  const bubbles = state.bubbles.map((bubble) => {
    let y = bubble.y - bubble.vy * dt;
    let x = bubble.x;
    if (state.height > 0 && y < state.height * 0.08) {
      y = state.height * 0.94;
    }

    let offsetX = bubble.offsetX * decay;
    if (pointer.active && state.width > 0 && state.height > 0) {
      const dx = x + offsetX - pointer.x;
      const dy = y - pointer.y;
      const dist = Math.hypot(dx, dy);
      if (dist > 0.001 && dist < POINTER_RADIUS) {
        const push = ((1 - dist / POINTER_RADIUS) * 34 * dt * dx) / dist;
        offsetX = clamp(offsetX + push, -MAX_POINTER_OFFSET, MAX_POINTER_OFFSET);
      }
    }

    return {
      ...bubble,
      x,
      y,
      phase: bubble.phase + bubble.wobbleFreq * dt,
      offsetX
    };
  });

  const floorItems = state.floorItems.map((item) => ({
    ...item,
    phase: item.phase + item.animSpeed * dt
  }));

  return {
    ...state,
    time: nextTime,
    swimmers,
    bubbles,
    floorItems
  };
}

export function selectSpriteFrame(
  sprite: OceanSpriteDefinition,
  facing: OceanFacing,
  phase: number
): string[] {
  const index = Math.floor(Math.abs(phase)) % sprite.frames.length;
  const frame = sprite.frames[index] ?? sprite.frames[0];
  return facing === sprite.facing ? frame : mirrorAsciiFrame(frame);
}

const WAVE_GLYPHS = ["~", "-", ".", "~", "_", "-", "~", " "];

export function buildSurfaceWaveLine(cols: number, time: number): string {
  const count = Math.max(0, Math.floor(cols));
  if (count === 0) return "";

  const offset = Math.floor(time * 2.2);
  let line = "";
  for (let i = 0; i < count; i += 1) {
    const waveVal = Math.sin((i + offset) * 0.28) + Math.cos((i - offset * 0.6) * 0.14);
    const glyphIndex =
      waveVal > 1.1 ? 0 : waveVal > 0.35 ? 1 : waveVal > -0.35 ? 2 : waveVal > -1.0 ? 4 : 7;
    line += WAVE_GLYPHS[glyphIndex];
  }
  return line;
}

const SEABED_UNIT = "_.-^-._~^~";

export function buildSeabedLine(cols: number): string {
  const count = Math.max(0, Math.floor(cols));
  if (count === 0) return "";

  const repeats = Math.ceil(count / SEABED_UNIT.length);
  return SEABED_UNIT.repeat(repeats).slice(0, count);
}
