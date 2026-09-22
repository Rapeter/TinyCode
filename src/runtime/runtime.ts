import {
  Agent,
  type AgentMessage,
  type AgentTool,
} from "@earendil-works/pi-agent-core";
import type { AssistantMessageEvent } from "@earendil-works/pi-ai";

import {
  ModelNotConfiguredError,
} from "../model/registry.js";
import type { ModelRegistry, ModelSelector } from "../model/registry.js";
import { PermissionManager } from "../permissions/index.js";
import { ContextManager } from "../context/index.js";
import type { JsonlSessionStore, RestoredSession } from "../session/index.js";

export interface RuntimeTask {
  id: string;
  input: string;
  model?: ModelSelector;
  sessionId?: string;
}

export type RuntimeEvent =
  | { type: "run_started"; runId: string; timestamp: number }
  | { type: "assistant_delta"; runId: string; delta: string; timestamp: number }
  | { type: "tool_started"; runId: string; toolCallId: string; toolName: string; timestamp: number }
  | { type: "tool_completed"; runId: string; toolCallId: string; toolName: string; status: "success" | "error"; result?: string; timestamp: number }
  | { type: "permission_requested"; runId: string; toolCallId: string; toolName: string; reason: string; timestamp: number }
  | { type: "run_completed"; runId: string; status: "complete" | "partial"; output: string; timestamp: number }
  | { type: "run_failed"; runId: string; error: { code: string; message: string }; timestamp: number }
  | { type: "run_cancelled"; runId: string; timestamp: number };

export interface TinyCodeRuntimeOptions {
  modelRegistry: ModelRegistry;
  systemPrompt: string;
  tools?: AgentTool[];
  permissions?: PermissionManager;
  contextManager?: ContextManager;
  sessionStore?: JsonlSessionStore;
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
  private readonly contextManager: ContextManager;
  private readonly sessionStore: JsonlSessionStore | undefined;

  constructor(options: TinyCodeRuntimeOptions) {
    this.modelRegistry = options.modelRegistry;
    this.systemPrompt = options.systemPrompt;
    this.tools = options.tools ?? [];
    this.permissions = options.permissions ?? new PermissionManager();
    this.contextManager = options.contextManager ?? new ContextManager({ maxTokens: 12_000 });
    this.sessionStore = options.sessionStore;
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

    let restoredSession: RestoredSession | undefined;
    try {
      restoredSession = await this.prepareSession(task);
    } catch (error) {
      yield {
        type: "run_failed",
        runId: task.id,
        error: {
          code: "runtime_error",
          message: error instanceof Error ? error.message : String(error),
        },
        timestamp: Date.now(),
      };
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
        systemPrompt: this.systemPromptWithHistory(restoredSession),
        model,
        tools: this.tools,
      },
      beforeToolCall: async ({ toolCall, args }) => {
        const parameters = isRecord(args) ? args : {};
        const decision = await this.permissions.check(toolCall.name, parameters, (request) => {
          queue.push({
            type: "permission_requested",
            runId: task.id,
            toolCallId: toolCall.id,
            toolName: request.toolName,
            reason: request.reason,
            timestamp: Date.now(),
          });
        });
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
        const assistantError = lastAssistantError(event.messages);
        if (assistantError !== undefined) {
          queue.push({
            type: "run_failed",
            runId: task.id,
            error: { code: "provider_error", message: assistantError },
            timestamp: Date.now(),
          });
          queue.close();
          return;
        }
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
        await this.persistEvent(event, task.sessionId ?? task.id);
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

  private async prepareSession(task: RuntimeTask): Promise<RestoredSession | undefined> {
    if (this.sessionStore === undefined) {
      return undefined;
    }
    const sessionId = task.sessionId ?? task.id;
    let restored: RestoredSession | undefined;
    try {
      restored = await this.sessionStore.load(sessionId);
    } catch (error) {
      if (!isNotFoundError(error)) {
        throw error;
      }
      await this.sessionStore.create(sessionId, task.input);
    }
    await this.sessionStore.appendMessage(sessionId, "user", task.input);
    return restored;
  }

  private systemPromptWithHistory(restored: RestoredSession | undefined): string {
    if (restored === undefined || restored.messages.length === 0) {
      return this.systemPrompt;
    }
    const snapshot = this.contextManager.fit(restored.messages.map((message) => ({
      role: message.role,
      content: message.content,
    })));
    const transcript = snapshot.messages
      .map((message) => `${message.role}: ${message.content}`)
      .join("\n");
    return `${this.systemPrompt}\n\nRecovered session context:\n${transcript}`;
  }

  private async persistEvent(event: RuntimeEvent, sessionId: string): Promise<void> {
    if (this.sessionStore === undefined) {
      return;
    }
    if (event.type === "tool_completed") {
      const result = event.result === undefined ? `${event.toolName}: ${event.status}` : `${event.toolName}: ${event.result}`;
      await this.sessionStore.appendMessage(sessionId, "tool", result);
    } else if (event.type === "run_completed" && event.output.length > 0) {
      await this.sessionStore.appendMessage(sessionId, "assistant", event.output);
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

function lastAssistantError(messages: AgentMessage[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message?.role === "assistant" && message.stopReason === "error") {
      return message.errorMessage ?? "The model provider returned an error";
    }
  }
  return undefined;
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

function isNotFoundError(value: unknown): boolean {
  return isRecord(value) && value.code === "ENOENT";
}
