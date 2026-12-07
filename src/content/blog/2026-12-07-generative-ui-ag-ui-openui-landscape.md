---
title: "从零看懂 Generative UI 与 AG-UI：结合 OpenUI 讲透历史、技术方案、实战代码与行业共识"
description: "不再被 AG-UI、A2UI、OpenUI、MCP Apps、json-render 这些相似缩写绕晕。从一个具体业务场景出发，先看懂 Generative UI 到底长什么样，再理清三年演进脉络与四大主流路线，最后给出 OpenUI 与 AG-UI 的真实成品代码示例、接入步骤、行业共识与选型指南。"
date: "2026-12-07"
tags: ["Generative UI", "AG-UI", "A2UI", "OpenUI", "MCP Apps", "AI Agent"]
draft: false
featured: true
readingTime: 28
---

如果最近在 GitHub 上关注 AI 应用开发，很容易被一连串长得很像的名字绕晕：**Generative UI**、**AG-UI**、**A2UI**、**OpenUI**、**MCP Apps**、**json-render**。搜一圈文章下来，有人拿 OpenUI 和 A2UI 比谁更快，有人说 AG-UI 是新一代前端协议，越看越像一团浆糊。

其实这件事本身并不复杂，只是很多人一上来就讲协议规范，忘了先说明白**用户屏幕上到底发生了什么变化**。下面不兜圈子，先用一个最常见的业务需求看清它解决什么问题，再把这几个项目放到各自的位置上，接着给出可以直接照着跑的 OpenUI 与 AG-UI 成品代码，最后聊清楚行业已经达成什么共识、还有哪些没解决的坑。

## 目录

1. 一分钟看懂：Generative UI 到底是什么？
2. 别被名字绕晕：用“寄快递”分清 AG-UI、OpenUI、A2UI 与 MCP Apps
3. 三年演进史：为什么行业从“让 AI 写代码”转向“协议分层”？
4. 四大主流技术方案：画同一张营收卡片，四家怎么做？
5. OpenUI 实战：成品示例与完整使用方法（从 5 分钟体验到自定义业务组件）
6. AG-UI 实战：30 行代码看懂后端 Agent 如何对接任意前端（含与 OpenUI 联手）
7. 行业共识、还没啃下来的硬骨头，以及未来方向
8. 怎么选？一张直接能落地的决策表与避坑清单
9. 参考资料

---

## 1. 一分钟看懂：Generative UI 到底是什么？

假设你在公司的内部 AI 助手里问了一句话：

> **“帮我查一下过去 6 个月的营收，画个柱状图，再加个按地区筛选的下拉框。”**

放在传统的 Chatbot 里，模型查完数据库后，只能给你吐一段冰冷的 Markdown 文本和静态表格。你想切换地区看看华东区的数据？点不了，只能重新打一行字：“再帮我查一下华东区的”，再等模型重新生成一遍。

**Generative UI（生成式界面）做的事情很简单：把 AI 的回复从“纯文字”升级成“可交互的真实界面”。** 同一句提问发过去，AI 不再吐文字表格，而是直接在聊天窗口里“长出”一张带 KPI 指标、柱状图、地区筛选下拉框和导出按钮的真实前端组件。用户点下拉框就能直接过滤，不用再跟模型来回打字。

![同一句提问下，传统 Chat 的纯文本回复与 Generative UI 的真实可交互成品界面对照](/images/generative-ui-landscape/01-before-after-demo.png)

这里要先撇清一个最常见的误解：

- **AI Coding（如 Cursor、v0 写网页）**：是让 AI 在**开发期**帮你写前端代码，最后由程序员审核、提交、上线。
- **Generative UI**：是在**运行期**，终端用户每发一次提问，AI 就根据当下的意图和数据，实时组装出一块界面直接渲染给用户点。

因为是运行期直接面向真实用户，所以立刻会冒出三个工程难题：
1. **安全**：模型胡说八道吐出一段恶意 JavaScript 怎么办？
2. **速度**：让模型从头写一整页 HTML/CSS，几千个 token 吐完用户早关网页了；能不能边吐边画？
3. **风格统一**：怎么保证 AI 拼出来的按钮、图表长得跟公司原本的产品一模一样，而不是五颜六色的拼装货？

过去三年里诞生出来的 OpenUI、AG-UI、A2UI、MCP Apps、json-render，全都是为了解决这三个难题，只不过它们各自站在流水线的不同环节。

---

## 2. 别被名字绕晕：用“寄快递”分清 AG-UI、OpenUI、A2UI 与 MCP Apps

把后端 Agent 给前端画界面的全过程，想象成一次**寄快递**，所有撞车名词 30 秒就能分得清清楚楚：

![用寄快递类比一次分清后端 Agent、AG-UI 传输协议、四大界面描述格式与前端渲染器的位置关系](/images/generative-ui-landscape/02-express-delivery-layers.png)

1. **后端 Agent（发货仓库）**：比如用 LangGraph、CrewAI、Google ADK 或 Mastra 写的智能体，负责思考、调工具查数，决定这次回复文字还是回复界面。
   - 它向外查数据库或调接口，走的是 **MCP**（Agent ↔ 工具）；
   - 它把任务转包给另一个智能体，走的是 **A2A**（Agent ↔ Agent）。
2. **AG-UI（快递管道）**：它是一个**前后端通信协议**（Agent ↔ User），而不是界面格式。不管是流式文字、工具调用进度、前后端共享状态，还是中途暂停等人类点“批准”，统统封装成标准的 HTTP SSE 事件流送到前端。**AG-UI 不管你箱子里装的是纯文本还是界面，它只管怎么送。**
3. **界面描述格式（包裹里的内容）**：真正彼此竞争的是这一层——怎么把“我要画一个带筛选的柱状图”写下来传给前端？目前主要有四个代表：
   - **OpenUI Lang**（[thesysdev/openui](https://github.com/thesysdev/openui)）：专门发明了一门极紧凑的 UI 语言，省掉大量 JSON 冗余符号；
   - **Google A2UI**（[a2ui-project/a2ui](https://github.com/a2ui-project/a2ui)）：声明式 JSON 协议，主打同一份描述能直接渲染成 Web、Flutter、iOS SwiftUI、Android 原生界面；
   - **Vercel json-render**（[vercel-labs/json-render](https://github.com/vercel-labs/json-render)）：JSON Spec + 流式增量补丁，渲染目标最广（Web、RN、Email、PDF、终端、甚至 3D）；
   - **MCP Apps**（SEP-1865）：不造声明式描述，直接把一个预声明的 HTML 页面当成 MCP 资源塞进沙箱 iframe 里跑。
4. **前端渲染器（收件人拆箱摆出来）**：前端拿到包裹后，只有两种画法——要么对照提前注册好的**受控组件目录（Catalog）**映射成真实的 React / Vue / SwiftUI 组件，要么丢进**沙箱 iframe** 里隔离执行 HTML。

所以，以后再看到“AG-UI 和 OpenUI 谁更好？”这种问题，心里就有数了：**它们不是竞品，而是上下层搭档**。你完全可以后端用 LangGraph，管道走 AG-UI，包裹里装 OpenUI Lang 或 A2UI，前端用 React 拆箱渲染。之所以大家容易混，是因为 OpenUI 除了造语言，还顺手把组件库、聊天外壳和 AG-UI 适配器全打包进了一个仓库，看起来像全家桶。

---

## 3. 三年演进史：为什么行业从“让 AI 写代码”转向“协议分层”？

搞懂历史不需要背几十个日期，只要看明白行业踩过什么坑、怎么一步步拐弯的：

### 第一阶段（2023–2024）：让模型直接写代码，炫酷但难进生产

2023 年 10 月，Vercel 发布 [v0](https://vercel.com/blog/announcing-v0-generative-ui)，第一次把 “Generative UI” 这个词推向大众视野。紧接着 2024 年 3 月，Vercel 在 [AI SDK 3.0](https://vercel.com/blog/ai-sdk-3-generative-ui) 里推出基于 React Server Components（RSC）的生成式 UI：模型在服务端直接吐出 React 组件树，流式推送到浏览器。同年 6 月 Anthropic 推出 [Claude Artifacts](https://www.anthropic.com/news/claude-3-5-sonnet)，10 月 OpenAI 推出 [Canvas](https://openai.com/index/introducing-canvas/)，让普通用户第一次体验到“右边直接长出一个可点的小网页”。

但团队真想把这套思路搬进自己公司的核心业务时，很快碰了一鼻子灰：
- **安全不敢放开**：直接执行模型生成的 HTML/JS，一旦触发 Prompt Injection 就是现成的 XSS 漏洞；
- **样式管不住**：模型每次生成的圆角、配色、间距全凭心情，根本不遵守公司设计系统；
- **服务端 RSC 路线耦合太重**：界面生成、状态管理、渲染全绑在服务端，测试回放极其痛苦。以至于后来 Vercel 官方自己把 [AI SDK RSC](https://ai-sdk.dev/docs/ai-sdk-rsc/overview) 标成了 `experimental`，在文档顶部明确建议“生产环境改用 AI SDK UI”，并另起炉灶做了 `json-render`。

### 第二阶段（2025）：安全觉醒与协议拆层

2025 年，大家痛定思痛，干了两件关键的事：

第一件是**把“传输”独立出来**。2025 年 4 月 Google 发布 A2A（6 月捐给 Linux 基金会），5 月 CopilotKit 发布 [AG-UI](https://github.com/ag-ui-protocol/ag-ui)。以前每换一个后端 Agent 框架，前端解析流式输出的代码就得重写一遍；有了 AG-UI 之后，前后端终于有了一套通用的事件流合同。

第二件是**把“代码”换成“受约束的数据”或“强隔离沙箱”**。2025 年 10 月 OpenAI 发布 Apps SDK，11 月社区与 Anthropic/OpenAI 联合起草 [MCP Apps（SEP-1865）](https://blog.modelcontextprotocol.io/posts/2025-11-21-mcp-apps/)，定调“在第三方宿主里就老老实实用预声明 HTML + 沙箱 iframe”；12 月 Google 公开 [A2UI](https://developers.googleblog.com/introducing-a2ui-an-open-project-for-agent-driven-interfaces/)，旗帜鲜明地喊出“**用数据表达界面，而不是用代码**”，要求客户端只渲染白名单里的原生组件。同年 4 月，Thesys 推出商业产品 C1，开始验证面向生成式界面的紧凑格式。

### 第三阶段（2026）：1.0 冻结与跨方案互操作

到了 2026 年，大家不再忙着造新名词，而是纷纷冻结 1.0 稳定版并打通彼此：
- **2026 年 1 月**：[MCP Apps](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/) 正式成为 MCP 首个官方扩展；Vercel Labs 创建 [json-render](https://github.com/vercel-labs/json-render) 仓库；
- **2026 年 3 月**：Thesys 正式开源 [OpenUI](https://github.com/thesysdev/openui) 与 OpenUI Lang；A2A 发布 1.0；
- **2026 年 9 月**：[AG-UI 1.0](https://www.copilotkit.ai/blog/ag-ui-1.0) 冻结规范，提供 31 个标准事件与 JSON Schema；
- **2026 年 11 月**：[A2UI 1.0](https://developers.googleblog.com/a2ui-10-build-delightful-fast-reliable-agentic-experiences/) 发布，覆盖 React、Angular、Lit、Flutter、SwiftUI 与 Jetpack Compose（0.9.1）。

回头看这三年，主线非常清晰：**从“让模型自由写代码”，收敛到“传输标准化 + 界面数据受控化”**。

---

## 4. 四大主流技术方案：画同一张营收卡片，四家怎么做？

同样是把文章开头那张“月度营收柱状图”画到屏幕上，今天工程界实际在用的方案一共四条路。看一眼各自的真实载荷，差异立现：

![画同一张营收卡片时，工具调用、声明式 JSON、专用紧凑 UI 语言、预声明 HTML 四条路线的载荷对比与优缺点](/images/generative-ui-landscape/03-same-ui-four-ways.png)

### 路线 1：工具调用映射组件（Tool-Based）

- **代表**：Vercel AI SDK UI（`useChat` + `message.parts`）、assistant-ui、CopilotKit 受控模式。
- **怎么干活**：你在前端提前写好 `<RevenueChart months={...} values={...} />`，后端给模型注册一个工具 `showRevenueChart`。模型只要吐出一次工具调用的 JSON 参数，前端判断 `toolName === "showRevenueChart"` 就把组件挂载出来。
- **工程评价**：**目前线上落地最多、最稳、最好写单测的方案**。唯一缺点是“卡片长什么样必须提前写死”——如果用户突然说“在柱状图旁边加两个 KPI 卡片和一个筛选框”，而你没提前写过这个组合组件，模型就无能为力。

### 路线 2：声明式 JSON + 组件目录（Catalog + JSON）

- **代表**：[Google A2UI](https://github.com/a2ui-project/a2ui)、[Vercel json-render](https://github.com/vercel-labs/json-render)。
- **怎么干活**：前端注册一份组件白名单（Catalog），比如 `Card`、`Header`、`BarChart`、`Button`，并声明每个组件接受什么字段。模型输出一份扁平的 JSON 组件树（以 `json-render` 为例）：

```json
{
  "root": "card-1",
  "elements": {
    "card-1": {
      "type": "Card",
      "props": { "title": "Monthly Revenue" },
      "children": ["chart-1"]
    },
    "chart-1": {
      "type": "BarChart",
      "props": { "labels": ["Jan", "Feb"], "values": [12000, 15000] },
      "children": []
    }
  }
}
```

- **工程评价**：模型获得了“自由拼装页面”的能力，同时只能用你批准过的组件，没有任意代码执行风险。A2UI 的强项是**跨端原生**（同一份 JSON 可以在 Flutter、SwiftUI、React 里直接渲染成真原生控件，不套 WebView），`json-render` 的强项是**渲染目标极广**（从 React/Vue/Svelte 到 React Native、PDF、Email、Slack 卡片、甚至 SwiftUI）。
- **痛点**：JSON 为了结构严谨，每个节点都要重复写 `"type"`、`"props"`、`"children"` 和引号花括号。页面稍微复杂一点，token 消耗和首帧等待时间就会飙升。

### 路线 3：专用紧凑 UI 语言 + 组件目录（OpenUI Lang）

- **代表**：[Thesys OpenUI](https://github.com/thesysdev/openui)。
- **怎么干活**：思路和路线 2 一样——也是受控组件目录、也是不让模型写任意代码——但它认为 JSON 对大模型太啰嗦，干脆造了一门**面向流式渲染的极简语言**（OpenUI Lang），用位置参数代替重复键名，一行一个赋值语句。
- **工程评价**：相同界面能砍掉大约一半 token，而且行导向语法天然适合“到一行画一行”。代价是引入了一门新 DSL，前端和提示词工具链绑定在 OpenUI 体系内。下一节我们直接跑它的完整代码。

### 路线 4：预声明 HTML + 沙箱 iframe（MCP Apps）

- **代表**：[MCP Apps（SEP-1865）](https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/)、MCP-UI（[MCP-UI-Org/mcp-ui](https://github.com/MCP-UI-Org/mcp-ui)）、OpenAI Apps SDK（文档现已并入 Plugins 体系）。
- **怎么干活**：MCP Server 提前声明一个 `ui://` 开头的 HTML 资源（MIME 为 `text/html;profile=mcp-app`），工具元数据里通过 `_meta.ui.resourceUri` 指向它。模型调完工具后，宿主（ChatGPT、Claude、VS Code、Goose 等）拉取这个 HTML 丢进**沙箱 iframe** 渲染，再用 MCP JSON-RPC 把工具数据传给 iframe 里的页面。
- **工程评价**：如果你的目标是“让我的交互界面跑进别人家的 AI 客户端（比如 Claude 或 ChatGPT）”，这是目前唯一现实的通用解。缺点也明显：iframe 样式跟宿主应用割裂、移动端嵌套滚动体验差；而如果是让模型现场从零吐整页 HTML（如 Google Research 的动态视图或早期 Artifacts），token 消耗比声明式方案贵好几倍。

| 维度 | 路线 1：Tool Call 映射 | 路线 2：JSON + 目录 | 路线 3：专用 UI 语言 | 路线 4：HTML + 沙箱 |
| --- | --- | --- | --- | --- |
| **代表项目** | AI SDK UI / CopilotKit | A2UI / json-render | OpenUI (OpenUI Lang) | MCP Apps / Apps SDK |
| **模型输出** | 工具名 + JSON 参数 | JSON 组件树 / Patch | 紧凑行导向 DSL | `ui://` HTML 资源或整页 HTML |
| **布局自由度** | 低（结构写死） | 中高（白名单内自由拼） | 中高（白名单内自由拼） | 极高（任意网页） |
| **安全方式** | 组件白名单 + 参数校验 | 目录白名单，无代码执行 | 目录白名单 + Zod 校验 | iframe sandbox + 预声明审阅 |
| **Token 成本** | 最低 | 较高 | 中（约比 JSON 省一半） | 最高（若现场生成 HTML） |
| **典型场景** | 固定业务卡片、表单 | 跨端原生应用、企业级 UI | 自有 Web 看板、动态表单 | 分发到 ChatGPT / Claude / IDE |

---

## 5. OpenUI 实战：成品示例与完整使用方法

纸上谈兵到此为止。这一节直接结合 [thesysdev/openui](https://github.com/thesysdev/openui) 的真实 API，看清楚：**OpenUI 的成品界面是怎么写出来的、怎么 5 分钟跑通、怎么接进你自己的 React 项目**。

![OpenUI 完整工作流：从 Zod 定义白名单、自动生成提示词、LLM 流式吐出到前端逐帧长出界面](/images/generative-ui-landscape/04-openui-end-to-end-flow.png)

### 5.1 先看两段真实的 OpenUI Lang 成品代码

在 OpenUI 里，模型输出的不是 JSON，也不是 JSX，而是下面这种一眼就能读懂的语句。

**成品示例 A：月度营收仪表盘**（出自官方 `spec/overview.md`）

```openui-lang
root = Card([header, chart])
header = Header("Monthly Revenue", "Last 6 months")
chart = BarChart(labels, [series])
labels = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"]
series = Series("Revenue", [12000, 15000, 14000, 18000, 21000, 25000])
```

语法规则简单到不需要专门学：
- **首字母大写**是组件（`Card`、`Header`、`BarChart`）；
- **小写**是对另一条语句的引用（`header`、`labels`）；
- **位置参数**直接对应组件定义的字段顺序，省掉所有 `"title":`、`"children":` 键名；
- **允许先写布局、后写数据**：第一行 `root = Card([header, chart])` 可以直接引用还没生成的 `header` 和 `chart`。流式传输时，还没到达的引用会被暂时跳过，不会报错，也不会出现破图。

**成品示例 B：带交互状态、表单校验与数据过滤的工单面板**（出自官方 `spec/language.md`）

```openui-lang
// 1. $ 开头定义响应式状态变量，可与输入框双向绑定
$query = ""
search = Input("search", "搜索工单关键词", "text", null, $query)

// 2. @ 开头调用内置函数，在前端实时过滤、排序并遍历渲染
urgent = @Filter(tickets.rows, "priority", "==", "high")
newest = @Sort(urgent, "createdAt", "desc")
rows = @Each(newest, "t", Row(t.title, Tag(t.priority)))

// 3. 带校验规则的交互表单
contactForm = Form("contact", Buttons([submitBtn]), [nameField, emailField])
nameField = FormControl("姓名", Input("name", "请输入姓名", "text", { required: true }))
emailField = FormControl("邮箱", Input("email", "your@email.com", "email", { required: true, email: true }))
submitBtn = Button("提交")
```

可以看到，OpenUI Lang 不只是画静态卡片，它把**响应式状态（`$var`）**、**数据过滤迭代（`@Filter` / `@Sort` / `@Each`）**、**表单校验**和**工具查询（`Query()` / `Mutation()`）**全做成了一等公民。

### 5.2 用法一：一条命令，5 分钟跑起官方完整成品 Demo

想先亲眼看效果，直接用 CLI 拉一个自带聊天界面、流式渲染和内置组件库的 Next.js 工程：

```bash
npx @openuidev/cli@latest create --name genui-chat-app
cd genui-chat-app
npm run dev
```

打开 `http://localhost:3000`，输入“帮我做一个三个 SaaS 套餐的价格对比卡片”或“画一个过去半年营收的柱状图和表格”，就能直接看到组件一块一块流式长出来。

### 5.3 用法二：用内置组件库，15 行代码在 React 里搭出完整聊天界面

如果你不想自己写图表、表格、表单组件，`@openuidev/react-ui` 已经内置了两套现成组件库（`openuiLibrary` 全量库、`openuiChatLibrary` 对话优化库）和一个完整的聊天外壳 `AgentInterface`：

```bash
npm install @openuidev/react-ui @openuidev/react-lang @openuidev/react-headless
```

```tsx
import { AgentInterface, fetchLLM, openAIAdapter, openAIMessageFormat } from "@openuidev/react-ui";
import { openuiChatLibrary } from "@openuidev/react-ui/genui-lib";
import "@openuidev/react-ui/styles/index.css";

// 对接你的后端 /api/chat（兼容标准 OpenAI 流式响应）
const llm = fetchLLM({
  url: "/api/chat",
  streamAdapter: openAIAdapter(),
  messageFormat: openAIMessageFormat,
});

export function App() {
  return (
    <AgentInterface
      llm={llm}
      componentLibrary={openuiChatLibrary}
      agentName="数据分析助手"
      theme={{ mode: "light" }}
    />
  );
}
```

后端只需用内置库自动生成系统提示词，照常调大模型流式返回即可：

```ts
import { openuiLibrary, openuiPromptOptions } from "@openuidev/react-ui";

// 把这份 systemPrompt 传给 OpenAI / Claude / DeepSeek 等任意模型
const systemPrompt = openuiLibrary.prompt(openuiPromptOptions);
```

### 5.4 用法三：接入你自己公司的业务组件（完整 4 步）

真实业务里，你肯定希望 AI 渲染的是**你自己产品里的组件**（比如公司设计系统的 `<MetricCard />`、`<OrderDetail />`）。使用 `@openuidev/react-lang`（要求 React 19+ 与 Zod 4）只需 4 步：

**第 1 步：安装依赖**

```bash
npm install @openuidev/react-lang zod
```

**第 2 步：用 Zod 定义白名单组件并打包成 Library**（`src/genui/library.tsx`）

注意一个关键细节：**Zod 对象里字段的书写顺序，就是 OpenUI Lang 的位置参数顺序**。下面定义一个营收指标卡和一个容器卡片：

```tsx
import { defineComponent, createLibrary, useRenderNode } from "@openuidev/react-lang";
import { z } from "zod/v4";

// 1) 定义单个指标卡组件
const MetricCard = defineComponent({
  name: "MetricCard",
  description: "展示单个核心业务指标，包含标题、数值和环比变化",
  props: z.object({
    title: z.string().describe("指标名称，如：6 月总营收"),
    value: z.string().describe("格式化后的数值，如：105,000"),
    delta: z.string().optional().describe("环比变化，如：+19.0%"),
  }),
  component: ({ props }) => (
    <div className="rounded-lg border p-4 bg-white shadow-sm">
      <div className="text-sm text-gray-500">{props.title}</div>
      <div className="text-2xl font-bold mt-1">{props.value}</div>
      {props.delta && <div className="text-xs text-green-600 mt-1">{props.delta}</div>}
    </div>
  ),
});

// 2) 定义一个问候/标题组件（带交互按钮示范）
const RevenueHeader = defineComponent({
  name: "RevenueHeader",
  description: "看板顶部标题区",
  props: z.object({
    title: z.string().describe("主标题"),
    subtitle: z.string().optional().describe("副标题或时间范围"),
  }),
  component: ({ props }) => (
    <div className="mb-3">
      <h3 className="text-lg font-semibold">{props.title}</h3>
      {props.subtitle && <p className="text-sm text-gray-500">{props.subtitle}</p>}
    </div>
  ),
});

// 3) 定义可嵌套子组件的容器
const Dashboard = defineComponent({
  name: "Dashboard",
  description: "用于组合标题和多个指标卡的根容器",
  props: z.object({
    children: z.array(z.any()).describe("子组件列表"),
  }),
  component: ({ props }) => {
    const renderNode = useRenderNode();
    return (
      <div className="rounded-xl border p-5 bg-gray-50 space-y-3">
        {props.children?.map((child, idx) => (
          <div key={idx}>{renderNode(child)}</div>
        ))}
      </div>
    );
  },
});

// 4) 注册成组件库，指定 root 入口组件
export const myLibrary = createLibrary({
  components: [Dashboard, RevenueHeader, MetricCard],
  root: "Dashboard",
});
```

**第 3 步：后端从组件库自动生成 System Prompt 并流式调用模型**

千万不要手写“请输出 MetricCard，第一个参数是 title……”——直接调 `myLibrary.prompt()`，以后你给组件加字段、改描述，提示词自动跟着变：

```ts
// app/api/chat/route.ts
import OpenAI from "openai";
import { myLibrary } from "@/genui/library";

const openai = new OpenAI();

// 由组件 Schema 自动推导系统提示词（不同平台产出逐字节一致）
const systemPrompt = myLibrary.prompt({
  preamble: "你是公司数据分析助手，始终用注册过的组件回复数据查询。",
  examples: [
    `root = Dashboard([header, m1, m2])
header = RevenueHeader("过去 6 个月营收", "2026 H1")
m1 = MetricCard("总营收", "105,000", "+19.0%")
m2 = MetricCard("最高单月", "25,000", "Jun")`,
  ],
});

export async function POST(req: Request) {
  const { userPrompt } = await req.json();
  const stream = await openai.chat.completions.create({
    model: "gpt-4.1",
    stream: true,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  });

  // 把文本流直接转发给前端（生产环境推荐走下文第 6 节的 AG-UI SSE）
  const encoder = new TextEncoder();
  const body = new ReadableStream({
    async start(controller) {
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content ?? "";
        if (delta) controller.enqueue(encoder.encode(delta));
      }
      controller.close();
    },
  });
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
}
```

**第 4 步：前端用 `<Renderer />` 边收流边画界面**

```tsx
import { useState } from "react";
import { Renderer } from "@openuidev/react-lang";
import { myLibrary } from "@/genui/library";

export function RevenueAssistant() {
  const [response, setResponse] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);

  async function ask(userPrompt: string) {
    setResponse("");
    setIsStreaming(true);
    const res = await fetch("/api/chat", {
      method: "POST",
      body: JSON.stringify({ userPrompt }),
    });
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let acc = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      acc += decoder.decode(value, { stream: true });
      setResponse(acc); // 每来一块文本就更新，Renderer 实时增绘
    }
    setIsStreaming(false);
  }

  return (
    <div className="space-y-4">
      <button onClick={() => ask("展示今年上半年营收概况")}>生成营收看板</button>
      <Renderer
        response={response}
        library={myLibrary}
        isStreaming={isStreaming}
        onAction={(ev) => console.log("用户触发动作:", ev.type, ev.params)}
        onError={(errs) => console.warn("解析告警（含修复提示）:", errs)}
      />
    </div>
  );
}
```

这里最见功力的不是语法糖，而是 **OpenUI 解析器的流式容错设计**：
- 已完成的行只解析一次，永不重算；最后一行还没收完的残缺文本，每个 chunk 都会自动做隐式闭合（补引号、补括号）试着解析；
- 如果模型发疯写了一个未注册的 `MagicChart(...)` 或漏填必填参数，解析器**只丢弃出错的那个最小组件**，旁边的 `RevenueHeader` 和 `MetricCard` 照常显示，不会整页白屏；
- 同时 `onError` 会收到带 `hint` 字段的结构化错误（例如 `Signature: BarChart(labels*, series*, variant)`），你可以直接塞回对话让模型下一轮自修。

除了 React，OpenUI 仓库还把核心解析层抽成了框架无关的 `@openuidev/lang-core`，官方同时提供 `@openuidev/vue-lang`、`@openuidev/svelte-lang`、`@openuidev/angular-lang` 以及实验性的 `swift-lang` 和 `@openuidev/a2ui`（用 OpenUI Lang 语句作为 A2UI v1.0 的组件载荷）。

### 5.5 冷静看 OpenUI 的 Token 账单与工程注意事项

![OpenUI 仓库 7 个场景的 Token 账单对比：合计比 Vercel json-render 省 52.8%，单场景最多省 67.1%](/images/generative-ui-landscape/05-token-and-tradeoffs.png)

OpenUI 宣传得最响的卖点是“比 JSON 最多省 67% token”。仓库的 `benchmarks/` 目录给出了可复现的 7 场景测试（tiktoken `gpt-5` 编码器）：
- 7 个场景合计：OpenUI Lang **4,800** tokens vs YAML **9,122**（-47.4%）vs Thesys C1 JSON **9,948**（-51.7%）vs Vercel JSON-Render **10,180**（-52.8%）；
- 省得最多的是表单密集场景 `contact-form`（294 vs 893，-67.1%）。

但做技术选型不能只看宣传语，有四个细节必须看清：
1. **基准测的是“序列化体积”，不是“模型准确率”**：它的做法是让模型只生成一次 OpenUI Lang，解析成语法树后再转换成另外三种格式计数。它证明了 OpenUI Lang 确实更短，但没有测量“模型直接写 OpenUI Lang 和直接写 JSON 谁更容易写错位置参数”。
2. **官网对比表的部分数字是推算的**：官网首页那张对比表里的 “4.9s vs 14.2s”，其实是拿 `contact-form` 单一场景的 token 数直接除以 60 tok/s 算出来的；而表里给 A2UI 和 CopilotKit 标的 `3x`、`4x` 与 `~20s` 在仓库脚本里根本没有实测。
3. **默认有安装遥测**：`@openuidev/lang-core` 在 `postinstall` 阶段会发送假名化安装遥测（声明不含源码和 schema），企业内网或注重隐私的团队可以在环境变量里设置 `OPENUI_TELEMETRY_DISABLED=1` 或 `DO_NOT_TRACK=1` 关掉。
4. **治理归属**：虽然是 MIT 协议，但仓库完全由商业公司 Thesys 主导（发布由 `thesys-pr-creator[bot]` 驱动，无中立基金会治理），`observability-cloud` 与托管提示词服务和 Thesys 商业云有绑定。

---

## 6. AG-UI 实战：30 行代码看懂后端 Agent 如何对接任意前端

上一节我们图省事，后端直接用 `text/plain` 把纯文本吐给了前端。放到真实 Agent 系统里，这是远远不够的——一个真正的 Agent 在吐出界面之前，可能要先思考几秒（Reasoning）、调三次数据库工具（Tool Call）、更新一下前端的侧边栏状态（Shared State）、甚至中途停下来弹窗问用户“确定要执行删除吗？”（Human-in-the-loop）。

如果每个后端框架（LangGraph、CrewAI、Google ADK、Pydantic AI）各发明一套 JSON 格式，前端很快就会被无数套 `if/else` 解析代码淹没。**这就是 AG-UI 存在的全部意义：把前后端之间的那条 SSE 事件流标准化。**

### 6.1 一条真实的 AG-UI 事件流长什么样？

当你用 `POST` 把对话历史、当前状态和前端工具列表发给一个 AG-UI 后端后，后端按顺序吐回来的是这样一串语义极其直白的事件：

```text
data: {"type":"RUN_STARTED","threadId":"t_1","runId":"r_1","protocolVersion":"1.0"}
data: {"type":"STEP_STARTED","stepName":"query_revenue"}
data: {"type":"TOOL_CALL_START","toolCallId":"tc_1","toolCallName":"fetchMonthlyRevenue"}
data: {"type":"TOOL_CALL_ARGS","toolCallId":"tc_1","delta":"{\"months\":6}"}
data: {"type":"TOOL_CALL_END","toolCallId":"tc_1"}
data: {"type":"TOOL_CALL_RESULT","messageId":"m_tool","toolCallId":"tc_1","content":"[...]"}
data: {"type":"STATE_DELTA","delta":[{"op":"replace","path":"/selectedRegion","value":"all"}]}
data: {"type":"TEXT_MESSAGE_START","messageId":"m_1","role":"assistant"}
data: {"type":"TEXT_MESSAGE_CONTENT","messageId":"m_1","delta":"root = Card([header, chart])\n"}
data: {"type":"TEXT_MESSAGE_END","messageId":"m_1"}
data: {"type":"RUN_FINISHED","threadId":"t_1","runId":"r_1","outcome":{"type":"success"}}
```

AG-UI 1.0 规范一共定义了 **31 个事件、8 个事件族**（生命周期、文本消息、工具调用、推理过程、共享状态、活动进度、子智能体、透传自定义事件）。但你不需要全实现——**规范只强制要求发 `RUN_STARTED` 和 `RUN_FINISHED`（或 `RUN_ERROR`）**，其余用到哪个发哪个。

### 6.2 成品代码一：30 行 Python 服务端 + 15 行 TS 客户端（零 API Key 本地可跑）

不想套任何框架、想直接感受 AG-UI 协议本身？官方 README 给了极简的端到端可运行代码：

**服务端（Python + FastAPI）：**

```bash
pip install ag-ui-protocol fastapi uvicorn
```

```python
# server.py
import uuid
from fastapi import FastAPI, Request
from fastapi.responses import StreamingResponse
from ag_ui.core import (
    PROTOCOL_VERSION,
    RunAgentInput,
    RunStartedEvent,
    RunFinishedEvent,
    TextMessageStartEvent,
    TextMessageContentEvent,
    TextMessageEndEvent,
)
from ag_ui.encoder import EventEncoder

app = FastAPI()

@app.post("/")
async def run_agent(input_data: RunAgentInput, request: Request):
    # 根据 Accept 头自动选择 SSE 或 Protobuf 编码
    encoder = EventEncoder(accept=request.headers.get("accept"))

    async def events():
        yield encoder.encode(RunStartedEvent(
            thread_id=input_data.thread_id,
            run_id=input_data.run_id,
            protocol_version=PROTOCOL_VERSION,
        ))
        msg_id = str(uuid.uuid4())
        yield encoder.encode(TextMessageStartEvent(message_id=msg_id, role="assistant"))
        for chunk in ["你好，", "这是来自 ", "AG-UI 的流式回复！"]:
            yield encoder.encode(TextMessageContentEvent(message_id=msg_id, delta=chunk))
        yield encoder.encode(TextMessageEndEvent(message_id=msg_id))
        yield encoder.encode(RunFinishedEvent(
            thread_id=input_data.thread_id,
            run_id=input_data.run_id,
        ))

    return StreamingResponse(events(), media_type=encoder.get_content_type())
```

运行 `uvicorn server:app --port 8000`，再用 15 行 TypeScript 连上去：

```bash
npm install @ag-ui/client tsx
```

```ts
// client.ts
import { HttpAgent } from "@ag-ui/client";

const agent = new HttpAgent({ url: "http://localhost:8000/" });
agent.addMessage({ id: crypto.randomUUID(), role: "user", content: "Hi!" });

await agent.runAgent({}, {
  onRunStartedEvent: ({ event }) => console.log(`开始执行 (AG-UI ${event.protocolVersion})`),
  onTextMessageContentEvent: ({ event }) => process.stdout.write(event.delta),
  onRunFinishedEvent: () => console.log("\n执行完成"),
});
```

运行 `npx tsx client.ts`，就能看到流式输出。**妙处在于：明天你把后端从 FastAPI 换成 LangGraph、CrewAI、Google ADK、AWS Strands 或 Microsoft Agent Framework，客户端这 15 行代码一行都不用改。** 如果想直接生成完整 Web 脚手架，运行 `npx create-ag-ui-app@latest` 即可。

### 6.3 成品代码二：AG-UI + OpenUI 联手（LangGraph 后端直接输出生成式界面）

前面反复说“AG-UI 是管道，OpenUI 是界面”，落实到真实项目里，两者怎么接在一起？OpenUI 官方的 `@openuidev/langchain` 包给出了标准写法，只需三处接线：

**1）在 LangGraph Agent 上挂 OpenUI 流转换器**（把 LangGraph 事件翻译成 AG-UI 事件）：

```ts
import { openUIStreamTransformer } from "@openuidev/langchain/transformer";
import { createDeepAgent } from "deepagents";

export const graph = createDeepAgent({
  model: "openai:gpt-5.5",
  tools: [getWeather, getStockPrice, searchWeb],
  systemPrompt: SYSTEM_PROMPT, // 用 OpenUI library.prompt() 生成
  streamTransformers: [openUIStreamTransformer],
});
```

**2）加一个标准 HTTP 路由转发 AG-UI SSE 流**（Next.js Route Handler）：

```ts
// app/api/chat/route.ts
import { createLangChainStreamResponse } from "@openuidev/langchain";

export async function POST(request: Request) {
  return createLangChainStreamResponse(request, {
    apiUrl: process.env.LANGGRAPH_API_URL ?? "http://localhost:2024",
    assistantId: process.env.LANGGRAPH_ASSISTANT_ID ?? "agent",
  });
}
```

**3）前端用 `agUIAdapter()` 消费，零 LangGraph 专属代码**：

```tsx
import { AgentInterface, agUIAdapter, fetchLLM } from "@openuidev/react-ui";

const llm = fetchLLM({
  url: "/api/chat",
  streamAdapter: agUIAdapter(),
});

export function Chat() {
  return <AgentInterface llm={llm} />;
}
```

看到这里，整条链路就彻底透明了：**用户发问 → 前端走 AG-UI 协议发请求 → LangGraph 调工具查数并按 OpenUI 提示词输出界面语句 → 转换器封装成 AG-UI SSE 事件流送回 → 前端 `agUIAdapter()` 接流并用 OpenUI 渲染器实时画出来。**

### 6.4 使用 AG-UI 要提前知道的几个边界

AG-UI 已经被 Google、Microsoft、Amazon（Bedrock AgentCore Runtime）、Oracle 以及十几个主流 Agent 框架采用，但落地前要清楚四个现实限制：
- **协议本身不定义认证与授权**，鉴权全靠你自己在 HTTP 层（Header/Cookie/网关）处理；
- **规范层只定义了 HTTP + SSE（必选）与 HTTP + Protobuf（可选）**，没有定义标准 WebSocket binding；所谓的“双向交互”（比如人类点批准后继续跑）是通过结束当前 run（`outcome: interrupt`）再发起下一次 HTTP POST 请求完成的；
- **多子智能体共享同一份 State 文档**，没有 per-subagent 的状态隔离；
- **治理仍由 CopilotKit 团队主导**（仓库 `CODEOWNERS` 全归 CopilotKit，MIT 许可，尚未像 MCP 和 A2A 那样进入 Linux 基金会）。

---

## 7. 行业共识、还没啃下来的硬骨头，以及未来方向

看完了代码和协议，把视野拉高，看看 2026 年底整个行业真正达成了什么共识，又卡在什么地方。

### 7.1 已经坐实的 4 条行业共识

1. **传输与界面描述正交分层**：AG-UI 负责把 Agent 接到应用，A2UI / OpenUI Lang / json-render / MCP Apps 负责描述界面，MCP 负责工具，A2A 负责智能体协作。谁也不再试图用一个协议包打天下。
2. **生产级自有产品优先走“受控组件目录”**：除非你要把应用塞进别人家的聊天宿主（如 Claude / ChatGPT，走 MCP Apps 的沙箱 iframe），否则不要让大模型直接吐裸 HTML/JS 进你的主页面。把能力锁在白名单组件里，安全、品牌样式和无障碍属性才能同时保住。
3. **提示词必须由组件 Schema 自动生成**：手写组件文档喂给大模型必然失步。无论是 OpenUI 的 `library.prompt()`、`json-render` 的 `catalog.prompt()`，还是 A2UI 的 `SkillGenerator`，都把代码里的 Schema 当成唯一真相源。
4. **流式渐进渲染是底线**：用户愿意看一个卡片在 3 秒内一块一块长出来，绝不愿意对着转圈圈干等 15 秒。

### 7.2 还没解决的 4 个真实痛点

说好听的容易，但真上生产，下面这四个坑目前全行业都没完全填平：

- **太慢了**：Google Research 在 2025 年 11 月的 [Generative UI 研究报告](https://research.google/blog/generative-ui-a-rich-custom-visual-interactive-user-experience-for-any-prompt/) 里非常诚实——只有在**忽略生成速度**的情况下，人类评估者才明显更喜欢生成的动态界面；人类设计师做的网页依然得分最高，而且动态生成复杂界面有时需要等**一分钟以上**。
- **单轮惊艳，多轮一改就崩**：EMNLP 2026 的评测基准 [EvoGenUI-Bench](https://arxiv.org/abs/2608.29387) 用 150 个五轮交互任务测了顶尖模型，结果单轮通过率有 **74.9%**，一进入五轮连续修改，整体完成率直接腰斩到 **37.3%**。另一篇论文 [Design Theater](https://arxiv.org/abs/2607.22928) 测试了 5 个生成式 UI 工具的 120 个界面，发现 **34%** 的功能需求没有真正实现，很多时候模型只是在思考过程里“说得很漂亮”。
- **界面老变，用户反而不会用了**：用户体验权威机构 [Nielsen Norman Group](https://www.nngroup.com/articles/generative-ui/) 早在 2024 年就警告过：高频使用的工具如果每次打开布局都不一样，会彻底破坏用户的肌肉记忆。对于还在找 PMF 的早期产品，如果每个用户拿到的界面都不同，产品团队甚至没法做漏斗分析和用户行为归因。
- **测试和监控几乎空白**：传统前端可以写 Playwright 自动化断言“按钮在不在”，但 AI 动态拼出来的界面怎么写回归测试？目前 OpenTelemetry 的 GenAI 语义约定（已迁至独立仓库）里还没有针对界面渲染事件的统一字段，A2UI 路线图里的 Monitor 监控阶段也基本是空的，各家只能用自己的 DevTools 和日志埋点凑合。

### 7.3 未来 1–2 年的三个明确方向

1. **互操作代替大一统**：不会出现一个干掉所有人的“终极 UI 格式”，而是彼此嵌套——例如 A2UI 1.0 的渲染器已经可以直接跑在 MCP Apps 里（Alation 已经这样在 Claude 里渲染自家数据看板），A2UI 界面里也能反向嵌入 MCP App；OpenUI 也已经提供了 `@openuidev/a2ui` 适配包。
2. **走出浏览器，走向移动端真原生**：Web 只是第一站。A2UI 1.0 官方已覆盖 Flutter、SwiftUI 和 Jetpack Compose（0.9.1），字节跳动 Lynx（2026 年 6 月）、CopilotKit React Native、Vercel `json-render` 的 SwiftUI 渲染器都在落地，不再靠套壳 WebView 糊弄移动端体验（鸿蒙原生渲染目前仍是空白）。
3. **用专用小模型 / 决策模型把延迟打下来**：让千亿参数通用大模型逐 token 吐几千字节来排布局，本身就是杀鸡用牛刀。行业正在尝试两条路：一是微调专门的 UI 生成模型（如 Thesys 发布的 OUI-1），二是拆出轻量的“布局决策模型”（如 A2UI 和 json-render 都在探索的 Jev），先瞬间定好界面骨架，再填数据。

---

## 8. 怎么选？一张直接能落地的决策表与避坑清单

不要被 benchmark 里的百分比牵着鼻子走，按你自己的**业务形态**直接对号入座：

| 你的真实场景 | 推荐技术组合 | 原因 |
| --- | --- | --- |
| **自有 Web 产品，交互卡片种类固定**（查订单、查天气、审批流） | **AG-UI + Tool Call 映射组件**（或 Vercel AI SDK UI） | 最稳、最好测、开发成本最低，90% 的业务根本不需要动态拼布局 |
| **自有 Web 产品，需要 AI 动态拼看板、报表、复杂表单** | **AG-UI + OpenUI**（或 **Vercel json-render**） | 组件目录保证安全与风格统一；在意 token 成本与开箱聊天界面选 OpenUI，在意多输出目标（PDF/Email/3D/Slack）选 json-render |
| **同一个 Agent 要同时服务 Web、iOS、Android 真原生 App** | **AG-UI + Google A2UI 1.0** | 目前唯一把 Flutter / SwiftUI / Compose 原生渲染和跨端无障碍写进规范的方案 |
| **要把你的交互功能分发进 ChatGPT / Claude / VS Code** | **MCP Apps（SEP-1865）** | 主流客户端已经对齐这套标准，沙箱 iframe 是跨信任边界的唯一通用解 |

真准备动手上线前，按这 5 条做一次自查，能避开绝大部分线上事故：

1. **永远把组件 Schema 当唯一真相源**：用 Zod / JSON Schema 生成提示词，禁止手写组件说明书。
2. **做好单组件级降级**：模型一定会偶尔幻觉出不存在的组件名或漏字段，确保只丢弃出错的那一块，绝不整页白屏，并把带修复提示的错误打进日志。
3. **敏感数据留在服务端绑定，别塞进共享 State**：不要把身份证号、支付凭据塞进前后端同步的 State 里暴露给模型上下文。
4. **先建一套 20–30 条的多轮回归用例再上线**：重点测“第一轮画出来 → 第二轮改筛选条件 → 第三轮换图表类型”会不会丢状态，不要只看单轮 Demo 惊艳就全量推。
5. **检查依赖的遥测与治理策略**：例如使用 OpenUI 时按需关闭 `OPENUI_TELEMETRY_DISABLED=1`，并明确评估厂商主导协议的长期替换成本。

说到底，Generative UI 最难的从来不是“让大模型画出一张好看的 Demo 界面”，而是**让它画出来的界面在真实业务里可控、省钱、不卡顿、改三轮还不崩**。2026 年的协议分层帮我们把地基打好了，剩下的拼的就是每个团队对组件目录设计和工程边界的克制。

---

## 9. 参考资料

### 协议与规范
1. AG-UI 官方文档、1.0 规范与快速开始仓库 — <https://docs.ag-ui.com/> · <https://github.com/ag-ui-protocol/ag-ui>
2. CopilotKit: *Introducing AG-UI 1.0*（2026.09.30）— <https://www.copilotkit.ai/blog/ag-ui-1.0>
3. Google A2UI 规范 v1.0 与仓库 — <https://a2ui.org/specification/v1.0-a2ui/> · <https://github.com/a2ui-project/a2ui>
4. Google Developers Blog: *Introducing A2UI*（2025.12.15）与 *A2UI 1.0*（2026.11.11）— <https://developers.googleblog.com/introducing-a2ui-an-open-project-for-agent-driven-interfaces/> · <https://developers.googleblog.com/a2ui-10-build-delightful-fast-reliable-agentic-experiences/>
5. MCP Apps 官方发布（2026.01.26）与 SEP-1865 提案（2025.11.21）— <https://blog.modelcontextprotocol.io/posts/2026-01-26-mcp-apps/> · <https://blog.modelcontextprotocol.io/posts/2025-11-21-mcp-apps/>
6. A2A 协议与 MCP 分工说明 — <https://a2a-protocol.org/latest/topics/a2a-and-mcp/>

### 开源框架与实战文档
7. OpenUI 仓库、OpenUI Lang 规范与 Token 基准 — <https://github.com/thesysdev/openui> · <https://www.openui.com/docs/openui-lang>
8. `@openuidev/react-lang` / `@openuidev/react-ui` / `@openuidev/langchain` 包文档 — <https://github.com/thesysdev/openui/tree/main/packages>
9. Vercel Labs `json-render` 仓库与文档 — <https://github.com/vercel-labs/json-render> · <https://json-render.dev>
10. Vercel AI SDK 3.0 发布博客与 AI SDK RSC/UI 文档 — <https://vercel.com/blog/ai-sdk-3-generative-ui> · <https://ai-sdk.dev/docs/ai-sdk-rsc/overview>
11. MCP-UI 仓库 — <https://github.com/MCP-UI-Org/mcp-ui>
12. AWS Bedrock AgentCore Runtime 对 AG-UI 的支持（2026.03.13）— <https://aws.amazon.com/about-aws/whats-new/2026/03/amazon-bedrock-agentcore-runtime-ag-ui-protocol/>

### 研究、评测与反方讨论
13. Google Research: *Generative UI: A rich, custom, visual interactive user experience for any prompt*（2025.11.18）— <https://research.google/blog/generative-ui-a-rich-custom-visual-interactive-user-experience-for-any-prompt/>
14. Nielsen Norman Group: *Generative UI and Outcome-Oriented Design*（2024.03.22）— <https://www.nngroup.com/articles/generative-ui/>
15. *EvoGenUI-Bench: Evaluating LLMs as Multi-Turn Generative UI Assistants*（arXiv:2608.29387，EMNLP 2026）— <https://arxiv.org/abs/2608.29387>
16. *Design Theater: Evaluating the Gap Between User-Facing Design Reasoning and Implementation in Generative UI Tools*（arXiv:2607.22928）— <https://arxiv.org/abs/2607.22928>
17. Evan Meagher: *Generative UI doesn't make sense for startups*（2026.06.29）— <https://evnm.substack.com/p/generative-ui-doesnt-make-sense-for>
18. OpenTelemetry GenAI 语义约定独立仓库 — <https://github.com/open-telemetry/semantic-conventions-genai>
