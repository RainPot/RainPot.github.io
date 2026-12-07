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

describe("ocean-engine 动态场景仿真", () => {
  it("相同种子生成一致场景，不同种子生成不同位置布局", () => {
    expect(createOceanScene(1280, 800, 42)).toEqual(createOceanScene(1280, 800, 42));
    expect(createOceanScene(1280, 800, 42)).not.toEqual(createOceanScene(1280, 800, 99));
  });

  it("场景涵盖远景/中景/近景游动生物以及海床与气泡，且近景字号大于远景", () => {
    const scene = createOceanScene(1280, 800);
    const farSwimmers = scene.swimmers.filter((s) => s.layer === "far");
    const nearSwimmers = scene.swimmers.filter((s) => s.layer === "near");

    expect(farSwimmers.length).toBeGreaterThan(0);
    expect(nearSwimmers.length).toBeGreaterThan(0);
    expect(scene.bubbles.length).toBeGreaterThan(0);
    expect(scene.floorItems.length).toBeGreaterThan(0);

    const maxFarSize = Math.max(...farSwimmers.map((s) => s.fontSize));
    const minNearSize = Math.min(...nearSwimmers.map((s) => s.fontSize));
    expect(minNearSize).toBeGreaterThan(maxFarSize);
  });

  it("窄屏进入 compact 模式并降低实体密度", () => {
    const desktop = createOceanScene(1280, 800);
    const mobile = createOceanScene(390, 844);

    expect(desktop.compact).toBe(false);
    expect(mobile.compact).toBe(true);
    expect(mobile.swimmers.length).toBeLessThan(desktop.swimmers.length);
  });

  it("宽高为 0 或负数时安全降级而不产生 NaN 或抛错", () => {
    const scene = createOceanScene(0, -100);
    const stepped = stepOceanScene(scene, 0.016);
    const resized = resizeOceanScene(stepped, 0, 0);

    expect(Number.isFinite(resized.time)).toBe(true);
    expect(buildSurfaceWaveLine(0, 1)).toBe("");
    expect(buildSeabedLine(-5)).toBe("");
  });

  it("单步 dtSeconds 过大时会被钳制，防止后台切换回来后生物瞬移", () => {
    const initial = createOceanScene(1280, 800, 7);
    const firstNormal = stepOceanScene(initial, 0.1);
    const jumped = stepOceanScene(initial, 60);

    expect(jumped.time).toBeCloseTo(firstNormal.time, 5);
    expect(jumped.swimmers[0].x).toBeCloseTo(firstNormal.swimmers[0].x, 5);
  });

  it("游动生物越过屏幕边缘后会平滑折返另一侧", () => {
    const scene = createOceanScene(1000, 700, 1);
    const target = scene.swimmers.find((s) => s.facing === "right")!;
    target.x = 1400;

    const next = stepOceanScene(scene, 0.05);
    const updated = next.swimmers.find((s) => s.id === target.id)!;
    expect(updated.x).toBeLessThan(0);
  });

  it("鼠标靠近时产生温和位移扰动，移开后逐渐回弹恢复", () => {
    const scene = createOceanScene(1200, 800, 11);
    const fish = scene.swimmers[0];
    fish.x = 500;
    fish.y = 400;
    fish.offsetX = 0;
    fish.offsetY = 0;

    const disturbed = stepOceanScene(scene, 0.05, { x: 520, y: 410, active: true });
    const disturbedFish = disturbed.swimmers[0];
    const distMagnitude = Math.hypot(disturbedFish.offsetX, disturbedFish.offsetY);
    expect(distMagnitude).toBeGreaterThan(0);
    expect(distMagnitude).toBeLessThan(40);

    let relaxed = disturbed;
    for (let i = 0; i < 40; i += 1) {
      relaxed = stepOceanScene(relaxed, 0.05, { x: 0, y: 0, active: false });
    }
    expect(Math.hypot(relaxed.swimmers[0].offsetX, relaxed.swimmers[0].offsetY)).toBeLessThan(distMagnitude * 0.25);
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
