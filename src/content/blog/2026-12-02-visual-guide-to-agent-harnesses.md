---
title: "【译】Agent Harness 图解指南：深入对比 Pi、OpenCode、Hermes 与 OpenClaw"
description: "Maarten Grootendorst 长文中文翻译与转载。从 600 行教学框架 TinyAgent 出发，结合 30 余张原创图解，从源码层面拆解 Pi、OpenCode、Hermes 和 OpenClaw 四大开源 Agent Harness 在上下文压缩、工具设计、会话持久化、子智能体、Skills 自学习与记忆机制上的核心差异。"
date: "2026-12-02"
tags: ["Agent Harness", "AI Agent", "Pi", "OpenCode", "Hermes", "OpenClaw", "译文"]
draft: false
featured: true
readingTime: 18
---

> **转载与翻译声明**
>
> - **原文标题**：*A Visual Guide to Agent Harnesses: Exploring Pi, OpenCode, Hermes, and OpenClaw*
> - **原作者**：[Maarten Grootendorst](https://substack.com/@maartengrootendorst)（《Hands-On Large Language Models》与《An Illustrated Guide to AI Agents》合著者）
> - **发布日期**：2026 年 11 月 30 日
> - **原文链接**：[https://newsletter.maartengrootendorst.com/p/a-visual-guide-to-agent-harnesses](https://newsletter.maartengrootendorst.com/p/a-visual-guide-to-agent-harnesses)
> - **说明**：本文为原文的完整中文翻译转载，保留了原作者全部代码快照链接与原创图解（图解已本地镜像以保障访问稳定性）。原文文字及配图版权均归原作者 Maarten Grootendorst 所有，本译文仅用于技术学习与交流分享。

并非所有的 Agent Harness（智能体运行时/脚手架）都是生而平等的。像 [Pi](https://github.com/earendil-works/pi)、[OpenCode](https://github.com/anomalyco/opencode)、[Hermes](https://github.com/nousresearch/hermes-agent) 和 [OpenClaw](https://github.com/openclaw/openclaw) 这样的开源 Harness，各自背后都有一套设计哲学，赋予模型的能力也截然不同。选哪一个，往往会直接影响你的应用形态；而到底该选哪一个，其实并不那么直观。

事实上，哪怕我们把**完全相同的 LLM** 分别放进这四个 Harness 里，最终得到的也是四个截然不同的 Agent：

![把完全相同的 LLM 放进四个不同的开源 Agent Harness，会得到四种截然不同的智能体形态](/images/visual-guide-to-agent-harnesses/01-same-llm-four-harnesses.png)

Pi 是极简主义的代表；OpenCode 通过共享服务端（Server）来统一支撑多种客户端；Hermes 会把沉淀下来的 Skills 反向循环回自己的记忆系统；而 OpenClaw 则接入了 30 多个聊天渠道。这还仅仅只是冰山一角。

为了把这些差异讲透，我钻进了它们的源码里，并用 **30 多张原创图解**从零拆解了这些 Harness 的底层工作机制。作为对照起点，我们会先看一个教学用的小框架 `TinyAgent`——这是我和合著者为新书 [*An Illustrated Guide to AI Agents*](https://github.com/HandsOnLLM/An-Illustrated-Guide-To-AI-Agents) 从零写出来的。

由于这几个开源项目迭代得非常快，我专门把分析锚定在特定的版本快照上。这样不仅方便你对照源码查证，一年后我再回头更新这份指南也会轻松很多。

![TinyAgent、pi、OpenCode、Hermes 和 OpenClaw 五个项目在语言、代码规模、首轮 Token 占用及核心定位上的版本快照对比](/images/visual-guide-to-agent-harnesses/02-pinned-snapshots-comparison.png)

如果你也想亲自翻一翻对应版本的代码，这里是本文锁定的五个快照地址：

- [TinyAgent `v0.1.1`](https://github.com/HandsOnLLM/An-Illustrated-Guide-To-AI-Agents/tree/2fbd07e593)
- [pi `v1.2.0`](https://github.com/earendil-works/pi/tree/381a2d8eb62b9f7e4c710cf66aa516f8a92cb9bd)
- [OpenCode `v2.0.29`](https://github.com/anomalyco/opencode/tree/34d8ded0c58dd66808c1d60e081e8c66da12a896)
- [Hermes `0e427d7`](https://github.com/NousResearch/hermes-agent/tree/0e427d788d253630d38a3a51cd76849e73cd6925)
- [OpenClaw `v2026.10.3`](https://github.com/openclaw/openclaw/tree/a05ccb5b279d513b3248955fb79265d2dbd55c70)

## 目录

1. 什么是 Agent Harness？
2. TinyAgent：600 行代码的极简基线
3. Pi：极简且可扩展的终端 Harness
4. OpenCode：把循环从终端解耦
5. Hermes：迈向“个人助手层”
6. OpenClaw：全天候多渠道个人智能体
7. 横向对比：五套 Harness 怎么选
8. 完整架构图谱（Complete Anatomy）
9. 结语

---

## 什么是 Agent Harness？

聊 Agent Harness 之前，我们先回到最原点。

单靠自己，LLM 本质上只是一台“文本输入 → 文本输出”的机器：它读入 token，再生成 token。为了让它不再只是聊天，我们给 LLM（通常是具备推理能力的模型）补上**记忆（Memory）**和**工具（Tools）**等外围能力，让它能真正和外部环境交互。

![Agent 的概念拆解：连接用户与外部环境的推理内核与增强模块](/images/visual-guide-to-agent-harnesses/03-agent-user-environment.png)

LLM 负责推理，而这些外围增强把它和 token 之外的真实世界连了起来。这样一来，整个系统天然切分成了两块拼图：

- **模型权重（Model Weights）**：LLM 本体。
- **智能体运行时（Agent Harness）**：包在 LLM 外面、把模型吐出的 token 真正转化为动作的那套软件系统。

这条边界画得很有意思，也把“LLM”和“Harness”的区别交代得一清二楚：

![Agent Harness 的边界定义：围绕可插拔推理 LLM 的整套外围软件系统](/images/visual-guide-to-agent-harnesses/04-agent-harness-boundary.png)

模型本身是**无状态（stateless）**的——也就是说，它既不会自己改变权重，也不会主动记住过去发生过什么。而 **Agent Harness** 承接了模型之外的一切工作：拼装 Prompt、执行工具调用、持久化会话记录、实施安全护栏（Guardrails）等等。

两者合在一起，才构成了我们所说的 **Agent（智能体）**。

不同 Agent 之间的表现可以天差地别。选一个小尺寸模型，效果自然不如前沿大模型；但反过来看，Harness 对最终输出的影响往往不亚于模型本身，甚至更决定上限。

有的 Harness 极其精简，有的塞进了海量工具；有的护栏较少，有的则连着几十种外部渠道。一旦切开代码往里看，几个框架之间最直观的差异就是体积和规模：

![核心 Harness 代码行数与完整仓库代码行数的等比例面积对比](/images/visual-guide-to-agent-harnesses/05-codebase-size-comparison.png)

最左边是 TinyAgent——一个纯粹为了教学而生的框架，目的是向你演示“亲手从零搭一个 Harness 到底意味着什么”。它之所以小，很大程度上也是因为得塞进纸质书的篇幅里。

而真正面向生产的框架就要大得多，因为它们必须处理护栏拦截、跨会话状态保持、复杂的记忆机制等实际问题。Pi 和 OpenCode 的核心代码量级比较接近，而 OpenClaw 则称得上庞然大物。这里我特意区分了“核心应用代码”和“插件/扩展代码”——把所有插件全算进来对核心对比并不太公平，但这个对比能直观反映出扩展生态会给框架带来多大的体量。

虽然这四款框架本质上都是编程智能体（Coding Agent），但 Hermes 和 OpenClaw 比前两个更偏重**个人助手（Personal Assistant）**场景。要把个人助手做好绝非易事，这也直接推高了它们的代码体量：

![四大开源项目在“编程 Harness 层”与“个人助手层”上的能力分布对比](/images/visual-guide-to-agent-harnesses/06-coding-vs-personal-assistant-layer.png)

可以看到，四套 Harness 共享同一套**“编程（Coding）”内核**——能够读文件、改文件、执行命令。而 Hermes 和 OpenClaw 在此之上又叠了一层**“个人助手（Personal Assistant）”层**，用来支持聊天工具接入（比如 Slack）、个人长期记忆、定时唤醒等功能。

代码复杂度逐级递增的梯度，正好方便我们从最小（TinyAgent）一路拆解到最复杂（OpenClaw）。下面，我们就从最小的基线开始，看看把一个 LLM 变成 Agent 的核心组件究竟长什么样。

---

## TinyAgent：600 行代码的极简基线

在 [*An Illustrated Guide to AI Agents*](https://github.com/HandsOnLLM/An-Illustrated-Guide-To-AI-Agents) 这本书里（所有代码均已开源），我们用 Python 从零实现了一个 `TinyAgent`，作为套在本地 Gemma 4 模型外面的 Harness。和后面四款生产框架不同，它纯属教学用途，不用于生产环境。整个代码库只有大约 600 行，专门用来展示主循环的骨架，覆盖了推理、记忆、工具、规划、子智能体等核心概念。

![TinyAgent 架构概览：对应书中六个章节的 Python 模块组成 600 行代码基线](/images/visual-guide-to-agent-harnesses/07-tinyagent-overview.png)

它由几个对应书中不同章节的小模块拼起来，比如 `LLM()`、`Memory()`、`Tools()` 等。合在一起，就是我们能想到的最极简的 Agent——没有服务端、没有聊天连接器，也没有任何花哨的附加功能。

在这套小巧的代码里，最核心的循环叫 **ReAct**（Reason and Act，[论文 arXiv:2210.03629](https://arxiv.org/abs/2210.03629)）。虽然这听起来像是个“老”技术（2022 年提出），但它依然是本文讨论的所有生产级框架底层共同使用的循环。模型不再试图一次回答完所有问题，而是在“推理—行动—观察”的循环里一步步推进。

![ReAct 循环机制：在推理轨迹、工具 Action、环境交互与 Observation 之间不断迭代](/images/visual-guide-to-agent-harnesses/08-react-cycle.png)

在每一轮循环中，模型先思考下一步该干什么，然后执行对应的动作，最后观察动作带来的结果。这个过程会一直重复，直到模型认为已经收集够了信息，可以给出最终回答。现代推理大模型本身就是按这套模式训练出来的，它们会用特定的 token 来标记什么时候推理、什么时候调工具、什么时候结束。

我们把这几个步骤映射到 `TinyAgent` 的运行时循环里来看。每走一步，它都会依次做三件事：

- **推理（Reason）**：模型思考下一步最优的操作。
- **调用工具（Call a tool）**：输出工具调用请求，由 Harness 负责实际执行。
- **观察（Observe）**：把工具执行的结果追加写回记忆中。

![将 ReAct 映射为 TinyAgent 的五阶段运行时循环及对应数据结构](/images/visual-guide-to-agent-harnesses/09-tinyagent-runtime-loop.png)

`TinyAgent` 的这段核心循环实际上不到 [20 行 Python 代码](https://github.com/HandsOnLLM/An-Illustrated-Guide-To-AI-Agents/blob/2fbd07e593/src/illustrated_agents/agent.py#L46-L80)：

```python
def _step(self) -> str | None:
    response = self.llm.generate(
        self.memory.get_messages(), tools=self.tools.schemas
    )
    self.memory.add(
        "assistant", response.content, tool_call=response.tool_call
    )
    if self.tools.is_done(response):
        return response.content

    result = self.tools.execute(response)
    role, observation = self.tools.observation(result)
    self.memory.add(role, observation)
    return None
```

就这么几行，已经足够跑起一个能干活的教学版 Agent 了。

---

## Pi：极简且可扩展的终端 Harness

[Pi](https://github.com/earendil-works/pi) 的设计信条写得很直白：

> *“Pi 是一个极简、可扩展的 Agent Harness，你可以按自己的方式改造它。”*

它是我们对比清单里第一款真正意义上的生产级 Harness，代码量刚过 10 万行。它直接跑在终端里，不需要起服务端，默认只带四个内置工具：`read`、`write`、`edit` 和 `bash`。

![Pi 概览：带有四个默认工具、JSONL 会话树和运行中引导能力的极简终端编程 Harness](/images/visual-guide-to-agent-harnesses/10-pi-overview.png)

和 `TinyAgent` 相比，Pi 补齐了上下文压缩、更精细的工具设计、运行过程中的实时干预（Steering）等生产能力。

### 上下文压缩（Compaction）与会话树

编程会话只要稍微复杂一点，随着 Agent 翻看代码库、检索资料、自己写代码，上下文窗口迟早会被塞满。Pi 的做法不是直接丢弃旧对话，而是做**上下文压缩（Compaction）**——通过整理历史对话来腾出窗口空间。在 Pi 里，当上下文累计到 184k token 时，就会触发历史压缩。

压缩时，较早的对话轮次会被送进 LLM 生成一段摘要；与此同时，最近的 20k token 会原封不动保留下来，确保模型对当前手头正在改什么保持精确记忆。

![上下文压缩机制：将较早的第 1–38 轮对话交由 LLM 摘要，同时原样保留最近 20k token（第 39–40 轮）](/images/visual-guide-to-agent-harnesses/11-pi-compaction.png)

就算我们强行给 `TinyAgent` 加上压缩逻辑，它还有一个硬伤：根本不保存对话记录。终端一关，整段上下文灰飞烟灭。而 Pi 会把每一轮对话按行追加写入 **JSONL** 文件，并通过 `id` 和 `parent` 指针把它们串成一棵树：

![对比 TinyAgent 内存中的 Python 消息列表与 Pi 基于追加写 session.jsonl 的树状分支结构](/images/visual-guide-to-agent-harnesses/12-pi-jsonl-session-tree.png)

这套结构带来了一个巨大的好处：你可以随时退回到对话早期的某个节点，另起一条新分支继续试探——用起来就像在对话历史里做 `git branch`。

### 工具设计（Tools）与日志截断

工具大概是一个 Agent 里最核心的部件，尤其围绕文件的读取、修改和创建。在 `TinyAgent` 里，我们只给了它整文件写入的工具。哪怕你只想改一行代码，模型也不得不把整个文件重写一遍。相比之下，Pi 提供了一个 `edit` 工具，支持精准定位并替换特定几行，大幅削减了模型输出的内容量。

![对比 TinyAgent 重写 600 行整文件与 Pi 精准修改 1 行代码的外科手术式编辑](/images/visual-guide-to-agent-harnesses/13-pi-surgical-edit.png)

Pi 对命令输出的日志处理也很讲究。比如跑一次 `pytest`，终端可能会吐出几万行日志（例如 `pytest.log`）。在 Pi 中，完整输出会被落盘保存在本地，而塞回给模型上下文的只有**最后 2,000 行以及完整日志的文件路径**。

由于测试报错信息通常就集中在日志末尾，模型一眼就能看到哪里挂了；如果真需要往前翻上下文，它再用 Agentic RAG 的方式去检索 `pytest.log` 就行。

![Pi 将 15,000 行 pytest 完整输出落盘保存，仅把最后 2,000 行及文件路径放回 Prompt](/images/visual-guide-to-agent-harnesses/14-pi-log-truncation.png)

因此，不管是暴露给模型显式调用的工具（比如 `edit`），还是 Harness 在底层默默帮你处理的机制（比如日志截断与落盘），都是决定 Harness 效果的关键环节。

### 运行中引导（Steering）与后续队列

Pi 还有一个很有意思的设计：**在 Agent 跑着的时候就能实时“掰方向”（Steering）**。

这意味着模型正在执行任务的过程中，你可以直接发一条新指令过去，它不会打断重来，而是会顺着当前状态继续调整。它的实现方式是：Harness 先把相互独立的工具调用并发执行完，就在把工具返回结果喂回 LLM 之前，把用户的新消息插进去。这样模型下一轮看工具输出时，就能顺便看到用户刚才补充的新要求。

![Pi 并发执行工具调用后在下一轮模型调用前注入 steer 消息，以及回合结束后的 followUp 队列](/images/visual-guide-to-agent-harnesses/15-pi-steering-followup.png)

本质上，Pi 把这类插入消息分成了两种：

- **Steer 消息**：立刻介入，在当前轮工具执行完后马上注入，用来重定向下一次 LLM 调用。
- **Follow-up 消息**：排队等待，直到当前任务彻底跑完、Agent 准备停下来时再接手继续执行。

在 Pi 的循环引擎源码（[`agent-loop.ts#L294-L308`](https://github.com/earendil-works/pi/blob/381a2d8eb62b9f7e4c710cf66aa516f8a92cb9bd/packages/agent/src/agent-loop.ts#L294-L308)）里，这套区分写得非常干净，只用了短短十几行：

```typescript
while (hasMoreToolCalls || pendingMessages.length > 0) {
  // ... run turn and execute tools ...
  explicitContinuation = decision?.action === "continue";
  pendingMessages = (await config.getSteeringMessages?.()) || [];
  if (hasMoreToolCalls || pendingMessages.length > 0) {
    explicitContinuation = false;
  }
}

// Agent would stop here. Check for follow-up messages.
const followUp = (await config.getFollowUpMessages?.()) || [];
if (followUp.length > 0) {
  explicitContinuation = false;
  pendingMessages = followUp;
  continue;
}
```

`getSteeringMessages()` 跑在活跃的内层循环里，而 `getFollowUpMessages()` 则等到 Agent 本该停下时才触发。后面介绍的所有生产级框架，基本上都继承了这套压缩、局部编辑与输出截断的基线设计。接下来我们看看 **OpenCode** 是如何把这个循环从终端里彻底剥离出来的。

---

## OpenCode：把循环从终端解耦

**[OpenCode](https://github.com/anomalyco/opencode)** 的代码量级和 Pi 差不多，但它在 Agent 前面架了一层 HTTP Server，让终端、桌面端、Web 端等不同客户端可以共享同一个 SQLite 会话。

![OpenCode 概览：采用客户端-服务端架构、共享 HTTP Server、SQLite 会话库与 Plan/Build 规则切换](/images/visual-guide-to-agent-harnesses/16-opencode-overview.png)

与 Pi 相比，OpenCode 引入了共享服务端、用于追踪会话的 SQLite 数据库、独特的 Code Mode 以及只读子智能体等能力。

### 共享服务端与 SQLite 持久化

在 Pi 里，所有逻辑都在当前终端进程里跑，终端一关，循环也就停了。OpenCode 则通过把每一步轨迹都写进数据库（如 `opencode.db`）实现了彻底解耦——哪怕你中途关掉了命令行终端，打开 Web 客户端依然能接着刚才的进度继续跑。

![OpenCode 在每个无状态步骤中从 SQLite 重载会话并追加新事件，使 CLI 关闭后 Web 端可无缝续跑](/images/visual-guide-to-agent-harnesses/17-opencode-sqlite-server.png)

每次推进任务时，服务端都会从数据库读取最新会话历史，驱动模型走完一步推理，再把新产生的结果落库供下一步读取。至于下一步请求是从哪个端发过来的，服务端并不关心。

### Code Mode（代码模式）

面对复杂场景时，Agent 往往需要按特定顺序连续调用多个工具。在传统 Harness 里，模型只能一轮调一个工具，等拿到输出再决定下一轮调谁，来回 ping-pong 既慢又费 token。

OpenCode 在这方面走了一条很聪明的路，叫做 **Code Mode（代码模式）**。简单说，就是让 LLM 直接写一段简短的脚本把多个工具调用串起来。不用再走“一轮一调”，而是一次性把整条调用链跑完，最后只看最终输出结果。

![对比标准的三轮 JSON 工具调用往返与 OpenCode 单次执行的 Code Mode 脚本](/images/visual-guide-to-agent-harnesses/18-opencode-code-mode.png)

Code Mode 其实是学术界所说的 **[CodeAct](https://arxiv.org/abs/2402.01030)** 方法论的一个典型落地。CodeAct 的核心思想，就是让模型用可执行代码（例如 Python）来编排一连串工具调用。随着模型代码能力越来越强，把编排权交回给模型自己写的脚本，它不仅能串联现有工具，甚至能现场拼出新工具。

### Plan 与 Build 模式切换

翻看 OpenCode 源码时，它实现“规划模式”的手法让我很意外。原本我以为里面会有一套专门的、很复杂的 Planning 子系统，结果发现它在 **Build 模式** 和 **Plan 模式** 之间切换的方式简单得惊人。

整套 Agent 主循环完全没变，依然是前面见过的 ReAct 循环。唯一的变化在于：当你切到 **Plan 模式** 时，Harness 会在权限规则里把 `edit` 工具锁死——**只允许编辑 `plan.md`，其余文件一律禁止修改**。靠这一条硬约束，模型自然就被引导到“只做规划、不动业务代码”的状态里；反正它也改不了别的文件！

切回 **Build 模式** 后，解除这条限制，`edit` 工具就又能正常修改项目文件了。

![OpenCode 仅通过切换同一条 Agent 循环上的文件编辑权限规则，实现 Build 与 Plan 模式切换](/images/visual-guide-to-agent-harnesses/19-opencode-plan-build-mode.png)

这种“四两拨千斤”的小技巧，很能代表现在 Agent 工程演进的方向：当底层 LLM 本身越来越聪明时，外围就没必要硬造那么多复杂的控制状态机了。

### 子智能体（Subagents）

前面提到的上下文压缩虽然能缓解长对话爆窗问题，但它并不是万能的。比如你让 Agent 去一个陌生仓库里找某个特定函数，它可能翻来覆去读了几十个文件、烧掉上万 token 才找到位置。事后再靠压缩把这段搜索历史糊成摘要，本身就很浪费。

OpenCode 用了一个更高效的压缩姿势：**派子智能体（Subagent）去干脏活**。

每当模型需要执行大量只读探索类操作（`read`、`grep`、`glob`）时，它就拉起一个隔离的只读子智能体去跑。子智能体哪怕把自己的上下文窗口撑爆，最后也只向主 Agent 返回一份几百 token 的精炼摘要：

![OpenCode 派发隔离的只读子智能体，内部消化 25 个文件约 40k token 后仅向主 Agent 返回约 200 token 的摘要](/images/visual-guide-to-agent-harnesses/20-opencode-subagent.png)

这就相当于把一段庞大的搜索过程直接折算成了一条短摘要，子智能体自己产生的中间搜索噪声则随着它的生命周期结束直接销毁，根本不会污染主 Agent 的上下文。

---

## Hermes：迈向“个人助手层”

到了 **Hermes**，代码体量明显上了一个台阶，最核心的原因只有一个：它在编程内核之上加了一层**个人助手（Personal Assistant）层**。因此它接入了 Slack、WhatsApp 等聊天软件，内置了 50 多个工具和近 60 个技能（Skills），还有专门的审批模型与多种沙盒后端。

![Hermes Agent 概览：在编程内核之上叠加多渠道网关、58 个自学习技能、审批 LLM 与 7 种后端](/images/visual-guide-to-agent-harnesses/21-hermes-overview.png)

与纯编程 Harness 相比，Hermes 的核心增量在于多聊天渠道网关、可自我进化的技能库、内部审批裁判（Approval Judge）和并行执行器，以及可插拔的沙盒后端。

### 自我更新的个人记忆

纯编程 Harness 和个人助手对“记忆”的要求是不一样的。写代码时，一份由开发者手动维护的 `AGENTS.md` 通常就够用了；但作为个人助手，Agent 必须能主动记住你是谁、你习惯什么工作流。

Hermes 用一套非常清晰的 Markdown 文件分工来解决这个问题：它维护 `MEMORY.md` 和 `USER.md` 两个文件，并且允许 Agent 自己往里写内容、持续更新对你的认知。

![对比 Pi 和 OpenCode 中由人维护的项目记忆，与 Hermes 中由 Agent 自我编辑的个人记忆体系](/images/visual-guide-to-agent-harnesses/22-hermes-memory.png)

这两个文件各自承担不同维度的持久化信息：

- **`MEMORY.md`**：记录环境事实、项目结构、工具怪癖，以及 Agent 自己踩坑总结出来的技术经验。
- **`USER.md`**：记录关于用户本人的事实，比如你的角色身份、沟通风格、工作习惯和偏好（例如“跑测试永远用 pytest”）。

把技术环境（`MEMORY.md`）和用户画像（`USER.md`）拆开，让模型能非常干净地区分“这个项目怎么配”和“这个老板怎么处”。

### Skills 渐进加载

Hermes 内置了 50 多个开箱即用的 Skills，覆盖面非常广：

- **效率工具**：`obsidian`、`notion`、`google-workspace` 等；
- **软件工程**：`github-pr-workflow`、`test-driven-development`、`docker-management` 等；
- **安全运维**：`1password`、`oss-forensics` 等；
- **外部智能体调度**：`claude-code`、`codex` 等。

用户不需要自己东拼西凑装一堆插件，拿来就能干各种杂活。

不过，如果一上来就把 50 多个技能的完整说明全塞进系统提示词，首轮上下文直接就炸了。按照 Skills 的标准做法，Hermes 在首轮只加载每个技能极简的 YAML 元数据头（名称和一句话描述）；只有当模型确定要用某个技能时，才调用 `skill_view("...")` 把完整的指令读进上下文。

![Hermes 首轮仅加载每个技能 30 token 的 YAML 索引，仅在真正调用时才按需拉取约 1,200 token 的完整指令](/images/visual-guide-to-agent-harnesses/23-hermes-skills-loading.png)

### 技能自学习（Skill Learning）

前面提到，Hermes 比其他框架更强调从交互过程中学习。除了更新 `MEMORY.md` 和 `USER.md`，如果 Agent 在一次任务里摸索出了一套可复用的操作套路怎么办？全塞进 `MEMORY.md` 只会让记忆文件变得又臭又长。

Hermes 的做法很干脆：**自己写成一个新的 Skill！**

每当会话结束时，如果本轮工具调用次数超过 10 次，后台就会唤醒一个**复盘智能体（Review Agent）**，由它判断是否应该把这次经历沉淀为一个新技能，或者更新已有技能：

![Hermes 立刻向用户返回最终答案，同时后台复盘 Agent 将超过 10 次的工具调用轨迹提炼为可复用的 SKILL.md](/images/visual-guide-to-agent-harnesses/24-hermes-skill-learning.png)

Review Agent 会通读刚才那段冗长的工具调用轨迹，思考能不能把它提炼成一个固定套路——比如原本摸索了十来步的事，下次靠一份指南 3 步就能搞定。把这个模式固化进 `SKILL.md`，以后再遇到同类任务就会快得多。

这种思路很有意思，相当于把 *[Voyager](https://arxiv.org/abs/2305.16291)*（不断生长的技能库）和 *[Reflexion](https://arxiv.org/abs/2303.11366)*（对自身行为进行反思）两篇经典论文的思想揉进了日常工程里。

### 并行子智能体

和 OpenCode 一样，Hermes 也会派子智能体分担工作。但更进一步的是，Hermes 可以**并行**拉起多个深度为 1 的 Worker 子智能体，让它们分别盯着不同的文件或目录干活，最后再把各自吐出的摘要汇总回主 Agent：

![Hermes 主 Agent 将 auth.py、jwt.py 和 tests/ 同时委派给并行子智能体处理并汇总摘要](/images/visual-guide-to-agent-harnesses/25-hermes-parallel-subagents.png)

Hermes 已经把“个人助手层”做得很扎实了，但如果你还想要更极致的常驻能力、更复杂的记忆生命周期和全平台接入，那就得看看最庞大的那个选手——**OpenClaw**。

---

## OpenClaw：全天候多渠道个人智能体

**OpenClaw** 是目前最出名的 Agent Harness 之一，也是本文对比里体量最大的一个框架。它之所以这么重，很大程度上是因为它支持超过 30 种聊天渠道、60 多个工具和一整套面向“7×24 小时永远在线”的后端基础设施。

![OpenClaw 概览：7×24 常驻网关、30 余个聊天渠道、30 分钟心跳唤醒、Memory Flush 与夜间“做梦”机制](/images/visual-guide-to-agent-harnesses/26-openclaw-overview.png)

前面几个框架能做的事，OpenClaw 基本都能做；但除此之外，它还多出了几项非常有辨识度的机制。

### 多渠道网关与会话隔离

Hermes 已经有了连接聊天应用的网关，而 OpenClaw 把它做成了支持 30 多个渠道的多路网关，并且非常注重一件事：**把私人私聊和团队群聊彻底隔开，立起一道隐私边界**。

![OpenClaw 将所有个人私聊路由至共享 MEMORY.md 的主会话，同时把团队群聊隔离在独立的群会话中](/images/visual-guide-to-agent-harnesses/27-openclaw-gateway-isolation.png)

OpenClaw 把会话切成了两类：**主会话（Main Session）**和**群会话（Group Session）**。你自己在 WhatsApp、Telegram、Slack 上发给它的所有私信都汇聚到主会话里，共享完整的 `MEMORY.md`；而拉进工作群的群聊则运行在各自隔离的群会话中，防止你的个人隐私记忆顺着群聊回复漏出去。

### 心跳机制（Heartbeat）

OpenClaw 带火的另一个标志性概念叫 **心跳（Heartbeat）**。它本质上是一个每 30 分钟触发一次的定时器：到点就把 Agent 唤醒，让它自己去检查一遍有没有新消息、有没有需要主动跟进的事。

如果看了一圈发现没事可做，Agent 就悄悄输出 `NO_REPLY` 继续睡大觉，绝不打扰用户；如果正好撞见一封重要邮件，它就能通过某个聊天渠道主动提醒你。每 30 分钟该盯什么，全都写在 `HEARTBEAT.md` 里。

![OpenClaw 时间轴对比：早上 8 点定时 Cron 摘要任务、8:30/9:00 静默 NO_REPLY 心跳，以及 9:30 发现重要邮件后主动告警](/images/visual-guide-to-agent-harnesses/28-openclaw-heartbeat.png)

看上面这张时间轴就明白了：早上 8:00 有一个 Cron 定时任务，固定发一份晨间邮件摘要；到了 8:30 和 9:00，心跳唤醒检查 `HEARTBEAT.md` 里的规则，发现无事发生，静默跳过；9:30 再次心跳时发现有一封关键邮件刚进来，Agent 立刻在聊天窗口通知用户。

### 记忆落盘、混合检索与夜间“做梦”（Scheduled Dreaming）

OpenClaw 的定位是“永远在线”，一个会话往往要连续跑上好几天甚至好几周。如果全靠常规的上下文压缩（Compaction），久而久之很多重要细节还是会被摘要洗掉。

为了防止失忆，OpenClaw 会在每次真正执行压缩之前，先悄悄插一轮 **Memory Flush（记忆冲刷）**——说白了，就是在上下文被截断前，先让模型把值得记的事写成按天归档的 Markdown 笔记落到磁盘上：

![OpenClaw 在触发压缩之前插入一轮静默的 memory-flush 回合，先将每日 Markdown 笔记落盘](/images/visual-guide-to-agent-harnesses/29-openclaw-memory-flush.png)

文件落盘多了之后怎么查？OpenClaw 用了一套结合经典检索与向量检索的 **Agentic RAG 混合搜索**：

![OpenClaw 查询时混合检索链路：0.7 稠密向量得分与 0.3 BM25 关键词得分融合，再经过 30 天时间衰减与 MMR 重排](/images/visual-guide-to-agent-harnesses/30-openclaw-hybrid-rag.png)

具体来说，它把 70% 权重的稠密向量（Embeddings）得分和 30% 权重的 BM25 关键词得分融合在一起，接着套上一条 **30 天时间衰减曲线（Recency Decay）** 来降低陈旧日记的权重，最后再用 **MMR（Maximal Marginal Relevance，最大边际相关性）** 去重并重排结果，只把最相关的信息喂给模型。

但这还没完！

按天记的流水账放个几周，照样会堆积大量噪声。为了解决这个问题，OpenClaw 还设计了一套非常巧妙的后台流程，叫做 **Scheduled Dreaming（定时“做梦”）**：

![OpenClaw 夜间定时“做梦”机制：依次执行浅睡、深睡和 REM 三个阶段，把每日流水笔记提炼进长期记忆 MEMORY.md](/images/visual-guide-to-agent-harnesses/31-openclaw-scheduled-dreaming.png)

每天夜里，Agent 会像人类睡觉一样经历三个“睡眠阶段”：**浅睡（Light）**、**深睡（Deep）**和 **REM（快速眼动期）**。它先对白天的每日日志打分筛选（Light），再深入检索并提炼关键事实（Deep），最后把真正经得起时间检验的长期记忆沉淀进 `MEMORY.md`（REM）。

我很喜欢这种模仿人类认知机制的设计：反正用户半夜也在睡觉，不如让 Agent 趁夜里把白天发生的事复盘整理一遍。

---

## 横向对比：五套 Harness 怎么选

文章最后，我们把这五套 Harness 拉到同一张桌子上横向对比一下，先看**首轮上下文占用（System Prompt）**。

哪怕你一个字都还没输入，每个 Harness 一上来就已经往上下文窗口里塞了一堆系统指令、工作区文件和工具 Schema：

![五套项目在第 1 轮对话开始时的真实等比例 Token 占用对比，拆分为提示词/文件与工具 Schema 两部分](/images/visual-guide-to-agent-harnesses/32-compare-turn1-tokens.png)

Hermes 和 OpenClaw 在这组图里特别有意思：它们首轮烧掉的启动 token 总量几乎一模一样，但构成完全不同——Hermes 把大头花在了 21 个默认工具的 Schema 定义上；而 OpenClaw 默认只暴露 7 个核心工具，把大量 token 留给了 `SOUL.md`、`MEMORY.md` 等工作区设定文件。

接下来，当对话不断拉长、逼近 200k 上下文窗口时，各家触发压缩（Compaction）的阈值策略也不太一样：

![TinyAgent、pi、OpenCode、Hermes 和 OpenClaw 在 200k 上下文窗口下的压缩触发阈值对比](/images/visual-guide-to-agent-harnesses/33-compare-compaction-thresholds.png)

可以看到，Hermes 的压缩介入得比其他几家都要早得多；而 OpenClaw 除了压缩之外，还会同步把大量上下文转存到每日日志里备查。

再来看看五套系统在**会话存储、持久化文件和跨会话召回**上的完整对比：

![TinyAgent、pi、OpenCode、Hermes 和 OpenClaw 在会话存储、持久文件与跨会话召回机制上的对比](/images/visual-guide-to-agent-harnesses/34-compare-memory-storage.png)

这张图能非常直观地看出随着 Harness 变复杂，记忆架构是如何一步步演化的：比如 OpenCode 用关系型数据库追踪多端会话状态，而 OpenClaw 选择了按天切分的 Markdown 文件外加混合检索与夜间做梦。

不同 Harness 的脾气秉性差异居然这么大！到底该选哪一个，其实并不存在标准答案，完全取决于你的业务场景最看重什么。下面这张总表整理了五套方案各自的适用场景和核心权衡：

![五款开源 Agent Harness 的最佳适用场景与核心权衡汇总表](/images/visual-guide-to-agent-harnesses/35-compare-summary-table.png)

---

## 完整架构图谱（Complete Anatomy）

Jay 和我在写书时花了很多心思，想提炼出一个贯穿全书的“什么是 Agent”的统一心智模型。如果把今天对比过的所有 Harness 特性，全部贴回到书里的框架图谱上，就能拼出一张非常完整的 Agent Harness 全景解剖图：

![Agent Harness 完整解剖图：将交互接口（Ch 10）、多智能体（Ch 8）、记忆（Ch 4）、工具（Ch 5）和规划（Ch 6）映射回全书知识框架](/images/visual-guide-to-agent-harnesses/36-complete-anatomy.png)

LLM 始终处于整个 Harness 的正中心，但 Harness 并不去修改模型权重本身；真正把一个出色的聊天机器人变成“能与真实世界交互的智能体”的，恰恰是包在它外面的这一整套软件工程。

回头看看过去一两年 AI 领域的变化，确实很美妙：

> **“从文字走向行动，从大语言模型走向智能体。”**
> *(From words to actions and from LLMs to agents.)*

---

## 结语

到这里，这趟开源 Agent Harness 的图解之旅就告一段落了。

希望把这几套框架放在一起做对照，能帮你建立起一张清晰的选型地图——无论是直接挑一个现成的 Harness 拿来用，还是参考它们的取舍自己从零设计一套。如果你想带着完整代码和上百张图解从零搭建这些底层模块，欢迎关注我们的新书 *[An Illustrated Guide to AI Agents](https://github.com/HandsOnLLM/An-Illustrated-Guide-To-AI-Agents)*。

![《An Illustrated Guide to AI Agents》书籍封面](/images/visual-guide-to-agent-harnesses/37-book-cover.webp)

- 书籍官网：[ai-agents-book.com](https://ai-agents-book.com/)
- 购买链接：[Amazon](https://www.amazon.com/Illustrated-Guide-AI-Agents-Concepts/dp/B0GTYL2QSJ)
- 全部配套源码：[GitHub](https://github.com/HandsOnLLM/An-Illustrated-Guide-To-AI-Agents)
