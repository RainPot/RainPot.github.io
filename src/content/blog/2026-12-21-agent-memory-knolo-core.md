---
title: "Agent Memory 全景对比与 Knolo 源码深拆：从单机记忆到可验证共享知识"
description: "横向对比 Hindsight、Mem0、LightRAG、Cognee、Graphiti、Supermemory、Letta、MemOS、Basic Memory 与 LangMem 十个开源 Agent Memory 项目，再深入 HiveForensics-AI/knolo-core（6b32d41）的 22 个包、V5 二进制镜像、VQF-1 压缩、KAR 证据覆盖、Cortex/KITE/Composition 与跨 Agent 验真链路。"
date: "2026-12-21"
tags: ["Agent Memory", "Knolo", "AI Agent", "MCP", "知识图谱", "源码拆解"]
draft: false
featured: true
readingTime: 32
---

客服 Agent 说，企业年付套餐有 **30 天**退款期。复核 Agent 收到的交接记录里却写着 **14 天**。两边一查，政策文档里两个数字确实都有：30 天写在年付条款，14 天写在月付条款。

遇到这种分歧，工程上首先要分开三件事：两边读的政策版本是不是同一版、检索有没有把月付条款捞出来、或者交接消息里有没有把数字改写。只看两条聊天记录，或者只查一个向量库的返回结果，这三件事混在一起，根本无从归因。

前一阵社区里冒出一个思路很不一样的开源项目：**[Knolo（HiveForensics-AI/knolo-core）](https://github.com/HiveForensics-AI/knolo-core)**。它的目标不是再造一个向量数据库，而是把 Agent 之间要共享的知识打包成**可携带、内容寻址、可离线验真**的单文件镜像（Knowledge Image），再在上面叠加基于证据图的确定性检索（KAR）、有界多轮引用校验（Cortex）和有限契约裁决（KITE）。

但要把 Knolo 放对位置，得先搞清楚主流开源 Agent Memory 框架各自在解决什么问题。本文锁定 2026 年 12 月 21 日的实时 GitHub 数据和 [`knolo-core` commit `6b32d41`](https://github.com/HiveForensics-AI/knolo-core/tree/6b32d41f91616cb8a7715a974fbe9785442fb70d) 源码，做两件事：

1. **开源全景对比**：拆解十个社区里最知名、最活跃的 Agent Memory 项目（Hindsight、Mem0、LightRAG、Cognee、Graphiti、Supermemory、Letta、MemOS、Basic Memory、LangMem），看清它们的存储抽象、时间失效机制、基准测试陷阱与适用边界。
2. **Knolo 全栈源码深拆**：读透 22 个子包和 29 份 KIP 规约，从 V5 二进制字节布局、双超级块恢复、VQF-1 压缩，一直拆到 MCP 交接、Exchange/Capsule、KAR 最小覆盖 BFS、Cortex 防幻觉硬闸、KITE 契约裁决与实现落差清单。

先给总判断：**「让同一个 Agent 越聊越懂你」和「让另一个不共享数据库的 Agent 独立复核上次凭什么这么说」，根本不是同一层的问题。** 前者追求写入顺滑、演化及时、召回省 token；后者追求快照不可变、计划显式化、失败闭环弃权、结果可重放。Knolo 押注的正是大多数记忆框架留白的第二层。

## 目录

- [一、开源 Agent Memory 全景：十个代表项目各自在记什么？](#一开源-agent-memory-全景十个代表项目各自在记什么)
- [二、Knolo 全栈分层架构：22 个包、29 份 KIP 与五套根摘要](#二knolo-全栈分层架构22-个包29-份-kip-与五套根摘要)
- [三、底层基座：V5 知识镜像二进制布局、域分离哈希与 VQF-1 压缩](#三底层基座v5-知识镜像二进制布局域分离哈希与-vqf-1-压缩)
- [四、实验一与交接链路：MCP 回读、`receipt`、`Exchange` 与 `Capsule`](#四实验一与交接链路mcp-回读receiptexchange-与-capsule)
- [五、V6 核心突破：KAR 证据前沿闭包与最小精确覆盖原理](#五v6-核心突破kar-证据前沿闭包与最小精确覆盖原理)
- [六、上层拼图：Cortex、KITE、Composition、Evidence Gate 与 Reflex](#六上层拼图cortexkitecompositionevidence-gate-与-reflex)
- [七、源码核对后的落差与局限清单](#七源码核对后的落差与局限清单)
- [八、选型矩阵：把“个人记忆”和“共享证据”拆开存](#八选型矩阵把个人记忆和共享证据拆开存)
- [附：在本地复现两组核心实验](#附在本地复现两组核心实验)
- [参考链接](#参考链接)

---

## 一、开源 Agent Memory 全景：十个代表项目各自在记什么？

之前写 [Codex Memory](/blog/2026-07-21-codex-memory-implementation/) 时，关注的是单机编程 Agent 怎么从历史会话里沉淀经验。一旦把视角拉宽到多会话助手、企业客服和本地知识库，开源社区已经分化出至少三种截然不同的记忆范式。

![开源 Agent Memory 十大项目与 Knolo 的分层坐标图：Layer A 偏好记忆与状态内核，Layer B 经验网络与时序图谱，Layer C 文档索引与本地真相源，底部为 Knolo 可验证共享证据层](/images/knolo-memory/01-memory-landscape-map.png)

*图 1：按「存储抽象与要解决的问题」划分的开源 Agent Memory 版图（Star 数为 2026-12-21 通过 GitHub REST API 实采值）。*

把十个代表项目和 Knolo 摆到同一张对照表里，技术栈、协议与核心设计取舍一目了然：

| 项目 | GitHub / 协议（2026-12-21） | 主语言 | 核心架构与存储抽象 | 时间演化 / 冲突处理 | 典型适用场景 |
| --- | --- | --- | --- | --- | --- |
| **[Hindsight](https://github.com/hindsightai/hindsight)** | `75.5K ★` · MIT | Python | 四类逻辑网络（世界事实 / Agent 经验 / 浓缩观察 / 心智模型），`retain` / `recall` / `reflect` 三操作 + 语义/BM25/图/时间四路 RRF 重排 | 通过 `reflect` 层解决矛盾并重写高阶信念 | 长周期学习型 Agent、代码库经验库（原 `vectorize-io/hindsight` 已迁至此） |
| **[Mem0](https://github.com/mem0ai/mem0)** | `70.8K ★` · Apache-2.0 | Python | 向量 + 知识图谱 + KV 混合提取层；自动执行「抽取—合并—更新—检索」管线 | 抽取阶段做更新/去重，偏轻量覆盖 | 跨会话用户偏好、客服个性化、最省心的即插即用 API |
| **[LightRAG](https://github.com/HKUDS/LightRAG)** | `41.2K ★` · MIT | Python | 双层图 + 向量索引（低层实体细节 + 高层概念关系），支持 `mix` 联合检索 | 面向文档增量入库，弱化会话矛盾追踪 | 成本敏感的企业文档 RAG、需要兼顾局部细节与全局概念的问答 |
| **[Cognee](https://github.com/topoteretes/cognee)** | `34.1K ★` · Apache-2.0 | Python | 本地优先的图 + 向量记忆 SDK；把文档、代码、对话抽成可查询的语义图与聚类 | 偏静态知识图谱构建，双时态能力需更高配置 | 本地隐私敏感的机构知识库、数据密集型 GraphRAG |
| **[Graphiti](https://github.com/getzep/graphiti)** | `33.7K ★` · Apache-2.0 | Python | 实时**时序知识图谱**（Zep 核心引擎），为实体关系边挂上有效时间区间 | **强项**：旧事实标记失效而不物理抹除，支持历史回溯 | 套餐变更、职务迁移等「昨天成立、今天失效」的业务状态 |
| **[Supermemory](https://github.com/supermemoryai/supermemory)** | `32.3K ★` · MIT（公开 SDK/组件；**自托管服务端闭源**） | TypeScript | 托管平台或单二进制自托管（内嵌图引擎 + 默认本地 `Xenova/bge-base-en-v1.5` embedding + 混合语义检索；自托管免费 lite 额度 10,000 文档，Connectors 与 MCP 仅托管版提供） | 官方说明支持知识更新、矛盾处理与过期遗忘（服务端代码未公开，内部排序与存储细节无法从源码核对） | 个人知识助手、Coding 插件与低运维接入（选型时注意区分 SDK 开源与服务端闭源） |
| **[Letta（MemGPT）](https://github.com/letta-ai/letta)** | `25.8K ★` · Apache-2.0 | Python / TS | 类操作系统分页：Core（上下文可改写块）/ Recall（历史）/ Archival（外部库）；近年演进出 Git 版本化的 MemFS 与 Sleep-Time 后台整理 | Agent 主动调用工具重写 Core 块，或休眠期反思合并 | 长期驻留自治数字员工、需要自我编辑状态与人设的工作流 |
| **[MemOS（自托管服务）](https://github.com/MemTensor/MemOS/blob/6c63b6eb8c0345c3075d00014899736b527d9073/pyproject.toml#L1-L31)** | `12.7K ★` · Apache-2.0 | Python (`>=3.10`) | `MemoryOS` 后端服务（README 标配 Neo4j + Qdrant）；多 Cube 知识库管理 + `MemScheduler` 异步写入调度 | 面向多用户/多项目/Agent 隔离与受控共享 | 需要高并发异步调度、多知识库（Cube）隔离的服务端记忆底座 |
| **[MemOS（本地插件）](https://github.com/MemTensor/MemOS/blob/6c63b6eb8c0345c3075d00014899736b527d9073/docs/en/openclaw/local_plugin.md#L6-L18)** | 同仓子包 · 包声明 MIT | Node.js (`>=22`) | `@memtensor/memos-local-plugin`：本地 SQLite 持久化 + L1 Trace / L2 Policy / L3 World Model / Skill 四层 + 向量/FTS5/关键词/错误签名三层检索（RRF + MMR）与本地 Viewer（**不含服务端 `MemScheduler`**） | 靠任务执行结果与用户反馈更新策略、沉淀可调用 Skill | OpenClaw / Hermes / DeepSeek Harness 等本机 Agent 的隐私优先经验库 |
| **[Basic Memory](https://github.com/basicmachines-co/basic-memory)** | `5.0K ★` · AGPL-3.0 | Python | 本地 **Markdown 文件作为唯一真相源**，旁边挂语义向量镜像 + MCP 读写 | 靠文件修改与 Git 历史管理（人类可直接打开改） | 开发者笔记、与 Obsidian/Coding Agent 共用的透明项目记忆 |
| **[LangMem](https://github.com/langchain-ai/langmem)** | `1.8K ★` · MIT | Python | LangGraph 原生原语：热路径管理/搜索工具 + 后台异步记忆管理器与 prompt 优化 | 写入时机可控（当场写 vs 会话后反思合并） | 已重度采用 LangGraph 的多 Agent 状态图系统 |
| **[Knolo](https://github.com/HiveForensics-AI/knolo-core)** | `916 ★` · Apache-2.0 | TS / Rust / Py | **不可变 V5 知识镜像** + 内容寻址 + 只读 MCP + KAR 最小证据覆盖 + KITE 契约裁决 | 不做静默覆盖；靠新提交 + `stateRoot` 锁定历史版本，`validFrom/Until` 过滤绑定 | **跨信任边界交接、离线合规复核、要求证明“没漏掉反例”的审计场景** |

### 五个很容易被榜单掩盖的关键差异

1. **写入时机与控制权不同**。Mem0、Supermemory 偏向把提取管线藏在 SDK 后面，你只管 `add` 对话；Letta 和 LangMem 把“什么时候写、写进哪块”交给 Agent 自己决定或放到休眠/后台任务里；Basic Memory 甚至把最终真相交还给人类能直接编辑的 Markdown 文件。
2. **对待“旧事实”的态度不同**。开头的退款案例里，用户申请那天是年付、今天改成月付，两条事实在时间线上都为真。普通向量库同时召回两条，大模型很容易把它们当成相互冲突的噪声；Graphiti 通过失效时间边把它们排到不同区间；而 Knolo 更进一步——**直接把整份资料冻结成不可变快照，复核昨天工单时读昨天的 `stateRoot`**，根本不让新政策覆盖昨天的上下文。
3. **开源许可证与部署形态也要拆开核对**。选型最容易踩两个坑：一是**「能自托管 ≠ 服务端开源」**——例如 [Supermemory 自托管文档](https://github.com/supermemoryai/supermemory/blob/60d66ae892cdb380d3a70aff2a82f391ac29bea8/apps/docs/self-hosting/overview.mdx)明确写明公开仓库只含 SDK 等组件，可下载的自托管服务端二进制来自独立的闭源仓库；二是**同仓多形态混淆**——例如 MemOS 的 `pyproject.toml`（Python / Apache-2.0、带 `MemScheduler` 的自托管服务）和 `apps/memos-local-plugin`（Node.js + SQLite、包声明 MIT 的本地插件）是两套运行时与许可，评估本地插件时不能把服务端的调度能力算到它头上。
4. **基准测试分数（LoCoMo / LongMemEval / BEAM）必须连同评测脚手架一起看**。这几年社区反复踩过同一个坑：同一套框架在自己仓库里的 LoCoMo / LongMemEval 分数，换个评测方或换个裁判模型（比如 GPT-4o 换到更强推理模型）就会大幅波动。更有价值的指标是把**检索召回**和**生成作答**拆开测（例如 Cognee 开源了逐题判定与 prompt），并且专门测**陈旧事实冲突（staleness）**。记住一条工程原则：**只看分数不看 harness，几乎必然选错型。**
5. **跨信任边界复核是前三列的共同盲区**。上面十个项目大多默认：写记忆的 Agent 和读记忆的 Agent **共连同一个后端数据库或本地目录，且彼此信任**。一旦换成“客服系统不能开放记忆库直连，只能把一份获准共享的材料发给独立复核方，或者要离线重放当时的决策”，它们大多没有原生契约——这正是 Knolo 真正切入的生态位。

---

## 二、Knolo 全栈分层架构：22 个包、29 份 KIP 与五套根摘要

很多读者第一次点开 `knolo-core`，容易以为它只是个 `.knolo` 文件打包器加上 MCP 工具。拉下完整仓库（`6b32d41`，2026-12-20）数一遍才发现，它的野心比表面大得多：**22 个 `packages/*` 目录、29 份 `spec/KIP-*.md` 规约外加 `KAR-1.md`、12 类 `conformance/` 跨语言黄金向量，以及 526 个测试文件（其中 `core` 占 322 个、`reflex` 46 个、`cli` 43 个、`exchange` 33 个、`mcp` 23 个）**。

![Knolo 全栈分层架构图：L1 V5 底座、L2 查询鉴权压缩、L3 KAR/Cortex/KITE/Composition/Evidence Gate/Reflex、L4 MCP/CLI/Exchange 与框架适配器，右侧列出五套互不等价的 Root 与多运行时版本落差](/images/knolo-memory/02-knolo-monorepo-architecture.png)

*图 2：`knolo-core` 的四层模块划分、五套根摘要与多运行时能力边界。*

Knolo 架构最克制、也最值得借鉴的设计是**把“确定性底座”和“宿主运行时”彻底切开**：`@knolo/core` 及其子入口**不连网、不读系统时钟、不生成密钥、不内置模型，也不内置向量数据库**。网络传输、模型调用、时间戳和私钥签名全部留在宿主侧（或 `@knolo/cli`、`@knolo/exchange` 这类外围包里）。

按职责把 22 个包归成五组，阅读源码就顺畅得多：

| 分层 | 代表子包（当前版本） | 职责边界 |
| --- | --- | --- |
| **核心内核** | `@knolo/core` (`6.2.6`) | 根入口管 V4 兼容、V5 镜像、EQL、Policy、Sync/Merge 和本地 `memory/`；**V6 能力走独立子入口** `/kar`、`/kar/authoring`、`/composition`、`/cortex`、`/kite` |
| **推理与验证外设** | `@knolo/evidence-gate` (`0.1.1`)、`@knolo/reflex` (`0.2.1`) | 前者做声明级支持/冲突/弃权证书；后者把可复用指令封装为确定性行为包，带 MRS 最小充分集优化器 |
| **工具与分发层** | `@knolo/tools` (`0.2.4`)、`@knolo/mcp` (`0.2.5`)、`@knolo/cli` (`6.2.12`)、`@knolo/exchange` (`0.1.2`) | Pin 挂载、策略校验、查询审计回执、只读 stdio MCP、Hub 发现/发布、KIP-0028 Offer / Relay / KIP-0029 Capsule |
| **打包与框架适配** | `@knolo/box` (`0.1.3`)、`@knolo/code` (`0.1.2`)、`ai-sdk`、`openai-agents`、`mastra`、`openclaw`、`langchain`、`llamaindex`、`n8n-nodes-knolo`、`semantic-ollama`、`create-knolo-app` | 把本地技能/代码目录打成镜像，或把只读查询工具暴露给各主流 Agent 框架 |
| **多语言运行时** | `core-python` (`5.6.0`)、`core-rust` (`5.5.1`)、`icp-canister` (`5.5.1`)、`zed-extension` | 消费共享黄金向量，但**能力显著落后于 TS 主线**（详见第七节） |

### 读源码先避开两个最容易混淆的坑

**第一个坑：仓库里有两套名字都叫 Cortex 的 API。**

- `@knolo/core` 根入口（`packages/core/src/index.ts:313` re-export `./memory/index.js`）导出了 `createCortex()`——它是一个基于追加操作日志的本地内存记忆叠加层（`remember` / `forget` / `labelMemory` / `linkMemories` / `consolidateMemories` / `recall`），数据对象叫 `MemoryEngramV1`，和 Mem0/LangMem 那类个人记忆更接近。
- `@knolo/core/cortex` 导出的 `createCortexSession()` 才是 **Knolo Cortex**——有界多轮证据检索与引用防伪引擎，和 KAR、KITE 站在同一层。仓库在 `docs/cortex/README.md:5` 也专门提醒了这一点。

**第二个坑：五套 Root 各自承诺不同的东西，绝不能混用。**

| 根摘要 | 计算对象 | 位于哪里 |
| --- | --- | --- |
| `stateRoot` | 整份 V5 镜像 commit 摘要的派生值 | `knowledge_image_v5.ts:401` |
| `knowledgeRoot` | 仅对排序后 `{ id, text }` 证据投影计算（不含事件与策略） | `docs/kar/concepts.md:39` |
| `compositionRoot` | 跨包引用记录及 `{ default, allow, deny }` 策略体 | `docs/composition/README.md:23` |
| `traceRoot` | Cortex 问题摘要、镜像身份、轮次、选中证据、KAR 引用与答案根（**不含 `createdAt`**） | `cortex/roots.ts:39-63` |
| `InvarianceRoot` | KITE 契约、规则、完整性声明与允许的反事实变体输入 | `docs/kite/README.md:13` |

---

## 三、底层基座：V5 知识镜像二进制布局、域分离哈希与 VQF-1 压缩

Knolo V5 没有用 SQLite 当主容器，也没有用 JSONL 拼文件夹，而是定义了一套极简的**单文件不可变二进制格式**（`spec/KIP-0001-v5-container.md`）。

![V5 知识镜像二进制布局图：16 字节 Header、双 128 字节 Superblock A/B、固定 48 字节 KSEG 头的 Objects/Events/Commit 段与可选段，底部标出 domain-separated SHA-256 与 objectRoot 不是 Merkle Tree 的关键事实](/images/knolo-memory/03-v5-binary-layout.png)

*图 3：`.knolo` V5 镜像的物理字节布局、超级块双槽恢复与根摘要推导链。*

### 3.1 域分离哈希与确定性 CBOR

所有核心对象的哈希都走 `packages/core/src/cbor.ts:100-113` 的 `digestDomain()`：

```ts
// packages/core/src/cbor.ts:100-113
export function digestDomain(domain: string, payload: Uint8Array): Digest {
  if (
    typeof domain !== 'string' ||
    domain.trim().length === 0 ||
    domain.includes('\0') ||
    hasLoneSurrogate(domain)
  ) {
    throw new TypeError(
      'V5 digest domain must be a non-empty string without NUL or lone surrogates.'
    );
  }
  const view = toUint8ArrayView(payload, 'V5 digest payload');
  return `${SHA256_PREFIX}${sha256Hex(concat(getTextEncoder().encode(`knolo:${domain}:v1\0`), view))}`;
}
```

这里有两个很扎实的工程习惯：一是**域分离前缀** `knolo:<domain>:v1\0`（杜绝把一段 `object` 字节伪装成 `event` 或 `commit` 字节的跨类型碰撞）；二是强制拒绝孤立代理项（lone surrogate）和超过 `V5_MAX_CBOR_DEPTH = 32` 的嵌套，配合 canonical CBOR 编码，保证 TypeScript 与 Rust 算出逐字节相同的哈希。

### 3.2 三步写入与双超级块撕裂写恢复

在 `createKnowledgeImageV5`（`packages/core/src/knowledge_image_v5.ts:259-415`）里，每一次构造或增量更新都走三步：

1. **对象（Object）**：对 `{ kind, bytes, meta }` 做 canonical CBOR 编码再算 `objectId`。同一份正文如果换了来源 `meta`，ID 也会变；相同 ID 自动去重。支持 `source`、`chunk`、`claims`、`agents`、`metadata` 五种对象类型。
2. **事件（Event）**：记录 `actor`、`actorCounter`、`kind`、`target`、`transactionId` 与 `parents`。以已有镜像为 `baseImage` 追加写入时，默认把上一次的 `commitDigest` 放进 `parents`。
3. **提交（Commit）与超级块（Superblock）**：汇总 `transactionRoot`、`objectRoot`、`eventRoot`、`views`、`schemaRoot`、`policyRoot`、`runtimeContract` 以及逻辑段哈希，算出 `commitDigest`，再派生 `stateRoot = digestDomain('state', digestBytes(commitDigest))`。

我用同样的文本 `Refunds: 30 days`、同样元数据 `{source: "rule.md"}` 建了两次镜像，只改了 `actor`：

```text
actor    objectId       stateRoot
alice    f0d067723371   2282c2df4b37
bob      f0d067723371   db6d8ff5e8e6
```

这就把两个身份拆开了：**`objectId` 定位内容，`stateRoot` 锁定快照**。不过要特别留意：`actor` 只是构建者填的字符串，**不能靠这个字段证明是谁发布了这版镜像**——真正的发布者校验必须交给外部可信发布记录或 KIP-0028 的 Ed25519 签名信封。

读取端校验超级块（`packages/core/src/knowledge_image_v5.ts:893-901`、`982-1028`）时，会同时解析偏移 16 和 144 处的两个 128 字节槽位：

```ts
// packages/core/src/knowledge_image_v5.ts:893-901
candidates.sort((a, b) => Number(b.generation - a.generation));
const active = candidates.find(
  (candidate) =>
    candidate.commitOffset === commitSegment.offset &&
    candidate.commitLength === commitSegment.length &&
    candidate.commitDigest === commitDigest &&
    candidate.stateRoot === state
);
if (!active) throw new Error('No V5 superblock points to a valid commit.');
```

写入新槽位时如果中途断电产生撕裂写（torn write），损坏的较高代次超级块会在 `readSuperblock` 的 `knolo:superblock:v1` 校验中被丢弃，系统自动回退到上一个仍然有效的槽位；而所有必须段（`1/2/3`）一旦出现缺失、重复、越界、长度不对齐或任意摘要不匹配，全部直接抛错（fail-closed）。未知的 `kind >= 128` 可选段则被允许跳过，为后续扩展留出前向兼容窗口。

### 3.3 一个读源码才发现的反常识细节：`objectRoot` 不是 Merkle Tree

很多介绍内容寻址容器的文章会顺手把 `objectRoot` 写成“Merkle Tree 根”。翻开 `knowledge_image_v5.ts:366` 会发现，它其实只有一行：

```ts
const objectRoot = digestDomain('object-root', canonicalCbor(objectIds));
```

`spec/KIP-0029-exchange-capsule-v1.md:9-10` 甚至直接白纸黑字写了声明：

> "`objectRoot` in a V5 image is a flat digest of the sorted object ids. It is not a Merkle tree. This capsule does not claim a Merkle inclusion proof against that root."

这个设计的取舍非常直白：**写起来极简单、跨语言实现零分歧**；代价是做局部对象证明（Exchange Capsule，最多携带 64 个对象）时，不能只给 $O(\log N)$ 的兄弟节点路径，而必须把**完整的排序 `objectIds` 列表 + Commit 记录**一起传给接收方重算。对中小规模知识包（数千到数万对象）完全够用，但如果以后要塞百万级对象且高频传局部胶囊，这就会变成带宽瓶颈。

### 3.4 VQF-1 无损压缩与基线体量

面对重复率高的合同和代码仓库，仓库里还实现了一套独立的无损压缩编码 **VQF-1**（`spec/KIP-0027`、`docs/VQF1_FORMAT_FREEZE.md`），采用 56 字节 `VQF1` 信封头（覆盖逻辑长度、物理长度与 `knolo:vqf-physical:v1\0` 摘要），针对 Objects（kind=1）、Events（kind=2）和 Query Index（kind=3）分别做表化与短整数编码，同时保持 **Commit 段的 `objectSegmentDigest` 依然指向压缩前的逻辑 CBOR**——所以压缩档位（`fast` / `balanced` / `max`）绝对不会改变 `stateRoot`。只有压缩后确实比原段更小才会启用，否则回退普通段。

目前只有 TypeScript 负责编码，Rust 和 Python 作为只读合规解码器。按 `docs/VQF1_BENCHMARKS.md` 在 Node v20.20.2 / Ryzen 9 7900X 上记录的未压缩基线，128 篇文档的体量与挂载耗时大致处于这个量级：

| 语料（128 篇） | V4 字节 | V5 未压缩字节 | 侧边索引字节 | V5 挂载 p50 | EQL 索引查询 p50 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `low-redundancy` | 899,579 | 410,510 | 201,217 | 44.56 ms | 70.63 ms |
| `enterprise` | 449,416 | 364,946 | 200,705 | 40.91 ms | 67.36 ms |
| `repetitive` | 654,299 | 493,952 | 200,705 | 49.53 ms | 75.60 ms |
| `repository` | 1,060,343 | 633,681 | 200,705 | 59.93 ms | 85.85 ms |

*注：上表取自仓库 `docs/VQF1_BENCHMARKS.md` 实测基线，由于 V4 与 V5 表示方式不同且 V5 含事件段不含侧边索引，二者不能直接相除算压缩比。EQL 每次查询都会重新挂载并重验索引（未启用可信读缓存），这也是为什么 p50 落在 67–86 ms。*

---

## 四、实验一与交接链路：MCP 回读、`receipt`、`Exchange` 与 `Capsule`

理解了 V5 容器，再回头看开头的客服退款实验：30 天怎么在交接后变成 14 天，又是哪一步把它抓出来的？

![跨 Agent 交接实测图：会话 A 检索命中 0 到 55 字节区间，交接定位字段与引文给会话 B，回读比对原句 30 天匹配而改写 14 天不匹配；下方并列轻量引文定位、离线回执包和 KIP-0028/0029 签名交付三种原语](/images/knolo-memory/04-handoff-verification-flow.png)

*图 4：双 MCP 会话的引文回读流程，以及 Knolo 提供的三种渐进式跨 Agent 交接原语。*

### 4.1 挂载即校验：什么是 Pin

`@knolo/mcp` 是只读 stdio 服务器（**不下载镜像、不联网、不替你调模型**），默认暴露 `knolo_search`、`knolo_get`、`knolo_verify`、`knolo_status` 四个工具；如果配置了 `kar` 块，额外暴露 `knolo_kar_evaluate`、`knolo_kar_verify`、`knolo_cortex_verify`；如果配置了 `kite` 块，再暴露 `knolo_kite_evaluate`、`knolo_kite_verify`。

真正把门守死的是 `packages/knolo-tools/src/index.ts:1374-1420` 的 `loadMount`：

```ts
// packages/knolo-tools/src/index.ts:1395-1416
const byteSha256 = sha256(bytes);
if (byteSha256 !== config.sha256) {
  throw new KnoloPluginError('IMAGE_INVALID', `Image ${config.id} does not match its SHA-256 pin.`);
}
verifyKnowledgeImageV5(bytes);
image = mountKnowledgeImageV5(bytes);
if (image.stateRoot !== config.stateRoot) {
  throw new KnoloPluginError('IMAGE_INVALID', `Image ${config.id} does not match its state-root pin.`);
}
```

顺序非常讲究：先校验整文件 SHA-256 → 再验证 V5 二进制结构与段摘要 → 最后比对配置里预先钉死（pin）的 `stateRoot`。而且每次工具调用前还会 `stat` 配置文件、镜像、策略文件和 KAR 图；只要尺寸或 mtime 变了就重新验 pin，一旦失败立刻拒绝服务，不会偷偷拿旧缓存顶上。

### 4.2 工具层一个极易踩坑的搜索降级：`match: "partial"`

我在官方样例（一段写企业年付 30 天退款、一段写月付 14 天退款）上跑了三种查询，`limit` 都设为 `4`：

| 查询词 | 回执 `match` | 返回内容 |
| --- | --- | --- |
| `enterprise refunds` | `all` | 年付条款（30 天） |
| `enterprise warranty` | `partial` | **依然是年付条款（里面压根没有 `warranty`）** |
| `annual OR monthly` | `any` | 月付、年付两段 |

第二行非常危险。问“企业保修”，工具返还了一段包含 `30 days` 的退款条款——如果不把 `match: "partial"` 透传给模型，大模型很容易自信地拿这 30 天编出一个“企业保修 30 天”。

原因藏在 `packages/knolo-tools/src/index.ts:435-452`：

```ts
// packages/knolo-tools/src/index.ts:435-452
let plan = textQueryPlan(query, limit);
let queryResult = queryKnowledgeImageV5(mount.image, plan);
// Store partial on the plan so a later verify replays the same hits.
if (
  plan.textQuery?.mode === 'all' &&
  plan.textQuery.terms.length > 0 &&
  queryResult.hits.length === 0
) {
  const probe = queryKnowledgeImageV5(mount.image, textQueryPlan(query, limit, 'any'));
  if (probe.hits.length > 0) {
    plan = textQueryPlan(query, limit, 'partial');
    queryResult = queryKnowledgeImageV5(mount.image, plan);
  }
}
```

而且要分清**工具层和底层 EQL**：`@knolo/tools` 的 `textQuery` 会去停用词、丢掉短于 3 字符的词、做整词匹配并在零命中时降级为 `partial`；而直接手写 EQL `SEARCH` 字符串走的是另一套分支（`knowledge_query_v5.ts:488-492`）——要求每个空格分词都作为子串命中，按 `objectId` 排序，不会自动降级。

### 4.3 `deny-wins` 策略与回读实验

每次搜索先计算 `resultRoot`（`knowledge_query_v5.ts:265-277`，输入包含 `stateRoot`、`planRoot` 和命中 `objectIds`——**哪怕命中同一段文字，查询计划不同 `resultRoot` 也会变**），再交由 `evaluateKnowledgeQueryPolicyV5`（`knowledge_policy_v5.ts:34-80`）过滤权限。规则很简单：匹配 `action`、`principal`、`kind` 的条目中，**只要有一条 `deny` 就直接拒掉（deny-wins）**。随后把审计回执写入本地 `auditDir`——如果审计目录不可写，工具直接返回 `AUDIT_UNAVAILABLE`，一条命中都不给。

会话 A 把五个定位字段和待核对引文交给会话 B：

```text
imageId     support-policy
stateRoot   sha256-b3b2aecd…
objectId    sha256-5f7292b3…
start, end  0, 55            # UTF-8 字节区间，右开，中文不能按字符长度算
excerpt     Annual enterprise refunds are available within 30 days.
```

会话 B 调 `knolo_verify` + `knolo_get` 回读原文再做字面对比，本地运行结果：

```json
{
  "imageVerified": true,
  "originalMatches": true,
  "editedMatches": false,
  "modelCalled": false
}
```

结论很清醒：**镜像从头到尾没坏，只调 `knolo_verify` 抓不住 `30 → 14` 的改写**；真正抓出来的是会话 B 按 `stateRoot + objectId + [start, end]` 回读原文的比对。反过来，如果会话 A 诚实地引了一字不差的月付原句（14 天）去回答年付问题，字面回读一样会通过。

### 4.4 三种交接原语怎么选？

| 原语 | 协议 / 命令 | 传递什么 | 能证明什么 | 不能证明什么 |
| --- | --- | --- | --- | --- |
| **轻量引文定位** | `knolo_get` | `stateRoot` + `objectId` + 字节区间 | 引文字面与同版镜像一致 | 当时怎么搜的、是否越权、是否答非所问 |
| **离线回执包** | `knolo receipt export / verify` | 策略内容 + 主体 + 查询回执 | 脱离发送端审计目录，离线重放命中集与鉴权决定 | 接收方仍需持有同一份镜像 |
| **定向交付 / 胶囊** | `KIP-0028 Offer` / `KIP-0029 Capsule`（`@knolo/exchange`） | Ed25519 签名邀约（可走自建 TLS Relay，防重放缓存）或 ≤64 对象子集 + 全量 `objectIds` | 验证发送/接收方、有效期、吊销窗口与字节归属；**收包不自动 adopt** | Relay 只是哑管道（`senders` 仅名单过滤，不验签） |

注意 `exchange.json` 里默认把 `adopt` 设为 `deny`——收到的包先进本地缓存 `~/.knolo/cache/sha256/<sha256>.knolo` 并写接收回执，由宿主显式决定是否采用或 fast-forward，避免被上游推送静默替换运行知识库。

---

## 五、V6 核心突破：KAR 证据前沿闭包与最小精确覆盖原理

原文回读解决了“**引错了没**”，解决不了“**漏引了没**”。换到 `examples/kar-v6/contracts/` 的合同样例，镜像里只有两份文件：

- `policy.txt`：客户可以取消。
- `contract.txt`：签署后，客户不可以取消。

假如只引用 `policy.txt`，每个字都在原文里，回读检验满分通过，却偏偏漏掉了能推翻结论的合同例外。普通向量检索调大 Top-K 也表达不了“**必须同时把支持证据和反对证据找出来**”这个约束。

Knolo V6 引入的 **KAR（Frontier-Constrained Minimum Evidence Retrieval）**，就是为了把“需要哪些种类的证据”变成可执行、可重放的声明式计划。

![KAR V6 两阶段引擎图：Stage 1 绑定镜像/CEG/锚点，Stage 2 closeFrontiers 按 (node, frontier) 去重做 BFS 覆盖 F_S/F_O/F_Q/F_T/F_A 五类前沿，Stage 3 selectCover 掩码去重枚举最小覆盖；下方表格展示四组单变量实验且 verifyKar 全部为 true](/images/knolo-memory/05-kar-closure-cover.png)

*图 5：KAR V6 从三件套绑定到两阶段求解的完整链路，以及四组单变量消融结果。*

### 5.1 先看输入：把原文和语义关系拆成可审查的文件

官方样例在 `examples/kar-v6/contracts/knowledge.ceg.yaml` 里把概念、关系和证据绑定写成声明式 YAML，再用 `compileCegSource()` 确定性编译成 **Committed Evidence Graph（CEG，`knowledge.kar.json`）**：

```yaml
# examples/kar-v6/contracts/knowledge.ceg.yaml
format: ceg-source-1
concepts:
  customer: { label: Customer }
  allowance: { label: Cancellation allowance }
  bar: { label: Cancellation bar }
relations:
  - { from: customer, type: permits, to: allowance }
  - { from: customer, type: prohibits, to: bar }
bindings:
  - { concept: allowance, evidence: policy, requirements: [cancel-allowed] }
  - { concept: bar, evidence: contract, requirements: [cancel-barred] }
```

运行期会话绑定时（`evaluate.ts:162-166`），会严格核对图文件上的 `knowledgeRoot` 是否等于从 V5 镜像投影出的 `knowledgeRoot`，防止把 A 版文档编出的图偷配给 B 版文档。

### 5.2 第一阶段：`closeFrontiers()` 按 `(node, frontier)` 状态做确定性 BFS

KAR 把所有可遍历的关系显式映射到五类前沿之一（**无默认映射，未写进 `frontierMap` 的关系一律不走**）：

| 前沿 | 语义 | 典型例子 |
| --- | --- | --- |
| `F_S` | Support（支持） | `permits`、主条款依据 |
| `F_O` | Opposition（反对） | `prohibits`、例外与否定条款 |
| `F_Q` | Qualification（限定） | 适用前提、前置条件、豁免范围 |
| `F_T` | Temporal（时效） | 生效/截止区间、新旧修订衔接 |
| `F_A` | Authority（权威） | 更高位阶规则、法定或签批优先级 |

看 `packages/core/src/experimental/kar/closure.ts:584-619` 的核心循环：

```ts
// packages/core/src/experimental/kar/closure.ts:584-610
while (current.length > 0) {
  const next: State[] = [];
  for (const state of current) {
    if (state.depth >= depth) continue;
    for (const relation of outgoing.get(state.nodeId) ?? []) {
      const label = frontierMap.get(relation.relation);
      if (!label) continue;
      if (edges + 1 > maxClosureEdges) return fail();
      edges += 1;
      const key = `${relation.to}\0${label}`;
      if (seenStates.has(key)) continue;
      ...
      next.push({ nodeId: relation.to, frontier: label, depth: state.depth + 1, ... });
    }
  }
  next.sort(stateOrder);
  ...
}
```

这里有三个相当漂亮的实现细节：
- **状态键是 `(nodeId, frontier)` 而非 `nodeId`**：同一份证据节点分别经 `permits` 和 `prohibits` 到达时，会保留两个独立状态，各自承担支持或反对角色。
- **每层排序 + 惰性路径物化**：每扩展完一层就做 `next.sort(stateOrder)`，遍历期只存 `parent` 指针，只有第一次准入证据时才回溯生成 `witness.path`，既省内存又保证任意机器上证人路径完全一致。
- **准入硬过滤 + 硬预算**：绑定记录上的 `validFrom/validUntil` 必须满足 `plan.asOf`，`authority` 必须达到 `plan.minAuthority`；一旦节点数或边数触顶，立刻返回 `CLOSURE_BOUND_EXCEEDED` 并清空所有前沿结果，绝不悄悄返回半截遍历。

### 5.3 第二阶段：`selectCover()` 掩码去重与精确覆盖的指数墙

拿到各前沿的准入证据后，`selectCover()`（`packages/core/src/experimental/kar/cover.ts:266-319`）做了一步很聪明的预处理：

```ts
// packages/core/src/experimental/kar/cover.ts:266-274
function minimumCoverPool(plan: Plan, base: readonly Candidate[]): Candidate[] {
  if (plan.profile !== 'minimum-cover') return [...base];
  const best = new Map<string, Candidate>();
  for (const candidate of base) {
    const current = best.get(candidate.mask);
    if (!current || candidate.id < current.id) best.set(candidate.mask, candidate);
  }
  return [...best.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
```

如果两份证据覆盖的 requirement 比特掩码完全一样，在 `minimum-cover` 策略下只需要保留字典序 ID 更小的那一份，直接把搜索池从“文档总数”压到“不同掩码数”。随后按集合大小 `size = 0, 1, 2, ...` 从小到大枚举组合（注意这里**按条数最小，不按 token 数最小**），第一个满足各前沿 `floors` 覆盖下限的就是精确最优解。

代价也很坦诚——这是一个精确集合覆盖（Set Cover）搜索。`docs/kar/concepts.md:35` 直接给出了经验拐点：**在默认 `maxCoverVisits = 10,000` 次访问预算下，约 12 种独立需求掩码是实用上限；一旦达到 15 种以上独立掩码，组合访问很容易爆表**，引擎会直接返回 `SEARCH_BOUND_EXCEEDED` 且选中集为空——**绝不交出一个“近似解”冒充最小解**。

此外仓库还实现了另外两种 profile：`minimum-cover-redundancy-v1`（同规模下挑冗余度更低的组合）和 `exp1-lexicographic`。

### 5.4 四组单变量实验：为什么 `verifyKar` 全绿仍会漏证据？

固定同一份镜像、证据图、锚点和问题，每次只改 `plan.json` 的一个字段：

| 相对原计划改动 | 反对候选数 `F_O` | 求解状态 | 最终选中证据 | `verifyKar` |
| --- | ---: | --- | --- | --- |
| 不改（`F_S=1, F_O=1`） | 1 | `SATISFIED` | 政策 + 合同 | `true` |
| `floors.F_O` 改成 `"0"` | 1 | `SATISFIED` | 仅政策 | `true` |
| 删除 `frontierMap.prohibits` | 0 | `UNSATISFIED_EVIDENCE_REQUIREMENTS` | 空 | `true` |
| `maxCoverVisits` 改成 `1` | 1 | `SEARCH_BOUND_EXCEEDED` | 空 | `true` |

四次重放验证全部 `ok: true`！第二行尤其值得警醒：求解器明明“看见”了合同，但因为计划不再要求反对证据，带上合同反而不符合“最小”，于是它把合同丢掉了。**这再次证明：如果下游只接收一个 `SATISFIED` 标签而不连同 `plan.json` 一起审计，关键的例外条款照样会人间蒸发。**

---

## 六、上层拼图：Cortex、KITE、Composition、Evidence Gate 与 Reflex

如果只停在 V5 + KAR，你看到的还只是单次检索。`knolo-core` 6.1–6.2 把周围的拼图也补齐了——每一层都刻意做成按需引入的独立模块。

![Cortex、KITE、Evidence Gate 与 Composition/Reflex 分工图：上方展示 Cortex 五步闭环与 CORTEX_MODEL_UNBOUND 硬拦截，中间三栏列出 KITE 6 类裁决、Evidence Gate 5 类声明结果与 Composition/Reflex，底部用双栏明确协议层能保证与不能保证的边界](/images/knolo-memory/06-cortex-kite-boundary.png)

*图 6：Knolo 上层推理与裁决模块的分工、硬预算和防幻觉边界。*

### 6.1 Knolo Cortex（`@knolo/core/cortex`）：不让模型编造未检索的 ID

当一个问题需要多轮追问时，`createCortexSession` 驱动一个有预算的检索闭环（默认 4 轮 / 每轮 80 候选 / 答案最多 12 条引用；硬上限 8 / 200 / 32）。每轮中宿主模型只能看到**问题、命中 ID 和最多 500 字符的摘录**，永远拿不到整库。

防幻觉的核心闸门在 `packages/core/src/cortex/adapter.ts:32-35` 与 `79-96`：

```ts
// packages/core/src/cortex/adapter.ts:32-35
for (const id of value.selectedIds) {
  if (typeof id !== 'string' || !byId.has(id)) {
    throw new CortexError('CORTEX_MODEL_UNBOUND', `Model selected unknown evidence id ${String(id)}.`, 'model.selectEvidence');
  }
```

只要模型在选证据、写 claim 或附 citation 时编造了本轮没搜出来的 ID，或者在 `requireCitations` 为真时交出空引用正文，立刻抛 `CORTEX_MODEL_UNBOUND` 失败关闭。如果某一轮没有新增任何证据，自动停止后续 query 细化（但预先计划的子问题仍会继续跑）。

还有一个很讲究的确定性细节：`sealCortexTrace()`（`packages/core/src/cortex/roots.ts:65-97`）计算 `traceRoot` 时**刻意排除了 `createdAt`**，因为 Core 不读系统时钟——不同机器、不同时间重跑同一轨迹，只要证据与回答一致，`traceRoot` 逐字节相等。

### 6.2 KITE（`@knolo/core/kite`）：缺记录不等于否定

KAR 只回答“声明的证据要求是否被满足”；再往上的 **KITE** 则负责在**有限契约、规则、签名完整性声明和允许的反事实变更**内做裁决，区分 6 种语义明确的状态：

- `WARRANTED_IN_SCOPE`：支持链路闭合，且所有允许的变体一致
- `SUPPORTED_OPEN_WORLD`：有支持证据，但仍存在未关闭的完整性或反事实义务
- `REFUTED_IN_SCOPE`：存在显式反对证据（或对“确实不存在”的签名完整性声明）且变体一致
- `CONFLICTED`：已准入证据推出互斥结论
- `UNDERDETERMINED`：缺少必需记录或适用性事实
- `BOUND_EXCEEDED`：搜完了预算也没出结果（**不产出证书**）

默认搜索硬上限是 `5000` 个图节点、`2048` 个变体、`2` 个反事实变更、`64` 次检索（调用方只能调低、不能调高）。它立了一条很重要的工程纪律：**缺失记录只能判 `UNDERDETERMINED`，不能当成否认。** 只有显式反证或带签名的完整性声明（closed-world declaration），才能判 `REFUTED_IN_SCOPE`。

### 6.3 Composition、Evidence Gate 与 Reflex

- **Composition（`@knolo/core/composition`）**：当你引用多个知识包、Domain Pack 或摘录（≤64 个对象、嵌套深度 ≤8、环路直接失败）时，它用一个独立的 sidecar 记录关系，**不修改原包的 `stateRoot` 或 `KARRoot`**。成员策略同样 deny-wins，父包不能覆盖子包的 `deny`；声明 `statement` 只区分 `mount` / `cited` / `used`（可选 Ed25519 签名信封），并且明确警告 **`used` 不等于 `SATISFIED`**。更关键的是，它**不会自动合并两张证据图**，也不会替业务裁决通用政策与特定合同谁优先级更高。
- **Evidence Gate（`@knolo/evidence-gate`）**：面向声明级（`fact` / `instruction` / `condition` / `calculation`），结合字节区间关系（`supports` / `contradicts` / `qualifies`）与冲突策略（`contested` / `abstain`）产出 `supported / refuted / contested / conditional / unknown` 五态离线证书。
- **Reflex（`@knolo/reflex`）**：把可复用的行为原子、约束、触发器（`triggerMode: "all" | "any"`）和渲染模板打包成 `.knolo` 镜像，运行期用精确的 MRS 优化器在有限候选池里挑出最小充分上下文，并附带 token 账单与可重放回执。

---

## 七、源码核对后的落差与局限清单

读项目不能只读 README 的愿景。把源码、规约、目录元数据核对一遍后，有 8 个真实边界必须摆在桌面上：

| 容易产生的预期 / 说法 | 源码与规约的真实状态 | 证据位置 |
| --- | --- | --- |
| “Domain Pack 能自动把合同抽成可靠证据图” | 内置四个 v4 领域包（`contracts-v4`、`policy-v4`、`operations-v4`、`flight-ops`）成熟度**全部是 `review-required`**；自动关系抽取没有完成人工黄金集验收，不能当 `AUTO_ACCEPT` | `domains/v6-catalog.json`、`docs/kar/limitations.md:9-15` |
| “验证通过 = 回答是对的” | 无论是 `knolo_verify`、`verifyKar`、`verifyCortexAnswer` 还是 `SATISFIED`，都只验证**字节/计划/引用完整性**；模型选了真实合同 ID 却把“禁止取消”曲解为“允许取消”，ID 校验依然通过 | `cortex/adapter.ts`、`docs/kar/limitations.md:5-7` |
| “`objectRoot` 是 Merkle 树，可做 $O(\log N)$ 证明” | **不是**。它是排序全量 `objectIds` 的扁平摘要；`exchange-capsule` 必须携带完整 ID 列表（最多 64 对象） | `knowledge_image_v5.ts:366`、`spec/KIP-0029:9-10` |
| “TS / Python / Rust / ICP 能力一致” | 明显错位：TS `@knolo/core` 是 `6.2.6` 全功能主线；Python `5.6.0` 和 Rust / ICP `5.5.1` 仅支持回放公开 KAR V5 与 KITE 快照，**均不含 Cortex、Composition 与构包器** | `Cargo.toml`、`pyproject.toml`、`README.md:38` |
| “开箱自带语义检索和向量库” | **没有**。默认纯词法（`textQuery` 整词 / EQL 子串）；Cortex 的语义重排默认关闭，仅当调用方自己把向量写进包并传入 query embedding 才生效 | `docs/cortex/README.md:25` |
| “`actor` 字段能识别镜像是谁发的” | 不能。`actor` 只是构建时填的字符串；不配合外部可信 pin 或 KIP-0028 / Composition 的 Ed25519 签名信封，无法确认发布者身份 | `knowledge_image_v5.ts:263`、`spec/KIP-0028` |
| “KAR 能处理任意大图” | `minimum-cover` 走精确枚举，默认 10,000 次访问预算在约 15 种独立需求掩码处就容易触顶返回 `SEARCH_BOUND_EXCEEDED`；没有近似回退 | `docs/kar/concepts.md:35`、`cover.ts:308-319` |
| “VQF-1 压缩与构建排序已完全定稿” | `KIP-0027` 整体仍为草案，词法 postings 仅运行时可用不纳入冻结格式；另：`knowledge_image_v5.ts:296` 对 SHA-256 hex ID 排序使用了 `localeCompare`（虽纯 ASCII 风险低，但不如 `closure.ts` 里的 `codeUnitCompare` 严谨） | `docs/VQF1_FORMAT_FREEZE.md:52`、`knowledge_image_v5.ts:296,349` |

---

## 八、选型矩阵：把“个人记忆”和“共享证据”拆开存

回到最实际的工程问题：手上的 Agent 系统到底该用哪个开源项目？

| 你的核心需求 | 优先推荐 | 为什么选它 | 别忘补上什么 |
| --- | --- | --- | --- |
| 跨会话记住用户偏好、快速上线 | **Mem0** | 生态最成熟，抽取合并管线开箱即用 | 涉及真实业务变更（如通知开关）仍要回查业务库 |
| 已用 LangGraph、在意热/冷写入时机 | **LangMem** | 原生接入 LangGraph Store 命名空间与后台反思 | 跨服务共享仍需额外版本和权限边界 |
| 希望 Agent 自主管理人设与长期记忆块 | **Letta（MemGPT）** | Core/Recall/Archival + MemFS + Sleep-Time 设计最完整 | 控制 Agent 自改写频次与上下文预算 |
| 需要从大量经验中归纳反思、跨轮学习 | **Hindsight** | 四类逻辑网络 + 四路 RRF 重排，适合长期经验库 | 写回工单时把 `reflect` 归纳和原始条款明确标开 |
| facts 会随时间演变、要查“当时是什么” | **Graphiti（Zep）** | 双时态边原生处理失效与历史回溯 | 入图 LLM 成本较高，先评估吞吐预算 |
| 本地优先文档/代码库 GraphRAG | **Cognee** / **LightRAG** | 前者偏语义记忆 SDK，后者兼顾低成本增量与双层检索 | 关注评估 harness 是否拆分检索与生成 |
| 人类也要直接读、改、Git 管理记忆 | **Basic Memory** | Markdown 作为唯一真相源，对开发者极友好 | AGPL-3.0 协议，闭源商用先过法务 |
| 托管优先或单二进制本地接入（接受服务端闭源） | **Supermemory** | TypeScript SDK 开源、单二进制免配库、自带本地默认 embedding | 自托管服务端二进制闭源且免费额度 10,000 文档；Connectors/MCP 仅限托管版 |
| 多用户/多项目后端异步调度记忆服务 | **MemOS（自托管服务）** | Python / Apache-2.0，多 Cube 隔离 + `MemScheduler` | 依赖 Neo4j + Qdrant，运维体量明显高于本地插件 |
| OpenClaw / Hermes 本机隐私经验沉淀 | **MemOS（本地插件）** | Node.js + SQLite，包声明 MIT，含 L1–L3 / Skill 与 Viewer | 与服务端是两套运行时，**不包含服务端 `MemScheduler`** |
| **跨信任边界交接、离线审计、防漏反例** | **Knolo** | 单文件快照 + pin + 字节回读 + KAR/KITE 可重放证书 | 语义入图仍需人工复核；只解决完整性不解决真伪 |

放回文章开头的客服系统，最稳妥的落地不是“选一个项目一把梭”，而是把三类状态拆开放在最合适的地方：

1. **个人记忆层（Mem0 / LangMem / Hindsight）**：保存用户沟通偏好和历史工单经验，允许随对话更新；复核退款不需要把用户的整段私人对话分享出去。
2. **共享证据层（Knolo V5 + 按需 KAR）**：保存获准生效的政策、合同条款快照。交接工单随附 `stateRoot`、`objectId`、`[start, end]` 和引文；如果业务要求“不能漏例外”，连同 CEG 和 `plan.json` 一起归档；要脱离发送方重放鉴权就导出 `receipt bundle`。
3. **业务事实层（订单库 / 状态服务）**：给出这笔订单真实的套餐类型、下单日和签署状态。政策允许 30 天退款，不代表这笔订单就满足前提。

最后补一句务实的刹车：**如果两个 Agent 本来就在同一个内网里直连同一套带历史版本的文档库，而且只需偶尔核对一句话，先传「版本号 + 段落锚点 + 原文」就够了。** 等你真的碰到离线复核、跨组织/跨运行时重放，或者需要把“必须连带检查反例”写进机器可执行契约里，Knolo 这套重装基础设施才值回维护成本。

---

## 附：在本地复现两组核心实验

本机环境：Node.js `v26.5.0`。无需模型 API Key，全部离线运行（结论锁定 `6b32d41`）：

```bash
git clone https://github.com/HiveForensics-AI/knolo-core.git
cd knolo-core
git checkout 6b32d41f91616cb8a7715a974fbe9785442fb70d
npm ci --ignore-scripts -w @knolo/core -w @knolo/tools -w @knolo/mcp
npm ci --ignore-scripts --prefix examples/openai_agents_js
npm run build -w @knolo/core
npm run build -w @knolo/mcp

# 实验一：生成两段条款的临时镜像，开启两个 MCP 会话对比引文
export KNOLO_MCP_CONFIG="$(node examples/google_adk_python/prepare-fixture.mjs)"
export KNOLO_MCP_COMMAND=node
export KNOLO_MCP_ARGS="[\"$PWD/packages/mcp/bin/knolo-mcp.mjs\"]"
node --experimental-strip-types examples/openai_agents_js/smoke.ts

# 实验二：生成合同、政策与操作规程 KAR 样例并验证官方预期
node examples/kar-v6/run.mjs
```

重跑四组 KAR 单变量消融实验（保存为仓库根目录 `kar-check.mjs`，执行 `node kar-check.mjs`）：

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

## 参考链接

1. [HiveForensics-AI/knolo-core](https://github.com/HiveForensics-AI/knolo-core/tree/6b32d41f91616cb8a7715a974fbe9785442fb70d)（本文全部源码引用基准）
2. [KIP-0001: V5 Knowledge Image container](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/spec/KIP-0001-v5-container.md) · [KIP-0028: Exchange Offer](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/spec/KIP-0028-exchange-offer-v1.md) · [KIP-0029: Exchange Capsule](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/spec/KIP-0029-exchange-capsule-v1.md)
3. [KAR 文档总览](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/docs/kar/README.md) · [Cortex 文档](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/docs/cortex/README.md) · [KITE 文档](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/docs/kite/README.md) · [Composition 文档](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/docs/composition/README.md) · [VQF-1 冻结边界](https://github.com/HiveForensics-AI/knolo-core/blob/6b32d41f91616cb8a7715a974fbe9785442fb70d/docs/VQF1_FORMAT_FREEZE.md)
4. 开源 Agent Memory 对比仓库：[Hindsight](https://github.com/hindsightai/hindsight) · [Mem0](https://github.com/mem0ai/mem0) · [LightRAG](https://github.com/HKUDS/LightRAG) · [Cognee](https://github.com/topoteretes/cognee) · [Graphiti](https://github.com/getzep/graphiti) · [Supermemory](https://github.com/supermemoryai/supermemory)（[自托管说明](https://github.com/supermemoryai/supermemory/blob/60d66ae892cdb380d3a70aff2a82f391ac29bea8/apps/docs/self-hosting/overview.mdx)） · [Letta](https://github.com/letta-ai/letta) · [MemOS](https://github.com/MemTensor/MemOS)（[服务端 `pyproject.toml`](https://github.com/MemTensor/MemOS/blob/6c63b6eb8c0345c3075d00014899736b527d9073/pyproject.toml#L1-L31) · [本地插件文档](https://github.com/MemTensor/MemOS/blob/6c63b6eb8c0345c3075d00014899736b527d9073/docs/en/openclaw/local_plugin.md#L6-L18)） · [Basic Memory](https://github.com/basicmachines-co/basic-memory) · [LangMem](https://github.com/langchain-ai/langmem)
5. 前文关联：[Codex Memory 实现解析](/blog/2026-07-21-codex-memory-implementation/)
