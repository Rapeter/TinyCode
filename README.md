# TinyCode

A minimal TypeScript coding-agent runtime and CLI/TUI harness with clean core/runtime boundaries, workspace guards, application-level permission gates, stdio MCP integration, reusable skills, read-only subagents, JSONL session persistence, and an offline deterministic Mock runtime.

> 极简 TypeScript 编程 Agent 运行时：清晰隔离纯决策核心与运行时装配，内置工作区路径守卫、应用层权限闸门、stdio MCP 接入、按需加载 Skills、只读子代理、JSONL 会话持久化与离线确定性 Mock 模式。

## Architecture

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

### Module Boundaries

- **`src/core/`** — Pure agent decision contracts and loop (`contracts.ts`, `loop.ts`) handling state, model decisions, tool intents, observations, budgets, and cancellation without importing Pi SDK, filesystem, or network modules.
- **`src/model/`** — Model selection and Pi stream adapter (`registry.ts`); includes an offline Mock provider sharing the exact same runtime path as live models.
- **`src/runtime/`** — Harness bootstrap, Pi Agent event normalization (`run_started`, streaming updates, tool lifecycle, permission requests, termination), and runtime orchestration.
- **`src/tools/`** — Workspace path guard (`workspace.ts`) and 7 built-in tools (`read`, `write`, `edit`, `bash`, `grep`, `find`, `ls`).
- **`src/permissions/`** — Application-level permission policy gate (note: policy enforcement layer, not an OS sandbox).
- **`src/context/` & `src/session/`** — Deterministic context size estimation and append-only JSONL session storage with crash-safe recovery (skips trailing truncated lines).
- **`src/skills/`, `src/mcp/`, `src/subagents/`** — Optional tool-boundary extensions: lazy `SKILL.md` loading via `load_skill`, parallel stdio MCP client (`mcp__server__tool` namespace with isolated per-server failure handling), and read-only concurrent subagent management.
- **`src/cli/` & `src/tui/`** — Shared event renderer and Pi TUI terminal shell.

## Getting Started

Requires **Node.js `>=22.19.0`**.

```bash
npm install
npm run build
npm run typecheck
npm test
```

Run an offline deterministic session with real local workspace tools:

```bash
npm run dev -- --mock -p "Inspect project structure"
```

## Testing & Docs

- **17 Vitest suites** under `tests/` covering `core`, `runtime`, `bootstrap`, `tools`, `workspace`, `permissions`, `context`, `session`, `mcp`, `skills`, `subagents`, `model-registry`, `cli`, `tui`, and `harness.e2e`.
- Deeper documentation:
  - [Architecture Guide (`docs/architecture.md`)](docs/architecture.md)
  - [Source Learning Guide (`docs/learning-guide.md`)](docs/learning-guide.md)
  - [Pi Adapter Notes (`docs/pi-adapter.md`)](docs/pi-adapter.md)
  - [Implementation Ledger (`docs/implementation-ledger.md`)](docs/implementation-ledger.md)
