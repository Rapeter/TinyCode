import { describe, expect, it } from "vitest";

import { fauxAssistantMessage } from "@earendil-works/pi-ai";

import { ModelRegistry } from "../src/model/registry.js";
import {
  TinyCodeRuntime,
  type RuntimeEvent,
} from "../src/runtime/runtime.js";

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
});

