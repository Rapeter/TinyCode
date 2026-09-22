import { describe, expect, it } from "vitest";

import {
  fauxAssistantMessage,
  type AssistantMessageEvent,
} from "@earendil-works/pi-ai";

import {
  ModelNotConfiguredError,
  ModelRegistry,
} from "../src/model/registry.js";

async function collect(stream: AsyncIterable<AssistantMessageEvent>): Promise<AssistantMessageEvent[]> {
  const events: AssistantMessageEvent[] = [];
  for await (const event of stream) {
    events.push(event);
  }
  return events;
}

describe("ModelRegistry", () => {
  it("resolves a deterministic mock model", () => {
    const registry = new ModelRegistry();
    registry.enableMock([fauxAssistantMessage("mock response")]);

    const model = registry.resolve();

    expect(model.provider).toBe("mock");
    expect(model.id).toBe("tinycode-mock");
  });

  it("streams the scripted mock response through Pi's stream contract", async () => {
    const registry = new ModelRegistry();
    registry.enableMock([fauxAssistantMessage("mock response")]);
    const model = registry.resolve("mock/tinycode-mock");

    const stream = await registry.streamFn(model, {
      messages: [{ role: "user", content: "hello", timestamp: 0 }],
    });
    const events = await collect(stream);
    const done = events.find((event) => event.type === "done");

    expect(done?.type).toBe("done");
    if (done?.type === "done") {
      expect(done.message.content).toEqual([{ type: "text", text: "mock response" }]);
      expect(done.message.stopReason).toBe("stop");
    }
  });

  it("gives an actionable error for an unavailable model", () => {
    const registry = new ModelRegistry();

    expect(() => registry.resolve("missing/provider")).toThrow(ModelNotConfiguredError);
    expect(() => registry.resolve("missing/provider")).toThrow(
      "Model 'missing/provider' is not configured",
    );
  });
});
