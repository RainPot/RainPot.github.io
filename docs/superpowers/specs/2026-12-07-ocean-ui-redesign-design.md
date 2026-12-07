# RainPot 博客蓝白海洋 UI 全面重构与 ASCII 海洋动态背景设计

**日期**：2026-12-07  
**分支**：`feat/ocean-ui-redesign`  
**工作区**：`.worktrees/ocean-ui-redesign`

## 1. 目标与约束

- **视觉定位**：将整个博客由暗色终端主题全面重构为**蓝白底色 · 纯净编辑室 / 海洋图鉴风**。
- **动态背景**：使用纯可打印 ASCII 字符构成的全屏动态海洋生态背景（Canvas 2D 引擎），默认缓慢移动，无背景开关控件。
- **文案与核心交互保留**：
  - 保留全站所有页面现有文案（首页标题/副标/按钮/`notes.ts` 代码块、导航文字、搜索栏 `$ grep` 与占位符、关于页文字、文章元信息及页脚统计文字）。
  - 保留 `$ grep` 实时全文打分排序与分页交互、文章目录（TOC）滚动高亮、KaTeX 公式静态渲染、图片灯箱交互、Astro `ClientRouter` 视图过渡、以及不蒜子访客统计。

## 2. 架构设计

### 2.1 ASCII 海洋动态背景（Canvas 2D 引擎）

1. **`src/lib/ocean-creatures.ts`（纯数据与几何函数）**
   - 仅使用可打印 ASCII 字符（`\x20-\x7e`），确保等宽字体下各行严格对齐。
   - 提供 `normalizeAsciiFrame`（补齐行宽）与 `mirrorAsciiFrame`（水平翻转并互换对称符号 `< > / \ ( ) [ ] { } ' \``）。
   - 收录海洋图鉴多帧造型：`smallFish`、`tropicalFish`、`jellyfish`（伞盖收缩/舒张两帧）、`turtle`（划水两帧）、`shark`（摆尾两帧）、`whale`（摆尾与喷水呼吸帧）、`seaweed`（水流摇曳两帧）、`coral`（多种分支/扇形/管状/桌面珊瑚）、`bubble`（`.`、`o`、`O`）。
2. **`src/lib/ocean-engine.ts`（纯状态仿真）**
   - 使用确定性 PRNG 生成四层景深场景：`far`（远景小鱼群，小字号低透明）、`mid`（中景海鱼、水母、海龟）、`near`（近景鲸鱼、鲨鱼与少数海鱼，大字号清晰但克制）、`floor`（海床字符带、海草、珊瑚与螺旋上升气泡）。
   - `stepOceanScene(state, dtSeconds, pointer)`：推进缓慢平顺的游动、正弦上下起伏、气泡上浮、海面波纹字符带更新，以及柔和的鼠标指针微扰动（近处气泡轻飘、小鱼轻微避让，移开后平滑阻尼恢复）。`dtSeconds` 上限钳制为 `0.1s`，避免标签页切换后瞬移。
   - 响应式：`width < 640` 时自动缩减远景鱼群数量与画布密度。
3. **`src/scripts/ocean-background.ts` & `src/components/OceanBackground.astro`**
   - 挂载固定定位、不拦截鼠标点击（`pointer-events: none`）、对辅助技术隐藏（`aria-hidden="true"`）的 `<canvas>`，并用 `transition:persist="ocean-background"` 跨页保持状态不重置。
   - 监听 `window` 指针移动、窗口缩放与页面可见性（`document.hidden` 时暂停循环）。
   - 支持 `prefers-reduced-motion: reduce`：仅绘制一帧静态均衡图鉴，不运行动画循环。
   - 移除旧版 `CosmicBackground.astro`、`src/components/react/ParticlesBackground.tsx`、`src/lib/background.ts` 及 `tests/background.test.ts`。

### 2.2 蓝白海洋编辑室 UI 重构

- **色彩系统（`src/styles/global.css`）**：
  - `color-scheme: light`；背景为由浅天光白 `#f8fbff` 到晴海蓝 `#ebf4fd` 再到柔雾海蓝 `#d7e9fb` 的纵向渐变。
  - 主阅读面与卡片采用高透白磨砂玻璃（`rgba(255, 255, 255, 0.84)` ~ `0.94`，`backdrop-filter: blur(18px)`）搭配淡海蓝描边（`rgba(20, 88, 160, 0.14)`）与轻盈海蓝投影。
  - 文字层次：深海墨蓝 `#0e2945`（主文）、海湾灰蓝 `#4a6c8e`（次级信息）、薄雾蓝 `#7593b2`（弱辅助）；主强调色 `#1565c0`，辅助青蓝 `#2b8fd9`。
- **模块重塑**：
  - **顶栏（`Header.astro`）**：透明顶栏流配合柔和磨砂白胶囊导航，保留滚动吸顶收起为右上角悬浮图标胶囊的交互与阈值（96px / 48px）。
  - **首页（`src/pages/index.astro`）**：保留原文案与按钮，将右侧 `terminal-card` 重塑为清爽通透的蓝白玻璃代码手账卡（淡海蓝标题条与亮色海洋语法着色）。
  - **文章列表（`blog/index.astro` / `page/[page].astro` / `ArticleCard.astro`）**：保留 `$ grep` 交互与过滤排序/分页逻辑；检索条改为白透玻璃栏，卡片改为海洋图鉴风（海蓝悬停导引竖条、浅海蓝圆角标签胶囊、柔和光晕）。
  - **文章详情（`BlogPostLayout.astro`）**：高可读白底纸面文章容器、浅冰蓝代码块、海蓝引用竖线、清晰的亮色 KaTeX 公式与表格；图片灯箱保持深海夜蓝半透明背景以确保看图对比度。
  - **关于页与页脚（`about.astro` / `BaseLayout.astro`）**：关于页重塑为居中海洋明信片磨砂卡；页脚采用轻透毛玻璃条并预留底部海床呼吸空间。

## 3. 验证策略

- **单元测试（Vitest）**：
  - 新增 `tests/ocean.test.ts`：覆盖纯可打印 ASCII 校验、行宽一致性、镜像对称性、场景确定性、景深层级、鼠标微扰动与越界折返、海面波纹与海床长度、组件无障碍与持久化属性。
  - 更新 `tests/header.test.ts` 适配海洋背景测试语义，保持所有既有测试（101+ 用例）全绿通过。
- **构建与本地运行检查**：
  - 执行 `npm run build` 验证 Astro 静态生成、图片处理与 KaTeX 公式渲染无错误。
  - 在本 worktree 启动 `npm run dev` 并验证首页、文章列表、文章详情、关于页均可正常响应。
