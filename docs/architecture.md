# TinyCode 架构导览

TinyCode 的真实任务是：给定一个工作区和用户 prompt，Agent 读取、修改并验证文件；在模型不可用时，Mock 模式仍能给出确定性结果和可检查的运行证据。

## 三层边界

- `src/core/`：纯决策语义。它只认识任务、状态、模型决策、工具意图和观察结果。
- `src/model/`：模型选择和 Pi 流适配。Pi 类型停留在这里，不进入 Core。
- `src/runtime/`：Runtime、Harness 装配、Pi Agent 事件归一化、权限闸门、上下文和 JSONL 会话。
- `src/tools/`：工作区守卫和七个内置工具。
- `src/skills/`、`src/mcp/`、`src/subagents/`：可选扩展边界；它们通过工具接口进入 Runtime。
- `src/tui/`：CLI 共用的事件渲染器，以及基于 Pi TUI 的终端界面壳。
- `src/cli/`：命令参数和用户入口，调用 `bootstrapHarness` 完成装配。

## 当前调用链

```text
CLI arguments
  → bootstrapHarness
  → ModelRegistry / SkillRegistry / ToolRegistry / McpManager / SubagentManager
  → TinyCodeRuntime
  → Pi Agent loop
  → RuntimeEvent
  → RuntimeEventRenderer / TinyCodeTui
  → JSONL session transcript
```

## 主要模块怎么读

- `src/core/contracts.ts` 和 `src/core/loop.ts` 是最小 Agent 语义：状态、决策、工具意图和观察结果。它们不导入 Pi、文件系统或网络。
- `src/model/registry.ts` 把 CLI/配置选择的模型变成 Pi `Model` 和 `streamFn`；Mock provider 也在同一边界，因此离线和真实模型共享 Runtime 语义。
- `src/runtime/runtime.ts` 创建 Pi `Agent`，只使用 Pi 的循环和 hook，把原始事件映射成 `run_started`、assistant 流、工具生命周期、权限请求和终止事件。
- `src/tools/workspace.ts` 先做路径守卫，`src/tools/builtins.ts` 再执行 `read/write/edit/bash/grep/find/ls`。权限闸门是应用层策略，不是操作系统沙箱。
- `src/context/manager.ts` 用确定性估算控制上下文大小；`src/session/store.ts` 以一个会话一个 JSONL 文件追加记录，并跳过崩溃时的最后残缺行。
- `src/skills/registry.ts` 只把 Skill 名称和描述放进提示词；`load_skill` 才读取完整 `SKILL.md`。
- `src/mcp/manager.ts` 并行连接 stdio MCP server，外部工具使用 `mcp__server__tool` 命名空间；单个 server 失败会变成状态，不会阻塞其他 server。
- `src/subagents/manager.ts` 管理独立任务的并发、等待和关闭；子代理只拿到只读工具，真实 Agent 实例由 Harness 为每个任务创建。

## 错误如何沿调用链传播

模型未配置会归一化为 `model_not_configured`；工具错误进入 Pi tool result 并继续由模型决定；权限拒绝会产生错误工具结果；取消同时调用 `AbortSignal` 和 `Agent.abort()`；预算和无进展则在纯 Core 直接终止。Runtime 对外只暴露产品事件，不泄漏 Pi 原始回调类型。

## 两个 Skill 的职责

- `pi-coding-agent` 强制先定义 Agent loop，再分离 Core 与 Runtime，并要求 Pi SDK 只通过显式端口接入；它还规定 Mock、事件、预算、取消、持久化和验证证据的顺序。本项目的 Core 契约、Pi 适配器、Runtime hooks、会话恢复和离线 E2E 都按这个边界实现。
- `fullstack-desktop` 是路由器。当前项目是 TypeScript CLI/TUI，因此主要使用 TypeScript/终端相关指导；没有强行加入 Electron、React 或 SQL。Playwright 也只有在真正需要浏览器 E2E 时才应启用。
