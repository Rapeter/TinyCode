import { classifyCommand, type ShellClassification } from "./classifier.js";

export type PermissionAction = "allow" | "ask" | "deny";

export interface PermissionDecision {
  action: PermissionAction;
  reason: string;
  classification?: ShellClassification;
}

export interface PermissionRequest {
  toolName: string;
  args: Record<string, unknown>;
  reason: string;
}

export type PermissionMode = "auto" | "ask" | "deny";

export interface PermissionManagerOptions {
  mode?: PermissionMode;
  approval?: (request: PermissionRequest) => Promise<boolean> | boolean;
}

const readOnlyTools = new Set([
  "read",
  "grep",
  "find",
  "ls",
  "load_skill",
  "spawn_agent",
  "list_agents",
  "wait_agent",
  "close_agent",
]);

export class PermissionManager {
  private readonly mode: PermissionMode;
  private readonly approval: PermissionManagerOptions["approval"];

  constructor(options: PermissionManagerOptions = {}) {
    this.mode = options.mode ?? "auto";
    this.approval = options.approval;
  }

  async check(
    toolName: string,
    args: Record<string, unknown>,
    onAsk?: (request: PermissionRequest) => Promise<void> | void,
  ): Promise<PermissionDecision> {
    if (this.mode === "deny") {
      return { action: "deny", reason: "Permission mode is deny" };
    }

    if (readOnlyTools.has(toolName)) {
      return { action: "allow", reason: `${toolName} is read-only` };
    }

    let decision: PermissionDecision;
    if (toolName === "bash") {
      const command = typeof args.command === "string" ? args.command : "";
      const classification = classifyCommand(command);
      if (classification.hardDeny) {
        return { action: "deny", reason: classification.reason, classification };
      }
      if (classification.risk === "safe") {
        return { action: "allow", reason: classification.reason, classification };
      }
      decision = { action: "ask", reason: classification.reason, classification };
    } else if (toolName === "write" || toolName === "edit") {
      decision = { action: "ask", reason: `${toolName} changes workspace files` };
    } else {
      decision = { action: "ask", reason: `Unknown tool '${toolName}' requires confirmation` };
    }

    const request = { toolName, args, reason: decision.reason };
    await onAsk?.(request);
    if (this.approval === undefined) {
      return decision;
    }
    const approved = await this.approval(request);
    return approved
      ? { ...decision, action: "allow", reason: `${decision.reason}; approved` }
      : { ...decision, action: "deny", reason: `${decision.reason}; rejected` };
  }
}
