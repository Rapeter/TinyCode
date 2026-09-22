import { classifyCommand, type ShellClassification } from "./classifier.js";

export type PermissionAction = "allow" | "ask" | "deny";

export interface PermissionDecision {
  action: PermissionAction;
  reason: string;
  classification?: ShellClassification;
}

export interface PermissionManagerOptions {
  mode?: "auto" | "ask" | "deny";
}

const readOnlyTools = new Set(["read", "grep", "find", "ls"]);

export class PermissionManager {
  private readonly mode: "auto" | "ask" | "deny";

  constructor(options: PermissionManagerOptions = {}) {
    this.mode = options.mode ?? "auto";
  }

  async check(toolName: string, args: Record<string, unknown>): Promise<PermissionDecision> {
    if (this.mode === "deny") {
      return { action: "deny", reason: "Permission mode is deny" };
    }

    if (readOnlyTools.has(toolName)) {
      return { action: "allow", reason: `${toolName} is read-only` };
    }

    if (toolName === "bash") {
      const command = typeof args.command === "string" ? args.command : "";
      const classification = classifyCommand(command);
      if (classification.hardDeny) {
        return { action: "deny", reason: classification.reason, classification };
      }
      if (classification.risk === "safe") {
        return { action: "allow", reason: classification.reason, classification };
      }
      return { action: "ask", reason: classification.reason, classification };
    }

    if (toolName === "write" || toolName === "edit") {
      return { action: "ask", reason: `${toolName} changes workspace files` };
    }

    return { action: "ask", reason: `Unknown tool '${toolName}' requires confirmation` };
  }
}

