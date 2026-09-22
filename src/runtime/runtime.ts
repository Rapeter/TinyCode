import {
  Agent,
  type AgentMessage,
  type AgentTool,
} from "@earendil-works/pi-agent-core";
import type { AssistantMessageEvent } from "@earendil-works/pi-ai";

import {
  ModelNotConfiguredError,
  ModelRegistry,
  type ModelSelector,
} from "../model/registry.js";
import { PermissionManager } from "../permissions/index.js";

export interface RuntimeTask {
  id: string;
  input: string;
  model?: ModelSelector;
}

export type RuntimeEvent =
  | { type: "run_started"; runId: string; timestamp: number }
  | { type: "assistant_delta"; runId: string; delta: string; timestamp: number }
  | { type: "tool_started"; runId: string; toolCallId: string; toolName: string; timestamp: number }
  | { type: "tool_completed"; runId: string; toolCallId: string; toolName: string; status: "success" | "error"; result?: string; timestamp: number }
  | { type: "run_completed"; runId: string; status: "complete" | "partial"; output: string; timestamp: number }
  | { type: "run_failed"; runId: string; error: { code: string; message: string }; timestamp: number }
  | { type: "run_cancelled"; runId: string; timestamp: number };

export interface TinyCodeRuntimeOptions {
  modelRegistry: ModelRegistry;
  systemPrompt: string;
  tools?: AgentTool[];
  permissions?: PermissionManager;
}

class AsyncEventQueue<T> {
  private readonly values: T[] = [];
  private readonly waiters: Array<(value: T | null) => void> = [];
  private closed = false;

  push(value: T): void {
    if (this.closed) {
      return;
    }
    const waiter = this.waiters.shift();
    if (waiter !== undefined) {
      waiter(value);
      return;
    }
    this.values.push(value);
  }

  close(): void {
    this.closed = true;
    while (this.waiters.length > 0) {
      this.waiters.shift()?.(null);
    }
  }

  next(): Promise<T | null> {
    const value = this.values.shift();
    if (value !== undefined) {
      return Promise.resolve(value);
    }
    if (this.closed) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      this.waiters.push(resolve);
    });
  }
}

export class TinyCodeRuntime {
  private readonly modelRegistry: ModelRegistry;
  private readonly systemPrompt: string;
  private readonly tools: AgentTool[];
  private readonly permissions: PermissionManager;

  constructor(options: TinyCodeRuntimeOptions) {
    this.modelRegistry = options.modelRegistry;
    this.systemPrompt = options.systemPrompt;
    this.tools = options.tools ?? [];
    this.permissions = options.permissions ?? new PermissionManager();
  }

  async *run(
    task: RuntimeTask,
    signal: AbortSignal = new AbortController().signal,
  ): AsyncIterable<RuntimeEvent> {
    const startedAt = Date.now();
    yield { type: "run_started", runId: task.id, timestamp: startedAt };

    if (signal.aborted) {
      yield { type: "run_cancelled", runId: task.id, timestamp: Date.now() };
      return;
    }

    let model;
    try {
      model = this.modelRegistry.resolve(task.model);
    } catch (error) {
      const code = error instanceof ModelNotConfiguredError ? error.code : "runtime_error";
      yield {
        type: "run_failed",
        runId: task.id,
        error: {
          code,
          message: error instanceof Error ? error.message : String(error),
        },
        timestamp: Date.now(),
      };
      return;
    }

    const queue = new AsyncEventQueue<RuntimeEvent>();
    let terminal = false;
    const agent = new Agent({
      streamFn: this.modelRegistry.streamFn,
      initialState: {
        systemPrompt: this.systemPrompt,
        model,
        tools: this.tools,
      },
      beforeToolCall: async ({ toolCall, args }) => {
        const parameters = isRecord(args) ? args : {};
        const decision = await this.permissions.check(toolCall.name, parameters);
        if (decision.action === "allow") {
          return undefined;
        }
        return {
          block: true,
          reason: decision.reason,
          terminate: decision.action === "deny",
        };
      },
    });

    const unsubscribe = agent.subscribe((event) => {
      if (terminal) {
        return;
      }

      if (event.type === "agent_end") {
        terminal = true;
        queue.push({
          type: "run_completed",
          runId: task.id,
          status: "complete",
          output: lastAssistantText(event.messages),
          timestamp: Date.now(),
        });
        queue.close();
        return;
      }

      const mapped = mapAgentEvent(task.id, event);
      if (mapped !== undefined) {
        queue.push(mapped);
      }
    });

    const abort = (): void => {
      if (terminal) {
        return;
      }
      terminal = true;
      agent.abort();
      queue.push({ type: "run_cancelled", runId: task.id, timestamp: Date.now() });
      queue.close();
    };
    signal.addEventListener("abort", abort, { once: true });

    const promptPromise = agent.prompt(task.input).catch((error: unknown) => {
      if (terminal) {
        return;
      }
      terminal = true;
      queue.push({
        type: "run_failed",
        runId: task.id,
        error: {
          code: signal.aborted ? "cancelled" : "runtime_error",
          message: error instanceof Error ? error.message : String(error),
        },
        timestamp: Date.now(),
      });
      queue.close();
    });

    try {
      while (true) {
        const event = await queue.next();
        if (event === null) {
          break;
        }
        yield event;
      }
    } finally {
      signal.removeEventListener("abort", abort);
      unsubscribe();
      if (!terminal) {
        agent.abort();
      }
      await promptPromise;
    }
  }
}

function mapAgentEvent(runId: string, event: Parameters<Parameters<Agent["subscribe"]>[0]>[0]): RuntimeEvent | undefined {
  switch (event.type) {
    case "message_update": {
      const assistantEvent = event.assistantMessageEvent as AssistantMessageEvent;
      if (assistantEvent.type !== "text_delta") {
        return undefined;
      }
      return {
        type: "assistant_delta",
        runId,
        delta: assistantEvent.delta,
        timestamp: Date.now(),
      };
    }
    case "tool_execution_start":
      return {
        type: "tool_started",
        runId,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        timestamp: Date.now(),
      };
    case "tool_execution_end": {
      const result = toolResultText(event.result);
      const mapped: RuntimeEvent = {
        type: "tool_completed",
        runId,
        toolCallId: event.toolCallId,
        toolName: event.toolName,
        status: event.isError ? "error" : "success",
        timestamp: Date.now(),
      };
      return result === undefined ? mapped : { ...mapped, result };
    }
    default:
      return undefined;
  }
}

function lastAssistantText(messages: AgentMessage[]): string {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "assistant") {
      return message.content
        .filter((block): block is { type: "text"; text: string } => block.type === "text")
        .map((block) => block.text)
        .join("");
    }
  }
  return "";
}

function toolResultText(result: unknown): string | undefined {
  if (typeof result !== "object" || result === null || !("content" in result)) {
    return undefined;
  }
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) {
    return undefined;
  }
  return content
    .filter((block): block is { type: "text"; text: string } => {
      return typeof block === "object" && block !== null && "type" in block && "text" in block
        && block.type === "text" && typeof block.text === "string";
    })
    .map((block) => block.text)
    .join("");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
