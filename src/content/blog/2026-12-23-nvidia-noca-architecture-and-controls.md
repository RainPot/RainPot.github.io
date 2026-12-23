---
title: "NVIDIA NOCA 源码深拆：有了 Codex CUA 之后，这套开源控制面在解决什么问题？"
description: "基于 NVIDIA/NOCA（commit 700c2ad）一手源码，厘清它与 OpenAI Codex CUA 的关系（含 3p_agents/codex 托管实现），重点拆解三域隔离、Observation-Bound Actions 在视频与动态页面下的真实校验机制、精确调用审批、崩溃对账、证据门控验收，以及源码实核后的盲区与实现落差。"
date: "2026-12-23"
tags: ["Computer Use", "GUI Agent", "NVIDIA NOCA", "Codex", "Agent Security", "源码拆解"]
draft: false
featured: true
readingTime: 22
---

2026 年 12 月 18 日，NVIDIA Research 开源了 **[NOCA（NVIDIA-Labs Open Computer Agent）](https://github.com/NVIDIA/NOCA)**，配套发布了一份 55 页的技术白皮书。项目刚放出来，社区里问得最多的就是同一个问题：

> 现在已经有了 OpenAI Codex 的 Computer Use（以及 Claude Computer Use、Skydive 这类原生桌面 Agent），英伟达再放一个开源 CUA 框架，到底有什么用？

如果只看 README 里的概念介绍，很容易把 NOCA 当成“又一个开源版 Computer Use”。拉下仓库（本文锁定 commit [`700c2ad`](https://github.com/NVIDIA/NOCA/tree/700c2ad9887d9e0105ad0759afbccab306764f93)，2026-12-22）读完 Go CLI、Python Agent 和三套目标机 Controller 源码，结论会立刻反转：

1. **Codex CUA 和 NOCA 甚至不是“二选一”的替代品。** NOCA 仓库里直接躺着一个 `3p_agents/codex/` 目录，用 `noca sandbox create --codex` 就能把 **Codex 0.162.1** 装进 NOCA 的 OpenShell 沙箱里跑——真实模型密钥留在宿主机路由器，Codex 操作远端桌面、浏览器和终端全部走 NOCA 的鉴权控制器，任务状态落进同一张 `tasks.sqlite3`。
2. **NOCA 真正想做的不是更顺手的桌面助手，而是一套“模型只提议，代码做裁判（Models Propose, Code Decides）”的开源控制面。** 它把权限隔离、乐观锁式界面校验、精确参数审批、崩溃对账和证据门控验收这五道闸门写死在模型之外，专门解决企业私有化部署和不可信界面上的失控风险。
3. **落到最容易被误解的 Observation-Bound Actions（观测绑定动作）上，看源码会发现它并不做屏幕像素 diff。** 播放视频、动画或倒计时页面不会触发死循环截屏；但代价也同样清楚——同窗口内部的 HTML 弹窗或广告延迟加载导致的位移，Visual 坐标通道是防不住的。

下面按执行链路和源码证据，把这几件事逐一拆清楚。

## 目录

- [一、定位对照与 3p_agents/codex 实证：大脑与控制面的分层](#一定位对照与-3p_agentscodex-实证大脑与控制面的分层)
- [二、仓库结构与三域物理隔离：密钥为什么进不了沙箱](#二仓库结构与三域物理隔离密钥为什么进不了沙箱)
- [三、核心深拆：Observation-Bound Actions 怎么防点歪，为什么播视频不会死循环](#三核心深拆observation-bound-actions-怎么防点歪为什么播视频不会死循环)
- [四、其余三道模型外护栏：精确审批、崩溃对账与证据门控验收](#四其余三道模型外护栏精确审批崩溃对账与证据门控验收)
- [五、源码核对后的实现落差与盲区清单](#五源码核对后的实现落差与盲区清单)
- [六、工程选型、可借鉴实践与源码阅读索引](#六工程选型可借鉴实践与源码阅读索引)
- [参考链接](#参考链接)

---

## 一、定位对照与 `3p_agents/codex` 实证：大脑与控制面的分层

把 OpenAI Codex CUA 和 NVIDIA NOCA 放在一起比较时，首先要分开两层需求：

- **个人/研发日常提效**：你需要一个装在本机上的桌面副驾，用当前最强的前沿闭源模型，顺滑地帮你改代码、点应用、跑回归测试。Codex CUA 正是为此设计的。
- **企业内网生产执行 / 私有化 RPA / Agent 安全研究**：你需要模型不绑死某一家云厂商、数据与密钥不落入不可信执行环境、遇到提示词注入不会越权、网络中断不会重复下单，而且出了事能按日志审计回溯。

![Codex CUA 与 NVIDIA NOCA 定位对比及 3p_agents/codex 融合架构图：上方对比两者核心目标、信任假设、模型与拓扑边界，下方展示 NOCA 通过 noca sandbox create --codex 托管 Codex 0.162.1 的桥接链路](/images/nvidia-noca/01-codex-cua-vs-noca-boundary.png)

*图 1：Codex CUA 与 NOCA 的分层边界，以及仓库内 `3p_agents/codex/` 将 Codex 接入 NOCA 控制面的实际路径。*

最能说明两者关系的一手证据，就在 `3p_agents/codex/README.md` 和 `3p_agents/codex/HARNESS_PARITY_SPEC.md` 里。启动一个受 NOCA 托管的 Codex 沙箱，只需要下面几条 CLI 命令：

```bash
noca sandbox create --codex --name codex-review
noca sandbox link codex-review <vm-name>
noca task start codex-review --task-id smoke --query 'Verify terminal connectivity.'
```

此时沙箱内部生成的配置长这样（摘自 `3p_agents/codex/README.md:62-68`）：

```toml
[models.default]
model = "noca/general"
base_url = "http://host.openshell.internal:8090/v1"
api_key = "dummy"
```

这段配置直接说明了 NOCA 的架构站位：

- **模型凭据不进沙箱**：Codex 沙箱里只拿到一个占位符 `api_key = "dummy"`，所有 Responses API 请求都先发给宿主机的 `host.openshell.internal:8090`，由 Go 写的 Inference Router 注入真实密钥后再转发上游。
- **共享任务权威数据库**：`3p_agents/codex/HARNESS_PARITY_SPEC.md:3-18` 规定，Codex 包装层直接导入 `noca_agent.store.Store`，与原生 `noca-agent` 读写完全一致的 `tasks.sqlite3`（包含 `tasks`、`steps`、`requests`、`events` 四张表、WAL 事务、revision 乐观锁与脱敏审计事件）。
- **工具调用统一走受控通道**：Codex 在沙箱内调用桌面、浏览器、终端时，通过 `3p_agents/codex/app/commands/` 下的桥接命令经由带 TLS 证书校验和 Bearer Token 的 HTTPS 通道访问远端目标机的 `:8000`、`:8001`、`:8002` 三个控制器，写操作受控制面约束且绝不自动重试。

换句话说：**Codex 可以是负责规划与决策的“大脑”，而 NOCA 是把大脑关进沙箱、给外设动作装上确定性阀门的“控制面”。**

---

## 二、仓库结构与三域物理隔离：密钥为什么进不了沙箱

对 `700c2ad` 做一次源码统计，仓库在 `cmd/`、`internal/`、`agent/`、`controllers/`、`3p_agents/` 五个核心目录下共有 **836 个 Go / Python 源文件**，配套 **187 个 Go 测试文件**和 **135 个 Python 测试文件**（合计 322 个测试文件）。整体按职责划成四个部分：

| 目录 | 语言 | 职责 |
| --- | --- | --- |
| `cmd/` & `internal/` | Go | 宿主机 CLI / TUI、OpenShell 沙箱编排、目标机 VM 配对与端口转发、Inference Router (`:8090`) 与输入护栏 |
| `agent/src/noca_agent/` | Python | 跑在沙箱内的原生 Agent 运行时：Planner / Executor / Assessor、SQLite `Store`、精确审批与故障对账 |
| `controllers/` | Python | 跑在目标机（VM 或物理机）上的三套独立 HTTPS 服务：`computer_controller` (`:8000`)、`browser_controller` (`:8001`)、`terminal_controller` (`:8002`) |
| `3p_agents/codex/` | Python / Docker | 第三方 Agent 托管示例，演示如何把外部 Agent 接入 NOCA 的同一套控制面与 SQLite 契约 |

NOCA 的第一道模型外控制叫 **Separation of Authority（权限与凭据分离）**，在部署上直接拆成三个物理或逻辑隔离的信任域。

![NOCA 三域物理隔离架构图：左侧 Operator Host 宿主机保管真实 API Key 并运行 Go CLI 与 :8090 Inference Router，中间 OpenShell Sandbox 仅跑无密钥 Agent 与 SQLite 状态库，右侧 Target Machine 通过 TLS 与 Bearer Token 暴露 Computer、Browser、Terminal 三个独立控制器](/images/nvidia-noca/02-noca-three-domain-architecture.png)

*图 2：Operator Host、OpenShell Sandbox 与 Target Machine 之间的信任边界与通信协议。*

把推理代理放在宿主机而非沙箱里，核心代码在 `internal/router/proxy.go`：

```go
// 来自 internal/router/proxy.go:286-312
if r.URL.Path == "/v1/chat/completions" || r.URL.Path == "/v1/responses" {
    if !p.checkGuardrails(w, r, payload) {
        return
    }
}

translator := TranslatorForType(provider.Type)
translated, err := translator.TranslateRequest(body, route, provider, r.URL.Path)
...
upstreamReq, err := newInferenceUpstreamRequest(ctx, translated)
```

这段逻辑做了三件事：

1. **按路由别名拆模型**：沙箱里的 Agent 只请求逻辑别名（如 `noca/general`，甚至可以给 Planner 和 Executor 配不同路由），宿主机根据配置表映射到 OpenAI、Anthropic 或本地 vLLM/NIM 等上游接口，并做协议翻译（`translator_openai.go` / `translator_anthropic.go`）。
2. **密钥全程不落地沙箱**：上游鉴权头由 `translator.TranslateRequest` 在宿主机内存中组装进 `translated.Headers`，沙箱内的任何进程（即便被网页提示词注入诱导去执行 `env` 或读配置文件）都拿不到真实 Provider API Key。
3. **入口风控与明确边界**：请求发往上游前会先过 `checkGuardrails`。但注意 `internal/router/guardrails.go:19-21` 的源码注释写得很诚实：

```go
// checkGuardrails checks user text before any request reaches a model.
// Requests without a user message (for example, tool continuations) are outside
// the input-rail scope. Output and tool-result rails are not implemented here.
```

这意味着路由器层的 Guardrails **只拦用户文本输入**，工具返回的网页/屏幕内容（间接提示词注入的主要入口）并不在这个 input rail 的覆盖范围内——这也是为什么 NOCA 必须继续在下游加上观测绑定、精确审批和证据门控的原因。

---

## 三、核心深拆：Observation-Bound Actions 怎么防点歪，为什么播视频不会死循环

在所有 CUA 安全机制里，**Observation-Bound Actions（观测绑定动作）** 是工程上最容易引起疑问的一条。

背景大家都很熟：模型看了一张截图，决定点击 `(x, y)`，思考 3 秒后指令发回目标机；如果这 3 秒里突然弹出一个确认框，盲目点击就会把“取消”点成“删除”——这就是典型的 **TOCTOU（Time-of-Check to Time-of-Use）** 竞态。

NOCA 在文档里把它类比为数据库的乐观并发控制（OCC）：每次观测生成一个版本标识 `state_id`，后续动作必须绑定这个 `state_id`，界面变了就拒绝执行，逼模型重新观测。

听到这里，有经验的工程师立刻会追问一个尖锐的问题：**如果目标页面正在播放视频、跑动效、或者有个实时刷新的倒计时，界面每时每刻都在变，这套乐观锁难道不会一直报错，让 Agent 陷入无限截屏死循环吗？**

直接看 `controllers/computer_controller/` 的源码，答案会非常清楚。

![Observation-Bound Actions 执行链路与动态界面判定矩阵：上半部分展示 Capture、Reconciler 准入对账以及 Visual 与 Semantic 双车道校验逻辑；下半部分给出播视频、突弹系统窗、同窗内模态框与 Browser 控制器四种场景下的源码实测结果](/images/nvidia-noca/03-observation-bound-preflight-dynamic-ui.png)

*图 3：Computer Controller (`:8000`) 的双层观测绑定流程，以及四类典型动态界面下的实际拦截与放行行为。*

### 3.1 第一层：事务准入对账（`reconciler.py`）

模型通过 `GET /screenshot/` 截屏后，服务端会在 `services/visual_capture.py` 里签发一个带 TTL（默认 **30 秒**，`visual_state_ttl_ms = 30_000`）的不可变状态记录。虽然这里也会对图片字节算一次 `sha256`（`visual_capture.py:161`），但翻遍整个仓库会发现，这个哈希**仅用于 Agent 拉取截图时的传输完整性校验**（`interaction.py:152`），**从不参与执行前的画面比对**。

当 `POST /actions` 带着 `state_id` 到达时，`core/reconciler.py` 先做三项元数据检查：

```python
# 来自 controllers/computer_controller/core/reconciler.py:588-597 & 686-691
if root.descriptor.root_generation != record.header.root_generation:
    self._reject(
        ErrorCode.ROOT_GONE,
        "The state root generation has been replaced.",
        ...,
        retryable=False,
    )
...
if binding.current_epoch != record.header.resource_epoch:
    self._reject_state_stale(
        record.header,
        authoritative_key,
        binding.current_epoch,
    )
```

这里有两个关键设计细节：

- `root_generation` 跟踪的是目标窗口/桌面 Root 是否被销毁或重建；
- `resource_epoch` **只在控制器调度器自己派发写动作时递增**（防并发旧事务覆盖新状态），目标窗口里播放视频、跑 JS 动画并不会触发 `resource_epoch` 变化。

### 3.2 第二层：Visual 车道的 7 项 OS 窗口级 Preflight

通过准入对账后，在真正注入物理键鼠事件之前，`services/visual_preflight.py` 会拿到输入锁，实时向操作系统核对目标窗口的几何与遮挡状态：

```python
# 来自 controllers/computer_controller/services/visual_preflight.py:34-46
POINTER_CHECKS = (
    VisualPreflightCheck.ROOT_EXISTS,
    VisualPreflightCheck.ROOT_VISIBLE,
    VisualPreflightCheck.ROOT_NOT_MINIMIZED,
    VisualPreflightCheck.CURRENT_BOUNDS,
    VisualPreflightCheck.INSIDE_ROOT,
    VisualPreflightCheck.HIT_TEST,
    VisualPreflightCheck.NOT_OCCLUDED,
)
FOCUS_CHECKS = (
    VisualPreflightCheck.ROOT_EXISTS,
    VisualPreflightCheck.FOCUS_OWNER,
)
```

继续往下追到三个操作系统的原生实现，就能看清“遮挡（occluded）”到底是怎么判定的：

- **窗口位置容差**：`CURRENT_BOUNDS` 允许默认 **2px** 抖动（`visual_geometry_tolerance_px = 2`，见 `contracts/config.py:119`）。
- **Windows（`platforms/windows/native.py:1330-1345`）**：对点击坐标调 `self._api.window_at_point(x, y)`，只要命中的窗口句柄 `hit != surface_handle`，就判 `occluded = True`。
- **macOS（`platforms/macos/native.py:766-788`）**：按窗口 Z-order 从前到后（`front_to_back`）查找包含 `(x, y)` 的第一个可见窗口，如果最前层窗口的 `native_identity` 不是目标窗口，判 `occluded = True` 并标出遮挡类型（`window` 或 `system_overlay`）。
- **Linux X11（`platforms/linux/x11.py:961-968`）**：反向遍历 X11 stacking order，检查最顶层命中的窗口是否是目标 `surface_id`。
- **键盘输入**：走 `FOCUS_CHECKS`，仅验证当前系统焦点是否仍归属截屏时的目标窗口，防止突然弹窗抢焦点把密码敲进别的输入框。

**这就解释了为什么播放视频或动态页面不会死循环截屏**：因为 Visual Preflight 压根不看像素帧是否变化！只要目标窗口没被关掉、没挪动超过 2px、没被另一个 OS 窗口盖住，且还在 30 秒有效期内，点击直接放行。

### 3.3 Semantic 车道：只锁定单个原生元素句柄

如果 Agent 走的是无障碍树语义通道（Windows UIA / macOS AX / Linux AT-SPI），按 `ref` 发动作时，`services/semantic.py` 会在派发前做一次严格的目标解析：

```python
# 来自 controllers/computer_controller/services/semantic.py:513-534
response = self._send(
    command=AxCommand.RESOLVE_TARGET,
    payload=AxResolveTargetPayload(
        owner=owner,
        element=locator,
        required_action=required_action,
        allow_safe_reresolution=False,
    ),
    deadline_ns=absolute_deadline_monotonic_ns,
    generation=owner.owner_worker_generation,
)
result = _successful_data(response, AxResolveTargetResult)
if not result.resolved or result.reresolved or result.element != locator:
    raise SemanticReferenceError(
        "worker did not resolve the exact state-scoped semantic target"
    )
```

注意这里特意设了 `allow_safe_reresolution=False`：

- 周围区域在播视频或局部刷新？**不影响**，只要你要点的那个按钮本身句柄没失效且依然支持对应动作，直接执行原生 `invoke` / `press`；
- 只有当**目标按钮自己被动态销毁重建**导致句柄失效，或者不支持该操作时，才拒绝并要求重新快照。

### 3.4 一个必须说清的现实：Visual 盲区与 `browser_controller` 现状

把源码查到底之后，这套机制的两处真实边界也暴露无遗：

1. **Visual 通道防不住“同窗口内部位移 / HTML 弹窗”**：假设 Agent 正在用 Visual 坐标点击浏览器页面，思考这 3 秒里，页面内部弹出了一个 HTML 模态框，或者顶部广告延迟加载把底下的“确认”按钮顶下去 50px。由于 OS 级浏览器窗口的外框没变、也没有新 OS 窗口盖在上面，Visual Preflight 7 项检查**全部通过**，点击依然会按原坐标落下去。
2. **Browser Controller (`:8001`) 尚未接入同类 OCC 锁**：看 `controllers/browser_controller/services/browser_controller.py:546-645`，它底层直接封装了 `browser-use` 的 `browser.get_dom_element_by_index(index)` 和 `ClickElementEvent`，并没有 `state_id` 或几何/遮挡 preflight。面对网页内部高频 DOM 变动，它目前的防护级别和标准 `browser-use` 基本一致。

---

## 四、其余三道模型外护栏：精确审批、崩溃对账与证据门控验收

除了三域隔离与观测绑定，NOCA 在沙箱内的 `agent/src/noca_agent/` 里还落地了另外三道确定性控制。它们共同指向一件事：**把“能不能执行”、“出错要不要重试”、“任务算不算做完”这三个高危决定，从 LLM 的自由输出里收回来。**

![NOCA 其余三道模型外确定性护栏流程图：左列为 Exact-Call Approvals 精确参数与坐标比例审批及防漂移作废机制，中列为 Reconciliation Instead of Replay 故障恢复对账流程，右列为 Evidence-Gated Completion 的合法证据池与 Assessor 硬校验门控](/images/nvidia-noca/04-out-of-model-controls-lifecycle.png)

*图 4：`executor.py` 与 `orchestrator.py` 中的精确审批、故障对账与证据门控三条确定性链路。*

### 4.1 精确调用级审批（Exact-Call Approvals）

很多桌面 Agent 的授权方式是粗粒度的“允许控制某软件”或“允许跑终端”。NOCA 在 `executor.py` 里把审批颗粒度压到了**单次工具调用的精确参数**：

```python
# 来自 agent/src/noca_agent/executor.py:139-142 & 719-728
def needs_approval(tool: str, args: dict) -> bool:
    """Reads that cannot change the target never need approval. Browser reads still
    do: the first browser call starts a session, which opens a window on the target."""
    return tool == "browser" or not read_only_call(tool, args)
...
for call in pending.values():
    approval = {"call_id": call.tool_call_id, "tool": call.tool_name,
                "args": deepcopy(call.args_as_dict()), "step_id": step_id, "profile": profile}
    # The same arguments can point to different pixels on another grid.
    # Legacy approvals have no scale and remain valid only in pixel mode.
    if call.tool_name == "computer_action" and coordinate_scale is not None:
        approval["coordinate_scale"] = coordinate_scale
    approvals.append(approval)
```

这段代码里有两个非常老辣的工程细节：

- **默认保守（Fail-Closed）**：未知工具一律视为写操作；连首次 `browser` 读操作也要走审批，因为启动浏览器会话本身就会在目标机上弹出窗口。
- **防坐标比例漂移与状态变更复用**：审批单不仅锁死 `call_id` 和精确 `args`，对视觉动作还把 `coordinate_scale` 一并锁死（防止配置升级后同一组坐标指到不同像素）。更关键的是，在 `orchestrator.py:352-375` 恢复执行时，系统会重新拉取目标状态 `fresh` 与暂停时的 `self.target` 对比——只要目标状态变了或者计划换代了，旧审批会原子级标记为 `superseded`（`approval_target_changed`），强制重新向人确认。

### 4.2 状态对账而非盲目重放（Reconciliation Instead of Replay）

写操作最怕“发出去后网络断了或进程崩了，不知道目标机到底执行了没有”。很多 Agent 框架会在重试逻辑里直接重放上一次 tool call，结果造成重复转账、重复建单或重复执行破坏性命令。

NOCA 在 `orchestrator.py:305-320` 与 `418-464` 里硬性规定：**只要有 `in_flight`、`uncertain_call_id` 或未收敛的异步终端 `operation_ids`，恢复时绝不允许自动重放动作。**

```python
# 来自 agent/src/noca_agent/orchestrator.py:315-317 & 439-443
# Replanning can replace ordinary input, but never bypass unresolved
# crash reconciliation or authorize replay of an uncertain action.
...
self.replan_reason = (
    f"Unattended recovery ({reason}): the last action of step(s) {', '.join(affected)} may or "
    "may not have taken effect, and nobody is available to confirm. Observe the current target "
    "state and verify what happened before any new work; do not repeat an action whose effect "
    "is unknown without checking first.")
```

执行流会先调用 `_settle_operations()` 去向 `terminal_controller` 确认并收敛所有挂起的远端异步任务（如果收敛失败，直接停留在 `operation_reconciliation_required` 状态），然后把不确定性显式注入给 Planner：有人值守时先问人确认，无人值守（`unattended=True`）时最多允许 3 次对账重规划（`MAX_UNATTENDED_RECOVERIES = 3`），强制先观测目标现状再决定下一步。

### 4.3 证据门控的完成判定（Evidence-Gated Completion）

长程 CUA 最常见的失败模式之一是“嘴上说完成了，实际上最后一步报错或没保存”。NOCA 把规划、执行和验收拆成了 Planner、Executor、Assessor 三个角色，并且**在代码层给 Assessor 装了硬校验**，不让它凭空背书：

```python
# 来自 agent/src/noca_agent/orchestrator.py:47-82
def eligible_evidence(results: dict) -> dict[str, list[str]]:
    """Observation IDs completion checks accept, by settled and verified step."""
    return {step_id: [o.id for o in result.observations
                      if o.tool not in NON_EVIDENCE_TOOLS and all(Path(p).is_file() for p in o.artifacts)]
            for step_id, result in results.items()
            if (result is not None and result.status == "completed" and not result.uncertain_call_id
                and not result.error and not result.operation_ids and not result.human_request
                and result.output and result.output.status == "completed")}

def completion_errors(assessment: Assessment, requirements: list[str], results: dict) -> list[str]:
    ...
    for outcome in outcomes:
        if outcome.status != "satisfied":
            errors.append("unmet_requirement")
        elif not outcome.evidence:
            errors.append("missing_evidence")
    if rejected_evidence(assessment, results):
        errors.append("unsupported_evidence")
    return sorted(set(errors))
```

这段不到 25 行的函数把“防幻觉完工”焊死了：

- 只有来自**已正常完结、无不确定调用、无报错、且关联截图/工件文件真实存在于磁盘上**的步骤观测（排除 `step_details`、`load_capability` 这类非证据工具），才能进入合法证据池 `eligible_evidence`。
- Assessor 必须为每一条需求 `r1..rn` 逐一挂钩合法的 `(step_id, observation_id)`。漏掉需求报 `requirement_coverage`，不给证据报 `missing_evidence`，编造或引用失效 ID 报 `unsupported_evidence`。
- 属于引用失误的缺口最多给 Assessor **2 次自纠机会**（`MAX_ASSESSMENT_CORRECTIONS = 2`）；如果需求确实未满足或自纠仍不通过，任务无法标记为 `succeeded`，必须退回重新规划补做。

---

## 五、源码核对后的实现落差与盲区清单

NOCA 的架构设计非常克制，但毕竟当前还是 `v0.0.1` 阶段的实验性开源工具包。把白皮书愿景和 `700c2ad` 的源码逐项核对后，有六处现实边界和未完成项在选型前必须看清：

| 类别 | 源码位置 | 现状与实际边界 |
| --- | --- | --- |
| **同窗口内 DOM / 布局偏移** | `services/visual_preflight.py`、`platforms/*/native.py` | Visual Preflight 只查 OS 窗口几何与跨窗口 Z-order；同窗口内部弹出的 Web Modal 或广告加载导致的按钮位移不会触发拦截 |
| **整屏 Root 不检遮挡** | `platforms/macos/visual.py:238`、`platforms/windows/visual.py:508` | 当捕获对象是整块 `DESKTOP` 或 `DISPLAY`（而非具体 `WINDOW` root）时，`occluded` 硬编码为 `False` |
| **Browser 控制器无 OCC 锁** | `controllers/browser_controller/services/browser_controller.py:546-645` | 8001 端口直接封装 `browser-use` 的 DOM 索引操作，没有 `state_id` 乐观锁与几何 preflight |
| **路由器护栏不含工具返回** | `internal/router/guardrails.go:19-21` | `checkGuardrails` 明确只检查用户输入文本，不含模型输出护栏与工具返回结果（间接提示词注入）护栏 |
| **部分高级动作尚未开放** | `core/reconciler.py:490-500` | `BrowserJavascriptAction`、`ClipboardWriteAndPasteAction`、`TypeTextAction(replace=True)` 与 `ZoomPointTarget` 当前在 Reconciler 中显式拒绝为 `unsupported` |
| **部署重与步级延迟代价** | 整体三域 + 多角色架构 | 相比单机直连或视频流式 CUA（如 Skydive），NOCA 引入了宿主机代理、OpenShell 沙箱、HTTPS 控制器和 Planner/Executor/Assessor 多轮调用，不适合追求 200ms 级交互的轻量个人任务 |

---

## 六、工程选型、可借鉴实践与源码阅读索引

### 什么时候用谁？

- **日常个人提效、本机写代码顺带测 App**：直接用 **Codex CUA**（或同类原生桌面产品）。开箱即用、零基建成本、前沿模型上手即巅峰。
- **企业内网私有化 RPA、批量远程 VM 自动化测试集群、使用本地开源模型跑 Computer Use**：看 **NOCA**。三域隔离 + 本地路由 + 远程三通道 Controller 天生为集群和内网安全而生；甚至可以直接用 `3p_agents/codex` 模式，让 Codex 跑在 NOCA 的安全笼子里。
- **自研桌面 / 移动端自动化 Agent 或测试框架**：哪怕不直接引入 OpenShell 全家桶，NOCA 里有四段模式非常值得直接移植到自己的 Runtime 中：
  1. **API Key 留在宿主机 Proxy，沙箱只拿占位符**（`internal/router/proxy.go`）；
  2. **把动作前置校验做成“OS 窗口级 Preflight + 单元素句柄精确解析”的分层设计**，既防弹窗抢焦点，又不误杀动态视频页面（`visual_preflight.py` + `semantic.py`）；
  3. **审批单绑定精确载荷与 `coordinate_scale`，目标状态变动时自动作废旧审批**（`executor.py` + `orchestrator.py`）；
  4. **把 `eligible_evidence` 写成确定性代码硬闸**，防止模型在最后一步报错后“幻觉完工”（`orchestrator.py`）。

### 源码阅读索引（按执行链路推荐顺序）

1. **三域路由与密钥隔离**：`internal/router/proxy.go` → `internal/router/guardrails.go`
2. **Computer Controller 观测绑定与双车道**：`controllers/computer_controller/services/visual_capture.py` → `core/reconciler.py` → `services/visual_preflight.py` → `platforms/{macos,windows,linux}/native.py` → `services/semantic.py`
3. **Browser Controller 真实边界**：`controllers/browser_controller/services/browser_controller.py`
4. **精确审批、故障对账与证据门控**：`agent/src/noca_agent/executor.py` → `agent/src/noca_agent/orchestrator.py` → `agent/src/noca_agent/store.py`
5. **第三方 Agent 托管契约**：`3p_agents/codex/HARNESS_PARITY_SPEC.md` → `3p_agents/codex/README.md`

### 小结

回到最初的问题：已经有了 Codex 的 CUA，英伟达放 NOCA 到底有什么用？

站在生态层面，它补齐了“开源模型 + 私有算力”跑企业级 Computer Use 最缺的两块短板——安全隔离与确定性兜底；站在工程层面，它示范了怎样把一个容易飘、容易被注入、容易提前宣称完工的通用大模型，用三域隔离、观测绑定、精确审批、故障对账和证据门控五道代码阀门框进可控边界里。想直接干活，用 Codex CUA；想造一个企业敢放心放进内网跑的 CUA 系统，NOCA 这套开源控制面值得逐行拆一遍。

---

## 参考链接

- [NVIDIA/NOCA GitHub 仓库（commit `700c2ad`）](https://github.com/NVIDIA/NOCA/tree/700c2ad9887d9e0105ad0759afbccab306764f93)
- [NVIDIA/NOCA 白皮书预览（`whitepaper/noca-whitepaper-preview.pdf`）](https://github.com/NVIDIA/NOCA/blob/main/whitepaper/noca-whitepaper-preview.pdf)
- [NVIDIA/NOCA Codex 托管规约（`3p_agents/codex/HARNESS_PARITY_SPEC.md`）](https://github.com/NVIDIA/NOCA/blob/main/3p_agents/codex/HARNESS_PARITY_SPEC.md)
- [OpenAI Codex 桌面应用与 Computer Use 发布说明](https://openai.com/codex/)
