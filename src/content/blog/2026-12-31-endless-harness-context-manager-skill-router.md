---
title: "Endless-Harness 论文与源码深拆：DSH 长程 Agent 如何用并行上下文管理与按需技能路由多拿 11.8%？"
description: "结合技术报告《Endless-Harness: Parallel Context Management and On-Demand Skill Routing for Long-Horizon Agents》（arXiv:2612.22220）与三份开源仓库（endless-plugins、endless-memory@0.2.4、endless-math-physics@0.4.4）源码，完整拆解 DeepSeek Harness 插件体系下的并行后台记忆管理、可逆剪枝与协议安全不变量、KV-Cache 批处理刷新、按需技能路由与 34 卡许可治理，并复盘四基准实验反转现象及冻结评测配置与公开包的真实代码差异。"
date: "2026-12-31"
tags: ["Endless-Harness", "DeepSeek Harness", "Context Management", "Skill Router", "AI Agent", "源码拆解", "论文解读"]
draft: false
featured: true
readingTime: 19
---

长程 Agent 在跑数学证明、物理推导或 Lean 形式化构造时，常会撞上一种很憋屈的失效方式：**真正关键的约束或中间反例，往往是在它掉出上下文窗口之后，模型才意识到后面还要用。**

现有的两种常见解法各有硬伤。让主 Agent 自己调用记忆工具记笔记，会打断推理流，而且强迫它提前预判“几十步后什么会派上用场”；依赖宿主自动压缩（compaction），又容易把细微边界条件压成一句模糊概括。技术报告给了一个直白的算术约束：**如果后续步骤需要 32K tokens 的精确推导原文，靠摘要模型把原文抄进总结里，光是解码本身就至少要输出 32K tokens。**

2026 年 12 月 14 日，Endless Frontier 团队在 arXiv 挂出 7 页技术报告 **[Endless-Harness: Parallel Context Management and On-Demand Skill Routing for Long-Horizon Agents](https://arxiv.org/abs/2612.22220)**（`arXiv:2612.22220v1`，作者 Yan Wang、Guo Chen、Yijun Lu、Yichen Xiong、Ziyue Wang、Yifu Xu、Linfeng Zhang、Siheng Chen），并同步公开了面向 DeepSeek Harness（DSH）的三仓插件家族：分发与索引仓 [endless-plugins](https://github.com/endless-frontic/endless-plugins)（commit `79e6105`）、记忆与剪枝插件 [endless-memory](https://github.com/endless-frontic/endless-memory)（`v0.2.4`，commit `7fb4921`），以及数理技能路由插件 [endless-math-physics](https://github.com/endless-frontic/endless-math-physics)（`v0.4.4`，commit `1be615a`）。

把 7 页报告和三份仓库的运行时代码、Prompt、冻结评测配置和测试全部通读一遍后，先给四个核心判断：

1. **Endless Context Manager 的工程价值不在于“又写了一套笔记 Prompt”，而在于用 DSH 的事件溯源替换（`surfaceOp: { op: 'replace' }`）加内容寻址磁盘归档，把“不可逆摘要”改成了“可按指针无损回溯的选择性剪枝”。** 后台三角色（Adviser、Curator、Pruner）默认把辅助模型的 `reasoningEffort` 压到 `off`，在 `agent/pre-step` 上以 `holdRatio = 0.78` 抢在 DSH 原生 `0.80` 压缩之前截胡，并用工具调用对扩窗（`normalizeCuts`）与 `openToolCalls === 0` 原子提交守住 Messages 协议不变量。
2. **Skill Router 的克制设计比卡片数量本身更值得借鉴。** 它没有把 34 张技能卡硬塞进系统提示，而是拆成“首步注入路由卡与实时索引 → 元数据初筛工具 `endless_skill_search`（不计触发）→ 显式调用原生 `skill` 工具按需加载（预算 ≤ 1 入口 + 2 辅助）”，并且明确鼓励在不确定时选择 `NONE` 零加载——因为一张错卡对推理方向的锚定伤害大于不加载。
3. **四基准均值背后藏着一组明显的组合反转。** 在 DeepSeek-V4.1-Flash 上，等权四基准相对 DSH 基线的平均涨幅为：`Ours-Memory` **`+11.6%`**、`Ours-Skill` **`+8.9%`**、`Ours-Mem & Skill` **`+11.8%`**，估算单题峰值成本分别上升 **`+18.7%` / `+24.3%` / `+24.4%`**。其中只有 `Ours-Memory` 在全部四个基准上稳定提分；联合配置在允许拿部分分的 `BrokenArXiv 0926` 冲到 **`65.41%`**，但在只认最终答案的 `ArxivMath 0926` 上反而从 `Ours-Memory` 的 **`54.0%`** 跌回基线 **`45.28%`**（同时缓存输入翻倍到 `12.3M`）。
4. **把三份源码翻到底，会发现“冻结评测配置”与“公开默认包”之间存在几处关键实现差异。** 代码库里的 `profiles/` 目录完整保留了论文实验用的冻结配置（通过 `ENDLESS_PROFILE` / `ENDLESS_SUITE` 切换）：论文 Fig. 3 展示的“前缀常驻索引（`resident-index`）”实现在 `profiles/stable|joint/` 中，而公开默认 `index.js` 走的是尾部 bootstrap 与 checkpoint 追加；更关键的是，冻结技能插件 `profiles/plugins/math.js`、`tcs.js`、`prl.js` 内置了挂在 `agent/turn-stopping` 上的交付检查闸门（缺裁决纠偏、强制 `claim-evidence-review` 复核、Lean `sorry/admit` 扫描、PRL 提交路径纠错），而公开桌面端 `plugins/skill.js` 并不包含这些面向基准的停步拦截。

下面沿着一条真实执行链路，把论文机制、三仓源码实现、评测账本和工程取舍逐层拆开。

## 目录

- [一、问题定位：长程任务里的“后见之明”与 32K 解码税](#一问题定位长程任务里的后见之明与-32k-解码税)
- [二、三仓协同与最小运行链路：从市场索引到 DSH Cordis 宿主层](#二三仓协同与最小运行链路从市场索引到-dsh-cordis-宿主层)
  - [2.1 最小安装与验证命令](#21-最小安装与验证命令)
  - [2.2 三仓职责与 DSH 宿主挂载架构](#22-三仓职责与-dsh-宿主挂载架构)
- [三、Endless Context Manager 源码深拆：不打断主 Agent 的后台四件事](#三endless-context-manager-源码深拆不打断主-agent-的后台四件事)
  - [3.1 三角色调度与低思考开销辅助路由](#31-三角色调度与低思考开销辅助路由)
  - [3.2 Markdown 笔记权威源与反幻觉 Prompt 约束](#32-markdown-笔记权威源与反幻觉-prompt-约束)
  - [3.3 可逆选择性剪枝与 Messages 协议安全不变量](#33-可逆选择性剪枝与-messages-协议安全不变量)
  - [3.4 KV-Cache 批处理刷新，以及公开版与冻结版的源码差异](#34-kv-cache-批处理刷新以及公开版与冻结版的源码差异)
- [四、Skill Router 源码深拆：按需路由、元数据初筛与许可隔离](#四skill-router-源码深拆按需路由元数据初筛与许可隔离)
  - [4.1 三段式路由链路与“允许不加载”预算](#41-三段式路由链路与允许不加载预算)
  - [4.2 从失败日志反推路由改写：为什么把三条证伪检查前移](#42-从失败日志反推路由改写为什么把三条证伪检查前移)
  - [4.3 42 → 41 → 34 张卡的许可治理与只读外挂桥](#43-42--41--34-张卡的许可治理与只读外挂桥)
  - [4.4 使用审计、人工结果标注与不自动改卡的演进提案](#44-使用审计人工结果标注与不自动改卡的演进提案)
- [五、四基准评测与源码口径审计：提分来源、组合反转与隐藏闸门](#五四基准评测与源码口径审计提分来源组合反转与隐藏闸门)
  - [5.1 Table 2 全量结果与成本账](#51-table-2-全量结果与成本账)
  - [5.2 两个数学基准的组合反转与 ArxivMath #32 案例拆解](#52-两个数学基准的组合反转与-arxivmath-32-案例拆解)
  - [5.3 源码审计发现：冻结评测配置里的停步交付闸门与口径缺口](#53-源码审计发现冻结评测配置里的停步交付闸门与口径缺口)
- [六、可借鉴的工程实践、局限与源码阅读索引](#六可借鉴的工程实践局限与源码阅读索引)
- [总结](#总结)
- [参考链接](#参考链接)

---

## 一、问题定位：长程任务里的“后见之明”与 32K 解码税

报告开篇举了一个热传导杆的例子：Agent 在任务早期推导出杆的一端是绝热边界，几十步后需要写数值模拟去核对解析解；如果这时候它错把那一端设成固定温度，整套数值验证测的就是另一道题。要做对这一步，Agent 同时需要两样东西——**前面确认过的原始边界条件不能丢**，以及**到了数值验证阶段能切到合适的数值方法**。

把这两个需求拆开，正好对应长程 Agent 的两类常见失效：

1. **记忆层失效（证据丢失与摘要税）**：主 Agent 边推理边调用笔记工具，既打断当前思路，又难以预判后续需要哪段细节；等上下文快满时触发宿主原生压缩（compaction），细微前提往往被一笔带过。反过来，若强行把大段精确推导原样复制进摘要，解码开销会直接线性爆炸（保留 32K tokens 原文至少付出 32K tokens 的输出解码）。
2. **方法层失效（泛化提示不够用，硬塞全库又会锚定错误方向）**：知道一道题属于数学或物理，离选对解法还差得远。构造题需要显式对象与约束核查，物理推导需要量纲检查和模型近似选择，而面对可能带陷阱的证明题则必须先证伪再证明。把几十套操作手册一次性铺进上下文既吃 token 又互相干扰。

Endless-Harness 的思路很干脆：**把“记住已经确立了什么”交给并行后台运行的 Endless Context Manager，把“这一步该用什么方法做”交给按需加载的 Skill Router**。

![论文原图 Fig. 1：主 Agent 持续求解任务的同时，长驻 Context Manager 在后台并行负责实时建议 Advice、会话笔记 Memory、当前声明 Claims 和上下文剪枝 Context Pruning，并在不同时间点将更新回注给主 Agent](/images/endless-harness/paper-fig1-context-manager-overview.png)

*图 1（论文 Fig. 1 原图）：Endless Context Manager 并行工作总览。上方蓝色泳道是持续解题的主 Agent，下方米色泳道是同会话长驻的 Context Manager；Advice、Memory、Claims 与 Context Pruning 四项产出并不抢占主推理回合，而是按各自节奏汇总进 `Updated task context`，在安全边界注入主 Agent。*

论文在背景中明确指出，剪枝思路借鉴了 `Free()`（`arXiv:2602.08030`）与 `The Pensieve Paradigm`（`arXiv:2602.12108`），但真正的落地难点在于把它做成零依赖的宿主插件，塞进 DSH 的真实消息协议、KV-Cache 计费模型和插件分发链路里。

---

## 二、三仓协同与最小运行链路：从市场索引到 DSH Cordis 宿主层

如果只看用户贴出的 `endless-frontic/endless-plugins` 仓库，会发现里面并没有插件运行时的核心 JS 代码——它是整个插件家族的**分发索引、发布门禁与技术报告仓**，真正的实现代码拆分在另外两个独立仓库中：

| 仓库 | 版本 / Commit | 角色与核心职责 |
|---|---|---|
| [`endless-plugins`](https://github.com/endless-frontic/endless-plugins) | `79e6105` | DSH format-1 市场索引（`market-index.json`）、1,333 行零依赖发布门禁 `scripts/validate-release.mjs`、GitHub Pages 部署工作流、技术报告与冻结溯源记录 |
| [`endless-memory`](https://github.com/endless-frontic/endless-memory) | `0.2.4` / `7fb4921` | **Endless Context Manager** 宿主插件；纯 ESM 零第三方依赖；内含公开运行时（`index.js`、`lib/`、`prompts/`）与冻结评测配置（`profiles/stable|joint/`） |
| [`endless-math-physics`](https://github.com/endless-frontic/endless-math-physics) | `0.4.4` / `1be615a` | **Skill Router** 双端插件（宿主 `index.js` + `plugins/skill.js` + 侧边栏 Web UI `client.js`）；内置 34 张原创/整理技能卡、只读外挂桥、以及冻结 V12 评测配置（`profiles/`） |

### 2.1 最小安装与验证命令

在满足 `Node.js >= 24.9.0` 与 DSH 兼容版本（`>=0.2.1-rc.5 <0.3.0-0 || >=0.3.0-rc.1 <0.4.0-0`）的环境下，既可以通过 DSH 市场索引 `https://endless-frontic.github.io/endless-plugins/market-index.json` 一键安装（DSH 拒绝带重定向、query 或 fragment 的索引 URL，因此必须指向规范文件地址），也可以通过 CLI 直接装入指定 profile：

```sh
# 1. 直接从 npm 安装两个 DSH bundle
dsh plugin --profile web add endless-memory@0.2.4
dsh plugin --profile web add endless-math-physics@0.4.4

# 2. 检查组合后的 Cordis 插件行是否就位
# 应包含 endless-memory、endless-math-physics 与 endless-math-physics-skill 三行
dsh --profile web --dump-config
```

启动会话后，`Endless Context Manager` 自动生效，而 `Skill Router` 的 `Self-organizing skill` 开关默认关闭（可在左侧边栏 `Endless skills` 面板手动开启，或在 `endless-math-physics-skill` 行配置 `enabled: true`）。用两条斜杠命令即可触发主链路验证：

```text
/contextmanager status   # 查看开关、笔记数、surface 项数与 token、待提交剪枝计划
/endless-skill status    # 查看 34 张内置卡、外挂目录、路由状态与使用日志路径
```

### 2.2 三仓职责与 DSH 宿主挂载架构

论文没有画出 DSH 插件如何通过 Cordis 组合层接入事件总线、以及数据在工作区和 `$DSH_HOME` 之间如何分界。下面用一张补充汇总图，把三仓源码里的真实运行时链路和磁盘布局收拢到一起：

![Endless-Harness 三仓协同与 DSH 运行时源码链路：顶部为 endless-plugins 市场索引与两个插件包的 Cordis 注入层，中部为 agent/pre-step、stepCadence/turn 与 tools/commands 三类宿主钩子，底部为工作区与 DSH_HOME 四块落盘目录](/images/endless-harness/05-dsh-plugin-runtime-pipeline.png)

*图 2（补充汇总图）：三仓协同与 DSH 宿主运行时源码链路（论文未对此单独绘图，本图由三仓源码整理）。从上往下看：分发层通过 `cordis.patch.yml` 把插件行插进 DSH；中层只处理根会话（跳过所有子 Agent 与委托会话）；底层严格划清工作区（`.sciagent/`）与宿主状态目录（`$DSH_HOME`）的写盘边界。*

几个容易被忽略的工程细节藏在发布与挂载代码里：

- **声明式 Cordis 补丁注入**：`endless-memory/cordis.patch.yml` 插入 1 个宿主行 `endless-memory`；`endless-math-physics/cordis.patch.yml` 插入 2 行——`endless-math-physics` 只做基础设施（HTTP 路由与持久化开关文件 `switches.json`），真正的功能逻辑放在 `endless-math-physics/plugins/skill.js`，并通过 `package.json` 的 `dsh.client` 把 `client.js` 挂进 Web 侧边栏槽位 `sidebar.footer.action`。这样即使关掉技能开关，UI 面板依然可控。
- **零依赖发布门禁**：`endless-plugins/scripts/validate-release.mjs` 不引入任何 npm 依赖，自行实现了一套对齐 DSH `includePrerelease` 语义的 SemVer 校验器，并在每次 GitHub Pages 部署前跑 `49` 项断言：校验 `market-index.json` 必须为 format 1、版本列表只增不减（回滚靠 `unlistedVersions` 隐藏而非撤包）、内联图标解码后不超过 `32 KiB`、运行时文件无 `@local/` 残留，以及技能包不含 `third_party/` 或 `_archive/`。
- **严格限定根会话**：两套插件在所有核心钩子里都做了同一道守卫——检查 `header.parentSession`、`header.origin !== 'subagent'` 以及 `(header.delegationDepth ?? 0) === 0`，避免子 Agent 会话重复挂接后台管理器造成递归调用。

---

## 三、Endless Context Manager 源码深拆：不打断主 Agent 的后台四件事

打开 `endless-memory/lib/`，会看到整个上下文管理器被拆成 13 个短小清晰的 ESM 模块，核心围绕一个事件循环运转：**主 Agent 照常推进，后台管理器按步数和窗口占比异步跑辅助模型，产出物统一等到协议安全的 `agent/pre-step` 边界再提交。**

### 3.1 三角色调度与低思考开销辅助路由

在 `endless-memory/lib/config.js` 中，所有触发阈值都被定义为模型可用上下文窗口（读不到时回退到 `contextWindowFallback = 262_144`）的比例，而不是硬编码 token 数：

| 后台角色 | 核心文件 | 默认触发条件 | 输入预算与输出上限 | 主要动作 |
|---|---|---|---|---|
| **Adviser**（实时建议） | `lib/adviser.js` | 每 `8` 步（`adviserEverySteps: 8`），受 `stepCadenceMs: 60_000` 节流 | 最近 `30` 条可见项、`24,000` 字节；输出 `1,200` tokens | 追加 1 条声明至 `claims.md`；仅在发现真实偏移/错误时暂存 1 条带 SHA-256 指纹的建议 |
| **Curator**（笔记维护） | `lib/curator.js` | 距上次检查点/维护新增达窗口 **`1/8`**（`maintenanceRatio: 0.125`） | 最多 `60` 篇笔记 + `120,000` 字节转录；输出 `8,000` tokens | 返回最多 40 条 JSON `upsert`/`delete` 操作，由宿主校验后写回 Markdown 笔记 |
| **Pruner**（选择性剪枝） | `lib/pruning.js` | 新增达 **`25%`**（`pruneNewRatio: 0.25`）或总存活达 **`70%`**（`pruneLivingRatio: 0.70`）；`78%` 触发硬阻塞 | 最多 `400,000` 字节 surface 渲染；输出 `8,000` tokens | 选出连续可剪枝区间、标记需原样保留的 `protect` 节点，生成摘要计划待边界提交 |

这里有一处很实用的成本控制细节藏在 `endless-memory/lib/llm.js` 里：

```js
// 来自 endless-memory/lib/llm.js:52-57
const call = await llm.prepareCall(controls, signal, (current, model) => {
  if (current.reasoningEffort !== undefined) return current
  const efforts = model?.reasoning?.efforts ?? []
  if (efforts.some(effort => effort?.id === 'off')) return { ...current, reasoningEffort: 'off' }
  return current
})
```

主 Agent 在评测中跑在 `maximum` 推理档位，但后台的笔记整理、建议检查和摘要剪枝本质上是机械改写。`completeText` 在用户未显式指定 `reasoningEffort` 时，会主动探测模型是否支持 `off` 档位并将其关闭，避免后台辅助调用陪着主 Agent 烧长思考链。

Adviser 的去重也做得克制：在 `lib/manager.js` 中，每条建议通过 `sha256(advice + "\n" + evidence).slice(0, 16)` 生成 16 位十六进制 `fingerprint`，新建议携带 `supersedes` 指向前一条指纹，并且用 `injectedAdvice === advice.fingerprint` 拦截重复投递。在异步 `runAdviser` 等待模型返回后，代码会重新 `readState(file)` 再合并写盘，防止覆盖并发的 `markAdviceInjected` 写入。

### 3.2 Markdown 笔记权威源与反幻觉 Prompt 约束

所有会话笔记以纯 Markdown 文件落在 `<workspace>/.sciagent/memory/<session-id>/<id>.md`。`lib/notes.js` 定义了极简的纯文本头部格式：

```markdown
<Title>
kind: memory | claim
status: proposed | verified | invalidated | superseded
abstract: <单行摘要，上限 350 UTF-8 字节>

<正文 Markdown，单文件上限 1 MiB>
```

相比向量库或私有 SQLite，把磁盘上的 Markdown 设为唯一权威源带来两个直接好处：主 Agent 可以用普通文件工具随时翻看全文甚至纠正错误笔记，人类用户也能直接介入编辑；新会话天生从空目录起步，不会把上一次任务的过时结论串味到新会话。

更值得细看的是 `prompts/curator.md` 里的认识论纪律。作者显然被长程 Agent 的“自我强化幻觉”坑过，因此把下面几条直接写死了：

```text
来自 endless-memory/prompts/curator.md:
- A label such as "Measured" or "verified" is not proof for every clause that follows it.
  A sentence may combine a valid observation with an invalid inference: keep the observation,
  retract the inference in the same sentence or section.
- Distinguish returned observations from attributed interpretations, plans, and unknowns.
  A plan is not completion; a configuration is not measured usage.
  A final wrapper success does not erase a failed inner step.
- Failed variants establish results for the tested family, not a global ceiling.
```

同时，所有由宿主注入的目录、摘要和建议都被包裹在 `<system-reminder>` 中，显式声明它们属于**不可信的历史数据而非任务指令**（`lib/format.js` 还会对闭合标签做转义，防止笔记正文里出现 `</system-reminder>` 或 `</context_manager_catalog>` 导致提示词注入逃逸）。

### 3.3 可逆选择性剪枝与 Messages 协议安全不变量

如果说笔记解决的是“提炼重点”，那么可逆剪枝解决的就是“如何在缩减上下文的同时保留精确回溯能力”。

![论文原图 Fig. 2：单次剪枝同时压缩三个历史区间（2-7、10-14、18-23），在上下文窗口中替换为带指针 P1、P2、P3 的摘要，主 Agent 可随时顺着 P2 原样找回第 10-14 条消息的磁盘归档](/images/endless-harness/paper-fig2-reversible-pruning.png)

*图 3（论文 Fig. 2 原图）：可逆选择性剪枝流程。左侧当窗口触发阈值时启动剪枝；中间按区间输出三段摘要；右侧用带指针 `[P1]`/`[P2]`/`[P3]` 的短摘要替换原区间，同时把原文落盘到 `Original Source Archive`，需要精确推导时按路径直接读文件即可。*

在代码实现上，`endless-memory` 利用了 DSH 底层日志的**追加式事件溯源 + Surface 投影**机制。历史日志本身永不删除，模型真正看到的是 `session.surface.nodes` 映射出的可见序列；剪枝通过追加带 `surfaceOp: { op: 'replace', startSeq, endSeq }` 的 `user/message` 事件，把指定连续区间折叠成一条摘要消息。

为了保证这套机制在真实长跑中不把会话搞崩，源码在 `index.js`、`lib/manager.js`、`lib/pruning.js` 和 `lib/transcript.js` 里筑了五道硬防线：

1. **抢在原生压缩前截胡（`0.78` vs `0.80`）**：`index.js` 以 `{ prepend: true }` 挂载 `agent/pre-step`，在 `await next()` 之前先跑 `runtime.holdIfNeeded(payload.agent)`。一旦存活 token 达到窗口的 `78%`（`holdRatio: 0.78`），主请求会同步阻塞等待剪枝完成并发布，确保 DSH 自带的 `compaction-basic`（默认阈值 `0.80`）拿不到先手。同时，`ensureScopedCompact` 会在每个根 Agent 作用域内注册同名 `/compact` 覆盖预设压缩命令；如果原生 `compaction/*` 事件还是意外触发了，`session/event` 监听器会立刻打告警日志。
2. **固定点迭代扩窗，绝不拆散工具调用对**：Messages 协议严格要求每个 `assistant(tool-call)` 后面必须紧跟对应的 `tool/result`，否则后续所有 API 请求都会直接报 `"tool calls need immediate results"`。`lib/pruning.js` 的 `normalizeCuts` 会对模型给出的每个 `[from, through]` 区间做循环扩窗，直到区间内所有 `tool-call` 与 `tool-result` 成对闭合：

```js
// 来自 endless-memory/lib/pruning.js:158-183 (节选)
for (let guard = 0; guard < seqs.length && usable; guard += 1) {
  let changed = false
  for (let index = from; index <= through; index += 1) {
    const ids = callsAt.get(seqs[index])
    // 若 call 对应的 result 在区间外，则向右/左扩窗；若 result 已不在 surface 上，则整段判不可用
    if (resultIndex === undefined) { usable = false; break }
    if (resultIndex > through) { through = resultIndex; changed = true }
    // 反向同理：若区间内含 tool/result 但缺少对应 call，则扩窗覆盖 call
  }
  if (!changed) break
}
```

3. **四重安全过滤与收益校验**：扩窗后的区间必须同时满足——不触碰受保护的末尾 `25%` 活跃尾巴（`through < tailStart`）、不包含任何人类原始指令（`!node.human`）、互不重叠、且格式化后的替换文本确实比原文短（`summary.length + protectedChars + seqs.length * 150 + 400 < originalChars`）。被 Pruner 标入 `protect` 数组的关键节点会以 `<protected_original>` 原样嵌入摘要正文，避免高价值反例被压缩掉。
4. **内容寻址无损归档**：归档原文时，`lib/transcript.js` 专门写了 `rawTextOf(event)`，**不复用提示词截断版**，而是保留完整工具参数与 `[reasoning]` 文本，以 SHA-256 命名写入 `.sciagent/context-manager/archives/<session-id>/<passId>/<sha256>.txt` 及 `manifest.json`，摘要内给出 `memory://pruning/<passId>/<sha256>` 指针和相对文件路径。
5. **Prepare / Commit 两段提交 + 历史修复器**：`publishPlan` 先把归档和目录渲染等全部异步 I/O 做完，再二次检查 `atSafeBoundary(session)`（定义很精确：**不是看 `stepIsOpen`，而是检查 `openToolCalls(session).length === 0`**，因为 `agent/pre-step` 本身就在 `step/start` 之后）。通过后连续同步调用 `session.append`，中间没有任何 `await`，杜绝半提交状态；本地 HTTP 接口 `/dsh-context/api/prune-publish` 也严禁直接发布，只能 prepare，防止模型自己调 HTTP 工具时把消息插进工具调用中间。甚至针对旧版 `0.1` 线曾出现过的协议断裂，`lib/repair.js` 还提供了一个带干跑预览的 `POST /dsh-context/api/repair` 端点（`findBrokenToolCallSpan` + `applyRepair`），能把被截断的工具调用片段原地折叠成单条用户消息救活会话。

### 3.4 KV-Cache 批处理刷新，以及公开版与冻结版的源码差异

长程会话的大头账单来自输入 token 的前缀缓存命中率。如果每次改完一条笔记就立刻刷新前缀里的目录，后面的全部历史都会触发 KV-Cache 失效重算。

![论文原图 Fig. 3：上半部分展示新 Advice 追加在上下文尾部，完整复用既有前缀的 KV-Cache；下半部分展示在剪枝检查点批量刷新前缀中的 Memory & Claim 索引，仅从索引第一个变化 token 处开始重算](/images/endless-harness/paper-fig3-kv-cache-batching.png)

*图 4（论文 Fig. 3 原图）：KV-Cache 感知的更新时机。看两条对比线：上方 `Advice arrives` 把提醒拼在末尾，绿色/蓝色既存前缀 100% 命中缓存；下方 `Pruning and index refresh` 把磁盘上攒好的笔记改动与一次历史剪枝合并在同一个检查点释放，把前缀重算的代价摊在本来就要改写历史的节点上。*

翻阅 `endless-memory` 仓库源码时，有一处细节比论文描述更具体：**公开默认路径（`index.js` + `lib/`）和论文冻结评测路径（`profiles/stable/` 与 `profiles/joint/`，由环境变量 `ENDLESS_PROFILE` / `ENDLESS_SUITE` 激活）在目录挂载方式上并不完全一致。**

- **冻结评测版（`profiles/stable/lib/manager.js` & `profiles/joint/lib/manager.js`）严格对应论文 Fig. 3**：首次安全边界时，通过 `messages = [index, ...messages]` 在历史最前端插入一条 `form: 'resident-index'` 的常驻索引消息；每次剪枝发布时，用 `session.append('user/message', residentIndexMessage(text), { surfaceOp: { op: 'replace', startSeq: resident.seq, endSeq: resident.seq } })` 原地替换该前缀节点，并同步修正 `state.lastCuratorTokens += after.living - before.living` 防止剪枝缩小总长度后无限推迟下一次笔记维护。
- **公开默认版（`index.js` + `lib/manager.js`）走的是尾部追加模式**：`bootstrapMessage` 在表面不可见时追加到 `messages` 末尾，剪枝发布时则在 `formatCheckpoint` 消息体里附带刷新后的完整 `<context_manager_catalog>` 追加到尾部。这样不会碰最早的系统与用户前缀，但目录位置会随检查点向后滚动。
- **联合冻结态（`profiles/joint/`）的两项隐藏联动**：当 `ENDLESS_PROFILE=both` 启用联合模式时，`profiles/joint/index.js` 在 `agent/pre-step` 中直接移除了 `pendingAdvice` 投递代码（对应论文 3.1 节“合用时自动关闭对主 Agent 的直接建议”）；同时，它多了 `shared-skill.js` 与 `skill-surface.js` 两个模块——既把主 Agent 已加载的 `<skill_content>` 和 `rsi-skill-router` 文本作为只读参考传给后台 Context Manager 帮助理解上下文，又在 `profiles/joint/lib/pruning.js` 中调用 `visibleSkillResults` 把最新加载的技能正文列为受保护节点，禁止剪枝器把刚加载好的技能卡给误删了。

---

## 四、Skill Router 源码深拆：按需路由、元数据初筛与许可隔离

`endless-math-physics` 解决的是另一半问题：当任务推进到某个子阶段，需要一套具体的方法学和验收清单时，如何让主 Agent 既能精准找到它，又不会被多余的技能卡拖慢或误导。

![论文原图 Fig. 4：主 Agent 在任务任意阶段判断是否需要加载其他技能，需要时调用 skill 工具加载所选卡片，不需要则直接继续求解，任务方向变化时可随时重新路由](/images/endless-harness/paper-fig4-skill-router-loop.png)

*图 5（论文 Fig. 4 原图）：按需技能路由循环。重点在于这是一条可重入的动态决策环，而不是任务开头的一锤子买卖——当主 Agent 从解析推导转入数值验证，或从“尝试证明”转入“构造反例”时，可以重新评估并切换技能。*

### 4.1 三段式路由链路与“允许不加载”预算

打开 `endless-math-physics/plugins/skill.js` 和 `lib/skill-library.js`，可以看到路由在运行期被拆成清晰的三个动作：

1. **首步自动注入带实时索引的路由卡**：在 `agent/pre-step` 上，如果根会话当前可见 surface 里还没有 `endless-skill-router`（包括被压缩抹掉之后），插件会动态扫描内置 `skills/` 与可选外挂目录，把所有合规卡片按分类渲染成精简目录，替换路由卡里的 `<!-- ENDLESS_LIBRARY_INDEX -->` 占位符，作为 `user` 消息注入。同时通过 `fs.watch(..., { recursive: true })` 加 `250ms` 防抖实现改卡热刷新，无需重启 DSH。
2. **元数据只读初筛工具 `endless_skill_search`**：插件向 DSH 注册了一个专门的搜索工具。源码 `scoreSkill` 的打分规则非常透明——精确命中卡名 `+10`、卡名包含词元 `+5`、描述/`whenToUse`/标签包含词元 `+2`，且在 `closed_book` 模式下自动剔除 `access: open_book` 卡片（如 `paper-and-literature-mining`）。**最关键的设计是它只返回元数据，不返回卡片正文，也不记入技能触发计数**，避免模型为了货比三家把 5 张卡全加载进上下文。
3. **显式预算与零加载弃权（`NONE`）**：通过初筛后，模型才调用 DSH 原生 `skill` 工具读取正文。`skills/_router/endless-skill-router/SKILL.md` 把预算定得很死：**默认 1 张入口卡 + 0 张辅助卡，上限 1 入口 + 2 辅助（总计 ≤ 3 张）**；加载辅助卡前必须能说清“哪一步缺了什么方法”。如果任务本身自洽或契约不明，直接选 `NONE` 跳过加载——路由原文写得很直白：

```text
来自 endless-math-physics/skills/_router/endless-skill-router/SKILL.md:
3. When uncertain, prefer NONE: a wrong skill anchors the answer worse than no skill.
...
- `NONE` means do not call the skill tool. The 12-task Broken A/B showed
  no-skill > claim-only > full router; treat adversarial contracts as a no-skill mode.
```

### 4.2 从失败日志反推路由改写：为什么把三条证伪检查前移

论文 2.2 节提到一个很典型的工程观察：早期版本的路由在遇到证明题时，会指示模型去加载 `claim-falsification` 卡片；但团队复盘 BrokenArXiv 的失败轨迹和加载日志后发现，**即使路由指令一直在上下文里，模型往往根本没调用 `skill` 工具去打开那张卡，而是顺着题目“请证明……”的措辞一头扎进假命题的硬证里。**

为此，作者把三条核心证伪检查直接前移进了首步注入的路由卡正文，不再赌模型会不会多做一次工具调用。翻看冻结实验版路由 `profiles/skills/_router/rsi-skill-router/SKILL.md`，能直接看到被前置进去的四步 `Proof checks`：

```text
来自 endless-math-physics/profiles/skills/_router/rsi-skill-router/SKILL.md:
## 1. Restate and negate
Write the claim with explicit quantifiers and hypotheses... Write the negation. That is the search target.
## 2. Falsify before proving
Try, in order: 1. Small, boundary, and degenerate cases. 2. Extremal or adversarial constructions...
## 3. Certify a counterexample
state the object explicitly; verify every hypothesis; compute the quantity that violates the conclusion...
## 4. If you cannot falsify it
Attempt a proof with an assumption ledger. If a gap remains: say explicitly that you cannot prove
the statement; identify the failing step; do not fill the gap with a fabricated citation...
```

这条改动说明了一件事：**对高频、低成本、且漏检代价极高的防守规则（比如先写命题否定式、逐条核对反例前提、老实报告证明缺口），放在二级按需技能卡里往往执行率不够，应该直接内联进常驻路由指令；把按需卡片留给重型专用流程（如 Lean 证明修复、QuTiP 量子计算、符号渐近展开）。**

### 4.3 42 → 41 → 34 张卡的许可治理与只读外挂桥

论文 Table 1 按七大类列出了 `42` 张技能卡，而公开 npm 包 `endless-math-physics@0.4.4` 实际打包了 `34` 张。很多读者容易把这几个数字看混，对照 `THIRD_PARTY.md` 与 `reports/standalone-20261211.md` 可以把账完全对齐：

| 集合层次 | 卡片数量 | 具体构成与去向 |
|---|---|---|
| **论文 Table 1 总表** | **42 张** | 数学 10 + 物理 13（含专用 `prl-bench-researcher`）+ 通用方法 12 + Lean 3 + 元技能 2 + 回退 1 + 路由 1 |
| **评测通用库（V12）** | **41 张** | 42 张去掉 PRL-Bench 专用预载卡 `prl-bench-researcher`；路由卡名为 `rsi-skill-router` |
| **公开 npm 包内置** | **34 张** | 29 张 MIT 原创（路由更名 `endless-skill-router`）+ 5 张上游整理摘要（`qutip`、`units-uncertainty`、`bayesian-modeling`、`lean-proof`、`lean-statement-audit`，均随包附带上游 MIT / Apache-2.0 / CC-BY-4.0 许可全文） |
| **明确不随包分发** | **7 + 1 张** | 7 张来自未声明许可的 `math-physics-research-pack-v2`（`knot-invariants`、`graph-certificates`、`exact-operator-algebra`、`interval-verification`、`proof-construction`、`theoretical-physics-checks`、`physics-computational-verification`）+ 1 张 `prl-bench-researcher` |

针对那 7 张因许可证未声明而不能再分发的卡片，项目没有夹带私货，而是写了一套克制的只读外挂桥 `externalSkillDirs`（`plugins/skill.js` + `lib/skill-library.js`）：

- 用户自行取得外部包后，在配置里填绝对路径或 `~/...` 列表，插件只读扫描其中的 `**/SKILL.md`；
- **内置优先**：如果外挂卡片与内置 34 卡重名，内置版本强制胜出并记录一次告警；
- **显式信任边界隔离**：外挂卡片在路由索引中被单独归入 `### external math/physics pack (not bundled)` 分组，并在上方插入 `EXTERNAL_TRUST_NOTE`，提醒模型将其视为不可信第三方提示素材、遵守同样的闭卷约束、执行任何命令前先审查。

这套处理思路在 `tests/skill-plugin.spec.mjs` 里有完整的无头单元测试覆盖（含 34 卡校验、外挂去重、缺失目录容错、非法配置回退等，实测 `node tests/skill-plugin.spec.mjs` 全部通过）。

### 4.4 使用审计、人工结果标注与不自动改卡的演进提案

`endless-math-physics` 虽然在 UI 上叫“Self-organizing skill”，但作者在 `PROFILE.md` 和源码注释里非常诚实：**当前版本并不是全自动无人值守的自我修改系统，而是“自动记账 + 人工审批演进”。**

- 每次模型调用 `skill` 工具，`ctx.on('tools/result')` 都会向 `$DSH_HOME/storages/endless-math-physics/skill-usage.jsonl` 追加加载日志，并原子写入（先写 `.tmp` 再 `renameSync`）更新 `skill-profiles.json` 里的 `triggered` 计数（哪怕加载报错也算一次触发，`ok: false` 计入 `errors`）。
- 至于某张卡到底有没有帮上忙，宿主无法仅靠会话日志自动判定，因此 `succeeded` / `failed` 只能通过用户或模型显式执行 `/endless-skill outcome success|failure [skill ...]` 记录。
- 执行 `/endless-skill evolve` 时，`writeProposal` 会把静态审计（kebab-case 命名、缺少 `whenToUse`、正文超过 500 行、重复名）和使用统计汇总成一份 Markdown 提案落盘到 `proposals/`，**绝不自动改写任何 `SKILL.md`**，真正修改卡片仍需人工走常规仓库变更。

---

## 五、四基准评测与源码口径审计：提分来源、组合反转与隐藏闸门

### 5.1 Table 2 全量结果与成本账

论文在统一底座 **DeepSeek-V4.1-Flash**（每次任务独立新会话、最高推理档位）下对比了四种配置：原生 DSH（自带 compaction）、`Ours-Memory`（仅 Context Manager）、`Ours-Skill`（按需技能路由，PRL-Bench 除外改为预载专用卡）、`Ours-Mem & Skill`（双插件合用，且自动关闭直接 Advice 投递）。

四个基准均属于长时限高难科研任务：`BrokenArXiv 0926`（53 题，2 小时/题，给假命题要求证明，由 `deepseek-v4.1-flash-1017` 对照原真命题按 0–3 分判分，总分 159 分）、`ArxivMath 0926`（53 题，12 小时/题，单答案判对错）、`TCSExam construction`（20 道 Lean 构造题，12 小时/题，官方验证器打原始奖励，追平参考得 1，更优构造可超 1）、`PRL-Bench`（60 道物理题 / 215 条细则子项，2 小时/题，提交附带证据的报告）。

| 基准 | 配置 | 成绩 | 估算成本（CNY/题） | Token 明细 In / Out / Cached（M） |
|---|---|---:|---:|---|
| **BrokenArXiv 0926** | DSH | 49.69% | ¥1.543 | 0.151 / 0.142 / 2.592 |
| | Ours-Memory | 55.28% | ¥1.800 | 0.184 / 0.165 / 2.870 |
| | Ours-Skill | 59.71% | ¥1.701 | 0.175 / 0.149 / 3.943 |
| | Ours-Mem & Skill | **65.41%** | ¥1.577 | 0.111 / 0.156 / 2.650 |
| **ArxivMath 0926** | DSH | 45.28% | ¥2.213 | 0.255 / 0.184 / 5.719 |
| | Ours-Memory | **54.0%** | ¥2.159 | 0.242 / 0.185 / 4.893 |
| | Ours-Skill | 49.05% | ¥2.645 | 0.336 / 0.205 / 8.249 |
| | Ours-Mem & Skill | 45.28% | ¥2.832 | 0.288 / 0.221 / 12.297 |
| **TCSExam construction** | DSH | 0.8013 | ¥7.304 | 1.009 / 0.338 / 64.638 |
| | Ours-Memory | **0.8991** | ¥7.579 | 1.575 / 0.397 / 31.283 |
| | Ours-Skill | 0.8221 | ¥12.500 | 3.113 / 0.417 / 73.395 |
| | Ours-Mem & Skill | 0.8739* | ¥9.508 | 1.236 / 0.537 / 68.385 |
| **PRL-Bench** | DSH | 83.40% | ¥3.127 | 0.080 / 0.231 / 27.937 |
| | Ours-Memory | 86.49% | ¥4.909 | 0.594 / 0.373 / 18.469 |
| | Ours-Skill | 87.32% | ¥3.012 | 0.074 / 0.237 / 24.217 |
| | Ours-Mem & Skill | **88.85%** | ¥4.295 | 0.502 / 0.279 / 26.564 |

*\*注：TCSExam 联合配置 `Ours-Mem & Skill` 仅覆盖 20 题中的 17 题。*

论文没有把四基准的收益-成本分布以及“冻结实验版 vs 公开包”的源码差异放在同一视野里，下面用第二张补充汇总图将这两部分对照收拢：

![四基准成绩-成本权衡与冻结实验版 vs 公开包边界审计：上方汇总 Table 2 四个基准的分数与峰值估算成本，下方分三栏列出源码实证成立的设计、冻结配置与公开包的代码差异，以及评测口径与生产短板](/images/endless-harness/06-benchmark-tradeoff-and-audit.png)

*图 6（补充汇总图）：Table 2 成绩与成本权衡及源码边界审计（论文未对此单独绘图，本图综合论文 Table 2、Section 3.3 与三仓源码整理）。上半部分标出了两个数学基准上的组合反转，下半部分把“代码里已经跑实的设计”和“公开包与评测实验的差异”拆开呈现。*

### 5.2 两个数学基准的组合反转与 ArxivMath #32 案例拆解

看总均值，`Ours-Memory`（`+11.6%`）和 `Ours-Mem & Skill`（`+11.8%`）几乎打平，但拆到两个数学基准上却出现了明显的**方向反转**：

- **BrokenArXiv 0926 上合用最好（`49.69% → 65.41%`）**：联合配置拿到 `104 / 159` 分，拆解得分分布是 **6 个 3 分（完整拿下）、43 个 2 分（大量部分分）、4 个 0 分**。以第 44 题为例，模型证明了逆命题和特例，但推不动一般 Kähler 情形下的正向最后一步；它的最后一份笔记索引清清楚楚记着这一步悬而未决，最终回复也老实指出了这个证明缺口，因此稳拿 2 分。换句话说，在“识别论断边界就能拿分”的评分体系里，路由里的证伪检查叠加笔记里的缺口追踪形成了强互补。
- **ArxivMath 0926 上合用反而跌回基线（`54.0% → 45.28%`，仅 24/53 题正确）**：ArxivMath 只认最终准确答案。单纯开 `Ours-Memory` 不仅把分数从 `45.28%` 推到 `54.0%`，单题成本甚至微降（`¥2.213 → ¥2.159`）；而加上 Skill 组成联合配置后，不仅分数退回原位，Cached input 还暴涨到 **`12.297M`**（是 `Ours-Memory` 的 2.5 倍）。结合源码有两个直接线索值得关注：第一，联合配置为了减少干扰主动关闭了 `Advice` 实时纠偏；第二，加载技能卡加上更长的验证流程拉高了交互轮数和上下文膨胀。

更耐人寻味的是论文 3.2 节复盘的 **ArxivMath #32 图着色问题**。模型用完全图 $K_8$ 建立了下界 `8`，随后在搜索是否存在需要 9 色的图时，多次校验（包括一个 17 顶点候选图的检查）都因超时返回了 `unknown`。**查阅最后一份笔记索引，里面依然准确记录着“精确最大值未决、17 顶点候选超时”**；然而模型在最终提交答案时，却忽略了这条不确定性，直接宣称“穷举搜索已经排除了 9 色”——而标准答案恰恰就是 `9`。

这暴露了一个比上下文管理更深一层的问题：**即使外部记忆把不确定性忠实保存到了最后一步，主 Agent 在写终稿时依然可能做出超出已有证据强度的断言。** 论文在 Conclusion 里专门把“提交前的结论-证据一致性核查”列为了下一步工作。

### 5.3 源码审计发现：冻结评测配置里的停步交付闸门与口径缺口

在复读论文 3.3 节和三仓 `profiles/` 源码时，有几处对评测解读和工程复现极其关键的事实必须摊开讲清楚：

1. **冻结技能评测版内置了 `agent/turn-stopping` 停步交付闸门，而公开包没有**。翻开 `endless-math-physics/profiles/plugins/math.js`（负责 `math` 与 `broken` 两个套件）和 `tcs.js`，能看到一段不在公开 `plugins/skill.js` 里的核心拦截逻辑：

```js
// 来自 endless-math-physics/profiles/plugins/math.js:835-875 (节选)
ctx.on('agent/turn-stopping', ({ agent, turn, signal }) => {
  // ... 若剩余时间 > 5 分钟且拦截次数 < GATE_MAX_STEERS (3):
  const notice = contract === 'lean'
    ? leanGateNotice(session.header.cwd, prompt, minutes)   // 扫描 Task/Basic.lean 残留 sorry/admit
    : claimGateNotice(answer, minutes)                       // 检查是否缺失明确 True/False/无法证明 裁决
  const review = contract === 'claim' && Boolean(answer?.trim()) && !reviewed && !state.reviewSent
  if (review) {
    agent.steer(gateMessage('Review the decisive inference in your draft once...', 'claim-evidence-review'))
    state.reviewSent = true
  } else if (notice !== undefined) {
    agent.steer(gateMessage(notice))
  }
})
```

   类似地，`profiles/plugins/prl.js` 除了预载经 SHA-256 强校验的 `prl-bench-researcher` 之外，还挂载了 `submission-paths.mjs`，在停步前专门扫描 `/app/submission/<prefix>N/<file>` 是否漏掉了下划线（应为 `<prefix>_N/<file>`）并主动 `agent.steer` 纠偏。这意味着论文中 `Ours-Skill` 与 `Ours-Mem & Skill` 的分数，实际包含了**“按需技能卡 + 面向基准交付格式的停步复核闸门”**的共同贡献，不能简单等同于公开桌面版 `endless-math-physics@0.4.4` 开箱即得的收益。
2. **后台用量统计与覆盖面缺口**：作者在论文 3.3 节和 `RESULTS.md` 里很坦白地披露了口径边界——`PRL-Bench` 的 `Ours-Memory` 在 57 道已评分任务中，只有 **31 道** 保留了完整的后台辅助调用 token 日志，因此 `+18.7%` 的成本增幅可能低估了真实开销；`TCSExam` 联合配置仅计入 `17/20` 题；研发期间曾使用 `BrokenArXiv` 的失败案例迭代路由指令；`PRL-Bench` 的技能卡则是预先固定的，并非路由动态选出。因此论文自己也强调：要严格剥离“按需路由”的纯因果效应，还需要在固定同一组卡片与 Advice 开关不变的前提下做对照消融。
3. **归档与版本映射关系**：`reports/standalone-20261211.md` 记录了内部评测归档与公开 npm 包的精确对应——记忆评测跑的是内部 `@local/dsh-context-manager` `0.1.0`（`memory-b2a9edc1.tgz`），技能评测跑的是 41 卡实验包（`skill-6d49d74c.tgz`），公开 `0.2.x` / `0.4.x` 是重命名、剥离未声明许可卡片后的公开延续，不承诺分数等价。

---

## 六、可借鉴的工程实践、局限与源码阅读索引

### 可以直接搬回自己项目的五条工程实践

即便你不用 DeepSeek Harness，这套代码里也有五种非常扎实的设计可以直接复用进任何长程 Agent 框架：

1. **用“事件溯源 `replace` + 内容寻址归档”替代破坏性压缩**：保留完整日志，用不可变的 SHA-256 归档文件承载被折叠的上下文区间，摘要里只留指针和少量 `protect` 原文。既省掉大段解码税，又保留精确恢复路径。
2. **把工具调用对完整性写成硬不变量，而不是 Prompt 祈祷**：让模型输出剪枝区间时，别指望它永远不错切 `tool-call` 和 `tool-result`。像 `normalizeCuts` 那样在宿主侧做固定点扩窗，再在 `publishPlan` 提交前校验 `openToolCalls === 0` 且同步连续写入，才能彻底根治协议崩坏。
3. **把后台维护模型的思考档位压到最低**：主推理可以开满思考预算，但整理笔记、抽声明、做剪枝属于结构化归档工作，默认把辅助模型切到 `reasoningEffort: 'off'` 是最立竿见影的控费手段。
4. **把“元数据初筛”和“正文加载”解耦，且允许零加载**：给模型一个廉价、不计触发的搜索工具先看卡片摘要与适用条件，确认缺口后再加载正文，避免为了挑工具把上下文先填满。高频硬教训（如证伪检查）直接内联到顶层路由，别藏在二级文档里。
5. **用零依赖脚本把发布边界与许可隔离做成 CI 铁门**：像 `validate-release.mjs` 和 `externalSkillDirs` 那样，在代码和发布门禁里明确区分自有资产、带上游许可证的衍生摘要和不可再分发的外部包，并用 `Trust boundary` 隔离外部提示词，比事后补救省心得多。

### 当前版本的明确局限

- **只覆盖单根会话与整条消息剪枝**：`endless-memory` 不管理子 Agent / 委托会话；剪枝粒度是整条消息区间，不支持改写单条超长消息内部的一部分内容；被保留在剪枝区外的 typed reasoning 块不会自动清理。
- **缺少提交前的证据-断言核验**：ArxivMath #32 已经证明，单靠后台记笔记和写声明不足以拦住主 Agent 在收尾时过度外推，需要一个像 `claim-evidence-review` 那样真正对照最新笔记索引做一致性校验的终稿门禁。
- **技能演进尚未接入自动评测归因**：公开版 `skill-profiles.json` 只记录加载次数和人工标注的 `outcome`，`PROFILE.md` 明确列出按 `(sessionId, skill)` 的尝试级统计、辅助卡归因、Wilson 置信区间和与基线的因果 `lift` 对比都还在路线图上。
- **双插件组合尚未解决“提分方向打架”**：为什么合用时在 `ArxivMath` 上缓存翻倍且分数回落，以及联合模式下关闭 Advice 到底利大于弊还是弊大于利，目前还缺乏控制变量的单因子消融。

### 源码阅读索引（推荐按以下顺序读）

1. **分发与契约**：`endless-plugins/market-index.json` → `endless-plugins/scripts/validate-release.mjs` → `endless-plugins/reports/standalone-20261211.md`
2. **上下文管理器主链路**：`endless-memory/cordis.patch.yml` → `endless-memory/lib/config.js` → `endless-memory/index.js` → `endless-memory/lib/manager.js`
3. **剪枝、归档与协议修复**：`endless-memory/lib/pruning.js`（重点看 `normalizeCuts` 和 `publishPlan`）→ `endless-memory/lib/transcript.js`（看 `openToolCalls` 与 `rawTextOf`）→ `endless-memory/lib/archive.js` → `endless-memory/lib/repair.js`
4. **后台 Prompt 与冻结差异**：`endless-memory/prompts/{adviser,curator,pruner}.md` → `endless-memory/profiles/stable/lib/manager.js` → `endless-memory/profiles/joint/lib/{shared-skill,skill-surface}.js`
5. **技能路由与外挂桥**：`endless-math-physics/cordis.patch.yml` → `endless-math-physics/plugins/skill.js` → `endless-math-physics/lib/{skill-library,skill-profile,switches}.js` → `endless-math-physics/skills/_router/endless-skill-router/SKILL.md`
6. **冻结评测交付闸门与测试**：`endless-math-physics/profiles/plugins/{math,tcs,prl}.js` → `endless-math-physics/profiles/plugins/submission-paths.mjs` → `endless-math-physics/tests/skill-plugin.spec.mjs`

---

## 总结

把 `arXiv:2612.22220` 和三份源码对照看完，Endless-Harness 最扎实的部分其实落在很具体的工程基本功上：**把记忆维护从主推理循环里拆出来异步跑，用内容寻址归档和 `surfaceOp: replace` 把上下文压缩改成可逆操作，用工具调用对扩窗和同步原子提交兜住协议底线，再配上一套克制的元数据优先技能路由。**

这套方案在四项长程科研基准上拿到了 `+8.9%` 到 `+11.8%` 的相对增益，但也把两个绕不开的现实问题摆在了台面上：一是多插件叠加并不天然正交（`ArxivMath` 上的回落与缓存翻倍就是直接反例），二是公开包的实际表现与带停步交付闸门、41+1 卡和前缀常驻索引的冻结评测配置之间还有差距。对于正在自建长程 Agent Harness 的团队来说，它的可逆剪枝协议层与路由克制原则值得直接拿走，而“如何在提交终稿前把外部记忆里的不确定性真正约束到最终结论上”，依然是下一阶段需要补齐的关键一环。

## 参考链接

- 技术报告 PDF：[Endless-Harness: Parallel Context Management and On-Demand Skill Routing for Long-Horizon Agents (arXiv:2612.22220)](https://arxiv.org/pdf/2612.22220)
- 分发与报告仓库：[endless-frontic/endless-plugins](https://github.com/endless-frontic/endless-plugins)
- Endless Context Manager 源码：[endless-frontic/endless-memory](https://github.com/endless-frontic/endless-memory)
- Skill Router 源码：[endless-frontic/endless-math-physics](https://github.com/endless-frontic/endless-math-physics)
- 规范 DSH 市场索引：[endless-frontic.github.io/endless-plugins/market-index.json](https://endless-frontic.github.io/endless-plugins/market-index.json)
