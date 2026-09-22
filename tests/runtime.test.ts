import { describe, expect, it } from "vitest";

import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach } from "vitest";

import { ModelRegistry } from "../src/model/registry.js";
import {
  TinyCodeRuntime,
  type RuntimeEvent,
} from "../src/runtime/runtime.js";
import { JsonlSessionStore } from "../src/session/index.js";
import { ToolRegistry } from "../src/tools/index.js";
import { PermissionManager } from "../src/permissions/index.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function collect(events: AsyncIterable<RuntimeEvent>): Promise<RuntimeEvent[]> {
  const result: RuntimeEvent[] = [];
  for await (const event of events) {
    result.push(event);
  }
  return result;
}

describe("TinyCodeRuntime", () => {
  it("runs the real Pi Agent loop and emits product events", async () => {
    const registry = new ModelRegistry();
    registry.enableMock([fauxAssistantMessage("hello from Pi")]);
    const runtime = new TinyCodeRuntime({
      modelRegistry: registry,
      systemPrompt: "You are a test coding agent.",
    });

    const events = await collect(
      runtime.run({ id: "run-1", input: "say hello" }),
    );

    expect(events[0]?.type).toBe("run_started");
    expect(events.some((event) => event.type === "assistant_delta")).toBe(true);
    expect(events.at(-1)).toMatchObject({
      type: "run_completed",
      runId: "run-1",
      status: "complete",
      output: "hello from Pi",
    });
  });

  it("turns a missing model into an actionable run failure", async () => {
    const runtime = new TinyCodeRuntime({
      modelRegistry: new ModelRegistry(),
      systemPrompt: "You are a test coding agent.",
    });

    const events = await collect(
      runtime.run({ id: "run-2", input: "say hello" }),
    );

    expect(events.at(-1)).toMatchObject({
      type: "run_failed",
      runId: "run-2",
      error: { code: "model_not_configured" },
    });
  });

  it("normalizes a provider error from the Pi stream", async () => {
    const registry = new ModelRegistry();
    registry.enableMock([fauxAssistantMessage("", { stopReason: "error", errorMessage: "provider unavailable" })]);
    const runtime = new TinyCodeRuntime({
      modelRegistry: registry,
      systemPrompt: "You are a test coding agent.",
    });

    const events = await collect(runtime.run({ id: "run-provider-error", input: "say hello" }));

    expect(events.at(-1)).toMatchObject({
      type: "run_failed",
      error: { code: "provider_error", message: "provider unavailable" },
    });
  });

  it("maps an already-aborted signal to a cancelled run", async () => {
    const controller = new AbortController();
    controller.abort();
    const registry = new ModelRegistry();
    registry.enableMock([fauxAssistantMessage("should not run")]);
    const runtime = new TinyCodeRuntime({
      modelRegistry: registry,
      systemPrompt: "You are a test coding agent.",
    });

    const events = await collect(runtime.run({ id: "run-cancelled", input: "cancel me" }, controller.signal));

    expect(events.at(-1)).toMatchObject({ type: "run_cancelled", runId: "run-cancelled" });
  });

  it("executes an allowed Pi tool and reports its lifecycle", async () => {
    const root = await mkdtemp(join(tmpdir(), "tinycode-runtime-"));
    temporaryDirectories.push(root);
    await writeFile(join(root, "notes.txt"), "read me\n", "utf8");
    const registry = new ModelRegistry();
    registry.enableMock([
      fauxAssistantMessage(fauxToolCall("read", { path: "notes.txt" }), { stopReason: "toolUse" }),
      fauxAssistantMessage("read complete"),
    ]);
    const runtime = new TinyCodeRuntime({
      modelRegistry: registry,
      systemPrompt: "You are a test coding agent.",
      tools: new ToolRegistry(root).all(),
    });

    const events = await collect(
      runtime.run({ id: "run-3", input: "read notes" }),
    );

    expect(events.some((event) => event.type === "tool_started" && event.toolName === "read")).toBe(true);
    expect(events.some((event) => event.type === "tool_completed" && event.status === "success")).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: "run_completed", output: "read complete" });
  });

  it("blocks a tool when the permission manager denies it", async () => {
    const root = await mkdtemp(join(tmpdir(), "tinycode-runtime-"));
    temporaryDirectories.push(root);
    await writeFile(join(root, "notes.txt"), "read me\n", "utf8");
    const registry = new ModelRegistry();
    registry.enableMock([
      fauxAssistantMessage(fauxToolCall("read", { path: "notes.txt" }), { stopReason: "toolUse" }),
      fauxAssistantMessage("permission stopped the tool"),
    ]);
    const runtime = new TinyCodeRuntime({
      modelRegistry: registry,
      systemPrompt: "You are a test coding agent.",
      tools: new ToolRegistry(root).all(),
      permissions: new PermissionManager({ mode: "deny" }),
    });

    const events = await collect(
      runtime.run({ id: "run-4", input: "read notes" }),
    );

    expect(events.some((event) => event.type === "tool_completed" && event.status === "error")).toBe(true);
  });

  it("emits a permission request before blocking an unapproved write", async () => {
    const root = await mkdtemp(join(tmpdir(), "tinycode-runtime-permission-"));
    temporaryDirectories.push(root);
    const registry = new ModelRegistry();
    registry.enableMock([
      fauxAssistantMessage(fauxToolCall("write", { path: "new.txt", content: "blocked" }), { stopReason: "toolUse" }),
      fauxAssistantMessage("write was not approved"),
    ]);
    const runtime = new TinyCodeRuntime({
      modelRegistry: registry,
      systemPrompt: "You are a test coding agent.",
      tools: new ToolRegistry(root).all(),
    });

    const events = await collect(runtime.run({ id: "run-5", input: "write a file" }));

    expect(events.some((event) => event.type === "permission_requested" && event.toolName === "write")).toBe(true);
    expect(events.some((event) => event.type === "tool_completed" && event.status === "error")).toBe(true);
  });

  it("persists and restores a run through the JSONL session store", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tinycode-runtime-session-"));
    temporaryDirectories.push(directory);
    const registry = new ModelRegistry();
    registry.enableMock([
      fauxAssistantMessage("Persisted response 1"),
      fauxAssistantMessage("Persisted response 2"),
    ]);
    const sessionStore = new JsonlSessionStore(directory);
    const runtime = new TinyCodeRuntime({
      modelRegistry: registry,
      systemPrompt: "You are TinyCode.",
      sessionStore,
    });

    const firstRun = await collect(runtime.run({ id: "run-session-1", sessionId: "session-1", input: "first request" }));
    const restoredAfterFirstRun = await sessionStore.load("session-1");
    const secondRun = await collect(runtime.run({ id: "run-session-2", sessionId: "session-1", input: "continue" }));
    const restoredAfterSecondRun = await sessionStore.load("session-1");

    expect(firstRun.some((event) => event.type === "run_completed")).toBe(true);
    expect(secondRun.some((event) => event.type === "run_completed")).toBe(true);
    expect(restoredAfterFirstRun.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(restoredAfterSecondRun.messages.map((message) => message.role)).toEqual(["user", "assistant", "user", "assistant"]);
  });
});
