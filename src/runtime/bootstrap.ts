import { resolve } from "node:path";

import type { AgentTool } from "@earendil-works/pi-agent-core";

import { loadConfig, type TinyCodeConfig } from "../config.js";
import { McpManager } from "../mcp/index.js";
import { ModelRegistry } from "../model/registry.js";
import { PermissionManager, type PermissionMode } from "../permissions/index.js";
import { SkillRegistry, createLoadSkillTool } from "../skills/index.js";
import { JsonlSessionStore } from "../session/index.js";
import { SubagentManager, createSubagentTools, type SubagentContext } from "../subagents/index.js";
import { ToolRegistry } from "../tools/index.js";
import { ContextManager } from "../context/index.js";
import { TinyCodeRuntime } from "./runtime.js";

export interface BootstrapOptions {
  projectRoot: string;
  userRoot?: string;
  mock?: boolean;
  permissionMode?: PermissionMode;
  modelRegistry?: ModelRegistry;
  sessionStore?: JsonlSessionStore;
  sessionDirectory?: string;
  mcpManager?: McpManager;
}

export interface TinyCodeHarness {
  config: TinyCodeConfig;
  modelRegistry: ModelRegistry;
  skillRegistry: SkillRegistry;
  toolRegistry: ToolRegistry;
  tools: AgentTool[];
  sessionStore: JsonlSessionStore;
  mcpManager: McpManager;
  subagentManager: SubagentManager;
  systemPrompt: string;
  runtime: TinyCodeRuntime;
}

export async function bootstrapHarness(options: BootstrapOptions): Promise<TinyCodeHarness> {
  const config = await loadConfig(options.projectRoot);
  const modelRegistry = options.modelRegistry ?? new ModelRegistry();
  if (options.mock === true) {
    modelRegistry.enableMock();
  }

  const skillRegistry = new SkillRegistry(options.projectRoot, options.userRoot);
  await skillRegistry.discover();
  const toolRegistry = new ToolRegistry(options.projectRoot);
  const mcpManager = options.mcpManager ?? new McpManager(config.mcpServers ?? []);
  if ((config.mcpServers?.length ?? 0) > 0 || options.mcpManager !== undefined) {
    await mcpManager.connectAll();
  }
  const loadSkillTool = createLoadSkillTool(skillRegistry);
  const readOnlyTools = [
    ...toolRegistry.all().filter((tool) => ["read", "grep", "find", "ls"].includes(tool.name)),
    loadSkillTool,
  ];
  const sessionDirectory = options.sessionDirectory
    ?? config.sessionDirectory
    ?? resolve(options.projectRoot, ".tinycode", "sessions");
  const sessionStore = options.sessionStore ?? new JsonlSessionStore(resolve(options.projectRoot, sessionDirectory));
  const systemPrompt = [
    "You are TinyCode, a careful coding agent.",
    skillRegistry.systemPromptSection(),
  ].join("\n\n");
  const subagentManager = new SubagentManager({
    maxConcurrency: config.maxSubagents ?? 2,
    tools: readOnlyTools,
    runner: (context) => runSubagent(modelRegistry, systemPrompt, sessionStore, context),
  });
  const tools = [
    ...toolRegistry.all(),
    ...mcpManager.tools(),
    loadSkillTool,
    ...createSubagentTools(subagentManager),
  ];
  const runtime = new TinyCodeRuntime({
    modelRegistry,
    systemPrompt,
    tools,
    permissions: new PermissionManager({ mode: options.permissionMode ?? "auto" }),
    contextManager: new ContextManager({ maxTokens: 12_000 }),
    sessionStore,
  });

  return {
    config,
    modelRegistry,
    skillRegistry,
    toolRegistry,
    tools,
    sessionStore,
    mcpManager,
    subagentManager,
    systemPrompt,
    runtime,
  };
}

async function runSubagent(
  modelRegistry: ModelRegistry,
  systemPrompt: string,
  sessionStore: JsonlSessionStore,
  context: SubagentContext,
): Promise<string> {
  const runtime = new TinyCodeRuntime({
    modelRegistry,
    systemPrompt: `${systemPrompt}\n\nYou are a read-only subagent. Do not modify files or run shell commands.`,
    tools: context.tools,
    permissions: new PermissionManager({ mode: "auto" }),
    contextManager: new ContextManager({ maxTokens: 8_000 }),
    sessionStore,
  });
  for await (const event of runtime.run({
    id: `subagent-${context.id}`,
    sessionId: `subagent-${context.id}`,
    input: context.input,
  }, context.signal)) {
    if (event.type === "run_completed") {
      return event.output;
    }
    if (event.type === "run_failed") {
      throw new Error(event.error.message);
    }
    if (event.type === "run_cancelled") {
      throw new Error("Subagent was cancelled");
    }
  }
  throw new Error("Subagent ended without a terminal event");
}
