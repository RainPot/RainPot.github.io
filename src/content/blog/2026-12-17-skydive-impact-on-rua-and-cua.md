---
title: "Skydive 之后，RUA 领域为什么震动这么大：从 CUA 到 Robot-Use Agents 的范式迁移、物理鸿沟与三条路线对决"
description: "梳理 2026 年下半年兴起的 Robot-Use Agents（RUA）脉络，对照前两篇对 OpenAI Skydive 及其开源复刻的拆解，结合 Phillip Isola、FastRUA、RUABench、StreamRUA、Cléo、Physical Intelligence π₁ 以及 Hacker News 社区的近期讨论，讲清 RUA 是什么、它与 CUA 的五层同构和四道物理鸿沟，以及 Skydive 为什么在 48 小时内就改写了 RUA 的技术辩论。"
date: "2026-12-17"
tags: ["GUI Agent", "Computer Use", "RUA", "Skydive", "具身智能", "VLA", "流式推理", "Mobile QA"]
draft: false
featured: true
readingTime: 19
---

2026 年 12 月中旬的 72 小时，可能是过去两年数字智能体（Computer-Use Agent，CUA）和物理机器人（Robot-Use Agent，RUA）交汇最密集的一周：

- **12 月 14 日**，OpenAI 放出 [Skydive](https://openai.com/index/meet-skydive/)：同一颗 GPT-6.1 Terra，放弃回合制截图，换成 WebRTC 实时视频流 + 极简文本行 DSL + 增量 KV-Cache，单步响应直接提速 **17×～26×**，把桌面操作拉进 200–300 ms 区间；
- **12 月 15 日**，清华、北大、腾讯 Robotics X、上交等 22 家机构发布 [RUABench（arXiv:2612.25287）](https://arxiv.org/abs/2612.25287)，第一次把物理仿真时间强绑定到真实墙钟延迟，结果把同步回合制 RUA 的遮羞布一把扯掉：GPT-6.2 Astra 在线实时模式下得分暴跌 **65.8%**，成功率从 9.77% 砸到 1.46%；
- **12 月 16 日**，两件针锋相对的事同日发生：一边是上海交大与中关村学院放出 [StreamRUA（arXiv:2612.26902）](https://arxiv.org/abs/2612.26902)，直接把 Skydive/Freefall 式的 SSE 逐行流式指令搬进 3D 机械臂，并精准指出了桌面流式跨界到物理世界时的**「时间尺度反转」**；另一边是 Physical Intelligence 发布重磅的 [π₁](https://www.pi.website/blog/pi1)，用原生动作预训练把物理任务地平线拉到近 **7 分钟**，当场对比吊打了传统的回合制 RUA（GPT-6.2 Astra 32 秒、Claude Fable 5.2 20 秒）。

前两篇已经分别拆完了[原版 Skydive.app 的五层架构](/blog/2026-12-15-skydive-video-stream-gui-agent-architecture/)和[三个开源复刻仓库的一手源码](/blog/2026-12-17-open-source-skydive-alternatives-deep-dive/)。但看完整周社区和论文圈的反应会发现，Skydive 真正让人坐不住的，甚至不只是「电脑点得更快了」——在 Hacker News 主贴的 1400 多条讨论和随后两天的 arXiv 新文里，大量机器人与具身智能从业者盯着 Skydive 说的第一句话几乎都是同一句：**「这东西很快就要拿去控机器人了。」**

要把这波震动看明白，得先把三个问题拆透：RUA 到底是什么、它和 CUA 究竟是什么关系、以及 Skydive 到底改写了 RUA 里的哪一层游戏规则，又有哪些物理墙是它根本撞不开的。

## 目录

- [一、RUA 是什么：让通用大模型当机器人的「提线木偶师」](#一rua-是什么让通用大模型当机器人的提线木偶师)
  - [1.1 概念定型与 2026 下半年的爆发线](#11-概念定型与-2026-下半年的爆发线)
  - [1.2 RUA 的三种主流形态](#12-rua-的三种主流形态)
  - [1.3 为什么之前 RUA 总被当成「慢动作玩具」](#13-为什么之前-rua-总被当成慢动作玩具)
- [二、RUA 与 CUA 的关系：五层架构同构，四道物理鸿沟](#二rua-与-cua-的关系五层架构同构四道物理鸿沟)
  - [2.1 为什么说它们是同一枚硬币的两面](#21-为什么说它们是同一枚硬币的两面)
  - [2.2 照搬桌面方案必撞的四堵物理墙](#22-照搬桌面方案必撞的四堵物理墙)
- [三、Skydive 为什么对 RUA 领域震动这么大](#三skydive-为什么对-rua-领域震动这么大)
  - [3.1 社区评论在争什么：从「练兵场猜想」到「云 API vs 本地模型」](#31-社区评论在争什么从练兵场猜想到云-api-vs-本地模型)
  - [3.2 48 小时内的架构迁移：StreamRUA 如何改造桌面流式 DSL](#32-48-小时内的架构迁移streamrua-如何改造桌面流式-dsl)
  - [3.3 两头夹击：云端全双工流式与端侧 92 ms 原生控制](#33-两头夹击云端全双工流式与端侧-92-ms-原生控制)
- [四、同周摊牌：流式 RUA、Action-Native VLA（π₁）与 Robot-Dev（Cléo）](#四同周摊牌流式-ruaaction-native-vlaπ与-robot-devcléo)
- [五、被高估的欢呼，以及给真机自动化 / Mobile QA 的三点启发](#五被高估的欢呼以及给真机自动化--mobile-qa-的三点启发)
- [六、总结](#六总结)
- [参考链接](#参考链接)

---

## 一、RUA 是什么：让通用大模型当机器人的「提线木偶师」

### 1.1 概念定型与 2026 下半年的爆发线

**RUA（Robot-Use Agent，机器人使用智能体）**这个词真正成为行业共识，起点是 MIT 教授 Phillip Isola 在 2026 年 9 月 7 日写的一篇短文 [《Robot-Use Agents》](https://web.mit.edu/phillipi/www/writing/robot-use-agents.html)。他的定义非常直白：

> 就像大模型可以把计算器、搜索引擎乃至一整台电脑当工具用（Computer-Use Agents，CUA），它同样可以把一台机器人本体当成工具来用——把 Claude 或 GPT 当成机器人身体的「提线木偶师（puppeteer）」。

在 RUA 之前，具身智能（Embodied AI）几乎押注在同一条配方上：采集海量机器人遥操数据，针对特定构型训练端到端的视觉-语言-动作模型（VLA，如 RT-2、π₀、π0.5）或世界动作模型（WAM），模型跑在机载 GPU 上，直接把相机画面映射成关节电机指令。这条路线的上限很高，但部署极重：换一台机械臂、换一个工作台、或者加一个新任务，往往意味着重新采数据和微调。

Isola 提出了一个截然不同的判断：**RUA 短期内带来的最大变化，不是让某一台机器人变得比专用方案更强，而是让智能在存量机器人生态里的扩散速度彻底换挡。** 只要一台联网的机器人把传感器和执行器 API 暴露出来，不需要改硬件、不需要加机载显卡、也不需要针对这台机器从零训策略，云端前沿模型一升级，它就能通过 OTA 直接变聪明。

2026 年 7 月到 12 月，几份关键报告把这条路从猜想推成了现实赛道：

| 时间 | 代表工作 / 事件 | 核心实证与行业信号 |
| --- | --- | --- |
| **2026-07** | Anthropic [《Claude plays robotics》](https://www.anthropic.com/research/claude-plays-robotics) | 系统对比了力矩直控、写代码、监管 VLA、训 RL 四种接口；证明**接口抽象决定能力**，且给机械臂相机加一个可移动光标（cursor）工具，LIBERO 子集成功率直接从 **6% 跳到 32%**。 |
| **2026-07** | Waddle Labs [《Introducing Waddle》](https://www.waddlelabs.ai/research/introducing-waddle) | 把 Code-as-Policy、可跨任务复用的参数化技能库（如 `fold_grasp`）和「调用 VLA 当工具」串成上线系统，20 分钟就能从提示词写出微动开关装配程序。 |
| **2026-09** | Phillip Isola《Robot-Use Agents》；[arXiv:2609.24170](https://arxiv.org/abs/2609.24170) | RUA 正式定名；**GPT-6 Astra 零样本做 RUA，在 RoboDojo-Sim 42 个任务上直接拿到 28.97 分 / 22.48% SR，打败榜单全部 40 个公开策略**（同套脚本下 GPT-5.5 只有 0.88%）。 |
| **2026-10～11** | [RobotWorld](https://arxiv.org/abs/2610.10409)、[PyRUA-Lean](https://arxiv.org/abs/2610.01939)、[JustRUA](https://arxiv.org/abs/2611.16009)、UCSD [ORA / FastRUA](https://fastrua.ai/) | 开源模型和极简 Harness 迅速追近：JustRUA 精简脚本就把 RoboDojo 分数从 29.7 拉到 50.3；ORA 让开源权重模型零样本拿到 LIBERO-Pro 88.0%、RoboDojo 39.9%。 |
| **2026-11** | Fortune 报道 OpenAI 重组独立机器人团队 | 据报道，OpenAI 年初原计划靠 Sora 类视频世界模型做机器人，但 11 月发现 **GPT-6 Astra 这类通用前沿模型可直接驱动机器人**，于是拆分独立团队、将研究员并入通用大模型团队。 |
| **2026-12** | [Cléo](https://cleo.blog/)、[Lento 1.0](https://arxiv.org/abs/2612.18627)、[SPAR](https://arxiv.org/abs/2612.22941)、[Skydive](https://openai.com/index/meet-skydive/)、[RUABench](https://arxiv.org/abs/2612.25287)、[StreamRUA](https://arxiv.org/abs/2612.26902)、[π₁](https://www.pi.website/blog/pi1) | 实时性、物理动态基准、流式架构与 Action-Native VLA 全面摊牌。 |

### 1.2 RUA 的三种主流形态

同样叫 RUA，2026 年底社区里实际跑出了三种很不一样的实现方式：

1. **Code-as-Policy / 白盒 Harness 型**（Waddle、FastRUA、JustRUA、Robocurve）：把机器人封装成 Python 对象，把驱动源码直接开放给编码 Agent（如 Codex、Claude Code）。模型先读源码，再自己写辅助函数、调用 3D 视觉检测和运动学接口，甚至在常驻 Python 内核里维护状态和技能库。
2. **极简完备接口 / 原生 Token 控制型**（Lento 1.0、SPAR）：嫌写 Python 代码太啰嗦、推理太慢，于是把动作与反馈压到最紧。比如 [Lento 1.0（arXiv:2612.18627）](https://arxiv.org/abs/2612.18627) 提出了 **Min ARI（最小完备代理-机器人接口）**——接口太少会有表达偏差，接口太多或自由写代码会让小模型方差爆炸，呈倒 U 型；而 [SPAR（arXiv:2612.22941）](https://arxiv.org/abs/2612.22941) 直接让模型在原生 token 空间输出末端目标位姿，不做外部工具拼装。
3. **分层双车道 / 离线开发型**（VLA-as-Tool、StreamRUA、Cléo）：承认大模型不擅长高频微操，要么在线上把底层动作外包给冻结的 VLA（如 π0.5）或几何控制器，要么干脆像 UC Berkeley & CMU 的 [Cléo（arXiv:2612.07934）](https://arxiv.org/abs/2612.07934) 那样，把 Agent 撤出在线控制环，让它退到离线开发期建仿真、造数据、蒸馏出毫秒级小模型上真机。

### 1.3 为什么之前 RUA 总被当成「慢动作玩具」

在 12 月 14 日 Skydive 出来之前，几乎所有真机从业者对 RUA 都有两盆现成的冷水：

**第一盆冷水是「极度慢」，而且旧基准把这个问题藏起来了。**
Anthropic 演示 Fable 5.2 解拼图魔方，剪掉全部停顿都要跑将近 1 小时；而在 RoboDojo 这类仿真基准里，**仿真器在模型思考期间是暂停冻结的**，只计步数不计真实墙钟时间。UCSD Hao AI Lab 的 [FastRUA（2026-11）](https://fastrua.ai/blog/2026-11-realtime-rua/) 在双臂真机上做了一次很扎心的耗时剖析：

- 早期叠一条毛巾要 **13～37 分钟**，其中 **78% 的时间在等模型**，机械臂只有四分之一的时间在动；
- 模型耗时里 **三分之二是 TTFT（首字延迟）**，因为每个回合输入 80K～195K 上下文（包含多张相机图），输出却只有几十个 token（整段任务输入输出比高达 400:1～700:1）；
- 即使他们把 Harness 做到极致——合并往返、四相机拼单图、每 20 张图裁剪历史、常驻 Python 内核、加上后台动作队列流水线让「模型思考与机械臂运动重叠」，叠毛巾从 18 分钟压到 6 分钟、取杯子提速 3.3×——但依然有一个底线藏不住：**从收到最新相机画面到发出下一条动作，中位闭环延迟还卡在 4.7～6.0 秒**。

FastRUA 的作者打了个极贴切的比方：**机械臂大部分时间虽然在动，但反应像个顶着超高 ping 打游戏的玩家。** 一旦换到需要实时视觉伺服微调的任务（比如把圆环套进立柱），流水线彻底失灵，机械臂 64%～72% 的时间只能停在原地等模型看一眼、想五秒。

紧接着 12 月 15 日发布的 [RUABench](https://arxiv.org/abs/2612.25287) 用 73 个动态操作任务给这盆冷水加上了量化刻度：把物理仿真和真实墙钟 1:1 绑定后，6 个主流前沿模型做 RUA 的子任务平均分全线暴跌 **56.3%～72.9%**。GPT-6.2 Astra 从离线 23.45 跌到实时 8.03，Claude Opus 5.5 从 22.32 跌到 8.49，DeepSeek-V4.1-Flash 在 1× 实时模式下成功率直接归零。

**第二盆冷水是「精细接触操作几乎全军覆没」。**
Robocurve 在 2026 年 11 月 25 日放出了著名的 [《Six Easy Tasks（SET）》](https://robocurve.org/blog/six-easy-tasks/)：拧水瓶盖、把信装进信封、拿钥匙开挂锁、拉开书包拉链放笔记本、掀开保鲜盒卡扣盖、打开自封袋取笔。这 6 个动作普通人 9～20 秒 100% 搞定，人类遥操同一套 YAM 双臂也是 100% 通过；但交给当时最强的 GPT-6.2 Astra（Codex Ultrafast + high reasoning）和 Claude Fable 5.2（Claude Code Fast + high reasoning），每题跑 6 次、每次限时 6 分钟，最终结果是两家**齐刷刷的 0/36**。

---

## 二、RUA 与 CUA 的关系：五层架构同构，四道物理鸿沟

### 2.1 为什么说它们是同一枚硬币的两面

很多人把 CUA 当成办公软件插件，把 RUA 当成机器人控制，以为两边井水不犯河水。但 HN 评论区里有一位工程师（`EForEndeavour`）说得很透彻：**CUA 本质上是数字世界里的「人形机器人」**——既然现存的软件界面都是给人类的眼睛和手设计的，与其为每个 App 单独写适配接口，不如让通用模型直接复用人类视觉和键鼠；RUA 干的是完全对称的事，只是把「屏幕 + 键鼠」换成了「相机 + 机械臂」。

放到工程架构里，两者的五层设计甚至出现了惊人的**双向合流**：

- **光标即视觉伺服**：Anthropic 在《Claude plays robotics》里发现，往腕部相机画面上叠加一个可移动、可查询坐标深度的红色小光标（cursor），能让机械臂操作成功率从 6% 暴涨到 32%；五个月后，我们在 `Skydive.app` 逆向里看到 OpenAI 把 `Composite Cursor`（把鼠标箭头直接画进推给模型的视频帧）当成了压低点击漂移的核心开关。
- **混合动作空间收敛**：过去一年 CUA 的最大共识是放弃「纯像素点击」，走向 **GUI + CLI + MCP 混合控制**（OSWorld 2.0 上 CLI 占了 55% 以上的动作）；RUA 也在走同一条路——放弃让大模型直接吐 83 Hz 关节力矩，改用 **VLM 规划 + 几何运动原语 + 冻结 VLA 技能** 的混合接口。
- **反向跨界已经发生**：就在 Skydive 发布第二天（12 月 15 日），开源项目 [Steelman-Labs/open-skydive](https://github.com/Steelman-Labs/open-skydive) 干脆反过来借用了机器人领域的分层思路——上层用大模型规划，下层直接接了一个 0.8B 参数的 **Dexter-1 VLA** 来执行 macOS 鼠标移动和点击。

![CUA 与 RUA 的五层同构与四道物理鸿沟：左侧为 Skydive 代表的数字桌面 CUA，右侧为 StreamRUA/FastRUA 代表的物理 RUA，中间标出可直接迁移的红利与照搬必翻车的四道物理墙](/images/skydive-rua-cua/01-cua-vs-rua-architecture-bridge.png)

### 2.2 照搬桌面方案必撞的四堵物理墙

架构同构不代表代码和范式可以直接复制粘贴。把前两篇拆解出来的 Skydive / opensky / freefall 经验往 3D 机器人上硬搬，很快会撞上四道桌面世界里不存在、或者轻微得可以忽略的物理墙：

1. **时间尺度反转（Time-Scale Inversion）**
   这是 [StreamRUA（arXiv:2612.26902）](https://arxiv.org/abs/2612.26902) 提炼得最精准的概念。在桌面 CUA 里，模型发一行 `click 520,310` 要 ~0.12–0.2 秒，操作系统执行点击只花几毫秒——**模型是慢环节，执行器几乎是瞬时的**。但到了 3D 机械臂上，这个关系倒过来了：模型走 SSE 吐完 5 行抓取计划只需要 **0.28 秒**，而机械臂执行第 1 行 `reach pregrasp` 就要花 **1.5～3.5 秒**。第 2～5 行指令在队列里一等就是两三秒（比第 1 行的 0.2 ms 派发延迟高出整整四个数量级），等真正提交给控制器时，物理世界早就变了——目标可能滑了几厘米、被碰偏了，或者人类已经喊停改口。
2. **自遮挡导致「像素差看门狗」彻底失效**
   前一篇拆解 opensky 和 freefall 时提到，桌面开源方案非常依赖帧间像素去重（画面没变就不发帧）和点击前 240×108 像素 Patch 二次核帧。但在真机摄像头前，**只要机械臂开始移动，手臂本身就会大面积遮挡视野，每一帧的像素差都在剧烈跳动**；反过来，物体在夹爪指尖里轻微打滑却可能在主视角像素里几乎看不出变化。桌面端靠「动作后加一段像素抑制盲窗」的技巧在物理世界极其危险，必须换成高频本体感受（夹爪开度、力矩、停转检测）叠加 3D 追踪场景表。
3. **物理不可逆性与「承诺-可达性危机」**
   电脑上点错一个按钮，大不了 `Cmd+Z` 或关掉弹窗重来。物理世界没有撤销键。12 月 11 日的论文 [《One More Look and It'll Explode》（arXiv:2612.18240）](https://arxiv.org/abs/2612.18240) 在 MuJoCo 做了精确可达性审计（ERA），发现即便初始视角已经包含足够信息，GPT、Gemini、Claude 在 63 个原本可达的目标里，**单单第一笔动作就把 16～22 个目标永久推入了不可达状态**（哪怕方向对了，用力或行程稍微过头就救不回来）。StreamRUA 在长程实验里也观察到，哪怕很强的 VLM 偶尔也会漏掉下降步骤、直接在半空发一条 `open` 指令——没有确定性的物理高度门控，东西当场摔碎。
4. **2D 像素热区 vs. 3D 毫米级度量与接触力控**
   屏幕上的按钮通常有几十个像素宽，偏两三个像素照样点中；而 Robocurve《Six Easy Tasks》里把钥匙插进锁孔、对准瓶盖螺纹，差 2 毫米就会卡死，而且纯 RGB 图像本身丢失了绝对深度尺度（正如 [Uni-MapX（arXiv:2612.22483）](https://arxiv.org/abs/2612.22483) 强调的：*manipulation is metric*）。没有深度度量和高频接触力反馈，光把视觉帧率提上去，依然解不开精细装配题。

---

## 三、Skydive 为什么对 RUA 领域震动这么大

既然有这么多物理鸿沟，为什么 Skydive 一发布，RUA 圈子还是炸了锅？原因不在 Skydive 明天就能直接拧瓶盖，而在于它用**工程实证拆掉了过去半年压在 RUA 头顶上最大的一块天花板**：**「通用前沿大模型无法跑进亚秒级连续闭环」**。

### 3.1 社区评论在争什么：从「练兵场猜想」到「云 API vs 本地模型」

翻看 12 月 14 日到 17 日 Hacker News 上关于 Skydive 和 GPT-6.3 Astra 的高赞讨论，能清楚看到业界关注点在 48 小时内发生的转向——大家几乎跳过「怎么用它帮我做 PPT」，直接聊到了机器人和具身路线之争：

- **路线转向的实锤感**：多位评论者把 Skydive 和 11 月 OpenAI 重组独立机器人团队的消息连了起来。用户 `hollerith` 提出了一个被广泛点赞的猜测：OpenAI 押注实时 Computer Use，未必是想和苹果微软抢桌面操作系统生意，而是把桌面环境当成**通往 Robotics 的低成本高密度练兵场**。毕竟从 `Skydive.app` 的二进制里也能看到，它的客户端架构已经把本机执行器（`LocalCommandExecutor`）和远端流式执行器（`RemoteInputExecutor`）彻底解耦——只要远端吐出 H.264 视频流并吃紧凑 DSL，目标设备是另一台电脑还是一台机械臂，在协议层并没有本质区别。
- **「200–300 ms 到底够不够控机器人？」**：针对「云端大模型延迟永远做不了机器人」的质疑，工程师 `ollin` 给出了一个非常务实的参照系——**人类远程遥操机器人（如 Tau Robotics）在真实网络里也是顶着 200–300 ms 延迟干活的**；Skydive 已经把云端全双工闭环压到了这个门槛内（再往下，参考云游戏推流，理论工程底线能压到 ~50 ms），对于家务整理、桌面分拣、轻型装配这类非高速碰撞场景，这套延迟已经跨过了可用线。
- **真正刺痛人的新争论：云端常在线 API vs. 端侧本地模型**：用户 `RomanKornev` 抛出了随后引发长串辩论的核心问题——*「昨天发布的 Skydive 几乎已经是那个机器人杀手了，但它如果要真进物理世界，难道要押注机器人永远连着云端按小时计费？光速、断网和隐私怎么办？如果最后还是要压缩成本地模型，那云端大厂的护城河又在哪？」* 对此，另一派观点（`bilbo0s`、`ollin`）指出，大厂短期大概率不会先做廉价本地小模型，而是走「云端超强流式 API + 持续回收真实交互视频/动作数据飞轮」的打法——手机和笔记本电脑已经证明，只要体验够强，市场往往会向常在线妥协，只是物理机器人一旦进家庭和工厂，断网降级和隐私合规会比桌面端棘手得多。

### 3.2 48 小时内的架构迁移：StreamRUA 如何改造桌面流式 DSL

如果说 HN 评论还停留在趋势推演，那 12 月 16 日挂上 arXiv 的 [StreamRUA（arXiv:2612.26902）](https://arxiv.org/abs/2612.26902) 就是学术界对 Skydive 浪潮最快、也最硬核的一次工程落地。

StreamRUA 毫不避讳自己的架构来源：它直接借鉴了 Skydive 开源复刻项目 [Freefall](https://github.com/walidboulanouar/freefall) 的**按换行符切分 SSE 流式指令派发**和 **Six-Clock（六时钟）逐段打点**，底盘复用 FlashRUA 的非特权 RGB-D 感知、本体感受反射和冻结的 π0.5 技能接口。但为了跨过前面说的「时间尺度反转」和物理不可逆鸿沟，它在流式解析器和机器人执行器之间硬生生塞进了一层**提交时逐行 3D 证据契约（Commit-Time Per-Line 3D Evidence Contract）**。

![左：RUABench 6 个前沿 RUA 在 Offline 到 Online-Real-Time 的断崖式掉分数据；右：桌面 CUA 与 3D 机器人的时间尺度反转对比，以及 StreamRUA 靠 B1 静默重绑定、B2 流中抢占、B3 释放门控压低延迟的机理](/images/skydive-rua-cua/02-latency-cliff-and-timescale-inversion.png)

这套改造的三条规则，每一条都精准对应物理世界的痛点：

1. **B1 静默 JIT 重绑定（应对小幅漂移）**：每条缓冲在队列里的文本行指令（如 `reach o3:1 pregrasp`）都绑定着带版本号的 3D 物体引用 `o<id>:<inc>`。在真正交接给执行器的那一刻，运行时拿它和 20 Hz 实时更新的 3D 场景表核对：如果物体漂移在 **3.5–6.0 cm** 以内，直接在本地原地重算目标位姿，**完全不唤醒云端 VLM**。在 20 Hz 连续漂移扰动测试里，这一招把队列因全局快照过期导致的重规划次数从 **22 次直接打到了 0 次**。
2. **B2 纪元撤销与 SSE `aclose()` 流中抢占（应对大偏移与人类改口）**：一旦物体跳变超过 6 cm（版本号递增 `o3:1 → o3:2`）、夹爪本体感受报滑落/空抓、或者人类中途口头改指令，看门狗在 **<50 ms**（一个物理 tick）内撤销当前规划纪元，**直接调用 `aclose()` 掐断还在传输中的 HTTP/SSE 生成流**，清空队列并中断当前运动或 5 步 π0.5 技能块。实测在 20 Hz 实时节奏下，人类中途改口到机器人做出第一下修正动作的延迟，从阻塞式的 **8.09 秒** 狂降到 **0.41 秒**（提速 **19.6×**）。
3. **B3 不可逆释放硬门控（应对空中误松爪）**：执行 `open` 指令前，确定性安全门强行校验末端执行器离支撑面的高度；一旦发现悬空，直接拦截并切换 `hold_grasp` 死死攥住物体，不靠模型自觉。在 LIBERO-PRO Long-10 里，这道硬门控实打实拦下了 **11 次半空误放**。

最终在 80 个 OOD 任务构成的 **LIBERO-PRO** 上，StreamRUA 用同一颗未微调的 DeepSeek-V4.1-Flash 跑出了令人印象深刻的帕累托前沿：

| 方法 | LIBERO-PRO 80 任务 SR | 平均模型调用次数 | 单任务墙钟耗时 | 相对耗时倍率 |
| --- | --- | --- | --- | --- |
| 独立 π0.5（端到端 VLA） | 17.5% (14/80) | — | 28.2 s | 1.1× |
| CaP-X（传统代码 Agent） | 2.5% (2/80) | 2.5 | 124.1 s | 4.8× |
| uni-robot-agent | 30.0% (24/80) | 81.4 | 379.6 s | 14.8× |
| Robo-Harness K1 | 57.5% (46/80) | 37.0 | 1034.7 s | 40.2× |
| Fast-RUA（旧式队列型） | 60.0% (48/80) | 26.0 | 460.7 s | 17.9× |
| **StreamRUA（流式双车道）** | **63.8% (51/80)** | **4.36** | **25.7 s** | **1.0×** |

注意看最后两列：**单任务平均时间从 460.7 秒砸到 25.7 秒，甚至比端到端 VLA π0.5（28.2 s）还快了一点，而零样本泛化成功率是独立 π0.5 的 3.6 倍**。它用实证回答了过去半年最大的疑问：RUA 慢，很多时候不是因为大模型思考本身慢，而是**「全量生成 + 阻塞回合 + 冗长脚本 + 无契约排队」**的旧式外壳拖垮了系统。

### 3.3 两头夹击：云端全双工流式与端侧 92 ms 原生控制

Skydive 带来的震动还叠上了另一股同步成熟的力量——**模型侧把 3D 空间控制从 System 2 内化进 System 1**。

就在 Skydive 发布同一天（12 月 14 日），[SPAR（arXiv:2612.22941）](https://arxiv.org/abs/2612.22941) 给出了端侧路线的最新刻度：基于 Qwen3.5-9B，经过 50 万条真机轨迹（覆盖 7 个硬件平台、约 160 亿机器人 token）的两阶段具身持续预训练、278K 长上下文 Co-SFT 和多轮 Agentic RL 后，**关掉 CoT 思考（zero-CoT Fast）反而比开 Think 模式在 LIBERO（99.55%）和 LIBERO-Pro（80.25%）上得分更高**，而且在一张消费级 RTX 5090D 上跑到了 **92.0 ms/步（>10 Hz）**。早三天发布的 [Lento 1.0（arXiv:2612.18627）](https://arxiv.org/abs/2612.18627) 用 27B 开源模型在纯仿真 6.6k 条闭环轨迹上做 SFT，也在零显式 CoT 下把不含网络的端到端延迟压到了 **0.89 秒**（比 GPT-6 Astra 快 10 倍以上）。

一边是 Skydive / StreamRUA 把**云端通用大脑的交互延迟打进 200–300 ms**，另一边是 SPAR / Lento 把**端侧原生 RUA 的单步延迟压到 92 ms 级**——传统「等 5 秒、吐一坨 Python、停下来再拍一张照」的初代 RUA，在这周之后基本宣告过时。

---

## 四、同周摊牌：流式 RUA、Action-Native VLA（π₁）与 Robot-Dev（Cléo）

把镜头再拉远一点看 2026 年 12 月中旬的整个具身牌桌，真正有意思的是：**就在 Skydive 点燃流式 RUA 想象力的 48 小时后，Physical Intelligence 放出了 [π₁](https://www.pi.website/blog/pi1)，用迄今最硬的真机长程战绩给纯 RUA 泼了一盆醒脑冰水。**

π₁ 做的不是给现成 VLM 外挂一个动作头，而是把机器人动作当成与图像、视频、文本并列的一等模态，直接放进多模态预训练（Action-Native Pre-training）：8B 理解主干 + Flow-Matching 动作/视频生成专家 + RL 价值专家，并在推理时把任务级规划、运动级思考和连续关节动作拆成异步多频运行。

他们借鉴 METR Time Horizon 的方法，在 300 多个未见场景和随机生成的复杂指令上跑了超过 1 万个回合、600 小时真机评测，结果非常有冲击力：

- **物理任务地平线（50% 进度阈值）**：π0.5 是 8 秒，8 个月前的 π0.7 是 39 秒，**π₁ 一口拉到了近 7 分钟**；
- **同台对比传统 RUA**：在同一套评测集上，**GPT-6.2 Astra 的物理任务地平线只有 32 秒，Claude Fable 5.2 只有 20 秒**，而且推理耗时让单回合时间拉长到 π₁ 的 **5 倍**；
- **长程灵巧真机展示**：π₁ 拿出了全程无剪辑 1× 速的陌生家庭厨房切菜烤蔬菜（长达 30 分钟）、在陌生卧室叠衣归位、连续 5 小时电商小零件称重分拣打包、甚至量尺剪线剥皮焊接 XT60F 线束，并在完全未见过的 FANUC 工业大臂和 Dexmate 移动双臂上涌现出 **90%+ 进度**的零样本跨本体泛化。

与此同时，牌桌上还有第三张截然不同的牌——12 月初 UC Berkeley 与 CMU 联手推出的 **[Cléo：Robot-Dev Agent（arXiv:2612.07934）](https://cleo.blog/)**。Pieter Abbeel、Angjoo Kanazawa 等人的思路极其冷静：既然前沿大模型在仿真里拿到特权状态时抓取成功率能从 65.7% 飙到 100%，在真机在线跑却慢 200 倍（74.2 s vs 0.32 s），那就别让它在线上亲自拧关节了——**让编码 Agent 当全栈机器人开发工程师**，靠 Real2Sim 从单张图重建仿真、自己写老师或训 RL 造数据、蒸馏成 45 ms/步的本地 System 1 策略（π0.5 或 Qwen3.6-35B-A3B + NAT）上真机，甚至一举干成了实时打空气曲棍球、颠乒乓球、插销精密装配和人类根本没法遥操的六臂协同。

![2026 年底具身智能三条路线的同周对决与工程合流：全双工流式 RUA、Action-Native VLA 与 Robot-Dev Agent 的核心机制、实证强项、现实短板，以及最终收敛的三层分工架构](/images/skydive-rua-cua/03-embodied-three-routes-2026.png)

把这三条路线并排放到一起，HN 社区里关于 π₁ 的那句追问（`safeandsound`）一下就显得一针见血：**π₁ 对比表格里碾压的是「旧时代的同步回合制 RUA」，而不是「Skydive 之后的流式全双工 RUA」。**

但反过来同样成立：**就算 Skydive 式的流式推理把 RUA 延迟压进 200 ms，它目前依然解决不了 π₁ 靠海量真实接触交互学出来的毫秒级灵巧手感（切菜、剥线、系鞋带、拧瓶盖）**；而 π₁ 虽然涌现了跨本体能力和 8B 规模下的强 VLM 空间推理（Spatial 83.6、Grounding 82.1），但它的泛化仍高度依赖昂贵的真实机器人数据飞轮，遇到高度开放的写代码、调外部工具、跨系统编排时，依然打不过前沿通用模型。

因此，2027 年最现实的格局大概率不是「某一条路线消灭另外两条」，而是三条路线的**分层合流**：

- **上层（1–5 Hz，流式 RUA 大脑）**：吃 Skydive 式的实时视频流 + 语音，用极简 DSL 做任务拆解、异常恢复、人类中途打断纠偏，并在离线空闲时兼任 Cléo 式的 Robot-Dev 工程师，把反复遇到的新任务自动蒸馏沉淀成局部技能；
- **下层（20–100 Hz，本地 VLA / 几何力控小脑）**：吃近距腕部相机与本体感受，负责顺滑轨迹和精细接触（无论是 StreamRUA 的「OSC_POSE + 冻结 π0.5」双车道，还是未来直接把 π₁ 当成可中断的技能车道来调）；
- **底线（<50 ms，确定性护栏层）**：工作空间围栏、双臂防碰撞、释放高度门控、提交时 3D 证据核验与物理急停——永远不把物理安全外包给概率模型。

---

## 五、被高估的欢呼，以及给真机自动化 / Mobile QA 的三点启发

看完过去一周铺天盖地的赞叹，有必要给两类最容易过热的预期降降温：

1. **「Skydive 级低延迟 = 通用机器人已解决」是被严重高估的判断。**
   延迟只是 RUA 翻车的第一道坎。Robocurve 的《Six Easy Tasks》和 StreamRUA 的消融实验都给出了清醒的反证：在需要空间歧义消解的场景里，StreamRUA 为了把延迟压到极低而关闭 thinking 后，成功率从 **50% 掉到了 30%**；即便加上流式派发，它在 LIBERO-PRO 上的 63.8% 相比自家重思考慢速版 FlashRUA（70.0%，耗时 188 s）也是**用 6.2 个百分点的静态思考精度换了 7.3 倍速度**。速度打开了动态闭环的大门，但 3D 毫米精度、柔性体建模和接触力控的硬骨头一点没少。
2. **云端常在线推流在真实物理场景的运维账远比桌面重。**
   在笔记本电脑上断网 2 秒，Skydive 顶多卡一下光标；在厨房拿着菜刀或产线上抓着重物的机械臂断网 2 秒，就是安全事故。此外，连续上传全天候室内外高清视频流的带宽账单和隐私合规压力，会倒逼量产形态必须具备「端侧小脑独立保底 + 云端流式大脑按需介入」的降级架构。
3. **「自由写代码」未必总是比「极简完备 DSL」更好。**
   Lento 1.0 的倒 U 型实验和 Skydive 放弃 JSON Tool-Calling 改用文本行 DSL 指向了同一个工程事实：在高频控制循环里，表达自由度过高反而会拉长解码时间、放大动作方差。把高频动作压成极简文本行 DSL，把复杂逻辑留给低频代码/技能层，才是延迟和稳定性的最优解。

如果把这整套 RUA × Skydive 的教训拉回 **APP 自动化测试 / Mobile QA** 的日常工程，有三点启发几乎可以直接落地，不需要等什么下一代底模：

1. **别再被「仿真冻结式」的离线评测分数骗了。**
   RUABench 揭露的问题在 Mobile QA 里每天都在上演：很多团队拿静态截图数据集或录屏回放测 GUI Agent，分数动辄 80%～90%，一上真机跑真实 App（信息流异步加载、弱网转圈、广告倒计时、中途突然弹权限框或登录拦截）成功率直接腰斩。评测移动端自动化引擎，必须像 RUABench 一样引入**真实墙钟与动态扰动用例**（如操作途中注入系统弹窗、切前后台、WebView 延迟加载、接口超时），把「动作时机是否踩对」算进通过标准。
2. **把「提交时证据契约 + 不可逆操作硬门控」写进执行器，而不是写进 Prompt。**
   手机 App 测试里同样存在轻量版「时间尺度反转」：VLM 看着 t=0 的截图规划了一串连续点击，但第 1 下触发了页面跳转动画或列表异步刷新，第 2 下盲点下去就会误点进支付、删除、发帖甚至系统设置里。完全可以照搬 StreamRUA 的 B1/B3 思想（以及 opensky 的 240×108 像素 Patch 核帧）：**给每条待执行动作绑定控件/区域版本号，真正注入 `adb`/`XCUITest` 点击前的一瞬间校验目标视图树或局部像素是否漂移**——小位移（比如列表轻微滚动）在端侧静默重绑定新坐标，大跳变直接掐断本轮动作流重规划，涉及支付/删除/外发的按钮强制挂确定性硬拦截。
3. **走「流式/慢速 VLM 大脑 + 确定性本地执行小脑」的双车道，不要拿大模型硬啃每一步点击。**
   不管是 StreamRUA 的「Lane A 几何原语 + Lane B VLA 技能」，还是 Cléo 的「离线开发期生成策略、运行期轻量化执行」，对 Mobile QA 的启示都是同一句话：**把最贵、最慢的多模态推理留在探索、异常归因、断言生成和自愈修复上**；一旦路径跑通，就把高频、重复、确定性的动作沉淀成轻量技能（Maestro / UIAutomator / XCUITest / Deeplink / 局部小模型定位），在真机回归阶段用本地几十毫秒的确定性通道跑完，只有遇到 UI 改版、未知弹窗或断言异常时，才切回上层流式 VLM 接管现场。

---

## 六、总结

Skydive 的真正历史位置，不只是把一个 macOS 桌面助手做快了 17×～26×。它像一颗打进池塘的石子，在 2026 年底这个微妙的节点上，把数字端的 CUA 和物理端的 RUA 彻底推到了同一条起跑线上：

- 对 RUA 而言，Skydive 证明了「全双工视频流 + 极简文本行 DSL + 增量上下文」能把通用前沿模型拉进亚秒级闭环，48 小时内就催生了 StreamRUA 这样的 3D 物理运行时改造，直接终结了「同步回合制 RUA」的旧时代；
- 但同周落地的 RUABench、StreamRUA 和 Physical Intelligence π₁ 也把现实边界划得一清二楚：跨进 3D 物理世界后，时间尺度反转、自遮挡、物理不可逆和毫米级接触力控不会因为视频流推得够快就自动消失。

接下来的胜负手，不在争论「纯 RUA 还是纯 VLA 谁会赢」，而在谁先把**流式通用大脑的泛化与实时纠偏、本地动作小脑的灵巧与低延迟、以及确定性物理/执行护栏的可靠底线**真正拧成一套稳态系统。

---

## 参考链接

1. OpenAI, [*Meet Skydive*](https://openai.com/index/meet-skydive/) (2026-12-14)
2. Phillip Isola (MIT), [*Robot-Use Agents*](https://web.mit.edu/phillipi/www/writing/robot-use-agents.html) (2026-09-07)
3. Lin Yao et al. (SJTU & ZGCA), [*StreamRUA: Full-Duplex Streaming Robot-Use Agents*](https://arxiv.org/abs/2612.26902) (arXiv:2612.26902, 2026-12-16)
4. RUABench Team (THU, PKU, Tencent Robotics X, SJTU et al.), [*RUABench: A Real-Time Dynamic Manipulation Benchmark for Robot-Use Agents*](https://arxiv.org/abs/2612.25287) (arXiv:2612.25287, 2026-12-15)
5. Physical Intelligence, [*π₁: Expanding the Horizon of Physical Autonomy*](https://www.pi.website/blog/pi1) (2026-12-16)
6. Junyi Zhang et al. (UC Berkeley & CMU), [*Cléo: From Robot-Use To Robot-Dev Agents*](https://cleo.blog/) / [arXiv:2612.07934](https://arxiv.org/abs/2612.07934) (2026-12-02)
7. Shaoxiong Duan et al. (UCSD Hao AI Lab / FastRUA), [*Getting Robot-Use Agents to Run in Real Time*](https://fastrua.ai/blog/2026-11-realtime-rua/) (2026-11)
8. Robocurve, [*Six Easy Tasks (SET): humans 100%, AI agents 0%*](https://robocurve.org/blog/six-easy-tasks/) (2026-11-25)
9. Anthropic Frontier Red Team, [*Claude plays robotics*](https://www.anthropic.com/research/claude-plays-robotics) (2026-07-09)
10. Waddle Labs, [*Introducing Waddle: agents that control robots*](https://www.waddlelabs.ai/research/introducing-waddle) (2026-07)
11. Wenbo Zhang et al., [*An Unexpected Robot Policy: Early Evaluations of GPT-6 Astra on RoboDojo and Beyond*](https://arxiv.org/abs/2609.24170) (arXiv:2609.24170, 2026-09)
12. Yixian Zhang et al., [*Lento 1.0: Unlocking Real-time Generalist Robot-Use Agents via Minimal-Complete Interfaces*](https://arxiv.org/abs/2612.18627) (arXiv:2612.18627, 2026-12-11)
13. Manyuan Zhang et al., [*Scaling Native Robot Control in Foundation Models from Pre-Training to Real-Time Deployment (SPAR)*](https://arxiv.org/abs/2612.22941) (arXiv:2612.22941, 2026-12-14)
14. Ruotong Wang, [*One More Look and It'll Explode: LLM-Controlled Robots Lose Reachable Goals Before They Look Again*](https://arxiv.org/abs/2612.18240) (arXiv:2612.18240, 2026-12-11)
15. Steelman Labs, [*open-skydive (with Dexter-1 0.8B VLA)*](https://github.com/Steelman-Labs/open-skydive) (2026-12)
16. Hacker News 讨论现场：[Skydive 主贴 (#50895017)](https://news.ycombinator.com/item?id=50895017)、[π₁ 主贴 (#50921210)](https://news.ycombinator.com/item?id=50921210)、[GPT-6.3 Astra 与 Skydive 机器人讨论 (#50899404)](https://news.ycombinator.com/item?id=50899404)
17. 本站前两篇关联拆解：[《从 OpenAI Skydive 拆解流式视频 GUI Agent》](/blog/2026-12-15-skydive-video-stream-gui-agent-architecture/)、[《开源界如何复刻 OpenAI Skydive：opensky、freefall 与 MiniSkydive 一手源码拆解》](/blog/2026-12-17-open-source-skydive-alternatives-deep-dive/)
