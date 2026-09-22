import type { AgentTool } from "@earendil-works/pi-agent-core";

import {
  createBashTool,
  createEditTool,
  createFindTool,
  createGrepTool,
  createLsTool,
  createReadTool,
  createWriteTool,
} from "./builtins.js";
import { WorkspaceGuard } from "./workspace.js";

export class ToolRegistry {
  private readonly tools: Map<string, AgentTool>;

  constructor(projectRoot: string) {
    const guard = new WorkspaceGuard(projectRoot);
    const tools = [
      createReadTool(guard),
      createWriteTool(guard),
      createEditTool(guard),
      createBashTool(guard),
      createGrepTool(guard),
      createFindTool(guard),
      createLsTool(guard),
    ];
    this.tools = new Map(tools.map((tool) => [tool.name, tool]));
  }

  names(): string[] {
    return [...this.tools.keys()];
  }

  get(name: string): AgentTool {
    const tool = this.tools.get(name);
    if (tool === undefined) {
      throw new Error(`Unknown tool: ${name}`);
    }
    return tool;
  }

  all(): AgentTool[] {
    return [...this.tools.values()];
  }
}

export * from "./workspace.js";
export * from "./builtins.js";

