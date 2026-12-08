import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  getOceanSpriteById,
  getOceanSpriteCatalog,
  mirrorAsciiFrame,
  normalizeAsciiFrame
} from "../src/lib/ocean-creatures";
import {
  buildSeabedLine,
  buildSurfaceWaveLine,
  createOceanScene,
  resizeOceanScene,
  selectSpriteFrame,
  stepOceanScene
} from "../src/lib/ocean-engine";
import { createSeededRandom } from "../src/lib/ocean-math";
import {
  createOceanRaster,
  FLAG_BODY,
  FLAG_EDGE,
  rasterizeCreatures
} from "../src/lib/ocean-raster";
import {
  createSchool,
  schoolSize,
  stepSchool,
  type OceanFish
} from "../src/lib/ocean-school";
import {
  getOceanShape,
  OCEAN_CREATURE_IDS,
  shapeReach,
  type OceanCreatureId
} from "../src/lib/ocean-species";
import {
  createCreatures,
  SPINE_NODES,
  stepCreatures,
  type OceanCreature
} from "../src/lib/ocean-spine";
import { createOceanWorld, resizeOceanWorld, stepOceanWorld } from "../src/lib/ocean-world";

const REQUIRED_SPECIES = [
  "smallFish",
  "tropicalFish",
  "jellyfish",
  "turtle",
  "shark",
  "whale",
  "coral",
  "seaweed",
  "bubble"
] as const;

const IDLE_POINTER = { x: 0, y: 0, active: false };

/** 一条水平朝右、身体完全伸直的生物，便于断言光栅化结果 */
function straightCreature(
  species: OceanCreatureId,
  length: number,
  x: number,
  y: number
): OceanCreature {
  const nodes = new Float32Array(SPINE_NODES * 2);
  const seg = length / (SPINE_NODES - 1);
  for (let k = 0; k < SPINE_NODES; k += 1) {
    nodes[k * 2] = x - k * seg;
    nodes[k * 2 + 1] = y;
  }
  return {
    id: 1,
    species,
    length,
    nodes,
    heading: 0,
    speed: 40,
    phase: 0,
    turn: 0,
    wander: 0,
    orbitDir: 1,
    orbitRadius: 100,
    depth: 1
  };
}

function singleFish(x: number, y: number): OceanFish {
  return {
    x,
    y,
    vx: 0,
    vy: 0,
    species: 0,
    alarm: 0,
    phase: 0,
    turn: 0,
    depth: 1,
    millDir: 1
  };
}

describe("ocean-creatures ASCII 图鉴造型库", () => {
  it("包含全部要求的海洋生物与海床物种", () => {
    const speciesSet = new Set(getOceanSpriteCatalog().map((sprite) => sprite.species));

    for (const species of REQUIRED_SPECIES) {
      expect(speciesSet.has(species)).toBe(true);
    }
  });

  it("仅使用可打印 ASCII 字符且每帧行宽一致", () => {
    for (const sprite of getOceanSpriteCatalog()) {
      expect(sprite.frames.length).toBeGreaterThan(0);
      for (const frame of sprite.frames) {
        const widths = new Set(frame.map((line) => [...line].length));
        expect(widths.size).toBe(1);
        for (const line of frame) {
          expect(/^[\x20-\x7e]*$/.test(line)).toBe(true);
        }
      }
    }
  });

  it("游动与摇曳生物提供多帧动画以呈现柔顺摆动", () => {
    const animatedSpecies = new Set(
      getOceanSpriteCatalog()
        .filter((sprite) => sprite.frames.length > 1)
        .map((sprite) => sprite.species)
    );

    expect(animatedSpecies.has("smallFish")).toBe(true);
    expect(animatedSpecies.has("jellyfish")).toBe(true);
    expect(animatedSpecies.has("turtle")).toBe(true);
    expect(animatedSpecies.has("shark")).toBe(true);
    expect(animatedSpecies.has("whale")).toBe(true);
    expect(animatedSpecies.has("seaweed")).toBe(true);
  });

  it("normalizeAsciiFrame 自动按最长行补齐右侧空格", () => {
    expect(normalizeAsciiFrame([" ,-.", "( o )>", " `-'"])).toEqual([
      " ,-.  ",
      "( o )>",
      " `-'  "
    ]);
  });

  it("mirrorAsciiFrame 对称翻转方向符号并两次镜像还原", () => {
    expect(mirrorAsciiFrame(["><(o)>"])).toEqual(["<(o)><"]);

    const sample = normalizeAsciiFrame(["   /\\", "  /  \\", "<| o  |>", "  \\  /", "   \\/"]);
    expect(mirrorAsciiFrame(mirrorAsciiFrame(sample))).toEqual(sample);
  });

  it("getOceanSpriteById 可精确查找到造型并在缺失时抛错", () => {
    const whale = getOceanSpriteById("whale-blue");
    expect(whale.species).toBe("whale");
    expect(() => getOceanSpriteById("non-existent-creature")).toThrow();
  });
});

describe("ocean-engine 布景仿真", () => {
  it("相同种子生成一致场景，不同种子生成不同位置布局", () => {
    expect(createOceanScene(1280, 800, 42)).toEqual(createOceanScene(1280, 800, 42));
    expect(createOceanScene(1280, 800, 42)).not.toEqual(createOceanScene(1280, 800, 99));
  });

  it("场景只包含海床与气泡布景", () => {
    const scene = createOceanScene(1280, 800);

    expect(scene.bubbles.length).toBeGreaterThan(0);
    expect(scene.floorItems.length).toBeGreaterThan(0);
    expect(scene.floorItems.every((item) => item.species === "coral" || item.species === "seaweed")).toBe(true);
  });

  it("窄屏进入 compact 模式并降低实体密度", () => {
    const desktop = createOceanScene(1280, 800);
    const mobile = createOceanScene(390, 844);

    expect(desktop.compact).toBe(false);
    expect(mobile.compact).toBe(true);
    expect(mobile.bubbles.length).toBeLessThan(desktop.bubbles.length);
    expect(mobile.floorItems.length).toBeLessThan(desktop.floorItems.length);
  });

  it("宽高为 0 或负数时安全降级而不产生 NaN 或抛错", () => {
    const scene = createOceanScene(0, -100);
    const stepped = stepOceanScene(scene, 0.016);
    const resized = resizeOceanScene(stepped, 0, 0);

    expect(Number.isFinite(resized.time)).toBe(true);
    expect(buildSurfaceWaveLine(0, 1)).toBe("");
    expect(buildSeabedLine(-5)).toBe("");
  });

  it("单步 dtSeconds 过大时会被钳制，防止后台切换回来后气泡瞬移", () => {
    const initial = createOceanScene(1280, 800, 7);
    const firstNormal = stepOceanScene(initial, 0.1);
    const jumped = stepOceanScene(initial, 60);

    expect(jumped.time).toBeCloseTo(firstNormal.time, 5);
    expect(jumped.bubbles[0].y).toBeCloseTo(firstNormal.bubbles[0].y, 5);
  });

  it("气泡升到海面附近后从底部重新冒出", () => {
    const scene = createOceanScene(1000, 700, 1);
    scene.bubbles[0].y = 700 * 0.07;

    const next = stepOceanScene(scene, 0.05);
    expect(next.bubbles[0].y).toBeGreaterThan(700 * 0.9);
  });

  it("鼠标靠近时气泡产生温和位移扰动，移开后逐渐回弹恢复", () => {
    const scene = createOceanScene(1200, 800, 11);
    const bubble = scene.bubbles[0];
    bubble.x = 500;
    bubble.y = 400;
    bubble.offsetX = 0;

    const disturbed = stepOceanScene(scene, 0.05, { x: 520, y: 410, active: true });
    const offset = Math.abs(disturbed.bubbles[0].offsetX);
    expect(offset).toBeGreaterThan(0);
    expect(offset).toBeLessThan(40);

    let relaxed = disturbed;
    for (let i = 0; i < 40; i += 1) {
      relaxed = stepOceanScene(relaxed, 0.05, { x: 0, y: 0, active: false });
    }
    expect(Math.abs(relaxed.bubbles[0].offsetX)).toBeLessThan(offset * 0.25);
  });

  it("selectSpriteFrame 根据朝向自动镜像并按相位切换帧", () => {
    const dart = getOceanSpriteById("small-fish-dart");
    const rightFrame = selectSpriteFrame(dart, "right", 0);
    const leftFrame = selectSpriteFrame(dart, "left", 0);

    expect(rightFrame).toEqual(["><(((o>"]);
    expect(leftFrame).toEqual(["<o)))><"]);
  });

  it("buildSurfaceWaveLine 与 buildSeabedLine 生成指定宽度的纯 ASCII 行", () => {
    const wave = buildSurfaceWaveLine(60, 1.5);
    const seabed = buildSeabedLine(60);

    expect(wave.length).toBe(60);
    expect(seabed.length).toBe(60);
    expect(/^[\x20-\x7e]+$/.test(wave)).toBe(true);
    expect(/^[\x20-\x7e]+$/.test(seabed)).toBe(true);
  });
});

describe("ocean-species 通用生物造型", () => {
  it("覆盖鲨鱼、鲸鱼、海龟与蝠鲼", () => {
    expect([...OCEAN_CREATURE_IDS].sort()).toEqual(["manta", "shark", "turtle", "whale"]);
  });

  it("半宽轮廓全程有限、非负且不超过包围范围", () => {
    for (const id of OCEAN_CREATURE_IDS) {
      const shape = getOceanShape(id);
      const reach = shapeReach(shape);
      expect(reach).toBeGreaterThan(0);

      for (let i = 0; i <= 40; i += 1) {
        const halfWidth = shape.halfWidth(i / 40);
        expect(Number.isFinite(halfWidth)).toBe(true);
        expect(halfWidth).toBeGreaterThanOrEqual(0);
        expect(halfWidth).toBeLessThanOrEqual(reach);
      }
    }
  });

  it("每个造型至少有一对鳍，且鳍根前后缘与鳍尖位置合法", () => {
    for (const id of OCEAN_CREATURE_IDS) {
      const shape = getOceanShape(id);
      expect(shape.fins.length).toBeGreaterThan(0);

      for (const fin of shape.fins) {
        expect(fin.lead).toBeGreaterThanOrEqual(0);
        expect(fin.trail).toBeGreaterThan(fin.lead);
        expect(fin.tipS).toBeLessThanOrEqual(1);
        expect(fin.reach).toBeGreaterThan(0);
      }
    }
  });

  it("未知造型抛错", () => {
    expect(() => getOceanShape("nope" as OceanCreatureId)).toThrow();
  });
});

describe("ocean-spine 脊柱仿真", () => {
  it("相同种子生成一致阵容，不同种子布局不同", () => {
    const a = createCreatures(1280, 800, createSeededRandom(7));
    const b = createCreatures(1280, 800, createSeededRandom(7));
    const c = createCreatures(1280, 800, createSeededRandom(8));

    expect(a.map((item) => Array.from(item.nodes))).toEqual(b.map((item) => Array.from(item.nodes)));
    expect(a.map((item) => Array.from(item.nodes))).not.toEqual(c.map((item) => Array.from(item.nodes)));
  });

  it("窄屏阵容比宽屏更精简", () => {
    expect(createCreatures(390, 844, createSeededRandom(1), true).length).toBeLessThan(
      createCreatures(1280, 800, createSeededRandom(1), false).length
    );
  });

  it("登场阵容目前只有鲨鱼", () => {
    const creatures = createCreatures(1280, 800, createSeededRandom(1));
    expect(creatures.length).toBeGreaterThan(0);
    expect(creatures.every((creature) => creature.species === "shark")).toBe(true);
  });

  it("推进后相邻节点间距保持体长比例，且不出现 NaN", () => {
    const creatures = createCreatures(1280, 800, createSeededRandom(3));
    const rand = createSeededRandom(9);

    for (let i = 0; i < 600; i += 1) {
      stepCreatures(creatures, 1 / 60, { width: 1280, height: 800, time: i / 60, pointer: IDLE_POINTER }, rand);
    }

    for (const creature of creatures) {
      const seg = creature.length / (SPINE_NODES - 1);
      for (let k = 0; k < SPINE_NODES; k += 1) {
        expect(Number.isFinite(creature.nodes[k * 2])).toBe(true);
        expect(Number.isFinite(creature.nodes[k * 2 + 1])).toBe(true);
      }
      for (let k = 1; k < SPINE_NODES; k += 1) {
        const d = Math.hypot(
          creature.nodes[k * 2] - creature.nodes[(k - 1) * 2],
          creature.nodes[k * 2 + 1] - creature.nodes[(k - 1) * 2 + 1]
        );
        expect(d).toBeCloseTo(seg, 2);
      }
    }
  });

  it("身体弯折有上限：连续急转也不会对折", () => {
    const creature = straightCreature("shark", 300, 400, 300);
    const rand = createSeededRandom(5);

    for (let i = 0; i < 400; i += 1) {
      stepCreatures([creature], 1 / 30, { width: 800, height: 600, time: i / 30, pointer: { x: 380, y: 300, active: true } }, rand);
    }

    // 相邻两节的朝向（都由前一节指向后一节）夹角不应超过关节上限
    let prev = Math.atan2(
      creature.nodes[3] - creature.nodes[1],
      creature.nodes[2] - creature.nodes[0]
    );
    for (let k = 2; k < SPINE_NODES; k += 1) {
      const angle = Math.atan2(
        creature.nodes[k * 2 + 1] - creature.nodes[(k - 1) * 2 + 1],
        creature.nodes[k * 2] - creature.nodes[(k - 1) * 2]
      );
      let diff = (angle - prev) % (Math.PI * 2);
      if (diff > Math.PI) diff -= Math.PI * 2;
      if (diff < -Math.PI) diff += Math.PI * 2;
      expect(Math.abs(diff)).toBeLessThanOrEqual(0.17);
      prev = angle;
    }
  });

  it("吻端游出画面后会折返", () => {
    const creature = straightCreature("shark", 200, 1050, 300);
    const rand = createSeededRandom(11);

    for (let i = 0; i < 600; i += 1) {
      stepCreatures([creature], 1 / 30, { width: 1000, height: 700, time: i / 30, pointer: IDLE_POINTER }, rand);
    }

    expect(creature.nodes[0]).toBeLessThan(1000);
  });

  it("dt 为 0 或非法值时不改动状态", () => {
    const creature = straightCreature("shark", 200, 400, 300);
    const before = Array.from(creature.nodes);

    stepCreatures([creature], 0, { width: 800, height: 600, time: 0, pointer: IDLE_POINTER }, createSeededRandom(1));
    stepCreatures([creature], Number.NaN, { width: 800, height: 600, time: 0, pointer: IDLE_POINTER }, createSeededRandom(1));

    expect(Array.from(creature.nodes)).toEqual(before);
  });
});

describe("ocean-school 鱼群", () => {
  it("鱼群数量随画布面积变化并限制在区间内", () => {
    const desktop = schoolSize(1280, 800, false);
    const mobile = schoolSize(390, 844, true);

    expect(desktop).toBeGreaterThanOrEqual(36);
    expect(desktop).toBeLessThanOrEqual(150);
    expect(mobile).toBeLessThan(desktop);
  });

  it("创建出的鱼群全部落在画布内且速度有限", () => {
    const fish = createSchool(1280, 800, 10, 15, createSeededRandom(2));

    expect(fish.length).toBe(schoolSize(1280, 800, false));
    for (const f of fish) {
      expect(f.x).toBeGreaterThanOrEqual(0);
      expect(f.x).toBeLessThanOrEqual(1280);
      expect(f.y).toBeGreaterThanOrEqual(0);
      expect(f.y).toBeLessThanOrEqual(800);
      expect(Number.isFinite(f.vx)).toBe(true);
      expect(Number.isFinite(f.vy)).toBe(true);
    }
  });

  it("鱼会躲开大型生物：恐慌值升高并被推离", () => {
    const creature = straightCreature("shark", 190, 400, 300);
    const fish = [singleFish(430, 300)];

    stepSchool(
      fish,
      1 / 30,
      {
        width: 800,
        height: 600,
        time: 0,
        cellW: 10,
        cellH: 15,
        pointer: IDLE_POINTER,
        creatures: [creature]
      },
      createSeededRandom(4)
    );

    expect(fish[0].alarm).toBeGreaterThan(0);
    expect(fish[0].vx).toBeGreaterThan(0);
  });

  it("鼠标靠近时鱼群散开", () => {
    const fish = [singleFish(500, 300)];

    stepSchool(
      fish,
      1 / 30,
      {
        width: 800,
        height: 600,
        time: 0,
        cellW: 10,
        cellH: 15,
        pointer: { x: 490, y: 300, active: true },
        creatures: []
      },
      createSeededRandom(4)
    );

    expect(fish[0].alarm).toBeGreaterThan(0);
    expect(fish[0].vx).toBeGreaterThan(0);
  });

  it("长时间推进后鱼群仍然有限且不会游出画布太远", () => {
    const fish = createSchool(1000, 700, 10, 15, createSeededRandom(6));
    const rand = createSeededRandom(6);

    for (let i = 0; i < 300; i += 1) {
      stepSchool(
        fish,
        1 / 30,
        {
          width: 1000,
          height: 700,
          time: i / 30,
          cellW: 10,
          cellH: 15,
          pointer: IDLE_POINTER,
          creatures: []
        },
        rand
      );
    }

    for (const f of fish) {
      expect(Number.isFinite(f.x)).toBe(true);
      expect(Number.isFinite(f.y)).toBe(true);
      expect(f.x).toBeGreaterThanOrEqual(-60);
      expect(f.x).toBeLessThanOrEqual(1060);
      expect(f.y).toBeGreaterThanOrEqual(-60);
      expect(f.y).toBeLessThanOrEqual(760);
    }
  });
});

describe("ocean-raster 字符格光栅化", () => {
  it("伸直的脊柱会沿身体铺出字符格，包围盒之外保持为空", () => {
    const raster = createOceanRaster(120, 60, 10, 15);
    const creature = straightCreature("shark", 300, 700, 300);
    rasterizeCreatures(raster, [creature], 0);

    const reach = creature.length * (shapeReach(getOceanShape("shark")) + 0.06) + 20;
    let body = 0;
    let edge = 0;
    for (let i = 0; i < raster.flag.length; i += 1) {
      if (!raster.flag[i]) continue;
      const x = (i % raster.cols) * raster.cellW + raster.cellW / 2;
      const y = Math.floor(i / raster.cols) * raster.cellH + raster.cellH / 2;
      expect(x).toBeGreaterThanOrEqual(700 - creature.length - reach);
      expect(x).toBeLessThanOrEqual(700 + reach);
      expect(y).toBeGreaterThanOrEqual(300 - reach);
      expect(y).toBeLessThanOrEqual(300 + reach);

      if (raster.flag[i] === FLAG_BODY) body += 1;
      if (raster.flag[i] === FLAG_EDGE) edge += 1;
    }

    expect(body).toBeGreaterThan(20);
    expect(edge).toBeGreaterThan(0);
  });

  it("不同造型铺出的格子数量不同：蝠鲼的翼展宽于鲨鱼", () => {
    const count = (species: OceanCreatureId) => {
      const raster = createOceanRaster(160, 80, 10, 15);
      rasterizeCreatures(raster, [straightCreature(species, 300, 800, 400)], 0);
      let cells = 0;
      for (let i = 0; i < raster.flag.length; i += 1) if (raster.flag[i]) cells += 1;
      return cells;
    };

    expect(count("manta")).toBeGreaterThan(count("shark"));
  });

  it("空画布与完全出画的生物不抛错", () => {
    const empty = createOceanRaster(0, 0, 10, 15);
    expect(() => rasterizeCreatures(empty, [straightCreature("whale", 300, 100, 100)], 0)).not.toThrow();

    const raster = createOceanRaster(40, 20, 10, 15);
    expect(() => rasterizeCreatures(raster, [straightCreature("whale", 300, -4000, -4000)], 0)).not.toThrow();
    expect(Array.from(raster.flag).every((flag) => flag === 0)).toBe(true);
  });
});

describe("ocean-world 背景世界", () => {
  it("包含大型生物、鱼群与布景，窄屏降低密度", () => {
    const desktop = createOceanWorld(1280, 800);
    const mobile = createOceanWorld(390, 844);

    expect(desktop.creatures.length).toBeGreaterThan(0);
    expect(desktop.fish.length).toBeGreaterThan(0);
    expect(desktop.scene.floorItems.length).toBeGreaterThan(0);
    expect(mobile.creatures.length).toBeLessThan(desktop.creatures.length);
    expect(mobile.fish.length).toBeLessThan(desktop.fish.length);
  });

  it("相同种子得到相同初始世界", () => {
    const a = createOceanWorld(1280, 800, 42);
    const b = createOceanWorld(1280, 800, 42);

    expect(a.creatures.map((item) => Array.from(item.nodes))).toEqual(
      b.creatures.map((item) => Array.from(item.nodes))
    );
    expect(a.fish.map((item) => item.x)).toEqual(b.fish.map((item) => item.x));
  });

  it("推进与缩放后状态保持有限", () => {
    const world = createOceanWorld(1280, 800, 5);

    for (let i = 0; i < 120; i += 1) {
      stepOceanWorld(world, 1 / 30, IDLE_POINTER);
    }
    resizeOceanWorld(world, 800, 600);
    for (let i = 0; i < 60; i += 1) {
      stepOceanWorld(world, 1 / 30, IDLE_POINTER);
    }

    expect(Number.isFinite(world.time)).toBe(true);
    for (const creature of world.creatures) {
      for (const value of creature.nodes) expect(Number.isFinite(value)).toBe(true);
    }
    for (const f of world.fish) {
      expect(Number.isFinite(f.x)).toBe(true);
      expect(Number.isFinite(f.y)).toBe(true);
    }
    expect(world.raster.cols).toBeGreaterThan(0);
    expect(world.raster.rows).toBeGreaterThan(0);
  });
});

describe("OceanBackground 组件与 Canvas 控制器", () => {
  it("组件对辅助技术隐藏且跨页面持久化，不提供开关控件", () => {
    const component = readFileSync("src/components/OceanBackground.astro", "utf8");

    expect(component).toContain('aria-hidden="true"');
    expect(component).toContain('transition:persist="ocean-background"');
    expect(component).toContain("data-ocean-canvas");
    expect(component).not.toContain("<button");
  });

  it("控制器在 window 监听指针移动并处理 reduced-motion 与页面隐藏暂停", () => {
    const script = readFileSync("src/scripts/ocean-background.ts", "utf8");

    expect(script).toContain('window.addEventListener("pointermove"');
    expect(script).toContain("prefers-reduced-motion: reduce");
    expect(script).toContain("visibilitychange");
    expect(script).toContain("document.hidden");
  });
});
