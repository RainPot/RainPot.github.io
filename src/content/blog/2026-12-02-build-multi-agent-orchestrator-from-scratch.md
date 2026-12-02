---
title: "【译】从零搭建一个 Multi-Agent 编排器：拆解 T3 Code 与 Orca 的四层工程架构"
description: "Erwin 长文中文翻译与转载。绕开 Prompt 细节，从第一性原理拆解跨 Harness 的多智能体编排工具（T3 Code、Orca 等）在能力注入（MCP vs CLI+Skill）、Agent 间通信（RPC 执行树 vs 持久化 Mailbox 队列）、状态持久化与容错（Transactional Outbox 与 Dispatch ID 隔离），以及切换模型时的上下文增量同步上的核心架构取舍。"
date: "2026-12-02"
tags: ["Multi-Agent", "Orchestrator", "Agent Harness", "T3 Code", "Orca", "Claude Code", "Codex", "译文"]
draft: false
featured: true
readingTime: 9
---

> **转载与翻译声明**
>
> - **原文标题**：*How to Build a Multi-Agent Orchestrator from Scratch*
> - **原作者**：[Erwin](https://x.com/erwinwu000)（`@ErwinWu000`）
> - **发布日期**：2026 年 11 月 30 日
> - **原文链接**：[https://x.com/erwinwu000/status/2127418399672463751](https://x.com/erwinwu000/status/2127418399672463751)
> - **说明**：本文为原文的完整中文翻译转载，保留了原作者全部架构配图（已本地镜像以保障访问稳定性）。原文文字及配图版权均归原作者所有，本译文仅用于技术学习与交流分享。

![从零构建 Multi-Agent 编排器封面图](/images/build-multi-agent-orchestrator-from-scratch/00-cover.jpg)

最近我一直在拆解像 **T3 Code** 和 **Orca** 这类多智能体编排工具（Multi-Agent Orchestration Tools）的底层架构。

站在用户的角度，把不同厂商的模型并排拉到一起干活，体验确实很爽。可一旦你真要把 Claude Code 和 Codex 摁在同一张桌子上协作，最难的部分几乎跟提示词（Prompting）毫无关系——它们全都是实打实的系统工程问题。

于是我试着顺着一个最直接的问题往回推：

**如果让我从零手写一个多智能体编排工具，从底层到上层到底需要哪些模块？每一层真正要面对的工程权衡又是什么？**

跳过那些样板代码，下面直接从第一性原理出发，围绕每一层的目标与取舍把整套架构拆开来讲。

## 目录

1. 编排工具 vs. Agent Harness
2. 第一步：让模型知道自己正运行在编排器里
3. 核心难题：Agent 之间如何互相通信？
4. 状态持久化与容错机制
5. 切换模型时的上下文交接（Context Handoff）
6. 拼出完整骨架与下篇预告

---

## 编排工具 vs. Agent Harness

在聊具体架构之前，必须先把两个经常被混为一谈的概念彻底分清楚：**Agent Harness** 和 **Orchestration Tool（编排工具）**。

像 **Claude Code** 和 **Codex** 这样的官方工具，属于**原生 Agent Harness**。它们包在模型外面，提供完整的执行环境（包括工具链、Prompt 格式规范以及 Agentic 循环本身）。

想要把某个模型的能力榨到极致，使用它的原生 Harness 往往是最稳的选择，因为模型在后训练（Post-training）阶段就是专门对着那套循环和工具格式微调出来的。

当然，像 OpenCode、DeepSeek Harness 这类框架也可以接入多个模型提供商，让不同模型共享同一个工作区。但这本质上依然发生在**单个 Harness 内部**——所有模型共享同一套工具集和同一个上下文。

而像 **T3 Code** 和 **Orca** 这样的工具，则站在更上一层。它们是**编排工具（Orchestration Tools）**。它们并不试图取代底层的 Claude Code 或 Codex，而是把这些彼此隔离、互不知晓的原生 Harness 包装起来，组织成一个团队。在一个 Harness 里切换多模型相对容易；**编排工具真正存在的意义，是解决跨 Harness 的多方协作问题。**

![单个原生 Harness 内的多模型共享工具集，与编排工具跨 Harness 协调隔离会话的对比](/images/build-multi-agent-orchestrator-from-scratch/01-orchestration-vs-harness.jpg)

一旦你把来自不同厂商的 Harness 拉到同一张桌子上，四个环环相扣的工程难题立刻会按顺序冒出来：

1. **能力注入（Capability injection）**：底层模型怎么知道自己正跑在一个编排器里，并且手里有权限召唤其他 Agent？
2. **Agent 间通信（Inter-agent communication）**：两个 Agent 之间根本没有直接通信的管道，消息和任务到底怎么流转？
3. **状态与容错（State & fault tolerance）**：当进程出现不可预测的崩溃时，怎么保住全局状态不乱？
4. **上下文交接（Context handoff）**：每个 Harness 都握着自己独立隔离的会话，切换模型时怎么做到既不丢对话历史，又不白白作废 Prompt Cache？

---

## 第一步：让模型知道自己正运行在编排器里

编排器要干的第一件事不是调度，而是先教会底层模型两句话：

- **你现在运行在我的宿主环境里**；
- **你有能力去召唤其他 Agent 干活**。

目前业界主要有两条路子来实现这件事：**MCP** 和 **CLI + Skill**。

- **MCP 路线（代表：T3 Code）**：编排器在后台起一个 MCP Server，把诸如 `delegate_task` 这样的动作注册成标准工具，然后直接把它们的 JSON Schema 注入到模型 API 的原生 `tools` 参数里。
- **CLI + Skill 路线（代表：Orca）**：系统提示词先给模型指一条路，告诉它去读一份 Skill 手册。等真正需要协作时，模型自己翻开手册，然后在终端里敲编排器的 CLI 命令。

![MCP（工具 Schema 注入）与 CLI + Skill（按需读取手册并调用命令行）两种能力注入方式对比](/images/build-multi-agent-orchestrator-from-scratch/02-capability-injection-mcp-vs-cli.jpg)

这两种方案各自都有非常明确的工程权衡：

- **调用可靠性与规范性：MCP 胜出。** 参数类型和必填字段直接走模型原生的 Tool Calling 协议，底层有受限解码（Constrained decoding）兜底，极少出错。而走 CLI 时，模型得自己在命令行里手搓字符串，记错参数 flag、引号转义写炸、甚至干脆跳过 Skill 手册靠记忆瞎猜命令，全都是家常便饭。
- **复杂工作流编排能力：CLI 胜出。** 在单次 Bash 调用里，模型就能把编排命令直接串进 Unix 管道——先跑一遍 `git diff`，再用 `jq` 解析，接着套个 `for` 循环一口气扇出三个子任务。MCP 根本干不了这个，每次工具调用都是一次孤立的请求往返。
- **集成成本：CLI 几乎零门槛。** 只要一个 Agent 能跑终端命令（所有 Coding Agent 都必然具备这个能力），它就能立刻接入编排器。相比之下，有些 Agent 要接 MCP 还得额外装插件或者手动接线。
- **上下文开销：CLI + Skill 轻得多。** MCP 一上来就得把所有注册工具的完整 JSON Schema 全塞进上下文里，哪怕当前这一轮根本不涉及任何编排动作，也得老老实实交这份 Token 税；而 CLI + Skill 则是按需加载。

| 对比维度 | MCP（如 T3 Code） | CLI + Skill（如 Orca） |
| --- | --- | --- |
| **调用可靠性** | 高 | 中 |
| **工作流组合能力** | 弱 | 强 |
| **集成改造成本** | 中 | 极低 |
| **上下文 Token 开销** | 较高 | 低 |

---

## 核心难题：Agent 之间如何互相通信？

一旦模型已经能调起编排器，真正的架构硬骨头才算正式开始：

**当 Agent A 想让 Agent B 去做一件事、或者回答一个问题时，这条消息到底该怎么送过去？**

Agent 之间永远不会直接对话，编排器永远是夹在中间的传话人。你如何设计这层中间桥梁，直接把系统劈成了两种截然不同的通信模型：**RPC 执行树（RPC Execution Trees）**——绑定在协调者身上的请求/响应委派模式；以及 **持久化邮箱队列（Persistent Mailbox Queues）**——借鉴 Actor 模型，让每个 Agent 都成为长期存活、可独立寻址的实体。

### 1. T3 Code 风格：RPC 执行树

RPC 模型用起来非常像异步函数调用。

一个协调者（Coordinator）Agent 调用委派工具，拉起一个子 Worker，拿到一个线程句柄（Thread handle），然后自己接着干别的事，同时异步等待 Worker 干完活把结果吐回来。

这个方案最大的好处就是**简单**——编排器几乎不需要管理什么复杂的运行中状态。

但只要协作稍微复杂一点，裂缝很快就会出现。假设一个后端 Worker 代码写到一半，突然发现接口文档里少写了一个 API 字段。在纯 RPC 模型下，因为一切通信都得走“请求/返回值”，这个子 Agent 被迫停下来，把这个问题当作一个“阶段性局部结果”抛回给协调者。就算编排器随后支持拿着同一个句柄把子 Agent 唤醒续跑（Resume），**每一次来回追问依然必须经过协调者中转，重新走完一轮完整的往返。**

![T3 Code 风格的 RPC 执行树模型：子 Worker 遇到阻塞必须把问题抛回协调者中转，导致主线程上下文膨胀与单点瓶颈](/images/build-multi-agent-orchestrator-from-scratch/03-rpc-execution-tree.jpg)

这立刻会撞出两个瓶颈：

- 协调者被迫沦为“传话筒”，忙着管理各种碎片化的恢复（Resume）周期和二次委派，把主线程的上下文撑得又大又乱。
- Worker 之间无法直接互通。如果 Worker A 只是想问 Worker B 要一个字段名，这个问题必须绕道协调者传一遍，整个团队的协作上限被死死卡在协调者这一个单点上。

### 2. Orca 风格：持久化邮箱队列

Mailbox（邮箱）模型借用了经典的 **Actor Model** 思想：每一个活跃的 Agent 都是一个真实存在、持续存活的实体，并且拥有自己专属的收件箱地址。

还是刚才那个被卡住的后端 Worker 的例子。在 Mailbox 模型下，它不需要拆掉重来，而是直接给对应的队友地址发一条消息，然后**原地挂起等待**。编排工具拦截到这条消息后，先检查接收方的状态：如果接收方正忙着跑工具，消息就先乖乖在队列里排着，等当前回合一结束再递过去；一旦对方把回复发回来，编排工具就把刚才挂起的 Worker 从断点处精确唤醒继续干活。

这套设计彻底跳出了“用完即弃的短命函数调用”模式，实现了真正意义上的双向异步通信，以及 Worker 之间不惊动协调者的点对点直接协作。当然，代价就是工程重量级明显上升：编排工具现在必须亲自接管消息路由、排队、挂起与唤醒的完整生命周期。

![Orca 风格的持久化 Mailbox 队列模型：Worker 可通过独立收件箱直接点对点异步通信，并支持原地挂起与断点唤醒](/images/build-multi-agent-orchestrator-from-scratch/04-persistent-mailbox-queue.jpg)

有意思的是，不只是第三方编排工具，连各大原生 Harness 自己在做多轮协作时也在往 Mailbox 模式收敛，主要区别仅仅在于“邮箱存在哪儿”：

- **本地 JSON 文件**：Claude Code 的 Agent Teams 给每个队友各配了一个本地 JSON 收件箱文件；
- **进程内队列**：Codex Multi-Agent V2 把队列维护在进程内存里；
- **外部数据库**：Orca 把邮箱持久化在 SQLite 中，以此支撑崩溃恢复和基于依赖关系的触发器。

---

## 状态持久化与容错机制

在接口和消息传递的下面，垫着的是**状态管理与崩溃恢复**。

剥掉各种花哨术语，所有这类工具的基线其实都很朴素：**把运行时状态存进外部数据库，或者用带文件锁的 JSON 文件持久化。** 真正拉出差异的，在于各自防范的是故障生命周期里的哪一个阶段——是**派发前的可靠投递**，还是**执行后的过期写入隔离**。

**派发前阶段，T3 Code 重点死磕“可靠投递”。** 它生来就是一个支持多客户端同步的控制平面，因此多端状态一致性是第一优先级。编排器往往既要更新数据库里的任务状态，又要拉起本地或远端的 Agent 进程。如果它刚在数据库里把任务标成 `running`，还没来得及把进程拉起来程序就崩了，重启之后就会留下一堆永远没人管的“僵尸任务”。

T3 Code 用分布式系统里经典的 **Transactional Outbox（事务性发件箱）模式**解决了这个问题：状态更新与待执行的派发指令被放进同一个数据库事务里提交，后台再跑一个轮询循环去扫描并执行这些指令。就算遇到断网或进程崩溃，所有连上来的客户端依然能保持严格同步。

![T3 Code 的 Transactional Outbox 模式（防派发前崩溃产生僵尸任务）与 Orca 的 Task/Dispatch 分离机制（隔离超时复活的过期 Worker）](/images/build-multi-agent-orchestrator-from-scratch/05-state-persistence-fault-tolerance.jpg)

**派发后阶段，Orca 重点解决多终端并行 worktree 调度里的“过期 Worker 隔离”。** 设想一个常见场景：任务派发给了 Worker A，Worker A 突然卡死无响应，协调者等超时后把任务重新改派给了 Worker B；结果几分钟后 Worker A “诈尸”醒了过来，把已经跑偏的旧结果直接写回去，覆盖掉了 Worker B 的最新成果。

为了堵死这个漏洞，Orca 把抽象的**逻辑任务（Task）**和每一次具体的**派发尝试（Dispatch）**彻底拆开。每次重新派发都会铸造一个全新的 `Dispatch ID`。只要某个过期 Worker 拿着失效的旧 ID 回来交差，编排器二话不说直接丢弃，绝不让它污染当前状态。

这两种模式根本不是互斥的二选一——任何一个真打算上生产的编排器往往两个都需要。因为 Outbox 重试机制本身就有可能引发重复派发，所以用 `Dispatch ID` 做栅栏拦截（Fencing），恰好构成了最自然的第二道防线。

---

## 切换模型时的上下文交接（Context Handoff）

最后还有一个非常值得研究的设计，是 T3 Code 的 **上下文交接（Context Handoff）**。

如果你每天都在高频用这类多模型编排工具，对下面这个工作流一定不会陌生：

在同一个对话线程里，第 1–3 轮你用 Codex 把主逻辑实现出来 👉 第 4–5 轮你切到 Claude Code 让它设计重构方案 👉 第 6 轮你又切回 Codex 让它照着方案改代码。

到了第 6 轮，最笨的做法是重新开一个全新的 Codex 会话，把第 1 到第 5 轮的对话记录从头到尾再灌一遍。这会造成两个实打实的痛点：

1. Codex 在第 1–3 轮辛辛苦苦攒起来的 **Prompt Cache（提示词缓存）彻底作废**，所有前置上下文都得按全价 Token 重新计费；
2. 更要命的是，Codex 在第 1–3 轮里通过工具调用亲自翻看过的那些文件内容全丢了，它不得不把整个代码库重新读一遍。

![T3 Code 的双层会话追踪机制：AppThread 保存完整账本，ProviderThread 记录各原生会话同步游标，切回 Codex 时仅增量粘贴 T4–T5 差量以保住 T1–T3 的缓存与工具记忆](/images/build-multi-agent-orchestrator-from-scratch/06-context-handoff.jpg)

T3 Code 的解法非常漂亮：它把一条对话拆成**上下两层**来管：

- **`AppThread`（面向用户的完整账本）**：完整记录从第 1 轮到第 6 轮的全量对话流；
- **`ProviderThread`（引擎映射表）**：分别追踪底层每一个 Harness 自己的原生会话 ID（Codex 的、Claude Code 的……），同时在旁边记一个**同步游标（Cursor）**，标明这个原生会话上次同步到了哪一轮。

当你在第 6 轮切回 Codex 时，编排工具一查映射表，发现 Codex 的原生会话已经同步到了第 3 轮，中间只缺第 4 和第 5 轮。于是它直接**复用原本那个 Codex 原生会话**，只把中间缺失的那两轮对话作为增量（Delta）粘贴进去。等到第 7 轮你再切回 Claude Code 时，也是完全一样的套路。

> 注意：实际落地时要留心各模型厂商的 Prompt Cache TTL 有效期（通常在几分钟到一个小时不等）。

---

## 拼出完整骨架与下篇预告

把上面这四层叠在一起，你就拿到了一套 Multi-Agent 编排工具的完整骨架：

- **能力注入**：追求严格的工具调用规范性就选 MCP；追求命令行管道组合灵活性与低上下文开销，就选 CLI + Skill；
- **通信模型**：追求实现简单选 RPC 执行树；需要真正异步的点对点团队协作，就上持久化 Mailbox 队列；
- **状态与容错**：用 Transactional Outbox 扛住派发前崩溃，用 Task / Dispatch 分离拦住过期 Worker 乱写；
- **上下文交接**：用双层线程追踪配合增量同步，保住每个原生 Harness 自己的提示词缓存与工具记忆。

在下一篇文章里，我们会继续往下挖编排工具的另外几个关键工程问题：

- 在更底层，如何稳定地驱动这些原生 Harness？
- 多个 Agent 同时改代码时，怎么避免相互踩踏冲突？
- 不同 Agent 之间的操作权限到底该怎么切分与管控？

看完下一篇，你手里就会有一份足以从零手搓一个轻量级编排器的完整图纸。如果你不想错过 Part 2，欢迎关注后续更新。
