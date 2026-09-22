import type { RuntimeEvent } from "../runtime/runtime.js";

export class RuntimeEventRenderer {
  private streamedAssistant = false;
  private readonly streamAssistant: boolean;

  constructor(options: { streamAssistant?: boolean } = {}) {
    this.streamAssistant = options.streamAssistant ?? true;
  }

  render(event: RuntimeEvent): string {
    switch (event.type) {
      case "assistant_delta":
        this.streamedAssistant = true;
        return this.streamAssistant ? event.delta : "";
      case "tool_started":
        return `\n[tool:start] ${event.toolName}\n`;
      case "tool_completed": {
        const suffix = event.result === undefined ? "" : `: ${event.result}`;
        return `\n[tool:${event.status}] ${event.toolName}${suffix}\n`;
      }
      case "permission_requested":
        return `\n[permission:ask] ${event.toolName}: ${event.reason}\n`;
      case "run_completed":
        return this.streamAssistant && this.streamedAssistant ? "\n" : `${event.output}\n`;
      case "run_failed":
        return `\n[error:${event.error.code}] ${event.error.message}\n`;
      case "run_cancelled":
        return "\n[cancelled]\n";
      case "run_started":
        return "";
    }
  }
}
