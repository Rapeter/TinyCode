# TinyCode 源码导学

## 一次 Mock 运行发生什么

执行：

```text
tinycode --mock -p "检查项目"
```

1. `src/cli/args.ts` 解析参数。
2. `bootstrapHarness` 读取 `.tinycode/config.json`，发现项目/用户 Skill，创建模型注册表、工具注册表、MCP 管理器、子代理管理器、权限管理器和 JSONL 会话存储。
3. `ModelRegistry.enableMock()` 注册 Pi faux provider；这一步只替换模型流，不替换工具和 Runtime。
4. `TinyCodeRuntime.run()` 创建 Pi `Agent`，订阅 Pi 事件并调用 `agent.prompt()`。
5. Runtime 把 `message_update`、工具开始/结束、权限请求和 `agent_end` 变成产品事件。
6. `RuntimeEventRenderer` 将事件输出到 CLI；TUI 使用同一渲染器更新 `Text` 组件。

## 为什么要有 Core 和 Runtime 两层

Core 的 `runCore` 可以用一个脚本模型和一个内存工具测试预算、取消、无进展和状态隔离；它不会因为 Pi SDK 或操作系统变化而失效。Runtime 则负责真实的 Pi Agent Loop、流式事件、工具、权限、会话和终止状态。这样既能证明决策语义，也能证明真实装配路径。

## 两个 Skill 在这个项目中的作用

`pi-coding-agent` 是实现约束：先做纯 Core，再接 Pi；通过 `ModelPort`/`ToolPort` 保持边界；保留 Pi Agent Loop；用 Mock 做离线闭环；用事件、预算、取消、持久化和测试证据收口。

`fullstack-desktop-skills`（本环境对应 `fullstack-desktop` 路由技能）是范围控制器：识别这是 TypeScript + CLI/TUI 的桌面开发任务，按需路由 TypeScript、终端 UI 和测试指导；它明确不要求为了“桌面”名义加入 Electron、React、SQL 或浏览器自动化。

## 目前的安全边界

路径守卫、命令分类和权限管理是应用内闸门：它们可以拒绝 TinyCode 自己发起的工具调用，但不等价于操作系统级沙箱。真正不可信代码执行仍需要独立进程、容器或其他 OS 隔离方案；本项目当前没有宣称提供这种隔离。
