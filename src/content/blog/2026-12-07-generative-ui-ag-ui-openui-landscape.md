---
title: "Generative UI 全景：从 OpenUI 看 AG-UI、A2UI 与生成式界面的技术路线、行业共识与未决问题"
description: "2026 年底，AG-UI、A2UI、OpenUI、json-render 四个名字相近的项目挤在生成式界面这条线上，却分属完全不同的层次。这篇文章先把协议栈分层对齐，再回溯三年演进史，拆解四条主流技术路线的机制与代价，深入 OpenUI Lang 与 AG-UI 事件模型，最后梳理行业共识、三大分歧、反方意见与选型建议。"
date: "2026-12-07"
tags: ["Generative UI", "AG-UI", "A2UI", "OpenUI", "MCP Apps", "AI Agent"]
draft: false
featured: true
readingTime: 34
---

2026 年 12 月，GitHub 上有四个名字高度相似的项目同时挤在“生成式界面”这条赛道上：[ag-ui-protocol/ag-ui](https://github.com/ag-ui-protocol/ag-ui) 约 2.27 万星、[thesysdev/openui](https://github.com/thesysdev/openui) 约 1.95 万星、[vercel-labs/json-render](https://github.com/vercel-labs/json-render) 约 2 万星、[a2ui-project/a2ui](https://github.com/a2ui-project/a2ui) 约 1.9 万星。它们经常被放进同一张对比表里比较“谁的 token 更少、谁更快”，而这种比较本身就把层次搞错了：一个是运行时传输协议，一个是 UI 描述规范，一个是框架加自研语言，一个是渲染库。

OpenUI 的 README 里那张四列对比表就是典型例子——它把 OpenUI（框架与语言）、json-render（渲染库）、A2UI（协议）、CopilotKit OpenGenUI（产品功能）放在同一行比较 token 倍数与延迟，其中两列的基线数据在自家 benchmark 里根本没测过。厂商做对比表无可厚非，但读者需要先有一张正确的分层图，才知道哪些数字可以比、哪些不能。

## 目录

1. 先把名词对齐：三层协议栈
2. 三年简史：从“生成代码”到“分层协议”
3. 四条技术路线：模型输出的东西由谁执行
4. OpenUI：把一门语言当成一等公民
5. AG-UI：事件模型与工程含义
6. A2UI 与 MCP Apps：两种界面描述的取向
7. 行业共识与三大分歧
8. 反方意见与未决问题
9. 未来方向
10. 选型建议
11. 参考资料

---

## 1. 先把名词对齐：三层协议栈

生成式界面（Generative UI）这个词被用得极宽：v0 生成网页叫生成式 UI，Claude Artifacts 叫生成式 UI，模型在聊天里吐一张图表卡片也叫生成式 UI。要把 2026 年的技术讨论讲清楚，必须先把三件事拆开：

- **运行时协议**：智能体后端与用户侧应用之间怎么传消息。代表是 AG-UI。
- **UI 描述（generative UI spec）**：消息里装的是什么样的界面描述。代表是 A2UI、MCP Apps、OpenUI Lang、json-render 的 spec，以及最朴素的 tool call。
- **渲染与执行**：描述最终由谁变成像素。两条路——受控组件目录（catalog），或者沙箱 iframe。

![Agent 协议栈分层：AG-UI 负责传输，A2UI / MCP Apps / OpenUI Lang / json-render 负责描述，组件目录与沙箱负责执行](/images/generative-ui-landscape/01-protocol-layering.png)

这套分工不是笔者的归纳，而是各家的官方口径。AG-UI 的 README 明确写着：A2UI、MCP Apps、Open-JSON-UI 属于 generative UI spec，AG-UI 是 runtime protocol，负责把这些 payload 连同其他一切在智能体与应用之间运过去。A2UI 规范则把 AG-UI 列为“agent 到用户交互的标准传输绑定”，自己只管描述。Thesys 的《State of Generative UI in 2026》把这件事拆成两个正交轴：传输（AG-UI 是自有前端，MCP Apps 是别人的宿主）与生成方式（静态、声明式、开放式）。

剩下两个方向由别的协议负责：MCP 解决智能体与工具、数据的连接，A2A 解决智能体之间的协作。A2A 官方文档的说法是“MCP 是纵向的（加深单个智能体），A2A 是横向的（跨组织协作）”。

理清这一层之后，几个常见误解自然消失：

- **AG-UI 不是生成式 UI 规范**。它不规定界面长什么样，只规定事件怎么流、状态怎么同步、工具调用怎么表达。同一套 AG-UI 事件流可以承载纯文本、A2UI 组件树、MCP Apps 的 HTML 资源，或者 OpenUI Lang。
- **OpenUI 不是协议**。它是 Thesys 开源的一套框架加一门语言，通过 `@openuidev/langchain` 把 OpenUI Lang 塞进 AG-UI 的自定义通道，也通过 `@openuidev/a2ui` 把语言语句塞进 A2UI 的 components 字段。它是描述层的玩家，恰好也自带传输与渲染实现。
- **json-render 也不是协议**。它是 Vercel Labs 的渲染库：模型产出 JSON spec，它负责把 spec 映射到真实组件，安全边界由组件目录（catalog）定义。

## 2. 三年简史：从“生成代码”到“分层协议”

![Generative UI 三年时间线：从 v0 与 RSC，到协议分层，再到 2026 年的标准冻结](/images/generative-ui-landscape/03-timeline.png)

### 2.1 2023–2024：生成可执行产物

“Generative UI”这个词最早被大规模使用，是 Vercel 在 2023 年 10 月发布 v0 时的官方博客标题。随后 2024 年 3 月 1 日，Vercel 发布 [AI SDK 3.0 with Generative UI support](https://vercel.com/blog/ai-sdk-3-generative-ui)，把生成式 UI 落到 React Server Components 上：模型在服务端直接返回组件树，前端增量 hydration。当时的 API 叫 `render` 与 `createStreamableUI`，今天文档里的名字是 `streamUI`。

同一时期的产品侧进展是 Claude Artifacts（2024 年 6 月）和 OpenAI Canvas（2024 年 10 月）。它们的共同点很明确：模型输出的东西是**可执行或半可执行的产物**——JSX、HTML、SVG、完整文档。用户看到的是一个可以继续编辑的“作品”，而不是一个嵌在对话里的受控组件。

这条路线的代价在两年后才完全显现：生成与执行耦合在服务端，前端难以复用既有状态，测试与回放困难。AI SDK RSC 现在的文档顶部写着“currently experimental. We recommend using AI SDK UI for production”，并提供了迁移指南。Vercel 自己的重心则转移到了 2026 年 1 月新建的 json-render 仓库上。

### 2.2 2025：协议开始分层

2025 年是协议爆发的一年。4 月，Google 发布 A2A；同月 Thesys 发布 C1，宣称“开启生成式 UI 时代”。5 月，CopilotKit 公开 AG-UI，首发即带 LangChain、Mastra、CrewAI、AG2 的集成。6 月，A2A 捐赠给 Linux 基金会。10 月，OpenAI 在 DevDay 发布 Apps SDK 与 ChatGPT 应用。11 月，MCP Apps 的提案 SEP-1865 提交，Google Research 同月发表生成式 UI 研究（Gemini 的动态视图）。12 月，Google 公开 A2UI。

这一年的主线是**把“传输”和“界面”分开**。AG-UI 解决前者，MCP Apps 与 A2UI 解决后者。两个方向的取向正好相反：MCP Apps 走 HTML 加沙箱 iframe，A2UI 走声明式数据加原生组件。后面会看到，这场分歧至今没有收敛。

### 2.3 2026：标准冻结与互操作

2026 年的关键词是冻结。1 月 26 日，MCP Apps 成为 MCP 的首个官方扩展，SEP-1865 在 1 月 28 日合入。同月 Vercel Labs 建立 json-render 仓库。3 月，OpenUI 开源（Show HN），A2A 发布 1.0。4 月 A2UI 0.9。5 月，CopilotKit 宣布 2700 万美元 A 轮。9 月 17 日 AG-UI 冻结 1.0 规范，9 月 30 日发布官方博客。11 月 11 日，A2UI 1.0 发布。

三个阶段的转向可以这样概括：**生成可执行代码 → 生成受约束的数据 → 传输与界面描述分层**。2026 年下半年已经很少有人在协议层再发明新格式，精力转向互操作（A2UI 的渲染器可以直接跑在 MCP Apps 里）、原生端覆盖与评测。

## 3. 四条技术路线：模型输出的东西由谁执行

![生成式 UI 的四条技术路线：服务端组件流、工具调用驱动组件、声明式 spec 加组件目录、开放式 HTML 加沙箱](/images/generative-ui-landscape/02-four-routes.png)

四条路线的差别不在模型，而在**模型输出的东西由谁解析、由谁执行、边界画在哪里**。

### 3.1 服务端组件流（RSC）

模型在服务端直接产出 React Server Component 树，通过 Flight 流下发，客户端 hydration。优点是模型可以自由组合任意组件，表达力强；缺点是生成与执行都发生在服务端，前端状态难以复用，产物难以测试与回放。AI SDK RSC 已被官方标注为实验性，推荐生产使用 AI SDK UI。

### 3.2 工具调用驱动组件

模型输出 tool call（工具名加 JSON 参数），前端按工具名映射到已经写好的组件。这是目前最成熟、最好测的路线：界面结构完全由开发者控制，模型只填参数，类型安全可以用 `InferUITool` 这类工具做到端到端。代价是布局自由度最低——模型无法发明开发者没写过的界面结构。AI SDK UI 的 `message.parts`、assistant-ui 的 Tool UI、CopilotKit 的受控模式都属于这一类，AG-UI 的 `TOOL_CALL_*` 事件是它在传输层的标准表达。

### 3.3 声明式 spec 加组件目录

模型输出界面描述（DSL 或 JSON 组件树），解析器把它映射到 catalog 里的真实组件。安全边界来自 catalog：没有任意代码执行面，敏感数据可以留在服务端绑定，宿主的设计系统与无障碍属性都能继承。代价是布局自由度受 catalog 限制，以及多了一层“描述是否合法”的校验工作。A2UI、OpenUI Lang、json-render 都属于这一类，差别主要在描述格式与流式策略。

### 3.4 开放式 HTML 加沙箱

模型输出完整 HTML/JS/SVG，在 sandboxed iframe 里渲染。表达力最强、最通用，也最容易做出“看起来很惊艳”的一次性界面；代价是样式与宿主割裂、无障碍与设计系统难以继承、token 成本高出一个量级。MCP Apps、OpenAI Apps SDK、Gemini 的动态视图属于这一类。

### 3.5 混用是常态

CopilotKit 把这三条路线称为受控（controlled）、声明式（declarative）、开放式（open-ended），并建议按场景混用。实践中常见做法是在受控组件目录里注册一个“沙箱组件”，只在目录覆盖不到的子树里付出开放式的代价——OpenUI 的示例目录里就有这样的 html-artifact 组件。

## 4. OpenUI：把一门语言当成一等公民

OpenUI 在 2024 年 12 月建仓，2026 年 3 月开源，目前约 1.95 万星、1442 个 fork，MIT 许可，仓库归属 Thesys 组织。它的核心主张是：生成式 UI 的瓶颈不在渲染，而在**模型输出的序列化格式**。JSON 对每个元素重复 `"component"`、`"props"`、`"children"` 这些键，既费 token，又难以流式解析，还经常被模型写坏。于是它干脆设计了一门语言。

### 4.1 OpenUI Lang 长什么样

下面是规范里的入门示例：

```openui-lang
root = Card([header, chart])
header = Header("Monthly Revenue", "Last 6 months")
chart = BarChart(labels, [series])
labels = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"]
series = Series("Revenue", [12000, 15000, 14000, 18000, 21000, 25000])
```

几条词法规则决定了它为什么好写也好解析：

- **首字母大写是组件，小写是引用**。`Card(...)` 是组件调用，`header` 是对另一条语句的引用。
- **`$name` 是状态变量，`@name` 是内置函数或动作**。状态可以双向绑定到输入框，函数包括 `@Filter`、`@Sort`、`@Count`、`@Each` 等。
- **参数按位置传递，逗号可选**。`Button("Save", a, "primary")` 直接对应 schema 里 `properties` 的键顺序。
- **词法永不失败**。不匹配任何规则的字符直接跳过，`a;b` 会被词法成 `a` 和 `b`。这条规则看似粗暴，实际是为了让流式解析在任意截断点都不抛异常。

更完整的例子包含表单校验与数据查询：

```openui-lang
$query = ""
search = Input("search", "Search tickets", "text", null, $query)

contactForm = Form("contact", Buttons([submitBtn]), [nameField, emailField])
nameField = FormControl("Name", Input("name", "Your name", "text", { required: true }))
emailField = FormControl("Email", Input("email", "your@email.com", "email", { required: true, email: true }))
submitBtn = Button("Submit")

urgent = @Filter(tickets.rows, "priority", "==", "high")
rows = @Each(urgent, "t", Row(t.title, Tag(t.priority)))
```

### 4.2 流式契约：每到一个 chunk 都是一帧合法页面

![OpenUI Lang 的流式契约：语句完成即定稿，未完成尾部每次重解析并隐式闭合](/images/generative-ui-landscape/04-openui-lang-streaming.png)

规范里对流式写了几条硬约束，值得逐条看，因为它们决定了为什么这门语言是“流式优先”而不是“顺便支持流式”：

1. **语句完成即定稿**。一行以换行结束且无法被后续文本延长时，这条语句就算完成，只解析一次，永不改变。
2. **未完成的尾部每次重解析**。最后一个已完成语句之后的文本，每个 chunk 都重新解析，并做隐式闭合：未闭合的字符串自动补全引号（若停在转义中间先补一个反斜杠），未闭合的括号按逆序补齐，不匹配的右括号被跳过。
3. **隐式闭合的语句不覆盖已完成语句**。如果待定语句与已完成语句同名，丢弃待定的那条。
4. **未解析的引用直接跳过**。数组里引用了还没到达的标识符，就跳过这个元素，不显示空洞或骨架屏。
5. **先写布局后写数据是合法写法**。`root = Card([title, kpis, refreshBtn])` 可以引用尚未定义的 `title`，未解析引用表示“还没到”，不是错误。
6. **流式期间不执行副作用**。`Query()` 与 `Mutation()` 在流式中不得运行，状态声明随到达即初始化。
7. **流结束结果等于一次性解析**。这保证了调试与回放的一致性。
8. **出错只丢最小单位**。模型编造组件名、漏必填参数、类型不匹配时，解析器只丢弃那个组件或那条语句，其余照常渲染；错误对象带 `hint` 字段，可以直接贴回对话让模型自修。

规范附录里有一个四 chunk 的完整推演，每一帧都是合法页面、零错误、零占位。

### 4.3 prompt 由组件库反推

OpenUI 不让开发者手写系统提示词。流程是：组件库定义 → 导出 LibrarySpec → 生成系统提示词。规范要求“相同的输入在任何平台产出逐字节相同的提示词”，并且“提示词不得教授目标客户端不支持的特性”。

这里有一个容易被忽略但很关键的设计：**JSON Schema 里 `properties` 的键顺序就是位置参数顺序**。规范明确要求读取方必须保持键顺序，因为 `Button("Save", a, "primary")` 靠这个顺序映射到 `label`、`action`、`variant`。可选参数用 `?` 标注，绑定状态打印成 `$binding<type>`，受限动作槽打印成 `@CopyToClipboard | @OpenUrl`。组件在提示词里只占一行：签名、空格、破折号、空格、描述。

开发者侧的入口是 Zod：`defineComponent` 用 Zod 定义 props，`library.toJSONSchema()` 产出给解析器用的 schema，`library.toSpec()` 产出 LibrarySpec。这套设计让“模型能生成什么”完全由组件库决定，而不是由提示词里的自然语言描述决定。

### 4.4 token 基准与方法学批判

![同一份界面的四种序列化 token 对比，数据来自 OpenUI 仓库的 benchmarks 目录](/images/generative-ui-landscape/05-token-benchmark.png)

OpenUI 仓库的 `benchmarks/` 目录用 tiktoken 的 gpt-5 编码器，对七个界面场景比较四种格式：

| 场景 | YAML | Vercel JSON-Render | Thesys C1 JSON | OpenUI Lang | 相对 Vercel |
| --- | ---: | ---: | ---: | ---: | ---: |
| simple-table | 316 | 340 | 357 | 148 | -56.5% |
| chart-with-data | 464 | 520 | 516 | 231 | -55.6% |
| contact-form | 762 | 893 | 849 | 294 | -67.1% |
| dashboard | 2128 | 2247 | 2261 | 1226 | -45.4% |
| pricing-page | 2230 | 2487 | 2379 | 1195 | -52.0% |
| settings-panel | 1077 | 1244 | 1205 | 540 | -56.6% |
| e-commerce-product | 2145 | 2449 | 2381 | 1166 | -52.4% |
| **合计** | **9122** | **10180** | **9948** | **4800** | **-52.8%** |

引用这组数字之前必须看清它的方法学，仓库自己也写明了：

- **四种格式来自同一份输出**。模型只生成一次 OpenUI Lang，解析成语法树后由转换器投影成 YAML、Vercel JSONL、Thesys C1 JSON。所以这张图衡量的是**序列化开销**，不是“模型直接写 JSON 会不会更容易出错或更啰嗦”——而后者恰恰是 OpenUI 的核心论点之一，却没有被这个基准覆盖。
- **对比对象的形态由 Thesys 自己实现**。`vercel-jsonl-converter.ts` 是本仓库写的转换器，是否与 Vercel 官方实现等价没有验证。
- **延迟数字是算术**。官网对比表里的“4.9s vs 14.2s”是 token 数除以 60 tok/s 得到的，而且只对应 contact-form 单一场景；CopilotKit 那一列的约 20s 在仓库里找不到任何测算脚本。
- **“最多省 67%”是单场景最优值**，合计区间是 47%–53%。A2UI 与 OpenGenUI 在 benchmark 里根本没被测量，官网对比表却给它们标了 3x 与 4x。

这不是说数字没意义——序列化开销确实存在，行导向语言确实更适合流式。只是这些数字回答的问题比宣传语窄得多。

### 4.5 工程面：包结构、适配与治理

仓库按“核心与运行时分离”组织：

| 包 | 定位 |
| --- | --- |
| `@openuidev/lang-core` | 框架无关的解析器、提示词生成、运行时求值与类型层 |
| `@openuidev/react-lang` / `vue-lang` / `svelte-lang` / `angular-lang` / `swift-lang` | 各框架的组件定义与流式渲染 |
| `@openuidev/react-headless` | 无 UI 的聊天状态、流式适配器 |
| `@openuidev/react-ui` | 预置聊天布局与两套内置组件库 |
| `@openuidev/langchain` | 把 LangGraph 事件转换成 AG-UI 事件并以 SSE 中继 |
| `@openuidev/a2ui` | 实验性 A2UI v1.0 profile，components 字段装 OpenUI Lang 语句 |
| `@openuidev/server` / `observability-cloud` | 服务端工具与面向 Thesys 控制台的遥测上报 |
| `@openuidev/cli` | 脚手架与提示词生成 |

两个适配方向值得单独说。`@openuidev/langchain` 把 LangGraph 的 protocol-v2 事件转换成 AG-UI 事件，发布在 `custom:openui` 通道上，服务端补齐 run 生命周期事件后以 SSE 中继，前端只需 `agUIAdapter()`，不需要任何 LangChain 专属代码。`@openuidev/a2ui` 则反过来：保持 A2UI v1.0 的信封与生命周期不动，只把组件列表表示成 OpenUI Lang 语句数组，重复消息按语句 ID 合并，新赋值替换旧语句，`statementId = null` 表示删除。

治理上有几点需要写进选型清单：

- **仓库由 Thesys 组织控制**，没有 `GOVERNANCE.md`，发布由 `thesys-pr-creator[bot]` 驱动，贡献流程要求“先开 issue 等批准”。核心贡献者的 handle 普遍带 `-thesys` 后缀。
- **`lang-core` 带遥测**：`postinstall` 发送假名化的安装遥测；运行时遥测默认关闭，需显式开启且只覆盖约 10% 的调用；可用 `OPENUI_TELEMETRY_DISABLED=1` 或 `DO_NOT_TRACK=1` 关闭。
- **商业耦合点清晰**：`observability-cloud` 把事件上报到 OpenUI Gateway，`generateSystemPrompt({ cloud: true })` 走托管配置，CLI 的 `create` 会引导浏览器登录。
- **规范版本号不一致**：`spec/language.md` 头部标 1.1，`overview.md` 与 `prompt.md` 标 1.0；1.0 随 `@openuidev/lang-core` 与 `react-lang` 的 1.0.0 于 2026 年 10 月 12 日发布。
- **ADOPTERS.md 列了 13 家**，包括 Standard Metrics、Entelligence.AI、Productboard、Oodle、prox、&facts 等公司，以及 Bub、Commonly、Nuxt UI GenUI 等开源项目。官方声明这既不是背书也不代表商业关系，规模与是否生产环境均未核实。

## 5. AG-UI：事件模型与工程含义

AG-UI 由 CopilotKit 创建，仓库建于 2025 年 5 月 7 日，MIT 许可，2026 年 9 月 17 日冻结 1.0 规范。它要解决的问题很具体：智能体打破了传统前端的请求-响应模型——它们长时间运行、流式输出中间过程、非确定性地驱动界面、混合结构化与非结构化 IO、还会暂停等人类确认或派生子智能体，而每个框架的做法都不一样。AG-UI 用一条双向事件流替代这些定制接线。

### 5.1 事件模型

1.0 规范定义 31 个事件、8 个事件族，只有 run 生命周期是生产方必须发的，其余按需发送，但消费方必须能接受全部。

| 事件族 | 事件 | 模式 |
| --- | --- | --- |
| Runs and steps | `RUN_STARTED` `RUN_FINISHED` `RUN_ERROR` `STEP_STARTED` `STEP_FINISHED` | 生命周期 |
| Text messages | `TEXT_MESSAGE_START` `_CONTENT` `_END` `_CHUNK` | 流式 |
| Tool calls | `TOOL_CALL_START` `_ARGS` `_END` `_CHUNK` `_RESULT` | 流式 |
| Reasoning | `REASONING_START` `_END` `REASONING_MESSAGE_START` `_CONTENT` `_END` `_CHUNK` `REASONING_ENCRYPTED_VALUE` | 流式 |
| State | `STATE_SNAPSHOT` `STATE_DELTA` `MESSAGES_SNAPSHOT` | 快照-增量 |
| Activity | `ACTIVITY_SNAPSHOT` `ACTIVITY_DELTA` | 快照-增量 |
| Subagents | `SUBAGENT_STARTED` `_FINISHED` `_ERROR` | 生命周期 |
| Passthrough | `RAW` `CUSTOM` | 独立 |

三种流模式决定了客户端怎么写：Start-Content-End（文本与工具参数）、Snapshot-Delta（状态与活动，delta 是 RFC 6902 JSON Patch，参考实现用 `fast-json-patch` 原子应用）、Lifecycle（run、step、subagent）。几个 1.0 的新东西值得注意：

- **`REASONING_*` 取代了 `THINKING_*`**，并新增 `REASONING_ENCRYPTED_VALUE`，用于在零留存场景跨轮保留加密的推理状态，设计灵感来自 OpenAI 的 encrypted reasoning items 与 Gemini 的 Thought Signatures。
- **中断成为一等公民**：`RUN_FINISHED` 可以带 `outcome`，包括 success、interrupt 与 cancelled；恢复靠下一次 run 的 `resume` 数组。
- **`STATE_*` 上的 subagent 归属只是溯源，不是隔离**。状态仍是 run 级单一文档，没有 per-subagent state。
- **“缺省即缺省”**：可选字段没值必须省略，不能发 `null`；`timestamp` 不得用于排序，到达顺序才是协议顺序。

### 5.2 传输与处理流水线

规范定义了两个标准绑定：**HTTP + SSE 是必选**，HTTP + Protobuf（长度前缀帧，内容协商）是可选。WebSocket、消息总线、进程内管道都允许作为自定义绑定，但规范没有给出 WebSocket 的标准绑定——所谓“双向”实际是“一次 POST 的输入加一条事件流”，交互靠新开一个 run 完成。AWS 在 AgentCore 的公告里宣称支持 SSE 与 WebSocket 双向传输，那是实现层面的扩展，不是规范。

绑定必须满足四条契约：有序完整投递、在任何事件之前送达输入、能区分“截断”的终止信号、对结构非法的输入在 `RUN_STARTED` 之前拒绝。**认证与授权完全不在协议范围内**。

客户端处理流水线是：兼容翻译 → 中间件 → 强制（enforcement）→ chunk 展开 → 校验。设计原则是 **tolerant reader, strict writer**：生产方只能发 schema 内的事件；消费方必须能活下它不认识的事件（丢弃并告警），但**已知字段的畸形值是致命的**，run 会失败。这条原则带来的工程含义是——想传额外数据请用 `metadata` 或 `forwardedProps`，不要指望扩展字段能活到业务代码。1.0 之前的行为只存在于 TypeScript 客户端，多语言一致性长期依赖单一参考实现。

### 5.3 集成面与治理

集成清单相当长：LangChain/LangGraph 与 CrewAI 是首发伙伴，一等集成包括 Microsoft Agent Framework、Google ADK、Google Antigravity、AWS Strands、AWS Bedrock AgentCore、Mastra、Pydantic AI、Agno、LlamaIndex、AG2，社区集成包括 Claude Agent SDK、OpenAI Agents SDK、Spring AI、Genkit、IBM watsonx Orchestrate、Vercel AI SDK，协议侧有 A2A 中间件、MCP 中间件、MCP Apps、A2UI，规范侧有 Oracle Open Agent Spec。官方 SDK 是 TypeScript、Python、.NET（由微软贡献），其余 C++、Dart、Go、Java、Kotlin、Ruby、Rust、Swift 都在 `sdks/community/` 下由贡献者自行维护。

治理集中度需要如实写下来：仓库的 `CODEOWNERS` 第一行是 `* @ag-ui-protocol/copilotkit`，没有 `GOVERNANCE.md`、`CODE_OF_CONDUCT.md`、`MAINTAINERS.md`，组织主页信息为空。检索官方文档全量文本，`Linux Foundation`、`foundation`、`neutral`、`steward` 这些词一次都没出现。与之对照，A2A 在 2025 年 6 月进入 Linux 基金会，2026 年 8 月加入 Agentic AI Foundation；MCP 属于 LF Projects。**截至 2026 年 12 月，AG-UI 仍是厂商主导治理**（这是“未找到中立化证据”，不是“已证伪”）。

其他值得注意的现状：根目录没有 `ADOPTERS.md`（返回 404），采用方只能引用 README 的定性表述；`concepts/architecture` 页面仍写着“16 个标准事件类型”，与 1.0 的 31 事件冲突；文档首页把 .NET 标为社区 SDK，README 又把它列为官方三大 SDK 之一；官方文档里没有任何 OpenTelemetry 集成，trace id 走 `metadata` 开放通道；1.0 的兼容 shim 自 2026 年 9 月 17 日起 12 个月到期。

## 6. A2UI 与 MCP Apps：两种界面描述的取向

### 6.1 A2UI：用数据表达界面

A2UI 在 2025 年 12 月 15 日以 v0.8 公开，Apache-2.0，仓库后来从 `google/A2UI` 迁到独立组织 `a2ui-project/a2ui`。它的核心命题是“A2UI expresses UI using data, not code”：界面用数据描述，客户端维护一份可信的、预批准的组件目录，智能体只能请求渲染目录里的组件。官方对历史做法的定性是——把 HTML 或 JavaScript 塞进 iframe 沙箱，这种做法沉重、视觉割裂。

三条设计原则是安全优先、对模型友好且服务端驱动、原生渲染与可移植。渲染器覆盖 React、Angular、Lit、Flutter、SwiftUI、Jetpack Compose（Compose 尚停在 0.9.1），明确写着“不需要 WebView 或 HTML”。

A2UI 1.0（2026 年 11 月 11 日）相对 0.9 的变化不小：

- **动态绑定加 `@` 前缀**：`{"@path": ...}`、`{"@call": ...}`，组件级信封键也加 `@`（`@catalogId`、`@accessibility`、`@metadata`、`@checks`）。
- **双向函数 RPC**：`callRendererFunction` 与 `callAgentFunction` 通过 `functionCallId` 关联，执行边界由 `allowedCallers`（rendererOnly / agentOnly / rendererOrAgent）与 `requiresUserActivation` 强制。
- **移除 `theme`**：品牌样式完全交给宿主框架，带 `theme` 的 v1.0 `createSurface` 是非法载荷。
- **catalog 无回退**：解析顺序是组件级 → surface 级 → 缺失即报错。
- **无障碍成为强制项**：`@accessibility` 的 label、description、live、hidden 必须映射到 aria-*、Flutter Semantics 或移动端无障碍 API。

官方“Built with A2UI”页面列出的采用方包括 Alation AIOS、Atlassian Jira、Gemini Notebook、Google Cloud Gemini Enterprise（仍停在 0.9.1）与字节跳动 Lynx（2026 年 6 月发布渲染器，支持 0.9，正与官方合作 1.0）。

### 6.2 MCP Apps：把界面当资源

MCP Apps 走的是完全相反的方向。SEP-1865 于 2025 年 11 月 21 日创建，2026 年 1 月 28 日合入，1 月 26 日的规范版本已标记为 Stable。它的机制是：工具声明一个 `ui://` 预声明资源，MIME 类型为 `text/html;profile=mcp-app`，工具通过 `_meta.ui.resourceUri` 关联界面；宿主在**沙箱 iframe** 里渲染，界面与工具数据分离，通过复用 MCP 的 JSON-RPC 通信（`ui/initialization` 握手、`ui/tool-input`、`ui/message`、`ui/open-link`）。

安全模型是纵深防御：强制 iframe sandbox、预声明模板可审阅、JSON-RPC 全量可审计、界面发起的工具调用可要求用户批准。SEP 明确把 external URL、remote DOM 与原生 widget 推迟到未来迭代，理由是模型可见性、无法截图与审核问题。宿主名单包括 ChatGPT、Claude、VS Code、Goose、Postman、MCPJam、LibreChat、Smithery 等。

这条路线有清晰的前身：社区项目 MCP-UI（仓库建于 2025 年 5 月 13 日，现已迁到 `MCP-UI-Org/mcp-ui`）自述“开创了这个概念”，并称其模式直接影响了 MCP Apps 规范；OpenAI 的 Apps SDK（2025 年 10 月 6 日发布）则被 SEP 指出“把界面塞进 structured output 的做法其实不符合标准”，官方文档域名现已并入 Plugins 体系，并提供迁移到 MCP Apps 的工具。

### 6.3 两条路线其实在互相嵌入

A2UI 与 MCP Apps 不是纯竞争关系。A2UI 1.0 的 Web 与 Flutter 渲染器可以直接跑在 MCP Apps 里，于是 A2UI 界面能出现在 Claude、Gemini 等支持 MCP Apps 的助手中；反过来，A2UI surface 里也能嵌 MCP App 组件（`@a2ui/catalog-mcp`）。Alation 已经同时用两者在 Claude 里渲染数据 feed。Google 官方的说法是“A2UI and MCP Apps work together”。

真正的竞争发生在声明式格式这一层：A2UI（跨端原生最强）、json-render（渲染目标最广，从 React 到 React Email、Remotion、终端 Ink 乃至 SwiftUI）、OpenUI Lang（token 效率与流式解析）。

## 7. 行业共识与三大分歧

### 7.1 七条共识

1. **协议分层**：MCP 管工具、A2A 管智能体之间、AG-UI 管智能体到用户，generative UI spec 管界面描述。这套分工在 AG-UI README、A2A 文档、A2UI 发布博客、Oracle 与 CopilotKit 的联合公告里反复出现。
2. **不让模型代码直接进宿主进程**。表述有强弱之分：A2UI 直接禁止可执行代码；MCP Apps 允许 HTML 但强制沙箱；CopilotKit 把开放式列为可选路线。共识的准确版本是“模型产物不能绕过宿主的信任边界”。
3. **流式优先**。AG-UI 整协议就是一条事件流；A2UI 用扁平组件表加 ID 引用以便增量生成；OpenUI Lang 把流式写进语言规范；json-render 用 JSONL patch。
4. **结构与数据分离、状态双向同步**。A2UI 把 UI 结构与数据模型分开并用 JSON Pointer 绑定；AG-UI 用快照加 JSON Patch 增量同步状态；OpenUI Lang 把状态变量与语句分开。
5. **提示词由 schema 反推**。组件目录是唯一真相源，提示词是它的函数。OpenUI 把它写成规范条款，A2UI 与 json-render 的 catalog 思路同源。
6. **跨端原生渲染是卖点，落地比宣传慢**。A2UI 有 SwiftUI 与 Compose 渲染器但 Compose 仍在 0.9.1，Gemini Enterprise 与 Lynx 也停在 0.9；OpenUI 有 `swift-lang` 与 `Package.swift`，但 README 的对比表只写了“Web, mobile, email”；鸿蒙侧目前找不到任何官方渲染器。
7. **开源但治理集中**。A2A 与 MCP 进了基金会，AG-UI、A2UI、OpenUI、json-render 分别由 CopilotKit、Google、Thesys、Vercel 主导。协议中立化程度，直接影响企业把它写进长期技术选型的意愿。

### 7.2 三大分歧

**声明式还是开放式。** A2UI 与 OpenUI 认为界面必须落在受控目录上，安全与品牌一致性由此而来；MCP Apps 认为目录永远覆盖不全，HTML 加沙箱是更通用的答案。Thesys 在自己的报告里也承认声明式路线的共同局限：目录覆盖不到的布局就做不出来；它对 MCP Apps 的批评则是“把界面放错了层级”——第三方界面在宿主里看起来像外人，因为规范没有要求宿主支持渲染共享目录。目前的折中是目录里嵌沙箱组件。

**JSON 还是专用 DSL。** A2UI 与 json-render 用 JSON，理由是 schema 工具链成熟、跨语言实现容易、校验工具现成；OpenUI 认为 JSON 的键重复与解析延迟不可接受，专门设计了一门语言。Thesys 还专门写过《Why Generating Code for Generative UI is a bad idea》。这个分歧目前没有客观裁决，因为缺一个关键实验：让同一个模型分别直接生成各格式，测正确率、修复轮次与端到端延迟。

**传输要不要真双向。** AG-UI 的规范级双向是“输入加事件流”，交互靠新开 run；AWS 在 AgentCore 里宣称支持 WebSocket 双向；A2UI 的传输契约把“双向通道”列为可选。语音、实时协作这类场景会持续推动这条线。

## 8. 反方意见与未决问题

生成式 UI 的批评意见不多，但都指向真问题。

**可用性。** Nielsen Norman Group 在 2024 年 3 月就指出：不断变化的界面会带来可用性问题，用户每次都可能看到不同的界面，反复学习会让人沮丧；设计师的角色会从“设计界面”变成“设计参数与约束”。Google Research 在 2025 年 11 月的研究里也承认：只有在**忽略生成速度**时，人类评估者才明显偏好生成的界面；专家设计的站点仍然最受欢迎；当前实现有时需要一分钟以上，偶尔还会出错。Evan Meagher 在 2026 年 6 月的《Generative UI doesn't make sense for startups》里给出了更尖锐的版本：如果还不知道用户要什么，生成式界面很可能把错误的东西编码进去；如果每个用户拿到的界面都不同，就很难积累关于如何服务用户的直觉。

**多轮质量。** EvoGenUI-Bench（arXiv:2608.29387，EMNLP 2026）用 150 个五轮任务测多轮生成式界面助手：最强模型的单轮通过率 74.9%，但五轮 episode 完成率只有 37.3%，工具接地任务的相邻通过保留率掉到 52.4%。Design Theater（arXiv:2607.22928）测了 5 个生成式 UI 工具的 120 个界面：平均超过 25% 的设计理由没有在界面中实现，功能性需求失败率 34%，工具只能识别 prompt 中约一半的 UX 原则。这些数字说明难点不在“生成一次”，而在“多轮演进中保持行为一致”。Hacker News 上有实践者给出同向的观察：演示应用没问题，复杂应用的状态管理问题会被放大。

**成本与延迟。** token 开销在上一节已经量化。开放式路线更贵：整页 HTML 通常比等价声明式 spec 贵数倍（Thesys 给的区间是 5–10 倍，属厂商数据）。A2UI 官方承认延迟问题，方向是用可替换的 inference format 与“system one”决策模型替代逐 token 生成组件树，宣称布局决策可快数十倍——这是合作方说法，没有独立复现。

**可测试性与可观测性。** 这是最明显的空白。A2UI 的 eval 框架基于 Inspect AI，分 schema 校验、确定性断言、LLM 评判三阶段，但目前只覆盖项目自带数据集，“评估你自己的智能体与目录”仍在路线图上。A2UI 路线图里的 Monitor 阶段基本空白，“该收集哪些日志”还是待办项。AG-UI 规范里没有任何 OpenTelemetry 集成。OpenTelemetry 的 GenAI 语义约定已从主仓库迁到独立仓库，其中找不到针对界面渲染事件的条目。CopilotKit 与 Thesys 各自推出了 Inspector 与 Observability 产品，属于厂商方案。

**安全。** MCP Apps 官方承认托管来自不可信服务器的交互内容需要仔细的安全设计；第三方批评指出 MCP Apps 把用户数据放进模型上下文是设计意图而非缺陷，需要宿主侧更细的同意粒度。移动端 iframe 的滚动与手势问题也有专门讨论。Thesys 在 2026 年 5 月自曝过一次安全事件，写成了公开复盘。另有实践报告称智能体写不出合格的 MCP App，问题出在技能而非模型。

**厂商宣传需要打折。** OpenUI 官网对比表里的 token 倍数与延迟、A2UI 与 OpenGenUI 两列的基线、Thesys 官网的“3x faster renders / 83% 用户偏好 / 10x 构建速度 / GDPR·SOC2·ISO27001”、OUI-1 的“世界首个生成式 UI 模型”，在仓库与文档里都找不到方法学或第三方来源。引用时可以引用，结论要自己下。

## 9. 未来方向

**标准走向互操作而非合并。** 到 2026 年 12 月，没有看到任何规范层面的合并计划，看到的是互操作：A2UI 渲染器跑进 MCP Apps、AG-UI 中间件承载 A2UI 与 MCP Apps、Oracle 的 Agent Spec 同时对接 AG-UI 与 A2UI。真正的竞争集中在声明式格式层。

**专用模型与决策模型。** 生成界面这件事正在从“通用大模型顺手写”转向“专门训练”。Thesys 在 2026 年 9 月发布 OUI-1，自称基于 DiffusionGemma 微调的生成式 UI 模型；A2UI 路线图里的 system one 决策模型与 json-render 引入的 Jev 都是同一思路——用一个更小更快的模型决定布局，再由大模型填内容。这条线的关键指标不是榜单，而是端到端首帧时间与修复轮次。

**端侧原生。** SwiftUI、Jetpack Compose、Flutter、React Native、字节 Lynx 都已有渲染器或适配；CopilotKit 的 React Native SDK 明确渲染到原生组件而非 WebView。鸿蒙侧仍是空白。

**评测与可观测性。** 学术界已经给出多轮评测基准（EvoGenUI-Bench）与设计一致性评测（Design Theater），工程界还缺统一的界面事件语义约定与可回放轨迹标准。谁先把“生成式界面的 trace”定义清楚，谁就掌握了下一阶段的调试工具链。

**治理中立化的压力。** A2A 与 MCP 已经进基金会，AG-UI、A2UI、OpenUI、json-render 还在厂商手里。企业选型时，治理结构会逐渐和功能一样重要。

## 10. 选型建议

按“谁拥有界面、谁执行代码”来决策，比按 token 数字更可靠：

- **界面要出现在别人的宿主里**（ChatGPT、Claude、VS Code、Goose）：走 MCP Apps。目录再全也覆盖不了所有宿主，HTML 加沙箱是唯一被广泛支持的答案。
- **自有前端、已有智能体框架、界面结构基本固定**：AG-UI 传输加 tool call 组件映射。这是最省事、最好测的组合，也是目前绝大多数生产系统的选择。
- **需要模型决定布局，且要求跨端原生渲染**：声明式 spec 加组件目录。A2UI 的跨端与规范成熟度最好，json-render 的渲染目标最广，OpenUI Lang 的 token 与流式解析最省。
- **一次性、创意性、没有设计系统与无障碍要求**：开放式 HTML。接受它的高成本与隔离代价。

无论选哪条路线，下面几项值得写进落地清单：

1. 组件目录是唯一真相源，提示词由 schema 生成，不要手写组件说明。
2. 出错只丢最小单位，其余照常渲染；错误信息要能贴回对话让模型自修。
3. 流式不等完整：每一帧都要是合法界面，不显示占位空洞。
4. 状态用快照加增量同步，明确冲突解决策略，不要把敏感数据放进共享状态。
5. 自建评测集：至少覆盖多轮修改、工具接地失败、非法组件名、参数类型错误四类。
6. 遥测默认关闭，确认许可证与治理结构能过公司合规。

生成式界面真正的门槛不在“让模型吐出界面”，而在“让模型吐出的界面在生产环境里可控、可测、可回滚”。2026 年的协议分层把前半段解决得差不多了，后半段还等着行业给出答案。

## 11. 参考资料

### 协议与规范

1. AG-UI 官方文档与 1.0 规范 — <https://docs.ag-ui.com/> · <https://docs.ag-ui.com/spec/1.0>
2. AG-UI 仓库（README、CODEOWNERS、DEPRECATIONS） — <https://github.com/ag-ui-protocol/ag-ui>
3. CopilotKit: *Introducing AG-UI 1.0: a stable spec for connecting any agent to any application*（2026.09.30）— <https://www.copilotkit.ai/blog/ag-ui-1.0>
4. A2UI 规范 v1.0 — <https://a2ui.org/specification/v1.0-a2ui/> · 仓库 <https://github.com/a2ui-project/a2ui>
5. Google Developers Blog: *Introducing A2UI: An open project for agent-driven interfaces*（2025.12.15）— <https://developers.googleblog.com/introducing-a2ui-an-open-project-for-agent-driven-interfaces/>
6. Google Developers Blog: *A2UI 1.0: Build delightful, fast, reliable, agentic experiences*（2026.11）— <https://developers.googleblog.com/a2ui-10-build-delightful-fast-reliable-agentic-experiences/>
7. A2UI 采用方页面 — <https://a2ui.org/built-with-a2ui/>
8. MCP Apps 官方博客（2026.01.26）— <https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/> · SEP-1865 提案（2025.11.21）— <https://blog.modelcontextprotocol.io/posts/2025-11-21-mcp-apps/>
9. MCP-UI 仓库 — <https://github.com/MCP-UI-Org/mcp-ui>
10. A2A 协议与 MCP 的关系 — <https://a2a-protocol.org/latest/topics/a2a-and-mcp/> · A2A 加入 Agentic AI Foundation（2026.08.27）— <https://a2a-protocol.org/latest/blog/2026/08/27/a-new-chapter-for-a2a-joining-the-agentic-ai-foundation/>

### 框架与实现

11. OpenUI 仓库与规范 — <https://github.com/thesysdev/openui> · `spec/language.md` · `spec/prompt.md` · `benchmarks/README.md` · `ADOPTERS.md`
12. OpenUI 文档：OpenUI Lang、对比页、基准页 — <https://www.openui.com/docs/openui-lang> · <https://www.openui.com/docs/openui-lang/comparison> · <https://www.openui.com/docs/openui-lang/benchmarks>
13. Thesys: *The State of Generative UI in 2026: Transports, Formats, and Tradeoffs*（2026.06.10，厂商出品）— <https://www.openui.com/blog/state-of-generative-ui-report>
14. Vercel: *Introducing AI SDK 3.0 with Generative UI support*（2024.03.01）— <https://vercel.com/blog/ai-sdk-3-generative-ui>
15. Vercel AI SDK RSC 文档（标注 experimental）— <https://ai-sdk.dev/docs/ai-sdk-rsc/overview> · AI SDK UI — <https://ai-sdk.dev/docs/ai-sdk-ui/overview>
16. json-render 仓库与官网 — <https://github.com/vercel-labs/json-render> · <https://json-render.dev>
17. CopilotKit 仓库与 Generative UI 三分法（2026.04.23）— <https://github.com/CopilotKit/CopilotKit> · <https://www.copilotkit.ai/blog/generative-ui-explained-how-agents-now-ship-their-own-interfaces>
18. Microsoft Learn: *AG-UI Integration with Agent Framework* — <https://learn.microsoft.com/en-us/agent-framework/integrations/by-component/ui/ag-ui/>
19. AWS: *Amazon Bedrock AgentCore Runtime supports AG-UI*（2026.03.13）— <https://aws.amazon.com/about-aws/whats-new/2026/03/amazon-bedrock-agentcore-runtime-ag-ui-protocol/>
20. Oracle Agent Spec × AG-UI × A2UI 集成（2026.03.12）— <https://www.copilotkit.ai/blog/reusable-agents-meet-generative-uis>

### 研究与批评

21. Google Research: *Generative UI: A rich, custom, visual interactive user experience for any prompt*（2025.11.18）— <https://research.google/blog/generative-ui-a-rich-custom-visual-interactive-user-experience-for-any-prompt/>
22. Nielsen Norman Group: *Generative UI and Outcome-Oriented Design*（2024.03.22）— <https://www.nngroup.com/articles/generative-ui/>
23. Evan Meagher: *Generative UI doesn't make sense for startups*（2026.06.29）— <https://evnm.substack.com/p/generative-ui-doesnt-make-sense-for>
24. *EvoGenUI-Bench: Evaluating LLMs as Multi-Turn Generative UI Assistants*（arXiv:2608.29387，EMNLP 2026）— <https://arxiv.org/abs/2608.29387>
25. *Design Theater: Evaluating the Gap Between User-Facing Design Reasoning and Implementation in Generative UI Tools*（arXiv:2607.22928）— <https://arxiv.org/abs/2607.22928>
26. *LEGOUI: Designing with UI-DSL Bricks to Balance Transparency and Controllability*（arXiv:2608.04293）— <https://arxiv.org/abs/2608.04293>
27. *Design2Code: Benchmarking Multimodal Code Generation for Automated Front-End Engineering*（arXiv:2403.03163，NAACL 2025）— <https://arxiv.org/abs/2403.03163>
28. Thesys: *May 2026 Security Incident* — <https://www.thesys.dev/blogs/may-2026-security-incident>
29. OpenTelemetry GenAI 语义约定（已迁出主仓库）— <https://github.com/open-telemetry/semantic-conventions-genai>
30. Hacker News: AG-UI Show HN（2025.05.13）— <https://news.ycombinator.com/item?id=43974484>

### 数据说明

文中 GitHub 星标数为 2026 年 12 月 7 日快照（AG-UI 22,699 · OpenUI 19,463 · json-render 19,981 · A2UI 约 19,400 · CopilotKit 39,160 · MCP-UI 5,290）；token 基准数据取自 OpenUI 仓库 `benchmarks/` 目录，四种格式由同一份 OpenUI Lang 输出的语法树投影得到，延迟为 token 数除以 60 tok/s 的算术估算。凡标注“厂商说法”的数字均未找到独立复现来源。
