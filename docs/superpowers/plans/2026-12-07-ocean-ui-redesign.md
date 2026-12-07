# RainPot 博客蓝白海洋 UI 重构与 ASCII 海洋背景实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 RainPot 博客从暗色终端主题全面重构为蓝白底色 · 纯净编辑室海洋图鉴风，并用基于 Canvas 2D 的纯 ASCII 动态海洋生物背景替换原有粒子背景。

**Architecture:** 海洋生物字符造型（`src/lib/ocean-creatures.ts`）与场景物理仿真（`src/lib/ocean-engine.ts`）采用纯 TypeScript 实现以便 Vitest 完整覆盖；浏览器渲染层（`src/scripts/ocean-background.ts` + `src/components/OceanBackground.astro`）以 `transition:persist` 持久化画布，配合 `global.css` 及各 Astro 组件/页面完成全面蓝白海洋编辑室重塑。

**Tech Stack:** Astro 6, TypeScript, HTML5 Canvas 2D, CSS Custom Properties, Vitest + JSDOM

**Spec:** `docs/superpowers/specs/2026-12-07-ocean-ui-redesign-design.md`

## Global Constraints

- 保留全站所有既有文案（导航、Hero、`notes.ts`、`$ grep`、关于页、文章 Meta、页脚统计等），不新增或改写原有业务文字。
- 保留 `$ grep` 搜索打分、排序、分页逻辑与 TOC、KaTeX、图片灯箱、访客统计、`ClientRouter` 行为。
- 不添加背景控制开关，背景默认缓慢流动并支持 `prefers-reduced-motion: reduce` 静态降级。
- 所有 ASCII 海洋字符仅使用可打印 ASCII（`\x20-\x7e`），避免等宽字体宽度不一致导致错位。

## Review Focus

- `dtSeconds` 异常大（切回后台标签页）时，生物不能瞬移跨屏（需钳制单步时长 `<= 0.1s`）。
- `width <= 0` 或 `height <= 0` 窗口缩小时，场景生成与海面/海床构造不能产生除零或负 repeat 报错。
- `mirrorAsciiFrame` 镜像两次必须精确还原原帧，且非对称括号/斜杠需成对翻转、每行宽度一致。
- `prefers-reduced-motion: reduce` 或 `document.hidden` 下，Canvas 不应持续消耗 CPU 进行逐帧重绘。
- `Header`、`ArticleCard`、`BlogPostLayout`、`about` 改版后不得破坏现有 `header.test.ts`、`article-filter`、`article-toc`、`visitor-stats` 及 `npm run build` 契约。

---

### Task 1: ASCII 海洋生物造型库（`src/lib/ocean-creatures.ts`）

**Files:**
- Create: `src/lib/ocean-creatures.ts`
- Test: `tests/ocean.test.ts`

**Interfaces:**
- Produces:
  - `export type OceanSpecies = "smallFish" | "tropicalFish" | "jellyfish" | "turtle" | "shark" | "whale" | "coral" | "seaweed" | "bubble"`
  - `export type OceanFacing = "left" | "right"`
  - `export type OceanSpriteDefinition = { id: string; species: OceanSpecies; facing: OceanFacing; frames: string[][] }`
  - `export function normalizeAsciiFrame(lines: readonly string[]): string[]`
  - `export function mirrorAsciiFrame(lines: readonly string[]): string[]`
  - `export function getOceanSpriteCatalog(): OceanSpriteDefinition[]`
  - `export function getOceanSpriteById(id: string): OceanSpriteDefinition`

- [ ] **Step 1: Write the failing tests for creature catalog, ASCII safety, normalization, and mirroring**
- [ ] **Step 2: Run `npx vitest run tests/ocean.test.ts` to verify failure**
- [ ] **Step 3: Implement `src/lib/ocean-creatures.ts`**
- [ ] **Step 4: Run `npx vitest run tests/ocean.test.ts` to verify pass**

---

### Task 2: Canvas 2D 海洋状态仿真引擎（`src/lib/ocean-engine.ts`）

**Files:**
- Create: `src/lib/ocean-engine.ts`
- Test: `tests/ocean.test.ts`

**Interfaces:**
- Consumes: `OceanSpecies`, `OceanFacing`, `OceanSpriteDefinition`, `getOceanSpriteCatalog`, `getOceanSpriteById`, `mirrorAsciiFrame` from `./ocean-creatures`
- Produces:
  - `export type OceanLayer = "far" | "mid" | "near" | "floor"`
  - `export type OceanPointer = { x: number; y: number; active: boolean }`
  - `export type OceanSwimmer = { id: string; spriteId: string; species: OceanSpecies; layer: Exclude<OceanLayer, "floor">; facing: OceanFacing; x: number; y: number; vx: number; bobAmp: number; bobFreq: number; phase: number; animSpeed: number; fontSize: number; opacity: number; color: string; offsetX: number; offsetY: number }`
  - `export type OceanBubble = { id: string; x: number; y: number; vy: number; wobbleAmp: number; wobbleFreq: number; phase: number; char: "." | "o" | "O"; fontSize: number; opacity: number; offsetX: number }`
  - `export type OceanFloorItem = { id: string; spriteId: string; species: "coral" | "seaweed"; xRatio: number; fontSize: number; opacity: number; color: string; phase: number; animSpeed: number }`
  - `export type OceanSceneState = { width: number; height: number; compact: boolean; time: number; swimmers: OceanSwimmer[]; bubbles: OceanBubble[]; floorItems: OceanFloorItem[] }`
  - `export function createOceanScene(width: number, height: number, seed?: number): OceanSceneState`
  - `export function resizeOceanScene(state: OceanSceneState, width: number, height: number): OceanSceneState`
  - `export function stepOceanScene(state: OceanSceneState, dtSeconds: number, pointer?: OceanPointer): OceanSceneState`
  - `export function selectSpriteFrame(sprite: OceanSpriteDefinition, facing: OceanFacing, phase: number): string[]`
  - `export function buildSurfaceWaveLine(cols: number, time: number): string`
  - `export function buildSeabedLine(cols: number): string`

- [ ] **Step 1: Add failing simulation tests (determinism, layer depth, dt clamping, wrap-around, pointer perturbation, zero-size guard, surface wave & seabed)**
- [ ] **Step 2: Run `npx vitest run tests/ocean.test.ts` to verify failure**
- [ ] **Step 3: Implement `src/lib/ocean-engine.ts`**
- [ ] **Step 4: Run `npx vitest run tests/ocean.test.ts` to verify pass**

---

### Task 3: Canvas 2D 背景组件与客户端脚本（`OceanBackground.astro` & `src/scripts/ocean-background.ts`）

**Files:**
- Create: `src/scripts/ocean-background.ts`
- Create: `src/components/OceanBackground.astro`
- Delete: `src/components/CosmicBackground.astro`, `src/components/react/ParticlesBackground.tsx`, `src/lib/background.ts`, `tests/background.test.ts`
- Test: `tests/ocean.test.ts`

- [ ] **Step 1: Add component contract tests in `tests/ocean.test.ts` (`aria-hidden="true"`, `transition:persist="ocean-background"`, `pointermove` on window, `prefers-reduced-motion` support)**
- [ ] **Step 2: Run `npx vitest run tests/ocean.test.ts` to verify failure**
- [ ] **Step 3: Implement `src/scripts/ocean-background.ts` and `src/components/OceanBackground.astro`, remove obsolete Cosmic/Particles background files**
- [ ] **Step 4: Run `npx vitest run tests/ocean.test.ts` to verify pass**

---

### Task 4: 蓝白海洋编辑室 UI 全面重构（样式、布局与页面）

**Files:**
- Modify: `src/layouts/BaseLayout.astro`
- Modify: `src/components/Header.astro`
- Modify: `src/pages/index.astro`
- Modify: `src/components/ArticleCard.astro`
- Modify: `src/pages/blog/index.astro`
- Modify: `src/pages/blog/page/[page].astro`
- Modify: `src/layouts/BlogPostLayout.astro`
- Modify: `src/pages/about.astro`
- Modify: `src/styles/global.css`
- Modify: `tests/header.test.ts`

- [ ] **Step 1: Update `tests/header.test.ts` to verify light ocean theme header structure and update comment/assertion from particles to ocean background**
- [ ] **Step 2: Update `BaseLayout.astro` (`OceanBackground`, `theme-color: #eaf3fc`, ocean footer shell)**
- [ ] **Step 3: Refactor `Header.astro`, `index.astro`, `ArticleCard.astro`, `blog/index.astro`, `blog/page/[page].astro`, `BlogPostLayout.astro`, `about.astro` structure/classes where needed while keeping all text copy and `$ grep` / filter / pagination attributes intact**
- [ ] **Step 4: Rewrite `src/styles/global.css` with complete light blue-and-white ocean editorial design system (color tokens, frosted glass surfaces, ocean canvas & light rays layer, header & condensed capsule, hero & glass code notebook card, `$ grep` bar & ocean article cards, light paper markdown/code/KaTeX/TOC/lightbox styles, about postcard, responsive rules)**
- [ ] **Step 5: Run `npm test -- --run` and `npm run build` to verify all tests pass and static site builds cleanly**

---

### Task 5: 本地开发服务启动与全链路验证

- [ ] **Step 1: Commit changes on `feat/ocean-ui-redesign` branch inside worktree**
- [ ] **Step 2: Start `npm run dev` in `.worktrees/ocean-ui-redesign` and verify HTTP 200 on `/`, `/blog/`, `/about/`**
- [ ] **Step 3: Report local URL, worktree path, and visual/functional verification summary to user**
