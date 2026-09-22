import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-ai";

import { ModelRegistry } from "../src/model/index.js";
import { PermissionManager } from "../src/permissions/index.js";
import { TinyCodeRuntime, type RuntimeEvent } from "../src/runtime/index.js";
import { JsonlSessionStore } from "../src/session/index.js";
import { ToolRegistry } from "../src/tools/index.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })));
});

async function collect(events: AsyncIterable<RuntimeEvent>): Promise<RuntimeEvent[]> {
  const result: RuntimeEvent[] = [];
  for await (const event of events) {
    result.push(event);
  }
  return result;
}

describe("TinyCode offline harness", () => {
  it("diagnoses, edits, verifies, persists, and restores with only the model mocked", async () => {
    const root = await mkdtemp(join(tmpdir(), "tinycode-e2e-"));
    temporaryDirectories.push(root);
    await writeFile(join(root, "bug.txt"), "before\n", "utf8");
    const modelRegistry = new ModelRegistry();
    modelRegistry.enableMock([
      fauxAssistantMessage(fauxToolCall("read", { path: "bug.txt" }), { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxToolCall("edit", { path: "bug.txt", oldText: "before", newText: "after" }), { stopReason: "toolUse" }),
      fauxAssistantMessage(fauxToolCall("bash", { command: "node --version" }), { stopReason: "toolUse" }),
      fauxAssistantMessage("The issue was fixed and verified."),
      fauxAssistantMessage("The session was restored."),
    ]);
    const sessions = new JsonlSessionStore(join(root, ".tinycode", "sessions"));
    const runtime = new TinyCodeRuntime({
      modelRegistry,
      systemPrompt: "You are TinyCode.",
      tools: new ToolRegistry(root).all(),
      permissions: new PermissionManager({ approval: () => true }),
      sessionStore: sessions,
    });

    const firstEvents = await collect(runtime.run({ id: "e2e-run-1", sessionId: "e2e-session", input: "find and fix the bug" }));
    const firstText = await readFile(join(root, "bug.txt"), "utf8");
    const secondEvents = await collect(runtime.run({ id: "e2e-run-2", sessionId: "e2e-session", input: "continue" }));
    const transcript = await sessions.load("e2e-session");

    expect(firstText).toBe("after\n");
    expect(firstEvents.filter((event) => event.type === "tool_completed").map((event) => event.toolName)).toEqual([
      "read",
      "edit",
      "bash",
    ]);
    expect(firstEvents.at(-1)).toMatchObject({ type: "run_completed", output: "The issue was fixed and verified." });
    expect(secondEvents.at(-1)).toMatchObject({ type: "run_completed", output: "The session was restored." });
    expect(transcript.messages.map((message) => message.role)).toEqual([
      "user",
      "tool",
      "tool",
      "tool",
      "assistant",
      "user",
      "assistant",
    ]);
  });
});
