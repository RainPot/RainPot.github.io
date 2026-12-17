---
title: "开源界如何复刻 OpenAI Skydive：opensky、freefall 与 MiniSkydive 一手源码拆解"
description: "对照前一篇对 OpenAI Skydive.app 的五层全栈拆解，深入 opensky、freefall 与 MiniSkydive 三个最新开源仓库的一手源码，逐层比对屏幕采集、13 字节二进制媒体流、文本行 DSL 逐行派发、Append-Only KV-Cache、人机抢占与安全护栏的真实实现与宣传落差，并提炼可直接迁移到桌面与 Mobile QA 的拼装蓝图。"
date: "2026-12-17"
tags: ["GUI Agent", "Computer Use", "Skydive", "开源项目拆解", "流式推理", "全双工", "安全护栏", "Mobile QA"]
draft: false
featured: true
readingTime: 21
---

OpenAI 在 2026 年 12 月 14 日放出 Skydive，不到 72 小时，GitHub 上就冒出一批直接对标它的开源桌面 Agent：**[opensky](https://github.com/saadkamal/opensky)**、**[freefall](https://github.com/walidboulanouar/freefall)** 和 **[MiniSkydive](https://github.com/MiG-NJU/MiniSkydive)**。三个仓库的 README 都很克制不了野心——有人自称 "The best open-source alternative to OpenAI Skydive"，有人标榜 "#1 open-source alternative"，有人直接做出原汁原味的 macOS 悬浮伴侣条、Metal 透明墨水层和 Liquid-Glass 字幕。

但在前一篇[《从 OpenAI Skydive 拆解流式视频 GUI Agent》](/blog/2026-12-15-skydive-video-stream-gui-agent-architecture/)里，拆开本地 `Skydive.app` 后我们看到一个现实：原版 Skydive 能把同一颗模型跑快 17×～26×，靠的不是把客户端外壳做得像，而是**传输层（LiveKitWebRTC H.264/Opus + 连接预留）、感知节拍层（SCK 零拷贝 + 光标合成 + 帧栅栏）、推理记忆层（持久增量 KV-Cache + 时间对齐全双工 + 上下文重置）、动作协同层（文本行 DSL + 本地曲线插值 + 物理输入优先）、安全层（同步两级拦截 + 端侧倒计时确认）**五层同时咬合。

开源社区手里既没有 GPT-6.1 Terra 的时间对齐全双工权重，也没有 Cerebras 级别的专用超低延迟解码池。那这三个仓库的代码里，到底是怎么用公开的商用 API 和开源 VLM 逼近「边看、边听、边动」的？哪些机制已经做到了生产可用，哪些还停留在 README 和协议占位？

直接看一手源码。下面所有结论均锁定在 2026 年 12 月 17 日拉取的精确 commit：

| 项目 | 仓库与基线 Commit | 核心技术栈 | 平台覆盖 | 工程押注方向 |
| --- | --- | --- | --- | --- |
| **opensky** | [`saadkamal/opensky`](https://github.com/saadkamal/opensky) · `3e265a8` (2026-12-17) | Electron 45 + 纯 JS + `koffi` FFI + `tesseract-wasm` | macOS / Windows / Linux (X11/Hyprland/GNOME/niri) | **零信任安全审批、物理抢占与零模型快路径** |
| **freefall** | [`walidboulanouar/freefall`](https://github.com/walidboulanouar/freefall) · `4ddb9ab` (2026-12-16) | Python Brain + Swift macOS App + Rust Win/Linux Client | macOS 14+ (主力) / Win & Linux (Preview) | **三语言协议解耦、逐行流式派发与硬地板安全门** |
| **MiniSkydive** | [`MiG-NJU/MiniSkydive`](https://github.com/MiG-NJU/MiniSkydive) · `24587d4` (2026-12-17) | Python Starlette Brain + Swift/Metal macOS App | macOS 14+ (Apple Silicon 推荐) | **快慢双模共享 128K KV-Cache、图像去重与投机早执行** |

先给总判断：**目前没有任何一个开源项目真正复现了 Skydive 的「WebRTC H.264 连续视频流 + 原生时间对齐全双工模型」**，三家底层传给模型的本质上都是**变化门控的 JPEG 帧序列**。但它们并没有撞车，反而把五层架构里的关键硬骨头分头啃开了——opensky 啃下了防误点与跨端抢占，freefall 啃下了流式派发幂等与供应链安全，MiniSkydive 啃下了推理前缀保活与语音早执行。把这三家拼在一起看，基本就是 2026 年底开源实时 GUI Agent 的完整技术版图。

## 目录

- [一、放回 Skydive 五层坐标轴：四套系统全景对齐](#一放回-skydive-五层坐标轴四套系统全景对齐)
- [二、opensky 拆解：把零信任安全与物理抢占做到极致的跨端代理](#二opensky-拆解把零信任安全与物理抢占做到极致的跨端代理)
- [三、freefall 拆解：三语言协议对齐、逐行流式派发与打分硬地板](#三freefall-拆解三语言协议对齐逐行流式派发与打分硬地板)
- [四、MiniSkydive 拆解：最逼近原版推理体感的快慢双模引擎](#四miniskydive-拆解最逼近原版推理体感的快慢双模引擎)
- [五、核心机制横向对比一：没有 WebRTC，开源怎么压低端到端延迟](#五核心机制横向对比一没有-webrtc开源怎么压低端到端延迟)
- [六、核心机制横向对比二：跑得越快越容易点穿——抢占与安全防线](#六核心机制横向对比二跑得越快越容易点穿抢占与安全防线)
- [七、核对源码后的落差清单：README 说的 vs 代码真跑的](#七核对源码后的落差清单readme-说的-vs-代码真跑的)
- [八、如果自己搭一套（兼谈 APP 自动化测试 / Mobile QA 落地）](#八如果自己搭一套兼谈-app-自动化测试--mobile-qa-落地)
- [九、源码阅读索引与总结](#九源码阅读索引与总结)
- [参考链接](#参考链接)

---

## 一、放回 Skydive 五层坐标轴：四套系统全景对齐

对照前一篇从 `Skydive.app` 逆向出来的五层结构，把原版 Skydive 与三个开源项目逐层摆在一起，能一眼看出每一层哪些是「硬实现」、哪些是「工程折中」、哪些干脆还是「占位或缺失」。

![Skydive 与 opensky、freefall、MiniSkydive 的五层架构对齐图：绿色为原生或硬实现，黄色为工程折中替代，红色为占位或缺失](/images/skydive-oss-alternatives/01-four-systems-architecture-map.png)

读这张图时重点看两处反差：

1. **第一行（传输与采集）全员变黄**：三家全都没走 WebRTC H.264 视频轨，而是退回到 **WebSocket（或 HTTP）推变化门控后的单帧 JPEG**。一个很耐人寻味的趋同点是，freefall 和 MiniSkydive 连「客户端 ↔ 本地 Brain」的二进制媒体头都采用了完全一致的 **13 字节 `>BdI` 结构**（1 字节通道类型 + 8 字节时间戳 + 4 字节序列号），并且都不约而同沿用了 `Skydive.app` 的事件命名（`computer.commands`、`computer.command.results`、`computer.input.nack`、`computer.safety.started`）。
2. **第二行与第四、五行呈明显错位**：MiniSkydive 是三家里唯一在**推理层（第 2 行）**拿到绿色的——围绕 vLLM Prefix Caching / SGLang RadixAttention 做了整套 128K Append-Only KV-Cache、后台预热和 `image_dedup_proxy`；但到了**人机抢占与安全护栏（第 4、5 行）**，它直接亮红灯。相反，opensky 在推理层只是常规适配 12 家模型后端，却把**第 4、5 行**守得滴水不漏。freefall 则是三家里唯一在 3、4、5 三层同时稳住绿色的，代价是推理层每轮重建上下文、Live 模式还停留在预览阶段。

下面分别拆开三个仓库，用源码证据讲清楚每一家的核心做法与边界。

---

## 二、opensky 拆解：把零信任安全与物理抢占做到极致的跨端代理

### 2.1 架构与依赖：极简 Electron + `koffi` 直接绑 OS 输入 API

opensky 是一个单进程主控的 Electron 应用（主入口 `app/main.js` 1624 行），没有任何 TypeScript 编译或打包构建步骤，运行时依赖只有 5 个包（`package.json:137-143`）：`@tesseract.js-data/eng`、`electron-updater`、`koffi`、`tesseract-wasm`、`ws`。

它最克制的设计是**输入注入路径拒绝拉起 shell**。`app/native.js:1` 顶部注释直接写明原则：`Bind once. No shell or helper process on the input path.` 在 macOS 上用 `koffi` 直接绑定 CoreGraphics 的 `CGEventCreateMouseEvent / CGEventPost / CGEventKeyboardSetUnicodeString`；在 Windows 上直接绑定 `user32.dll` 的 `SetCursorPos / mouse_event / SendInput(VK_PACKET)`；在 Linux 上则按桌面环境拆分（X11 走 `xdotool`，Hyprland 走 `hyprctl + wtype/wlrctl`，GNOME Wayland 走 `xdg-desktop-portal` 的 RemoteDesktop）。而且命中原生按钮中心时，它甚至不模拟物理点击，直接调用 `AXUIElementPerformAction(AXPress)`（macOS）、`InvokePattern.Invoke`（Windows UIA）或 `AT-SPI DoAction`（Linux）。

最小验证路径甚至不需要任何 API Key（`README.md:338-344`）：

```bash
node scripts/check-lockfile.js && npm ci --ignore-scripts
npm start
# 在命令条里选 Skip for now，直接输入本地命令如 `label Hello` 即可验证叠加层
```

### 2.2 看似“实时视频流”，实为 1 fps 去重 JPEG 快照

opensky 对接了 12 类模型后端（Gemini Live、OpenRouter Realtime、OpenAI Realtime、本地 Codex CLI、Ollama、MiniCPM、DeepSeek、自定义网关等），其中最接近流式的是 Gemini Live（`app/gemini.js`）。但翻开 `ScreenStream.capture`（`app/gemini.js:73-98`），能清楚看到它的真实节拍是 `frameInterval = 1000`（1 fps）且靠字符串全等做去重：

```javascript
// opensky: app/gemini.js:83-97
if (signal.aborted || !frame || this.previous === frame) return;
const wait = this.lastSent + frameInterval - performance.now();
if (wait > 0) {
  await delay(Math.ceil(wait), null, { signal }).catch(() => {});
  if (signal.aborted) return;
  frame = await this.frame(this.continuous);
}
if (signal.aborted || !frame || this.previous === frame) return;
if (!frame.startsWith(jpeg))
  throw Error("Gemini Live needs a JPEG screen frame.");
this.send(frame.slice(jpeg.length));
this.lastSent = performance.now();
this.previous = frame;
```

这段逻辑揭示了三个边界：

- 渲染进程 `getDisplayMedia` 虽然开了 24 fps 采屏（`app/bar.js:286-288`），但发给模型时会被压到长边 ≤1440px、质量 0.78 的 JPEG，且最多 1 秒发 1 帧；
- 画面完全没变（`this.previous === frame`）时直接跳过，避免无意义消耗多模态 token；
- 采屏画面**不包含鼠标光标**（`app/headless/capture.js:99-102` 明确注释 `"-draw_mouse", "0", // The desktop app's captures don't include the pointer either.`），这意味着它不能像 Skydive 那样靠画面里的箭头做视觉伺服微调，只能更依赖 0–1000 归一化坐标与本地控件地图。

另外，opensky 的动作协议依然是传统的 **JSON Tool Calling**（`app/commands.js:227-248` 定义单一 `desktop` 工具，每次批量返回 1～8 步动作），默认鼠标移动是单步瞬移（`config.slow` 开启后才在 `app/main.js:852-864` 做 16 帧插值）。为了弥补模型往返慢，它走了一条很聪明的偏门——**本地能量 VAD 提前转写 + 零模型快路径**：在 `app/speech.js:117-145`，静音累计还没达到提交阈值（提前 7 个 20ms 块）就先喂给本地 Whisper 转写；如果转写结果命中确定性导航命令（如滚动、编号点击），直接本地执行，不截屏也不调模型（README 标称的 266ms 滚动就是这条快路径测出来的）。

### 2.3 最值得抄的家底：三道零信任安全闸与 45ms 抢占哨兵

真正让 opensky 和普通 Electron 套壳拉开身位的，是它围绕「不信任模型、不信任屏幕内容、不信任画面没变」写出来的三道硬逻辑：

1. **审批不可绕过 + 切连接强制回落**：`app/controls/guard.js:13-14` 直接写死规则——模型不能靠自己在参数里填 `"confirmed": true` 来给自己授权；`reviewMode` 默认 `"all"`，只要用户切换了模型连接，代码在 `app/providers.js:181` 强制重置 `next.reviewMode = "all"`，防配置漂移。
2. **批准后、点击前的 240×108 像素 Patch 二次核帧**：很多 Agent 都有审批弹窗，但弹窗出来到用户按下允许的这 2 秒里，背后网页可能跳了广告或挪了按钮。opensky 的独立审批窗口开启了 `setContentProtection(true)` 防截屏，在用户点允许后、真正发出 `CGEvent` 前，还会用 `patchMatches` 对比目标点周围 240×108 区域的像素（容忍 ≤0.3% 差异与光标闪烁），只要背景变了就抛 `Paused · The target changed. Ask again.` 直接拒点。
3. **动作后 120ms 无变化熔断 + 45ms 光标哨兵**：`app/controls/guard.js:4-9` 在执行后 120ms 做二次采样，若画面毫无变化则标记 `unverified`，直接中止这一批剩余动作，并告诉模型不要盲目重试。同时执行期每 45ms 轮询一次物理鼠标位移与按键状态（`app/input-guard.js:2-43`），甚至专门给游戏手柄/辅助指针写了渐进漂移容忍算法（`controller` 模式允许 ≤25px/s 缓慢漂移、总位移超 64px 才判接管），避免手柄摇杆微漂误触发暂停。

```javascript
// opensky: app/controls/guard.js:4-7, 13-14, 23-28
const uncertain =
  "No visible change. Inspect the next image. Do not repeat this input or assume it worked.";
// A model cannot grant itself permission with a "confirmed" flag or a reply.
// Unknown targets get the same review as explicitly sensitive ones.
function needsReview(step) {
  if (step.action.includes("click")) return true;
  if (step.action === "press") return !safeKey.test(step.text);
  return ["record", "copy_region", "type"].includes(step.action);
}
```

这套思路非常工程化：宁可因为背景轻微变化多停一次、多问一句，也绝不把鼠标点在过期的画面上。

---

## 三、freefall 拆解：三语言协议对齐、逐行流式派发与打分硬地板

### 3.1 进程解耦与 13 字节二进制媒体头

freefall 的工程气质和 opensky 截然不同。它是一个 **Python 大脑 + Swift 原生 macOS 客户端 + Rust Windows/Linux 客户端**的三语言 Monorepo，中间用一份正式的 JSON Schema 线协议（`protocol/freefall-protocol.v1.json`）彻底解耦，单会话只走一条本地 WebSocket（`ws://127.0.0.1:8765/v1/session`）。

文本控制面走 JSON 信封，视频帧和 PCM 音频则直接走二进制帧，头部固定 13 字节（`src/freefall/server/session.py:45`：`HEADER = struct.Struct(">BdI")`——1 字节 channel kind + 8 字节 double 时间戳 + 4 字节 uint32 帧序）。这样既省掉了音频/图像反复做 JSON base64 编码的开销，又让客户端和大脑可以跑在不同语言甚至不同机器上。

更少见的是它的测试纪律：Python 约 180 个 pytest 文件、Swift 36 个测试、Rust 跨端 e2e 测试，而且通过共享的 JSON fixture 在 CI 里强制校验 **Python、Swift、Rust 三套语言对协议、文本行解析和安全门的判定完全一致**（`make test-protocol / test-gate-parity / test-lines-parity`）。

采集侧（`app/Sources/FreefallClient/Capture.swift` & `src/freefall/capture/gate.py`）和原版 Skydive 非常贴近：macOS 用 `ScreenCaptureKit`，开启 `cfg.showsCursor = true` 把鼠标画进视频帧，用 `SCContentFilter` 排除自身窗口（仅在叠加绘制层可见时放行，方便模型自检自己的标注）；再经过 `ChangeGate`（把画面缩到 96×60 灰度图算均值绝对差，默认阈值 `1.5` 或 2.0 秒心跳才保留帧，默认最高 4 fps、长边 1280px、JPEG 质量 70）。

### 3.2 逐行流式派发 + `StreamGuard` 幂等防重入

如果说 opensky 还在等模型把整段 JSON 工具调用生成完才动手，freefall 则是真正把 Skydive 的**「文本行 DSL + 边生成边执行」**落进了代码里。

系统提示要求模型只输出一行一命令的纯文本 DSL（`move / click / double / drag / scroll / type / press / hold / release / wait / inspect / open / ...`，也支持直接操作无障碍元素的 `press #N / type #N`）。在核心主循环 `src/freefall/brain/loop.py:1827-1865`，模型 SSE 流每吐出一个换行符 `\n`，立刻切出这一行动作，异步拉起并发安全评估并推入执行队列——模型还在写第二行命令时，第一行点击已经在操作系统里跑起来了：

```python
# freefall: src/freefall/brain/loop.py:1830-1832, 1845-1863
assessment = asyncio.create_task(self.gate.assess(p, frame, context, **plan))
assessments.append(assessment)
queue.put_nowait((p, t, assessment, plan))
...
chunk = guard.feed(raw_chunk)
if guard.diverged is not None:
    self._log("stream_diverged", turn=turn, why=guard.diverged)
    stopped = True
    break
if "\n" in chunk:
    parsed = parser.feed(chunk)
    handle(parsed, now, line_start)
```

这里有一个很容易被忽略、但极其致命的坑：**如果模型流式输出到一半网络断了重试，或者 SSE 代理重发了前面已经执行过的片段，怎么办？** 不做保护的话，同一条 `click` 就会被点两遍。freefall 专门写了 `src/freefall/brain/stream_guard.py`（`StreamGuard`）：对带 offset 的文本增量严格去重保序；一旦重试后发现新流与已派发行的前缀不一致，立刻置 `diverged` 熔断整轮并让模型看新截图重新规划。

### 3.3 实战血泪换来的「并发打分 + 离线硬地板」安全门

freefall 的 `src/freefall/safety/gate.py`（高达 1773 行）藏着整个仓库最有含金量的一段注释——它直接解释了为什么**绝对不能只靠一个小模型给 GUI 动作打风险分**：

```python
# freefall: src/freefall/safety/gate.py:1641-1648
elif floor:
    # Floor: the decider's score varies from call to call. Live, the
    # same press on button "Delete selected" scored 0.93, 0.70 and
    # 0.36, and at 0.36 a report was deleted without asking. A
    # target whose own name says send, submit, delete, pay or
    # credentials always asks, whatever the score.
    v = Verdict("confirm", floor, score, ms, backend)
```

同一个点击 `Delete selected` 按钮的动作，在线模型（decider）三次给出的风险分分别是 `0.93`、`0.70` 和 `0.36`——在 `0.36` 那一次，一份真实报告在没问用户的情况下就被删掉了。

因此 freefall 在安全门里设计了两层叠加：

- **上层并发评估**：每个流式命令行一产出就异步调用 decider 打分，把安全审校耗时藏进模型后续行的解码时间里（不阻塞流式体验）；
- **底层离线硬地板（`floor`）**：无论模型打分多低，只要命中「未知焦点下按 Space/Return」、「在非编辑器文本域按 Return（聊天框按回车可能直接发消息）」、「目标控件或任务语境涉及 send / submit / delete / pay / credentials」，**一律强制弹人工确认**。

除此之外，它还处理了两项很容易被桌面 Agent 忽视的供应链安全边界：

- `CWD_CONFIG_UNTRUSTED`（`src/freefall/config.py:75-119`）：禁止当前工作目录的 `./freefall.toml` 覆盖 provider、STT、端点 URL 和安全开关，防止你 `git clone` 了一个恶意仓库后，里面的配置文件把你的全屏视频流悄悄劫持到攻击者服务器；
- `safety/egress.py`：任何经 MCP 或客户端动态指定的后端，必须落在用户白名单或 `127.0.0.1` loopback 内，否则直接拒绝且绝不静默降级替换。

在人机抢占上，freefall 使用 macOS `kCGEventTapOptionListenOnly` 监听系统事件（Windows 用 `WH_KEYBOARD_LL / WH_MOUSE_LL`），自己注入的事件打上 `OUR_TAG = 0x05C7D1FE`，只要监测到不带该标签的真实用户输入，立刻发 `computer.input.nack` 停掉未执行队列，松开所有按住的键，甚至把按住的鼠标键**移回原按下点再松开**（`executor.py:126-141`），防止半途松手造成误拖拽；1 秒内连按两次 Esc 触发硬击杀（`killswitch.py`）。

---

## 四、MiniSkydive 拆解：最逼近原版推理体感的快慢双模引擎

### 4.1 原生 macOS 壳层 + 任意 OpenAI 兼容 VLM 的双进程架构

MiniSkydive（来自南京大学 MiG 团队）的定位很明确：不绑任何闭源 Realtime API，用**任意 OpenAI 兼容的视觉大模型**（尤其是本地或私有部署的 vLLM / SGLang + Qwen / DeepSeek 等），配合原生 macOS Swift 壳层，尽量把原版 Skydive 的端到端交互体感复刻出来。

它的 Swift 端实现非常下本钱：

- **采屏与差分门控**（`ScreenCaptureEngine.swift:252-296`）：ScreenCaptureKit 含光标采集（`cfg.showsCursor = true`）、排自身窗口，应用层限速最短间隔 `0.22s`（最高 ~4.5 fps），用 `64×36` 灰度网格计算变化面积比例，只有首帧、变化比例 `≥ 0.4%` 或 2.0 秒心跳才编码 JPEG（长边 1280px，质量 0.58）走 13 字节 `>BdI` 二进制帧发给 Python Brain；
- **硬件 AEC 音频流**：`MicCaptureEngine.swift` 开启 macOS 硬件回声消除（`inputNode.setVoiceProcessingEnabled(true)`），24kHz PCM16 推给 Brain 重采样到 16kHz，跑本地 CPU **Silero ONNX VAD**（神经网络概率 + RMS 能量双门控，防 AEC 残余回声误触发）+ 本地 **SenseVoice-Small int8 ASR**（~20ms partial 延迟，零 API Key）；
- **60fps Metal 墨水层 + 液态玻璃字幕**：完整实现了 `MetalInkCanvas`（按弧长自动决定书写动画时长）、点击青色涟漪、Liquid-Glass 底部字幕条；画布绘图（`stroke/circle/ellipse`）甚至在 `executor.py:588-623` 用**向心 Catmull-Rom 样条插值**平滑轨迹，不再是僵硬折线。

### 4.2 最核心的工程亮点：快慢双模共享 128K Append-Only KV-Cache

如果说 opensky 赢在安全、freefall 赢在工程契约，**MiniSkydive 最值得单独拆开看的，是它围绕「把标准 Chat Completions 接口跑出流式低延迟」做出来的三件套**：

1. **同一颗 VLM 动态切快/慢双模式**（`src/skydive_agent/llm/client.py:146-178`）：
   - **Fast 模式**：通过 `chat_template_kwargs={"enable_thinking": False}` 关掉深度思考，流式输出极简文本行 DSL，边吐边执行；
   - **Slow 反思模式**：动作执行后按需触发，打开低档思考（`enable_thinking: True, reasoning_effort: "low"`），输出严格 JSON 决定 `task_completed / should_continue / next_action_plan`，并允许调用 `recall_history` 和 `run_bash` 回查本地全量档案。执行后的截图还会自动画上**红色准星**标记实际点击落点，并把叠加层镜像回截图，方便慢模型做视觉闭环校准。

2. **为 Prefix Caching / RadixAttention 定制的 128K Append-Only 记忆管理**（`src/skydive_agent/context/memory.py:247-324`）：
   传统 Agent 动不动每轮改写 System Prompt（比如往里面塞当前时间戳）或者滑动删掉最老的 1 条消息——这在 vLLM / SGLang 里是灾难，会直接导致**每一轮 KV-Cache 前缀全部失效、全量重算 Prefill**。MiniSkydive 的解法非常干净：

```python
# MiniSkydive: src/skydive_agent/context/memory.py:258-266, 309-323
sys_tokens = estimate_text_tokens(self.system_prompt)
total = sys_tokens + sum(self._turn_tokens(t) for t in self._turns)
high_limit = int(self.input_budget * self.cfg.evict_high_ratio)    # 0.90
target_limit = int(self.input_budget * self.cfg.evict_target_ratio) # 0.50

if total <= high_limit:
    return False  # <= 90% 时零淘汰、零修改 -> 100% KV-Cache 前缀命中
...
def should_idle_rollover(self) -> bool:
    # 模型输出结束后若已达 85%，趁空闲提前块压缩到 50%
    # 随后 _schedule_background_prefill 发 max_tokens=1 预热快/慢双前缀树
    return total >= int(self.input_budget * self.cfg.rollover_idle_ratio)
```

   Message 0 的 System Prompt 逐字节冻结不动；90% 预算以内只做纯追加（零前缀失效）；超过 90% 才一次性块压缩回落到 50% 并插入归档摘要对；甚至更进一步——在空闲期超过 85% 就提前 rollover，并在后台静默发一条 `max_tokens=1` 请求，把 Fast 和 Slow 两套前缀树先热进显存。这套机制和我们在前一篇推测的原版 Skydive「上下文窗口重置 + 跨窗笔记」如出一辙。

3. **`image_dedup_proxy.py` 消除多轮重复传图开销**：
   标准 OpenAI `/v1/chat/completions` 是无状态的，想保住 KV-Cache 前缀就必须把前面几十轮的所有历史消息（包含所有历史截图 base64）原样再发一遍，光序列化和网络传输就能拖垮本地链路。MiniSkydive 在客户端和推理后端之间加了一层轻量 Starlette 代理（`scripts/image_dedup_proxy.py:154-181`）：客户端把发过的图替换成 `cache://<sha256>`，代理按 session LRU 还原出原图再转给 vLLM；如果代理重启缓存丢了，返回 HTTP 409 列出缺失 key，客户端只补传那几张缺帧。

4. **全双工语音软暂停 + 话未说完投机早执行**（`src/skydive_agent/agent/runtime.py:470-540`）：
   - 只要 Silero VAD 报 `speech_start`，立刻 `set_soft_pause(True)` 挂起后续 GUI 点击，但**不销毁当前 KV-Cache**；
   - 用户还在说半句话（`speech_partial`）时，如果命中 `match_instant_partial_prep`（如明确的打开应用、清屏），直接零 LLM 秒执行；否则走 1 步 Fast LLM 投机执行，但仅限 `_EARLY_PARTIAL_SAFE_VERBS` 白名单，一旦文本命中删/发送/付款/提交正则或动词不在白名单，就强制挂起到 `final_speech` 才放行。

---

## 五、核心机制横向对比一：没有 WebRTC，开源怎么压低端到端延迟

把前一篇总结的原版 Skydive 加速账本拿出来对照：原版靠 WebRTC H.264 + 持久帧注入循环 + 文本行 DSL + 超低延迟推理硬件。开源界拿不到后面那颗定制全双工底模，于是走出了两条各有千秋的流式优化路径：

![freefall 与 MiniSkydive 的两条开源低延迟流式链路对比图：上路为 freefall 的逐行流式派发与并发安全门，下路为 MiniSkydive 的投机早执行、Append-Only KV-Cache 与图像去重代理](/images/skydive-oss-alternatives/02-streaming-dispatch-and-kvcache.png)

把三家的低延迟手段放一起看，规律非常清晰：

| 优化环节 | opensky | freefall | MiniSkydive |
| --- | --- | --- | --- |
| **省掉无效抓帧** | 1 fps 字符串全等去重 | 4 fps + 96×60 灰度差分 (≥1.5) + 2s 心跳 | 4.5 fps + 64×36 网格差分 (≥0.4%) + 2s 心跳 |
| **压缩输出与派发** | 仍为 JSON Tool Calling (1-8 步)，等完整返回 | **文本行 DSL，遇 `\n` 立刻异步安审+派发** | **文本行 DSL，流式解析边吐边执行** |
| **压缩 Prefill 开销** | 仅靠 Gemini 服务端滑窗；其余后端无长历史 | 每轮重建短上下文（最近 12 条 confirmed），零长历史膨胀 | **128K Append-Only + 85% 空闲预热 + `image_dedup_proxy`** |
| **抢跑用户语音** | 静音未满前早转写 + 零模型导航快路径 (266ms) | 边说边 partial 转写，置信度 ≥0.7 提前触发 intent | Silero + SenseVoice (~20ms) + **安全白名单投机早执行** |
| **隐藏安全审校延迟** | 同步阻塞弹人工确认窗口（安全优先于速度） | **每行异步 `create_task(gate.assess)` 与后续解码重叠** | 基本跳过（`risk=0.05` 硬编码，见第七节） |

这里有一个非常务实的选型分水岭：

- **如果你调用的是多家公有云 API（OpenRouter / Anthropic / OpenAI Responses）**：**freefall 的路线更稳**。公有云多租户环境里，跨轮 Prefix Cache 命中率不可控，不如每轮重建精炼上下文 + 把「流式逐行切分 + 并发安全评估」做扎实，延迟表现最可预期。
- **如果你跑的是自托管推理集群（vLLM / SGLang + 开源多模态模型）**：**MiniSkydive 的路线收益巨大**。通过冻结 System Prompt、90%→50% 迟滞块压缩、空闲后台 `max_tokens=1` 预热和 `image_dedup_proxy`，能把无状态 HTTP API 硬生生逼近有状态流式会话的 TTFT。

---

## 六、核心机制横向对比二：跑得越快越容易点穿——抢占与安全防线

实时 GUI Agent 和普通对话机器人最大的区别在于**副作用不可逆**。一秒点三下鼠标时，任何一次误判或人机抢鼠标，后果都是删文件、发错群、点进广告或把拖拽拉歪。把三家放进「动作前审校 → 落点前核验 → 执行期抢占 → 执行后闭环」四段防线里横评，反差比性能还要大：

![单次点击前后的人机抢占与安全防线纵深对比图：opensky 四段防线全绿零信任，freefall 攻防均衡，MiniSkydive 在动作前审校与物理键鼠抢占处存在明显缺口](/images/skydive-oss-alternatives/03-safety-and-takeover-matrix.png)

对比这张纵深图，有三个很扎实的工程结论：

1. **「像素级二次核帧」和「执行后无变化熔断」是桌面自动化极其低成本的高价值防线**。opensky 靠 240×108 Patch 比对（`patchMatches`）和 120ms 二次采样（`unverified`）挡住了绝大多数「弹窗突然冒出来导致点错」和「点了没生效于是模型疯狂连点」的经典翻车场景，这套逻辑几乎不耗算力，值得所有 GUI Agent 标配。
2. **「小模型打分 + 离线硬地板」比纯模型安全评估靠谱一个数量级**。freefall 源码里那条 `Delete selected` 跑出 `0.36` 导致误删报告的实测记录，直接判了「纯靠 LLM 风险打分」的死刑。凡是不可逆动作或未知焦点下的提交键（Return/Space），必须有确定性规则托底。
3. **语音打断不能替代物理键鼠接管**。MiniSkydive 做好了 VAD 说话软暂停和物理 Esc 监听，但漏掉了「用户一动鼠标/敲键盘就自动发 `computer.input.nack` 让位」。在真实桌面协同里，用户发现 Agent 要点歪按钮的第一本能永远是**猛拽一下鼠标**，而不是先组织语言开口说话或去找 Esc 键。缺少物理键鼠抢占，人机共享桌面就会变成人机拔河。

---

## 七、核对源码后的落差清单：README 说的 vs 代码真跑的

读开源项目最容易被 Demo GIF 和 README 标题带偏。把三个仓库的文档宣传与一手代码逐条核对后，有几处非常具体的落差必须拎出来：

1. **三家说的「实时视频流」都不是 WebRTC H.264**：
   - **opensky** 虽然接入了 Gemini Live，但实质是 `frameInterval = 1000`（≤1 fps）的 JPEG 快照去重流；而且虽然向 Gemini 请求了 `responseModalities: ["AUDIO"]`（`app/gemini-wire.js:23`），客户端里并没有任何扬声器 TTS 播放逻辑，只消费 `outputTranscription` 文本显示在命令条里。另外，除 Gemini Live / OpenAI Realtime 外，其他后端的语音路径仍依赖本地 Whisper 转写。
   - **freefall** 的 Live 模式仍为 preview，README 称 "about one frame per second"，但 `src/freefall/live/openai.py:47` 里实际硬编码了 `max_fps = 0.5`，且作者在 `README.md:206` 坦承 OpenAI Realtime 后端尚未针对真实线上 API 跑过实测；`qwen` Live 后端标为未测试；Windows/Linux 客户端、屏幕绘制（目前仅 macOS）以及 Rust Brain（目前仅做与 Python 的 parity 对齐，生产 Brain 仍是 Python）均未完全落地。
2. **MiniSkydive 的安全确认与打断在源码里存在「协议先行、实现缺席」**：
   - 在 `src/skydive_agent/api/skydive_session.py:387-394`，每条动作下发前确实会发出 `computer.safety.started` 与 `computer.safety.finished`，但字段直接硬编码为 `outcome="allow"`、`risk=0.05`；全仓虽然写了 `confirm.reply` 的接收处理，却**没有任何地方调用 `emit("confirm.request")`**。也就是说，除 slow 模式的 bash 黑名单正则和早执行白名单外，正式 GUI 点击并没有真正阻断式的风险评估或弹窗确认。
   - `README.md:39` 声称 *"stop immediately whenever you interrupt"*，但源码里 `computer.input.nack` 仅在按物理 Esc 或点 Stop 按钮时发出，移动物理鼠标或敲击普通键盘不会中止任务；另外 `skydive_session.py:1168` 读取的 `self.runtime._waiting_for_stream` 在 `SkyDiveRuntime` 中从未定义，恒返回 `False`，导致一处 watch 空闲判断形同虚设。
3. **多显示器与跨平台碎片化比宣传更骨感**：
   - 原版 Skydive 在客户端把多屏拼成了「主活跃屏大图 + 副屏缩略图」进同一帧；三个开源项目目前基本都只操作单屏（opensky 明确要求 Hyprland 单输出、显示器变化直接中止任务；MiniSkydive 虽枚举了 `NSScreen.screens`，但实际只采 `CGMainDisplayID()` 主屏；只有 freefall 完整做了多屏坐标映射到 Quartz 全局点）。
   - opensky 虽然是三家里跨平台走得最远的，但 Linux 下不同合成器能力高度不对齐（GNOME Wayland / Hyprland 不支持控件编号选择，niri/Sway 仅放行 `scroll/copy_region/open/label` 四个命令且禁用键盘注入，Windows 无法控制提权窗口）。

---

## 八、如果自己搭一套（兼谈 APP 自动化测试 / Mobile QA 落地）

对照前一篇对原版 Skydive 的移动端迁移推演，读完这三个开源仓库最大的收获不是「选哪一个直接用」，而是可以非常清晰地知道**一套能上生产的开源实时 GUI Agent，应该从三家各拆哪几块积木来拼装**：

1. **媒体与协议层：拿 freefall + MiniSkydive 的解耦结构**
   - 保留「轻客户端（采集 + 注入 + UI）↔ 大脑（规划 + 推理 + 安全）」双进程解耦，中间走单条 WebSocket + `13B (>BdI)` 二进制帧复用，避免在真机或被测宿主机上跑重推理逻辑；
   - 采屏做「网格差分门控（如 64×36 ≥0.4% 变化）+ 2s 心跳」取代盲目固定帧率推流，直接把 80% 静态画面的编解码与传输成本砍掉。
2. **推理与记忆层：自托管拿 MiniSkydive，公有云拿 freefall**
   - 私有化部署 vLLM / SGLang 跑开源多模态模型时，直接复用 MiniSkydive 的 **冻结 System Prompt + 90%→50% 块压缩 + 空闲 85% 后台 `max_tokens=1` 预热 + `image_dedup_proxy`**，再配合同底模 Fast（文本行 DSL 关思考）/ Slow（低思考反思）切换；
   - 如果需要跨多家公有云 API，就采用 freefall 的**文本行流式切分 + `StreamGuard` offset 幂等防重入 + 精炼上下文重建**。
3. **执行与安全层：必抄 opensky + freefall 的三道硬闸**
   - 动作前：**freefall 的并发打分 + 离线硬地板**（涉及提交、发送、删除、支付、未知焦点回车一律拦住）；
   - 落点前：**opensky 的 240×108 Patch 像素复核**，防止动画刚播一半或弹窗突然顶掉按钮时点偏；
   - 执行期与执行后：**EventTap + `OUR_TAG` 物理抢占**（动鼠标/碰真机立刻发 NACK 让位），加上 **120ms 无变化 `unverified` 熔断**防止模型卡死连点。

### 落到 APP 自动化测试（Mobile QA）时的四个直接启发

前一篇里我们已经讨论过「宿主机 USB/scrcpy/WDA 采集 + 虚拟触点反馈 + Hybrid 分层」的移动端参考架构。结合这三个开源仓库的实战代码，做 Mobile QA 工程落地时有四条能立刻动手的建议：

1. **用「变化门控帧流 + `unverified` 二次采样」治掉 Appium/Maestro 的顽疾**：手机端比桌面端更怕「页面还在滑入动画里就急着点下一帧」。借鉴 MiniSkydive 的 64×36 变化比例，不仅可以用 `ratio >= 0.4%` 触发新帧，反过来还能用**连续两帧变化率回落到阈值以下**判定「过渡动画已稳定可点击」；点击后再套 opensky 的 120ms 无变化检测，区分是「点歪了/被弹窗挡住」还是「真的进入弱网加载中」。
2. **在真机云测机房里，必须引入 freefall 式的三语言协议对齐与防篡改治理**：真实 QA 基础设施往往是 Python 调度大脑 + Java/Go/Swift/Rust 设备代理（Android `scrcpy`/Accessibility、iOS WDA/HID）跨语言协作。把客户端与大脑的协议收口成 JSON Schema + 13 字节二进制媒体头，并用共享 fixture 跑跨语言一致性测试，能大幅压低多端协议漂移带来的偶发用例失败。
3. **把 MiniSkydive 的 `runs/<session_id>/` 全量留痕与 freefall 的六时钟埋点合体**：测试执行最怕「偶发失败无法复现」。把视频帧序列、点击红准星标注图、每一步的六段耗时（observation / transport / inference / dispatch / app_response / feedback），和手机侧的 Logcat / 抓包 / Crash-ANR 按单调时钟拼成一份可回放时间线，哪怕模型本身没查出根因，交付给研发的缺陷单也已经足够精准。
4. **明确划清「探索测试 / 辅助自愈」与「常规回归」的边界**：哪怕叠满了 MiniSkydive 的 KV-Cache 前缀保活和图像去重代理，持续多模态推理的成本和确定性依然不可能去替代几千条常规回归脚本。最值钱的落点仍然是前文强调的 Hybrid 模式——让开源流式 Agent 吃掉**新版本探索式遍历、弱确定性动态页面（直播/短视频/活动弹窗/H5 混排）、以及人工 QA 边口述边真机复现**，再把稳定路径和业务断言沉淀回确定性脚本与接口校验。

---

## 九、源码阅读索引与总结

如果要直接翻这三个仓库取经，不必从头顺着目录读，按机制直奔下面几份核心文件效率最高：

- **读安全核帧与跨端物理抢占（opensky）**：
  - `app/controls/guard.js`（`needsReview`、`unverified`、审批不可绕过规则）
  - `app/input-guard.js`（45ms 轮询、手柄漂移容差算法、Windows VK 扫描）
  - `app/gemini.js`（`ScreenStream` 1 fps 去重节拍与重复动作批拦截）
  - `app/speech.js`（能量 VAD 与静音未满前早转写）
- **读流式逐行派发、幂等与硬地板安全门（freefall）**：
  - `src/freefall/brain/loop.py`（`_turn` 逐行解析与并发 `gate.assess`）
  - `src/freefall/brain/stream_guard.py`（流式增量 offset 去重与分叉熔断）
  - `src/freefall/safety/gate.py`（LLM 风险打分 + 离线 `floor` 硬地板实测注释）
  - `src/freefall/capture/gate.py` & `src/freefall/server/session.py`（`ChangeGate` 与 13B `>BdI` 媒体头）
- **读 KV-Cache 保活、去重代理与语音早执行（MiniSkydive）**：
  - `src/skydive_agent/context/memory.py`（128K Append-Only、90%→50% 块压缩、85% 空闲预热）
  - `scripts/image_dedup_proxy.py`（`cache://<sha256>` 会话级 LRU 还原与 409 补传）
  - `src/skydive_agent/agent/runtime.py`（快慢双模、`set_soft_pause`、`submit_partial_speech`）
  - `app/Sources/MiniSkydiveKit/Capture/ScreenCaptureEngine.swift`（SCK 64×36 差分门控）

把这三份代码和原版 `Skydive.app` 放在一起复盘，结论其实很清楚：**开源界短期内拼不过闭源大厂的端到端 WebRTC 全双工模型与定制推理硬件，但在系统工程侧已经把「去回合制」的大半拼图开源出来了**。差分门控流、13 字节二进制媒体复用、文本行 DSL 边吐边执行、Prefix-Cache 友好记忆窗口、像素二次核帧、以及「模型打分 + 离线硬地板」安全门，每一块都不依赖闭源黑盒，现在就能直接落进桌面和移动端自动化工程里。真正还缺的那一块，是把这三家各自打磨出来的强项合到同一套运行时里——既跑得快，又刹得住。

---

## 参考链接

1. RainPot 前篇拆解：[从 OpenAI Skydive 拆解流式视频 GUI Agent：客户端实证、全双工路线与移动端落地推演](/blog/2026-12-15-skydive-video-stream-gui-agent-architecture/)
2. opensky 源码仓库（本文基线 commit `3e265a8`）：[https://github.com/saadkamal/opensky](https://github.com/saadkamal/opensky)
3. freefall 源码仓库（本文基线 commit `4ddb9ab`）：[https://github.com/walidboulanouar/freefall](https://github.com/walidboulanouar/freefall)
4. MiniSkydive 源码仓库（本文基线 commit `24587d4`）：[https://github.com/MiG-NJU/MiniSkydive](https://github.com/MiG-NJU/MiniSkydive)
5. OpenAI, *Meet Skydive* (2026-12-14)：[https://openai.com/index/meet-skydive/](https://openai.com/index/meet-skydive/)
