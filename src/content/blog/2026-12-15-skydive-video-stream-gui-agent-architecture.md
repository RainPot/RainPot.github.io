---
title: "从 OpenAI Skydive 拆解流式视频 GUI Agent：客户端实证、全双工路线与移动端落地推演"
description: "结合 OpenAI 2026 年 12 月发布的 Meet Skydive 与 GPT-6.1 Terra System Card，再拆开本地 ChatGPT.app 内嵌的 Skydive.app 原生客户端，从逆向拿到的 LiveKitWebRTC、H.264 帧节拍、文本行 DSL、本地轨迹插值与遥测字段出发，推演输入实时视频流操控电脑和手机的完整技术栈，并将其放回 Moshi、VideoLLM-online、MiniCPM-o、Qwen-Omni 等全模态全双工谱系中，给出落到 Android/iOS 自动化测试（Mobile QA）时的现实边界。"
date: "2026-12-15"
tags: ["GUI Agent", "Computer Use", "Skydive", "OpenAI", "全模态", "全双工", "WebRTC", "Mobile QA"]
draft: false
featured: true
readingTime: 22
---

2026 年 12 月 14 日，OpenAI 在 macOS 版 ChatGPT 桌面端推出 [Skydive](https://openai.com/index/meet-skydive/)。最抓眼球的不是又刷了某个新模型分数，而是同一套底模（GPT-6.1 Terra）换了交互和执行栈之后的速度跳变：

- 单步「看到新画面 → 发出点击」的响应速度，相比现有 ChatGPT Computer Use（GPT-6.1 Terra Fast 档），Default 档快 **17 倍**，Fastest 档快 **26 倍**；
- 在桌面基准 **OSWorld 2.1** 上，准确率与原版大致持平，但单任务平均耗时从约 **11 分钟**压到约 **2 分钟**（提速超过 **5 倍**，官方给出的参考人类中位耗时是 1.6 小时）。

把同一颗模型跑快一个数量级，靠的不是把提示词写短一点，而是把 GUI Agent 的交互模式从**「回合制截图」**换成了**「连续视频 + 音频流全双工操控」**。

更有意思的是，更新到最新 macOS 版 `ChatGPT.app` 后，`/Applications/ChatGPT.app/Contents/Resources/Skydive.app` 就在本地磁盘上（旁边甚至还留着旧代号软链接 `Hyperdrive.app -> Skydive.app`）。拆开这个 17.4 MB 的原生 arm64 客户端，可以拿到大量官方博客没展开讲的一手工程实证：它怎么抓屏、用什么协议推流、多显示器怎么处理、动作指令长什么样、人机抢鼠标怎么仲裁、以及服务端推理管线到底在埋哪些耗时指标。

下面按证据强弱分层展开：先把官方披露与客户端逆向实证摆清楚，再结合近两年全模态全双工模型的技术谱系，推演服务端「视频流进、动作流出的」内部机理，最后落到把这套思路搬到手机端（Android / iOS）和 APP 自动化测试（Mobile QA）时，哪些能抄、哪些容易翻车。

## 目录

- [一、为什么回合制截图撑不起实时操控](#一为什么回合制截图撑不起实时操控)
- [二、拆开 Skydive.app：客户端到底怎么实现的](#二拆开-skydiveapp客户端到底怎么实现的)
  - [2.1 不是 Electron：独立原生 Swift + Metal + LaunchAgent](#21-不是-electron独立原生-swift--metal--launchagent)
  - [2.2 视音频采集与传输：LiveKitWebRTC、预留连接与多屏缩略图拼接](#22-视音频采集与传输livekitwebrtc预留连接与多屏缩略图拼接)
  - [2.3 帧节拍与提交栅栏：连续推流不等于 60fps 全量灌给模型](#23-帧节拍与提交栅栏连续推流不等于-60fps-全量灌给模型)
  - [2.4 控制面协议与极简文本行 DSL：把高频插值留给客户端](#24-控制面协议与极简文本行-dsl把高频插值留给客户端)
  - [2.5 人机共享桌面：物理输入优先、Quiet Period 与双光标](#25-人机共享桌面物理输入优先quiet-period-与双光标)
  - [2.6 本地 SQLite 账本暴露的长程记忆与跨设备抽象](#26-本地-sqlite-账本暴露的长程记忆与跨设备抽象)
- [三、服务端与模型侧推演：实时视频流是怎么变成动作的](#三服务端与模型侧推演实时视频流是怎么变成动作的)
  - [3.1 从遥测字段反推服务端连续帧注入循环](#31-从遥测字段反推服务端连续帧注入循环)
  - [3.2 模型如何真正理解「时间在流逝」](#32-模型如何真正理解时间在流逝)
  - [3.3 清晰度与视觉 Token 预算的矛盾：低清连续流 + 按需 inspect](#33-清晰度与视觉-token-预算的矛盾低清连续流--按需-inspect)
  - [3.4 17× 与 26× 加速账本：协议、DSL 与超低延迟硬件](#34-17-与-26-加速账本协议dsl-与超低延迟硬件)
  - [3.5 跑得越快越危险：两级同步安全护栏](#35-跑得越快越危险两级同步安全护栏)
- [四、放回全模态全双工的技术谱系里看 Skydive](#四放回全模态全双工的技术谱系里看-skydive)
- [五、把这套架构搬到手机端与 APP 自动化测试（Mobile QA）](#五把这套架构搬到手机端与-app-自动化测试mobile-qa)
  - [5.1 桌面端到手机端的工程映射](#51-桌面端到手机端的工程映射)
  - [5.2 手机端比桌面端更棘手的五个现实坑](#52-手机端比桌面端更棘手的五个现实坑)
  - [5.3 对 APP 自动化测试的真正启发与落地边界](#53-对-app-自动化测试的真正启发与落地边界)
- [六、被高估的部分与仍待观察的边界](#六被高估的部分与仍待观察的边界)
- [七、总结](#七总结)
- [参考链接](#参考链接)

---

## 一、为什么回合制截图撑不起实时操控

过去两年，绝大多数桌面和手机 GUI Agent（包括 OpenAI 早期 Operator / ChatGPT Computer Use、Anthropic Computer Use，以及开源的 OS-Atlas、UI-TARS 等）都跑在同一个同步回合制循环里：

1. 模型发一个 `screenshot` 工具调用，等客户端截一张全屏 PNG/JPEG、压缩、走 HTTP/JSON 回传；
2. 服务端重新拼上下文，对新图做视觉编码和 prefill，再生成一段推理文字加 JSON 坐标动作；
3. 客户端执行点击或输入，**干等一段硬编码的等待时间**（比如 500 ms～2 s）祈祷界面动画播完；
4. 模型再次请求新截图，才能知道刚才那一下到底点没点中。

![OpenAI 官方对比图：传统模型按「请求截图 → 传截图 → 动作 → 新截图」单步串行，Skydive 则在模型执行多个动作的同时持续推实时视频流和语音流](/images/skydive-video-gui-agent/01-openai-skydive-filmstrip.png)

这套循环哪怕把单次模型延迟压到 1 秒，体验上依然笨重，原因不在某一个单点，而在四处叠加的结构性开销：

- **传输与编解码冗余**：相邻两步之间桌面 95% 的像素根本没变，每轮却在重复传整张静态图片；
- **执行期完全「失明」**：鼠标拖到一半、网页加载转圈、弹窗刚冒出来那几百毫秒，模型看不见，只能盲猜等待时长；
- **时间概念缺失**：模型看到的是一串离散照片，分不清两张图隔了 0.2 秒还是 8 秒，也就没法对进度条速度、双击节奏、游戏或滚动惯性做判断；
- **输出带宽浪费**：为了点一个按钮，传统 tool-calling 动辄吐出几十上百个 JSON 字段名和思考 token，在高频微操作里，decode 时间成了主要瓶颈。

Skydive 的解法非常干脆：把屏幕当成**一路持续推送的视频流**，把用户麦克风当成**一路持续推送的音频流**，让模型在一个持久会话里边看、边听、边发短指令，动作跑在客户端本地，画面变化马上回流进同一条视觉流里。

---

## 二、拆开 Skydive.app：客户端到底怎么实现的

> 以下客户端实现细节均来自对 macOS 版 ChatGPT 桌面端内置 `Skydive.app`（版本 `26.1213.1002518`，`CFBundleIdentifier` 为 `com.openai.sky.dive`，`SkydiveCommitSHA` 为 `8669f6d18f21afd95f8c96c3555a3cce6f89c687`）的只读静态检查（`Info.plist`、`otool` 动态库依赖、Swift 模块类型名、协议事件名与本地 SQLite schema）。所有推断性的服务端设计会在第三节单独标明。

![Skydive 客户端与云端实时交互架构：本地原生 Swift/Metal 客户端通过 LiveKitWebRTC 推 H.264 视频与 Opus 音频，经 SkydiveDataChannel 双向收发动作 DSL 与人类接管 NACK](/images/skydive-video-gui-agent/02-skydive-client-architecture.png)

### 2.1 不是 Electron：独立原生 Swift + Metal + LaunchAgent

ChatGPT macOS 客户端主体里包含大量 Web/Electron 资源（`app.asar`、`webview.asar`），但 Skydive 被单独做成了一个独立的原生 macOS `.app` bundle，最低系统版本要求 `macOS 26.0`（`LSMinimumSystemVersion = 26.0`），二进制 `Skydive` 大小 17.4 MB，纯 Swift + SwiftUI + Metal 编写，没有塞任何浏览器内核来做采屏或叠加层。

同时 bundle 里配了一个 `LaunchAgents/SkydiveHelper.plist`（Mach service 标识 `com.openai.sky.dive.agent`，`RunAtLoad = true`），专门负责常驻全局快捷键（`SkydiveShortcutAgent`）和后台拉起。从动态库依赖看，它几乎把苹果音视频和底层输入框架用了个遍：

- **采屏与硬编**：`ScreenCaptureKit`、`VideoToolbox`、`CoreMedia`、`CoreVideo`、`IOSurface`；
- **音频流**：`AVFAudio`、`CoreAudio`、`AudioToolbox`；
- **屏幕叠加与渲染**：`Metal`、`MetalKit`、`MetalPerformanceShaders`、`QuartzCore`（附带预编译着色器 `SubmittedInk.metallib`，开源许可里引用了 `Inkwash` 渲染库，用来在屏幕上画带纸张/墨水动画的实时标注）；
- **输入注入与焦点控制**：`CoreGraphics`（`CGEvent`）、`IOKit`（`IOHIDMouse`）、`ApplicationServices`（Accessibility `AXUIElement`）、`Carbon`（全局快捷键）、`ScriptingBridge`；
- **实时网络传输**：直接内嵌 `LiveKitWebRTC.framework`。

为什么一定要重写一个原生客户端？因为在百毫秒级实时控制里，跨进程拷帧、浏览器 Canvas 合成、JS 桥接事件队列随随便便就能吃掉 50～150 ms。直接在客户端用 `IOSurface` 零拷贝接 `ScreenCaptureKit → VideoToolbox → LiveKitWebRTC`，是把端到端延迟压下去的物理前提。

### 2.2 视音频采集与传输：LiveKitWebRTC、预留连接与多屏缩略图拼接

从 `SkydiveTransceiver` 和 `DesktopCapture` 两个模块的类型与字符串，可以把它的媒体链路拼得很清楚：

1. **走 WebRTC，不是 WebSocket 传 JPEG**：
   - 信令地址是 `https+skydive-v1://chatgpt.com/realtime/sd`，背后服务在客户端里统一叫 **Transceiver**。
   - 视频轨道强制协商 **H.264 Annex B**（`ExternalScreenEncoder`、`ExternalScreenEncoderFactory`、`H264AnnexBSamples`、`Cannot negotiate Opus and H.264.`），直接绕开 WebRTC 默认软件编码器，喂进自己用 `VideoToolbox` 预热好的硬件编码输出（`PreparedScreenEncoder`、`Skydive.PrepareH264`、`WarmupPicture`）。
   - 音频轨道要求 **48 kHz stereo PCM** 输入，经 `DirectAudioDevice` 编成 **Opus** 推流，除了麦克风外，设置项里还有 `skydive.sendSystemAudio` 和 `ScreenAudioMixer`——说明客户端架构已经支持把电脑系统音频也混流送给模型。

2. **用 `WebRTCReservation` 消灭冷启动延迟**：
   - 本地 SQLite 里专门有一张表：`CREATE TABLE IF NOT EXISTS rtc_reservation (singleton INTEGER PRIMARY KEY, id TEXT, pid INTEGER, encrypted BLOB)`。
   - 配合 `Used the reserved WebRTC answer.` / `Reserved WebRTC channel did not open. Trying a regular offer.`，说明客户端会在后台**提前做完 ICE/STUN 和 SDP 预留**。用户按下快捷键唤起 Skydive 时，省掉了最耗时的 WebRTC 握手建连阶段。

3. **多显示器不是推多路流，而是拼进同一帧视频**：
   - 传统多屏电脑对视觉模型极不友好：推多路视频费带宽费 token，只推主屏又看不到副屏窗口。
   - `MultiDisplayComposition` 里的模型引导说明直接揭示了 Skydive 的解法：**把当前活跃显示器作为大画面放在主视野，其他显示器做成缩略图拼在同一张视频帧里**（红框标出鼠标所在屏幕）。模型如果想看另一个屏幕，不需要新 API，直接对着缩略图位置 `move X,Y` 加 `click` 就能切换预览（peek），想在副屏干活就往大画面里移鼠标。同时，它用 `ScreenCaptureKit` 把 Skydive 自己的悬浮 UI 从视频里隐藏掉（`ScreenCaptureKit could not identify Skydive to hide its windows`），避免模型被自己的弹窗遮挡或产生递归自指。

4. **把鼠标光标画进视频帧（`Composite Cursor`）**：
   - 设置项里有一句极有信息量的描述：`Draw an arrow at the Mac pointer position in the video sent to the model.`
   - 很多做 GUI Agent 的团队忽略过一个痛点：纯坐标点击之所以容易飘，是因为模型不知道「鼠标现在到底停在哪、刚才那次移动有没有落到目标上」。直接把光标画进视频流，模型就能在像素空间里做**视觉伺服微调（visual servoing）**，看到箭头偏了几个像素马上修正。

### 2.3 帧节拍与提交栅栏：连续推流不等于 60fps 全量灌给模型

很多人第一反应会质疑：「Mac 屏幕 60Hz 甚至 120Hz，持续推视频流给大模型，显存和账单不瞬间爆炸吗？」

客户端里的三个组件直接回答了这个问题：`@ModelVideoCadence`、`DisplayFrameFence`（以及 `SkydiveFrameSubmissionFence`）和 `permitsSendingRawFrame(capturedAt:)`。

- **采屏帧率、编码帧率和模型消费帧率是解耦的**。`ScreenCaptureKit` 可以按显示刷新率或配置上限（`skydive.displayFrameRate`、`fpsCap`）抓帧，H.264 硬件编码器负责极低码率压缩（桌面静态帧的 P 帧极小），但真正决定「哪一帧该被注入模型上下文」的，是端侧节拍器（cadence）和帧栅栏（fence），以及云端 Transceiver 的帧入队门控。
- 当客户端执行了一组动作、或者切屏/绘图状态发生变化时，会通过栅栏确认新画面已经渲染并带上了准确的采集时间戳（`input_video_capture_ntp_ms`、`source_capture_time_us`），避免模型拿到**动作还没生效前的旧帧**从而把同一个点击重复做两遍——客户端甚至直接给模型注入了一句防重入提示：*“Earlier commands may already have taken effect. Use this picture to decide what to do next. Do not repeat those actions blindly.”*

### 2.4 控制面协议与极简文本行 DSL：把高频插值留给客户端

动作下行和状态回执走的是 WebRTC 的 **`SkydiveDataChannel`**。客户端中可见的核心事件名非常克制：

| 方向 | DataChannel 事件 | 作用 |
| --- | --- | --- |
| 云 → 端 | `computer.commands` | 下发一批紧凑的动作命令 |
| 云 → 端 | `computer.safety.started` / `finished` | 同步安全审校状态通知（前端展示「Checking this action for safety」） |
| 云 → 端 | `computer.inspect.started` | 触发局部高清检视状态 |
| 云 → 端 | `session.created` / `session.state_snapshot` / `session.history` | 会话恢复、任务与历史状态同步 |
| 端 → 云 | `computer.command.results` | 回报命令执行结果 |
| 端 → 云 | `computer.input.nack` | 被用户物理键鼠打断或上下文过期时拒绝执行（NACK） |
| 端 → 云 | `input.text.append` / `computer.label.updated` | 文本输入与屏幕标注更新 |
| 端 → 云 | `telemetry.report` | 上报端到端逐段耗时与帧级统计 |

更值得细看的是 **`computer.commands` 里面的指令形态**。它并不是冗长的嵌套 JSON Schema，而是一套**按行分隔的极简文本 DSL**（`Start each command on its own line.`），覆盖四类原语：

1. **键鼠控制**：`move X,Y [SPEED]`（支持绝对画面像素坐标与 `+/-` 相对偏移）、`click`、`down`/`up`、`drag`、`scrollDY[,DX]`、`press`、`hotkey`、`release`（一键释放所有按住的按键和鼠标键，防止卡键）；
2. **时序与同步**：`sleep[MILLISECONDS]`、`wait TIMESTAMP`（等待到某个单调时钟秒数）、`inspect`（无参数，发起视觉检视）；
3. **安全人工确认**：`confirm MILLISECONDS X,Y` 与 `confirm.cancel`——在目标坐标上弹一个带倒计时的复核提示，用户按 `Tab` 立刻放行，或者动鼠标/按键接管，倒计时走完则继续；
4. **屏幕叠加层绘图（Metal Overlay）**：`label X,Y ... : TEXT`、`circle CX,CY,R ...`、`line`、`arc`、`polyline`、`rect`/`box`、`fill`、`platter`（毛玻璃衬底）、`pen3/pen5/pen7`、`eraser`、`bg move/down/lift`、`canvas` / `canvas.list`。

这套 DSL 里藏着一个很聪明的**端云分工**：
在 `DesktopControl/ClickPacing.swift` 的提示词里可以看到，普通鼠标移动在客户端按预设速度（`deliberate` / `balanced` / `fast`）用**对数时间曲线**做平滑移动（在 600 desktop points 处标定速度，类似 Fitts 定律的人类运动节奏）；直线拖拽时，模型**不需要输出一串中间坐标**，只需要按住鼠标、发一条带速度的 `move X,Y SPEED` 再松开，路径插值全部交给客户端本地高帧率完成（只有曲线拖拽才需要模型给几个 waypoints）。

这种设计一举两得：既把模型每一步要解码的 token 数压到了极致（几个 token 就能描述一次完整拖拽），又让用户肉眼看到的鼠标轨迹丝滑、可追踪、可中途打断。

### 2.5 人机共享桌面：物理输入优先、Quiet Period 与双光标

实时 GUI Agent 落到真实桌面后，最难缠的工程问题不是点不准，而是**人和 Agent 抢同一套鼠标键盘**。

Skydive 在客户端里专门做了 `PhysicalInputMonitor.swift`、`UserInputInterruption`、`PointerPassthrough.swift` 和 `SecureInputFocus.swift` 来处理这件事：

- **三类 Quiet Period（静默避让期）**：分别配置 `pointerQuietPeriodMilliseconds`、`keyboardQuietPeriodMilliseconds`、`clickQuietPeriodMilliseconds`。一旦监测到用户动了鼠标、点了按键或敲了键盘，客户端立刻暂停 Agent 的后续点击/拖拽/输入，并通过 `computer.input.nack`（`Blocked or interrupted by user input.`）把打断信号回传给模型，防止 Agent 在用户刚接管的一瞬间把旧队列里的命令硬塞进去。
- **接管模式 vs 虚拟光标（实验性）**：默认是 `System Cursor (Takeover)`，同时客户端里已经内置了 `SharedControlCursors` 和 `Virtual Mouse Input (Experimental)`（*“The other styles keep your pointer parked while Skydive works”*），以及 `IOHIDMouse` 和 `CGEvent (Pointer Lock)`，甚至专门监控 macOS 的 **Secure Input** 状态（例如输入密码时系统锁住键盘事件流，客户端能识别出占用 Secure Input 的进程 PID）。

### 2.6 本地 SQLite 账本暴露的长程记忆与跨设备抽象

翻看客户端里的 SQLite DDL，还能发现两个很容易被忽略、但对理解整个系统架构至关重要的设计：

1. **长视频会话不靠无限上下文，靠「窗口滚动重置 + 笔记文件」**：
   - 客户端本地维护 `context_windows`、`context_items`、`context_input_media`（带 `decoder_start` 和 `audio_frames`）、`history_entries`、`history_assistant_chunks`（按 `token_offset` 存 `token_bytes`），以及 `tasks` 和 `note_files`（支持虚拟路径如 `notes.md`、`task1/notes.md`、`memory.md`、`preferences.md`）。
   - 设置项里还有 `skydive.contextWindow` 和 `skydive.contextResetPercent`。这与 OpenAI 在 [GPT-6 Astra 发布文](https://openai.com/index/gpt-6-astra/)中披露的「跨上下文窗口笔记 + 可检索历史」完全呼应：流式视频不断产生视觉 token，单靠一个固定上下文窗口几分钟就会填满；到阈值就重置上下文窗口，把当前活跃任务、笔记文件和近期摘要延续到新窗口，历史细节需要时再按需通过 `memory.history.request` 翻页查回。

2. **客户端已经为远程设备控制留好了接口**：
   - 二进制里有完整的 `RemoteDesktop` 模块（`RemoteDesktopPeer`、`RemoteDesktopPairing`、`RemoteDesktopPlayback`、`RemoteDesktopWindow`、`RemoteInputExecutor`、`skydive.remotes.v1`）。
   - 虽然今天首发只支持本机 macOS（`No default engines support the selected remote computer. Choose This Mac.`），但架构上早就把**「本机执行器 `LocalCommandExecutor`」和「远端视频流 + 远端输入执行器 `RemoteInputExecutor`」**解耦了。换句话说，只要目标端（Windows PC、Linux 容器、或者一台手机）能吐出 H.264 视频流并接收 DSL 动作，这套框架天生就是跨设备的。

---

## 三、服务端与模型侧推演：实时视频流是怎么变成动作的

> 客户端代码能看清到 WebRTC 网关为止；跨过 `chatgpt.com/realtime/sd` 之后的模型权重、位置编码、KV-Cache 调度与硬件部署属于 OpenAI 闭源后端。本节基于**客户端遥测字段实证 + System Card 披露 + 公开全模态/全双工研究**做合理推演，明确区分「已有线索」与「工程猜测」。

![流式视频输入到实时动作输出的核心机理推演：连续音视频流与物理时钟锚点进入持久会话主干，通过时间对齐位置编码与增量 KV-Cache Prefill，在每帧决定静默等待或解码极短动作 DSL](/images/skydive-video-gui-agent/03-streaming-video-model-pipeline.png)

### 3.1 从遥测字段反推服务端连续帧注入循环

`Skydive.app` 的 `telemetry.report` 里埋了一整套端到端打点字段，把这些字段按时间排成一列，服务端推理管线的轮廓几乎呼之欲出：

```text
input_video_capture_ntp_ms      # 客户端采屏的 NTP 时间戳
  -> video_queue_to_send_ms     # 本地编码排队到发出
  -> input_frame_received_ts    # 服务端收到该视频帧
  -> input_frame_enqueued_ts    # 进入推理引擎帧队列
  -> polling_for_input_frame_ms # 推理循环轮询等待新输入帧的耗时
  -> input_frame_injected_ts    # 视觉 embedding 真正注入模型序列的时刻
  -> engine_request_start_ts    # 模型前向计算开始
  -> engine_first_token_received_ts  # 首 token 返回（Engine TTFT）
  -> frame_completed_ts         # 本帧推理周期结束（附带 Frame input/output tokens、n_input_embeddings）
```

看这几个命名：`polling_for_input_frame_ms`、`input_frame_injected_ts`、`n_input_embeddings`、`frame_token_totals`。它直接说明服务端**不是**传统的无状态 REST 请求（每次重算整个历史），而是一个**常驻的帧驱动流式推理循环**：

1. 会话建立后，模型在 GPU/推理集群上保持一份**持久的增量 KV-Cache**；
2. WebRTC 网关持续把收到的 H.264 解码，按节奏抽取待处理帧送进视觉编码器，产出一组 `n_input_embeddings`；
3. 当推理引擎处于等待态时（`polling_for_input_frame_ms`），一旦有新帧或新音频 chunk 到来，就把增量视觉/音频 embedding 直接**注入（inject）**当前序列尾部，只做这一次小块 Prefill；
4. 模型立刻基于最新状态做一次极轻量的决策：**继续静默/等待，或者吐出几行极短的 DSL 动作**（`Engine TTFT` + 极短 `Engine TBT`），动作立刻经 `SkydiveDataChannel` 发出，同时下一帧视频已经在路上了。

### 3.2 模型如何真正理解「时间在流逝」

官方文章里专门强调了一句：*“These updates significantly improve speed, grant the model understanding of the passage of time, and create new opportunities for real-time audio-visual collaboration.”*

让 Transformer 真正理解物理时间，工程上一般需要**两层配合**：

1. **显式时钟锚点（客户端实证）**：
   Skydive 客户端会向模型持续注入结构化的时间与状态上下文：
   ```text
   Date: {date}
   Time: {time}
   Monotonic time: {monotonic_s}
   Frame time: {frame_time}
   Round-trip time: {rtt_s}
   Held modifiers: {modifiers}
   Confirmed commands:
   {recent_commands}
   ```
   再加上 `wait TIMESTAMP` 命令（以单调时钟秒数为单位）和 `sleepMILLISECONDS`。模型不仅知道现在几点，还知道当前帧的精确时刻、网络 RTT 是多少、以及哪些指令已被客户端确认执行。

2. **隐式时间对齐位置编码与时分交错（模型侧推演）**：
   在原生全模态模型里，如果只靠文本写时间戳，视觉帧和连续音频流之间还是对不齐。业界近两年已经收敛出一条清晰路线——以 **Qwen2.5-Omni 的 TMRoPE（Time-aligned Multimodal RoPE）** 和 **MiniCPM-o 系列（2.6 / 4.5）的时分复用全双工流**为代表：把视觉 token 和音频 token 的位置编码绑定到**真实物理时间轴**上，并按固定时间片（比如 200 ms～1 s 或每个采样帧间隔）交错排布 `[Video_t][Audio_t][Action/Text_t]`。
   这样，哪怕用户还在说话（语音流 `Audio_t` 还没说完），模型在 `t` 时刻的画面里已经看到要打开的应用，就可以立刻发出第一步动作——正好对应官方博客里提到的 *“will often start working on the first step of a task while you're still describing the full request.”*

### 3.3 清晰度与视觉 Token 预算的矛盾：低清连续流 + 按需 inspect

把视频流喂给 GUI Agent，有一个绕不过去的数学矛盾：

- 如果按 1080p 甚至 Retina 2x 分辨率做无损 patch 编码，单帧轻松飙到 1500～3000 个视觉 token；按 2～5 fps 连续推，一分钟就是十几万到几十万 token，KV-Cache 和首字延迟都会立刻崩盘；
- 如果把每帧压到普通视频聊天模型常用的 360p/448×448，桌面端 10px 大小的工具栏图标、密密麻麻的表格数字和终端小字会彻底糊成马赛克。

结合客户端实证和流式视觉模型惯用手段，Skydive 大概率采用了**四重组合拳**来解这个矛盾：

1. **客户端动态帧节拍 + 静态画面降频**：页面没变化时只发极低频心跳帧或直接跳过注入，只在点击后、滚动中、动画播放期提高采样频次；
2. **老帧视觉 Token 压缩 / 逐出（推测）**：最近 1～3 秒的帧保留较高空间分辨率，更早的历史帧在 KV-Cache 里只保留粗粒度 pooling token 或直接淘汰，只留下文字/动作轨迹和任务笔记（类似 StreamingLLM + 历史帧空间降采样）；
3. **局部高清检视 `inspect`（客户端实证）**：前面在客户端里看到专门的 `inspect` 命令、`InspectionLayout`、`computer.inspect.started`、`inspection_pending` / `inspection_timeout`。常态下用 token 预算可控的中等清晰度视频流维持极速响应，遇到小字或精细 UI 时触发 `inspect` 抓更清晰或局部放大的画面——这就是计算机视觉里的 **Foveated Vision（中央凹视觉）** 或「快慢双流视觉」思路；
4. **`Composite Cursor` 降低定位误差**：即使画面分辨率适中，视频里带有一个清晰绘制的鼠标箭头，模型不需要一次把坐标猜到 1px 精度，可以通过连续两帧的相对误差快速微调到位。

### 3.4 17× 与 26× 加速账本：协议、DSL 与超低延迟硬件

把 Skydive 的提速拆成账本，会发现它不是某一项黑科技的功劳，而是**四层乘法效应**：

1. **去掉回合制截图握手 + 增量 KV-Cache**：省去截图工具调用的一来一回，以及重复 prefill 整段历史图片的开销；
2. **极简文本行 DSL 取代长 JSON + 客户端本地插值**：单步输出 token 数从几十上百个压到个位数/十来个（例如 `move 420,180` + `click`），并且把拖拽路径、鼠标速度平滑移出模型解码循环；
3. **更克制的推理长度**：从 GPT-6 Astra 评测也能看到，新一代计算机操控模型本身就被训练成用更少的输出 token 完成同等步骤；
4. **超低延迟推理硬件（合理推测）**：
   注意官方公布的额度表里有一个非常扎眼的比例：
   - **Pro 500 (Default)**：25 小时 / 周
   - **Pro 500 (Fastest)**：2.7 小时 / 周

   两档之间单小时额度消耗差了 **9.26 倍**！而 2026 年 8 月 OpenAI 刚刚在 [Previewing Ultrafast mode](https://openai.com/index/previewing-ultrafast/) 里公开宣布与 **Cerebras** 合作推出超高速推理层（当时已能把 GPT-5.6 Sol 跑到最高 **750 output tokens/s**，提速最高 14×）。虽然 *Meet Skydive* 正文没有点名 Fastest 档的硬件供应商，但结合「同模型响应从 17× 再拉到 26×」以及「近 10 倍的单位时长配额消耗」，Fastest 档大概率跑在类似 Cerebras 晶圆级超低延迟推理栈或极低 batch 的专用解码池上。

### 3.5 跑得越快越危险：两级同步安全护栏

当一个 Agent 一秒钟能点好几下鼠标，传统「先执行、后台异步审计」的安全方案就彻底失效了——等你审计出它正在删库或发钓鱼邮件，操作半秒前就已经完成了。

[GPT-6.1 Terra System Card 的 Skydive 附录](https://deploymentsafety.openai.com/gpt-6-1-terra/skydive)非常坦诚地披露了它的新安全栈：**两级同步拦截（Two-tier synchronous safeguards）**，专门为 Skydive 的速度重写，全程同步卡在响应和动作下发之前（客户端甚至有对应的 `computer.safety.started` / `computer.safety.finished` 事件）：

| 层级 | 机制定位 | Bio 召回率（新 vs 旧） | Cyber 召回率（新 vs 旧） | Misalignment 召回率 | Auto-review 召回率 |
| --- | --- | --- | --- | --- | --- |
| **First tier（极速探针）** | 极低延迟筛查每条响应和动作，可疑才升级 | 90.3% vs 94.6% | 90.2% vs 90.6% | 82.1% vs 80.7% | 95.2%（新增） |
| **Second tier（低延迟审校）** | 替代原重型推理监控模型，做最终拦截裁决 | 95.3% vs 80.0% | 90.3% vs 77.3% | 99.6% vs 99.5% | 98.8%（新增） |

除云端两级拦截外，客户端层还加了一道产品级保险丝：遇到发消息、永久删除文件等高后果动作，模型输出 `confirm MILLISECONDS X,Y`，在屏幕上停顿几秒把意图画给用户看，用户随时可以动鼠标接管或取消。但 System Card 也没粉饰太平——在 18 名人工红队成员 400 小时对抗测试中，修复安全栈后复测 24 个初始漏洞，仍有 **6/24（25%）可复现、2/24（8.3%）部分复现**。高速自主操作的安全攻防远没有到终点。

---

## 四、放回全模态全双工的技术谱系里看 Skydive

如果只盯着 GUI Agent 论文圈，会觉得 Skydive 像是凭空冒出来的；但把它放回 2024～2026 年**全模态（Omni-modal）与全双工（Full-duplex）流式大模型**的演化主线上，每块拼图其实都有清晰的先声。

| 技术路线 | 代表工作 | 核心机制 | 解决的关键问题 | 距离实时 GUI 操控还差什么 |
| --- | --- | --- | --- | --- |
| **并行双流音频全双工** | **Moshi**（Kyutai, 2024） | 用户音频流与模型音频流按固定时间步并行推进，叠加 Inner Monologue 文本通道 | 打破半双工 turn-taking，实现边听边说、自然打断 | 仅覆盖音频模态，没有视觉高分辨率定位与外部动作反馈 |
| **流式视频主动响应与解耦** | **VideoLLM-online / LIVE**（CVPR 2024）、**Dispider**（2025） | 每帧增量 prefill 并决定静默（EOS）或主动出手；Dispider 进一步解耦「感知 / 触发决策 / 异步响应」，防止解码阻塞看视频 | 解决「视频一直在放，模型什么时候该出手、什么时候该等，以及说话/生成时如何不漏看新帧」 | 以视频问答与实时解说为主，分辨率偏低，动作不会反向改变视频流 |
| **统一时间轴全模态对话** | **GPT-4o Realtime**、**Gemini Live（Project Astra）**、**MiniCPM-o 2.6 / 4.5**、**Qwen2.5-Omni** | WebRTC 实时流 + 时分交错 + **时间对齐位置编码（如 TMRoPE）** + Thinker-Talker 并行收发 | 把连续视频、音频、文本对齐到同一物理时钟，支持边看边听边说与主动交互 | 偏口头对话与视觉指点，缺少像素级精准操控、长程状态账本和人机物理抢占 |
| **实时视频流 GUI 操控** | **OpenAI Skydive**（2026.12） | LiveKitWebRTC H.264/Opus + 帧节拍/栅栏 + 持久增量 KV-Cache + 极短文本 DSL + 本地插值 + 人机输入仲裁 + 同步双层安全 | **把全双工多模态对话接进操作系统的输入输出回路**：动作实时改变下一帧视频，人机共享键鼠 | 算力成本极高、受限于目标软件响应速度、纯像素流缺乏底层结构化断言 |

看清这张谱系表，就能明白 **Video-in, Action-out 的 GUI Agent 本质上就是「把 VideoLLM-online / Dispider 的流式帧触发机制 + Qwen-Omni / MiniCPM-o 的时间对齐全双工流 + WebRTC 极低延迟媒体管道，直接接进了操作系统的输入回路」**。

但它比语音视频聊天多踩了三块硬骨头：

1. **自因果反馈与防重入**：聊天时你说完一句话，屏幕画面不会因为你的话在 50 ms 后自己突变；但操作电脑时，你的点击会立刻改变下一帧画面。如果帧采集时刻、命令下发时刻、命令生效时刻对齐不准，模型就会在旧帧上连点两次把对话框点穿。这就是为什么 Skydive 客户端塞了那么多 `DisplayFrameFence`、`Confirmed commands`、`input_video_capture_ntp_ms` 和 `Monotonic time`。
2. **空间精度要求高一个数量级**：视频聊天看清「桌上有个杯子」就行，桌面操控必须分清 12px 的复选框是勾选还是未勾选，所以不得不叠加 `Composite Cursor`、`PaddedScreenCapture` 和 `inspect` 检视机制。
3. **物理输入冲突**：语音聊天可以靠回声消除（AEC）和 VAD 解决双方同时说话；键鼠只有一个系统焦点，人和 Agent 同时动鼠标只会互相拉扯，所以必须引入 `PhysicalInputMonitor`、Quiet Period、NACK 以及虚拟光标。

---

## 五、把这套架构搬到手机端与 APP 自动化测试（Mobile QA）

既然 Skydive 已经在 macOS 上跑通了「持续视频流输入 → 实时动作 DSL 输出」，而且它自己都在客户端里预留了 `RemoteDesktop` 和 `RemoteInputExecutor`，一个自然的问题是：**怎么把这套架构搬到 Android / iOS 手机操控，以及它对 APP 自动化测试（Mobile QA）到底意味着什么？**

![将 Skydive 视频流操控架构迁移到手机端（Android / iOS）与 Mobile QA 的参考方案：真机采集编码、变化门控与 Hybrid 分流、流式视频动作决策、动态缺陷 Oracle 及多源轨迹对齐](/images/skydive-video-gui-agent/04-mobile-video-agent-architecture.png)

### 5.1 桌面端到手机端的工程映射

把 `Skydive.app` 里的模块逐一映射到移动端，几乎每一层都能找到成熟的端侧对应物：

| 架构层次 | macOS Skydive 实证实现 | Android 真机 / 宿主机实现 | iOS 真机 / 宿主机实现 |
| --- | --- | --- | --- |
| **屏幕采集与硬编** | `ScreenCaptureKit` + `VideoToolbox` H.264 Annex B | `MediaProjection` + `MediaCodec` 硬编，或基于 `scrcpy` 经 USB/ADB 拉低延迟 H.264 裸流 | `ReplayKit` Broadcast Extension（受后台内存严格限制），测试机房更稳的做法是宿主机 USB/QuickTime 采集硬编 |
| **媒体与控制传输** | `LiveKitWebRTC`（RTP + `SkydiveDataChannel`） | 真机云测走 WebRTC；本地机房/USB 机架直接走局域网 QUIC/WebRTC 或 ADB forward，省掉公网 RTT | 同左；宿主机代理推流比手机端直接推 WebRTC 省电且不抢被测 APP 的 CPU/内存 |
| **位置视觉反馈** | `Composite Cursor` 在视频帧里画光标箭头 | 手机没有常驻光标，需在最近一次触点位置叠加**短暂渐隐的虚拟触点圆环/滑动尾迹**，帮助模型确认手势落点 | 同左 |
| **动作 DSL 与本地插值** | `move`/`click`/`drag`/`scroll` + `ClickPacing` 对数插值 | 文本行 DSL：`tap X,Y`、`swipe X1,Y1,X2,Y2 MS`、`long_press`、`back`、`home`、`text`、`wait TS`、`inspect`；通过 `AccessibilityService`、`Instrumentation` 或 `scrcpy` 注入并做本地贝塞尔/惯性插值 | `XCUITest` / WebDriverAgent（WDA）执行手势；无越狱且绕开 WDA 注入限制的场景可用外接蓝牙/USB HID 硬件模拟器 |
| **人类接管与中断** | `PhysicalInputMonitor` + Quiet Period + `input.nack` | 监听物理触摸事件或 `AccessibilityEvent`，一旦测试人员手工碰了真机屏幕立即暂停并上报 NACK | 宿主机侧手动接管开关或监听人工操作暂停自动注入 |

### 5.2 手机端比桌面端更棘手的五个现实坑

照搬桌面方案到手机端，有五个坑如果不提前设计，很快就会翻车：

1. **没有常驻光标，缺少「悬停确认」这一步**：桌面端鼠标先移过去看到按钮高亮/tooltip 再点，手机触屏一落指就是触发。解决方法是在视频流里把「刚执行的触点位置 + 持续时间」画成半透明反馈圈（持续 0.5～1 秒），同时对高风险按钮先做视觉二次确认。
2. **动效密集、页面切换慢且不可控**：APP 里充斥着开屏广告、Lottie 动效、弹性回弹、半屏弹窗、骨架屏、下拉刷新。视频流模型虽然天生比单帧截图更懂动画，但如果帧门控没做好，很容易在**页面刚滑到一半时就急着点下一帧位置**，导致点歪。因此手机端的 `ModelVideoCadence` 不仅要看画面有没有变，还要能区分「页面正在过渡动画中」和「页面已稳定可点击」。
3. **跨系统组件与权限边界更碎片化**：一次真实的电商或社交业务流，经常在原生页、WebView/H5、小程序、系统权限弹窗、Push 通知栏、支付 SDK、地图/直播/IM 浮层之间来回跳转，还会触发前后台切换与锁屏。Android 的 `FLAG_SECURE`（金融、支付、密码页）甚至会让 `MediaProjection` 采到全黑画面——这和 Skydive 专门处理 macOS `SecureInputFocus` 是同一类问题，必须提前检测并显式上报，不能让模型对着黑屏瞎点。
4. **无线推流的弱网与设备发热**：如果把 H.264 编码 + WebRTC 推流全塞在被测手机本机跑，手机 CPU、内存和温度会被采集进程明显拉高，直接污染性能体验测试数据。**在 Mobile QA 场景下，更干净的做法是「宿主机采集编码 + 极轻量端侧注入」**，尽量不干扰被测 APP 的真实资源水位。
5. **竖屏小字与软键盘遮挡**：手机竖屏高宽比（常见 9:19.5 以上）在等比缩放进常规方形/横屏视觉编码器时，窄边很容易被压糊；软键盘一弹出来直接遮住下半屏。需要按竖屏原生比例做 tile/padding 切分（类似 Skydive 的 `PaddedScreenCapture`），并把 `inspect` 局部高清放大做成一等公民指令。

### 5.3 对 APP 自动化测试的真正启发与落地边界

站在 Mobile QA 和 APP 自动化测试的视角，Skydive 这种流式视频操控路线**真正推进了什么**，又有哪些地方**绝对不能盲目迷信**？

#### 真正值得采用的三点

1. **第一次有机会自动化捕获「单帧截图拍不到的动态缺陷」**：
   传统基于 Appium/UIAutomator/单帧 VLM 截图的测试，最盲区的是时间维度上的体验问题：页面跳转时闪现 200 ms 的白屏或错位布局、转瞬即逝的 Toast 报错提示、列表快速滑动时的卡顿掉帧、骨架屏一直转圈不消失、动画未播完时连点导致的重复提交。持续视频流天然把**时间轴**带进了观测空间，模型能直接作为动态视觉 Oracle，把这类过去只能靠人工录屏肉眼复查的体验 bug 揪出来。
2. **彻底治好自动化脚本的「等待地狱（flaky waits）」**：
   做过 Mobile E2E 测试的人都痛恨 `sleep(3)` 和脆弱的元素轮询：等短了偶发失败，等长了整套回归跑一宿。流式视频模型能实时看到加载条走完、弹窗完全展开、网络图片渲染出来，在画面就绪的几十毫秒内立刻接下一步动作——Skydive 在 OSWorld 上把单任务耗时从 11 分钟打到 2 分钟，很大一部分收益就来自**消灭了无效盲等**。
3. **把探索式测试与复现录屏天然合二为一**：
   像 Skydive 本地把 `video`、`context_items`、`commands` 按统一时间戳记账一样，移动端 QA 完全可以把「视频帧时间轴 × 下发的 DSL 手势 × Logcat / 网络抓包 / Crash-ANR」三方按单调时钟对齐。任何一次探索测试发现异常，产出的不是一句模糊的「模型报错了」，而是一段可精确到毫秒定位根因的多模态复现档案。

#### 必须警惕的边界（不要被 Demo 带偏）

1. **纯视频流不能替代业务状态 Oracle**：
   看到界面上弹出「下单成功」或者看到按钮变灰，不代表后端订单状态、库存扣减、埋点上报、数据库记录和本地缓存都是对的；更看不到静默发生的内存泄漏、后台异常重试或接口 500 降级。在 Mobile QA 里，视频流模型只负责**视觉与交互层的观察和执行**，最终断言仍然必须结合日志、网络 Mock/抓包、后端状态校验和 Crash/ANR 监控。
2. **绝不要拿实时流式大模型去硬跑全量回归用例**：
   算一笔最朴素的账：Skydive Pro 500 档位的默认速度是每周 25 小时，Fastest 档更是只有每周 2.7 小时。拿这种级别的持续视觉推理算力去每天跑几千条固定路径的登录、下单、列表回归，成本根本算不过来，而且确定性永远拼不过代码脚本。
3. **落地的正确形态是 Hybrid 分层架构**：
   - **常规回归与已知路径**：继续跑确定性高、成本几乎为零的 Maestro / Appium / UIAutomator / XCUITest + Deeplink + Mock API；
   - **流式视频 Agent 切入点**：放在**新版本探索式测试（Exploratory Testing）**、**复杂动态交互（直播、IM、地图、游戏、短视频流、强动画活动页）**、**异常弹窗/改版导致的脚本自愈**、以及**人工 QA 语音协同半自动排查**（测试同学一边口述边界场景，Agent 一边在真机上高速操作并把异常圈出来）；
   - **资产沉淀**：把流式视频 Agent 跑通的高频路径和断言点，反向沉淀回可确定性重放的测试脚本与用例库。

---

## 六、被高估的部分与仍待观察的边界

Skydive 把「AI 操作电脑」的体感速度推进了一大截，但在下判断前，有四件事需要保持冷静：

1. **「17× / 26× 单步响应」与「5× 端到端任务提速」之间的落差**：
   单步看图点击快了 17～26 倍，但在 OSWorld 2.1 的真实桌面任务里，整体耗时是从 ~11 分钟缩到 ~2 分钟（约 5.5×）。差出来的那一大截去哪了？正如 OpenAI 在 *Limitations* 里承认的——**软件和网页本身的响应速度成了新瓶颈**。网页要请求后端、应用要渲染预览、编译打包要跑时间，模型思考再快也只能干等应用吐出下一帧。放到手机端，弱网加载、冷启动、接口 RTT 同样会吞掉相当一部分模型加速红利。
2. **成本曲线还没有跨过大规模无感使用的门槛**：
   每帧持续 prefill + 专用低延迟推理栈非常吃算力。目前按周计小时数的配额设计，决定了它短期内更适合**高价值交互式协同**（人盯着屏幕边说边做、几分钟搞定原本半小时的繁琐操作），还不适合作为廉价的无人值守后台批处理引擎。
3. **视频流不会消灭 CLI / API / 代码工具**：
   能用一行 shell 命令、一次 API 请求或一段 Python 脚本处理 1000 个文件的事，没必要让模型盯着视频流去点 1000 次鼠标。GUI 视频流的真正主战场，是那些**没有开放 API、强视觉反馈、强设计/排版/交互判断、或者跨多个封闭桌面/移动软件**的工作流（比如 CAD、剪辑、表格美化、复杂 ERP/CRM 配置、移动端真机体验验证）。
4. **隐私与企业合规的落地摩擦**：
   尽管 OpenAI 承诺不留存原始屏幕视频和麦克风音频（仅在安全触发时保留文本转写、屏幕文字摘要与动作记录），并且 Skydive 首发特意避开了 EEA、英国和瑞士的 Pro 用户，但在企业内网和移动端测试机房里，把整屏实时 H.264 视频推到公有云仍然会触发严格的数据合规审查。这也给**端云混合（本地视觉编码/脱敏 + 私有化部署流式小模型）**留出了很大的工程空间。

---

## 七、总结

把 OpenAI 官方文章、System Card 和本地 `Skydive.app` 客户端的实证拼在一起，实时视频流操控电脑/手机的底层方法论其实很清晰——它不是某个神秘的单一模型结构，而是**五层全栈协同重构**的结果：

1. **传输层**：抛弃 HTTP 截图轮询，改用 **WebRTC（H.264 硬件编码视频轨 + Opus 音频轨 + DataChannel）**，并用连接预留消灭冷启动；
2. **感知与节拍层**：在客户端做隐藏自身 UI、多屏缩略图拼接、光标合成（`Composite Cursor`）、帧节拍与提交栅栏（`ModelVideoCadence` / `FrameFence`），再用 `inspect` 局部检视平衡清晰度与 token 预算；
3. **模型与推理层**：沿袭全模态全双工路线（流式增量 KV-Cache + 物理时钟对齐 + 静默/触发决策），配合「上下文窗口重置 + 跨窗任务笔记」控制长会话膨胀，再叠加超低延迟解码硬件把 TTFT/TBT 压到极限；
4. **动作与人机协同层**：模型只吐极短的文本行 DSL，平滑移动与拖拽插值交给客户端本地执行；物理键鼠输入永远最高优先级，靠 Quiet Period 和 NACK 避免人机打架；
5. **安全层**：同步两级实时护栏（极速探针 + 低延迟审校）加客户端高风险动作倒计时确认，确保跑得越快、刹车也越快。

对做桌面 Agent 或移动端自动化测试（Mobile QA）的团队而言，最值得马上借鉴的不是去硬追 26 倍速的昂贵云端算力，而是先改掉「无脑全屏截图 + 硬编码 sleep + 冗长 JSON 工具调用」的旧习惯：把屏幕采集换成低延迟变化门控视频流、把动作协议压缩成支持本地插值的轻量 DSL、把视频时间轴与日志/网络断言对齐起来。等端侧和私有化流式全模态模型成本继续下探，这套管道就能无缝承接下一代实时 GUI Agent。

---

## 参考链接

1. OpenAI, *Meet Skydive* (2026-12-14): <https://openai.com/index/meet-skydive/>
2. OpenAI Deployment Safety Hub, *Addendum to GPT-6 Astra System Card: GPT-6.1 Terra — Appendix: Skydive* (updated 2026-12-14): <https://deploymentsafety.openai.com/gpt-6-1-terra/skydive>
3. OpenAI, *GPT-6 Astra: A new generation of intelligence* (2026-09-03): <https://openai.com/index/gpt-6-astra/>
4. OpenAI, *Previewing Ultrafast mode: GPT-5.6 Sol at up to 14X the speed* (2026-08-13): <https://openai.com/index/previewing-ultrafast/>
5. Kyutai, *Moshi: a speech-text foundation model for real-time dialogue* (2024): <https://arxiv.org/abs/2410.00037>
6. Joya Chen et al., *VideoLLM-online: Online Video Large Language Model for Streaming Video* (CVPR 2024): <https://arxiv.org/abs/2406.11816>
7. Qwen Team, *Qwen2.5-Omni Technical Report* (2025): <https://arxiv.org/abs/2503.20215>
8. Junbo Cui et al. (OpenBMB / THUNLP), *MiniCPM-o 4.5: Towards Real-Time Full-Duplex Omni-Modal Interaction* (2026): <https://arxiv.org/abs/2604.27393> · 官方仓库：<https://github.com/OpenBMB/MiniCPM-V>
9. Rui Qian et al., *Dispider: Enabling Video LLMs with Active Real-Time Interaction via Disentangled Perception, Decision, and Reaction* (2025): <https://arxiv.org/abs/2501.03218>
10. 本地静态分析对象：macOS 版 `ChatGPT.app` 内嵌 `Contents/Resources/Skydive.app`（`CFBundleShortVersionString: 26.1213.1002518`，`SkydiveCommitSHA: 8669f6d18f21afd95f8c96c3555a3cce6f89c687`）
