# TinyCode 架构导览

TinyCode 的真实任务是：给定一个工作区和用户 prompt，Agent 读取、修改并验证文件；在模型不可用时，Mock 模式仍能给出确定性结果和可检查的运行证据。

## 三层边界

- `src/core/`：纯决策语义。它只认识任务、状态、模型决策、工具意图和观察结果。
- `src/model/`：模型选择和 Pi 流适配。Pi 类型停留在这里，不进入 Core。
- `src/cli/`：命令参数和用户入口。后续 Runtime、工具、会话和 TUI 都从这里装配。

## 当前调用链

```text
CLI arguments
  → ModelRegistry
  → Core ports
  → (下一阶段) TinyCodeRuntime
  → (下一阶段) Pi Agent loop
```

## 两个 Skill 的职责

- `pi-coding-agent` 强制先定义 Agent loop，再分离 Core 与 Runtime，并要求 Pi SDK 只通过显式端口接入；它还规定 Mock、事件、预算、取消、持久化和验证证据的顺序。
- `fullstack-desktop` 是路由器。当前项目是 TypeScript CLI/TUI，因此启用 TypeScript 相关指导；只有真正加入 Electron、React、SQL 或浏览器 E2E 时，才启用对应专家技能。

