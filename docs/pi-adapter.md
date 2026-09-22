# Pi 适配器映射

TinyCode 把 Pi 当作运行时适配器，而不是 Core 的架构。当前依赖固定在 Pi 0.84.2 基线，避免使用未验证的 `latest` API。

## 映射

| TinyCode 边界 | Pi API | 说明 |
| --- | --- | --- |
| 模型流 | `Models.streamSimple(model, context, options)` | `ModelRegistry.streamFn` 将统一流出口委托给 Pi provider。 |
| Agent 运行时 | `Agent` / `agentLoop` | Runtime 通过 `AgentOptions` 注入策略钩子，不复制 Pi 的双层循环。 |
| Mock 模型 | `fauxProvider` + `fauxAssistantMessage` | 只替换模型边界，工具、权限、会话仍运行真实代码。 |
| 工具前置策略 | `beforeToolCall` | 已映射权限结果，支持放行、询问事件和阻断。 |
| 工具后置策略 | `Agent.subscribe` 的 tool end | 已把工具状态映射到 Runtime 事件并追加到会话。 |
| 上下文策略 | TinyCode `ContextManager` | 已在会话恢复时执行预算和压缩；provider tokenizer 仍可在 Runtime 边界替换。 |
| 事件/持久化 | `Agent.subscribe` + `JsonlSessionStore` | 已把 Pi 原始事件归一化为 TinyCode 产品事件并追加 transcript。 |
| 取消 | `SimpleStreamOptions.signal` / `Agent.abort()` | AbortSignal 从 Runtime 传到 Pi provider。 |

## 实际验证

- `@earendil-works/pi-ai` 的 `builtinModels` 不在主入口导出，实际入口是 `@earendil-works/pi-ai/providers/all`。
- `Models.streamSimple` 返回 `AssistantMessageEventStream`，结束事件携带最终 `AssistantMessage`。
- Pi 的 provider 错误按流事件返回，适配器不能假设每个请求都通过 Promise rejection 表达失败。
- `fauxProvider` 可以脚本化多个响应，适合离线 E2E。
