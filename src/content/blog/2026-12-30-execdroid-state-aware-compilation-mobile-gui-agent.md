---
title: "ExecDroid 论文深拆：把 ReAct 轨迹编译成 Python 生成器，移动端 GUI Agent 如何省下 99% Token？"
description: "逐节拆解 AAAI-27 论文《ExecDroid: A State-Aware Compilation and Execution Framework for Efficient Mobile Automation》（arXiv:2612.36465）：还原其端云协同五阶段生命周期、Python 生成器协程（yield/send）状态感知闭环、附录里的编译器硬规则与落盘结构、AndroidWorld 88.8% 成功率与 2B 小模型抗衰实测、全生命周期摊销公式、Redmi 真机 Termux 资源观测，以及 Oracle Reflector 与无障碍树依赖等生产落地短板。"
date: "2026-12-30"
tags: ["ExecDroid", "MobileUse", "GUI Agent", "AndroidWorld", "端云协同", "论文解读"]
draft: false
featured: true
readingTime: 18
---

做移动端 GUI Agent 时，最磨人的往往不是“能不能跑通”，而是“同样一件事，明天再干一遍还得从头看屏”。

按当前主流的 ReAct 循环，模型每走一步都要重新传截图、读控件树、推理状态、输出动作。根据 OSWorld-Human 对 Agent S2 的拆解，光规划与反思的模型推理就吃掉了任务总耗时的 **75%–94%**。放到 AndroidWorld 上，纯 ReAct 基线 DroidRun（接 Qwen3.6-Plus）跑完一个成功任务，平均要花 **374 秒**、烧掉 **258K tokens**。哪怕同一类操作昨天已经成功跑过，今天只是换了个日期或账单名称，所有推理开销还是得原样再付一遍。

过去几个月，这个赛道一直在试图把“历史经验”变成“省算力的复用资产”。本站此前分别拆过桌面端把轨迹编译成门控执行程序的 [EchoPath](/blog/2026-09-21-echopath-execution-level-replayable-memory/)，以及围绕移动端 Coding-First 算成本账的 [Mobile Next 三款开源产品](/blog/2026-11-24-mobilenext-three-oss-and-coding-first-cost/)。2026 年 12 月 22 日，中山大学、广东电网电力调度控制中心与香港中文大学团队在 arXiv 挂出了被 AAAI-27 录用的 20 页论文 **[ExecDroid: A State-Aware Compilation and Execution Framework for Efficient Mobile Automation](https://arxiv.org/abs/2612.36465)**（`arXiv:2612.36465v1`，作者 Jianning Zhang、Shengyuan Ye、LieKang Zeng、Xu Chen，论文给出的代码仓库为 [zjn-astonishe/ExecDroid](https://github.com/zjn-astonishe/ExecDroid)）。

这篇工作切入得很直接：**不再把历史轨迹塞回 Prompt 当“参考记忆”，而是通过后台异步编译，把它压成持久化的任务级 Python 生成器程序（Agentic Execution Program，AEP），交给端侧执行器做状态感知的闭环执行，失败时再交回云端续跑并原地重编译。**

把 20 页正文和 9 个附录（Appendix A–I）通读完，先给四个核心判断：

1. **ExecDroid 最巧妙的工程落点不是抽象口号，而是用 Python 生成器（`yield` / `.send()`）把控制流和设备交互解耦。** AEP 在端侧以协程运行，每 `yield` 出一个结构化抽象动作，执行器就在当前无障碍树里用 `resource_id`、控件类和轻量本地语义嵌入动态找目标，再把执行状态与读取到的文本列表通过 `.send()` 喂回生成器，驱动 `if / while` 分支、试探滑动和列表复位，全程零步级 MLLM 调用。
2. **AndroidWorld 上跑出了高效率与极强的小模型抗衰能力。** 相比纯 ReAct 基线 DroidRun（SR `91.4%`），ExecDroid 拿到 **`88.8%`** 成功率（103/116；在云端已覆盖的 106 个模板上达 **`97.2%`**），同时把单次复用耗时从 `374 s` 压到 **`62 s`（降幅 83.4%）**，token 从 `258K` 压到 **`659`（降幅 99.7%）**。把推理模型换成 `Qwen3-VL-2B` 时，DroidRun、AMEM、CodexSkill 和 ActionEngine 全部掉到 **`0%`**，ExecDroid 仍保住 **`81.3%`**——因为复用阶段小模型只负责挑程序和抽 JSON 参数，不碰视觉定位与代码生成。
3. **真正决定编译脚本能不能跑稳的，是藏在附录 I 里的几条死规则。** 比如强制“先读后用”（禁止无消费的 `read`）、严格限制只读文本类控件且 `resource_id` 不能为空、禁止盲目连续滑动而必须写成带上限的 `try-swipe-retry` 循环，以及多目标搜索后必须按滑动次数滚回列表顶部。去掉这些设计，哪怕有编译器也撑不起复杂任务。
4. **实验口径和生产落地之间有几处必须看清的缝隙。** 附录 B.3 坦白：屏幕前后置校验（相似度阈值 `0.7`）只能验界面像不像，不能验语义成没成，**AndroidWorld 评测里的终态 Reflector 直接由基准自带的 `is_successful` 充当**；此外，主效率对比不含离线编译与失败恢复，Redmi K50 Ultra 真机 Termux 实测的 `1.2 GB` 内存也只包含端侧执行器本身，未把 2B/8B 检索模型搬上手机。把这套机制搬进真实商业 App，最大的拦路虎将是无障碍树缺失与无神谕终态校验。

下面按“问题定位 → 架构与编译细节 → 生成器运行时 → 实验与摊销账 → 路线对比与生产边界”把论文完整拆开。

## 目录

- [一、老问题拆解：为什么移动端复用卡在“每步调模型”和“脆皮回放”之间](#一老问题拆解为什么移动端复用卡在每步调模型和脆皮回放之间)
- [二、ExecDroid 端云协同架构：五阶段生命周期与 AEP 落盘结构](#二execdroid-端云协同架构五阶段生命周期与-aep-落盘结构)
  - [2.1 分级路由检索：宁可漏选，绝不硬套](#21-分级路由检索宁可漏选绝不硬套)
  - [2.2 云端探索与异步编译：AEP 五元组在磁盘上长什么样](#22-云端探索与异步编译aep-五元组在磁盘上长什么样)
  - [2.3 附录 I 拆解：编译器 Prompt 里的三条保命硬规则](#23-附录-i-拆解编译器-prompt-里的三条保命硬规则)
- [三、状态感知反射执行：Python 生成器协程怎么替代死板回放](#三状态感知反射执行python-生成器协程怎么替代死板回放)
  - [3.1 yield / .send() 协程协议与动态控件定位](#31-yield--send-协程协议与动态控件定位)
  - [3.2 两个 AndroidWorld 真实例子：跨 App 过滤与动态列表删除](#32-两个-androidworld-真实例子跨-app-过滤与动态列表删除)
  - [3.3 错误驱动持续进化：怎么把 92 个成功模板修到 103 个](#33-错误驱动持续进化怎么把-92-个成功模板修到-103-个)
- [四、AndroidWorld 实验复核：效率收益、2B 缩放与逐层消融](#四androidworld-实验复核效率收益2b-缩放与逐层消融)
  - [4.1 主结果与必须看清的评测口径](#41-主结果与必须看清的评测口径)
  - [4.2 模型缩放：为什么 2B 模型下只有 ExecDroid 没崩](#42-模型缩放为什么-2b-模型下只有-execdroid-没崩)
  - [4.3 逐层消融：三组件各自贡献了多少分](#43-逐层消融三组件各自贡献了多少分)
- [五、生命周期摊销算账与 Redmi K50 Ultra 真机实测](#五生命周期摊销算账与-redmi-k50-ultra-真机实测)
- [六、放回四条可执行路线里看 ExecDroid，以及生产落地的四道硬墙](#六放回四条可执行路线里看-execdroid以及生产落地的四道硬墙)
- [总结](#总结)
- [参考链接](#参考链接)

---

## 一、老问题拆解：为什么移动端复用卡在“每步调模型”和“脆皮回放”之间

论文在附录 A 里把移动端重复任务的优化目标写得很干净：把单个任务 $q$ 建模为部分可观测决策过程 $\mathcal{M}_q = \langle \mathcal{X}, \mathcal{A}, \mathcal{Z}, \mathcal{T}, \mathcal{O}, G_q \rangle$，但实际使用里用户发来的是一连串同类型、不同参数的请求序列 $(q_1, \dots, q_N)$。优化目标不是单次能做完，而是整条请求序列上的总成本最小：

$$\min_{\pi} \sum_{j=1}^{N} C_j(\pi) \qquad \text{s.t.}\quad G_{q_j}\big(x^{(j)}_{T_j+1}, r_j\big) = 1$$

对比传统 ReAct 和复用程序的单次在线成本公式，瓶颈一眼就能看穿：

$$C_{\text{ReAct}} = \sum_{t=1}^{T}(C_{\text{infer},t} + C_{\text{exec},t}) + C_{\text{other}}$$

$$C_{\text{AEP}} = C_{\text{ret}} + C_{\text{inst}} + \sum_{t=1}^{T'}(C_{\text{local},t} + C_{\text{exec},t}) + C_{\text{other}}$$

这里真正麻烦的不是把动作记下来，而是**怎么把每一步昂贵的云端推理项 $C_{\text{infer},t}$ 拿掉，同时别让界面稍一变化程序就当场死掉**。

围绕这个矛盾，此前的工作大致分化成三条路，各自撞上一堵墙：

1. **记忆 / 技能增强 ReAct（MobileGPT、A-MEM、CodexSkill / `Skill.md`）**：把成功轨迹整理成检索记忆或 Markdown 技能文档，在推理时喂给大模型当提示。问题在于，**经验只在“思考期”起作用，执行期依然每走一步调一次 MLLM 看屏决策**，$C_{\text{infer},t}$ 没被拿掉。
2. **参数化动作模板回放（Cradle、SkillDroid）**：把轨迹编译成带槽位替换的固定动作序列，支持状态检查、跳步和失败回退。这类方案在参数替换和简单线性流程里很省成本，但**缺乏显式的任务级控制流**——一旦碰到“读取列表再决定删几项”“找不到就翻页再找”这类依赖运行时 UI 数据的逻辑，纯模板立刻捉襟见肘（后文实验里关闭 LLM 回退的 SkillDroid 成功率只有 `39.7%`）。
3. **程序合成与语义任务程序（ActionEngine、AgentProg）**：ActionEngine 离线建好应用级状态机图（SMG），每个新请求进来由 MLLM 查子图并**实时合成一段新程序**，省掉了步级推理但每次请求仍要付代码生成的模型开销；AgentProg 用显式控制流和全局信念状态管理长程上下文，但每一步生成动作和更新程序计数器仍依赖在线 LLM 推理。

ExecDroid 选择把“经验复用”再往前推一步：**在后台把探索轨迹直接编译成持久化的、带显式分支与循环的可执行程序（AEP）**。同一类任务下一次进来，只需要做一次极轻的检索与填参（$C_{\text{ret}} + C_{\text{inst}}$），后续整个多步交互全在端侧跑本地解释器和 UI 匹配（$C_{\text{local},t}$）。

---

## 二、ExecDroid 端云协同架构：五阶段生命周期与 AEP 落盘结构

ExecDroid 把整个系统切成了**云端慢路径**（探索与编译）和**端侧快路径**（状态感知执行）两条线，由五个模块串成一个循环：

![论文原图 Fig. 2：ExecDroid 端云协同总体架构，包含 1 分级 Retriever、2 云端 Explorer 与交互轨迹库、3 异步编译器 Asynchronous Compiler、AEP Management 存储层、4 端侧 Reflexive Executor（前置校验、执行引擎、后置校验）以及 5 Reflector 失败回流进化链路](/images/execdroid/paper-fig2-execdroid-overview.png)

*图 1（论文 Fig. 2 原图）：ExecDroid 总体架构与五阶段工作流。重点看三条线：顶部 Retriever 决定走左路（Explorer）还是右路（Executor）；底部 Asynchronous Compiler 在后台把轨迹转成代码、元数据与向量写入 AEP Management；右侧红色虚线把执行失败和错误日志回传云端，触发续跑与重编译。*

### 2.1 分级路由检索：宁可漏选，绝不硬套

用户请求 $q$ 进来后，**Retriever（阶段 1）** 不直接把全库程序丢给大模型，而是走三级漏斗：

1. **关键词符号粗筛**：先用 NLP 抽取关键实体（如目标应用、核心动作词）过滤候选集；
2. **语义向量精排**：用查询向量检索得到 Top-$k$ 候选程序；
3. **LLM 严格选择与填参**：由大模型判定是否匹配并抽出结构化参数：

$$\mathcal{S}(q, \mathcal{L}) \in \{(\Pi^*, \theta^*), \perp\}$$

翻看附录 I.2 的 Retriever Prompt，可以发现作者在这里刻意把门槛拉得极严——**核心原则是“宁可判未命中走云端慢路径，也绝不胡乱猜参数去跑错程序”**：

```text
来自 Appendix I.2 (Retriever Prompt):
1. Only select a aep if the user query's intent exactly matches the aep description.
2. If the AEP description contains fixed task-specific values, select it only when these values match the user query.
3. For every parameter listed in the aep's Parameters array, you must extract a concrete value from the user query. If any parameter is missing, do NOT select that aep.
```

如果任何必需参数在指令里抽不到具体值，或类型对不上，Retriever 必须返回 `{"selected_aep_name": "NONE", "parameters": {}}`（即 $\perp$），把任务安全交回云端 Explorer。按照附录 D.2 的统计，在程序库稳定后，面对已覆盖模板的请求，**“选对程序 + 填对参数”的联合检索准确率超过 95%**。

### 2.2 云端探索与异步编译：AEP 五元组在磁盘上长什么样

当路由未命中时，**Explorer（阶段 2）** 在云端按标准 ReAct 跑完任务（论文里直接复用 DroidRun + Qwen3.6-Plus），同时把完整轨迹落盘：

$$\tau = \Big(q,\; (o_t, g_t, a_t)_{t=1}^{T}\Big), \qquad o_t = \langle v_t, u_t \rangle$$

其中 $o_t$ 同时记录每一步的屏幕截图 $v_t$ 和结构化 UI 信息 $u_t$，$g_t$ 是该步的执行子目标，$a_t$ 是执行的 GUI 动作。

任务结束后，**Asynchronous Compiler（阶段 3）** 在后台异步启动，不阻塞用户当前交互。论文把编译内化写成五元组映射：

$$\Pi_i = \mathcal{I}(\tau) = (\mathcal{P}, \Theta, R, C_{\text{pre}}, C_{\text{post}})$$

![论文原图 Fig. 3：ExecDroid 异步编译内化流程，输入轨迹中的动作队列、任务计划、屏幕截图与 UI 控件信息，经 LLM 提取工作流程序 P 与参数/返回值定义 Θ、R，经文本与多模态嵌入模型提取索引向量与起止屏幕条件 C_pre、C_post，组装为可复用 AEP](/images/execdroid/paper-fig3-async-internalization.png)

*图 2（论文 Fig. 3 原图）：异步内化管线细节。左侧四个输入盒来自一次成功轨迹，右侧上半部分由 LLM 和文本嵌入模型生成代码、元数据与检索向量，右下角独立结合截图和 UI 树经多模态嵌入生成起止条件 $C_{\text{pre}}, C_{\text{post}}$。*

论文好的一点是没停留在数学符号上，附录 B.1（Table 3）直接给出了这个五元组在实现里对应的真实磁盘文件：

| 形式化符号 | 磁盘产物映射 | 具体内容与生成方式 |
| --- | --- | --- |
| $\mathcal{P}$ | `script_path` 指向的 `.py` 文件 | 参数化 Python 生成器函数，由代码生成 LLM 根据规范、计划与动作样本合成 |
| $\Theta$ | `aep.json` 中的 `parameters` | 类型化输入参数（`string` / `integer` / `boolean` / `float` / `list[]` / `dict[,]`）及合法默认值 |
| $R$ | `aep.json` 中的 `returns_value` | 任务需要从 GUI 提取并返回的结果字典定义 |
| $C_{\text{pre}}, C_{\text{post}}$ | `condition.json` 中的 `precondition` / `postcondition` | **独立于 LLM 脚本生成**，直接从轨迹起止边界的应用状态提取（App、Activity、分辨率、结构化 UI 元素与多模态嵌入） |

把 `condition.json` 和 LLM 生成的脚本拆开提取是一个很务实的做法——起止屏幕快照本来就是轨迹里的确定性观测数据，直接抽取比让模型凭空复述 UI 状态更稳。平均编译一个 AEP 需要 **24 秒、14K tokens**（把 106 条初始轨迹全编译完，累计计算时间 2,544 秒、约 1.48M tokens，附录 E.1）。

### 2.3 附录 I 拆解：编译器 Prompt 里的三条保命硬规则

如果只看正文里的伪代码（Algorithm 1），很容易以为“让 LLM 把轨迹改写成 Python 脚本”是一件随便写几句 Prompt 就能成的事。真正把附录 I.1 里的两阶段编译器 Prompt 读完，会发现工程稳定性全靠下面三条写死的约束托底：

1. **规范抽离阶段严禁“编造参数”**：第一步先让模型只根据任务描述输出 JSON 规范（`name` / `description` / `parameters` / `returns_value`），要求把“Set an alarm for 7:30 AM”抽象成“Set an alarm at a specified time”，同时明确要求 *Parameters MUST be extracted exclusively from the task description. DO NOT invent parameters.* 且 `default_value` 必须是可直接执行的真实 JSON 字面量，禁止写 `...` 或占位符。
2. **强制“先读后用” + 控件白名单**：代码合成阶段，针对 `read` 动作写了极严厉的规范：

```text
来自 Appendix I.1 (AEP Program Synthesis Prompt):
[!] MANDATORY RULE: NEVER use 'read' without using its returned value in subsequent logic!
Strict Rules:
- Only read TextView, EditText, and AutoCompleteTextView (mandatory for most cases)
- Read ImageView ONLY when task explicitly requires extracting information from images
- Never read when resource_id: ''
- Never read Button, Switch or other class_names
```

这条规则既防止模型瞎插无意义的读屏指令拖慢执行，也把读取对象死锁在携带有效 `resource_id` 的文本控件上（反过来也埋下了后文会聊的“遇到无 `resource_id` 商业 App 怎么办”的伏笔）。
3. **禁止盲目滑动，强制写成“试探-滑动-重试 + 列表复位”**：轨迹里经常出现 Explorer 连滑三屏才找到目标的动作。如果编译器照抄三次 `swipe`，下次目标在第 1 屏就会直接滑过头。所以 Prompt 明确要求：**所有连续滑动一律改写成先尝试定位、失败再滑、最多 10 次的 `while` 循环；多目标操作完一项后，必须按实际 `swipe_count` 反向滑回列表起点。**

---

## 三、状态感知反射执行：Python 生成器协程怎么替代死板回放

很多自动化框架一提“编译成脚本”，工程师的第一反应都是“脆皮 RPA”：换个参数、列表多两行、弹窗慢半秒，脚本就按死坐标点歪了。ExecDroid 之所以在论文里把执行器命名为 **Reflexive Executor（反射执行器）**，核心就是把“死脚本回放”改造成了一套**每步都挂钩实时 UI 反馈的协程闭环**。

![论文原图 Fig. 4：左侧为传统开环流程回放，因目标元素偏移报 Element not Found 仍盲目执行后续点击导致 Task Failed；右侧为 ExecDroid 状态感知反射执行，经过前置校验、逐步观测与动作闭环交互、局部下滑探索、后置校验与 Reflector 核验，异常时交由云端 MLLM 故障恢复并驱动异步编译器进化](/images/execdroid/paper-fig4-replay-vs-reflexive.png)

*图 3（论文 Fig. 4 原图）：开环回放（左）与 ExecDroid 状态感知反射执行（右）对照。重点看右侧 `Execution Engine` 与 `Device` 之间来回往复的 $(o_i, s_i) \leftrightarrow a_i$ 握手——目标不在当前屏时触发局部下滑探索（`swipe down to find target`），失败时沿底部红色虚线把现场与 `error logs` 交接给云端 MLLM 续跑并重编译。*

### 3.1 `yield` / `.send()` 协程协议与动态控件定位

执行器收到检索命中的 $(\Pi_i, \theta^*)$ 后，分三步走：

1. **前置门控（Pre-Verification）**：把当前屏幕与 `condition.json` 里的 $C^*_{\text{pre}}$ 做比对，校验 App / Activity 标识符，且 UI 状态相似度需达到默认阈值 **`0.7`**（附录 B.3）。起点不对就不盲跑，避免在错误界面里乱点。
2. **协程逐拍执行**：论文把单步决策写成：
   $$a_t = \mathcal{E}(\mathcal{P}^*, \theta^*, o_t, s_t)$$
   落到 Python 代码上（附录 B.2），这个形式化出奇地清爽——**AEP 本身就是一个 Python generator 函数**，它的局部变量（比如循环游标、滑动次数、已解析出的文本列表）天然就是内部执行状态 $s_t$：
   - 生成器 `yield` 出一个结构化动作字典（如 `{'action_type': 'click', 'target': expense_name}` 或 `{'action_type': 'read', 'target': 'expense list'}`）；
   - 执行器不依赖录制时的坐标或控件序号，而是实时读取当前**无障碍树（Accessibility Tree）**，综合 `resource_id`、控件类型和文本内容动态定位目标；文本匹配还挂了一个**带缓存的轻量本地语义嵌入模型**，容忍轻微文案变化；
   - 执行器在设备上执行操作、刷新 UI 观测（支持有限次重试），然后通过 `generator.send(resp)` 把 `{"success": bool, "error": str, "value": Any}` 送回生成器，触发下一段条件判断或循环。
3. **后置屏幕校验与终态 Reflector**：生成器跑完返回 `{"return_values": {...}}` 后，先检查终态界面是否满足 $C^*_{\text{post}}$，再由 Reflector 判定任务是否真正达成。

### 3.2 两个 AndroidWorld 真实例子：跨 App 过滤与动态列表删除

光看抽象框架容易觉得平平无奇，看一眼附录 C 给出的两个 AndroidWorld 真实 AEP 执行轨迹（Fig. 7）和对应生成器代码摘录，就能直观感受到它和固定模板的代差。

![论文原图 Fig. 7：AndroidWorld 两个参数化 AEP 端侧执行案例——(a) RecipeAddMultipleRecipesFromMarkor2 跨 Markor 与 Broccoli 筛选并循环录入多份食谱；(b) ExpenseDeleteMultiple2 在 Pro Expense 动态列表里分搜索阶段与删除阶段翻页定位并删除多笔指定开销](/images/execdroid/paper-fig7-execution-cases.png)

*图 4（论文 Fig. 7 原图）：两个真实 AndroidWorld 任务的端侧执行轨迹截图。(a) 从 Markor 读取动态文本后跨应用循环录入 Broccoli；(b) 用虚线框明确标出 Pro Expense 中的 `Search Phase`（翻页查找）与 `Delete Phase`（进详情页删除确认）。*

**案例 1：`RecipeAddMultipleRecipesFromMarkor2`（跨 App 动态读取、解析过滤与批量录入）**。任务要求先打开笔记应用 Markor 读 `recipes.txt`，按用户给定的准备时间条件筛选出符合要求的食谱，再逐条切到 Broccoli 应用里新建、滚屏填完隐藏字段并保存。由于文件内容和符合条件的食谱数量每次运行都是随机生成的，固定动作序列根本没法写死循环次数。ExecDroid 编译出的生成器先 `read` 出全文，用本地 Python 逻辑完成解析过滤，再进 `for recipe in recipes:` 动态填表（摘自附录 C.1 Fig. 8–9）：

```python
# 1. 从 Markor 读取文本并按参数过滤（运行时决定循环次数）
result = yield {'action_type': 'read', 'target': 'Markor document'}
if result["success"]:
    content = "\n".join(result["value"])
recipes = parse_recipes(content, preparation_time)

# 2. 对每条命中的食谱循环录入 Broccoli，中途下滑露出隐藏输入框
for recipe in recipes:
    yield {'action_type': 'click', 'target': 'New Recipe'}
    for field in ['title', 'description', 'servings', 'preparation_time']:
        yield {'action_type': 'type', 'field': field, 'value': recipe.get(field, '')}
    yield {'action_type': 'swipe', 'direction': 'down'}
    for field in ['ingredients', 'directions']:
        yield {'action_type': 'type', 'field': field, 'value': recipe.get(field, '')}
    yield {'action_type': 'click', 'target': 'SAVE'}
    yield {'action_type': 'click', 'target': 'Navigate up'}
```

**案例 2：`ExpenseDeleteMultiple2`（长列表翻页检索、条件删除与滚回顶部）**。任务要在 Pro Expense 里删掉用户指定的几笔开销（例如 `"Bakery Items"`、`"Tutoring Services"`、`"Amusement Park"`）。由于每笔开销落在哪一屏事先不知道，生成器内置了上限 10 屏的“读当前可见项 → 命中就点删确认 / 未命中就上滑”循环，并且在每个目标处理完后把列表滚回顶部，防止漏掉排在前面的下一项（摘自附录 C.2 Fig. 10）：

```python
for expense_name in expense_names:
    swipe_count, found = 0, False
    while not found and swipe_count < 10:
        response = yield {'action_type': 'read', 'target': 'expense list'}
        if response.get('success') and expense_name in response.get('value', []):
            yield {'action_type': 'click', 'target': expense_name}
            yield {'action_type': 'click', 'target': 'delete'}
            yield {'action_type': 'click', 'target': 'CONFIRM'}
            found = True
            break
        yield {'action_type': 'swipe', 'direction': 'up'}
        swipe_count += 1
    while swipe_count > 0:  # 列表复位，保证下个目标从头搜起
        yield {'action_type': 'swipe', 'direction': 'down'}
        swipe_count -= 1
```

注意这两段代码里**一行 MLLM 调用都没有**，却完整实现了跨应用数据传递、动态筛选、局部滚动探索和状态复位。

### 3.3 错误驱动持续进化：怎么把 92 个成功模板修到 103 个

仅靠单条初始轨迹一次性编译，AEP 经常会带着两种毛病（附录 H.1–H.2）：
- **过拟合特化**：比如在 `OsmAndMarker` 里，第一条轨迹加的是 Malbun 这个地点的标记，编译器偷懒生成了硬编码程序 `add_Malbun_marker_osmand`，而不是参数化的 `add_location_marker_osmand`；
- **控制流覆盖不全**：比如在 `OsmAndTrack` 里，第一条轨迹只添加了 2 个路径点，编译器顺手写死了两步顺序操作，下次用户要求添加 4 个点时就失败了。

ExecDroid 的解法是把失败当成增量编译信号（阶段 5）：当端侧执行报错或 Reflector 判定失败时，执行器把当前设备状态、已执行历史和错误日志转交给云端 Explorer，由云端从失败现场续跑完成剩余任务，产出纠正轨迹 $\tau_{\text{corr}}$。随后异步编译器以“旧程序 + 纠正轨迹”为输入原地重编译并替换程序库条目：

$$\Pi'_i = \mathcal{I}(\Pi_i, \tau_{\text{corr}}), \qquad \mathcal{L} \leftarrow (\mathcal{L} \setminus \{\Pi_i\}) \cup \{\Pi'_i\}$$

附录 I.3 的进化 Prompt 同样拆成了“规范修补 + 代码修补”两步，且反复强调 **Preserve Working Code（只改出问题的字段和代码段，不动原本能跑通的部分）**。这套机制在 AndroidWorld 上把初始 AEP 库的成功任务数从 **92 个（79.3%）** 抬到了 **103 个（88.8%）**，净涨 11 个任务，并在第 3–5 轮参数重采样中一直稳在 88.8%（见下图 Fig. 12，红线在第 3 轮拉平收敛，而纯 ReAct 的蓝线在各轮间持续小幅波动）：

![论文原图 Fig. 12：AndroidWorld 连续五轮参数重采样评测的成功率变化曲线，展示 DroidRun、ActionEngine、SkillDroid 与 ExecDroid 在失败驱动经验更新下的进化趋势与稳定性](/images/execdroid/paper-fig12-continual-evolution.png)

*图 5（论文 Fig. 12 原图）：五轮随机重采样评测曲线。ExecDroid（红线）经前两轮失败重编译从 79.3% 抬升至 88.8%，随后在第 3–5 轮保持平稳；DroidRun（蓝线）则因每轮重新推理存在波动。*

---

## 四、AndroidWorld 实验复核：效率收益、2B 缩放与逐层消融

实验跑在 **AndroidWorld**（20 个真实开源 Android 应用、116 个动态参数化任务模板）上，环境是 Pixel 6 配置的 Android 13 模拟器（4 CPU / 8 GB RAM）。云端 MLLM 为 `Qwen3.6-Plus`，用于测试模型缩放的本地轻模型是跑在单卡 NVIDIA L40 GPU 上的 `Qwen3-VL-8B` 和 `Qwen3-VL-2B`。所有复用经验的方法拿到的是**同一批初始成功轨迹**，且评测时随机生成的任务参数与采集轨迹时的参数完全不相交，用来测泛化能力。

### 4.1 主结果与必须看清的评测口径

先看成功率主表（综合 Table 1、Table 4、Table 5 与正文第 7 页效率对比）：

| 方法 | 技术范式 | 最高 SR | 复用耗时 | 复用 Token | 关键口径说明（App. D & G） |
| --- | --- | ---: | ---: | ---: | --- |
| `DroidRun` | 纯 ReAct | **91.4%** | 374 s | 258K | 无复用，同时为初始轨迹来源（覆盖 106/116） |
| `CodexSkill` | Skill 引导 | 89.7% | ~290 s* | ~200K+* | `Skill.md` 仅作提示，每步仍调 MLLM |
| **`ExecDroid`** | **AEP 反射** | **88.8%** | **62 s** | **659** | 103/116 独立完成；覆盖模板内达 **97.2%** |
| `AMEM` | 记忆 ReAct | 87.9% | ~335 s* | ~200K+* | 检索轨迹入上下文，每步仍调 MLLM |
| `ActionEngine` | 实时合成 | 81.9% | 约 +40%* | 约 55×* | 轨迹子图复现版，保留每请求代码合成 |
| `SkillDroid` | 模板回放 | 39.7% | 最低量级 | 最低量级 | **关闭 LLM 回退**的纯模板测试 |

*\*注：CodexSkill 与 AMEM 的耗时与 Token 量级读自论文 Fig. 5；ActionEngine 因无开源实现，作者复现时直接把历史轨迹当任务子图、跳过全量 SMG 构建与在线子图搜索，正文仅报 ExecDroid 较其降幅（耗时降 `28.7%`、Token 降 `98.2%`），表内相对倍数据此换算。*

再看两张效率原图——Fig. 5 给出六种基线的端到端平均耗时与对数坐标 Token 消耗，Fig. 11 则把耗时拆成了“模型推理 / 设备执行 / 其他开销”三层：

![论文原图 Fig. 5：AndroidWorld 上 DroidRun、AMEM、CodexSkill、SkillDroid、ActionEngine 与 ExecDroid 六种方法的平均任务完成耗时（左）与平均 Token 消耗对数坐标图（右）](/images/execdroid/paper-fig5-efficiency-comparison.png)

*图 6（论文 Fig. 5 原图）：六方法效率对照。注意右图纵轴为 ${2}^5$ 到 ${2}^{20}$ 对数坐标：DroidRun、AMEM、CodexSkill 均在 ${2}^{18}$ 量级，ActionEngine 因每请求生成代码落在 ${2}^{15}$ 量级，ExecDroid 压到 ${2}^9$–${2}^{10}$ 之间（659 tokens）。*

![论文原图 Fig. 11：六种方法平均任务完成耗时的三段构成拆解，区分为蓝色 Execution time、橙色 Inference time 与绿色 Other time](/images/execdroid/paper-fig11-latency-breakdown.png)

*图 7（论文 Fig. 11 原图）：耗时结构拆解。在 DroidRun、AMEM、CodexSkill 中，橙色模型推理时间占据绝对大头；ExecDroid 将推理开销压到几乎看不见的细条，剩下的 62 秒主要由蓝色端侧真实 UI 执行时间构成。*

读这组结果时，有三个口径细节需要提前说明，避免把数字读偏：

1. **Table 1 报的是 5 轮持续评测里的最高 SR，而不是 5 轮均值（附录 D.3）。** 每一轮所有任务参数都会重新随机化，且经验方法会在失败后更新自己的知识库。对 ExecDroid 来说，这反映的是进化收敛后的稳态水平（如图 5 所示，第 3、4、5 轮持续停在 `88.8%`），同时这 103 个成功任务都是**由进化后的 AEP 独立跑通的，没有把当轮靠云端兜底救回来的算进成功率**。
2. **复用效率只统计成功完成实例，不含离线编译与失败恢复（正文与附录 D.1）。** 换句话说，`62 s / 659 tokens` 测的是“命中后直接复用”的稳态红利；要看全生命周期值不值，必须看第 5 节的摊销模型。
3. **ExecDroid 剩下的 62 秒几乎全花在“真正在点手机”。** 对照图 7 可以看得非常直观：DroidRun、AMEM、CodexSkill 的橙色推理条超过 230–300 秒；ActionEngine 虽然没有步级推理，但每请求合成代码依然留下一截可见的橙条；ExecDroid 只有 659 tokens 的检索填参，剩下的五六十秒基本全是 Android 模拟器交互、界面等待、无障碍树刷新和本地匹配开销。

### 4.2 模型缩放：为什么 2B 模型下只有 ExecDroid 没崩

这篇论文里含金量最高的一张图是 Fig. 6（模型缩放分析）。作者把推理模型从云端 `Qwen3.6-Plus` 一路往下砍到本地部署的 `Qwen3-VL-8B` 和 `Qwen3-VL-2B`：

![论文原图 Fig. 6：模型规模（Qwen3.6-Plus、Qwen3-VL-8B、Qwen3-VL-2B）对六种移动端 GUI Agent 任务成功率（上）、完成耗时（中）与单任务 Token 消耗（下）的影响，红叉表示该模型规模下零任务成功](/images/execdroid/paper-fig6-model-scale.png)

*图 8（论文 Fig. 6 原图）：模型缩放三联图。在 `Qwen3-VL-2B`（绿柱）下，DroidRun、AMEM、CodexSkill 与 ActionEngine 全部出现红叉（无一任务成功），且 ReAct 类方法耗时顶到 600 秒上限；ExecDroid 成功率仅从 88.8% 微降至 81.3%，耗时与 Token 几乎不变。*

- 在 `Qwen3-VL-8B` 上，DroidRun 跌到约 50% 左右，ActionEngine 更是因为小模型写程序不稳直接跌到 20% 出头；
- 到了 **`Qwen3-VL-2B`**，**DroidRun、AMEM、CodexSkill、ActionEngine 四个方法全部标红叉——成功率归零（no task success）**；
- 唯独 **ExecDroid 从 `88.8%` 只微降到 `81.3%`**，且耗时和 Token 消耗几乎纹丝不动。

背后的机理其实非常朴素，但对端云架构极有启发：**重推理和轻执行可以彻底拆开，而且“编译期”和“运行期”不需要用同一个级别的模型。** 复杂的屏幕理解、多步规划、控制流抽象都在离线/后台由强云端模型（`Qwen3.6-Plus`）一次性编译进 AEP；到了运行期，2B 小模型根本不需要看图找按钮，也不用现写 Python 代码，它只需要读懂一句话指令、在几个候选程序里挑一个，然后按类型 schema 抽出参数 JSON。这个活，2B 模型完全干得动。

### 4.3 逐层消融：三组件各自贡献了多少分

Table 2 按顺序逐个拔掉组件，结果非常直观：

| 消融配置 | Async Compiler | Reflexive Executor | Error-driven Evolution | Easy (%) | Medium (%) | Hard (%) | Overall (%) |
| --- | :---: | :---: | :---: | ---: | ---: | ---: | ---: |
| **完整 ExecDroid** | ✓ | ✓ | ✓ | **93.44** | **80.56** | **89.50** | **88.8** |
| 去错误驱动进化 | ✓ | ✓ | × | 85.25 | 75.00 | 68.42 | 79.3 |
| 再去反射执行 | ✓ | × | × | 63.90 | 50.00 | 31.58 | 54.3 |
| 原始轨迹回放 | × | × | × | 27.90 | 0.00 | 0.00 | 14.7 |

三个落差分别说明了一件事：
- **拔掉错误进化（`-9.5 pp`）**：Hard 任务从 `89.50%` 暴跌到 `68.42%`（**-21.08 个百分点**）。复杂任务只靠第一条探索轨迹做一次性编译，几乎必然漏掉分支或把循环写死，必须靠失败反馈修一到两轮。
- **再拔掉反射执行（`-25.0 pp`）**：哪怕手里攥着编译好的参数化脚本，没有动态无障碍定位、前置检查和局部滑动探索，整体直接腰斩到 `54.3%`，Hard 掉到 `31.58%`。
- **全拔掉变成原始回放（`14.7%`）**：Medium 和 Hard 任务全部 `0.00%`。这组数字也直接说明，把 ExecDroid 理解成“高级按键精灵”是看偏了——它真正起作用的是“代码化控制流 + 动态控件定位 + 失败重编译”三者叠加。

---

## 五、生命周期摊销算账与 Redmi K50 Ultra 真机实测

前面说过，主表里的 `62 s / 659 tokens` 没把初次探索、后台编译和失败恢复算进去。好在论文在附录 E 自己把这笔账摊开算了一遍，先看 Table 5 的四项基准成本：

| 阶段操作 | 记号 | 平均耗时 | 平均 Token | 口径说明 |
| --- | :---: | ---: | ---: | --- |
| 云端 DroidRun 完整执行 | $C_{\text{base}}$ | `374 s` | `258K` | 基准实测均值 |
| 端侧 AEP 成功复用 | $C_{\text{reuse}}$ | `62 s` | `659` | 含检索、填参与端侧反射执行 |
| 后台 AEP 单次编译 | $C_{\text{comp}}$ | `24 s` | `14K` | 后台非关键路径，仍消耗算力与 Token |
| 完整失败恢复（解析估算） | $C_{\text{rec}}$ | `460 s` | `273K` | 近似 $C_{\text{reuse}} + C_{\text{base}} + C_{\text{comp}}$ |

假设同一类任务首轮由云端探索并编译，后续经历了 $n$ 次成功复用和 $f$ 次“复用失败 → 完整云端重跑 → 重编译”，两者完成同样 ${1} + n + f$ 次请求。按附录 E.3 的推导，纯 ReAct 与 ExecDroid 的总账分别是：

$$C_{\text{ReAct}}^{\text{total}} = (1 + n + f) C_{\text{base}}$$

$$C_{\text{ExecDroid}}^{\text{total}} \approx (1 + f) C_{\text{base}} + (n + f) C_{\text{reuse}} + (1 + f) C_{\text{comp}}$$

因为首轮和失败恢复的那 $(1+f)$ 次云端探索在两边恰好抵消，ExecDroid 要实现净节省（$\Delta C > 0$），只需满足：

$$n > \frac{f C_{\text{reuse}} + (1 + f) C_{\text{comp}}}{C_{\text{base}} - C_{\text{reuse}}}$$

把 Table 5 的数字代进去，就算中途倒霉遇到 **1 次完整失败恢复（$f = 1$）**：
- 按时间算，盈亏平衡点是 $n > 0.353$；
- 按 Token 算，盈亏平衡点是 $n > 0.111$。

也就是说，在这个成本结构下，**只要多成功复用 1 次（$n=1, f=1$），就已经把初次编译、那次失败尝试和重编译的成本全赚回来了，还净省约 202 秒和 229K tokens**。

不过换到工程视角，这笔账需要补一句**敏感度提醒**（这也是之前在 [Mobile Next 成本分析](/blog/2026-11-24-mobilenext-three-oss-and-coding-first-cost/) 里反复强调的）：ExecDroid 的回本点之所以低到小数点后，**很大程度是因为分母里的 ReAct 基线 $C_{\text{base}}$ 太重了（374 秒、258K tokens）**。如果线上本来用的是经过特调的轻量原生 GUI 模型（比如单任务 30–50 秒、20K tokens），那么 $C_{\text{base}} - C_{\text{reuse}}$ 在时间维度甚至可能倒挂（因为 ExecDroid 端侧执行本身也要 62 秒，当然真实环境里把模拟器换真机、去掉额外等待后 $C_{\text{reuse}}$ 也会变短），此时收益就主要体现在 **Token 账单、隐私本地化与低端算力可运行性** 上，而不是绝对墙钟速度。

### 真机端侧实测：Redmi K50 Ultra + Termux

除了模拟器，作者还在附录 F 把 **Reflexive Executor** 真正搬上了物理手机：

- **硬件与环境**：Redmi K50 Ultra（骁龙 8+ Gen 1、Xiaomi HyperOS 3.0.3），在手机本地 **Termux** 里直接跑 Python 执行器，通过本机**无线 ADB**（从下方 Fig. 13 终端截图还能看到目录里的 `accessibility_forwarder.apk`、`portal.apk`、`execdroid_tester.py` 和 `model`）直接操作本机 Android 环境，不需要接电脑或外部服务器。
- **资源观测**：在 20 个 AndroidWorld 任务上用 Android `top` 观察到的运行态占用为——**单核 CPU 约 `75%`，常驻内存（RSS）约 `1.2 GB`**。

![论文原图 Fig. 13：Redmi K50 Ultra 物理机上通过 Termux 与本机无线 ADB 部署运行 ExecDroid 的真实终端截图，展示目录结构、adb pair/connect 配对连接及启动 execdroid_tester.py 执行音频录制任务](/images/execdroid/paper-fig13-physical-device-termux.png)

*图 9（论文 Fig. 13 原图）：Redmi K50 Ultra 真机 Termux 部署现场。通过本机回环无线 ADB 配对连接后，直接由手机端 Python 进程驱动无障碍服务执行 AEP 任务。*

这里同样要看清论文自己写明的边界：第一，`75% / 1.2 GB` 是运行期代表性观测值，不是跨任务的统计均值或峰值；第二，**手机上只跑了 Reflexive Executor（Python 解释器 + 轻量本地文本嵌入模型等），前面测试的 8B 和 2B 检索/填参模型仍然跑在外部 NVIDIA L40 GPU 上**。如果要做到彻底离线全跑在手机上，手机内存和 NPU 还要再吃下一个量化后的 2B 模型。

---

## 六、放回四条可执行路线里看 ExecDroid，以及生产落地的四道硬墙

论文没有把可执行路线机制对照（Table 7）与附录 B、E–H 暴露的评测前提和生产短板收拢成一张图，下面用一张补充汇总图把四条路线的差异、ExecDroid 的实证收益与工程落地边界收在一块：

![四条可执行 GUI 路线机制对比与 ExecDroid 工程落地审计：顶部对比 SkillDroid、ActionEngine、AgentProg 与 ExecDroid 的载体、控制流、生成时机与模型介入，底部三列区分已验证收益、评测隐含前提与生产短板](/images/execdroid/04-executable-paradigm-and-audit.png)

*图 10（补充汇总图）：可执行表示四路线机制对照（上，源自 Table 7）与 ExecDroid 工程落地审计（下，综合 Appendices B、E–H 整理）。*

把桌面端的 [EchoPath](/blog/2026-09-21-echopath-execution-level-replayable-memory/) 也拉进来一起对照，能看出两条有趣的工程分叉：
- **EchoPath（桌面 OSWorld）** 强调的是“视觉证据 + 严格门控 + 重瞄准重放”，因为桌面应用（Chrome、GIMP、LibreOffice、VS Code）很难靠一套统一的无障碍树包打天下，所以把大量功夫花在视觉验证和工件取证上；
- **ExecDroid（移动 AndroidWorld）** 押注的是“Python 生成器显式控制流 + 无障碍树动态定位 + 本地嵌入匹配”，换来了更强的动态逻辑表达（跨 App 解析、循环翻页、列表复位）和极低的单次运行 Token（659 tokens）。

如果工程团队打算参考 ExecDroid 的架构去落自己的移动端自动化系统，下面这**四道论文正文一笔带过、但附录里已经露头的硬墙**，必须提前想好解法：

### 1. 生产环境里没有 AndroidWorld 的 Oracle Reflector

这是整篇论文最大的“评测—生产落差”。附录 B.3 写得非常坦诚：

> *“These checks verify screen conditions rather than semantic task completion. In our AndroidWorld evaluation, the benchmark's task-specific verifier (`is_successful`) serves as the Reflector for final outcome verification.”*

屏幕前后置校验（相似度 ≥ 0.7）只能确认“现在是不是回到了列表页”，却确认不了“刚才那笔开销到底删没删掉，还是只是弹了个网络错误 toast 就退回了列表页”。在基准测试里，每条任务都有系统级数据库校验器当裁判，一旦失败就能精准触发 Stage 5 云端恢复和重编译；可放到真实手机里，**谁来当这个低成本、低误报的 Reflector？** 如果每做完一次端侧复用都得调一次昂贵的云端多模态裁判去截屏核验，659 tokens 的极致省钱账就会被裁判吃回一大截；如果全靠规则校验，隐性失败就会溜过去，甚至错过进化时机。

### 2. 无障碍树强依赖：开源测试 App 和商业国民 App 是两个世界

AndroidWorld 的 20 个应用大多是结构规整、控件属性齐全的开源应用（Simple Calendar Pro、Markor、Broccoli、Pro Expense 等），`TextView`、`EditText` 和 `resource_id` 都写得干干净净。

但只要做过真实 Android 自动化测试（比如微信、淘宝、小红书、各类金融或混合跨端 App）就知道，现实世界里到处是 **WebView、Flutter / React Native 自绘视图、Canvas 渲染、缺失或动态混淆的 `resource_id`、以及开屏广告和营销弹窗**。连 ExecDroid 自己的编译器 Prompt 都写了一条硬禁令 `Never read when resource_id: ''`——一旦遇到商业 App 的无障碍树残缺，基于 DOM/语义文本的动态定位就会立刻大面积失灵，必须补上视觉定位（或轻量端侧 Grounding 模型）做二级兜底。

### 3. 本地感知与长程状态追踪天花板（重编译救不了）

论文在附录 H.3 专门列了第三类失败——**就算 AEP 控制流写对了、也反复进化了，端侧本地能力照样扛不住**：
- **`RecipeAddMultipleRecipesFromImage`**：需要从图片里提取食谱字段，端侧 OCR 认错字，后面的结构化解析和填表全线崩溃；
- **`ExpenseDeleteDuplicates2`**：要在多屏滚动的列表里一边翻页一边维护全局去重集合并反复删除，局部观测和简单脚本状态很容易跟丢导致误删或漏删。

这也说明了 106 个已覆盖模板里，为什么进化到第 5 轮仍有 3 个模板（`2.8%`）顽固失败，以及为什么初始云端 Explorer 没跑通的 10 个模板（`8.6%`）从一开始就进不了程序库——**编译型框架的能力上界，被“云端探索覆盖率”和“端侧本地感知精度”两头锁死**。

### 4. 版本漂移、程序组合与端侧代码执行安全

论文附录 H.4 也坦诚列出了两项尚未验证的缺口：一是**App 大版本 UI 改版后的抗漂移能力**尚未做系统评测（小改动靠语义嵌入和滑动重试能扛，交互路径一变就得触发重编译）；二是目前只支持**单任务 1-to-1 复用**，还不能把“打开相册挑图”和“发给联系人”两个已有 AEP 自动拼成新任务。

另外还有一条工程安全线论文未展开：**把大模型动态生成、不断自改的 Python 代码直接塞进拥有无线 ADB 权限的手机 Termux 里运行**，一旦出现参数注入、越权删除或死循环点击，破坏面远大于只吐坐标的受限动作接口。真正产品化时，必须对生成器可调用的动作原语、可导入模块和执行步数预算做严格沙箱隔离。

---

## 总结

把所有包装剥开看，ExecDroid 做的是一件在工程上非常顺理成章、但以前很少有人做得这么利落的事：**承认 ReAct 大模型适合开荒、不适合搬砖，于是用“后台异步编译 + Python 生成器协程 + 失败驱动原地打补丁”把探索和执行彻底拆成两套节奏。**

这套方案的适用边界很清楚：
- **最适合的场景**：高频重复的个人手机日常流、结构相对规范的企业内部 App、以及移动端自动化回归测试（尤其是那些参数每次变、但交互骨架稳定的场景）。只要任务会被重复执行两三次以上，把重推理挪到后台一次性编译，换来 99% 以上的 Token 削减和 2B 小模型接管路由，账面非常划算。
- **不适合直接照搬的场景**：一次性的开放式探索、重视觉理解（如读图/看复杂图文）的任务、以及无障碍树高度残缺的商业重度 App——在这些地方，它还需要跟视觉 Grounding、可靠的非神谕终态校验以及 AEP 组合规划接在一起，才能真正走出 AndroidWorld。

论文结尾提到的下一步方向值得继续跟进：**让高层 LLM 专心做任务拆解和 AEP 组合编排，把底层细碎的 GUI 交互全部下沉给可进化的端侧程序库。** 如果这条“高层推理 + 底层程序化肌肉记忆”的分层能把商业 App 的视觉定位和无神谕校验两块拼图补齐，移动端 Agent 才算真正从“能演示的昂贵玩具”迈向“日常开得起的工具”。

---

## 参考链接

- 论文原文：[ExecDroid: A State-Aware Compilation and Execution Framework for Efficient Mobile Automation (arXiv:2612.36465v1)](https://arxiv.org/abs/2612.36465)
- 论文附带代码仓库：[zjn-astonishe/ExecDroid](https://github.com/zjn-astonishe/ExecDroid)
- 本站相关延展阅读：
  - [EchoPath：GUI Agent 的记忆不是一段上下文，而是一条可重放的执行程序](/blog/2026-09-21-echopath-execution-level-replayable-memory/)
  - [拆解 Mobile Next 三款开源产品：从 mobilecli、mobile-mcp 到 Mobilewright，以及 Coding-First 的成本账怎么算](/blog/2026-11-24-mobilenext-three-oss-and-coding-first-cost/)
  - [Harness Tax 论文深拆：换一套动作接口掉 50 分，GUI Agent 的跨 Harness 稳健度该怎么测？](/blog/2026-12-25-harness-tax-for-gui-agents/)
