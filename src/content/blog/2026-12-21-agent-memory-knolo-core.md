---
title: "Agent Memory 选型与 Knolo 源码拆解：两个 Agent 如何核对同一份证据？"
description: "对比 Mem0、LangMem、Hindsight、Graphiti 和 Cognee，再用两组离线实验拆解 Knolo：一条引文如何跨 MCP 会话回读，为什么同一份证据图能给出两组都通过验证的结果。"
date: "2026-12-21"
tags: ["Agent Memory", "Knolo", "AI Agent", "MCP", "知识图谱", "源码拆解"]
draft: false
featured: true
readingTime: 19
---

客服 Agent 说，企业年付套餐有 **30 天**退款期。复核 Agent 收到的交接记录里却写着 **14 天**。两边一查，政策里两个数字都有：30 天写在年付条款，14 天写在月付条款。

遇到这种分歧，我想先排除三个可能：两边读的政策版本不同，检索时返回了月付条款，或者交接时把数字写错了。只看两条聊天记录，很难分清是哪一步出了问题。

在 [Knolo](https://github.com/HiveForensics-AI/knolo-core) 的离线示例里，可以把这三步分开查。我在本机开了两个 MCP 会话，拿同一份资料做复核。把引文中的 30 改成 14 后，**镜像校验仍然通过，回读原文却能准确发现差异**。第二组实验里，我只改了一项检索要求，原本能限制客户取消订单的合同条款就从最终证据集里消失了。

这两组结果指向 Agent Memory 选型里容易被忽略的一个区别：**记住上次谈了什么，和让另一个 Agent 独立复查上次凭什么这么说，需要保存的东西不同。**

## 一、五个开源 Memory 项目，分别适合记什么？

之前写 [Codex Memory](/blog/2026-07-21-codex-memory-implementation/) 时，重点是从历史会话里整理经验，供下次工作使用。把场景换成客服系统，一次退款咨询里就有好几种值得记住的信息。它们的有效期不同，能改动它们的人也不同。

| 项目 | 在退款场景里可以交给它的事 | 接入时先看哪里 |
| --- | --- | --- |
| [Mem0](https://github.com/mem0ai/mem0) | 记住用户希望通过邮件收到处理结果 | 用 `add` 写入对话，`search` 按 `user_id` 过滤召回 |
| [LangMem](https://github.com/langchain-ai/langmem) | 让 Agent 当场记录用户纠正，也可以等会话结束后再整理 | LangGraph Store 的命名空间、管理和搜索工具、后台记忆管理器 |
| [Hindsight](https://github.com/hindsightai/hindsight) | 回顾同类工单，归纳过去在哪些条件下需要升级处理 | 在同一个 memory bank 里区分 `retain`、`recall` 和 `reflect` |
| [Graphiti](https://github.com/getzep/graphiti) | 查用户提交申请那天属于哪个套餐，后来何时变更 | 关系的有效时间、旧事实失效记录和混合检索 |
| [Cognee](https://github.com/topoteretes/cognee) | 把套餐说明、产品手册和工单里的实体关联起来 | `remember` 区分会话与持久图谱，`recall` 选择检索方式 |

如果只需要跨会话记住偏好，我会从 **Mem0** 开始。已经用 LangGraph，而且在意“谁在什么时候写入”，我会优先试 **LangMem**。这两个选择的分水岭是写入时机：用户刚说“别再发短信”，当前轮就要改；从几十轮谈话中整理长期偏好，可以放到后台。涉及真实通知，最终还得读业务系统里的订阅设置。

**Graphiti 和 Cognee 都有图，选型问题却不同。** 申请时是年付、今天是月付，两个事实可以同时成立，Graphiti 保留历史有效区间的价值就在这里。想从产品名一路找到相关套餐和说明文档，我会先试 Cognee。至于 Hindsight，`recall` 取回记忆，`reflect` 在记忆上综合回答。把后者写进工单时，最好标清它是归纳结果，别让下一位客服把经验当条款。

还有一个问题没回答：复核方没有权限直连客服系统的记忆库，只能拿到一份获准共享的资料，怎么核对当时那句话？这正是 Knolo 的切入点。

## 二、Knolo 共享的是哪一层？

以下分析固定在 [knolo-core 的 6b32d41](https://github.com/HiveForensics-AI/knolo-core/tree/6b32d41f91616cb8a7715a974fbe9785442fb70d)，对应 `@knolo/core 6.2.6`、`@knolo/tools 0.2.4`、`@knolo/mcp 0.2.5`。仓库里同时出现 V5 和 V6：**V5 是知识镜像格式，V6 在它上面增加了按证据要求检索的能力**。普通搜索不需要先建图。

![Knolo 架构：从文档构建 V5 知识镜像，接收端本地挂载后，可直接检索原文，也可借助证据图和计划运行 KAR。](/images/knolo-memory/architecture.png)

*图 1：上面是一份镜像的交接过程，下面是接收端可以选择的两条读取路径。*

看右上角的接收端。它先拿到镜像文件和预期摘要，再由本地工具挂载。**MCP 在这里是读资料的接口，不是传文件的通道。** 示例里的 MCP Server 通过标准输入输出和宿主通信，不替你下载镜像，也不替你调用模型。

生产端可以直接交付文件，或者通过 Hub 分发公开包。私下交给另一个节点时，[Exchange](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/docs/guides/agents-sharing-knowledge.md#5-hand-a-private-image-to-one-peer) 支持在线拉取和离线导入。接收后文件进入本地缓存，宿主另行决定是否采用。这样复核昨天的工单时，即使今天发布了新政策，也能继续读昨天那一版。

### 同一段文字，不一定是同一次提交

从 [`createKnowledgeImageV5`](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/packages/core/src/knowledge_image_v5.ts#L259-L406) 看，写入分三步：

1. **对象**：把类型、内容字节和元数据按确定的 CBOR 编码序列化，算出 `objectId`。相同 ID 的对象会去重。即使正文相同，换了来源元数据也可能得到不同的 ID。
2. **事件**：记录谁执行了什么操作、目标对象是谁。以已有镜像为基础继续写入时，默认会把上一次提交的摘要放进父提交列表。
3. **提交**：把对象、事件、策略、视图、序号和作者等信息写进提交记录，再由提交摘要导出 `stateRoot`。[读取器](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/packages/core/src/knowledge_image_v5.ts#L891-L901) 会检查两个超级块槽位，优先使用指向有效提交且代次编号更大的那一条。

我用 `Refunds: 30 days` 建了两次镜像，类型同为 `chunk`，元数据都是 `{source: "rule.md"}`，只换了 `actor`。下面是本地输出，摘要仅展示前 12 位：

```text
actor    objectId       stateRoot
alice    f0d067723371   2282c2df4b37
bob      f0d067723371   db6d8ff5e8e6
```

同一个对象可以出现在不同的提交中。于是复核一句话时，`objectId` 负责定位对象，`stateRoot` 负责指定它属于哪份快照。`actor` 在这里是构建方填写的字段，不能靠这个字符串确认发布者身份。

[挂载代码](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/packages/knolo-tools/src/index.ts#L1374-L1420) 还会先比对整个文件的 SHA-256，校验 V5 内部结构，再比对配置里的 `stateRoot`。这就是 pin：提前固定接收方期望拿到的版本。预期值要来自接收方认可的发布记录。如果文件和预期值都由同一个未知来源临时提供，二者相符也没法回答“这是谁批准的版本”。

## 三、实验一：只改引文，哪一步会发现？

[官方样例](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/examples/google_adk_python/prepare-fixture.mjs) 里只有两段英文，一段写企业年付退款期限为 30 天，另一段写月付套餐的 14 天期限。两段都放在同一个镜像里。样例通过策略分别允许查询和读取 `chunk`。

![检索返回年付条款和字节区间，接收端按原位置回读，原文中的 30 天匹配，改成 14 天后不匹配。](/images/knolo-memory/handoff.png)

*图 2：会话 B 只读一次原文，再分别与原句、改写后的句子对比。*

### 搜到内容，不代表每个词都命中

会话 A 调用 `knolo_search`。我在官方查询之外又试了两种问法，设置相同的 `limit: 4`，结果如下：

| 查询 | 回执里的 `match` | 返回内容 |
| --- | --- | --- |
| `enterprise refunds` | `all` | 年付条款 |
| `enterprise warranty` | `partial` | 还是年付条款，里面没有 warranty |
| `annual OR monthly` | `any` | 月付、年付两段 |

第二行最容易误用。查企业保修，拿回来的却是企业退款。这时把检索结果直接塞进模型，再让它“依据材料回答”，上下文里就已经混进了一个很具体、但答非所问的 30 天。

原因在 [`@knolo/tools` 的搜索分支](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/packages/knolo-tools/src/index.ts#L421-L514)。普通查询先要求保留下来的词全部匹配。如果零命中，就探测匹配任一词是否有结果；有的话，改用 `partial` 计划再查一次，并把这个模式记入回执。显式的 `OR` 则直接走 `any`。

所以我会让宿主把 `partial` 连同摘录一起交给模型，明确指出问题里的哪个条件还没找到依据。这个行为属于工具层，不能直接套到手写的 [EQL SEARCH](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/packages/core/src/knowledge_query_v5.ts#L473-L504) 上。

### 核对一句话，到底要传哪些字段？

工具按策略筛选命中项，先把查询回执写进本地审计目录，再返回摘录和回执摘要。摘要里有三个可供排查的值：`stateRoot` 对应镜像状态，`planRoot` 对应查询计划，`resultRoot` 对应查询结果。[计算结果摘要](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/packages/core/src/knowledge_query_v5.ts#L264-L277) 时会把前两者和命中的对象 ID 列表一起算进去。因此两次查询即使返回同一段话，只要查询计划不同，结果摘要也会变。

`qr_…` 这个回执 ID 只能指向查询端本地的记录。只想查一句话有没有被改过，可以直接交接以下信息：

```text
imageId     support-policy
stateRoot   sha256-b3b2aecd…     本次挂载的快照
objectId    sha256-5f7292b3…     命中的年付条款
start, end  0, 55                字节区间 [0, 55)
excerpt     Annual enterprise refunds are available within 30 days.
```

实际传递时保留完整 ID。会话 B 在相同挂载名下调用 `knolo_verify` 检查镜像，再把前五个定位字段传给 [`knolo_get`](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/packages/knolo-tools/src/index.ts#L555-L620)。如果当前挂载版本与传入的 `stateRoot` 不一致，返回 `STATE_ROOT_MISMATCH`；一致才继续定位对象、检查读取权限、截取内容。区间按字节计算，碰到中文时不能自己用字符串长度重算。

最后一步由[示例里的接收方代码](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/examples/openai_agents_js/smoke.ts#L64-L99)完成：把读到的 `content` 和引文直接比较。下面是本机运行结果的关键字段：

```json
{
  "imageVerified": true,
  "originalMatches": true,
  "editedMatches": false,
  "modelCalled": false
}
```

这就能解释开头的现象。镜像从头到尾没变，改的是交接消息。只调用 `knolo_verify`，两个数字都不会触发错误。反过来，即使引文一字不差，拿月付原句回答年付问题，逐字比对照样能通过。

如果目标是复查**当时的查询和授权决定**，再使用 CLI 的 [`receipt export` 和 `receipt verify`](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/docs/guides/receipt-bundle.md) 传递可离线重放的回执包。镜像里记录了策略摘要，包里另带策略内容和执行查询的主体。复核方需要同一份镜像，不需要访问发送方的审计目录。

## 四、实验二：合同明明在，为什么没被选中？

原文回读能发现错引，发现不了漏引。换到 Knolo 自带的[合同示例](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/examples/kar-v6/run.mjs#L206-L224)，两份材料分别说：

- `policy.txt`：客户可以取消。
- `contract.txt`：签署后，客户不可以取消。

现在要复核一笔已经签署的订单。假如只引用第一份，客服说的每个字都能在原文中找到，偏偏漏掉了决定结论的条件。调大 Top-K 可以多拿几段文本，却没有表达“必须把反对材料也找出来”这个要求。

Knolo V6 的 **KAR** 让调用方先声明需要哪些证据，再去求满足条件的最小集合。这里的“最小”按证据条数算，不按字数或 token 数算。

![同一个客户节点连接政策和合同；反对证据必需时选出两份材料，非必需时仅选政策，两次均满足计划。](/images/knolo-memory/kar-cover.png)

*图 3：证据图决定哪些材料可达，计划决定哪些材料必须出现在结果里。*

### 先把文本和关系分开

图中的两条边从哪来？官方示例是手写的。作者在 CEG Source 里声明客户、允许取消、禁止取消三个概念，建立 `permits` 和 `prohibits` 两条关系，再用绑定把概念连接到具体文件和要求。`compileCegSource` 将它编译成单独的证据图文件，也就是 **Committed Evidence Graph（CEG）**。

因此这个例子有三个可以单独检查的文件：

- `knowledge.knolo`：存放原文对象的 V5 镜像。
- `knowledge.kar.json`：编译后的证据图，记录概念、关系和证据绑定。
- `plan.json`：本次要从哪里出发、沿什么关系走、每类证据至少覆盖多少要求。

KAR 从镜像中提取对象 ID 和文本，生成证据投影。投影的 `knowledgeRoot` 与完整的 `stateRoot` 含义不同。[创建会话](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/packages/core/src/experimental/kar/session.ts#L82-L104) 时会核对图文件绑定的镜像和投影，不能把另一版资料的图直接配过来。

这一步也暴露了实际的维护成本。如果没有人把“签署后不得取消”关联到客户，检索器不会因为读到了英文里的 `not` 就自动补齐这条关系。仓库提供辅助生成关系的 Domain Packs，但[内置领域包仍要求复核](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/docs/kar/limitations.md)。要想知道图有没有漏掉例外，仍得抽查原始条款。

### 从图遍历到最小覆盖

把[合同计划](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/examples/kar-v6/contracts/plan.json)里本次关心的字段摘出来：

```json
{
  "frontierMap": { "permits": "F_S", "prohibits": "F_O" },
  "requirements": { "F_S": ["cancel-allowed"], "F_O": ["cancel-barred"] },
  "floors": { "F_S": "1", "F_O": "1" },
  "profile": "minimum-cover"
}
```

执行入口是 [`evaluateBound`](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/packages/core/src/experimental/kar/evaluate.ts#L162-L185)。按它的调用顺序看，算法只有三个主要动作：

**第一步，找起点。** 这份计划直接提供 `customer` 节点作为锚点。起点由计划指定，检索器不会从问题中推断实际订单是否已经签署。

**第二步，找候选。** `closeFrontiers` 从锚点出发，按 `frontierMap` 做[广度优先遍历](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/docs/kar/concepts.md#closure)。它记录的是“节点和证据类别”这一对状态，所以同一节点经不同关系抵达时，可以承担不同的证据角色。`permits` 指向支持类 `F_S`，`prohibits` 指向反对类 `F_O`。另外还有限定条件、时间适用性和权威性三类。未映射的关系不走。绑定还可以声明有效期和权威等级，过期或不满足计划要求的绑定不能拿来凑数。

**第三步，挑最小集合。** 每类有一组要覆盖的要求，`floor` 是覆盖比例下限。本例两类各有一个要求，下限都是 1，所以两边都得覆盖。选政策，只覆盖支持；选合同，只覆盖反对；选两份，才第一次满足计划。

[`selectCover`](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/packages/core/src/experimental/kar/cover.ts#L298-L320) 的 `minimum-cover` 分支从大小为 0 的组合开始，逐步增加集合大小。同样大小按证据 ID 的字典序打破平局。候选一多，枚举组合的成本就上来了，所以计划还设有访问次数上限。用尽预算时，这个分支不会交出一个近似结果冒充最小解。

### 只改计划，跑四次

我固定了镜像、证据图、锚点和问题。每次从原始计划重新开始，最多改一项。表里的“反对候选”是 `frontiers.F_O.length`，最后一列是 `selectedEvidence`。

| 相对原计划的改动 | 反对候选 | 状态 | 最终证据 |
| --- | ---: | --- | --- |
| 不改 | 1 | `SATISFIED` | 政策、合同 |
| 反对覆盖下限改成 0 | 1 | `SATISFIED` | 仅政策 |
| 删掉 `prohibits` 映射 | 0 | `UNSATISFIED_EVIDENCE_REQUIREMENTS` | 空 |
| 组合访问预算改成 1 | 1 | `SEARCH_BOUND_EXCEEDED` | 空 |

**四次调用 `verifyKar`，返回的 `ok` 都是 `true`。**

第二、三行尤其值得对照。第二行的检索器见过合同，但一份政策就够满足新计划，再带上合同反而不符合“最小”。第三行仍然要求反对证据，却切断了通向合同的边，所以求解器报告证据不足。第四行的预算只有 1，检查空集就用完了，连单份材料都没来得及试。

这解释了为什么重放验证可以在四种情况下全部通过。它验证的是给定输入能不能复现这次计算，包括复现一次预算耗尽。**如果业务要求复核例外条款，交接时就要连同计划一起复核。** 单独给下游一个 `SATISFIED`，恰好丢掉了最需要知道的信息。

## 五、把证据交给模型以后

普通检索和 KAR 都可以单独使用。需要多轮追问时，Knolo 还提供 [Cortex](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/docs/cortex/README.md)。它把一次问题拆成有预算的检索轮次，宿主可以接入模型选证据、改写查询或生成带引用的回答。默认最多 4 轮，每轮最多 80 个候选，最终答案最多引用 12 条证据。

以“签署后能否取消”为例，模型如果在选证据时给出本轮没检索到的 ID，[适配器](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/packages/core/src/cortex/adapter.ts#L23-L45) 会报 `CORTEX_MODEL_UNBOUND`。如果它选中了真实的合同 ID，却把“禁止取消”概括成“允许取消”，ID 仍然合法。验证检索轨迹和判断句子是否支持结论，是两个不同的测试。

跨多个知识包时也有类似的边界。[Composition](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/docs/composition/README.md) 能记录一个包引用了哪些其他镜像或摘录，但不会自动合并证据图，更不会替业务决定通用政策和特定合同谁优先。

放回开头的客服系统，我会让三个地方各自保存最适合的内容：

- **个人记忆**保存用户偏好和沟通历史，允许随对话更新。复核退款不需要共享用户的整段对话。
- **共享知识包**保存当时获准使用的政策和条款。工单随附镜像版本和引文位置；如果跑了 KAR，再留下图、计划和结果。
- **订单系统**提供具体订单的套餐、申请日和签署状态。政策允许退款，不代表这笔订单就符合条件。

如果两边本来就能访问同一个带历史版本的文档库，而且只需偶尔对一句话，先传版本号、段落链接和原文就够了。等到接收方需要离线复核、跨运行环境重放，或者要明确检查“有没有遗漏反例”，Knolo 的镜像、回执和证据计划才值得这份维护成本。

## 附：在本地复现实验

本机使用 Node.js 26.5.0。以下命令在 Bash 或 Zsh 执行。安装依赖后，两组实验都在本地运行，不需要模型密钥。

```bash
git clone https://github.com/HiveForensics-AI/knolo-core.git
cd knolo-core
git checkout 6b32d41f91616cb8a7715a974fbe9785442fb70d
npm ci --ignore-scripts -w @knolo/core -w @knolo/tools -w @knolo/mcp
npm ci --ignore-scripts --prefix examples/openai_agents_js
npm run build -w @knolo/core
npm run build -w @knolo/mcp

# 生成临时镜像，用两次 MCP 会话对比引文
export KNOLO_MCP_CONFIG="$(node examples/google_adk_python/prepare-fixture.mjs)"
export KNOLO_MCP_COMMAND=node
export KNOLO_MCP_ARGS="[\"$PWD/packages/mcp/bin/knolo-mcp.mjs\"]"
node --experimental-strip-types examples/openai_agents_js/smoke.ts

# 生成合同、政策和操作规程样例，验证官方预期
node examples/kar-v6/run.mjs
```

要重跑四组对照，把下面的代码保存成仓库根目录下的 `kar-check.mjs`，执行 `node kar-check.mjs`。最后一个输出值是重放验证结果。

```js
import { readFileSync as read } from 'node:fs'
import { createKarSession, evaluateKar, verifyKar } from '@knolo/core/kar'

const dir = 'examples/kar-v6/contracts/'
const image = read(dir + 'knowledge.knolo')
const graph = JSON.parse(read(dir + 'knowledge.kar.json'))
const proposition = read(dir + 'query.txt', 'utf8').trim()
const session = createKarSession({ image, graph })

for (const change of ['base', 'optional', 'unmapped', 'budget']) {
  const plan = JSON.parse(read(dir + 'plan.json'))
  if (change === 'optional') plan.floors.F_O = '0'
  if (change === 'unmapped') delete plan.frontierMap.prohibits
  if (change === 'budget') plan.bounds.maxCoverVisits = 1
  const result = evaluateKar(session, { proposition, plan })
  const check = verifyKar({ image, graph, proposition, plan, result })
  console.log(change, result.status, result.frontiers.F_O.length,
    result.selectedEvidence.map(e => e.source), check.ok)
}
```
