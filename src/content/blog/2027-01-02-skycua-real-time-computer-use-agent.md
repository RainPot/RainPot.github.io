---
title: "阿里 SkyCUA 论文与源码深拆：一步前向点击、隐状态推理蒸馏与快慢双速协作，离真正的实时 CUA 还差什么？"
description: "结合 arXiv:2612.48821v1 论文原文与 Accio-org/SkyCUA 开源代码，逐层拆解阿里 Accio 团队联合上交、宁波东方理工与中科院自动化所推出的实时计算机操控框架 SkyCUA：还原冻结 VLM 底座上的双向前缀与思考槽、有符号注意力融合与 8×8 局部偏置头、动作前隐状态蒸馏、四重门控与单步计划交接、vLLM 同权重共享与视觉 LRU 缓存，并与 OpenAI Skydive 在反应速度、连续追踪、长程任务与单屏精定位上做逐项边界审计。"
date: "2027-01-02"
tags: ["GUI Agent", "Computer Use", "SkyCUA", "阿里巴巴", "实时交互", "快慢双速", "推理蒸馏", "论文解读"]
draft: false
featured: true
readingTime: 20
---

前两周我们刚拆完 OpenAI 的 [Skydive](/blog/2026-12-15-skydive-video-stream-gui-agent-architecture/) 以及开源界的 [opensky / freefall / MiniSkydive](/blog/2026-12-17-open-source-skydive-alternatives-deep-dive/)。那条路线解决 GUI Agent 太慢的办法，是把「回合制截屏」改成「WebRTC 连续视频流 + 增量 KV-Cache + 极简文本行 DSL」，但模型输出动作本身仍然要一个 Token 一个 Token 往外吐。

2026 年 12 月 30 日，阿里巴巴 Accio 团队联合上海交通大学、宁波东方理工大学和中科院自动化所，在 arXiv 放出了一篇走**另一条减延迟路线**的论文 **[SkyCUA: Towards Real-Time Computer-Use Agents](https://arxiv.org/abs/2612.48821)**（`arXiv:2612.48821v1`，14 页，次日开源代码仓 [Accio-org/SkyCUA](https://github.com/Accio-org/SkyCUA)、27B 权重与训练数据集 [Accio-Lab/skycua](https://huggingface.co/collections/Accio-Lab/skycua)）。

如果说 Skydive 动的是“交互协议和流式感知”，SkyCUA 动的就是“**动作解码方式本身**”。

传统基于 VLM 的计算机操控代理（CUA）卡在一个很具体的两难里：每点一次鼠标前先吐几百个推理 Token，单步动辄 2–3 秒，移动目标早跑了、多步任务也拖得很久；但只要把显式推理一关，直接让底模自回归吐坐标，决策质量立刻滑坡——论文实测在 `Qwen3.8-27B` 上关闭推理，**WebArena-282 完成率直接从 `54.26%` 掉到 `40.78%`**（掉了整整 `13.48` 个百分点），ScaleWoB-162 也从 `77.78%` 跌到 `60.49%`。

SkyCUA 的解法非常直接：**在同一份完全冻结的 VLM 底座上同时跑“一步前向快路径”和“原生显式慢路径”。** 常规动作不再自回归解码文本坐标，而是通过 8 个可学习思考槽、轻量 LoRA、有符号注意力融合和 `8×8` 局部偏置头，在一遍前向传播里直接算出操作类型和像素点；推理能力通过“动作前隐状态蒸馏”压进快路径的动作槽；真遇到高不确定度或操作卡死，再切回原版冻结底模跑 1 步显式思考、留下一段短计划，下一帧立刻交回快路径继续干活。

把 14 页论文和 `Accio-org/SkyCUA` 仓库里的模型、路由、训练配方和 vLLM 推理引擎全部通读核对一遍后，先给四个核心判断：

1. **它证明了“去自回归一步点击 + 按需慢思考”在常规交互任务上能同时拿到提速和涨分。** 在 `Qwen3.8-27B` 上，SkyCUA 在 OSWorld-50（`57.62% → 65.62%`，`4.04×`）、WebArena-282（`54.26% → 62.77%`，`4.09×`）和 ScaleWoB-162（`77.78% → 84.57%`，`4.34×`）三个跨平台基准上全部跑出 **4 倍提速外加 6.8–8.5 个百分点反超**；而在反应点射类任务上，SkyCUA-9B 把 Aim Trainer 延迟从原生慢思考的 `2,091 ms` 压到 `208.3 ms`，Click Grid 达到 `558` 次/分，是 OpenAI Skydive（`153` 次/分）的 `3.65×`。
2. **源码里藏着比论文正文更实在的工程取舍，而且直接踩中了落地痛点。** 翻开 `serving/policy.py`、`tools/evaluate_dynamic.py` 和 `vllm_unified/` 会发现：这套系统并不是靠某一个公式单点取胜，而是把“完成态强复核但刻意放行不可行态”“帧字节未变 + A-B-A-B 振荡停滞检测”“32 帧 SHA-256 视觉特征 LRU 缓存 + 分桶 CUDA Graph 预填充”串到了一起；长历史回放（80–99 步）仅靠服务层优化就能在预测完全不变的前提下再提速 `3.38×`（9B）和 `3.56×`（27B）。
3. **论文没有遮掩失速边界，恰恰画出了 SkyCUA 与 Skydive 两条路线的分水岭。** 一旦进入需要持续感知运动轨迹的 **Skydive-Arena（Visual-3）**，SkyCUA-9B 只拿到 `76.7`、27B 只有 `45.0`，被全双工视频流路线 Skydive 的 `807.3` 拉开超过一个量级；在需要硬截止时间接球的 Bounce Catch 上，27B 因 `315 ms` 延迟直接跌到 `0.03`；在需要长链路逻辑演绎的 **WebGames-22** 上，9B 和 27B 均输给原生慢思考（`-4.54 pp` / `-9.09 pp`）；在密集小图标静态定位 **ScreenSpot-Pro** 上，9B 也掉了 `10.25 pp`（不过 27B 基本追平到 `-0.07 pp`）。
4. **审读论文 v1 还要留心三笔没摊开的账。** 第一，论文 v1 **没有给出核心模块消融表**，无法定量拆出 Stage 3 隐状态蒸馏、有符号注意力和 Stage 4 慢路由各自贡献了多少分；第二，双向 prefix 注意力让新帧会改写旧 Token 表征，当前无法像因果模型那样精确复用跨步解码器 KV-Cache；第三，代码里已经写好了 8/11/14 维学习型路由门的特征接口，但正式配方依然靠固定阈值（`entropy_threshold = 0.8`）和停滞规则触发慢路径。

下面按“问题定义 → 一步前向架构 → 四阶段训练与隐状态蒸馏 → 运行时路由与 vLLM 同权重源码拆解 → 实验结果与失速点 → 与 Skydive 对照及工程启示”把论文和代码完整拆开。

## 目录

- [一、为什么实时 CUA 绕不开“快慢两难”，以及 SkyCUA 选了哪条路](#一为什么实时-cua-绕不开快慢两难以及-skycua-选了哪条路)
- [二、统一双速架构：同一份冻结权重，如何一步前向产出像素级点击](#二统一双速架构同一份冻结权重如何一步前向产出像素级点击)
  - [2.1 冻结底座、思考槽初始化与 LoRA 挂载位置](#21-冻结底座思考槽初始化与-lora-挂载位置)
  - [2.2 粗定位：有符号注意力融合（Signed Attention Fusion）](#22-粗定位有符号注意力融合signed-attention-fusion)
  - [2.3 精定位：Merger 前 2×2 特征与 8×8 局部偏置头](#23-精定位merger-前-22-特征与-88-局部偏置头)
- [三、四阶段课程训练与动作前隐状态蒸馏](#三四阶段课程训练与动作前隐状态蒸馏)
  - [3.1 从定位到协作的完整训练配方（论文 Table 1 + 源码核对）](#31-从定位到协作的完整训练配方论文-table-1--源码核对)
  - [3.2 Stage 3 推理内化：为什么只对齐“动作前最后一个状态”](#32-stage-3-推理内化为什么只对齐动作前最后一个状态)
  - [3.3 Stage 4 快慢协作：跟计划走与脱计划蒸馏](#33-stage-4-快慢协作跟计划走与脱计划蒸馏)
- [四、运行时门控路由与 vLLM 同权重推理引擎（源码实证）](#四运行时门控路由与-vllm-同权重推理引擎源码实证)
  - [4.1 四重升级门控与一个反直觉的源码特例](#41-四重升级门控与一个反直觉的源码特例)
  - [4.2 单副本共享权重、视觉 LRU 缓存与 CUDA Graph 回放](#42-单副本共享权重视觉-lru-缓存与-cuda-graph-回放)
- [五、实验结果全拆：快在哪里、赢在哪里、又在哪四处露底](#五实验结果全拆快在哪里赢在哪里又在哪四处露底)
  - [5.1 实时反应与 60 FPS 街机：点射赢过 Skydive，连续追踪被反杀](#51-实时反应与-60-fps-街机点射赢过-skydive连续追踪被反杀)
  - [5.2 长程多步任务：6/8 胜出，为什么 27B 收益远大于 9B](#52-长程多步任务68-胜出为什么-27b-收益远大于-9b)
  - [5.3 单屏静态精定位：离散网格在密集小图标上的代价](#53-单屏静态精定位离散网格在密集小图标上的代价)
- [六、把 SkyCUA 放回 Skydive 坐标轴：双路线对照、审读缺口与落地启发](#六把-skycua-放回-skydive-坐标轴双路线对照审读缺口与落地启发)
  - [6.1 两条实时路线不是替代，而是正交的减延迟维度](#61-两条实时路线不是替代而是正交的减延迟维度)
  - [6.2 审读 v1 论文必须看到的三个缺口](#62-审读-v1-论文必须看到的三个缺口)
  - [6.3 对桌面与移动端（Mobile QA）落地的四条直接启发](#63-对桌面与移动端mobile-qa落地的四条直接启发)
- [七、源码阅读索引与总结](#七源码阅读索引与总结)
- [参考链接](#参考链接)

---

## 一、为什么实时 CUA 绕不开“快慢两难”，以及 SkyCUA 选了哪条路

把一个 GUI Agent 放到真实桌面、网页或实时游戏里跑，延迟首先卡在自回归解码上。即便底模已经看懂了屏幕，传统写法也得按顺序生成一整段 `<think>...</think>`，再一个字符接一个字符把 `click(x, y)` 吐出来。

![论文原图 Fig. 1：自回归 Agent 与 SkyCUA 的动作延迟对比。上方自回归代理逐 Token 生成推理与 click(x, y) 导致错失移动靶标；下方 SkyCUA 仅通过单次前向传播即可完成点击，并在不确定或受阻时按需触发显式思考；底部给出 SkyCUA-9B 在 Aim Trainer（208.3 ms）和 Click Grid（558 clicks/min）上的实测指标](/images/skycua-real-time-cua/paper-fig1-action-latency.png)

*图 1（论文 Fig. 1 原图）：自回归解码与一步前向动作的延迟差异。重点看中间那条虚线支路 `Reason if uncertain or stuck`——SkyCUA 并不是要彻底消灭显式推理，而是把默认路径改成“先一遍前向打出去”，只在卡住或拿不准时绕回慢思考。*

这里真正麻烦的不是“怎么把点击变快”，而是**怎么把点击变快的同时不把脑子扔掉**。论文在 Section 1 和 Section 3 拆出了三个逐级递进的难点：

1. **单遍前向要同时做对“做什么”和“点在哪”**：不能像某些离散决策模型（如 Jev）那样预先穷举所有候选项，因为 GUI 控件坐标随页面动态变化，而且还要兼容 `type`、`open_app` 这类开放式文本参数。
2. **只学专家动作标签，学不到“为什么选它不选隔壁”**：论文举了个很贴切的例子——“把三月份发票下载成 PDF”。页面上 12 月、1 月、2 月、3 月四行右侧各有一个一模一样的下载图标，只给坐标监督很难告诉快模型为什么要点第三行；单步视觉推理必须以某种形式传给快路径，又不能靠推理时吐文字实现。
3. **跨屏幕的策略延续和死循环脱困**：点开菜单后几步再选 PDF，或者连点八个文件才意识到该按 `Ctrl+A`，靠单步直觉搞不定，必须有跨步计划和临时接管机制。

基于这三个问题，SkyCUA 选用了两个不同定位的混合架构 VLM 底座做验证（均属于 Qwen3.5/3.8 系列的「Gated DeltaNet 线性注意力 + 全注意力」混合解码器结构）：

| 模型规格 | 冻结底座 | 底座定位 | 解码器层数 / 隐藏维 | 全注意力层数与空间图数 |
| --- | --- | --- | :---: | :---: |
| **SkyCUA-9B** | `UI-Venus-2-9B` | 经过 GUI 后训练的专用 VLM | `32` 层 / `4,096` | `8` 层 × `16` 头 = **`128`** 张 |
| **SkyCUA-27B** | `Qwen3.8-27B` | 通用视觉语言大模型 | `64` 层 / `5,120` | `16` 层 × `24` 头 = **`384`** 张 |

（注：在开源仓库 `scripts/launch.py` 与 `src/skycua/qwen4_moe_backbone.py` 中，代码还预留了对 `Agent-Venus-35BA3B` MoE 底座的适配，但论文与本次公开的 Checkpoint 聚焦在 9B 和 27B 两个稠密底座。）

---

## 二、统一双速架构：同一份冻结权重，如何一步前向产出像素级点击

SkyCUA 整个架构最省心也最克制的设计，是**绝不动原版 VLM 的任何一份基础权重**。同一份权重驻留在显存里，只通过开关 LoRA、增删槽位和切换注意力掩码，在快慢两条路径之间瞬时切换。

![论文原图 Fig. 3：SkyCUA 一步前向点击预测架构。左侧展示视觉编码器 ViT、目标与历史上下文、8 个思考槽和 1 个动作槽通过挂有 LoRA 的冻结 VLM 输出共享动作状态 h（含双向前缀掩码示意）与按需调用的文本 LM Head；右上展示位置查询 q 结合视觉指针与有符号注意力路由完成粗 Patch 选择；右下展示融合 3×3 局部相对分与 Merger 前 2×2 ViT 特征的 8×8 偏置头精确定位 click(x, y)](/images/skycua-real-time-cua/paper-fig3-one-pass-architecture.png)

*图 2（论文 Fig. 3 原图）：一步前向点击预测全貌。读图时按“左下输入 → 中间冻结 VLM 提取 `h` 与视觉特征 → 右上选粗块（Patch selection）→ 右下 8×8 精修点（Point selection）”的顺序看；左上角 `LM head` 上标的 `On demand` 说明只有需要输入自由文本时才走自回归写字。*

### 2.1 冻结底座、思考槽初始化与 LoRA 挂载位置

在快路径上，SkyCUA 把当前高分辨率截图、任务目标、精简后的历史截屏与动作、以及（若有）上一次慢路径留下的短计划拼成输入序列，末尾接上 **8 个可学习思考槽（thinking slots，Stage 1–2 为 4 个）** 和 **1 个动作槽（action slot）**，走一遍前向传播，直接从最后一层解码器取出动作槽隐状态 $h_t$ 和当前屏幕所有视觉 Token 的隐状态 $F$。

看论文文字会觉得这只是几个常规组件，但翻开 `src/skycua/model.py` 和 `tools/recipe.py`，有四处工程细节非常关键：

1. **槽位不是随机高斯初始化，而是锚定在底模原有词向量流形上**：

   ```python
   # 来自 src/skycua/model.py:725-735
   self.latent_slots = nn.Embedding(max(LATENT_COUNTS), config.hidden_size, dtype=torch.float32)
   self.action_slots = nn.Embedding(1, config.hidden_size, dtype=torch.float32)
   for table, idx in ((self.latent_slots, 198), (self.action_slots, 58)):
       source = emb[idx].detach().cpu().float()
       rms = source.square().mean().sqrt()
       noisy = source + .01 * rms * torch.randn(table.weight.shape, generator=rng)
       table.weight.copy_(noisy * (rms / noisy.square().mean(1, keepdim=True).sqrt()))
   ```

   这里 `198` 和 `58` 分别是词表里换行符与 `[` 的 Token ID。从底模自身嵌入出发，叠 `1%` RMS 噪声再归一回原范数，能让新增槽位从第一步训练就落在冻结 VLM 熟悉的激活尺度里，不容易把前向分布冲坏。

2. **LoRA 挂载照顾到了混合架构的特性**：在公开的 27B 配方（`tools/recipe.py` 与 `scripts/launch.py`）中，参数配置为 `--lora-rank 64 --lora-alpha 128 --lora-start-layer 12 --lora-all-full-attn`。展开到 `lora_target_names()`（`model.py:114-129`），这意味着**全网所有全注意力层的 `q/k/v/o_proj` 都会挂上 LoRA**（即便在前 12 层），而第 12 层之后同时给线性注意力 GDN 层的 `in_proj_qkv`、`out_proj` 和稠密 MLP 的 `gate/up/down_proj` 挂 LoRA。为了防止改动破坏慢路径，训练脚本还带了 `--check-native` 探针校验原版输出未漂移。

3. **双向前缀掩码的论文与代码口径差异**：论文 Section 3.1 和 Section 5 在表述时写的是“9B 快路径的全注意力层对前缀到动作槽使用双向掩码（`is_causal=False`），线性循环层和按需文本写入器保持因果”。但核对公开的 27B 训练与推理源码（`tools/recipe.py:40`、`scripts/launch.py:256`、`vllm_overlay/qwen35_fast.py:109`）可以确认，**公开版 27B 从 Stage 2 开始同样启用了 `--prefix-bidir`**。让视觉 Token 在全注意力层里直接看到任务指令和思考槽，能把跨模态交互一次做透，不过这个设计也在推理缓存上埋下了代价（后面第四节详拆）。

4. **17 类结构化动作头 + 按需因果写字 + `anchor_kl` 防漂移**：在 `src/skycua/unified_actions.py` 里，动作空间 `OP_NAMES_V4` 共包含 17 种操作（`click`、`double_click`、`right_click`、`long_press`、`hover`、`drag`、`scroll`、`type`、`key`、`hotkey`、`navigate_back`、`navigate_home`、`open_app`、`wait`、`done`、`fail`、`triple_click`），推理时按平台能力做掩码过滤。按键、组合键、滚动方向、滚动幅度（1–8）和输入框标记（`clear`、`enter`、`select`）全部由轻量线性头从 $h_t$ 直接分类；**只有 `type` 的文本内容和 `open_app` 的应用名**，才会复用当前前缀缓存调用冻结的 `lm_head` 做因果续写（上限 `96` tokens）。为了防止挂了 LoRA 之后把底模的写字分布带偏，`scripts/train_skycua.py` 里专门加了 `anchor_kl_weight = 0.25`，拿原始无 LoRA 底模在动作槽附近的 logits 做 KL 锚定。

### 2.2 粗定位：有符号注意力融合（Signed Attention Fusion）

拿到动作状态 $h_t$ 和预测出的操作类型 $o$ 后，SkyCUA 把操作嵌入加到动作状态上，构成位置查询向量 $q = h_t + e_o$，然后分两条支路给当前屏幕上的每一个视觉 Patch $j$ 打分：

$$
s_j = \gamma\,\mathrm{Pointer}(q, F_j) + \sum_{m} w_m(q)\,z_{mj}, \qquad p_j = \mathrm{softmax}(s)_j
$$

这条式子（论文 Eq. 1）看起来短，其实把 VLM 内部原本白白算完就丢掉的空间信息榨得很干净：

- **左支路（Visual Pointer）**：`PointerHead` 对 $q$ 和视觉 Patch 特征 $F_j$ 做 `LayerNorm → Linear(hidden, 512)` 缩放点积，再乘一个可学习标量 $\gamma$。
- **右支路（Signed Attention）**：`ActionAttention`（`model.py:194-243`）直接在每个全注意力层的 `q_norm` 和 `k_norm` 上挂前向 Hook，**完全复用解码器已经算好的归一化 Q 和 K，零额外投影开销**。套上 Qwen 的 M-RoPE 后，只算动作槽查询对当前帧图像键的缩放点积，在 9B 上直接捞出 `128` 张空间热力图，在 27B 上捞出 `384` 张。随后用 `standardize_maps` 把每个头 $m$ 跨 Patch 标准化成 z-score $z_{mj}$（方差下限钳制在 `1e-2`，防止平坦注意力头被噪声放大）。

最巧妙的一笔在于路由权重 $w_m(q)$ 允许**取正也允许取负**：

```python
# 来自 src/skycua/model.py:276-288
class SignedAttentionRouter(nn.Module):
    def __init__(self, hidden: int, head_count: int):
        super().__init__()
        self.prior = nn.Parameter(torch.zeros(head_count))
        self.norm = nn.LayerNorm(hidden)
        self.route = nn.Linear(hidden, head_count, bias=False)
        nn.init.zeros_(self.route.weight)
        self.cond_scale = nn.Parameter(torch.tensor(.05))

    def forward(self, h: Tensor, z_maps: Tensor) -> Tensor:
        weights = self.prior + self.cond_scale * self.route(self.norm(h))
        return weights @ z_maps
```

回到图 2 右上角的发票示例就能立刻看懂正负号的作用：普通视觉指针很容易同时高亮“Mar”文字和右侧的下载图标；有符号路由则可以给关注图标的注意力头赋**正权重**，给关注月份文本标签的头赋**负权重**（图 2 中 `Mar` 位置上的红色负抑制块），把干扰峰直接按下去。同时，得到的概率分布 $p_j$ 还是天然的空间不确定度探测器——多个候选块难分伯仲时，它的熵会立刻抬高，后面门控就能接住。

### 2.3 精定位：Merger 前 2×2 特征与 8×8 局部偏置头

Qwen 系列 VLM 会把视觉编码器输出的 `2×2` 个 `16×16` 像素块合并成一个视觉 Token，也就是说每个 Patch $j$ 在缩放后的截图上对应一块 **`32×32` 像素**的区域。在密集工具栏或小复选框上，只点 Patch 中心远远不够准。

SkyCUA 的精修做法很务实，没有把全图拉回高分辨率解码，而是**只对胜出的那 1 个 `32×32` Patch 做局部放大**（`OffsetHeadV2`，`model.py:372-403`）：

1. 从视觉编码器最后一层（Layer 27）在 `2×2` Merger 之前的隐状态里，按索引捞出该胜出块对应的 **4 个 `1,152` 维细粒度子块特征**；
2. 把这 4 个子块特征，和位置查询 $q$、胜出块语言特征、胜出块周围 **`3×3` 邻域的标准化注意力图**、以及 **`3×3` 邻域相对胜出块的分数差**（差值钳制在 `[-10, 10]`，越界邻域补零）拼起来送进融合层；
3. 输出端不直接硬拍 64 分类，而是采用“**横纵可分解 + 联合残差**”结构：网格 $(u, v) \in \{0,\dots,7\}^2$ 的得分写成 $a_u + b_v + r_{uv}$（对应 `ox(8)`、`oy(8)` 与零初始化的 `res64(64)`）。

选中 `8×8` 格点之一并返回其中心坐标后，沿每个坐标轴的间距降到了 **`4` 像素**——只要落对格点，量化误差不超过 **`2` 像素**。如果是 `drag` 操作，终点查询还会加上起点胜出块特征的低秩投影（`start_projection`），单独走指针支路选终点块并共享同一个偏置头。

---

## 三、四阶段课程训练与动作前隐状态蒸馏

把快路径的头接上只是搭好了架子，真正决定它能不能扛住多步复杂任务的是四阶段渐进训练，尤其是 Stage 3 的隐状态蒸馏和 Stage 4 的协作对齐。

![论文原图 Fig. 2：SkyCUA 四阶段训练课程总览。从左到右依次为 Stage 1 空间定位（4 思考槽 + 空间头）、Stage 2 快动作建模（激活 LoRA、覆盖多平台结构化动作）、Stage 3 推理内化（冻结慢教师带推理输出动作前状态，对齐无推理的 8 槽快路径状态）以及 Stage 4 快慢协作（慢策略单步接管并传递短计划，配合可选的有/无计划双视图对齐）](/images/skycua-real-time-cua/paper-fig2-four-stage-training.png)

*图 3（论文 Fig. 2 原图）：四阶段课程演进。注意横向贯穿中间的浅蓝长条——所有阶段共享同一根冻结底模，只有 Stage 1 先单独把空间头训稳，Stage 2 起挂上 LoRA，Stage 3 把思考槽从 4 个扩到 8 个并接进慢教师隐状态对齐，Stage 4 把时间跨度拉长到多步交接。*

### 3.1 从定位到协作的完整训练配方（论文 Table 1 + 源码核对）

论文正文 Table 1 概括了四个阶段的监督来源与预测目标，但没有写学习率、步数和 Stage 4 的子阶段拆分。核对开源仓的 `docs/runbook.md`、`tools/recipe.py` 和 `scripts/launch.py` 后，完整的 **SkyCUA-27B** 端到端训练配方如下：

| 训练阶段 | 核心监督来源与样本量 | 思考槽 / 帧数 | LoRA 与关键超参（8 卡） | 这一步解决什么问题 |
| --- | --- | :---: | --- | --- |
| **Stage 1**<br>定位 | 目标框或无目标拒答；约 89K（88,955 行） | 4 槽 / 单帧 | 关 LoRA，仅训槽位与空间头；2,780 步 × BS 32，LR `5e-4` | 把粗块选择、8×8 精修和控件缺失拒答训稳 |
| **Stage 2**<br>动作 | 桌面/网页/移动多端示范；96,000 曝光 | 4 槽 / 多帧 | 开 LoRA（`r=64, α=128`）+ `prefix_bidir`；3,000 步 × BS 32，LR `1e-4` / Router `2e-3` | 打通 17 类结构化动作与按需写字，替换自回归坐标 |
| **Stage 3**<br>内化 | 动作 + 慢教师边界状态；71,827 行（39,612 行含教师） | **8 槽** / ≤ 3 帧 | LR `3e-5` / Router `5e-4`；2,300 步 × BS 32 | 把单步显式思考的决策表征压进快动作槽 $h_t$ |
| **Stage 4a**<br>交接 | 慢介入后的成功恢复轨迹与短计划（≤ 384 tok） | 8 槽 / **≤ 10 帧** | 800 步 × BS 32，LR `2e-5`，**`recovery_loss_weight=2.0`** + 混合历史帧丢弃 | 教快路径读懂上次慢路径留下的短计划并按新画面落地 |
| **Stage 4b**<br>协作 | 协作微调（含可选有/无计划双视图对齐） | 8 槽 / ≤ 10 帧 | 150 步 × BS 64，LR `2e-5`，产出公开版 `step-150` 权重 | 兼顾长历史协作执行与保持单屏基础定位精度 |

公开版 27B 配方中，所有阶段统一开启 `--offset-l1-weight 1.0`（对 `8×8` 偏置期望坐标加 `beta=0.1` 的 Smooth L1）和 `--anchor-kl-weight 0.25`，并且每个阶段数据都绑定了 SHA-256 与泄露审计校验（`scripts/launch.py` 与 `configs/stages.json`）。这套工程纪律比许多只放模型推理脚本的论文仓扎实得多。

### 3.2 Stage 3 推理内化：为什么只对齐“动作前最后一个状态”

如果把隐状态蒸馏做成“逐 Token 对齐一整段思维链”，立刻会撞上两个坑：不同题目的推理长度从 20 个词到 800 个词不等，快路径固定的 8 个思考槽根本对不齐；而且很多推理词句只是语言废话，并不直接决定鼠标落点。

SkyCUA 的切入点非常干净：**不管慢教师前面写了多长的 `<think>...</think>`，它只取动作命令第一个 Token 之前的那个隐状态向量 $h_s(x_t, r_t)$。**

```python
# 来自 src/skycua/teacher_boundary.py:30-61（精简）
with torch.no_grad(), model.native_route():
    result = model.base.model(
        input_ids=teacher_prompt.input_ids,
        attention_mask=teacher_prompt.attention_mask,
        pixel_values=teacher_prompt.pixel_values,
        image_grid_thw=teacher_prompt.image_grid_thw,
        mm_token_type_ids=teacher_prompt.mm_token_type_ids,
        use_cache=False, return_dict=True,
    )
    hidden = result.last_hidden_state[0, boundary_pos]
return hidden.detach().float().clone()
```

这个 `boundary_pos` 向量有两个好处：第一，它**维度恒定**（9B 为 `4,096`，27B 为 `5,120`），跟思维链长度无关；第二，它是慢教师读完屏幕和全部推理之后、即将吐出动作的**最终决策瓶颈**。

训练时，快路径只看观测 $x_t$（**完全不看推理文本 $r_t$**），用 8 个思考槽和 1 个动作槽跑一遍前向得到 $h_f(x_t)$，所有动作头都读这个 $h_f$，损失函数把动作监督和掩码状态对齐合并成统一形式（论文 Eq. 2–3）：

$$
\mathcal{L} = \mathcal{L}_{\text{act}} + \lambda\,m_t\,D\big(v_t,\;\mathrm{sg}(u_t)\big)
$$

其中 $\mathrm{sg}$ 阻断流向慢教师的梯度，$m_t \in \{0,1\}$ 屏蔽没有教师标注的样本（27B 训练集 `71,827` 行里有 `39,612` 行带教师字段，其余行照常保留动作监督）。关于距离函数 $D$，论文 Appendix A.2 写明采用**余弦距离加上层归一化状态上的 `0.1×` 平均 Smooth L1**；在仓库 `scripts/train_skycua.py:673-678` 中则可看到余弦距离 `1 - F.cosine_similarity(h.float(), boundary.detach().float(), dim=0)` 与可选软标签蒸馏 `distill()` 的配合实现。

### 3.3 Stage 4 快慢协作：跟计划走与脱计划蒸馏

单步推理内化之后，还有一类问题躲不掉：需要跨好几个页面记住“刚才要选 PDF 格式”，或者在一个死胡同里连点几次后彻底换套打法。

Stage 4 把快路径的历史视野从 `3` 帧一口气扩到 **`10` 帧**，但为了控制视觉 Token 爆炸，在 `VisualProfile`（`native_protocol.py` + `evaluate_dynamic.py`）里做了三级像素预算压缩：

- **当前帧**：最高 `2,073,600` 像素（完整 1080p 级别，承载全部候选点击块）；
- **最近 1 帧历史**：最高 `589,824` 像素；
- **更远的历史帧**：压到 `131,072` 像素，只保留页面迁移脉络。

在此基础上，Stage 4 包含两种训练信号：

1. **跟计划走（Following a plan，27B 公开版主力信号）**：收集真实双速跑出来的轨迹，重点给“慢介入帮助快路径脱困并最终成功”的恢复步加上 **`2.0×` 损失权重（`recovery_loss_weight`）**，教快路径结合上一次慢路径留下的短计划 $p_{<t}$ 在新屏幕上找准控件。
2. **脱计划双视图蒸馏（Acting without the plan，可选配对目标）**：把同一个样本 $(x_t, a_t)$ 跑两遍快路径——一遍给计划 $p_{<t}$，一遍拿掉计划——然后用**有计划时的快动作状态 $u_t = h_f(x_t, p_{<t})$ 去蒸馏无计划时的状态 $v_t = h_f(x_t)$**。前提是任务指令和保留的历史帧本身已经足够决定这一步（比如用户原始需求里早就写明“下载成 PDF”），从而进一步把原本需要慢路径提醒的跨步常识也内化回快路径。

---

## 四、运行时门控路由与 vLLM 同权重推理引擎（源码实证）

论文正文只在 Algorithm 1 给了 10 行伪代码，并在 Appendix A.2 和 B.3 简要提到了路由指标与视觉特征缓存，**没有把整套运行期门控与底层 vLLM 引擎画成结构图**。下面直接综合 Algorithm 1、Appendix A.2/B.3 以及 `Accio-org/SkyCUA` 仓库里的 `serving/policy.py`、`tools/evaluate_dynamic.py` 和 `vllm_unified/` 源码，整理出一张完整的运行时协同链路图：

![SkyCUA 运行时双速路由与 vLLM 同权重协同链路：上方三列展示 Fast Path 一步前向、policy.py 四重门控仲裁（含刻意放行 fail 的特例）与 Slow Path 单步接管及安全回退；下方四格展示 vLLM 单副本零拷贝权重共享、32 帧视觉 LRU 缓存、分桶 CUDA Graph 与双向注意力的 KV-Cache 约束](/images/skycua-real-time-cua/01-runtime-routing-and-vllm-serving.png)

*图 4（补充汇总图）：运行时控制环与底层服务引擎架构（论文未对此单独绘图，综合 Algorithm 1、Appendix A.2/B.3 与仓库核心源码整理）。看图时重点盯两处：中间列第②条对 `finished` 与 `fail` 的非对称拦截，以及底部四格如何绕开双向注意力的 KV-Cache 限制把长历史压快 3.5 倍。*

### 4.1 四重升级门控与一个反直觉的源码特例

推理循环每一步都先走 `LocalPolicy._probe` 跑一次快路径，接着按固定优先级检查四道门控（`src/skycua/serving/policy.py:513-582`）：

1. **快路径输出异常（`failure`）**：动作概率出现 NaN/Inf、解析失败，或输出了当前平台不支持的操作，直接升级慢路径。
2. **完成态强制复核（`verify_finish`）**：只要快路径提出 `finished`，门控一定拦下来并追加 `FINISH_VERIFICATION` 提示，让慢路径核对屏幕上的全部视觉证据，通过才允许结束。
   **但源码里有一条非常值得记下来的工程特例**——门控**刻意不拦截 `infeasible`（`fail`）**：
   ```python
   # 来自 src/skycua/serving/policy.py:552-558
   # Never execute an unchecked 'finished' terminal. Do NOT intercept 'infeasible':
   # Fast's infeasible detector has 92-100% precision, whereas frozen
   # native slow models (including XML schemas lacking Fail) score 0/14.
   ```
   这段注释直接暴露了真实评测踩过的坑：OSWorld-50 里有 `5` 道不可行任务，经过 Stage 1/2 拒答训练的快路径在识别“任务不可行”上精度高达 `92%–100%`，而原版冻结慢模型要么因为原生 XML 工具表里缺少 `Fail` 语义、要么倾向于强行乱试，在不可行题上直接拿到 `0/14`。如果盲目“一刀切拦截所有终止态”，反而会把高精度的不可行判定全洗成误判。
3. **进展停滞（`stall_detected`）**：由客户端统计（`tools/evaluate_dynamic.py:30-45`），只要**相邻帧字节完全相同（画面没动）**、**连续两步等效点击（坐标差 `≤ 0.025`）**，或者出现 **4 步 `A-B-A-B` 往复来回点**，哪怕快路径自己信心满满（熵很低），也会立刻强制拉慢路径救场。
4. **不确定度超阈（`score > 0.8`）**：`gate_scores`（`policy.py:135-145`）同时看操作头前两名的概率差、归一化操作熵、以及需要点击/拖拽时空间 Patch 分布的最大归一化熵，三者取最大值（默认阈值 `entropy_threshold = 0.8`）：

   $$
   \text{score} = \max\Big(1 - (p_{(1)} - p_{(2)}),\; \frac{H(p_{\text{op}})}{\log N_{\text{valid}}},\; \max_{k}\frac{H(p_{\text{patch},k})}{\log N_{\text{patches}}}\Big)
   $$

一旦命中升级条件，慢路径只接管 **1 步**。系统会在慢路径提示里拼上 `PLAN_HANDOFF`（要求在 `<think>` 内诊断阻塞、写出 3–6 步可执行短计划，并且当前只执行 Step 1；代码还提供了更紧凑的四行清单格式 `PLAN_HANDOFF_V2`：`Remaining / Subgoal / Next / Finish only when`）。执行完这一步后，下一帧自动切回快路径，并由 `_last_plan` 把最近一次慢思考截取到 `≤ 384` tokens 注入上下文。更稳妥的一点是：如果慢路径偶发输出截断或解析失败（且不是 `verify_finish`），`SlowTurn.finish` 会直接**回退到同一帧已经算好的有效快路径动作**，避免整步报错中断。

此外，`src/skycua/routing_features.py` 里已经定义好了 8 维 / 11 维 / 14 维的运行特征集（包括 `op_prob`、`patch_entropy`、`is_loop`、`plan_age_norm`、`steps_since_last_progress` 等），用于学习型路由门；但在 `LocalPolicy.__init__` 里明确写着 `"Learned gates are outside the SkyCUA recipe"`——说明学习型路由仍是后续探索方向，当前论文指标全由上述确定性规则跑出。

### 4.2 单副本共享权重、视觉 LRU 缓存与 CUDA Graph 回放

如果快慢双路径要在显存里放两份 27B 模型，部署成本直接翻倍。SkyCUA 的 `vllm_unified` 引擎在单卡上把这件事做得很干净：

- **零拷贝权重共享**：`Qwen35Backend`（`qwen35_engine.py:30-75`）关闭 vLLM v1 多进程（`VLLM_ENABLE_V1_MULTIPROCESSING=0`），以 `TP=1`、BF16 权重 + FP8 KV-Cache 拉起单个 vLLM 实例，然后通过 `self.llm.apply_model(lambda m: m)` 直接取出活模型引用交给 `Qwen35Fast`，快慢双路在进程锁保护下共用同一份显存权重（高并发场景也支持 `--fast 0 --slow 1` 拆到双卡）。
- **SHA-256 视觉特征 LRU 缓存 + 异流预缩放**：长程任务每走一步，历史窗口里多达 9 张截图其实和上一步高度重叠。`RolloutVisionCache` / `FastVision` 对预处理后的像素张量做 SHA-256 哈希，把每帧**合并后的视觉嵌入和 Merger 前的 `1,152` 维细粒度特征**一起塞进容量 `32` 帧 / `256 MiB` 的 LRU 缓存；同时把新帧的 ViT 编码丢到独立 CUDA Stream 与 CPU 拼装提示词并行，并在解码器前向运行期间提前把当前帧缩放到下一轮需要的历史分辨率（`qwen35_fast.py:165-210`）。
- **分桶 CUDA Graph 与 FLA 线性核**：`Qwen35Fast` 维护了上限 `12` 个图的 `GraphPool`，并且**只在同一个序列长度出现第二次时才触发捕获**（避免偶发历史长度白付图捕获开销），GDN 线性注意力层接入 Flash Linear Attention（`fla`），文本续写单独走 `WriterGraph`。

这套服务优化在论文 Table 5 的固定长历史回放（80–99 步轨迹，保持预测结果 100% 一致）上交出了很实在的数字：

| 模型规模 | 未优化单步回放耗时 | 优化引擎单步回放耗时 | 服务层纯加速比 |
| :---: | :---: | :---: | :---: |
| **SkyCUA-9B** | `545.1 ms` | **`161.3 ms`** | **`3.38×`** |
| **SkyCUA-27B** | `1,566.7 ms` | **`440.1 ms`** | **`3.56×`** |

这里也要把 Section 5 坦白指出的系统瓶颈点出来：**因为快路径全注意力层用了双向 prefix 掩码，新进来的一帧截图会反向改变前面历史 Token 的解码器表征，导致解码器的 KV-Cache 无法像纯因果模型那样跨轮精确复用。** 也就是说，上面 `3.38× / 3.56×` 的长历史加速靠的是**复用 ViT 视觉编码输出 + CUDA Graph 重放全量预填充**，而不是跨步增量 KV-Cache。如果历史长度再往上翻几倍，全量重新 prefill 的算力账就会重新抬头。

---

## 五、实验结果全拆：快在哪里、赢在哪里、又在哪四处露底

SkyCUA 的评测覆盖了三大场景：实时反应与街机游戏、长程多步交互、单屏静态精定位。难得的是，作者没有只挑赢的榜单放进正文，而是把输得很惨的几个场景也原样摆了出来，正好帮我们把它的能力边界画清。

### 5.1 实时反应与 60 FPS 街机：点射赢过 Skydive，连续追踪被反杀

先看 Table 2（动态反应任务与实时游戏，直接对标 OpenAI Skydive）：

| 基准任务 | 指标与方向 | OpenAI Skydive | **SkyCUA-9B** | **SkyCUA-27B** | 对比看点 |
| --- | :---: | :---: | :---: | :---: | --- |
| **Click Grid 16×16** | Clicks/min ↑ | `153` | **`558`** | `262` | 9B 达 100% 命中，为 Skydive 的 `3.65×`（原生慢思考仅 `26`） |
| **Aim Trainer** | ms/target ↓ | `504` | **`208.3`** | `315.3` | 9B 比原生慢思考 `2,091 ms` 快整整 **`10×`** |
| **Marsh Shot** | Seconds ↓ | `10.88` | **`1.25`** | `1.84` | 9B / 27B 均在 2 秒内清完 5 波（`8.70×` / `5.91×`） |
| **Reef Keeper** | Score ↑ | `0.533` | **`1.00`** | **`1.00`** | 两规格全拿满分 |
| **Bounce Catch** | Score ↑ | **`1.00`** | **`1.00`** | **`0.03`** | **失速点 ①**：27B 延迟越过接球截止线，直接崩盘 |
| **Skydive-Arena** | Visual-3 ↑ | **`807.3`** | **`76.7`** | **`45.0`** | **失速点 ②**：离散循环被流式全双工甩开一个量级 |

再看 Table 3（60 FPS 街机游戏，每局 20–25 秒，SkyCUA-9B 与同底模两种原生模式对照）：

| 60 FPS 街机游戏 | 时长 | Native Think 得分 / 单步 | Native Direct 得分 / 单步 | **SkyCUA-9B 得分 / 单步** |
| --- | :---: | :---: | :---: | :---: |
| **Whac-A-Mole** | `20 s` | `3`（`1,684 ms`） | `87`（`136 ms`） | **`99`**（**`68 ms`**） |
| **Neon Breakout** | `25 s` | `12`（`555 ms`） | `82`（`136 ms`） | **`95`**（**`68 ms`**） |
| **Fruit Blitz** | `20 s` | `0`（`6,763 ms`） | `49`（`135 ms`） | **`68`**（**`69 ms`**） |

这两张表摆在一起，物理规律非常直白：

- **只要任务本质是“出一张图 → 尽快点准当前位置”**（Click Grid、Aim Trainer、Marsh Shot、Reef Keeper、打地鼠、切水果），砍掉逐 Token 坐标解码的收益极大。SkyCUA-9B 把 60 FPS 街机的单步决策压到 **`68–69 ms`**，恰好是自回归直出（`135–136 ms`）的一半，比原生慢思考快一到两个量级。
- **但一旦环境在模型推理期间持续高速演进，离散循环的硬伤立刻暴露**：在 Bounce Catch 上，9B 的 `~208 ms` 刚好赶得上接球窗口拿满 `1.00`，27B 慢了约 `107 ms`（`315.3 ms`）就刚好越过物理截止线跌到 `0.03`；到了更考验连续视觉流追踪的 **Skydive-Arena Visual-3**，SkyCUA 哪怕 9B 也只拿到 `76.7`，远不及原生流式视频全双工的 Skydive（`807.3`）。

### 5.2 长程多步任务：6/8 胜出，为什么 27B 收益远大于 9B

回到更贴近日常办公、网页和手机 App 的长程多步基准（Table 4 与 Fig. 4），模型耗时计入了**包括慢路径介入在内的全部推理时间**（不含环境等待）：

![论文原图 Fig. 4：相对同底模原生推理的任务得分变化（纵轴，百分点）与模型耗时加速比（横轴，对数刻度）散点箭头图。蓝色上半区 6 项对比实现“更快且更准”（27B 在 WebArena +8.51 pp / 4.09×、OSWorld +8.00 pp / 4.04×、ScaleWoB +6.79 pp / 4.34×）；橙色下半区 2 项为 WebGames-22，提速但准确率低于全程原生慢思考](/images/skycua-real-time-cua/paper-fig4-score-vs-speedup.png)

*图 5（论文 Fig. 4 原图）：8 组多步基准对比的速度-准确率象限图。一眼就能看出两个趋势：蓝色方块（27B）比蓝色圆点（9B）向上跳得高得多；唯二掉到 0 线以下的橙色箭头全落在强推理游戏集 WebGames-22 上。*

把 Table 4 以及正文里补充的 Native Direct 数据收拢成同一张对照表，画面会更完整：

| 底座 / 基准 | Native Direct | Native Think | **SkyCUA（相对 Think）** | 模型耗时变化 | 加速比 |
| --- | :---: | :---: | :---: | :---: | :---: |
| **9B · OSWorld-50**（桌面） | — | 51.62% | **53.62%**（+2.00 pp） | 138.1 s → 35.1 s | **3.93×** |
| **9B · ScaleWoB-162**（移动网页） | 61.73% | 74.07% | **77.78%**（+3.71 pp） | 18.73 s → 2.78 s | **6.74×** |
| **9B · WebArena-282**（网页） | 41.49% | 55.32% | **58.16%**（+2.84 pp） | 38.77 s → 21.2 s | **1.83×** |
| **9B · WebGames-22**（解谜） | 36.36% | **45.45%** | 40.91%（−4.54 pp） | 217.2 s → 31.4 s | **6.92×** |
| **27B · OSWorld-50**（桌面） | — | 57.62% | **65.62%**（+8.00 pp） | 307.1 s → 75.9 s | **4.04×** |
| **27B · ScaleWoB-162**（移动网页） | 60.49% | 77.78% | **84.57%**（+6.79 pp） | 35.74 s → 8.23 s | **4.34×** |
| **27B · WebArena-282**（网页） | 40.78% | 54.26% | **62.77%**（+8.51 pp） | 134.0 s → 32.8 s | **4.09×** |
| **27B · WebGames-22**（解谜） | 40.91% | **63.64%** | 54.55%（−9.09 pp） | 687.4 s → 151.8 s | **4.53×** |

这组数字里有三点非常值得细嚼：

1. **为什么 SkyCUA 能反向超过“每步都慢思考”的原生底模？** 乍看有点反直觉——慢思考每步都给了最多算力，怎么反而低了 `6.8–8.5 pp`？结合论文与代码，原因来自两头：一方面，Stage 1–4 拿桌面、网页和移动三端高质量轨迹与教师边界状态做了专项微调（原版 `Qwen3.8-27B` 只是通用 VLM，并没有针对 GUI 动作分布和不可行拒答做过定向强化）；另一方面，慢路径在 `skycua_dual` 里有完成态复核、停滞纠偏和 `PLAN_HANDOFF` 策略转向机制。论文 Section 4.5 举了一个桌面真实案例：任务要求选中全部 `27` 个条目，快路径笨拙地逐个点了 `8` 个后触发慢介入，慢路径直接切策略敲了一个 **`Ctrl+A`** 一步搞定。
2. **27B 的相对涨幅（`+6.79` 到 `+8.51 pp`）明显甩开 9B（`+2.00` 到 `+3.71 pp`）**：因为 `UI-Venus-2-9B` 本身已经做过 GUI 专项后训练，常规能力已经比较紧；而 `Qwen3.8-27B` 是通用强底模，潜藏的视觉语义与策略推理上限更高，快路径蒸馏加双速协作把它在 GUI 场景里的空间发挥了出来。
3. **失速点 ③——WebGames-22 为什么两头都输给原生慢思考？** WebGames-22 里的很多网页拼图、密码锁和规则解谜，几乎每一步都需要显式枚举状态和长链路逻辑演绎。快路径哪怕把思考槽加到 `8` 个，单遍前向的计算深度仍然是常数级，装不下动态变长的多步搜索；虽然它仍然比 Native Direct 多解出 1–3 题且快了 `4.53×–6.92×`，但总题数还是少于全程慢思考（27B 解 `12` 题 vs `14` 题，9B 解 `9` 题 vs `10` 题）。

### 5.3 单屏静态精定位：离散网格在密集小图标上的代价

在 OSWorld-G（含 `510` 条定位 + `54` 条拒答）、ScreenSpot-Pro（高分辨率专业软件密集界面）和 ScreenSpot-v2 三个单屏静态定位集上，SkyCUA 只跑快路径，直接对比同底模的 Native Direct（Table 6）：

| 底座 / 基准 | Native Direct | **SkyCUA（$\Delta$）** | 单例耗时变化 | 加速比 |
| --- | :---: | :---: | :---: | :---: |
| **9B · OSWorld-G** | **74.29%** | 65.60%（−8.69 pp） | 461 ms → 121 ms | **3.81×** |
| **9B · ScreenSpot-Pro** | **70.84%** | 60.59%（−10.25 pp） | 618 ms → 213 ms | **2.90×** |
| **9B · ScreenSpot-v2** | **96.15%** | 94.10%（−2.05 pp） | 535 ms → 186 ms | **2.88×** |
| **27B · OSWorld-G** | **70.39%** | 69.15%（−1.24 pp） | 915 ms → 287 ms | **3.19×** |
| **27B · ScreenSpot-Pro** | **66.86%** | 66.79%（−0.07 pp） | 1,146 ms → 528 ms | **2.17×** |
| **27B · ScreenSpot-v2** | **96.54%** | 94.50%（−2.04 pp） | 1,055 ms → 485 ms | **2.18×** |

这里呈现出**失速点 ④** 和一个非常关键的尺度规律：

- 全部 6 项单屏对比里，SkyCUA 快了 `2.17×–3.81×`，但**没有任何一项精度超过原生直出**。这说明把连续文本坐标离散化成“先选 `32×32` 粗块、再在 `8×8` 格点里选中心”，在单帧静态精细点击上确实要付一点定位精度税。
- 不过随着模型放大，这笔税迅速缩水：在最苛刻的高密专业界面 **ScreenSpot-Pro** 上，9B 惨掉 **`10.25 pp`**，而 27B 把差距直接收窄到几乎可以忽略的 **`0.07 pp`**（`66.86% → 66.79%`），同时保留了 `2.17×` 加速；OSWorld-G 的掉点也从 `−8.69 pp` 缩到 `−1.24 pp`。384 个全注意力头与 `5,120` 维动作表征，显然比 9B 的 128 个头更能扛住密集小控件的区分压力。

---

## 六、把 SkyCUA 放回 Skydive 坐标轴：双路线对照、审读缺口与落地启发

论文没有把动态游戏、多步任务、单屏定位和两种实时路线的边界放到同一张表里收拢。下面结合我们前几周拆过的 [OpenAI Skydive](/blog/2026-12-15-skydive-video-stream-gui-agent-architecture/)，用一张汇总图把两条技术路线的能力错位和论文 v1 的证据缺口一次理清：

![实时 CUA 双路线对照（SkyCUA vs Skydive）与边界审计：上方矩阵按交互机理、离散点射、连续追踪、常规多步、强推理游戏与单屏精定位六个维度并排比对 SkyCUA-9B、SkyCUA-27B 与 Skydive/原生基线；下方三栏分别列出已验证的工程红利、不能忽略的真实边界与论文 v1 的审计缺口](/images/skycua-real-time-cua/02-skycua-vs-skydive-and-boundary-audit.png)

*图 6（补充汇总图）：SkyCUA 与 OpenAI Skydive 两条实时 CUA 路线的能力错位对照及边界审计（论文未对此单独绘图，综合 Table 2/4/6、Section 5 与 Appendix B.1 整理）。*

### 6.1 两条实时路线不是替代，而是正交的减延迟维度

把图 6 上半张对照表看透，就会明白为什么 SkyCUA 在 Click Grid 和 Marsh Shot 上能赢 Skydive 3–8 倍，却在 Skydive-Arena Visual-3 上输给对方十倍多：

- **SkyCUA 依然运行在离散的“观察 → 推理 → 动作”回合循环里**，它砍掉的是“**单步内部自回归吐推理与坐标 Token 的时间**”。因此，只要环境允许“拍一张照、立刻打一枪”，单步响应优势非常明显；但只要目标在推理和点击期间持续移动、需要一边看视频一边连续修正轨迹，离散循环的感知空窗就会立刻暴露。
- **OpenAI Skydive 砍掉的是“回合制截屏等待与重拼上下文的时间”**，靠 WebRTC 持续推帧、增量 KV-Cache 和客户端高频轨迹插值维持连续操控，但模型端依然在逐 Token 生成文本行动作 DSL。

换到系统架构视角看，**这两条路线其实是正交的，甚至天然互补**：理想中的下一代实时 CUA，底层传输与感知走 Skydive 式的连续帧流 + 增量缓存，动作输出端则吸收 SkyCUA 式的“结构化一步点击头 + 按需慢思考”，把“等待截图的延迟”和“解码坐标的延迟”一起压到底。

### 6.2 审读 v1 论文必须看到的三个缺口

站在工程复盘的角度，读完这篇 v1 论文和源码后，有三件事要保持清醒，不要直接把榜单数字外推过头：

1. **缺少核心模块的消融实验表**：论文提出了双向前缀、有符号注意力融合、Merger 前 `8×8` 偏置头、Stage 3 隐状态蒸馏和 Stage 4 慢计划交接五六个重要机制，但 v1 全文**没有给出一张逐项去掉模块的消融表**（比如 Stage 2 vs Stage 3 vs Stage 4 各自涨了多少分、纯快路径 vs 快慢双速在 OSWorld/WebArena 上差多少、慢路径在每个基准里实际触发了百分之多少步）。这也导致我们能确认整体系统有效，却暂时无法精确归因每个模块的边际收益。
2. **评测子集与计时口径的前提**：按 Appendix B.1–B.2 核对，OSWorld-50 是从 `cua-speedrun` 挑出的 50 题代表子集（45 可行 + 5 不可行），并非完整 369 题；WebArena-282 来自 WebArena-Infinity 的自建切分（10 个训练 App 各留出 12 题并按 Jaccard > 0.45 去重 + 3 个完全未见 App 的 162 题）；Table 3 的三款 60 FPS 街机每款只跑了 1 局（seed 42）；且 Table 4 的 `Model time` 均剔除了环境响应耗时（真实端到端加速比会被网页加载和虚拟机动画稀释）。
3. **跨步 KV 复用与学习型路由仍未打通**：论文 Section 5 已经诚实列出了后续挑战——双向注意力下怎么部分复用跨步解码器 KV-Cache、如何让模型自己学会何时该慢思考（而非硬编码 `entropy_threshold = 0.8`）、以及解冻底座联合训练快慢路径是否会损害原生推理能力。

### 6.3 对桌面与移动端（Mobile QA）落地的四条直接启发

即便不直接照搬整套四阶段训练，SkyCUA 的源码里至少有四处工程设计可以直接迁进日常桌面 Agent 或手机端自动化测试（Mobile QA）系统：

1. **单模型同权重快慢双路，比维护“一小一大两套模型”省心太多**：过去做快慢双速（如 SpeedCUA）经常要同时部署一个 7B 执行器加一个 72B 监督器，不仅显存吃紧，两套模型的视觉理解口径和坐标坐标系还不对齐。冻结底座 + LoRA 快路径把两套能力揉进同一份显存权重，对单卡或低成本私有化部署极其友好。
2. **“终止态强复核、不可行态差异化放行”可以直接抄进 Harness**：把 `verify_before_finish` 和 `stall_detected`（连续帧哈希不变 + 等效点击坐标容差 `0.025` + `A-B-A-B` 振荡检测）做成通用控制器，能在不增加常规步延迟的前提下大幅减少“提前假完工”和“原地死点”两类最高频线上故障；同时，不要盲目假设慢模型在所有判断上都比专项微调的快头准（`fail` 的 `92–100%` vs `0/14` 就是活生生的反例）。
3. **分层历史帧分辨率 + 视觉特征 LRU 缓存立竿见影**：移动端和桌面长任务动辄 20–50 步，把远历史压到 `131K` 像素、近历史保留 `590K`、当前帧给足 `2.07M`，再给重复进入上下文的历史截图套一层基于像素哈希的 ViT 特征缓存，哪怕不改模型结构也能把长轨迹预填充延迟压掉一大截。
4. **动作前隐状态蒸馏是一条值得跟进的垂类提速思路**：在垂直 App 业务流（如固定电商下单、固定 QA 回归路径）里，业务模型往往需要懂不少规则判断，但线上又扛不住每步 3 秒的 CoT 延迟。把长思维链的最终决策点压缩进固定大小的隐状态向量，比生硬截断 CoT 或强行 SFT 无思考标签要稳得多。

---

## 七、源码阅读索引与总结

如果想进一步复现训练、本地拉起服务，或者抽取其中的快慢路由和 vLLM 同权重改造，可以按下面顺序直接翻 `Accio-org/SkyCUA`：

| 阅读顺序 | 仓库路径 | 核心职责与看点 |
| :---: | --- | --- |
| 1 | `src/skycua/model.py` | 思考槽初始化、`lora_target_names`、`ActionAttention` Hook、`SignedAttentionRouter`、`OffsetHeadV2` |
| 2 | `src/skycua/unified_actions.py` / `unified_agent.py` | 17 类动作协议、`UnifiedHeads`、按需因果文本写入器 `_write` 与 `RolloutVisionCache` |
| 3 | `src/skycua/teacher_boundary.py` / `scripts/train_skycua.py` | Stage 3 慢教师边界隐状态提取、`anchor_kl`、`offset_smooth_l1` 与 `recovery_loss_weight` |
| 4 | `tools/recipe.py` / `scripts/launch.py` | 27B 完整五子阶段（含 `handoff` + `collaboration`）超参与数据 SHA-256 校验 |
| 5 | `src/skycua/serving/policy.py` / `tools/evaluate_dynamic.py` | `LocalPolicy._probe` 四重门控、`gate_scores`、`verify_finish` 特例、停滞与振荡检测 |
| 6 | `src/skycua/serving/vllm_unified/qwen35_engine.py` / `vllm_overlay/qwen35_fast.py` | `apply_model` 零拷贝权重共享、双 CUDA 流视觉缓存、分桶 CUDA Graph 与 `fla` GDN 加速 |

**总结**

SkyCUA 给实时计算机操控提供了一条清晰、克制而且真正跑通了开源交付的工程路线：不改原版 VLM 的一比特基础权重，靠 8 个思考槽、有符号注意力融合和 `8×8` 局部偏置头把单步点击压缩成一遍前向传播；靠动作前隐状态蒸馏把单步推理装进固定向量；靠四重确定性门控与 1 步短计划交接兜住卡死和复杂转向；再靠视觉 LRU 缓存和 CUDA Graph 压低长历史开销。

它没有一夜之间取代连续视频流全双工路线——在 Skydive-Arena 的十倍差距、WebGames-22 的解谜掉点、27B 在 Bounce Catch 上的物理截止线失守，以及双向注意力对跨步 KV-Cache 的制约，都清清楚楚摆在那里。但在桌面、网页和移动网页这些今天最主流的多步 GUI 场景里，SkyCUA 已经证明了一件很实在的事：**让常规点击跳过自回归解码、只在需要时唤醒同一颗底座慢思考，不仅能把推理时间压到四分之一，还能顺手把任务完成率再往上抬一截。**

---

## 参考链接

- 论文原文：[SkyCUA: Towards Real-Time Computer-Use Agents (arXiv:2612.48821v1)](https://arxiv.org/abs/2612.48821) / [PDF 版](https://arxiv.org/pdf/2612.48821)
- 项目主页：[accio-org.github.io/SkyCUA](https://accio-org.github.io/SkyCUA)
- 官方开源代码仓：[github.com/Accio-org/SkyCUA](https://github.com/Accio-org/SkyCUA)
- 模型权重与数据集：[huggingface.co/collections/Accio-Lab/skycua](https://huggingface.co/collections/Accio-Lab/skycua)
- 本站相关延展阅读：
  - [从 OpenAI Skydive 拆解流式视频 GUI Agent：客户端实证、全双工路线与移动端落地推演](/blog/2026-12-15-skydive-video-stream-gui-agent-architecture/)
  - [开源界如何复刻 OpenAI Skydive：opensky、freefall 与 MiniSkydive 一手源码拆解](/blog/2026-12-17-open-source-skydive-alternatives-deep-dive/)
  - [Harness Tax 论文深拆：换一套动作接口掉 50 分，GUI Agent 的跨 Harness 稳健度该怎么测？](/blog/2026-12-25-harness-tax-for-gui-agents/)
  - [ExecDroid 论文深拆：把 ReAct 轨迹编译成 Python 生成器，移动端 GUI Agent 如何省下 99% Token？](/blog/2026-12-30-execdroid-state-aware-compilation-mobile-gui-agent/)
