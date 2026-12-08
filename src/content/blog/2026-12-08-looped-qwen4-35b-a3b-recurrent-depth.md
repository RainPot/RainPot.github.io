---
title: "Looped Qwen4-35B-A3B 拆解：24 MB 的循环桥接器，能不能让模型少写一半思维链"
description: "把 Qwen4-35B-A3B 中间 16 层包进一个 24.4 MB 的循环桥接器，让它每个 token 多跑一到两轮，基座权重一个字节不动。这篇文章拆开它的拓扑、桥接器公式与训练配方，重点讲首发宣称 +18.3 个百分点、48 小时内被三次独立复现否定、作者公开重训重测的完整过程，并给出它在什么任务上真能省 token、什么任务上纯粹是亏的。"
date: "2026-12-08"
tags: ["Looped Transformer", "Recurrent Depth", "Qwen4", "MoE", "LoopCD", "推理加速"]
draft: false
featured: false
readingTime: 26
---

12 月 3 日开源的 Qwen4-35B-A3B 是一个 40 层的 MoE 模型。第二天，社区在它上面做了一件挺激进的事：把中间 16 层（L12–L27）包进一个 24.4 MB 的循环桥接器，让这 16 层在每个 token 上重复跑两到三遍，基座权重一个字节都不动。

结构本身不算新。真正值得写的是它附带的这场公开的证伪与修正：

1. 12 月 4 日的首发版本宣称 LiveCodeBench v6 涨了 18.3 个百分点（48.3% → 66.7%），8 套件宏平均从 75.4% 抬到 81.1%，零回退。
2. 48 小时内，三位独立研究者用作者自己的代码和设置复现，结论是这个提升来自单次采样噪声，加上 token 上限把还在思考的原版模型截断判错。
3. 12 月 7 日，作者公开承认问题，去掉全部层内 LoRA 重训出 v2.2，用 5 组对照、4305 次 rollout 重测，结论变成：准确率与原版打平（82.57% vs 81.98%，p = 0.795），但在结构化规划与代码修复上思维链 token 少 46%–49%，端到端反而快约 9%。

基座权重一个字节没变，评测口径变了，结论就翻了个面。下面把机制、数据和这 48 小时拆开讲。

## 目录

- [一、循环深度是什么，以及「给冻结模型加装循环」为什么是另一回事](#一循环深度是什么以及给冻结模型加装循环为什么是另一回事)
- [二、40 层里哪 16 层被重复](#二40-层里哪-16-层被重复)
- [三、桥接器到底在算什么](#三桥接器到底在算什么)
- [四、训练：为什么第一版的门控几乎没开](#四训练为什么第一版的门控几乎没开)
- [五、48 小时内的三次独立复现](#五48-小时内的三次独立复现)
- [六、v2.2 的受控重测](#六v22-的受控重测)
- [七、什么时候该开循环，什么时候别开](#七什么时候该开循环什么时候别开)
- [八、解码侧的补救：LoopCD、MTP 与投机循环](#八解码侧的补救loopcdmtp-与投机循环)
- [九、怎么跑起来](#九怎么跑起来)
- [十、我保留意见的地方](#十我保留意见的地方)
- [十一、总结](#十一总结)
- [参考链接](#参考链接)

---

## 一、循环深度是什么，以及「给冻结模型加装循环」为什么是另一回事

循环 Transformer（looped transformer）的想法很直接：一段层用共享权重重复执行多次，参数不变、深度变。推理时多循环几次，就等于把更多计算塞进网络深度里，而不是把思维链写得更长。

学术上这条路已经分化出几种形态，差别在于「哪一段被循环」和「状态怎么跨轮传递」：

![四种循环 Transformer 的形态：Ouro 循环整个栈，Huginn / Parcae / Looped-Qwen3 只循环中间一段共享块](/images/looped-qwen4-35b-a3b-recurrent-depth/07-looped-architectures.png)

Ouro 把整个 24 层栈循环 4 次；Huginn 从噪声初始化状态、每轮都注入 prelude 输出；Parcae 在 coda 前加一个投影；Looped-Qwen3 循环一个 4 层的冻结窗口并带阻尼更新。

**这些模型都是从头预训练就带循环的。** Looped-Qwen4 走的是另一条路：把循环加装到一个已经训好的模型上，基座 100% 冻结，只训练跨轮的桥接器。这带来两个约束：

1. 循环必须从「完全不影响输出」开始。门控零初始化，第一轮算出来的结果和原版一模一样，否则一上来就把基座毁掉了。
2. 门控最终能开多大，决定了循环到底有没有用。门控开不起来，加装的循环就是一个空转的装饰。

## 二、40 层里哪 16 层被重复

Qwen4-35B-A3B 的语言主干是 40 层，每 4 层一个宏块：3 个 Gated DeltaNet 线性注意力层加 1 个 QSA 稀疏注意力层，共 10 个宏块。隐藏维度 2048，残差走 4 条 HyperConnection 流（`hc_count = 4`），所以循环要搬运的状态是 4 × 2048 = 8192 维。官方模型卡给出的参数口径是 35B 主干（每 token 激活约 3B）加 20B 的 n-gram 嵌入表和 2B 的 MTP 头，合计约 57B。

![Qwen4-35B-A3B 的循环拓扑：Prelude 与 Coda 各跑一次，中间 16 层重复 T 次，5 个桥接器负责跨轮传递状态](/images/looped-qwen4-35b-a3b-recurrent-depth/01-loop-topology.png)

拓扑很规整：

| 区段 | 物理层 | 执行次数 | 说明 |
| --- | --- | --- | --- |
| Prelude | L0–L11（12 层） | 1 次 | 含 20 GB 的 n-gram 嵌入表（`ple_layer_ids = [2]`），跑一次就够 |
| Core | L12–L27（16 层） | T 次 | 正好 4 个完整宏块，全冻结 |
| Coda | L28–L39（12 层） | 1 次 | 留给 MTP 头对齐 |

于是 T=1 是 40 层，T=2 是 12 + 32 + 12 = 56 层，T=3 是 72 层。

跨轮状态由 5 个桥接器搬运：1 个入口桥接器把 L27 的输出送回 L12，4 个跨轮混合器放在 L15 / L19 / L23 / L27。这四个位置正好是循环区内那 4 个 QSA 稀疏注意力层。作者没有解释为什么选这四层，从结构上看最合理的猜测是：需要跨轮对齐的正是这几层的注意力状态。

代价很明确：每多跑一轮多算 16 层。单张 H100 上，FP8 基座的吞吐从 2,165 tok/s（T=1）掉到 1,459（T=2）和 1,210（T=3）。好消息是 256 个专家的权重按引用共享，不复制显存；坏消息是 KV 缓存按轮隔离，这一点后面会展开。

## 三、桥接器到底在算什么

入口桥接器的全部逻辑就是一行公式：

```
out = anchor + tanh(g_state) ⊙ (s_hat − anchor) + tanh(g_mix) ⊙ Δ
```

![入口桥接器的计算拆解：anchor 作为锚点，s_hat 是上一轮状态，Δ 是低秩残差，两个 tanh 门控零初始化](/images/looped-qwen4-35b-a3b-recurrent-depth/02-bridge-mechanism.png)

四个量各自的作用：

- **`anchor`**：第 0 轮进入 L12 的隐状态。它是整个循环的「锚」，每一轮都从它出发，而不是从上一轮的状态直接接着算。
- **`s_hat`**：上一轮 L27 的输出，先过 RMSNorm，再按 anchor 的逐流 RMS 重新缩放。量级对齐是必须的，否则上一轮状态的幅度会直接盖过 anchor。
- **`Δ`**：低秩残差。输入是 `s_prev` 与 `anchor` 各自归一化后的拼接，经 rank 128 的矩阵 A、B 降维再升维，输出同样做逐流 RMS 匹配。
- **`tanh(g_state)` / `tanh(g_mix)`**：两个门控，零初始化，按轮次分别条件化。

4 个跨轮混合器用同一种写法，只是把 anchor 换成了该层自己的隐状态：

```
x ← x + tanh(δκ) ⊙ x + tanh(γ) ⊙ Δ_mix      Δ_mix = (norm(m_prev) · A) · B
```

整个适配器一共 46 个张量、12,812,288 个参数，BF16 存下来 24.4 MB（给 MLX 和 sushi 的 sidecar 格式是 22.5–23.4 MB）。`lora_rank = 0`、`coda_lora_rank = 0`，也就是一个 LoRA 都没有。

**零初始化带来的性质是这次实验最值钱的部分。** g 全为 0 时 `out ≡ anchor`，循环退化成原版模型。实测 `max_abs_logit_diff = 0.000000`，held-out NLL 与原版完全相同（0.30492）。这意味着 T=2 / T=3 相对原版的任何差异，都只能归因于「多跑的那一轮」，不可能是某个 LoRA 偷偷改了行为。

## 四、训练：为什么第一版的门控几乎没开

第一版（v1.0）同时训练层内 LoRA 和循环门控，结果门控几乎没打开。

![去掉层内 LoRA 后门控开度从 1.9% 升到 24.7%，held-out NLL 下降 5.49%](/images/looped-qwen4-35b-a3b-recurrent-depth/03-gate-unblocking.png)

作者的解释是优化器走了捷径。当时有两条路能让模型在简洁轨迹上变得更简洁：

- **捷径**：微调层内 LoRA，让模型学会用更简短的风格写作。这基本上等于把 Qwen4 切到它自带的 `low` reasoning effort 模式。
- **正路**：打开门控，让 L27 的状态回到 L12，教会中间层跨轮压缩多步状态。

按作者的说法，标准 SFT 下捷径吸收了约 98% 的梯度，门控停在 2% 以下，难题上的准确率滑向 `low` 模式的水平（LiveCodeBench 上约 58%）。

v2.2 把捷径直接删掉：40 层里没有任何 LoRA，可训练参数只有 5 个桥接器。门控开度从 1.9% 涨到 24.7%（均值 4.1%），held-out NLL 从 0.30492 降到 0.28818，降幅 5.49%。

训练数据也换了。2242 道竞赛数学和 2024 年之前的 Codeforces 题，每题生成 3 条 `xhigh` 轨迹，丢掉平凡的短解，对原版只解对 1–2 次的题做 2 倍上采样，损失按第 0 轮的不确定性加权。一共 180 步。

有一个细节作者没怎么强调：T=3 的 held-out NLL 是 0.28836，并不比 T=2 的 0.28818 更低。第三轮在 NLL 上没有额外收益，但在 LiveCodeBench 上多对了 10 个百分点。这两件事怎么共存，第六节会回到。

## 五、48 小时内的三次独立复现

首发的 v1.0 报告了一组很漂亮的数字：LiveCodeBench v6 从 48.3% 涨到 66.7%（60 题切片，配对 14 胜 3 负），33 题的 LCB Hard 切片从 18.2% 涨到 30.3%，AIME 2024 从 86.7% 涨到 93.3%，8 套件零回退。

48 小时内，三位独立研究者给出了各自的复现结果。

![八个模型上，循环适配器相对无循环对照组的思考 token 变化，只有 Qwen3.5/3.6 稳定落在「循环更省」一侧](/images/looped-qwen4-35b-a3b-recurrent-depth/05-eight-models-audit.png)

**@bojieli** 的做法最系统：8 个开源模型、60 多次训练，每一次都配一个「同基座、同数据、同步数、同种子、只有关键差异是没有循环」的孪生对照组。结论是：

- Qwen3.5 / Qwen3.6 上循环确实缩短了思考，而且把门控在推理时置零，节省就消失（GSM8K 从 253 token 回到 2,145），说明这是因果的。
- Qwen4 上三种循环设计都没有超过对照组，门控只开了 0.01%–2%。
- 已发布的 Qwen4 适配器用作者自己的代码重跑三次：LiveCodeBench v6 原版 61.1%、循环版 60.0%；AIME 2024 是 91.1% 对 90.0%。
- 同一个原版模型跑两次，60 道 LiveCodeBench 题里有 6–12 道结果不同。
- 广泛流传的「AIME 2024 从 40% 涨到 60%」可以用 4096 token 的输出上限解释：30 道题里有 12–13 道需要超过 4096 token，两个模型都是如此，截断按错计。

**@chenjiel** 跑了 LiveCodeBench 全部 454 题和 1920 次 AIME 2025 采样：71.7% 对 70.9%，基本打平。**@LiRunGuo** 做了 1066 题的配对检查，同样没发现统计上有意义的变化。

三条独立路径的结论一致：+18.3 个百分点不成立。作者接受了这一点。

## 六、v2.2 的受控重测

重测的两处评测修正，比模型改动更值得记住。

**第一，budget forcing。** 每个 rollout 的总上限是 32,768 token，其中 28,672 留给 `<think>` 段，4,096 预留给最终答案。如果模型在 28,672 时还在思考，就插入 Qwen 官方的提前收尾提示，让它在预留额度里把答案写完。这一条单独把原版模型的 LiveCodeBench v6 从 57.78% 抬到 65.00%——原先那 7 个百分点是「还没想完就被截断判错」。

**第二，加了 `stock_low_t1` 对照。** 把原版模型切到 `reasoning_effort = low`，用来区分「循环真的压缩了推理」和「模型只是学会了少想」。

规模是 5 组配置 × 8 个套件 = 4,305 次 rollout，681 道不重复题目，LiveCodeBench v6 和 AIME 2024 / 2025 各跑 3 个随机种子取平均。

![v2.2 受控重测的准确率与思维链 token 变化：T=3 与原版 xhigh 打平，token 节省高度依赖任务类型](/images/looped-qwen4-35b-a3b-recurrent-depth/04-controlled-reanalysis.png)

准确率（带 budget forcing，括号内是不强制收尾的原始分）：

| 套件（rollout 数） | 原版 xhigh（40L） | 原版 low（40L） | v2.2 T=2（56L） | v2.2 T=3（72L） | v2.2 T=3+CD |
| --- | :---: | :---: | :---: | :---: | :---: |
| BFCL 工具调用（120） | 92.50% | **93.33%** | 90.00% | **93.33%** | 90.83% |
| Agentic State Planner（80） | 97.50% | 91.25% | 96.25% | 97.50% | **98.75%** |
| HumanEvalFix 修复（164） | 98.17% | 98.78% | **99.39%** | 98.78% | 98.78% |
| LiveCodeBench v6（180） | 65.00%（57.78%） | 57.78%（52.78%） | 56.67%（53.33%） | **66.67%**（**61.11%**） | 63.33%（58.89%） |
| LCB Hard（33） | 36.36% | 39.39% | **42.42%** | **42.42%** | 39.39% |
| AIME 2024（90） | **93.33%**（85.56%） | **93.33%**（86.67%） | **93.33%**（**90.00%**） | 91.11%（87.78%） | 92.22%（87.78%） |
| AIME 2025（90） | **95.56%**（92.22%） | 86.67%（82.22%） | 93.33%（90.00%） | 93.33%（85.56%） | 92.22%（87.78%） |
| HumanEval+ 直答（164） | 77.44% | **78.05%** | 76.83% | 77.44% | **78.05%** |
| **8 套件宏平均** | 81.98%（79.53%） | 79.82%（76.67%） | 81.03%（78.26%） | **82.57%**（**80.11%**） | 81.70%（79.27%） |
| H100 吞吐（tok/s） | 2,164.5 | **2,298.7** | 1,458.7 | 1,209.5 | 1,217.1 |

配对符号检验的结论很清楚：

- **T=3 vs 原版 xhigh**：+0.59 个百分点，31 胜 28 负，p = 0.795。统计上打平。
- **T=3 vs 原版 low**：+2.75 个百分点，55 胜 30 负，p = 0.0088。显著。
- **T=3 vs T=2**：+1.54 个百分点，55 胜 34 负，p = 0.0334；LiveCodeBench v6 上是 +10.00 个百分点，34 胜 16 负，p = 0.0154。

思维链长度（均值 / 中位数）：

| 套件 | 原版 xhigh | 原版 low | T=2 | T=3 | T=3 相对原版 |
| --- | :---: | :---: | :---: | :---: | :---: |
| Agentic State Planner | 2,704 / 1,853 | 402 / 374 | 1,485 / 737 | **1,381 / 778** | −48.9% / −58.0%（p = 0.0011） |
| HumanEvalFix | 549 / 171 | 122 / 34 | 366 / 142 | **298 / 154** | −45.8% / −9.9%（p = 0.00018） |
| LiveCodeBench v6 | 10,711 / 4,915 | 9,324 / 2,457 | 10,366 / 3,610 | 10,747 / **3,738** | +0.3% / −24.0%（p = 0.93） |
| AIME 2025 | 7,996 / 3,765 | 7,146 / 2,317 | 7,250 / 3,377 | 8,157 / **3,213** | +2.0% / −14.7%（p = 0.66） |

这里有个容易看漏的现象：LiveCodeBench v6 的中位数降了 24%，均值却几乎不动。原因是难度最高的那约 26% 的题目，两个模型都会一直搜到 28,672 token 的上限。循环把中等难度题目的思考缩短了，对「模型本来就做不出来、只能一直试」的题目没有任何影响。

这也回应了第四节留下的疑问：第三轮让 NLL 略微变差、却让 LiveCodeBench 涨了 10 个百分点。更合理的读法不是「第三轮带来了更深的推理」，而是「第三轮改变了采样的轨迹分布，让一部分原本会滑向死胡同的题目提前收敛」。在 180 次 rollout 的量级上，这是一个假设，不是结论。

## 七、什么时候该开循环，什么时候别开

![结构化规划与代码修复上循环是干净的帕累托改进，开放式竞赛编程上它只多花算力](/images/looped-qwen4-35b-a3b-recurrent-depth/06-when-to-loop.png)

先算盈亏平衡点。T=3 每 token 慢 44%（1,210 对 2,165 tok/s），所以要省掉大约 44% 的 token 才能在墙钟时间上打平。

- **结构化规划与代码修复**：省 46%–49%，越过平衡线。端到端快约 9%，KV 缓存少一半。Agentic State Planner 上准确率保持 97.5%（加 LoopCD 到 98.75%），而把原版切到 `low` 模式虽然只要 402 token，准确率会掉到 91.25%——因为模型跳过了前置条件检查。
- **奥数与竞赛编程**：均值不省，慢 1.8 倍，换来的是统计上相同的准确率。纯亏。

所以这个东西的定位是**按任务类型路由的开关**，不是全局加速器。作者给出的建议也是这个：结构化多步规划、agentic 工具/状态工作流、代码修复用 T=3，开放式奥数和竞赛编程用 T=1。

## 八、解码侧的补救：LoopCD、MTP 与投机循环

多跑一轮的延迟需要别的东西来抵消。社区和论文各给了一条路。

![LoopCD 的两种实现：LoopCD-Logits 多跑一次输出层，LoopCD-Hidden 在隐状态空间做对比、零额外输出开销](/images/looped-qwen4-35b-a3b-recurrent-depth/08-loopcd-mechanism.png)

**LoopCD（循环对比解码）。** 核心观察是：循环天然提供了「弱预测」和「强预测」的配对——早期轮次算得少、最终轮次算得多，两者的中间态都可以解码成同一个 next token，而且不需要额外的模型或训练。做法是以最终轮次的预测为基准，沿「参考轮次 → 最终轮次」的方向再往外推一段（`z′ = z_final + ω · (z_final − z_ref)`），把 token 选择推离浅层计算容易犯的错。两种实现：LoopCD-Logits 在 logit 空间做，需要多一次输出前向；LoopCD-Hidden 在隐状态空间做，零额外输出开销。

论文里的数字很诱人：Ouro-2.6B-Thinking 的 AIME 2024 pass@1 从 61.88% 涨到 73.33%，Huginn 的 HumanEval 从 22.56% 涨到 31.71%；更关键的是，这些增益允许把循环次数减半仍然打平或超过全深度基线，前向 FLOPs 降低 22.5%–48.2%。

**但在 Looped-Qwen4 v2.2 上，LoopCD 没有复现论文里的收益。** T=3+CD（ω = 0.15）的 8 套件宏平均是 81.70%，比纯 T=3 的 82.57% 低 0.87 个百分点；只有 Agentic State Planner（98.75%）和 HumanEvalFix 的 token 数（261，−52.5%）更好。论文里「几乎免费」的收益，在加装场景下没复现。一个合理的猜测是加装循环的中间态分布与从头训练的循环模型差别很大，但这只是猜测。

**MTP 与投机采样。** 仓库的计划文档里有一条 MTP 校准阶段：把 Qwen4 自带的 MTP drafter 对齐到 T=3 的隐状态流形，目标接受率 78%。社区在 2× RTX 3080 上报 MTP 接受率 83%、T=3 下 106 tok/s。学术侧，Speculative Loop 在 Huginn / Parcae / Ouro 上用原生自投机（少跑几轮做草稿、全深度验证）拿到 1.83×–1.93× 的 vLLM 加速；Late Entry 走的是反方向——让新 token 跳过前几轮、直接进入最后 K 轮，在 Ouro-2.6B（T = 4）上做到 5.2× 的贪心精确加速。

**KV 缓存是循环的隐性成本。** 共享注意力参数不等于共享 KV 状态，所以自回归解码时 KV 缓存会随循环深度线性增长——这一点在 Architectures and KV Replay for Depth-Recurrent Language Models 里被明确指出。TALA 的做法是把 KV 拆成「共享基座 + 每轮紧凑的 stage latent」，在等 token 预训练下做到约 12× 的 KV 压缩。v2.2 没有做这类改造，它的实现是按轮隔离 KV（每轮独立的 QSA 缓存与 DeltaNet 状态），然后在结构化任务上靠「思维链短一半」把 KV 占用压回来。这是个巧妙的交换，但只在 token 真的变短的任务上成立。

## 九、怎么跑起来

适配器、评测框架和全部 4305 次 rollout 的原始输出都是 MIT 许可公开的。

**NVIDIA GPU（vLLM 插件）**：

```bash
pip install "git+https://github.com/jasontitus/loopedqwen.git#subdirectory=vllm_looped_qwen38"

VLLM_LOOPED_CKPT="sliderforthewin/Looped-Qwen4-35B-A3B:ckpt_best_alesha_v3.safetensors" \
VLLM_LOOPED_NUM_PASSES=3 \
VLLM_LOOPED_CD_OMEGA=0.0 \
vllm serve Qwen/Qwen4-35B-A3B-FP8 \
  --trust-remote-code --dtype bfloat16 \
  --kv-cache-dtype fp8 --indexer-kv-dtype fp8 \
  --hf-overrides '{"architectures":["LoopedQwen4MoeForCausalLM"]}'
```

插件通过 `vllm.general_plugins` 注册，不 fork vLLM。常用的环境变量还有 `VLLM_LOOPED_CD_REF`（用哪一轮做对比参考）、`VLLM_LOOPED_CD_RMS_MATCH`、`VLLM_LOOPED_THINK_START_ID` / `END_ID`（把 LoopCD 限制在 `<think>` 段内）。

**Apple Silicon**：`loopedqwen-next` 可以直接加载已有的 `mlx-serve` 模型包，约 3 秒加载完，20 GB 的 n-gram 表留在 SSD 上做零拷贝 mmap，8-bit 包的活动 Metal 内存是 34.7 GiB。`beamivalice/sushi` 则是 `--loop <dir> --loop-depth 3` 的 drop-in 形式。

**其他社区移植**：

- 纯 CPU C++/GGUF（llama-modchip v3.4.0）：15.3 tok/s，11.7 GiB RSS @ 32k。
- 24 GB Mac（Strata-Metal）：80–88 tok/s，7.1–7.6 GB 内存，最高 512K 上下文。
- 4-bit MLX：T=1 / 2 / 3 分别是 90 / 68 / 54 tok/s。
- AMD Strix Halo 约 55 tok/s，RX 6900 XT 34–39 tok/s，RTX 5080 84–95 tok/s。

复现成本的量级可以参考仓库里的 `docs/QWEN4_35B_LOOP_PLAN.md`：整条流水线（轨迹蒸馏 + SFT + RLVR + 评测）在单张 H100 上估 5–10 小时、约 15–30 美元。v2.2 公开的配方只到 SFT 这一段（180 步），没有做 RLVR。

## 十、我保留意见的地方

**1. 「100% 来自循环」这个说法有缺口。** 它在 v2.2 的零 LoRA 设定下成立，但对照的是「原版 xhigh」，而不是「用同一批 hard frontier 数据做过 SFT、但没有循环」的孪生。bojieli 的八模型研究恰恰说明，在 Qwen3.5 / Qwen3.6 上 SFT 本身贡献了大部分缩短。v2.2 换了训练数据却没跑这个孪生对照，所以「−48.9% 里有多少是数据带来的」在 Qwen4 上仍然没有答案。这是 v2.2 结论里最薄弱的一环。

**2. 门控 24.7% 是最大值，均值只有 4.1%。** 用最大值描述一个分布，容易让人高估循环的实际介入程度。

**3. 第三轮的收益需要更多证据。** T=3 的 held-out NLL 比 T=2 还高一点（0.28836 对 0.28818），LiveCodeBench 上 +10 个百分点来自 180 次 rollout 的 34 胜 16 负。方向可信，量级不可靠。

**4. Agentic State Planner 是作者自己构造的评测集**，n = 80，模拟多服务集群升级。97.5% 对 97.5% 在这个量级上没有区分度，它真正提供的信息是 token 数，不是准确率。

**5. 所有结论都建立在一个基座快照上**（`4d35041f`）。Qwen4 后续版本如果调整了 reasoning effort 的训练方式，这套结论可能直接失效。

**6. 论文与社区实现的落差值得单独研究。** LoopCD 在从头训练的循环模型上几乎免费，在加装场景下宏平均反而略降。这类落差不该被当成实现细节。

## 十一、总结

- **结构上**，Looped-Qwen4 是一个干净的「深度换 token」实验。零初始化门控加零 LoRA，让 T=1 逐位等于原版，因此任何差异都只能归因于多跑的那一轮。
- **数据上**，它没能提高 Qwen4 的准确率上限（82.57% 对 81.98%，p = 0.795），但在结构化规划与代码修复上把思维链 token 砍掉近一半，换来约 9% 的端到端加速和一半的 KV 缓存。开放式奥数与竞赛编程上是纯亏。
- **方法论上**，最值得学的是那 48 小时：首发宣称 +18.3 个百分点，三次独立复现否定，作者公开认错、重训、重测，并把 4305 次 rollout 的原始输出全部公开。基座权重没变，评测口径变了，结论就翻了个面。

## 参考链接

**项目与代码**

- [sliderforthewin/Looped-Qwen4-35B-A3B（Hugging Face，MIT）](https://huggingface.co/sliderforthewin/Looped-Qwen4-35B-A3B)
- [jasontitus/loopedqwen（GitHub）](https://github.com/jasontitus/loopedqwen)
- [jasontitus/loopedqwen-next（GitHub）](https://github.com/jasontitus/loopedqwen-next)
- [bojieli/looped-qwen-controlled（独立对照实验）](https://github.com/bojieli/looped-qwen-controlled)
- [Qwen/Qwen4-35B-A3B（基座模型）](https://huggingface.co/Qwen/Qwen4-35B-A3B)

**博客与复现报告**

- [Qwen 4 Is Looped!（2026-12-04 首发，含 12-07 更新说明）](https://blog.tiltastech.com/projects/looped-qwen4-35b-recurrent-depth/)
- [Did Looping Qwen 4 Actually Work?（2026-12-07 受控重测）](https://blog.tiltastech.com/projects/looped-qwen4-controlled-reanalysis/)
- [一个小小的循环适配器能让模型少思考吗？（bojieli，中文）](https://01.me/2026/12/looped-adapter-qwen-think-less/)

**论文**

- [LoopCD: Loop-wise Contrastive Decoding for Improving Reasoning in Looped Language Models](https://arxiv.org/abs/2609.24196)
- [Decoding Looped Transformers Better for (Almost) Free](https://arxiv.org/abs/2610.02185)
- [Language Models Can Manufacture and Scale Looped Transformers via Weight Rewriting](https://arxiv.org/abs/2611.38273)
- [Shallow Training, Deep Gains: Scaling Reward Fine-Tuning Across Depths in Looped Models](https://arxiv.org/abs/2612.03067)
- [How to build and train your recurrent-depth model: A fixed-point perspective](https://arxiv.org/abs/2611.31513)
- [Loop Before You Leap: What Recurrent Depth Can and Cannot Buy in Data-Limited Pretraining](https://arxiv.org/abs/2611.06206)
- [Architectures and KV Replay for Depth-Recurrent Language Models](https://arxiv.org/abs/2611.19446)
- [Breaking the KV Cache Bottleneck in Looped Transformers with Shared Token Latents](https://arxiv.org/abs/2611.39694)
- [Late Entry in Looped Language Models](https://arxiv.org/abs/2611.24576)
- [Speculative Loop: An Empirical Analysis of Draft Depth for Loop Transformers](https://arxiv.org/abs/2612.00989)
- [LoopTransX: Lossless Acceleration of Looped Transformer Decoding on Mobile NPUs](https://arxiv.org/abs/2612.08874)
- [RAMP: Recurrent Adaptive Mixed Precision for Efficient Prefill in Recurrent-Depth Language Models](https://arxiv.org/abs/2610.13041)
